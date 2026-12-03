import type { AbilityKey } from './core';

/** Базовые доменные типы без зависимостей от actions/effects/token/automation. */

export type ActionCost =
  | 'action'
  | 'bonus'
  | 'reaction'
  | 'free'
  | 'movement'
  | 'legendary'
  | 'lair'
  | 'special';

export interface AreaSpec {
  shape: 'sphere' | 'cone' | 'cube' | 'line' | 'cylinder' | 'ring';
  /** Размер в футах (для круга — радиус). */
  size: number;
  /** Ширина линии, футы. */
  width?: number;
  /** Кольцо: свободная середина; ширина, футы (Wall of Thorns — 5). */
  inner?: number;
}

export interface ActionTargeting {
  kind: 'self' | 'creature' | 'point' | 'area';
  /** Дистанция, футы. */
  range?: number;
  /** Сколько целей. */
  targets?: number;
  area?: AreaSpec;
  /** Откуда отсчитывается дистанция у `creature`: от кастера или от точки. */
  from?: 'caster' | 'origin';
}

export type ConditionKey =
  | 'blinded'
  | 'charmed'
  | 'deafened'
  | 'exhaustion'
  | 'flying'
  | 'frightened'
  | 'grappled'
  | 'hidden'
  | 'incapacitated'
  | 'invisible'
  | 'paralyzed'
  | 'petrified'
  | 'poisoned'
  | 'prone'
  | 'restrained'
  | 'stunned'
  | 'unconscious'
  | 'surrounded'
  | 'dead'
  | 'custom';

export type EffectDuration =
  | { type: 'rounds'; rounds: number }
  | {
      type: 'untilSave';
      ability: AbilityKey;
      dc: number;
      timing: 'start' | 'end' | 'damage';
      damage?: { dice: string; types: string[] };
    }
  | { type: 'endOfTurn'; of: 'source' | 'target'; timing?: 'start' | 'end' }
  | { type: 'concentration' }
  | { type: 'permanent' };

export type AttackRangeType = 'melee' | 'ranged' | 'none';

export interface BestiarySummonProfile {
  baseLevel?: number;
  hpPerLevel?: number;
  acPerLevel?: number;
  spellAttack?: boolean;
  spellDc?: boolean;
  multiattackHalfLevel?: boolean;
}

export type AutomationUtilityKind =
  | 'extraAction'
  | 'extraMovement'
  | 'disengage'
  | 'check'
  | 'extraAttacks'
  | 'weaponAttack'
  | 'healPool'
  | 'tempHp'
  | 'patientDefense'
  | 'stepOfTheWind'
  | 'moveZone'
  | 'teleport'
  | 'scatter'
  | 'wake'
  | 'revive'
  | 'recallWeapon'
  | 'kenseisShot'
  | 'sharpenBlade'
  | 'stabilize'
  | 'endCondition'
  | 'direction'
  | 'telekinesis'
  | 'dispel';
