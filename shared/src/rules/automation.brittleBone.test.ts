import { describe, expect, it } from 'vitest';
import spellsData from '../spellsData';
import { automationForSpell } from './automation';

const spell = spellsData.spells.find((s) => s.key === 'SGEHPP:Brittle Bone Throw')!;

describe('Brittle Bone Throw: компиляция кантрипа', () => {
  it('основной урон 1d8 растёт по тирам', () => {
    expect(automationForSpell(spell, { characterLevel: 1 }).damage?.dice).toBe('1d8');
    expect(automationForSpell(spell, { characterLevel: 5 }).damage?.dice).toBe('2d8');
    expect(automationForSpell(spell, { characterLevel: 11 }).damage?.dice).toBe('3d8');
    expect(automationForSpell(spell, { characterLevel: 17 }).damage?.dice).toBe('4d8');
  });

  it('рикошет 1d4 растёт отдельно по тем же тирам', () => {
    for (const [level, dice] of [
      [1, '1d4'],
      [5, '2d4'],
      [11, '3d4'],
      [17, '4d4'],
    ] as const) {
      const attack = automationForSpell(spell, { characterLevel: level }).attack;
      expect(attack?.redirectOnMiss).toMatchObject({ feet: 15, dice, damageType: 'piercing' });
    }
  });
});
