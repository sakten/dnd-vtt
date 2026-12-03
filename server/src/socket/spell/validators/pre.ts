import {
  CAT_SPRING_KEY,
  crossesWalls,
  isThinWallSpell,
  metamagicRangeFeet,
  silencedByZones,
  SUBTLE_SPELL_KEY,
  wallPathIssue,
  wallsWithZones,
} from 'shared/rules';
import { catSpringIssue } from '../../catSpringIssue';
import { HANDLED, type SpellValidationContext, type SpellValidationResult } from './context';

/** Cat's Spring: цель проверяется от точки прыжка, а не от текущей позиции. */
export function catSpringStep(ctx: SpellValidationContext): SpellValidationResult {
  if (ctx.spell.key !== CAT_SPRING_KEY) return undefined;
  return catSpringIssue(ctx.room, ctx.input) ?? HANDLED;
}

/** Молчание (Silence, Jallarzi): под зоной нельзя кастовать с вербальным компонентом. */
export function silenceStep(ctx: SpellValidationContext): SpellValidationResult {
  const { input, caster, spell, map, grid } = ctx;
  if (
    map &&
    input.metamagic?.key !== SUBTLE_SPELL_KEY &&
    silencedByZones(spell, caster, map.zones, grid, map.walls)
  ) {
    return { code: 'silenced' };
  }
  return undefined;
}

/** Тонкая стена цепочкой (Wall of Ice): непрерывность, 45°, лимит и дистанция каждой панели. */
export function wallPathStep(ctx: SpellValidationContext): SpellValidationResult {
  const { input, spell, caster, invocations, grid } = ctx;
  if (!isThinWallSpell(spell.key) || !input.path?.length) return undefined;
  const issue = wallPathIssue(
    input.path,
    spell.key,
    caster,
    grid,
    metamagicRangeFeet(spell, invocations, input.metamagic?.key)
  );
  if (issue?.code === 'outOfRange') return { code: 'outOfRange', params: { feet: issue.feet ?? 0 } };
  if (issue) return { code: 'wallPathBad' };
  return HANDLED;
}

/** Зона от точки без режима области (Faithful Hound): точка в пределах дистанции и видна кастеру. */
export function zonePointStep(ctx: SpellValidationContext): SpellValidationResult {
  const { input, spell, caster, def, invocations, map, grid } = ctx;
  if (!def.zone || def.zone.origin !== 'point' || !input.origin || input.area) return undefined;
  const feet = (Math.hypot(input.origin.x - caster.x, input.origin.y - caster.y) / grid.size) * 5;
  const range = metamagicRangeFeet(spell, invocations, input.metamagic?.key);
  if (range !== null && feet > range) return { code: 'outOfRange', params: { feet: Math.round(feet) } };
  if (map && crossesWalls(caster, input.origin, wallsWithZones(map.walls, map.zones, grid), 'action')) {
    return { code: 'noClearPath' };
  }
  return undefined;
}
