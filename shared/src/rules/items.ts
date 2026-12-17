import raw from '../data/items.json';
import type { AutomationEffect } from '../domain/automation';
import { DEFAULT_ABILITIES, type AbilityKey } from '../domain/core';
import type { BeltSlot, InventoryItem, ItemDef, ItemSlot, ItemSpellEffectDef, ItemUseEffectDef } from '../domain/items';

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

/** Старая авто-заглушка описания кастомного зелья (до появления авто-блока). */
export function legacyCustomItemDescription(name: string): string {
  return `Зелье «${name.trim()}».`;
}

/** true, если сохранённое описание — старая авто-заглушка, а не текст ДМ. */
export function isLegacyCustomItemDescription(description: string, name: string): boolean {
  return description.trim() === legacyCustomItemDescription(name);
}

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

/** Ключ динамического эффекта предмета (Кольцо невидимости): `item-invis:<instanceId>`. */
export function itemInvisibilityKey(itemId: string): string {
  return `item-invis:${itemId}`;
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

/** Расходник в слоте быстрого доступа пояса (1/2). */
export function beltConsumable(inventory: readonly InventoryItem[] | undefined, slot: BeltSlot): InventoryItem | undefined {
  return (inventory ?? []).find((item) => item.beltSlot === slot && itemByKey(item.key)?.consumable);
}

/** Один эффект `ItemUseEffectDef` → `AutomationEffect` (общий рантайм-формат эффектов). */
function useEffectToAutomation(name: string, effect: ItemUseEffectDef): AutomationEffect {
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
  };
}

/** Все эффекты расходника (одиночный `effect` + массив `effects` конструктора). */
export function itemUseEffectDefs(def: ItemDef): AutomationEffect[] {
  const list = [...(def.use?.effect ? [def.use.effect] : []), ...(def.use?.effects ?? [])];
  return list.map((effect) => useEffectToAutomation(def.name, effect));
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

/**
 * Эффективные характеристики персонажа: базовые из листа + надетые предметы
 * с `abilitySet` (берётся наибольшее значение; ниже базового не опускает).
 */
export function effectiveAbilities(
  sheet?: { abilities: Record<AbilityKey, number>; inventory?: InventoryItem[] } | null,
  effects?: readonly { abilitySet?: Partial<Record<AbilityKey, number>> }[] | null
): Record<AbilityKey, number> {
  if (!sheet) return {} as Record<AbilityKey, number>;
  let out: Record<AbilityKey, number> = { ...DEFAULT_ABILITIES, ...(sheet.abilities ?? {}) };
  for (const item of sheet.inventory ?? []) {
    if (!item.equipped) continue;
    out = applyAbilitySet(out, itemByKey(item.key)?.mechanics.abilitySet);
  }
  for (const effect of effects ?? []) out = applyAbilitySet(out, effect.abilitySet);
  return out;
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
  inventory: readonly InventoryItem[] | undefined
): ItemEffectSpec[] {
  const out: ItemEffectSpec[] = [];
  for (const item of inventory ?? []) {
    if (!item.equipped) continue;
    const def = itemByKey(item.key);
    if (!def || def.consumable) continue;
    const mechanics = def.mechanics;
    const modifiers = mechanics.modifiers ?? [];
    if (
      !modifiers.length &&
      !mechanics.senses?.length &&
      !mechanics.senseBonus?.length &&
      !mechanics.conditionImmunities?.length
    ) {
      continue;
    }
    out.push({
      sourceKey: `item:${item.id}#0`,
      effectDef: {
        name: def.name,
        duration: { type: 'permanent' },
        modifiers: modifiers.map((mod) => ({
          target: mod.target,
          mode: mod.mode,
          ...(mod.value !== undefined ? { value: mod.value } : {}),
          ...(mod.min !== undefined ? { min: mod.min } : {}),
          ...(mod.filter ? { filter: { ...mod.filter } } : {}),
        })),
        ...(mechanics.senses?.length ? { senses: mechanics.senses.map((sense) => ({ ...sense })) } : {}),
        ...(mechanics.senseBonus?.length
          ? { senseBonus: mechanics.senseBonus.map((sense) => ({ ...sense })) }
          : {}),
        ...(mechanics.conditionImmunities?.length
          ? { conditionImmunities: [...mechanics.conditionImmunities] }
          : {}),
        hidden: true,
      },
    });
  }
  return out;
}
