import { describe, expect, it } from 'vitest';
import { arcaneRecoveryBudget, autoResourceDefs, sheetMods } from './resources';
import { SHADOWMOOR_HEXER_KEY } from './feats';

describe('arcaneRecoveryBudget', () => {
  it('половина уровня волшебника, округление вверх', () => {
    expect(arcaneRecoveryBudget(1)).toBe(1);
    expect(arcaneRecoveryBudget(2)).toBe(1);
    expect(arcaneRecoveryBudget(3)).toBe(2);
    expect(arcaneRecoveryBudget(8)).toBe(4);
    expect(arcaneRecoveryBudget(20)).toBe(10);
  });

  it('уровень клампится в 1..20', () => {
    expect(arcaneRecoveryBudget(0)).toBe(1);
    expect(arcaneRecoveryBudget(25)).toBe(10);
  });
});

describe('autoResourceDefs: Пение клинка', () => {
  it('заряды = модификатор Интеллекта, минимум 1', () => {
    const defs = autoResourceDefs(
      [{ className: 'wizard', subclass: 'bladesinging', level: 2 }],
      sheetMods({ str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 10 })
    );
    const song = defs.find((d) => d.key === 'wizard.bladesinging:bladesong');
    expect(song?.max).toBe(4);

    const weak = autoResourceDefs(
      [{ className: 'wizard', subclass: 'bladesinging', level: 2 }],
      sheetMods({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 })
    );
    expect(weak.find((d) => d.key === 'wizard.bladesinging:bladesong')?.max).toBe(1);
  });
});

describe('autoResourceDefs: бесплатные касты фитов', () => {
  it('Проклинатель Шэдоумура даёт заряд Hex без выбранного заклинания', () => {
    const mods = sheetMods({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 });
    const defs = autoResourceDefs([], mods, [{ kind: 'feat', key: SHADOWMOOR_HEXER_KEY }]);
    expect(defs.find((d) => d.key === `feat:${SHADOWMOOR_HEXER_KEY}:freeCast`)).toMatchObject({
      max: 1,
      reset: 'long',
    });
  });
});
