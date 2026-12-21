import { abilityMod, type AbilityKey } from '../domain/core';
import type { InventoryItem, ItemDef } from '../domain/items';
import type { ClassLevel, PlayerResources, ResourceItem, RestType } from '../domain/sheet';
import type { FeatureChoice } from '../domain/feature';
import type { RaceSelection } from '../domain/race';
import {
  CLASSES,
  clampLevel,
  hitDiceMaxes,
  pactMax,
  spellSlotMaxes,
  type ResourceDef,
} from './classes';
import { FEAT_CAST_PREFIX, featByKey, featHasFreeCast } from './feats';
import { valuesEqual } from './formMerge';
import { findItemDef, itemUseKey } from './items';
import { raceResourceDefs } from './races';

interface AutoDef {
  key: string;
  name: string;
  reset: RestType;
  max: number;
}

export type ItemResourceDef = AutoDef;

/** Авто-ресурсы надетых предметов инвентаря: пул зарядов и именованные использования. */
export function itemResourceDefs(
  inventory?: readonly InventoryItem[],
  customItems?: readonly ItemDef[] | null
): ItemResourceDef[] {
  const out: ItemResourceDef[] = [];
  for (const item of inventory ?? []) {
    if (!item.equipped) continue;
    const def = findItemDef(item.key, customItems);
    if (!def) continue;
    if (def.charges && def.charges > 0) {
      out.push({
        key: `item:${item.id}`,
        name: def.name,
        reset: def.chargesReset === 'short' ? 'short' : 'long',
        max: def.charges,
      });
    }
    // Именованные использования предмета (Staff of Thunder and Lightning: 1/рассвет каждое).
    for (const use of def.uses ?? []) {
      out.push({
        key: itemUseKey(item.id, use.id),
        name: `${def.name}: ${use.name ?? use.id}`,
        reset: use.reset ?? 'long',
        max: Math.max(1, Math.round(use.max ?? 1)),
      });
    }
  }
  return out;
}

export function autoResourceDefs(
  classes: ClassLevel[],
  mods: Record<AbilityKey, number>,
  choices?: FeatureChoice[],
  race?: RaceSelection,
  inventory?: readonly InventoryItem[],
  customItems?: readonly ItemDef[] | null
): AutoDef[] {
  const out: AutoDef[] = [];
  const totalLevel = classes.reduce((acc, c) => acc + clampLevel(c.level), 0);
  const push = (prefix: string, defs: ResourceDef[] | undefined, level: number) => {
    for (const d of defs ?? []) {
      out.push({ key: `${prefix}:${d.key}`, name: d.name, reset: d.reset(level), max: d.max(level, mods, totalLevel) });
    }
  };
  for (const entry of classes) {
    const def = CLASSES[entry.className];
    if (!def) continue;
    push(def.key, def.resources, entry.level);
    if (entry.subclass) push(`${def.key}.${entry.subclass}`, def.subclasses[entry.subclass]?.resources, entry.level);
  }
  // Фиты с бесплатным кастом (Magic Initiate, Проклинатель Шэдоумура): 1/долгий отдых.
  for (const choice of choices ?? []) {
    if (choice.kind !== 'feat' || !featHasFreeCast(choice)) continue;
    out.push({
      key: `${FEAT_CAST_PREFIX}${choice.key}:freeCast`,
      name: `${featByKey(choice.key)?.name ?? 'Фит'}: каст без ячейки`,
      reset: 'long',
      max: 1,
    });
  }
  out.push(...raceResourceDefs(race, classes));
  // Заряды надетых активных предметов — авто-ресурсы персонажа (сброс на отдыхе).
  out.push(...itemResourceDefs(inventory, customItems));
  return out;
}

export function sheetMods(abilities: Record<AbilityKey, number>): Record<AbilityKey, number> {
  return {
    str: abilityMod(abilities.str ?? 10),
    dex: abilityMod(abilities.dex ?? 10),
    con: abilityMod(abilities.con ?? 10),
    int: abilityMod(abilities.int ?? 10),
    wis: abilityMod(abilities.wis ?? 10),
    cha: abilityMod(abilities.cha ?? 10),
  };
}

const clampCurrent = (current: number, max: number) => Math.min(max, Math.max(0, Math.round(current || 0)));

/**
 * Синхронизирует остатки зарядов/использований надетых предметов на токене монстра
 * с текущим инвентарём: soft — сохранить остатки, full — восстановить до максимума.
 */
export function syncTokenItemResources(
  token: { inventory?: readonly InventoryItem[]; itemResources?: Record<string, number> },
  customItems?: readonly ItemDef[] | null,
  mode: 'soft' | 'full' = 'soft'
): void {
  const defs = itemResourceDefs(token.inventory, customItems);
  const prev = token.itemResources ?? {};
  const next: Record<string, number> = {};
  for (const def of defs) {
    const before = prev[def.key];
    next[def.key] =
      mode === 'full' || typeof before !== 'number' || !Number.isFinite(before)
        ? def.max
        : clampCurrent(before, def.max);
  }
  if (Object.keys(next).length) token.itemResources = next;
  else delete token.itemResources;
}

/** Есть ли у монстра остаток ресурса предмета (`item:<id>` / `item:<id>:use:<id>`). */
export function hasTokenItemResource(token: { itemResources?: Record<string, number> }, key: string, amount = 1): boolean {
  return (token.itemResources?.[key] ?? 0) >= amount;
}

/** Тратит ресурс предмета монстра; false — не хватает остатка. */
export function spendTokenItemResource(token: { itemResources?: Record<string, number> }, key: string, amount = 1): boolean {
  const current = token.itemResources?.[key] ?? 0;
  if (current < amount) return false;
  token.itemResources = { ...(token.itemResources ?? {}), [key]: current - amount };
  return true;
}

/** Восстанавливает ресурс предмета монстра до потолка; false — уже на максимуме/нет доступа. */
export function restoreTokenItemResource(
  token: { itemResources?: Record<string, number> },
  key: string,
  max: number,
  amount = 1
): boolean {
  if (!token.itemResources || !(key in token.itemResources)) return false;
  const current = token.itemResources[key] ?? 0;
  if (current >= max) return false;
  token.itemResources = { ...token.itemResources, [key]: Math.min(max, current + amount) };
  return true;
}

export function emptyResources(): PlayerResources {
  return {
    rev: 0,
    hp: { current: 0, max: 0, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    hitDice: [],
    spellSlots: [],
    pact: { current: 0, max: 0, level: 0 },
    resources: [],
    notes: '',
  };
}

/**
 * Пересчитывает авто-ресурсы, ячейки и pact по классам листа.
 * mode='soft' — сохранить текущие значения (зажав по max); 'full' — сбросить к max.
 * Кастомные ресурсы (auto !== true) и HP не трогаются.
 */
export function syncResources(
  prev: PlayerResources,
  classes: ClassLevel[],
  mods: Record<AbilityKey, number>,
  mode: 'soft' | 'full',
  choices?: FeatureChoice[],
  race?: RaceSelection,
  inventory?: readonly InventoryItem[],
  customItems?: readonly ItemDef[] | null
): PlayerResources {
  const defs = autoResourceDefs(classes, mods, choices, race, inventory, customItems);
  const prevByKey = new Map(prev.resources.filter((r) => r.auto).map((r) => [r.key ?? r.id, r]));
  const autoResources: ResourceItem[] = defs.map((d) => {
    const before = prevByKey.get(d.key);
    const current = mode === 'full' ? d.max : clampCurrent(before?.current ?? d.max, d.max);
    return { id: before?.id ?? crypto.randomUUID(), key: d.key, name: d.name, current, max: d.max, reset: d.reset, auto: true };
  });
  const custom = prev.resources.filter((r) => !r.auto);

  const maxes = spellSlotMaxes(classes);
  const prevSlot = new Map(prev.spellSlots.map((s) => [s.level, s.current]));
  const spellSlots = maxes.map((max, i) => {
    const level = i + 1;
    const current = mode === 'full' ? max : clampCurrent(prevSlot.get(level) ?? max, max);
    return { level, current, max };
  });

  const pact = pactMax(classes);
  const pactCurrent = mode === 'full' ? pact.count : clampCurrent(prev.pact.current ?? pact.count, pact.count);

  const hdMaxes = hitDiceMaxes(classes);
  const prevHd = new Map((prev.hitDice ?? []).map((h) => [h.die, h.current]));
  const hitDice = hdMaxes.map(({ die, max }) => ({
    die,
    max,
    current: mode === 'full' ? max : clampCurrent(prevHd.get(die) ?? max, max),
  }));

  return {
    rev: prev.rev,
    hp: prev.hp,
    hitDice,
    spellSlots,
    pact: { current: pactCurrent, max: pact.count, level: pact.level },
    resources: [...autoResources, ...custom],
    notes: prev.notes ?? '',
  };
}

const newId = () => crypto.randomUUID();

const finiteInt = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
};

/**
 * Приводит присланное игроком состояние ресурсов к корректному виду:
 * максимумы авто-ресурсов, ячеек и pact берутся из правил, значения зажимаются.
 */
export function sanitizeResources(
  input: PlayerResources,
  classes: ClassLevel[],
  mods: Record<AbilityKey, number>,
  hpMaxOverride?: number,
  choices?: FeatureChoice[],
  race?: RaceSelection,
  inventory?: readonly InventoryItem[],
  customItems?: readonly ItemDef[] | null
): PlayerResources {
  const defs = autoResourceDefs(classes, mods, choices, race, inventory, customItems);
  const incomingByKey = new Map(
    (Array.isArray(input.resources) ? input.resources : []).filter((r) => r.auto).map((r) => [r.key, r])
  );
  const autoResources: ResourceItem[] = defs.map((d) => {
    const before = incomingByKey.get(d.key);
    return {
      id: before?.id ?? newId(),
      key: d.key,
      name: d.name,
      current: clampCurrent(before?.current ?? d.max, d.max),
      max: d.max,
      reset: d.reset,
      auto: true,
    };
  });
  const custom: ResourceItem[] = (Array.isArray(input.resources) ? input.resources : [])
    .filter((r) => !r.auto)
    .map((r) => {
      const max = Math.max(0, finiteInt(r.max));
      return {
        id: typeof r.id === 'string' && r.id ? r.id : newId(),
        name: (typeof r.name === 'string' ? r.name : '').slice(0, 40) || 'Ресурс',
        current: clampCurrent(finiteInt(r.current), max),
        max,
        reset: r.reset === 'short' || r.reset === 'never' ? r.reset : 'long',
      };
    });

  const maxes = spellSlotMaxes(classes);
  const incomingSlots = new Map(
    (Array.isArray(input.spellSlots) ? input.spellSlots : []).map((s) => [finiteInt(s.level), finiteInt(s.current)])
  );
  const spellSlots = maxes.map((max, i) => ({
    level: i + 1,
    current: clampCurrent(incomingSlots.get(i + 1) ?? max, max),
    max,
  }));

  const pact = pactMax(classes);
  const hdMaxes = hitDiceMaxes(classes);
  const inputHd = new Map(
    (Array.isArray(input.hitDice) ? input.hitDice : []).map((h) => [finiteInt(h.die), finiteInt(h.current)])
  );
  const hitDice = hdMaxes.map(({ die, max }) => ({
    die,
    max,
    current: clampCurrent(inputHd.get(die) ?? max, max),
  }));
  const hpMax =
    hpMaxOverride !== undefined ? Math.max(0, Math.round(hpMaxOverride)) : Math.max(0, finiteInt(input.hp?.max));
  const hp = {
    max: hpMax,
    current: clampCurrent(finiteInt(input.hp?.current), hpMax),
    temp: Math.max(0, finiteInt(input.hp?.temp)),
    deathSuccesses: Math.min(3, Math.max(0, finiteInt(input.hp?.deathSuccesses))),
    deathFailures: Math.min(3, Math.max(0, finiteInt(input.hp?.deathFailures))),
    ...(input.hp?.stable === true ? { stable: true as const } : {}),
  };

  return {
    rev: Math.max(0, finiteInt(input.rev)),
    hp,
    hitDice,
    spellSlots,
    pact: { current: clampCurrent(finiteInt(input.pact?.current, pact.count), pact.count), max: pact.count, level: pact.level },
    resources: [...autoResources, ...custom],
    notes: typeof input.notes === 'string' ? input.notes.slice(0, 4000) : '',
  };
}

function mergeValue<T>(base: T | undefined, draft: T | undefined, current: T | undefined): T | undefined {
  if (valuesEqual(base, draft)) return current;
  if (valuesEqual(base, current)) return draft;
  // Конфликт: серверное значение важнее офлайн-снимка.
  return current;
}

function mergeKeyed<T>(
  current: T[],
  base: T[] | undefined,
  draft: T[] | undefined,
  keyOf: (item: T) => string,
  mergeItem: (before: T | undefined, after: T | undefined, current: T) => T | undefined
): T[] {
  const baseBy = new Map((base ?? []).map((item) => [keyOf(item), item]));
  const draftBy = new Map((draft ?? []).map((item) => [keyOf(item), item]));
  const out: T[] = [];
  const seen = new Set<string>();
  for (const item of current) {
    const key = keyOf(item);
    seen.add(key);
    const next = mergeItem(baseBy.get(key), draftBy.get(key), item);
    if (next) out.push(next);
  }
  for (const item of draft ?? []) {
    const key = keyOf(item);
    if (seen.has(key) || baseBy.has(key)) continue;
    out.push(item);
  }
  return out;
}

/**
 * Три-сторонний merge ресурсов: к текущему серверному состоянию применяются
 * только изменения игрока относительно `base`. Если поле меняли обе стороны,
 * побеждает сервер — офлайн-правка не откатывает чужой урон/расход.
 */
export function mergeResourcesDraft(
  current: PlayerResources,
  base: PlayerResources,
  draft: PlayerResources
): PlayerResources {
  const baseHp = base.hp ?? current.hp;
  const draftHp = draft.hp ?? current.hp;
  const stable = mergeValue(baseHp.stable, draftHp.stable, current.hp.stable);
  const hp = {
    current: mergeValue(baseHp.current, draftHp.current, current.hp.current) ?? current.hp.current,
    max: mergeValue(baseHp.max, draftHp.max, current.hp.max) ?? current.hp.max,
    temp: mergeValue(baseHp.temp, draftHp.temp, current.hp.temp) ?? current.hp.temp,
    deathSuccesses:
      mergeValue(baseHp.deathSuccesses, draftHp.deathSuccesses, current.hp.deathSuccesses) ??
      current.hp.deathSuccesses,
    deathFailures:
      mergeValue(baseHp.deathFailures, draftHp.deathFailures, current.hp.deathFailures) ??
      current.hp.deathFailures,
    ...(stable === true ? { stable: true as const } : {}),
  };
  const spellSlots = mergeKeyed(
    current.spellSlots,
    base.spellSlots ?? current.spellSlots,
    draft.spellSlots ?? current.spellSlots,
    (slot) => String(slot.level),
    (before, after, slot) => ({
      ...slot,
      current: mergeValue(before?.current, after?.current, slot.current) ?? slot.current,
    })
  );
  const hitDice = mergeKeyed(
    current.hitDice,
    base.hitDice ?? current.hitDice,
    draft.hitDice ?? current.hitDice,
    (die) => String(die.die),
    (before, after, die) => ({
      ...die,
      current: mergeValue(before?.current, after?.current, die.current) ?? die.current,
    })
  );
  const resources = mergeKeyed(
    current.resources,
    base.resources ?? current.resources,
    draft.resources ?? current.resources,
    (item) => item.id,
    (before, after, item) => {
      if (before && !after) return undefined;
      if (!before && after) return after;
      const mine = before ?? item;
      const theirs = after ?? item;
      return {
        ...item,
        current: mergeValue(mine.current, theirs.current, item.current) ?? item.current,
        max: mergeValue(mine.max, theirs.max, item.max) ?? item.max,
        name: mergeValue(mine.name, theirs.name, item.name) ?? item.name,
        reset: mergeValue(mine.reset, theirs.reset, item.reset) ?? item.reset,
      };
    }
  );
  const pactCurrent =
    mergeValue(base.pact?.current, draft.pact?.current, current.pact.current) ?? current.pact.current;
  const notes = mergeValue(base.notes, draft.notes, current.notes) ?? current.notes;
  return {
    rev: current.rev,
    hp,
    hitDice,
    spellSlots,
    pact: { ...current.pact, current: pactCurrent },
    resources,
    notes,
  };
}

/** Arcane Recovery: нельзя восстанавливать ячейки 6-го и выше. */
export const ARCANE_RECOVERY_MAX_SLOT_LEVEL = 5;

/** Arcane Recovery: суммарный уровень восстанавливаемых ячеек — половина уровня волшебника (вверх). */
export function arcaneRecoveryBudget(wizardLevel: number): number {
  return Math.ceil(clampLevel(wizardLevel) / 2);
}

/** Восстанавливает ресурсы по отдыху: короткий — 'short' + pact, долгий — всё, HP до max. */
export function applyRest(res: PlayerResources, type: 'short' | 'long'): PlayerResources {
  const restore = (r: ResourceItem) => (type === 'long' ? r.reset !== 'never' : r.reset === 'short');
  // Wild Shape и Second Wind (2024): на коротком отдыхе возвращается одно использование, не все.
  const rested = (r: ResourceItem) => {
    if (type === 'short' && (r.key?.endsWith(':wildShape') || r.key?.endsWith(':secondWind'))) {
      return { ...r, current: Math.min(r.max, r.current + 1) };
    }
    return restore(r) ? { ...r, current: r.max } : r;
  };
  const { stable: _stable, ...hpRest } = res.hp;
  return {
    rev: res.rev,
    hp:
      type === 'long'
        ? { ...hpRest, current: res.hp.max, temp: 0, deathSuccesses: 0, deathFailures: 0 }
        : res.hp,
    hitDice: type === 'long' ? res.hitDice.map((h) => ({ ...h, current: h.max })) : res.hitDice,
    spellSlots: type === 'long' ? res.spellSlots.map((s) => ({ ...s, current: s.max })) : res.spellSlots,
    pact: { ...res.pact, current: res.pact.max },
    resources: res.resources.map(rested),
    notes: res.notes ?? '',
  };
}
