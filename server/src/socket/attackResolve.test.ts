import { describe, expect, it } from 'vitest';
import { type AbilityKey, type EffectInstance } from 'shared/domain';
import { WEAPONS, hasTrigger } from 'shared/rules';
import { makeCombatRoom, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { attackDamageRoll, attackHitRoll } from '../room/attackMath';
import { attackUnseen } from '../room/vision';
import { prepareWeaponAttack, resolveWeaponAttack } from './attackResolve';

/** Сид Math.random на время колбэка (броски детерминированы). */
function withRandom(value: number, fn: () => void): void {
  const original = Math.random;
  Math.random = () => value;
  try {
    fn();
  } finally {
    Math.random = original;
  }
}

describe('attackUnseen', () => {
  it('стена между участниками — оба не видят друг друга', () => {
    const attacker = makeToken('a', { x: 50, y: 100 });
    const target = makeToken('t', { x: 150, y: 100 });
    const room = makeCombatRoom([attacker, target]);
    const map = room.scene.maps[0]!;
    map.walls = [{ id: 'w1', x1: 100, y1: 0, x2: 100, y2: 200, kind: 'wall', open: false }];

    expect(attackUnseen(room, attacker, target, map)).toEqual({ unseenTarget: true, unseenAttacker: true });

    map.walls = [];
    expect(attackUnseen(room, attacker, target, map)).toEqual({ unseenTarget: false, unseenAttacker: false });
  });

  it('«Темнота»: свет заклинания (Daylight) снимает невидимость', () => {
    const attacker = makeToken('a', { x: 50, y: 100 });
    const target = makeToken('t', { x: 150, y: 100 });
    const room = makeCombatRoom([attacker, target]);
    const map = room.scene.maps[0]!;
    map.vision = { los: false, darkness: true };

    expect(attackUnseen(room, attacker, target, map)).toEqual({ unseenTarget: true, unseenAttacker: true });

    target.effects = [
      {
        id: 'l1',
        name: 'Daylight',
        duration: { type: 'rounds', rounds: 600 },
        modifiers: [],
        light: { bright: 60, dim: 60 },
      },
    ];
    expect(attackUnseen(room, attacker, target, map)).toEqual({ unseenTarget: false, unseenAttacker: false });
  });
});

describe('attackHitRoll', () => {
  it('штраф-истощение и нат. 20: попадание и крит', () => {
    withRandom(0.999, () => {
      const hit = attackHitRoll({
        attackExpr: 'd20+0',
        advCount: 0,
        disCount: 0,
        penalty: -5,
        critMin: 20,
        targetAc: 25,
      });
      expect(hit.hitRoll.total).toBe(20);
      expect(hit.crit).toBe(true);
      expect(hit.hitSuccess).toBe(true); // 20 - 5 = 15 < 25, но крит = попадание
    });
  });

  it('AC неизвестен — попадание не проверяется', () => {
    withRandom(0.5, () => {
      const hit = attackHitRoll({
        attackExpr: 'd20+2',
        advCount: 0,
        disCount: 0,
        penalty: 0,
        critMin: 20,
        targetAc: 0,
      });
      expect(hit.hitSuccess).toBeUndefined();
      expect(hit.crit).toBe(false);
    });
  });
});

describe('attackDamageRoll', () => {
  it('крит удваивает кости урона', () => {
    withRandom(0.5, () => {
      expect(attackDamageRoll('1d6', undefined, false).total).toBe(4);
      expect(attackDamageRoll('1d6', undefined, true).total).toBe(8);
    });
  });
});

describe('досягаемость из записи атаки', () => {
  it('ренж 10 в карточке: цель в 10 фт в досягаемости и получает урон', () => {
    const reach = {
      name: 'Глефа',
      hit: 'd20+5',
      damage: '1d10+3',
      rangeType: 'melee' as const,
      rangeNormal: 10,
      rangeLong: 0,
      damageType: 'slashing',
    };
    const attacker = makeToken('t1', { x: 50, y: 100, attacks: [reach] });
    const target = makeToken('t2', { x: 150, y: 100, ac: '15', hpMax: '20', hpCurrent: 20 });
    const room = makeCombatRoom([attacker, target]);
    const f = makeConnCtx(room, { dm: true });
    withRandom(0.5, () => {
      const result = resolveWeaponAttack(f.ctx, {
        attacker,
        attackerMapId: 'm1',
        target,
        targetMapId: 'm1',
        attack: reach,
        author: 'A',
      });
      expect(result.error).toBeUndefined();
      expect(result.hitRoll).toBeDefined();
      expect(target.hpCurrent).toBeLessThan(20);
    });
  });
});

describe('оружие: граница ошибок', () => {
  const attack = (damage: string) => ({
    name: 'Меч',
    hit: 'd20+5',
    damage,
    rangeType: 'melee' as const,
    rangeNormal: 5,
    rangeLong: 0,
    damageType: 'slashing',
  });

  const setup = (damage: string) => {
    const entry = attack(damage);
    const attacker = makeToken('t1', { x: 50, y: 100, attacks: [entry] });
    const target = makeToken('t2', { x: 100, y: 100, ac: '15', hpMax: '20', hpCurrent: 20 });
    const room = makeCombatRoom([attacker, target]);
    return { entry, attacker, target, room };
  };

  it('битая формула урона: badRoll до броска попадания, состояние не тронуто', () => {
    const { entry, attacker, target, room } = setup('abc');
    const f = makeConnCtx(room, { dm: true });
    const result = resolveWeaponAttack(f.ctx, {
      attacker,
      attackerMapId: 'm1',
      target,
      targetMapId: 'm1',
      attack: entry,
      author: 'A',
      ignoreRange: true,
    });

    expect(result.hitRoll).toBeUndefined();
    expect(result.damageRoll).toBeUndefined();
    expect(f.selfEvents('chat:error')[0]?.payload).toEqual({ code: 'badRoll' });
    expect(attacker.effects).toEqual([]);
    expect(target.hpCurrent).toBe(20);
  });

  it('внутренняя ошибка пробрасывается, а не превращается в badRoll', () => {
    const { entry, attacker, target, room } = setup('1d8+3');
    const f = makeConnCtx(room, {
      dm: true,
      overrides: {
        applyHp: () => {
          throw new TypeError('boom');
        },
      },
    });

    withRandom(0.999, () => {
      expect(() =>
        resolveWeaponAttack(f.ctx, {
          attacker,
          attackerMapId: 'm1',
          target,
          targetMapId: 'm1',
          attack: entry,
          author: 'A',
          ignoreRange: true,
        })
      ).toThrow(TypeError);
    });
  });
});

describe('Heavy: помеха по профильной характеристике', () => {
  const heavy = WEAPONS.find((w) => w.rangeType === 'melee' && w.properties.includes('H'))!;
  const entry = {
    name: heavy.name,
    hit: 'd20+5',
    damage: '1d10',
    rangeType: 'melee' as const,
    rangeNormal: 5,
    rangeLong: 0,
    damageType: 'slashing',
    weaponKey: heavy.key,
  };

  const disFor = (str: number, dex: number): number => {
    const abilities: Record<AbilityKey, number> = { str, dex, con: 10, int: 10, wis: 10, cha: 10 };
    const attacker = makeToken('t1', { x: 50, y: 100, statblock: { abilities } });
    const target = makeToken('t2', { x: 100, y: 100 });
    const room = makeCombatRoom([attacker, target]);
    const f = makeConnCtx(room, { dm: true });
    const { prep } = prepareWeaponAttack(f.ctx, {
      attacker,
      attackerMapId: 'm1',
      target,
      targetMapId: 'm1',
      attack: entry,
      author: 'A',
    });
    return prep!.disCount;
  };

  it('Сила ≤ 12 — помеха, Сила 13 — без помехи', () => {
    expect(disFor(12, 14)).toBe(1);
    expect(disFor(13, 8)).toBe(0);
  });
});

describe('Magic Weapon: магический физурон обходит защиту «nonmagical»', () => {
  const entry = {
    name: 'Меч',
    hit: 'd20+5',
    damage: '1d8',
    rangeType: 'melee' as const,
    rangeNormal: 5,
    rangeLong: 0,
    damageType: 'slashing',
  };

  const remainingHp = (magic: boolean): number => {
    const attacker = makeToken('t1', { x: 50, y: 100, attacks: [entry] });
    const target = makeToken('t2', {
      x: 100,
      y: 100,
      ac: '15',
      hpMax: '30',
      hpCurrent: 30,
      damageDefenses: [{ id: 'd1', type: 'resistance', damageType: 'slashing' }],
    });
    const room = makeCombatRoom([attacker, target]);
    if (magic) {
      attacker.effects = [
        { id: 'mw', name: 'Magic Weapon', duration: { type: 'permanent' }, modifiers: [], magicWeapon: true },
      ];
    }
    const f = makeConnCtx(room, { dm: true });
    withRandom(0.5, () => {
      resolveWeaponAttack(f.ctx, {
        attacker,
        attackerMapId: 'm1',
        target,
        targetMapId: 'm1',
        attack: entry,
        author: 'A',
        ignoreRange: true,
      });
    });
    return target.hpCurrent;
  };

  it('без эффекта сопротивление режет урон вдвое, с эффектом — полный урон', () => {
    expect(remainingHp(false)).toBe(28);
    expect(remainingHp(true)).toBe(25);
  });
});

describe('модификаторы урона с фильтром weapon (Divine Favor, Magic Weapon)', () => {
  const entry = {
    name: 'Меч',
    hit: 'd20+5',
    damage: '1d8',
    rangeType: 'melee' as const,
    rangeNormal: 5,
    rangeLong: 0,
    damageType: 'slashing',
  };
  const unarmedEntry = {
    name: 'Безоружный удар',
    kind: 'unarmed' as const,
    hit: 'd20+5',
    damage: '1d8',
    rangeType: 'melee' as const,
    rangeNormal: 5,
    rangeLong: 0,
    damageType: 'bludgeoning',
  };

  const attackWith = (
    modifiers: { target: 'attack' | 'damage'; mode: 'add'; value: number | string; filter: { weapon: boolean; unarmed?: boolean } }[],
    attackEntry: typeof entry = entry
  ) => {
    const attacker = makeToken('t1', { x: 50, y: 100, attacks: [attackEntry] });
    const target = makeToken('t2', { x: 100, y: 100, ac: '15', hpMax: '30', hpCurrent: 30 });
    const room = makeCombatRoom([attacker, target]);
    attacker.effects = [
      { id: 'e1', name: 'Бафф', duration: { type: 'permanent' }, modifiers: modifiers.map((m, i) => ({ ...m, id: `e1:m${i}` })) },
    ];
    const f = makeConnCtx(room, { dm: true });
    withRandom(0.5, () => {
      resolveWeaponAttack(f.ctx, {
        attacker,
        attackerMapId: 'm1',
        target,
        targetMapId: 'm1',
        attack: attackEntry,
        author: 'A',
        ignoreRange: true,
      });
    });
    return target.hpCurrent;
  };

  const divineFavor = [
    { target: 'damage' as const, mode: 'add' as const, value: '1d4radiant', filter: { weapon: true, unarmed: false } },
  ];

  it('Divine Favor: +1d4 излучением добавляется к урону оружия', () => {
    // 1d8=5 режущим + 1d4=3 излучением → 30 − 8 = 22.
    expect(attackWith(divineFavor)).toBe(22);
  });

  it('Divine Favor: безоружный удар бонус не получает (фильтр unarmed: false)', () => {
    // 1d8=5 дробящим без райдера → 30 − 5 = 25.
    expect(attackWith(divineFavor, unarmedEntry)).toBe(25);
  });

  it('Magic Weapon: +1 к урону прибавляется к броску', () => {
    // 1d8=5 + 1 → 30 − 6 = 24.
    expect(
      attackWith([
        { target: 'attack', mode: 'add', value: 1, filter: { weapon: true, unarmed: false } },
        { target: 'damage', mode: 'add', value: 1, filter: { weapon: true, unarmed: false } },
      ])
    ).toBe(24);
  });
});

describe('Invisibility: бросок атаки обрывает эффект', () => {
  it('после атаки снимаются эффект с breakOn и его условие', () => {
    const entry = {
      name: 'Меч',
      hit: 'd20+5',
      damage: '1d8',
      rangeType: 'melee' as const,
      rangeNormal: 5,
      rangeLong: 0,
      damageType: 'slashing',
    };
    const attacker = makeToken('t1', { x: 50, y: 100, attacks: [entry] });
    const target = makeToken('t2', { x: 100, y: 100, ac: '15', hpMax: '30', hpCurrent: 30 });
    const room = makeCombatRoom([attacker, target]);
    attacker.effects = [
      {
        id: 'inv',
        name: 'Invisibility',
        sourceKey: 'XPHB:Invisibility',
        sourceId: 't1',
        concentration: true,
        duration: { type: 'permanent' },
        modifiers: [],
        conditions: ['invisible'],
        triggers: [
          { on: 'ownAttackRoll', endEffect: true },
          { on: 'ownSpellCast', endEffect: true },
        ],
      },
    ];
    attacker.conditions = [{ key: 'invisible', name: 'Невидим', rounds: null, effectId: 'inv' }];
    const f = makeConnCtx(room, { dm: true });

    withRandom(0.5, () => {
      resolveWeaponAttack(f.ctx, {
        attacker,
        attackerMapId: 'm1',
        target,
        targetMapId: 'm1',
        attack: entry,
        author: 'A',
        ignoreRange: true,
      });
    });

    expect(attacker.effects.some((e) => hasTrigger(e, 'ownAttackRoll'))).toBe(false);
    expect(attacker.conditions.some((c) => c.key === 'invisible')).toBe(false);
  });
});

describe('Spirit Shroud: доп. урон по цели под аурой кастера', () => {
  const entry = {
    name: 'Меч',
    hit: 'd20+5',
    damage: '1d8',
    rangeType: 'melee' as const,
    rangeNormal: 5,
    rangeLong: 0,
    damageType: 'slashing',
  };

  const strike = (sourceId: string): number => {
    const attacker = makeToken('t1', { x: 50, y: 100, attacks: [entry] });
    const target = makeToken('t2', { x: 100, y: 100, ac: '15', hpMax: '30', hpCurrent: 30 });
    const room = makeCombatRoom([attacker, target]);
    target.effects = [
      {
        id: 'ss',
        name: 'Spirit Shroud',
        sourceKey: 'TCE:Spirit Shroud',
        sourceId,
        duration: { type: 'permanent' },
        modifiers: [],
        triggers: [{ on: 'damaged', extraDamage: { dice: '1d8', damageType: 'cold', from: 'source' } }],
      },
    ];
    const f = makeConnCtx(room, { dm: true });
    withRandom(0.5, () => {
      resolveWeaponAttack(f.ctx, {
        attacker,
        attackerMapId: 'm1',
        target,
        targetMapId: 'm1',
        attack: entry,
        author: 'A',
        ignoreRange: true,
      });
    });
    return target.hpCurrent;
  };

  it('атака кастера-источника бьёт +1d8 холодом', () => {
    // 1d8=5 рубящим + 1d8=5 холодом → 30 − 10 = 20.
    expect(strike('t1')).toBe(20);
  });

  it('эффект чужого источника доп. урон не даёт', () => {
    expect(strike('t9')).toBe(25);
  });
});

describe('Flame Arrows: заряды боеприпасов', () => {
  const entry = {
    name: 'Лук',
    hit: 'd20+5',
    damage: '1d8',
    rangeType: 'ranged' as const,
    rangeNormal: 80,
    rangeLong: 320,
    damageType: 'piercing',
  };

  it('−1 за дальнобойную атаку, на нуле эффект гаснет', () => {
    const attacker = makeToken('t1', { x: 50, y: 100, attacks: [entry] });
    const target = makeToken('t2', { x: 150, y: 100, ac: '15', hpMax: '40', hpCurrent: 40 });
    const room = makeCombatRoom([attacker, target]);
    attacker.effects = [
      {
        id: 'fa',
        name: 'Flame Arrows',
        sourceKey: 'XGE:Flame Arrows',
        sourceId: 't2',
        duration: { type: 'permanent' },
        modifiers: [
          {
            id: 'fa:m',
            target: 'damage',
            mode: 'add',
            value: '1d6fire',
            filter: { weapon: true, unarmed: false, attackType: 'ranged' },
          },
        ],
        charges: { remaining: 2, on: 'rangedWeaponAttack' },
      },
    ];
    const f = makeConnCtx(room, { dm: true });
    // 1d8=5 колющим + 1d6=4 огнём → 40 − 9 = 31; заряд 2 → 1.
    withRandom(0.5, () => {
      resolveWeaponAttack(f.ctx, {
        attacker,
        attackerMapId: 'm1',
        target,
        targetMapId: 'm1',
        attack: entry,
        author: 'A',
        ignoreRange: true,
      });
    });
    expect(target.hpCurrent).toBe(31);
    expect(attacker.effects[0]?.charges?.remaining).toBe(1);

    withRandom(0.5, () => {
      resolveWeaponAttack(f.ctx, {
        attacker,
        attackerMapId: 'm1',
        target,
        targetMapId: 'm1',
        attack: entry,
        author: 'A',
        ignoreRange: true,
      });
    });
    expect(attacker.effects.some((e) => e.name === 'Flame Arrows')).toBe(false);
  });
});

describe('кэнсэй (XGE): магичность и фильтр кэнсэй-оружия', () => {
  const sheet = {
    name: 'Кэнсэй',
    senses: [],
    abilities: { str: 10, dex: 16, con: 10, int: 10, wis: 14, cha: 10 },
    proficiencyBonus: '3',
    saves: {},
    skills: {},
    attacks: [],
    classes: [{ className: 'monk', subclass: 'kensei', level: 6 }],
    spells: [],
    hpMax: '30',
    ac: '15',
    speed: 30,
    damageDefenses: [],
  };

  const melee = {
    id: 'w1',
    name: 'Длинный меч',
    hit: 'd20+5',
    damage: '1d8+3',
    rangeType: 'melee' as const,
    rangeNormal: 5,
    rangeLong: 0,
    damageType: 'slashing',
    weaponKey: 'XPHB:Longsword',
  };

  const hitFor = (
    classes: { className: string; subclass?: string; level: number }[],
    hands: { right?: string } | undefined,
    attack: Record<string, unknown>,
    attackerEffects: unknown[] = []
  ): number => {
    const attacker = makeToken('t1', { x: 50, y: 100, libraryItemId: 'lib1', attacks: [attack as never] });
    const target = makeToken('t2', {
      x: 100,
      y: 100,
      ac: '15',
      hpMax: '30',
      hpCurrent: 30,
      damageDefenses: [{ id: 'd1', type: 'resistance', damageType: 'slashing' }],
    });
    attacker.effects = attackerEffects as never;
    const room = makeCombatRoom([attacker, target], { p1: 'lib1' });
    room.sheets.p1 = { ...sheet, classes, attacks: [attack as never], ...(hands ? { hands } : {}) } as never;
    const f = makeConnCtx(room, { dm: true });
    withRandom(0.5, () => {
      resolveWeaponAttack(f.ctx, {
        attacker,
        attackerMapId: 'm1',
        target,
        targetMapId: 'm1',
        attack: attack as never,
        author: 'A',
        ignoreRange: true,
      });
    });
    return target.hpCurrent;
  };

  it('One with the Blade: кэнсэй-оружие 6 ур. обходит сопротивление «nonmagical»', () => {
    // 1d8=5, +Dex 3 → 8; сопротивление режет вдвое (hp 26), магический тип — полный урон (hp 22).
    expect(hitFor([{ className: 'monk', subclass: 'kensei', level: 5 }], { right: 'w1' }, melee)).toBe(26);
    expect(hitFor([{ className: 'monk', subclass: 'kensei', level: 6 }], { right: 'w1' }, melee)).toBe(22);
    expect(hitFor([{ className: 'monk', subclass: 'openHand', level: 6 }], { right: 'w1' }, melee)).toBe(26);
  });

  it('фильтр kenseiWeapon: бонус действует на оружие основной руки кэнсэя, не на чужой руке', () => {
    const bow = {
      id: 'w2',
      name: 'Длинный лук',
      hit: 'd20+5',
      damage: '1d8+3',
      rangeType: 'ranged' as const,
      rangeNormal: 150,
      rangeLong: 600,
      damageType: 'piercing',
      weaponKey: 'XPHB:Longbow',
    };
    const shot = [
      {
        id: 'ks',
        name: "Kensei's Shot",
        duration: { type: 'endOfTurn' as const, of: 'target' as const },
        modifiers: [
          { id: 'm1', target: 'damage' as const, mode: 'add' as const, value: '1d6', filter: { weapon: true, kenseiWeapon: true } },
        ],
      },
    ];
    // 1d8=5 (+3) + 1d6=4 → 12 урона (hp 18); без кэнсэй-оружия бонус не проходит (hp 22).
    expect(hitFor([{ className: 'monk', subclass: 'kensei', level: 6 }], { right: 'w2' }, bow, shot)).toBe(18);
    expect(hitFor([{ className: 'monk', subclass: 'kensei', level: 6 }], undefined, bow, shot)).toBe(22);
  });
});

describe('атака оружием по себе запрещена', () => {
  const entry = {
    id: 'w1',
    name: 'Рапира',
    hit: 'd20+5',
    damage: '1d8+3',
    rangeType: 'melee' as const,
    rangeNormal: 5,
    rangeLong: 0,
    damageType: 'piercing',
    weaponKey: 'XPHB:Rapier',
  };
  const unarmed = {
    name: 'Безоружный удар',
    kind: 'unarmed' as const,
    hit: 'd20+5',
    damage: '1d6+3',
    rangeType: 'melee' as const,
    rangeNormal: 5,
    rangeLong: 0,
    damageType: 'bludgeoning',
  };

  it('оружие — ошибка attackSelf без урона; безоружный по себе проходит', () => {
    const tk = makeToken('t1', { x: 100, y: 100, ac: '15', hpMax: '30', hpCurrent: 30, attacks: [entry] });
    const room = makeCombatRoom([tk]);
    const f = makeConnCtx(room, { dm: true });

    let own: ReturnType<typeof resolveWeaponAttack> = {};
    withRandom(0.5, () => {
      own = resolveWeaponAttack(f.ctx, {
        attacker: tk,
        attackerMapId: 'm1',
        target: tk,
        targetMapId: 'm1',
        attack: entry,
        author: 'A',
        ignoreRange: true,
      });
    });
    expect(own.error).toMatchObject({ code: 'attackSelf' });
    expect(tk.hpCurrent).toBe(30);

    let fist: ReturnType<typeof resolveWeaponAttack> = {};
    withRandom(0.5, () => {
      fist = resolveWeaponAttack(f.ctx, {
        attacker: tk,
        attackerMapId: 'm1',
        target: tk,
        targetMapId: 'm1',
        attack: unarmed,
        author: 'A',
        ignoreRange: true,
      });
    });
    expect(fist.error).toBeUndefined();
    expect(tk.hpCurrent).toBe(23); // 1d6 4 + 3
  });
});

describe('скрытый (hidden): adv/dis и отмена соседом/истинным зрением', () => {
  const entry = {
    name: 'Меч',
    hit: 'd20+5',
    damage: '1d8+3',
    rangeType: 'melee' as const,
    rangeNormal: 15,
    rangeLong: 0,
    damageType: 'slashing',
  };
  const hidden = [{ key: 'hidden' as const, name: 'Скрытый', rounds: null }];

  const prep = (opts: {
    attackerX: number;
    targetX: number;
    attackerHidden?: boolean;
    targetHidden?: boolean;
    attackerSenses?: { type: 'truesight'; range: number }[];
    targetSenses?: { type: 'truesight'; range: number }[];
  }) => {
    const attacker = makeToken('t1', {
      x: opts.attackerX,
      y: 100,
      faction: 'ally',
      conditions: opts.attackerHidden ? hidden : [],
      ...(opts.attackerSenses ? { senses: opts.attackerSenses } : {}),
    });
    const target = makeToken('t2', {
      x: opts.targetX,
      y: 100,
      faction: 'enemy',
      ac: '15',
      hpMax: '20',
      hpCurrent: 20,
      conditions: opts.targetHidden ? hidden : [],
      ...(opts.targetSenses ? { senses: opts.targetSenses } : {}),
    });
    const room = makeCombatRoom([attacker, target]);
    const f = makeConnCtx(room, { dm: true });
    const result = prepareWeaponAttack(f.ctx, {
      attacker,
      attackerMapId: 'm1',
      target,
      targetMapId: 'm1',
      attack: entry,
      author: 'A',
      ignoreRange: true,
    });
    return result.prep!;
  };

  it('скрытый атакующий: преимущество, пока цель не увидела', () => {
    expect(prep({ attackerX: 50, targetX: 150, attackerHidden: true }).advCount).toBe(1);
    // Цель с истинным зрением (10 фт в пределах 60) — отмена.
    expect(
      prep({ attackerX: 50, targetX: 150, attackerHidden: true, targetSenses: [{ type: 'truesight', range: 60 }] }).advCount
    ).toBe(0);
    // Соседняя клетка (5 фт) — тоже отмена.
    expect(prep({ attackerX: 50, targetX: 100, attackerHidden: true }).advCount).toBe(0);
  });

  it('скрытая цель: помеха, пока атакующий не увидел', () => {
    expect(prep({ attackerX: 50, targetX: 150, targetHidden: true }).disCount).toBe(1);
    expect(
      prep({ attackerX: 50, targetX: 150, targetHidden: true, attackerSenses: [{ type: 'truesight', range: 60 }] }).disCount
    ).toBe(0);
    expect(prep({ attackerX: 50, targetX: 100, targetHidden: true }).disCount).toBe(0);
  });
});

describe('тип цели и критические механики оружия', () => {
  const sword = {
    name: 'Меч',
    hit: 'd20+5',
    damage: '1d8',
    rangeType: 'melee' as const,
    rangeNormal: 5,
    rangeLong: 0,
    damageType: 'slashing',
    weaponKey: 'XPHB:Longsword',
  };
  const effect = (fields: Partial<EffectInstance>): EffectInstance => ({
    id: 'e1',
    name: 'Тест',
    duration: { type: 'permanent' },
    modifiers: [],
    ...fields,
  });
  const setup = (effects: EffectInstance[], creatureType: string) => {
    const attacker = makeToken('t1', { x: 50, y: 100, attacks: [sword], effects });
    const target = makeToken('t2', {
      x: 100,
      y: 100,
      ac: '15',
      hpMax: '100',
      hpCurrent: 100,
      faction: 'enemy',
      statblock: {
        abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        creatureType,
      },
    });
    const room = makeCombatRoom([attacker, target]);
    const f = makeConnCtx(room, { dm: true });
    return { attacker, target, f };
  };
  const attack = (
    f: ReturnType<typeof makeConnCtx>,
    attacker: ReturnType<typeof makeToken>,
    target: ReturnType<typeof makeToken>
  ) =>
    resolveWeaponAttack(f.ctx, {
      attacker,
      attackerMapId: 'm1',
      target,
      targetMapId: 'm1',
      attack: sword,
      author: 'A',
    });

  it('targetTypes / excludeTargetTypes: бонус атаки и урона только против нужного типа', () => {
    const effects = [
      effect({
        modifiers: [
          { id: 'a1', target: 'attack', mode: 'add', value: 2, filter: { weapon: true, targetTypes: ['giant'] } },
          { id: 'd1', target: 'damage', mode: 'add', value: '1d8force', filter: { weapon: true, targetTypes: ['giant'] } },
          {
            id: 'd2',
            target: 'damage',
            mode: 'add',
            value: '1d6fire',
            filter: { weapon: true, excludeTargetTypes: ['giant'] },
          },
        ],
      }),
    ];
    withRandom(0.5, () => {
      const giant = setup(effects, 'giant');
      const giantHit = attack(giant.f, giant.attacker, giant.target);
      expect(giantHit.hitRoll?.total).toBe(18); // 11 + 5 + 2
      expect(giantHit.damageRoll?.total).toBe(10); // 1d8 (5) + 1d8force (5)

      const human = setup(effects, 'humanoid');
      const humanHit = attack(human.f, human.attacker, human.target);
      expect(humanHit.hitRoll?.total).toBe(16); // 11 + 5
      expect(humanHit.damageRoll?.total).toBe(9); // 1d8 (5) + 1d6fire (4)
    });
  });

  it('critThreshold эффекта: крит на 19 только своим оружием', () => {
    const kas = effect({ critThreshold: 19, critThresholdWeapons: ['XPHB:Longsword'] });
    withRandom(0.92, () => {
      // d20 = 19, d8 = 8.
      const withKas = setup([kas], 'humanoid');
      const crit = attack(withKas.f, withKas.attacker, withKas.target);
      expect(crit.crit).toBe(true);
      expect(crit.damageRoll?.total).toBe(16); // 2d8
      const critMsg = withKas.f.room.chat.find((m) => m.kind === 'roll' && m.rollKind === 'attack');
      expect(critMsg && 'crit' in critMsg ? critMsg.crit : undefined).toBe(true);

      const otherWeapon = effect({ critThreshold: 19, critThresholdWeapons: ['XPHB:Greatsword'] });
      const normal = setup([otherWeapon], 'humanoid');
      const hit = attack(normal.f, normal.attacker, normal.target);
      expect(hit.crit).toBe(false);
      expect(hit.damageRoll?.total).toBe(8);
      const normalMsg = normal.f.room.chat.find((m) => m.kind === 'roll' && m.rollKind === 'attack');
      expect(normalMsg && 'crit' in normalMsg ? normalMsg.crit : undefined).toBe(false);
    });
  });

  it('обычные модификаторы урона оружия не дублируются на крите (бонус и 1d6 холодом)', () => {
    const blade = effect({
      modifiers: [
        { id: 'b', target: 'damage', mode: 'add', value: 2, filter: { weapon: true } },
        { id: 'cold', target: 'damage', mode: 'add', value: '1d6cold', filter: { weapon: true } },
        { id: 'crit', target: 'damage', mode: 'add', value: '7bludgeoning', filter: { weapon: true, crit: true } },
      ],
    });
    withRandom(0.999, () => {
      // d20 = 20 — крит; d8 = 8 (2d8 = 16), d6 = 6 (2d6 = 12).
      const s = setup([blade], 'humanoid');
      const r = attack(s.f, s.attacker, s.target);
      expect(r.crit).toBe(true);
      expect(r.damageRoll?.total).toBe(16 + 2 + 12 + 7);
    });
  });

  it('крит-бонус: filter.nat20 только на натуральной 20, filter.crit — на любом крите', () => {
    const smiting = effect({
      modifiers: [
        { id: 'm1', target: 'damage', mode: 'add', value: '7bludgeoning', filter: { weapon: true, nat20: true } },
        {
          id: 'm2',
          target: 'damage',
          mode: 'add',
          value: '14bludgeoning',
          filter: { weapon: true, nat20: true, targetTypes: ['construct'] },
        },
        { id: 'm3', target: 'damage', mode: 'add', value: '3fire', filter: { weapon: true, crit: true } },
      ],
    });
    withRandom(0.999, () => {
      // d20 = 20, d8 = 8.
      const human = setup([smiting], 'humanoid');
      const r = attack(human.f, human.attacker, human.target);
      expect(r.crit).toBe(true);
      expect(r.damageRoll?.total).toBe(16 + 7 + 3);
      const construct = setup([smiting], 'construct');
      const rc = attack(construct.f, construct.attacker, construct.target);
      expect(rc.damageRoll?.total).toBe(16 + 7 + 14 + 3);
    });
    withRandom(0.92, () => {
      // d20 = 19: крит от эффекта, но не натуральная 20.
      const champion = effect({ critThreshold: 19, critThresholdWeapons: ['XPHB:Longsword'] });
      const human = setup([smiting, champion], 'humanoid');
      const r = attack(human.f, human.attacker, human.target);
      expect(r.crit).toBe(true);
      expect(r.damageRoll?.total).toBe(16 + 3);
    });
  });
});
