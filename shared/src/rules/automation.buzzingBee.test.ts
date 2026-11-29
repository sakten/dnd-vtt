import { describe, expect, it } from 'vitest';
import spellsData from '../spellsData';
import { automationForSpell } from './automation';

const find = (key: string) => spellsData.spells.find((s) => s.key === key)!;

describe('Buzzing Bee: эффект', () => {
  it('помехи на проверки/концентрацию, иммунитет к невидимости и breakRange', () => {
    const effect = automationForSpell(find('HB:Buzzing Bee')).effects?.[0];
    expect(effect).toMatchObject({
      breakRange: { feet: 120, from: 'source' },
      conditionImmunities: ['invisible'],
      duration: { type: 'concentration' },
      concentration: true,
    });
    expect(effect?.modifiers).toEqual([
      { target: 'check', mode: 'disadvantage', filter: { skill: 'perception' } },
      { target: 'check', mode: 'disadvantage', filter: { skill: 'stealth' } },
      { target: 'save', mode: 'disadvantage', filter: { ability: 'con', concentration: true } },
    ]);
  });

  it('Warding Bond тоже гаснет на 60 фт', () => {
    expect(automationForSpell(find('XPHB:Warding Bond')).effects?.[0]?.breakRange).toEqual({
      feet: 60,
      from: 'source',
    });
  });
});
