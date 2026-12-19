import { describe, expect, it } from 'vitest';
import { DiceParseError, isCriticalHit, maximizedRollTotal, parseDiceExpression, rerollDamageDice, rollDice } from './dice';

function seq(values: number[]) {
  let i = 0;
  return () => {
    if (i >= values.length) throw new Error('rng exhausted');
    return values[i++]!;
  };
}

function failCode(fn: () => unknown): string | undefined {
  try {
    fn();
    return undefined;
  } catch (e) {
    return e instanceof DiceParseError ? e.code : 'not-dice';
  }
}

describe('parseDiceExpression', () => {
  it('парсит простой d20', () => {
    const r = parseDiceExpression('d20');
    expect(r.dice).toEqual([{ count: 1, sides: 20, keep: null, advantage: null, sign: 1 }]);
    expect(r.modifier).toBe(0);
  });

  it('парсит отрицательный куб', () => {
    const r = parseDiceExpression('d20-1d4');
    expect(r.dice).toEqual([
      { count: 1, sides: 20, keep: null, advantage: null, sign: 1 },
      { count: 1, sides: 4, keep: null, advantage: null, sign: -1 },
    ]);
    expect(r.modifier).toBe(0);
  });

  it('парсит количество кубиков', () => {
    expect(parseDiceExpression('2d6').dice[0]!.count).toBe(2);
  });

  it('игнорирует пробелы', () => {
    expect(parseDiceExpression(' d20 + 3 ').modifier).toBe(3);
  });

  it('парсит отрицательный модификатор', () => {
    expect(parseDiceExpression('2d6-1').modifier).toBe(-1);
  });

  it('парсит несколько групп кубиков', () => {
    const r = parseDiceExpression('1d4+2d6+5');
    expect(r.dice).toHaveLength(2);
    expect(r.dice[1]!.count).toBe(2);
    expect(r.modifier).toBe(5);
  });

  it('парсит keep highest', () => {
    expect(parseDiceExpression('4d6k3').dice[0]!.keep).toBe(3);
  });

  it('парсит advantage и disadvantage', () => {
    expect(parseDiceExpression('d20a').dice[0]!.advantage).toBe('a');
    expect(parseDiceExpression('d20d').dice[0]!.advantage).toBe('d');
  });

  it('бросает ошибку на неверные выражения', () => {
    expect(() => parseDiceExpression('abc')).toThrow(DiceParseError);
    expect(() => parseDiceExpression('d1')).toThrow(DiceParseError);
    expect(() => parseDiceExpression('d20k5')).toThrow(DiceParseError);
    expect(parseDiceExpression('5')).toEqual({ dice: [], modifier: 5, modifiers: [{ amount: 5 }] });
    expect(() => parseDiceExpression('')).toThrow(DiceParseError);
  });

  it('отвергает выражение длиннее лимита до разбора', () => {
    expect(failCode(() => parseDiceExpression('1'.repeat(50_000)))).toBe('rollTooLong');
    expect(failCode(() => parseDiceExpression('1d6+'.repeat(51)))).toBe('rollTooLong');
    expect(failCode(() => parseDiceExpression('1d6+'.repeat(50) + '1'))).toBe('rollTooLong');
    expect(parseDiceExpression('1d6+'.repeat(49) + '1').dice).toHaveLength(49);
  });

  it('ограничивает суммарное число кубиков', () => {
    expect(failCode(() => parseDiceExpression('60d6+41d6'))).toBe('rollDiceCount');
    expect(parseDiceExpression('60d6+40d6').dice).toHaveLength(2);
  });

  it('отвергает небезопасно большие числа', () => {
    expect(failCode(() => parseDiceExpression('1'.repeat(30)))).toBe('rollValueRange');
    expect(parseDiceExpression('d20+99999').modifier).toBe(99999);
  });
});

describe('rollDice', () => {
  it('бросает d20 максимумом', () => {
    const r = rollDice('d20', () => 0.999);
    expect(r.total).toBe(20);
    expect(r.dice[0]!.values).toEqual([20]);
  });

  it('считает модификатор', () => {
    const r = rollDice('d20+3', () => 0.999);
    expect(r.total).toBe(23);
    expect(r.breakdown).toBe('20 + 3');
  });

  it('суммирует 2d6', () => {
    expect(rollDice('2d6', seq([0, 0.999])).total).toBe(7);
  });

  it('keep highest отбрасывает лишнее', () => {
    const r = rollDice('4d6k3', seq([0.999, 0.999, 0.999, 0]));
    expect(r.total).toBe(18);
    expect(r.dice[0]!.values).toEqual([6, 6, 6]);
    expect(r.dice[0]!.dropped).toEqual([1]);
  });

  it('advantage берёт больший бросок', () => {
    const r = rollDice('d20a', seq([0.5, 0.9]));
    expect(r.total).toBe(19);
    expect(r.dice[0]!.values).toEqual([19]);
    expect(r.dice[0]!.dropped).toEqual([11]);
  });

  it('disadvantage берёт меньший бросок', () => {
    expect(rollDice('d20d', seq([0.5, 0.9])).total).toBe(11);
  });

  it('отрицательный модификатор', () => {
    const r = rollDice('d20-5', () => 0.999);
    expect(r.total).toBe(15);
    expect(r.breakdown).toBe('20 - 5');
  });

  it('вычитает отрицательные кубы', () => {
    const r = rollDice('d20-1d4', seq([0.999, 0.999]));
    expect(r.total).toBe(16);
    expect(r.breakdown).toBe('20 - 4');
  });

  it('вычитает несколько отрицательных кубов', () => {
    const r = rollDice('2d6-1d4+1', seq([0.999, 0.999, 0.999]));
    expect(r.total).toBe(9);
    expect(r.breakdown).toBe('[6, 6] - 4 + 1');
  });
});

describe('isCriticalHit', () => {
  it('крит при натуральной 20', () => {
    expect(isCriticalHit(rollDice('d20', () => 0.999))).toBe(true);
  });

  it('не крит при других значениях', () => {
    expect(isCriticalHit(rollDice('d20', () => 0))).toBe(false);
    expect(isCriticalHit(rollDice('2d6', () => 0.999))).toBe(false);
  });

  it('отрицательный d20 не считается критом', () => {
    expect(isCriticalHit(rollDice('1d4-1d20', seq([0, 0.999])))).toBe(false);
  });
});

describe('rollDice с удвоением кубов (крит)', () => {
  it('удваивает все кубы урона, модификатор — один раз', () => {
    const r = rollDice('2d6+3', seq([0, 0, 0, 0]), { doubleDice: true });
    expect(r.dice[0]!.values).toHaveLength(4);
    expect(r.total).toBe(4 * 1 + 3);
    expect(r.modifier).toBe(3);
  });

  it('удваивает несколько групп кубов', () => {
    const r = rollDice('1d8+2d6', seq([0, 0, 0, 0, 0, 0]), { doubleDice: true });
    expect(r.dice[0]!.values).toHaveLength(2);
    expect(r.dice[1]!.values).toHaveLength(4);
    expect(r.total).toBe(6);
  });

  it('без флага количество кубов не меняется', () => {
    const r = rollDice('2d6+3', seq([0, 0]), {});
    expect(r.dice[0]!.values).toHaveLength(2);
  });
});

describe('типы урона в формуле', () => {
  it('парсит суффиксы типов у костей и констант', () => {
    const r = parseDiceExpression('1d10+8+2d4fire+3force');
    expect(r.dice[0]!.damageType).toBeUndefined();
    expect(r.dice[1]!.damageType).toBe('fire');
    expect(r.modifiers).toEqual([{ amount: 8 }, { amount: 3, damageType: 'force' }]);
    expect(r.modifier).toBe(11);
  });

  it('не путает преимущество с типом, начинающимся на «a»', () => {
    expect(parseDiceExpression('2d20a').dice[0]!.advantage).toBe('a');
    expect(parseDiceExpression('1d6acid').dice[0]!.damageType).toBe('acid');
  });

  it('раскладывает бросок по типам, неучтённые термы — без типа', () => {
    const r = rollDice('1d10+8+2d4fire', seq([0, 0, 0.5]));
    expect(r.total).toBe(13);
    expect(r.damageParts).toEqual([{ amount: 9 }, { damageType: 'fire', amount: 4 }]);
  });

  it('крит удваивает кости каждой части', () => {
    const r = rollDice('1d10+1d6fire', seq([0, 0, 0, 0]), { doubleDice: true });
    expect(r.damageParts).toEqual([{ amount: 2 }, { damageType: 'fire', amount: 2 }]);
  });

  it('неизвестный суффикс — ошибка формулы', () => {
    expect(() => parseDiceExpression('1d6firee')).toThrowError();
  });

  it('типизированные кости и плоский урон (включая camelCase-типы)', () => {
    const parsed = parseDiceExpression('1d6magicalSlashing + 2fire');
    expect(parsed.dice[0]?.damageType).toBe('magicalSlashing');
    expect(parsed.modifiers).toEqual([{ amount: 2, damageType: 'fire' }]);
    const roll = rollDice('1d6magicalSlashing + 2fire', seq([0.4]));
    expect(roll.damageParts).toEqual(
      expect.arrayContaining([
        { damageType: 'magicalSlashing', amount: 3 },
        { damageType: 'fire', amount: 2 },
      ])
    );
  });
});

describe('rerollDamageDice (Empowered Spell)', () => {
  it('перебрасывает выбранные кубы и пересчитывает итог/раскладку', () => {
    const roll = rollDice('3d8', seq([0, 0.375, 0.75]));
    expect(roll.dice[0]!.values).toEqual([1, 4, 7]);
    expect(roll.total).toBe(12);
    const next = rerollDamageDice(roll, [{ term: 0, index: 0 }, { term: 0, index: 1 }], seq([0.875, 0]));
    expect(next.dice[0]!.values).toEqual([8, 1, 7]);
    expect(next.total).toBe(16);
    expect(next.damageParts).toEqual([{ amount: 16 }]);
  });

  it('сохраняет типы урона и модификатор', () => {
    const roll = rollDice('2d6fire+1d4+3', seq([0, 0, 0.5]));
    const next = rerollDamageDice(roll, [{ term: 0, index: 0 }], seq([0.99]));
    expect(next.dice[0]!.values).toEqual([6, 1]);
    expect(next.total).toBe(13);
    expect(next.damageParts).toEqual([{ damageType: 'fire', amount: 7 }, { amount: 6 }]);
  });
});

describe('maximizedRollTotal (Beacon of Hope)', () => {
  it('каждый удержанный кубик — максимум грани, модификатор сохраняется', () => {
    expect(maximizedRollTotal(rollDice('2d6+3', seq([0, 0])))).toBe(15);
    expect(maximizedRollTotal(rollDice('1d8-1', seq([0])))).toBe(7);
  });

  it('keep highest: максимум по числу удержанных', () => {
    expect(maximizedRollTotal(rollDice('4d6k3', seq([0, 0, 0, 0])))).toBe(18);
  });
});
