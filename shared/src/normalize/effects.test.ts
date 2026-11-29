import { describe, expect, it } from 'vitest';
import { normalizeEffects } from './effects';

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
});
