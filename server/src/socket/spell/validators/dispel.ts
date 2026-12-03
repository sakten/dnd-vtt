import { gridDistanceFeet, metamagicRangeFeet } from 'shared/rules';
import { dispellableEffects, zoneSpellLevel } from '../../../room/dispel';
import { HANDLED, type SpellValidationContext, type SpellValidationResult } from './context';

/** Dispel Magic: существо с заклинаниями или зона-заклинание; иначе ячейка не тратится. */
export function dispelStep(ctx: SpellValidationContext): SpellValidationResult {
  const { room, input, caster, spell, def, targets, invocations, map, grid } = ctx;
  if (def.utility?.kind !== 'dispel') return undefined;
  const range = metamagicRangeFeet(spell, invocations, input.metamagic?.key) ?? 120;
  if (input.dispelZoneId) {
    const zone = map?.zones?.find((z) => z.id === input.dispelZoneId);
    if (!zone) return { code: 'spellNoTarget' };
    if (zoneSpellLevel(room, zone) === undefined) return { code: 'nothingToDispel' };
    const feet = (Math.hypot(zone.origin.x - caster.x, zone.origin.y - caster.y) / grid.size) * 5;
    if (feet > range) return { code: 'outOfRange', params: { feet: Math.round(feet) } };
    return HANDLED;
  }
  for (const target of targets) {
    if (target.id === caster.id) continue;
    const feet = gridDistanceFeet(caster, target, grid.size);
    if (feet > range) return { code: 'outOfRange', params: { feet: Math.round(feet) } };
  }
  if (!targets.some((t) => dispellableEffects(room, t).length > 0)) return { code: 'nothingToDispel' };
  return HANDLED;
}
