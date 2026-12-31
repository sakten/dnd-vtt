import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_ABILITIES, type AttackEntry } from 'shared/domain';
import { triggerOn } from 'shared/rules';
import { registerActionHandlers } from '../actions';
import { resolveWeaponAttack } from '../attackResolve';
import { registerSpellHandlers } from '../spells';
import { registerDiceHandlers } from '../dice';
import { pendingOffers, registerReactionHandlers } from '../reactions';
import { makeCombatRoom as makeRoom, makeToken } from '../../test/fixtures';
import { makeConnCtx as makeCtx } from '../../test/ctx';
import { combatOf, casterSheet, casterResources } from '../../test/handlers';

describe('action:use — attacks and riders', () => {
  it('досягаемость: +10 фт в свой ход позволяет бить с 10 фт', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', attacks: [sword], x: 100, y: 100 }),
        makeToken('t2', { x: 200, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [] };
    room.resources.p1 = casterResources();
    combatOf(room).active = false;
    const [attacker, target] = room.scene.maps[0]!.tokens;
    attacker!.effects = [
      {
        id: 'reach1',
        name: 'Досягаемость',
        duration: { type: 'endOfTurn', of: 'target' },
        modifiers: [{ id: 'm1', target: 'reach', mode: 'add', value: 10 }],
      },
    ];
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.9); // d20 = 19
    const f = makeCtx(room, { playerId: 'p1' });
    const input = {
      attacker: attacker!,
      attackerMapId: 'm1',
      target: target!,
      targetMapId: 'm1',
      attack: sword,
      prefix: 't1',
      author: 't1',
    };
    const withReach = resolveWeaponAttack(f.ctx, input);
    attacker!.effects = [];
    const without = resolveWeaponAttack(f.ctx, input);
    rand.mockRestore();

    expect(withReach.error).toBeUndefined();
    expect(withReach.hitSuccess).toBe(true);
    expect(without.error?.code).toBe('attackOutOfReach');
  });

  it('атака оружием сквозь стену запрещена (нет чистого пути)', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', attacks: [sword], x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
      ],
      { p1: 'lib1' }
    );
    room.scene.maps[0]!.walls = [{ id: 'w1', x1: 125, y1: 50, x2: 125, y2: 150, kind: 'wall' }];
    room.sheets.p1 = { ...casterSheet(), spells: [] };
    room.resources.p1 = casterResources();
    combatOf(room).active = false;
    const [attacker, target] = room.scene.maps[0]!.tokens;
    const f = makeCtx(room, { playerId: 'p1' });

    const result = resolveWeaponAttack(f.ctx, {
      attacker: attacker!,
      attackerMapId: 'm1',
      target: target!,
      targetMapId: 'm1',
      attack: sword,
      prefix: 't1',
      author: 't1',
    });

    expect(result.error?.code).toBe('noClearPath');
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'attack')).toBe(false);
  });

  it('край цели виден из-за угла — атака разрешена', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', attacks: [sword], x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
      ],
      { p1: 'lib1' }
    );
    room.scene.maps[0]!.walls = [{ id: 'w1', x1: 125, y1: 100, x2: 125, y2: 150, kind: 'wall' }];
    room.sheets.p1 = { ...casterSheet(), spells: [] };
    room.resources.p1 = casterResources();
    combatOf(room).active = false;
    const [attacker, target] = room.scene.maps[0]!.tokens;
    const f = makeCtx(room, { playerId: 'p1' });

    const result = resolveWeaponAttack(f.ctx, {
      attacker: attacker!,
      attackerMapId: 'm1',
      target: target!,
      targetMapId: 'm1',
      attack: sword,
      prefix: 't1',
      author: 't1',
    });

    expect(result.error).toBeUndefined();
    expect(result.hitRoll).toBeDefined();
  });

  it('Шквал ударов: бонусное действие, фокус и +2 доп. атаки', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.sheets.p1 = { ...casterSheet(), classes: [{ className: 'monk', level: 2 }], spells: [] };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [{ id: 'r1', key: 'monk:focus', name: 'Фокус', current: 2, max: 2, reset: 'short' }],
    };
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'class:monk:focus/flurryOfBlows' });

    const tk = room.scene.maps[0]!.tokens[0]!;
    const turn = combatOf(room).turns.e1!;
    expect(turn.flurryAttacks).toBe(2);
    expect(turn.bonusActionUsed).toBe(true);
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
    turn.actionUsed = true;
    expect(f.manager.canAttack(room, 'm1', tk)).toBe(false); // оружием запас Шквала не потратить
    expect(f.manager.canAttack(room, 'm1', tk, { unarmed: true })).toBe(true);
    f.manager.consumeAttack(room, 'm1', tk, { unarmed: true });
    f.manager.consumeAttack(room, 'm1', tk, { unarmed: true });
    expect(turn.flurryAttacks).toBe(0);
    expect(f.manager.canAttack(room, 'm1', tk, { unarmed: true })).toBe(false);
  });

  it('Безоружный удар монаха: атака действием, запас Extra Attack и Шквала', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1' }), makeToken('t2', { hpMax: '30', hpCurrent: 30, ac: '5' })],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), classes: [{ className: 'monk', level: 5 }], spells: [] };
    room.resources.p1 = casterResources();
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.9); // d20 = 19 — попадание
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'unarmedStrike', targetIds: ['t2'] });
    const turn = combatOf(room).turns.e1!;
    expect(turn.actionUsed).toBe(true);
    expect(turn.attacksRemaining).toBe(1); // Extra Attack монаха 5
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'attack')).toBe(true);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'unarmedStrike', targetIds: ['t2'] });
    expect(turn.attacksRemaining).toBe(0);

    turn.flurryAttacks = 1;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'unarmedStrike', targetIds: ['t2'] });
    rand.mockRestore();
    expect(turn.flurryAttacks).toBe(0);
  });

  it('явный безоружный удар из листа переопределяет расчётный', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1' }), makeToken('t2', { hpMax: '30', hpCurrent: 30, ac: '5' })],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'monk', level: 5 }],
      spells: [],
      attacks: [
        {
          name: 'Unarmed Strike',
          kind: 'unarmed',
          hit: 'd20+99',
          damage: '7',
          damageType: 'bludgeoning',
          rangeType: 'melee',
          rangeNormal: 5,
          rangeLong: 0,
        },
      ],
    };
    room.resources.p1 = casterResources();
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.9);
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'unarmedStrike', targetIds: ['t2'] });
    rand.mockRestore();

    expect(f.emitted.filter((e) => e.event === 'chat:error').map((e) => e.payload)).toEqual([]);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(23); // 30 − 7 из листа
  });

  it('формулы атак понимают характеристики и бонус владения (str/dex/pb)', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1' }), makeToken('t2', { hpMax: '30', hpCurrent: 30, ac: '5' })],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, str: 16, dex: 14 },
      classes: [{ className: 'fighter', level: 5 }],
      spells: [],
      attacks: [
        {
          name: 'Меч',
          hit: 'd20+str',
          damage: 'd6+dex+pb',
          damageType: 'slashing',
          rangeType: 'melee',
          rangeNormal: 5,
          rangeLong: 0,
        },
      ],
    };
    room.resources.p1 = casterResources();
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.9); // d20 19 (попадание), d6 6
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    expect(f.emitted.filter((e) => e.event === 'chat:error').map((e) => e.payload)).toEqual([]);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(19); // 30 − (6 + Ловкость 2 + PB 3)
  });

  it('Ошеломляющий удар: окно после попадания, CON-спас и stunned', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1' }), makeToken('t2', { hpMax: '30', hpCurrent: 30, ac: '5' })],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, dex: 14 },
      classes: [{ className: 'monk', level: 5 }],
      spells: [],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [{ id: 'r1', key: 'monk:focus', name: 'Фокус', current: 2, max: 2, reset: 'short' }],
    };
    const rand = vi
      .spyOn(Math, 'random')
      .mockReturnValueOnce(0.9) // попадание безоружным (d20 19)
      .mockReturnValueOnce(0.1) // провал CON-спасброска (d20 3)
      .mockReturnValueOnce(0.9); // урон 1d8 = 8
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'unarmedStrike', targetIds: ['t2'] });

    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'rider:monk:stunningStrike')
    );
    expect(offer).toBeDefined();

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offer!.id, optionId: 'rider:monk:stunningStrike' });
    rand.mockRestore();

    const target = room.scene.maps[0]!.tokens[1]!;
    expect(target.conditions.some((c) => c.key === 'stunned')).toBe(true);
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
    expect(target.hpCurrent).toBe(20); // 30 − (8 + Ловкость 2) после окна
  });

  it('Searing Smite: окно после попадания, апкаст-огонь и эффект до спасброска CON', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 5,
    };
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1', attacks: [sword] }), makeToken('t2', { hpMax: '30', hpCurrent: 30, ac: '5' })],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      attacks: [sword],
      classes: [{ className: 'paladin', level: 5 }],
      spells: [{ key: 'XPHB:Searing Smite', className: 'paladin' }],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [
        { level: 1, current: 2, max: 2 },
        { level: 2, current: 1, max: 1 },
      ],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 17 — попадание; d8 7; 2d6 — по 5
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id.startsWith('smite:XPHB:Searing Smite'))
    );
    expect(offer).toBeDefined();
    // Один пункт на заклинание, круги — выбором рядом; девятых кругов не предлагаем.
    const smiteOptions = offer!.options.filter((op) => op.spellKey === 'XPHB:Searing Smite');
    expect(smiteOptions).toHaveLength(1);
    expect(smiteOptions[0]!.levels).toEqual([1, 2]);
    expect(offer!.options.some((op) => op.id === 'smite:XPHB:Searing Smite@9')).toBe(false);

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offer!.id, optionId: 'smite:XPHB:Searing Smite@2' });
    rand.mockRestore();

    const target = room.scene.maps[0]!.tokens[1]!;
    expect(target.hpCurrent).toBe(10); // 30 − (1d8+3 = 10) − (2d6 огня = 10)
    expect(room.resources.p1!.spellSlots[1]!.current).toBe(0);
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
    const effect = target.effects.find((e) => e.sourceKey === 'XPHB:Searing Smite');
    expect(effect?.duration).toMatchObject({ type: 'untilSave', ability: 'con' });
    expect(effect?.maxRounds).toBe(10); // спелл на 1 минуту
    expect(effect ? triggerOn(effect, 'startOfTurn')?.turn?.damage?.dice : undefined).toBe('1d6 + 1d6');
  });

  it('Ensnaring Strike: спас STR при попадании, провал — опутан', () => {
    const bow: AttackEntry = {
      name: 'Лук',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'piercing',
      rangeType: 'ranged',
      rangeNormal: 80,
      rangeLong: 320,
    };
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1', attacks: [bow], x: 100, y: 100 }), makeToken('t2', { hpMax: '30', hpCurrent: 30, ac: '5', x: 150, y: 100 })],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      attacks: [bow],
      classes: [{ className: 'ranger', level: 5 }],
      spells: [{ key: 'XPHB:Ensnaring Strike', className: 'ranger' }],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [{ level: 1, current: 2, max: 2 }],
    };
    const rand = vi
      .spyOn(Math, 'random')
      .mockReturnValueOnce(0.8) // попадание
      .mockReturnValueOnce(0.1) // провал STR-спасброска
      .mockReturnValueOnce(0.8); // урон 1d8
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id.startsWith('smite:XPHB:Ensnaring Strike'))
    );
    expect(offer).toBeDefined();
    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offer!.id, optionId: 'smite:XPHB:Ensnaring Strike@1' });
    rand.mockRestore();

    const target = room.scene.maps[0]!.tokens[1]!;
    expect(target.conditions.some((c) => c.key === 'restrained')).toBe(true);
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(1);
    const effect = target.effects.find((e) => e.sourceKey === 'XPHB:Ensnaring Strike');
    expect(effect?.escape).toEqual({ ability: 'str', skill: 'athletics', dc: 14 });
  });

  it('Thunderous Smite: спас STR, толчок на 10 фт и ничком', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 5,
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', attacks: [sword], x: 100, y: 100 }),
        makeToken('t2', { hpMax: '30', hpCurrent: 30, ac: '5', x: 150, y: 100 }),
      ],
      { p1: 'lib1' }
    );
    room.scene.maps[0]!.width = 1000;
    room.scene.maps[0]!.height = 1000;
    room.sheets.p1 = {
      ...casterSheet(),
      attacks: [sword],
      classes: [{ className: 'paladin', level: 5 }],
      spells: [{ key: 'XPHB:Thunderous Smite', className: 'paladin' }],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [{ level: 1, current: 2, max: 2 }],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.1); // попадание 8, провал спаса 3, минимум костей
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id.startsWith('smite:XPHB:Thunderous Smite'))
    );
    expect(offer).toBeDefined();
    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offer!.id, optionId: 'smite:XPHB:Thunderous Smite@1' });
    rand.mockRestore();

    const target = room.scene.maps[0]!.tokens[1]!;
    expect(target.conditions.some((c) => c.key === 'prone')).toBe(true);
    expect({ x: target.x, y: target.y }).toEqual({ x: 275, y: 125 }); // толчок 10 фт = 2 клетки, позиция по сетке
    expect(target.hpCurrent).toBe(24); // 30 − (1d8+3 = 4) − (2d6 звуком = 2)
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(1);
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
  });

  it('Banishing Smite: изгнание только при остатке ≤ 50 HP', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 5,
    };
    const setup = (hpCurrent: number) => {
      const room = makeRoom(
        [makeToken('t1', { libraryItemId: 'lib1', attacks: [sword] }), makeToken('t2', { hpMax: '200', hpCurrent, ac: '5' })],
        { p1: 'lib1' }
      );
      room.sheets.p1 = {
        ...casterSheet(),
        attacks: [sword],
        classes: [{ className: 'paladin', level: 9 }],
        spells: [{ key: 'XPHB:Banishing Smite', className: 'paladin' }],
      };
      room.resources.p1 = {
        ...casterResources(),
        spellSlots: [{ level: 5, current: 2, max: 2 }],
      };
      const rand = vi.spyOn(Math, 'random').mockReturnValue(0.1); // попадание, провал CHA-спаса, минимум костей
      const f = makeCtx(room, { playerId: 'p1' });
      registerActionHandlers(f.ctx);
      registerReactionHandlers(f.ctx);
      f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
      const offer = pendingOffers('TEST').find((o) =>
        o.options.some((op) => op.id.startsWith('smite:XPHB:Banishing Smite'))
      );
      expect(offer).toBeDefined();
      const f2 = makeCtx(room, { playerId: 'p1' });
      registerReactionHandlers(f2.ctx);
      f2.invoke('reaction:respond', { id: offer!.id, optionId: 'smite:XPHB:Banishing Smite@5' });
      rand.mockRestore();
      return room;
    };

    // Урон 4 + 5 = 9: у цели с 200 HP остаётся 191 — спаса нет, изгнания нет.
    const high = setup(200);
    expect(high.scene.maps[0]!.tokens[1]!.effects.some((e) => e.banish)).toBe(false);
    // HP > 50: спас CHA не бросается вовсе — ни броска, ни сообщения об отражении.
    expect(high.chat.filter((m) => m.kind === 'roll' && m.rollKind === 'save')).toHaveLength(0);
    expect(high.chat.some((m) => m.kind === 'text' && m.system?.code === 'spells.smiteResisted')).toBe(false);

    // У цели с 40 HP остаётся 31 — ровно один спас CHA (после урона), изгнание и концентрация.
    const low = setup(40);
    const target = low.scene.maps[0]!.tokens[1]!;
    expect(low.chat.filter((m) => m.kind === 'roll' && m.rollKind === 'save')).toHaveLength(1);
    const effect = target.effects.find((e) => e.banish);
    expect(effect?.sourceKey).toBe('XPHB:Banishing Smite');
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 10 });
    expect(target.conditions.some((c) => c.key === 'incapacitated')).toBe(true);
    expect(combatOf(low).turns.e1!.concentrationId).toBeTruthy();
  });

  it('Divine Smite: +1d8 против нежити и исчадий', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 5,
    };
    const smite = (creatureType?: string) => {
      const room = makeRoom(
        [
          makeToken('t1', { libraryItemId: 'lib1', attacks: [sword] }),
          makeToken('t2', {
            hpMax: '30',
            hpCurrent: 30,
            ac: '5',
            ...(creatureType ? { statblock: { abilities: DEFAULT_ABILITIES, creatureType } } : {}),
          }),
        ],
        { p1: 'lib1' }
      );
      room.sheets.p1 = {
        ...casterSheet(),
        attacks: [sword],
        classes: [{ className: 'paladin', level: 5 }],
        spells: [{ key: 'XPHB:Divine Smite', className: 'paladin' }],
      };
      room.resources.p1 = {
        ...casterResources(),
        spellSlots: [{ level: 1, current: 2, max: 2 }],
      };
      const rand = vi.spyOn(Math, 'random').mockReturnValue(0.1); // попадание, минимум костей
      const f = makeCtx(room, { playerId: 'p1' });
      registerActionHandlers(f.ctx);
      registerReactionHandlers(f.ctx);
      f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
      const offer = pendingOffers('TEST').find((o) =>
        o.options.some((op) => op.id.startsWith('smite:XPHB:Divine Smite'))
      );
      expect(offer).toBeDefined();
      const f2 = makeCtx(room, { playerId: 'p1' });
      registerReactionHandlers(f2.ctx);
      f2.invoke('reaction:respond', { id: offer!.id, optionId: 'smite:XPHB:Divine Smite@1' });
      rand.mockRestore();
      return room.scene.maps[0]!.tokens[1]!;
    };

    expect(smite('undead').hpCurrent).toBe(23); // 30 − (1d8+3 = 4) − (2d8+1d8 = 3)
    expect(smite('fiend').hpCurrent).toBe(23);
    expect(smite().hpCurrent).toBe(24); // 30 − 4 − (2d8 = 2)
  });

  it('Hail of Thorns: спас DEX цели и всех существ в 5 фт', () => {
    const bow: AttackEntry = {
      name: 'Лук',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'piercing',
      rangeType: 'ranged',
      rangeNormal: 80,
      rangeLong: 320,
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', attacks: [bow], x: 0, y: 100 }),
        makeToken('t2', { hpMax: '30', hpCurrent: 30, ac: '5', x: 150, y: 100 }),
        makeToken('t3', { hpMax: '30', hpCurrent: 30, ac: '5', x: 200, y: 100 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      attacks: [bow],
      classes: [{ className: 'ranger', level: 5 }],
      spells: [{ key: 'XPHB:Hail of Thorns', className: 'ranger' }],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [{ level: 1, current: 2, max: 2 }],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.1); // попадание, провал спасов, минимум костей
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id.startsWith('smite:XPHB:Hail of Thorns'))
    );
    expect(offer).toBeDefined();
    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offer!.id, optionId: 'smite:XPHB:Hail of Thorns@1' });
    rand.mockRestore();

    const [, t2, t3] = room.scene.maps[0]!.tokens;
    expect(t2!.hpCurrent).toBe(24); // 30 − (1d8+3 = 4) − (1d10 = 2)
    expect(t3!.hpCurrent).toBe(28); // 30 − (1d10 = 2)
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(1);
  });

  it('Lightning Arrow: замена урона оружия (промах — половина) и всплеск в 10 фт', () => {
    const bow: AttackEntry = {
      name: 'Лук',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'piercing',
      rangeType: 'ranged',
      rangeNormal: 80,
      rangeLong: 320,
    };
    const setup = (ac: string, roll: number) => {
      const room = makeRoom(
        [
          makeToken('t1', { libraryItemId: 'lib1', attacks: [bow], x: 0, y: 100 }),
          makeToken('t2', { hpMax: '30', hpCurrent: 30, ac, x: 150, y: 100 }),
          makeToken('t3', { hpMax: '30', hpCurrent: 30, ac: '5', x: 250, y: 100 }),
        ],
        { p1: 'lib1' }
      );
      room.sheets.p1 = {
        ...casterSheet(),
        attacks: [bow],
        classes: [{ className: 'ranger', level: 9 }],
        spells: [{ key: 'XPHB:Lightning Arrow', className: 'ranger' }],
      };
      room.resources.p1 = {
        ...casterResources(),
        spellSlots: [{ level: 3, current: 2, max: 2 }],
      };
      const rand = vi.spyOn(Math, 'random').mockReturnValue(roll);
      const f = makeCtx(room, { playerId: 'p1' });
      registerActionHandlers(f.ctx);
      registerReactionHandlers(f.ctx);
      f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
      const offer = pendingOffers('TEST').find((o) =>
        o.options.some((op) => op.id.startsWith('smite:XPHB:Lightning Arrow'))
      );
      expect(offer).toBeDefined();
      const f2 = makeCtx(room, { playerId: 'p1' });
      registerReactionHandlers(f2.ctx);
      f2.invoke('reaction:respond', { id: offer!.id, optionId: 'smite:XPHB:Lightning Arrow@3' });
      rand.mockRestore();
      return room;
    };

    // Промах (AC 20, d20 3+5): замена 4d8 = 4 → половина 2; t3 в 10 фт: 2d8 = 2.
    const miss = setup('20', 0.1);
    const [, missTarget, missNear] = miss.scene.maps[0]!.tokens;
    expect(missTarget!.hpCurrent).toBe(28);
    expect(missNear!.hpCurrent).toBe(28);

    // Попадание (AC 5, d20 20 — крит): замена удваивается, 8d8 = 64; урон оружия не идёт.
    const hit = setup('5', 0.99);
    const [, hitTarget, hitNear] = hit.scene.maps[0]!.tokens;
    expect(hitTarget!.hpCurrent).toBe(-34); // 30 − 64
    expect(hitNear!.hpCurrent).toBe(22); // 30 − (2d8 = 16, спас пройден — половина 8)
  });

  it('Searing Smite не предлагается для дальнего оружия и не кастуется напрямую', () => {
    const bow: AttackEntry = {
      name: 'Лук',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'piercing',
      rangeType: 'ranged',
      rangeNormal: 80,
      rangeLong: 320,
    };
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1', attacks: [bow], x: 100, y: 100 }), makeToken('t2', { hpMax: '30', hpCurrent: 30, ac: '5', x: 150, y: 100 })],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      attacks: [bow],
      classes: [{ className: 'paladin', level: 5 }],
      spells: [{ key: 'XPHB:Searing Smite', className: 'paladin' }],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [{ level: 1, current: 2, max: 2 }],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8);
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    expect(pendingOffers('TEST').some((o) => o.options.some((op) => op.id.startsWith('smite:')))).toBe(false);

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f2.ctx);
    f2.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Searing Smite', targetIds: ['t2'] });
    expect((f2.selfEvents('chat:error')[0]?.payload as { code?: string } | undefined)?.code).toBe('smiteOnHitOnly');
  });

  it('Отражение атак: снижает урон и открывает окно перенаправления', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [sword], x: 100, y: 100 }),
        makeToken('t2', { libraryItemId: 'lib2', x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = { ...casterSheet(), classes: [{ className: 'monk', level: 3 }], spells: [] };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [{ id: 'r1', key: 'monk:focus', name: 'Фокус', current: 2, max: 2, reset: 'short' }],
    };
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'T2', imageUrl: '', initiative: 5, bonus: '' });
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 17, 1d8 7, 1d10 9
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    const deflect = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'feature:monk:deflectAttacks')
    );
    expect(deflect).toBeDefined();

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: deflect!.id, optionId: 'feature:monk:deflectAttacks' });
    rand.mockRestore();

    const redirect = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'feature:monk:deflectAttacks:redirect')
    );
    expect(redirect).toBeDefined();
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30); // урон погашен
    f2.invoke('reaction:respond', { id: redirect!.id, optionId: null });
  });

  it('Отражение атак: перенаправление бьёт атакующего спасом Ловкости', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [sword], x: 100, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t2', { libraryItemId: 'lib2', x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = { ...casterSheet(), classes: [{ className: 'monk', level: 3 }], spells: [] };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [{ id: 'r1', key: 'monk:focus', name: 'Фокус', current: 2, max: 2, reset: 'short' }],
    };
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'T2', imageUrl: '', initiative: 5, bonus: '' });
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 17, 1d8 7, 1d10 9
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    const deflect = pendingOffers('TEST')[0]!;
    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: deflect.id, optionId: 'feature:monk:deflectAttacks' });

    const redirect = pendingOffers('TEST')[0]!;
    rand.mockReturnValue(0.1); // спас 3 против СЛ 10 — провал, урон 2d6 = 2
    f2.invoke('reaction:respond', { id: redirect.id, optionId: 'feature:monk:deflectAttacks:redirect' });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[0]!.hpCurrent).toBe(28);
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
  });

  it('Отражение атак не предлагается, когда бьют не монаха', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [sword], x: 100, y: 100 }),
        makeToken('t2', { libraryItemId: 'lib2', x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
        makeToken('t3', { libraryItemId: 'lib3', x: 200, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p2: 'lib2', p3: 'lib3' }
    );
    room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
    room.players.push({ id: 'p3', name: 'P3', role: 'player', isConnected: true, socketId: null });
    room.sheets.p2 = { ...casterSheet(), classes: [{ className: 'fighter', level: 3 }], spells: [] };
    room.resources.p2 = casterResources();
    room.sheets.p3 = { ...casterSheet(), classes: [{ className: 'monk', level: 3 }], spells: [] };
    room.resources.p3 = {
      ...casterResources(),
      spellSlots: [],
      resources: [{ id: 'r1', key: 'monk:focus', name: 'Фокус', current: 2, max: 2, reset: 'short' }],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 17, 1d8 7
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(room.resources.p2!.hp.current).toBe(23); // урон прошёл без окна монаха
  });

  it('Отражение атак не снижает урон не B/P/S типа', () => {
    const ray: AttackEntry = {
      name: 'Луч',
      hit: 'd20',
      damage: '1d8',
      damageType: 'fire',
      rangeType: 'ranged',
      rangeNormal: 60,
      rangeLong: 120,
    };
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [ray], x: 100, y: 100 }),
        makeToken('t2', { libraryItemId: 'lib2', x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = { ...casterSheet(), classes: [{ className: 'monk', level: 3 }], spells: [] };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [{ id: 'r1', key: 'monk:focus', name: 'Фокус', current: 2, max: 2, reset: 'short' }],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 17, 1d8 7
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(room.resources.p1!.hp.current).toBe(23);
  });

  it('Сбит с ног: дальняя атака по цели идёт с помехой', () => {
    const bow: AttackEntry = {
      name: 'Лук',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'piercing',
      rangeType: 'ranged',
      rangeNormal: 80,
      rangeLong: 320,
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', attacks: [bow], x: 100, y: 100 }),
        makeToken('t2', {
          faction: 'enemy',
          x: 250,
          y: 100,
          hpMax: '30',
          hpCurrent: 30,
          ac: '5',
          conditions: [{ key: 'prone', name: 'Сбит с ног' }],
        }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), attacks: [bow], spells: [] };
    room.resources.p1 = casterResources();
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8);
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerDiceHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    combatOf(room).turns.e1!.actionUsed = false;
    f.invoke('dice:attack', { tokenId: 't1', targetId: 't2', attackIndex: 0 });
    rand.mockRestore();

    const attacks = room.chat
      .filter((m) => m.kind === 'roll' && m.rollKind === 'attack')
      .map((m) => m as { roll: { dice: { advantage?: 'a' | 'd' | null }[] } });
    expect(f.emitted.filter((e) => e.event === 'chat:error').map((e) => (e.payload as { code?: string }).code)).toEqual([]);
    expect(attacks).toHaveLength(2);
    expect(attacks[0]!.roll.dice[0]?.advantage).toBe('d');
    expect(attacks[1]!.roll.dice[0]?.advantage).toBe('d');
    const message = room.chat.find((m) => m.kind === 'roll' && m.rollKind === 'attack') as
      | { labelParams?: { sources?: { kind: string; key?: string }[] } }
      | undefined;
    expect(message?.labelParams?.sources?.some((s) => s.kind === 'condition' && s.key === 'prone')).toBe(true);
  });

  it('Сбит с ног: дальняя атака заклинанием по цели идёт с помехой', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', {
          faction: 'enemy',
          x: 250,
          y: 100,
          hpMax: '30',
          hpCurrent: 30,
          ac: '5',
          conditions: [{ key: 'prone', name: 'Сбит с ног' }],
        }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Fire Bolt', className: 'wizard' }] };
    room.resources.p1 = casterResources();
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8);
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Fire Bolt', targetIds: ['t2'] });
    rand.mockRestore();

    const attack = room.chat.find((m) => m.kind === 'roll' && m.rollKind === 'attack') as
      | { roll: { dice: { advantage?: 'a' | 'd' | null }[] } }
      | undefined;
    expect(attack?.roll.dice[0]?.advantage).toBe('d');
  });

  it('Щит духов предлагается, когда бьют союзника (reduceDamage: creature)', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [sword], x: 100, y: 100 }),
        makeToken('t2', { libraryItemId: 'lib2', x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
        makeToken('t3', { libraryItemId: 'lib3', x: 200, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p2: 'lib2', p3: 'lib3' }
    );
    room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
    room.players.push({ id: 'p3', name: 'P3', role: 'player', isConnected: true, socketId: null });
    room.sheets.p2 = { ...casterSheet(), classes: [{ className: 'fighter', level: 3 }], spells: [] };
    room.resources.p2 = casterResources();
    room.sheets.p3 = {
      ...casterSheet(),
      classes: [{ className: 'barbarian', level: 6, subclass: 'ancestralGuardian' }],
      spells: [],
    };
    room.resources.p3 = casterResources();
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 17, 1d8 7, 2d6 по 5
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    const shield = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'feature:barbarian.ancestralGuardian:spiritShield')
    );
    expect(shield).toBeDefined();

    const f3 = makeCtx(room, { playerId: 'p3' });
    registerReactionHandlers(f3.ctx);
    f3.invoke('reaction:respond', { id: shield!.id, optionId: 'feature:barbarian.ancestralGuardian:spiritShield' });
    rand.mockRestore();

    expect(room.resources.p2!.hp.current).toBe(30); // 7 − 10 → 0
  });

  it('Ярость вешает эффект: сопротивление B/P/S и бонус урона по уровню', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'barbarian', level: 9 }],
      spells: [],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [{ id: 'r1', key: 'barbarian:rage', name: 'Ярость', current: 2, max: 2, reset: 'short' }],
    };
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'class:barbarian:rage' });

    const tk = room.scene.maps[0]!.tokens[0]!;
    const rage = tk.effects.find((e) => e.name === 'Ярость');
    expect(rage).toBeDefined();
    expect(rage!.duration).toEqual({ type: 'rounds', rounds: 10 });
    expect(rage!.modifiers.find((m) => m.target === 'damage' && m.mode === 'add')?.value).toBe(3);
    expect(rage!.modifiers.filter((m) => m.mode === 'resistance')).toHaveLength(6);
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
  });

  it('Безрассудная атака: преимущество своим Str-атакам и атакам по себе', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'barbarian', level: 2 }],
      spells: [],
    };
    room.resources.p1 = { ...casterResources(), spellSlots: [], resources: [] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'class:barbarian:recklessAttack' });

    const tk = room.scene.maps[0]!.tokens[0]!;
    const reckless = tk.effects.find((e) => e.name === 'Безрассудная атака');
    expect(reckless?.modifiers.map((m) => m.filter?.direction)).toEqual(['self', 'against']);
  });

  it('«Выпутаться» снимает эффект проверкой характеристики', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    const tk = room.scene.maps[0]!.tokens[0]!;
    tk.effects = [
      {
        id: 'web1',
        name: 'Web',
        duration: { type: 'permanent' },
        modifiers: [],
        conditions: ['restrained'],
        escape: { ability: 'str', skill: 'athletics', dc: 15 },
      },
    ];
    tk.conditions = [{ key: 'restrained', name: 'Обездвижен', effectId: 'web1' }];
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.7); // d20 = 15
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'escape:web1' });
    rand.mockRestore();

    expect(tk.effects).toHaveLength(0);
    expect(tk.conditions).toHaveLength(0);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
  });

  it('игрок не может действовать не в свой ход', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.scene.maps[0]!.tokens.push(makeToken('t2'));
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    combatOf(room).currentIndex = 1;
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'dash' });
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
    expect(f.emitted.some((e) => e.event === 'chat:error')).toBe(true);
  });

  it('реакционное действие доступно не в свой ход и тратит реакцию', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.scene.maps[0]!.tokens[0]!.statblock = {
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      actions: [{ id: 'parry', name: 'Парирование', source: 'monster', costs: ['reaction'] }],
    };
    room.scene.maps[0]!.tokens.push(makeToken('t2'));
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    combatOf(room).currentIndex = 1;
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'parry', slot: 'reaction' });
    expect(combatOf(room).turns.e1!.reactionUsed).toBe(true);
    expect(f.emitted.some((e) => e.event === 'chat:error')).toBe(false);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'parry', slot: 'reaction' });
    expect(
      f.emitted.some((e) => e.event === 'chat:error' && (e.payload as { code?: string }).code === 'reactionSpent')
    ).toBe(true);
  });

  it('Атака списывает действие и оружие бьёт', () => {
    const room = makeRoom([makeToken('t1')], {});
    const token = room.scene.maps[0]!.tokens[0]!;
    token.attacks = [
      { name: 'Bite', hit: 'd20+5', damage: 'd6+3', rangeType: 'none', rangeNormal: 0, rangeLong: 0 },
    ];
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0 });

    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(combatOf(room).turns.e1!.attacksRemaining).toBe(0);
    expect(room.chat.length).toBeGreaterThan(0);
  });

  it('Mirror Image: атакующий с blindsight или truesight игнорирует образы', () => {
    for (const sense of ['blindsight', 'truesight'] as const) {
      const room = makeRoom(
        [
          makeToken('t1', {
            senses: [{ type: sense, range: 30 }],
            attacks: [{ name: 'Bite', hit: 'd20+5', damage: 'd6+3', rangeType: 'none', rangeNormal: 0, rangeLong: 0 }],
          }),
          makeToken('t2', { hpMax: '30', hpCurrent: 30 }),
        ],
        {}
      );
      const target = room.scene.maps[0]!.tokens[1]!;
      target.effects = [
        {
          id: 'mi1',
          name: 'Mirror Image',
          duration: { type: 'rounds', rounds: 10 },
          modifiers: [],
          misdirect: { charges: 1, die: 'd6', threshold: 3 },
        },
      ];
      const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 = 17 (попал), урон без подмены
      const f = makeCtx(room, { dm: true });
      registerActionHandlers(f.ctx);

      f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
      rand.mockRestore();

      expect(target.hpCurrent, sense).toBeLessThan(30);
      expect(target.effects, sense).toHaveLength(1);
      expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'misdirect.hit'), sense).toBe(false);
    }
  });

  it('Mirror Image: попадание принимает образ, урона нет', () => {
    const room = makeRoom(
      [
        makeToken('t1', {
          attacks: [{ name: 'Bite', hit: 'd20+5', damage: 'd6+3', rangeType: 'none', rangeNormal: 0, rangeLong: 0 }],
        }),
        makeToken('t2', { hpMax: '30', hpCurrent: 30 }),
      ],
      {}
    );
    const target = room.scene.maps[0]!.tokens[1]!;
    target.effects = [
      {
        id: 'mi1',
        name: 'Mirror Image',
        duration: { type: 'rounds', rounds: 10 },
        modifiers: [],
        misdirect: { charges: 1, die: 'd6', threshold: 3 },
      },
    ];
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 = 17 (попал), d6 = 5 (образ)
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    expect(target.hpCurrent).toBe(30);
    expect(target.effects).toHaveLength(0);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'misdirect.hit')).toBe(true);
  });
});
