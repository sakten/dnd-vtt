import { describe, expect, it } from 'vitest';
import type { AutomationDef, GridSettings, Spell, Token } from 'shared/domain';
import type { Room } from '../../../roomTypes';
import { HANDLED, type SpellCastInput, type SpellValidationContext } from './context';
import { SPELL_VALIDATORS } from './index';
import { areaStep } from './targeting';
import { rollStatsStep, targetRulesStep } from './targets';

function ctx(patch: Partial<SpellValidationContext> = {}): SpellValidationContext {
  return {
    room: {} as Room,
    input: {} as SpellCastInput,
    caster: {} as Token,
    spell: {} as Spell,
    def: {} as AutomationDef,
    targets: [],
    invocations: undefined,
    map: undefined,
    grid: { size: 50, offsetX: 0, offsetY: 0 } as GridSettings,
    hasRoll: false,
    ...patch,
  };
}

describe('spell validators', () => {
  it('фиксирует порядок проверок как контракт приоритета ошибок', () => {
    expect(SPELL_VALIDATORS.map((validate) => validate.name)).toEqual([
      'catSpringStep',
      'silenceStep',
      'wallPathStep',
      'zonePointStep',
      'targetRulesStep',
      'weaponAttackStep',
      'weaponOverrideStep',
      'rollStatsStep',
      'shapeStep',
      'summonStep',
      'reviveStep',
      'restorationStep',
      'teleportStep',
      'teleportAfterStep',
      'scatterStep',
      'telekinesisStep',
      'dispelStep',
      'areaStep',
      'creatureTargetingStep',
      'generalRangeStep',
    ]);
  });

  it('area завершает валидацию, обычный каст продолжает', () => {
    expect(areaStep(ctx({ input: { area: true } as SpellCastInput }))).toBe(HANDLED);
    expect(areaStep(ctx({ input: {} as SpellCastInput }))).toBeUndefined();
  });

  it('атака без характеристик кастера отклоняется до броска', () => {
    const context = ctx({
      def: { attack: {} } as AutomationDef,
      input: { stats: null } as SpellCastInput,
      hasRoll: true,
    });
    expect(rollStatsStep(context)).toEqual({ code: 'spellNoAttack' });
  });

  it('метка без цели не проходит', () => {
    const context = ctx({
      def: { effects: [{ markTarget: true }] } as unknown as AutomationDef,
      targets: [],
    });
    expect(targetRulesStep(context)).toEqual({ code: 'spellNoTarget' });
  });
});
