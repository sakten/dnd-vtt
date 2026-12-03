import {
  cellNearTargetFeet,
  creatureTargetIssue,
  distanceWithAltitude,
  gridDistanceFeet,
  metamagicRangeFeet,
  pointCell,
  spellIsSelf,
  tokenVisibleFrom,
  wallsWithZones,
} from 'shared/rules';
import { HANDLED, type SpellValidationContext, type SpellValidationResult } from './context';

/** Цели уже собраны из области — общий range/LOS для них не применяем. */
export function areaStep(ctx: SpellValidationContext): SpellValidationResult {
  return ctx.input.area ? HANDLED : undefined;
}

/** Creature-таргетинг: от кастера (Eyebite) или от точки каста (сила Spiritual Weapon). */
export function creatureTargetingStep(ctx: SpellValidationContext): SpellValidationResult {
  const { input, caster, def, targets, map, grid } = ctx;
  if (def.targeting?.kind !== 'creature') return undefined;
  const range = def.targeting.range ?? 5;
  if ((def.targeting.from ?? 'caster') === 'origin') {
    if (!input.origin) return { code: 'noAreaPoint' };
    const cell = pointCell(input.origin, grid);
    for (const target of targets) {
      const feet = cellNearTargetFeet(cell.cx, cell.cy, target, grid);
      if (feet > range) return { code: 'outOfRange', params: { feet } };
    }
    return HANDLED;
  }
  for (const target of targets) {
    if (target.id === caster.id) continue;
    const feet = distanceWithAltitude(gridDistanceFeet(caster, target, grid.size), caster, target);
    if (feet > range) return { code: 'outOfRange', params: { feet: Math.round(feet) } };
    if (map && !tokenVisibleFrom(caster, target, wallsWithZones(map.walls, map.zones, grid), grid)) {
      return { code: 'noClearPath' };
    }
  }
  return HANDLED;
}

/** Общий range/LOS для обычных creature-целей (не area и не creature-targeting). */
export function generalRangeStep(ctx: SpellValidationContext): SpellValidationResult {
  const { input, caster, spell, targets, invocations, map, grid } = ctx;
  const rangeFeet = metamagicRangeFeet(spell, invocations, input.metamagic?.key);
  if (rangeFeet === null || spellIsSelf(spell)) return HANDLED;
  for (const target of targets) {
    if (target.id === caster.id) continue;
    const issue = creatureTargetIssue(caster, target, wallsWithZones(map?.walls ?? [], map?.zones, grid), grid, rangeFeet);
    if (issue?.code === 'outOfRange') return { code: 'outOfRange', params: { feet: Math.round(issue.feet) } };
    if (issue) return { code: issue.code };
  }
  return HANDLED;
}
