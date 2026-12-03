import { creatureTypeOf } from '../../../room/actor';
import type { SpellValidationContext, SpellValidationResult } from './context';

/** Типы целей: метка, разрешённые типы существ, запрет Dominate на союзниках. */
export function targetRulesStep(ctx: SpellValidationContext): SpellValidationResult {
  const { room, caster, def, targets } = ctx;
  if (def.effects?.some((d) => d.markTarget) && !targets[0]) return { code: 'spellNoTarget' };

  // Тип цели (Dominate Beast/Person и подобные): только разрешённые типы существ.
  if (def.requiresCreatureTypes?.length) {
    for (const target of targets) {
      if (!def.requiresCreatureTypes.includes(creatureTypeOf(room, target) ?? '')) return { code: 'spellNoTarget' };
    }
  }
  // Dominate: на союзников нельзя (нейтральные — можно).
  if (def.effects?.some((d) => d.dominates)) {
    for (const target of targets) {
      if (target.faction !== 'neutral' && target.faction === caster.faction) return { code: 'spellNoTarget' };
    }
  }
  return undefined;
}

/** Атака/спасбросок: должна быть заклинательная характеристика и цель. */
export function rollStatsStep(ctx: SpellValidationContext): SpellValidationResult {
  const { input, def, targets, hasRoll } = ctx;
  if (def.attack && hasRoll) {
    if (!input.stats) return { code: 'spellNoAttack' };
    if (!targets[0]) return { code: 'spellNoTarget' };
  } else if (def.save && hasRoll) {
    if (!input.stats) return { code: 'spellNoDc' };
    if (!targets.length && !input.area) return { code: 'spellNoTarget' };
  }
  return undefined;
}
