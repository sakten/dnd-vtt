import {
  crossesWalls,
  hasInvocation,
  INVOCATION_PACT_KEYS,
  metamagicRangeFeet,
  polymorphFormIssue,
  wallsWithZones,
} from 'shared/rules';
import { actorStats } from '../../../room/actor';
import { sheetOfToken } from '../../../room/helpers';
import { hasFreeSummonSpot, summonEntry, summonFormIssue } from '../../summons';
import { polymorphMaxCr, shapePlacementIssue } from '../../shapeLifecycle';
import { HANDLED, type SpellValidationContext, type SpellValidationResult } from './context';

/** Polymorph: форма-зверь обязательна; CR ≤ CR/уровня цели; место проверяется до списания ячейки. */
export function shapeStep(ctx: SpellValidationContext): SpellValidationResult {
  const { room, input, def, targets } = ctx;
  if (!def.shape?.crByTarget) return undefined;
  if (!targets.length) return { code: 'spellNoTarget' };
  const entry = input.summonKey ? summonEntry(input.summonKey) : undefined;
  if (!entry || entry.type !== 'beast') return { code: 'shapeNoForm' };
  for (const target of targets) {
    const maxCr = polymorphMaxCr(room, target);
    if (maxCr !== undefined && polymorphFormIssue(entry, maxCr)) {
      return { code: 'shapeCrTooHigh', params: { max: maxCr } };
    }
    const placement = shapePlacementIssue(room, input.mapId, target, entry.cells);
    if (placement) return placement;
  }
  return undefined;
}

/** Призыв ставится в точку в пределах дистанции с чистым путём (без цели-существа). */
export function summonStep(ctx: SpellValidationContext): SpellValidationResult {
  const { room, input, caster, spell, def, invocations, grid } = ctx;
  if (def.resolution !== 'summon') return undefined;
  if (!input.origin) return { code: 'noAreaPoint' };
  // Форма фамильяра: обычная — всегда, особая Pact of the Chain — только с инвокацией.
  const key = input.summonKey ?? def.summon?.creature ?? '';
  if (def.summon?.choices) {
    if (!key) return { code: 'summonNoForm' };
    const chain = hasInvocation(sheetOfToken(room, caster).sheet ?? {}, INVOCATION_PACT_KEYS.chain);
    const issue = summonFormIssue(key, chain);
    if (issue) return { code: issue };
  }
  const entry = key ? summonEntry(key) : undefined;
  if (!entry) return { code: 'summonNoForm' };
  const feet = (Math.hypot(input.origin.x - caster.x, input.origin.y - caster.y) / grid.size) * 5;
  const range = metamagicRangeFeet(spell, invocations, input.metamagic?.key);
  if (range !== null && feet > range) return { code: 'outOfRange', params: { feet: Math.round(feet) } };
  if (ctx.map && crossesWalls(caster, input.origin, wallsWithZones(ctx.map.walls, ctx.map.zones, grid), 'action')) {
    return { code: 'noClearPath' };
  }
  if (!hasFreeSummonSpot(room, input.mapId, entry.cells, input.origin)) return { code: 'summonNoSpace' };
  return HANDLED;
}

/** Revivify: цель должна быть мертва; Spare the Dying: цель на 0 HP, не мёртвая и не стабильная. */
export function reviveStep(ctx: SpellValidationContext): SpellValidationResult {
  const { room, def, targets } = ctx;
  if (def.utility?.kind !== 'revive' && def.utility?.kind !== 'stabilize') return undefined;
  if (!targets.length) return { code: 'spellNoTarget' };
  for (const target of targets) {
    const stats = actorStats(room, target);
    const dead = target.conditions.some((c) => c.key === 'dead');
    if (def.utility.kind === 'revive') {
      if (!dead) return { code: 'reviveNotDead' };
      continue;
    }
    if (dead || stats.hp.current > 0) return { code: 'stabilizeNotDying' };
    if (stats.controllerId && room.resources[stats.controllerId]?.hp.stable) return { code: 'alreadyStable' };
  }
  return undefined;
}

/** Lesser/Greater Restoration: у цели есть снимаемое состояние; выбор обязателен, если их 2+. */
export function restorationStep(ctx: SpellValidationContext): SpellValidationResult {
  const { input, def, targets } = ctx;
  if (def.utility?.kind !== 'endCondition') return undefined;
  if (!targets.length) return { code: 'spellNoTarget' };
  const allowed = def.endConditions ?? [];
  for (const target of targets) {
    const present = allowed.filter((key) => target.conditions.some((c) => c.key === key));
    if (!present.length) return { code: 'restoreNoCondition' };
    if (input.condition) {
      if (!present.includes(input.condition as (typeof present)[number])) return { code: 'restoreNoCondition' };
    } else if (present.length > 1) {
      return { code: 'restoreNoChoice' };
    }
  }
  return undefined;
}
