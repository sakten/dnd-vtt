import {
  altitudeDiffers,
  distanceWithAltitude,
  gridDistanceFeet,
  handOf,
  loadoutOf,
  spellWeaponEntry,
  tokenVisibleFrom,
  wallsWithZones,
  weaponContextOf,
} from 'shared/rules';
import { actorStats } from '../../../room/actor';
import { sheetOfToken } from '../../../room/helpers';
import { HANDLED, type SpellValidationContext, type SpellValidationResult } from './context';

/** Клинок-кантрип (Green-Flame/Booming Blade, True Strike): оружие в руке и цель в досягаемости. */
export function weaponAttackStep(ctx: SpellValidationContext): SpellValidationResult {
  const { room, caster, def, targets, map, grid } = ctx;
  if (!def.weaponAttack) return undefined;
  const sheet = sheetOfToken(room, caster).sheet;
  const loadout = loadoutOf({
    attacks: sheet?.attacks,
    hands: sheet?.hands,
    inventory: sheet?.inventory,
    customItems: room.customItems,
    effects: caster.effects,
    ...weaponContextOf(sheet),
  });
  const held = sheet ? handOf(loadout, 'right') : undefined;
  if (!held) return { code: 'noHeldWeapon' };
  if (!targets[0]) return { code: 'spellNoTarget' };
  const feet = distanceWithAltitude(gridDistanceFeet(caster, targets[0], grid.size), caster, targets[0]);
  // True Strike: на дальней дистанции — дальняя (метательная) запись того же оружия.
  const used = def.weaponAttack.anyWeapon ? spellWeaponEntry(loadout, feet) ?? held : held;
  // True Strike бьёт и дальним оружием; остальные клинки — только ближним.
  if (!def.weaponAttack.anyWeapon && used.rangeType !== 'melee') return { code: 'noHeldWeapon' };
  if (used.rangeType === 'melee' && altitudeDiffers(caster, targets[0])) {
    return { code: 'attackOutOfReach', params: { feet: Math.round(feet) } };
  }
  // Пустые формулы оружия: атака не состоится — отказ до списания действия.
  if (!used.hit.trim() && !used.damage.trim()) return { code: 'weaponUnusable' };
  const maxFeet = def.weaponAttack.anyWeapon
    ? used.rangeLong || used.rangeNormal || 5
    : used.rangeNormal || 5;
  if (feet > maxFeet) return { code: 'outOfRange', params: { feet: Math.round(feet) } };
  if (map && targets[0].id !== caster.id && !tokenVisibleFrom(caster, targets[0], wallsWithZones(map.walls, map.zones, grid), grid)) {
    return { code: 'noClearPath' };
  }
  return HANDLED;
}

/** Бафф оружия (Shillelagh): в руке (или хотя бы в листе) должна быть дубинка/посох. */
export function weaponOverrideStep(ctx: SpellValidationContext): SpellValidationResult {
  const { room, caster, def } = ctx;
  const weaponOverride = def.effects?.find((d) => d.weaponOverride)?.weaponOverride;
  if (!weaponOverride) return undefined;
  const sheet = sheetOfToken(room, caster).sheet;
  const loadout = loadoutOf({
    attacks: sheet?.attacks ?? actorStats(room, caster).attacks,
    hands: sheet?.hands,
    inventory: sheet?.inventory,
    customItems: room.customItems,
    effects: caster.effects,
    ...weaponContextOf(sheet),
  });
  const held = [handOf(loadout, 'right'), handOf(loadout, 'left')].filter((a) => !!a);
  const candidates = held.length ? held : loadout.attacks;
  if (!candidates.some((a) => a.weaponKey && weaponOverride.weapons.includes(a.weaponKey))) {
    return { code: 'noClubOrStaff' };
  }
  return undefined;
}
