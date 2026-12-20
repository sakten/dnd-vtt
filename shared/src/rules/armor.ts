import { abilityMod, statNumber, type AbilityKey } from '../domain/core';
import type { CharacterSheet } from '../domain/sheet';
import type { ItemArmorDef, ItemDef } from '../domain/items';
import { effectiveAbilities, findItemDef } from './items';

/** Ручной AC: только при явном `acManual: true`; иначе — расчёт по правилам. */
export function isManualAc(sheet: Pick<CharacterSheet, 'acManual'> | null | undefined): boolean {
  return sheet?.acManual === true;
}

type AcSheet = Pick<CharacterSheet, 'abilities' | 'inventory'> & Partial<Pick<CharacterSheet, 'ac' | 'acManual'>>;

/** Надетые доспех (тело) и щит (левая рука) — паспорта из каталога и кастомов комнаты. */
export function equippedArmor(
  sheet: Pick<CharacterSheet, 'inventory'>,
  customItems?: readonly ItemDef[] | null
): {
  armor?: ItemArmorDef;
  shield?: ItemArmorDef;
} {
  let armor: ItemArmorDef | undefined;
  let shield: ItemArmorDef | undefined;
  for (const item of sheet.inventory ?? []) {
    if (!item.equipped) continue;
    const def = findItemDef(item.key, customItems);
    const pass = def?.armor;
    if (!pass) continue;
    if (pass.category === 'shield') {
      if (item.hand === 'left') shield = pass;
    } else if (def.slot === 'armor') {
      armor = pass;
    }
  }
  return { armor, shield };
}

/**
 * Базовый AC листа без модификаторов эффектов:
 * - ручной режим (`acManual === true`) — значение поля `ac`;
 * - авто — доспех (лёгкий +Лов, средний +Лов не выше 2, тяжёлый без Лов) + щит,
 *   без доспеха 10 + Ловкость.
 */
export function sheetBaseAc(
  sheet: AcSheet & { ac: string },
  abilities?: Partial<Record<AbilityKey, number>>,
  customItems?: readonly ItemDef[] | null
): number {
  if (sheet.acManual === true) return statNumber(sheet.ac);
  const abil = abilities ?? effectiveAbilities(sheet as Pick<CharacterSheet, 'abilities' | 'inventory'>);
  const dexMod = abilityMod(abil.dex ?? 10);
  const { armor, shield } = equippedArmor(sheet, customItems);
  let base: number;
  if (armor) {
    const dex =
      armor.category === 'light'
        ? dexMod
        : armor.category === 'medium'
          ? Math.min(dexMod, armor.dexMax ?? 2)
          : 0;
    base = armor.baseAc + dex;
  } else {
    base = 10 + dexMod;
  }
  if (shield) base += shield.baseAc;
  return Math.max(0, base);
}
