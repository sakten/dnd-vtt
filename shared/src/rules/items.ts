import raw from '../data/items.json';
import type { AutomationEffect } from '../domain/automation';
import { DEFAULT_ABILITIES, type AbilityKey } from '../domain/core';
import type {
  BeltSlot,
  InventoryDelta,
  InventoryItem,
  ItemDef,
  ItemEffectDef,
  ItemSlot,
  ItemSpellEffectDef,
  ItemUseEffectDef,
} from '../domain/items';
import type { Token } from '../domain/token';

interface ItemData {
  attribution: string;
  count: number;
  items: ItemDef[];
}

const data = raw as unknown as ItemData;

/** Каталог магических предметов (`npm run items`): пассивные/активные предметы и зелья XDMG. */
export const ITEMS: ItemDef[] = data.items;

export function itemByKey(key: string): ItemDef | undefined {
  return ITEMS.find((item) => item.key === key);
}

/** Префикс ключей кастомных предметов комнаты (зелья конструктора): `room.customItems`. */
export const CUSTOM_ITEM_PREFIX = 'CUSTOM:';

/** Максимальная длина итогового описания кастомного зелья (текст ДМ + авто-блок), символы. */
export const CUSTOM_ITEM_DESCRIPTION_MAX = 1000;

/** Ключ кастомного предмета из имени (сервер дополняет префикс, если его нет). */
export function customItemKey(name: string): string {
  return `${CUSTOM_ITEM_PREFIX}${name.trim()}`;
}

/** Поиск предмета: канон каталога, затем кастомные предметы комнаты. */
export function findItemDef(key: string, customItems?: readonly ItemDef[] | null): ItemDef | undefined {
  return itemByKey(key) ?? customItems?.find((item) => item.key === key);
}

/**
 * Заклинания, чей эффект можно наложить зельем конструктора (без концентрации).
 * `allowStripOnEnd` — разрешено снимать эффект при снятии носителя (Haste: вялость).
 */
export interface PotionSpellEffectOption {
  key: string;
  allowStripOnEnd?: boolean;
}

export const POTION_SPELL_EFFECTS: readonly PotionSpellEffectOption[] = [
  { key: 'XPHB:Haste', allowStripOnEnd: true },
  { key: 'XPHB:Fly' },
  { key: 'XPHB:Greater Invisibility' },
  { key: 'XPHB:Invisibility' },
  { key: 'XPHB:Bless' },
  { key: 'XPHB:Blur' },
  { key: 'XPHB:Shield of Faith' },
  { key: 'XPHB:Stoneskin' },
  { key: 'XPHB:Longstrider' },
  { key: 'XPHB:Expeditious Retreat' },
  { key: 'XPHB:Barkskin' },
  { key: 'XPHB:Mage Armor' },
  { key: 'XPHB:Darkvision' },
  { key: 'XPHB:See Invisibility' },
  { key: 'XPHB:Death Ward' },
  { key: 'XPHB:Freedom of Movement' },
  { key: 'XPHB:Protection from Poison' },
  { key: 'XPHB:Aid' },
  { key: 'XPHB:Mirror Image' },
  { key: 'XPHB:Armor of Agathys' },
  { key: 'XPHB:Guidance' },
];

export function potionSpellEffectOption(key: string): PotionSpellEffectOption | undefined {
  return POTION_SPELL_EFFECTS.find((option) => option.key === key);
}

/** Ключ ресурса зарядов экземпляра предмета. */
export function itemChargeKey(itemId: string): string {
  return `item:${itemId}`;
}

/** Ключ ресурса именованного использования предмета (`1/рассвет`): `item:<id>:use:<useId>`. */
export function itemUseKey(itemId: string, useId: string): string {
  return `item:${itemId}:use:${useId}`;
}

/**
 * Ключ динамического эффекта активного действия предмета: `item:<id>:<actionId>`.
 * Живёт, пока предмет надет; снимается при раздетании и действием `endAction`.
 */
export function itemActionEffectKey(itemId: string, actionId: string): string {
  return `item:${itemId}:${actionId}`;
}

/** Владелец динамического эффекта предмета по sourceKey (`item:<id>#<n>` — пассивный, `item:<id>:<actionId>` — активный). */
export function itemEffectOwner(key: string): { itemId: string; passive: boolean } | undefined {
  if (!key.startsWith('item:')) return undefined;
  const rest = key.slice('item:'.length);
  const hash = rest.indexOf('#');
  if (hash > 0) return { itemId: rest.slice(0, hash), passive: true };
  const colon = rest.indexOf(':');
  if (colon > 0) return { itemId: rest.slice(0, colon), passive: false };
  return undefined;
}

/**
 * `ItemEffectDef` → `AutomationEffect`: имя по умолчанию — имя предмета, длительность —
 * постоянная, модификаторы — пустой список; `hidden` включает скрытые пассивные эффекты.
 */
export function itemEffectToAutomation(name: string, def: ItemEffectDef, opts: { hidden?: boolean } = {}): AutomationEffect {
  const effect = structuredClone(def) as ItemEffectDef;
  return {
    ...effect,
    name: effect.name ?? name,
    duration: effect.duration ?? { type: 'permanent' },
    modifiers: (effect.modifiers ?? []).map((mod) => ({
      ...mod,
      ...(mod.filter ? { filter: { ...mod.filter } } : {}),
    })),
    ...(opts.hidden ? { hidden: true } : {}),
  };
}

/** Умножение костей выражения на число зарядов (`2d10` × 2 → `4d10`); модификаторы не трогаются. */
export function scaleItemDiceByCharges(dice: string, charges: number): string {
  const n = Math.max(1, Math.round(charges));
  if (n === 1) return dice;
  return dice.replace(/(\d*)d(\d+)/gi, (_match, count: string, sides: string) => `${(count ? Number(count) : 1) * n}d${sides}`);
}

/** Ключ действия предмета для `action:use`: `item:<instanceId>:<actionId>`. */
export function itemActionKey(itemId: string, actionId: string): string {
  return `item:${itemId}:${actionId}`;
}

/** id действия «применить расходник» (зелье/граната) для предмета инвентаря. */
export function consumableUseActionId(item: Pick<InventoryItem, 'id'>): string {
  return itemActionKey(item.id, 'use');
}

export function parseItemActionKey(id: string): { itemId: string; actionId: string } | undefined {
  if (!id.startsWith('item:')) return undefined;
  const rest = id.slice('item:'.length);
  const sep = rest.indexOf(':');
  if (sep <= 0 || sep >= rest.length - 1) return undefined;
  return { itemId: rest.slice(0, sep), actionId: rest.slice(sep + 1) };
}

/** Вместимость слота: два кольца, остальные по одному. */
export function itemSlotCapacity(slot: ItemSlot): number {
  return slot === 'ring' ? 2 : 1;
}

/** Количество в стопке расходника (минимум 1). */
export function itemQty(item: Pick<InventoryItem, 'qty'>): number {
  const qty = item.qty;
  return typeof qty === 'number' && Number.isFinite(qty) ? Math.max(1, Math.round(qty)) : 1;
}

export type GiveItemIssue = 'notFound' | 'notInBackpack' | 'badQty';

/**
 * Забрать предмет из рюкзака для передачи: только не надетое и не на поясе,
 * из стопки можно взять часть (1..qty). Возвращает новый инвентарь и переданную стопку.
 */
export function takeInventoryItemForGive(
  inventory: readonly InventoryItem[],
  itemId: string,
  qtyRaw: unknown,
  customItems?: readonly ItemDef[] | null
): { ok: true; inventory: InventoryItem[]; key: string; qty: number } | { ok: false; issue: GiveItemIssue } {
  const item = inventory.find((entry) => entry.id === itemId);
  if (!item) return { ok: false, issue: 'notFound' };
  const def = findItemDef(item.key, customItems);
  if (!def) return { ok: false, issue: 'notFound' };
  if (item.equipped || item.beltSlot) return { ok: false, issue: 'notInBackpack' };
  const qty = Number(qtyRaw);
  if (!Number.isInteger(qty) || qty < 1) return { ok: false, issue: 'badQty' };
  if (!def.consumable) {
    if (qty !== 1) return { ok: false, issue: 'badQty' };
    return {
      ok: true,
      inventory: inventory.filter((entry) => entry.id !== itemId).map((entry) => ({ ...entry })),
      key: def.key,
      qty: 1,
    };
  }
  const stack = itemQty(item);
  if (qty > stack) return { ok: false, issue: 'badQty' };
  const left = stack - qty;
  const next = inventory.flatMap((entry) => {
    if (entry.id !== itemId) return [{ ...entry }];
    return left > 0 ? [{ ...entry, qty: left }] : [];
  });
  return { ok: true, inventory: next, key: def.key, qty };
}

/** Разница инвентарей до/после изменения: для вливания в открытый черновик листа. */
export function inventoryDelta(before: readonly InventoryItem[], after: readonly InventoryItem[]): InventoryDelta {
  const beforeById = new Map(before.map((item) => [item.id, item]));
  const afterIds = new Set(after.map((item) => item.id));
  const updated: InventoryDelta['updated'] = [];
  const added: InventoryDelta['added'] = [];
  for (const item of after) {
    const prev = beforeById.get(item.id);
    if (!prev) {
      added.push({ ...item });
    } else if (itemQty(prev) !== itemQty(item)) {
      updated.push({ id: item.id, qty: itemQty(item) });
    }
  }
  const removed = before.filter((item) => !afterIds.has(item.id)).map((item) => item.id);
  return { updated, added, removed };
}

/** Расходник в слоте быстрого доступа пояса (1/2). */
export function beltConsumable(inventory: readonly InventoryItem[] | undefined, slot: BeltSlot): InventoryItem | undefined {
  return (inventory ?? []).find((item) => item.beltSlot === slot && itemByKey(item.key)?.consumable);
}

/** Один эффект `ItemUseEffectDef` → `AutomationEffect` (общий рантайм-формат эффектов). */
export function itemUseEffectToAutomation(name: string, effect: ItemUseEffectDef): AutomationEffect {
  const rounds = effect.durationRounds;
  const abilitySet = effect.abilitySet
    ? Object.fromEntries(
        Object.entries(effect.abilitySet).filter(([, value]) => typeof value === 'number' && Number.isFinite(value))
      )
    : undefined;
  return {
    name,
    duration:
      typeof rounds === 'number' && Number.isFinite(rounds) && rounds > 0
        ? { type: 'rounds', rounds: Math.round(rounds) }
        : { type: 'permanent' },
    modifiers: (effect.modifiers ?? []).map((mod) => ({
      ...mod,
      ...(mod.filter ? { filter: { ...mod.filter } } : {}),
    })),
    ...(effect.conditions?.length ? { conditions: [...effect.conditions] } : {}),
    ...(effect.conditionImmunities?.length ? { conditionImmunities: [...effect.conditionImmunities] } : {}),
    ...(effect.endsOnConditions?.length ? { endsOnConditions: [...effect.endsOnConditions] } : {}),
    ...(typeof effect.tempHp === 'number' && Number.isFinite(effect.tempHp) && effect.tempHp > 0
      ? { tempHp: Math.round(effect.tempHp) }
      : {}),
    ...(abilitySet && Object.keys(abilitySet).length ? { abilitySet } : {}),
    ...(effect.triggers?.length ? { triggers: structuredClone(effect.triggers) } : {}),
    ...(effect.actions?.length ? { actions: structuredClone(effect.actions) } : {}),
    ...(effect.charges ? { charges: structuredClone(effect.charges) } : {}),
    ...(typeof effect.fixedDc === 'number' && Number.isFinite(effect.fixedDc) ? { fixedDc: effect.fixedDc } : {}),
    ...(effect.maximizeHitDice === true ? { maximizeHitDice: true } : {}),
  };
}

/** Все эффекты расходника (одиночный `effect` + массив `effects` конструктора). */
export function itemUseEffectDefs(def: ItemDef): AutomationEffect[] {
  const list = [...(def.use?.effect ? [def.use.effect] : []), ...(def.use?.effects ?? [])];
  return list.map((effect) => itemUseEffectToAutomation(def.name, effect));
}

/** Все ссылки на эффекты заклинаний (одиночная `spellEffect` + массив `spellEffects`). */
export function itemUseSpellEffectDefs(def: ItemDef): ItemSpellEffectDef[] {
  return [...(def.use?.spellEffect ? [def.use.spellEffect] : []), ...(def.use?.spellEffects ?? [])];
}

/**
 * Первый эффект расходника для наложения на выпившего (сопротивление урону и т.п.).
 * null — у предмета нет длительного эффекта.
 */
export function itemUseEffectDef(def: ItemDef): AutomationEffect | null {
  return itemUseEffectDefs(def)[0] ?? null;
}

/** Применяет `abilitySet` (максимум) к характеристикам: ниже базового не опускает. */
export function applyAbilitySet(
  base: Record<AbilityKey, number>,
  set: Partial<Record<AbilityKey, number>> | undefined
): Record<AbilityKey, number> {
  if (!set) return base;
  let out = base;
  for (const key of Object.keys(set) as AbilityKey[]) {
    const value = set[key];
    if (typeof value === 'number' && Number.isFinite(value) && Math.round(value) > (out[key] ?? 0)) {
      if (out === base) out = { ...base };
      out[key] = Math.round(value);
    }
  }
  return out;
}

/** Прибавляет бонус к характеристике с потолком (база выше потолка не понижается). */
export function applyAbilityBonus(
  base: Record<AbilityKey, number>,
  bonus: Partial<Record<AbilityKey, { value: number; max?: number }>> | undefined
): Record<AbilityKey, number> {
  if (!bonus) return base;
  let out = base;
  for (const key of Object.keys(bonus) as AbilityKey[]) {
    const entry = bonus[key];
    if (!entry || !Number.isFinite(entry.value) || entry.value === 0) continue;
    const current = out[key] ?? 0;
    const max = entry.max ?? Infinity;
    if (current >= max) continue;
    const next = Math.max(current, Math.min(max, current + Math.round(entry.value)));
    if (next !== current) {
      if (out === base) out = { ...base };
      out[key] = next;
    }
  }
  return out;
}

/** Учитывает `abilitySet` активных эффектов токена (берётся максимум с базой). */
export function applyEffectAbilitySets(
  base: Record<AbilityKey, number> | undefined,
  effects: readonly { abilitySet?: Partial<Record<AbilityKey, number>> }[] | undefined
): Record<AbilityKey, number> | undefined {
  if (!base) return undefined;
  let out = base;
  for (const effect of effects ?? []) out = applyAbilitySet(out, effect.abilitySet);
  return out;
}

/** Прибавки к характеристикам от надетых предметов произвольного инвентаря (`abilitySet`/`abilityBonus`). */
export function applyInventoryAbilities(
  base: Record<AbilityKey, number> | undefined,
  inventory: readonly InventoryItem[] | undefined,
  customItems?: readonly ItemDef[] | null
): Record<AbilityKey, number> | undefined {
  if (!base) return undefined;
  let out = base;
  for (const item of inventory ?? []) {
    if (!item.equipped) continue;
    const mechanics = findItemDef(item.key, customItems)?.mechanics;
    for (const effect of mechanics?.effects ?? []) out = applyAbilitySet(out, effect.abilitySet);
    out = applyAbilityBonus(out, mechanics?.abilityBonus);
  }
  return out;
}

/**
 * Эффективные характеристики персонажа: базовые из листа + надетые предметы
 * с `abilitySet`/`abilityBonus` (берётся наибольшее значение; ниже базового не опускает).
 */
export function effectiveAbilities(
  sheet?: { abilities: Record<AbilityKey, number>; inventory?: InventoryItem[] } | null,
  effects?: readonly { abilitySet?: Partial<Record<AbilityKey, number>> }[] | null,
  customItems?: readonly ItemDef[] | null
): Record<AbilityKey, number> {
  if (!sheet) return {} as Record<AbilityKey, number>;
  let out: Record<AbilityKey, number> = { ...DEFAULT_ABILITIES, ...(sheet.abilities ?? {}) };
  out = applyInventoryAbilities(out, sheet.inventory, customItems) ?? out;
  for (const effect of effects ?? []) out = applyAbilitySet(out, effect.abilitySet);
  return out;
}

/** Эффективные характеристики токена-монстра: статблок + скрытые эффекты + надетые предметы. */
export function effectiveTokenAbilities(
  token: Pick<Token, 'statblock' | 'effects' | 'inventory'> | null | undefined,
  customItems?: readonly ItemDef[] | null
): Record<AbilityKey, number> | undefined {
  if (!token) return undefined;
  return applyInventoryAbilities(
    applyEffectAbilitySets(token.statblock?.abilities, token.effects),
    token.inventory,
    customItems
  );
}


/** Сколько предметов слота уже надето (по каталогу; неизвестные ключи пропускаются). */
export function equippedSlotCounts(
  inventory: readonly InventoryItem[] | undefined
): Partial<Record<ItemSlot, number>> {
  const counts: Partial<Record<ItemSlot, number>> = {};
  for (const item of inventory ?? []) {
    if (!item.equipped) continue;
    const slot = itemByKey(item.key)?.slot;
    if (!slot) continue;
    counts[slot] = (counts[slot] ?? 0) + 1;
  }
  return counts;
}

export interface ItemEffectSpec {
  sourceKey: string;
  effectDef: AutomationEffect;
}

/**
 * Пассивные эффекты надетых предметов: сервер накладывает их скрытыми
 * эффектами на все токены персонажа (`item:<instanceId>#<n>`).
 */
export function equippedItemEffects(
  inventory: readonly InventoryItem[] | undefined,
  customItems?: readonly ItemDef[] | null
): ItemEffectSpec[] {
  const out: ItemEffectSpec[] = [];
  for (const item of inventory ?? []) {
    if (!item.equipped) continue;
    const def = findItemDef(item.key, customItems);
    if (!def || def.consumable) continue;
    const effectDefs: ItemEffectDef[] = (def.mechanics.effects ?? []).map((effect) => structuredClone(effect));
    // Предмет-оружие (посох): бонус к атаке/урону этим оружием и магический тип его атак.
    if (def.weapon) {
      const first = effectDefs[0] ?? { modifiers: [] };
      const mods = [...(first.modifiers ?? [])];
      if (def.weapon.bonus) {
        const filter = { weapon: true, weaponKey: def.weapon.weaponKey };
        mods.push({ target: 'attack', mode: 'add', value: def.weapon.bonus, filter });
        mods.push({ target: 'damage', mode: 'add', value: def.weapon.bonus, filter });
      }
      if (def.weapon.extraDamage) {
        mods.push({
          target: 'damage',
          mode: 'add',
          value: def.weapon.extraDamage,
          filter: { weapon: true, weaponKey: def.weapon.weaponKey },
        });
      }
      // Магический тип урона — по чекбоксу «Магические атаки» (`weapon.magic`).
      const keys = def.weapon.magic
        ? [...new Set([...(first.magicWeaponKeys ?? []), def.weapon.weaponKey])]
        : first.magicWeaponKeys;
      // Sword of Kas и подобные: крит на 19–20 только атаками этим оружием.
      const critThreshold = def.weapon.critThreshold;
      const critKeys = critThreshold
        ? [...new Set([...(first.critThresholdWeapons ?? []), def.weapon.weaponKey])]
        : first.critThresholdWeapons;
      // Замена характеристики атаки/урона (Lute/кастомное оружие) — только этим оружием.
      const attackAbility = def.weapon.attackAbility;
      const abilityKeys = attackAbility
        ? [...new Set([...(first.attackAbilityWeapons ?? []), def.weapon.weaponKey])]
        : first.attackAbilityWeapons;
      effectDefs[0] = {
        ...first,
        modifiers: mods,
        ...(keys?.length ? { magicWeaponKeys: keys } : {}),
        ...(critThreshold ? { critThreshold } : {}),
        ...(critKeys?.length && critThreshold ? { critThresholdWeapons: critKeys } : {}),
        ...(attackAbility ? { attackAbility } : {}),
        ...(abilityKeys?.length && attackAbility ? { attackAbilityWeapons: abilityKeys } : {}),
      };
    }
    // Броня с пометкой stealth: помеха Ловкости (Скрытность), пока надета.
    if (def.armor?.stealthDisadvantage === true) {
      const stealth = { target: 'check' as const, mode: 'disadvantage' as const, filter: { skill: 'stealth' } };
      const first = effectDefs[0];
      if (first) {
        effectDefs[0] = { ...first, modifiers: [...(first.modifiers ?? []), stealth] };
      } else {
        effectDefs.push({ modifiers: [stealth] });
      }
    }
    effectDefs.forEach((effect, index) => {
      out.push({
        sourceKey: `item:${item.id}#${index}`,
        effectDef: itemEffectToAutomation(def.name, effect, { hidden: true }),
      });
    });
  }
  return out;
}
