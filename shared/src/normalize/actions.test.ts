import { describe, expect, it } from 'vitest';
import { normalizeActions, normalizeStatblock } from './actions';

describe('normalizeActions: таргетинг', () => {
  it('action.targeting сохраняется', () => {
    const [action] = normalizeActions([
      {
        name: 'Bite',
        costs: ['action'],
        targeting: { kind: 'creature', range: 5 },
        ability: { attack: { rangeType: 'melee', bonus: '+4' } },
      },
    ]);
    expect(action?.targeting).toEqual({ kind: 'creature', range: 5 });
  });
});

describe('normalizeActions: призыв способности', () => {
  it('призыв сохраняется и вытесняет боевые поля (отдельный тип)', () => {
    const [action] = normalizeActions([
      {
        name: 'Зов волка',
        costs: ['action'],
        targeting: { kind: 'point', range: 60 },
        ability: {
          summon: { libraryItemId: 'lib-wolf' },
          attack: { rangeType: 'melee', damage: '1d6' },
          effects: [{ condition: 'prone', duration: { type: 'rounds', rounds: 1 } }],
        },
      },
    ]);
    expect(action?.ability).toEqual({ summon: { libraryItemId: 'lib-wolf' } });
    expect(action?.targeting).toEqual({ kind: 'point', range: 60 });
  });

  it('пустой или слишком длинный id не ломает нормализацию', () => {
    const [empty] = normalizeActions([
      { name: 'Пусто', costs: ['action'], ability: { summon: { libraryItemId: '' } } },
    ]);
    expect(empty?.ability).toEqual({ summon: { libraryItemId: '' } });
    const [tooLong] = normalizeActions([
      { name: 'Длинно', costs: ['action'], ability: { summon: { libraryItemId: 'x'.repeat(101) } } },
    ]);
    expect(tooLong?.ability).toBeUndefined();
  });
});

describe('normalizeActions: перемещение способности', () => {
  it('force push/pull и maxSize сохраняются, мусор отбрасывается', () => {
    const [ok] = normalizeActions([
      {
        name: 'Толчок',
        costs: ['action'],
        ability: { save: { ability: 'str' }, force: { kind: 'push', feet: 15, maxSize: 'large' } },
      },
    ]);
    expect(ok?.ability?.force).toEqual({ kind: 'push', feet: 15, maxSize: 'large' });
    const [bad] = normalizeActions([
      { name: 'Криво', costs: ['action'], ability: { force: { kind: 'launch', feet: 10 } } },
    ]);
    expect(bad?.ability).toBeUndefined();

    const [trigger] = normalizeActions([
      {
        name: 'Кара',
        costs: ['action'],
        ability: {
          trigger: 'saveFailed',
          triggerAbility: 'dex',
          oncePerTurn: true,
          chargeCost: 2,
          save: { ability: 'con' },
          selfEffects: [{ condition: 'invisible', duration: { type: 'rounds', rounds: 2 } }],
          tempHp: '1d6',
        },
      },
    ]);
    expect(trigger?.ability).toMatchObject({
      trigger: 'saveFailed',
      triggerAbility: 'dex',
      oncePerTurn: true,
      chargeCost: 2,
      selfEffects: [{ condition: 'invisible', duration: { type: 'rounds', rounds: 2 } }],
      tempHp: '1d6',
    });
  });
});

describe('normalizeStatblock: иммунитеты к состояниям', () => {
  it('канонические ключи сохраняются, чужие — отбрасываются', () => {
    const sb = normalizeStatblock({
      abilities: { str: 10 },
      conditionImmunities: ['charmed', 'bogus', 'charmed', 'poisoned'],
    });
    expect(sb?.conditionImmunities).toEqual(['charmed', 'poisoned']);
    expect(normalizeStatblock({ abilities: { str: 10 }, conditionImmunities: [] })?.conditionImmunities).toBeUndefined();
  });
});
