import type { ErrorPayload } from 'shared/domain';
import type { Room } from '../../../roomTypes';
import { buildSpellValidationContext, HANDLED, type SpellCastInput, type SpellValidator } from './context';
import { catSpringStep, silenceStep, wallPathStep, zonePointStep } from './pre';
import { targetRulesStep, rollStatsStep } from './targets';
import { weaponAttackStep, weaponOverrideStep } from './weapon';
import { restorationStep, reviveStep, shapeStep, summonStep } from './shapeSummon';
import { scatterStep, telekinesisStep, teleportAfterStep, teleportStep } from './movement';
import { dispelStep } from './dispel';
import { areaStep, creatureTargetingStep, generalRangeStep } from './targeting';

/**
 * Порядок — контракт: первый отказ определяет код ошибки и не должен меняться
 * при переносе проверок. `HANDLED` завершает валидацию успешно.
 */
export const SPELL_VALIDATORS: SpellValidator[] = [
  catSpringStep,
  silenceStep,
  wallPathStep,
  zonePointStep,
  targetRulesStep,
  weaponAttackStep,
  weaponOverrideStep,
  rollStatsStep,
  shapeStep,
  summonStep,
  reviveStep,
  restorationStep,
  teleportStep,
  teleportAfterStep,
  scatterStep,
  telekinesisStep,
  dispelStep,
  areaStep,
  creatureTargetingStep,
  generalRangeStep,
];

/** Проверка возможности накладывания (до списания ячейки/слота). */
export function validateSpellCast(room: Room, input: SpellCastInput): ErrorPayload | undefined {
  const ctx = buildSpellValidationContext(room, input);
  for (const validate of SPELL_VALIDATORS) {
    const result = validate(ctx);
    if (result === HANDLED) return undefined;
    if (result) return result;
  }
  return undefined;
}

export type { SpellCastInput };
