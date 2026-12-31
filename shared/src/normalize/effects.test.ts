import { describe, expect, it } from 'vitest';
import { normalizeEffects } from './effects';

describe('normalizeEffects: длительность', () => {
  it('endOfTurn сохраняет снятие в конце текущего хода', () => {
    const [effect] = normalizeEffects([
      {
        id: 'shift',
        name: 'Тактический сдвиг',
        duration: { type: 'endOfTurn', of: 'target', timing: 'end' },
        modifiers: [],
      },
    ]);
    expect(effect?.duration).toEqual({ type: 'endOfTurn', of: 'target', timing: 'end' });
  });
});

describe('normalizeEffects: фильтры цели и крита, порог крита', () => {
  it('сохраняет targetTypes/excludeTargetTypes/crit/nat20/weaponKey и critThreshold', () => {
    const [effect] = normalizeEffects([
      {
        id: 'w',
        name: 'Оружие',
        duration: { type: 'permanent' },
        critThreshold: 19,
        critThresholdWeapons: ['XPHB:Longsword'],
        modifiers: [
          {
            id: 'm1',
            target: 'damage',
            mode: 'add',
            value: '2d8force',
            filter: {
              weapon: true,
              weaponKey: 'XPHB:Longsword',
              targetTypes: ['giant', 'bogus'],
              excludeTargetTypes: ['undead'],
              crit: true,
              nat20: false,
            },
          },
        ],
      },
    ]);
    expect(effect?.critThreshold).toBe(19);
    expect(effect?.critThresholdWeapons).toEqual(['XPHB:Longsword']);
    expect(effect?.modifiers[0]?.filter).toEqual({
      weapon: true,
      weaponKey: 'XPHB:Longsword',
      targetTypes: ['giant'],
      excludeTargetTypes: ['undead'],
      crit: true,
      nat20: false,
    });
  });
});

describe('normalizeEffects: hitByAttack', () => {
  it('сохраняет урон проклятия и отбрасывает старую метку хода', () => {
    const [effect] = normalizeEffects([
      {
        id: 'curse',
        name: 'Магия проклятия',
        duration: { type: 'permanent' },
        hidden: true,
        modifiers: [],
        triggers: [
          {
            on: 'hitByAttack',
            usedTurn: '1:e1',
            damage: {
              to: 'source',
              damageType: 'psychic',
              proficiency: true,
              oncePerTurn: true,
              requiresMark: 'XPHB:Hex',
            },
          },
        ],
      },
    ]);
    expect(effect?.triggers?.[0]).toEqual({
      on: 'hitByAttack',
      damage: {
        to: 'source',
        damageType: 'psychic',
        proficiency: true,
        oncePerTurn: true,
        requiresMark: 'XPHB:Hex',
      },
    });
  });

  it('reduce: сохраняет attackOnly и requiresArmor', () => {
    const [effect] = normalizeEffects([
      {
        id: 'ham',
        name: 'Мастер тяжёлых доспехов',
        duration: { type: 'permanent' },
        hidden: true,
        modifiers: [],
        triggers: [
          {
            on: 'damaged',
            reduce: { dice: '3', types: ['slashing'], attackOnly: true, requiresArmor: 'heavy' },
          },
        ],
      },
    ]);
    expect(effect?.triggers?.[0]).toEqual({
      on: 'damaged',
      reduce: { dice: '3', types: ['slashing'], attackOnly: true, requiresArmor: 'heavy' },
    });
  });
});
