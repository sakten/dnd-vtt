import { sizeAtMost } from 'shared/domain';
import {
  cellNearTargetFeet,
  gridDistanceFeet,
  metamagicRangeFeet,
  nearestTarget,
  passengerIssue,
  pointCell,
  tokenVisibleFrom,
  wallsWithZones,
} from 'shared/rules';
import { teleportIssue } from '../../../room/teleport';
import { HANDLED, type SpellValidationContext, type SpellValidationResult } from './context';

/** Телепорт (Misty Step): точка в пределах дистанции, свободна и видна кастеру. */
export function teleportStep(ctx: SpellValidationContext): SpellValidationResult {
  const { room, input, caster, def, map, grid } = ctx;
  if (def.utility?.kind !== 'teleport') return undefined;
  if (!input.origin) return { code: 'noAreaPoint' };
  const issue = teleportIssue(room, input.mapId, caster, input.origin, def.utility.amount ?? 30, undefined, {
    skipSight: !!def.utility.ignoreSight,
  });
  const recoverable = !!def.utility.blockedDamage && issue?.code === 'teleportNoSpace';
  if (issue && !recoverable) return issue;
  const plan = def.utility.passenger;
  if (plan && input.passengerId) {
    if (input.passengerId === caster.id) return { code: 'spellNoTarget' };
    const passenger = map?.tokens.find((t) => t.id === input.passengerId);
    if (!map || !passenger) return { code: 'spellNoTarget' };
    const passengerInvalid = passengerIssue(caster, passenger, grid, plan);
    if (passengerInvalid) return passengerInvalid;
  }
  return HANDLED;
}

/** Steel Wind Strike: точка телепорта — рядом с любой из выбранных целей (правила клеток). */
export function teleportAfterStep(ctx: SpellValidationContext): SpellValidationResult {
  const { room, input, caster, def, targets, grid } = ctx;
  if (!def.teleportAfter) return undefined;
  if (!input.origin) return { code: 'noAreaPoint' };
  const anchor = nearestTarget(input.origin, targets);
  if (!anchor) return { code: 'spellNoTarget' };
  const cell = pointCell(input.origin, grid);
  const feet = cellNearTargetFeet(cell.cx, cell.cy, anchor, grid);
  if (feet > def.teleportAfter.feet) return { code: 'outOfRange', params: { feet } };
  return (
    teleportIssue(room, input.mapId, caster, input.origin, def.teleportAfter.feet, anchor, {
      skipDistance: true,
    }) ?? HANDLED
  );
}

/** Scatter: до N целей в 30 фт; каждая — точка назначения в 120 фт от кастера. */
export function scatterStep(ctx: SpellValidationContext): SpellValidationResult {
  const { room, input, caster, spell, def, invocations, map, grid } = ctx;
  if (def.utility?.kind !== 'scatter') return undefined;
  const placements = input.placements ?? [];
  if (!placements.length || placements.length > (def.utility.targets ?? 5)) return { code: 'spellNoTarget' };
  const sourceFeet = metamagicRangeFeet(spell, invocations, input.metamagic?.key) ?? 30;
  const limit = def.utility.destinationFeet ?? 120;
  for (const placement of placements) {
    const target = map?.tokens.find((t) => t.id === placement.targetId);
    if (!target || !map) return { code: 'spellNoTarget' };
    const toTarget = gridDistanceFeet(caster, target, grid.size);
    if (toTarget > sourceFeet) return { code: 'outOfRange', params: { feet: Math.round(toTarget) } };
    if (target.id !== caster.id && !tokenVisibleFrom(caster, target, wallsWithZones(map.walls, map.zones, grid), grid)) {
      return { code: 'noClearPath' };
    }
    const issue = teleportIssue(room, input.mapId, target, { x: placement.x, y: placement.y }, limit, caster);
    if (issue) return issue;
  }
  return HANDLED;
}

/** Telekinesis: цель до Huge в 60 фт; точка переноса — до 30 фт от цели. */
export function telekinesisStep(ctx: SpellValidationContext): SpellValidationResult {
  const { room, input, caster, spell, def, invocations, map, grid } = ctx;
  if (def.utility?.kind !== 'telekinesis') return undefined;
  const placements = input.placements ?? [];
  if (!placements.length) return { code: 'spellNoTarget' };
  const rangeFeet = metamagicRangeFeet(spell, invocations, input.metamagic?.key) ?? def.targeting?.range ?? 60;
  for (const placement of placements) {
    const target = map?.tokens.find((t) => t.id === placement.targetId);
    if (!target || !map) return { code: 'spellNoTarget' };
    if (def.utility.maxSize && !sizeAtMost(target.cells, def.utility.maxSize)) return { code: 'spellNoTarget' };
    const toTarget = gridDistanceFeet(caster, target, grid.size);
    if (toTarget > rangeFeet) return { code: 'outOfRange', params: { feet: Math.round(toTarget) } };
    if (target.id !== caster.id && !tokenVisibleFrom(caster, target, wallsWithZones(map.walls, map.zones, grid), grid)) {
      return { code: 'noClearPath' };
    }
    const issue = teleportIssue(
      room,
      input.mapId,
      target,
      { x: placement.x, y: placement.y },
      def.utility.amount ?? 30,
      undefined,
      { skipSight: true }
    );
    if (issue) return issue;
  }
  return HANDLED;
}
