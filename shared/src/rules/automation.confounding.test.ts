import { describe, expect, it } from 'vitest';
import spellsData from '../spellsData';
import { automationForSpell } from './automation';

const spell = spellsData.spells.find((s) => s.key === 'CBT:Confounding Shadows')!;

describe('Confounding Shadows: компиляция', () => {
  it('спас WIS и кантрип-урон по тирам', () => {
    expect(automationForSpell(spell, { characterLevel: 1 })).toMatchObject({
      resolution: 'save',
      save: { ability: 'wis' },
      damage: { dice: '1d6', types: ['psychic'] },
    });
    expect(automationForSpell(spell, { characterLevel: 5 }).damage?.dice).toBe('2d6');
    expect(automationForSpell(spell, { characterLevel: 11 }).damage?.dice).toBe('3d6');
    expect(automationForSpell(spell, { characterLevel: 17 }).damage?.dice).toBe('4d6');
  });

  it('на провале вешает чип «не видит заклинателя» до конца следующего хода', () => {
    expect(automationForSpell(spell, { characterLevel: 1 }).effects?.[0]).toMatchObject({
      name: 'Не видит заклинателя',
      duration: { type: 'endOfTurn', of: 'source' },
      to: 'targets',
      modifiers: [],
    });
  });
});
