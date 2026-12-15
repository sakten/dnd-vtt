import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_ABILITIES, type AttackEntry, type LibraryItem, type TokenStatblock } from 'shared/domain';
import { registerActionHandlers } from '../actions';
import { makeCombatRoom as makeRoom, makeToken } from '../../test/fixtures';
import { makeConnCtx as makeCtx } from '../../test/ctx';
import { combatOf } from '../../test/handlers';

describe('action:use — monster abilities', () => {
  it('способность монстра из статблока: атака тратит действие, сейв вешает состояние', () => {
    const statblock: TokenStatblock = {
      abilities: { ...DEFAULT_ABILITIES },
      attackBonus: '+5',
      saveDc: 13,
      actions: [
        {
          id: 'bite',
          name: 'Укус',
          source: 'monster',
          costs: ['action'],
          ability: {
            attack: { rangeType: 'melee', damage: '1d6+2', types: ['piercing'] },
            save: { ability: 'con' },
            effects: [{ condition: 'poisoned', duration: { type: 'rounds', rounds: 1 } }],
          },
        },
      ],
    };
    const room = makeRoom([makeToken('t1', { statblock }), makeToken('t2', { hpMax: '30', hpCurrent: 30 })]);
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    const rand = vi
      .spyOn(Math, 'random')
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'bite', targetIds: ['t2'] });
    rand.mockRestore();

    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(24);
    expect(room.scene.maps[0]!.tokens[1]!.conditions.some((c) => c.key === 'poisoned')).toBe(true);
  });

  it('атака вне досягаемости не тратит действие', () => {
    const sword: AttackEntry = {
      name: 'Клинок',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom([
      makeToken('t1', { attacks: [sword], x: 100, y: 100 }),
      makeToken('t2', { x: 500, y: 100, hpMax: '30', hpCurrent: 30 }),
    ]);
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
    expect(f.selfEvents('chat:error').length).toBeGreaterThan(0);
  });

  it('обычная атака по оглушённой цели идёт с преимуществом', () => {
    const sword: AttackEntry = {
      name: 'Клинок',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom([
      makeToken('t1', { attacks: [sword], x: 100, y: 100 }),
      makeToken('t2', {
        x: 150,
        y: 100,
        hpMax: '30',
        hpCurrent: 30,
        conditions: [{ key: 'stunned', name: 'Ошеломлён' }],
      }),
    ]);
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    const attack = room.chat.find((m) => m.kind === 'roll' && m.rollKind === 'attack') as
      | { roll?: { dice?: { advantage?: string | null }[] } }
      | undefined;
    expect(attack?.roll?.dice?.[0]?.advantage).toBe('a');
  });

  it('Command на монстре: запрет действия от эффекта действует и для DM', () => {
    const sword: AttackEntry = {
      name: 'Клинок',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom([
      makeToken('t1', { attacks: [sword], x: 100, y: 100 }),
      makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30 }),
    ]);
    room.scene.maps[0]!.tokens[0]!.effects.push({
      id: 'cmd1',
      name: 'Command',
      sourceKey: 'XPHB:Command',
      duration: { type: 'endOfTurn', of: 'target' },
      modifiers: [{ id: 'cmd1:m0', target: 'speed', mode: 'multiply', value: 0 }],
      restrictions: { noActions: true, noBonus: true },
      variant: 'halt',
    });
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    expect((f.selfEvents('chat:error')[0]?.payload as { code?: string } | undefined)?.code).toBe('incapacitated');
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'attack')).toBe(false);
  });

  it('способность босса: вне дистанции и без точки области действие не тратится', () => {
    const statblock: TokenStatblock = {
      abilities: { ...DEFAULT_ABILITIES },
      actions: [
        {
          id: 'bite',
          name: 'Укус',
          source: 'monster',
          costs: ['action'],
          targeting: { kind: 'creature', range: 5 },
          ability: {
            attack: { rangeType: 'melee', damage: '1d6' },
          },
        },
        {
          id: 'swipe',
          name: 'Хвостовой удар',
          source: 'monster',
          costs: ['action'],
          targeting: { kind: 'area', range: 30, area: { shape: 'sphere', size: 10 } },
          ability: {
            save: { ability: 'dex' },
            damage: { dice: '2d6' },
          },
        },
      ],
    };
    const room = makeRoom([
      makeToken('t1', { statblock, x: 100, y: 100 }),
      makeToken('t2', { x: 500, y: 100, hpMax: '30', hpCurrent: 30 }),
    ]);
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'bite', targetIds: ['t2'] });
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'swipe' });

    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
  });

  it('способность-область босса собирает цели по aim-точке', () => {
    const statblock: TokenStatblock = {
      abilities: { ...DEFAULT_ABILITIES },
      saveDc: 12,
      actions: [
        {
          id: 'swipe',
          name: 'Хвостовой удар',
          source: 'monster',
          costs: ['action'],
          targeting: { kind: 'area', range: 0, area: { shape: 'sphere', size: 10 } },
          ability: {
            save: { ability: 'dex' },
            damage: { dice: '2d6', types: ['bludgeoning'] },
          },
        },
      ],
    };
    const room = makeRoom([
      makeToken('t1', { statblock }),
      makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30 }),
      makeToken('t3', { x: 200, y: 100, hpMax: '30', hpCurrent: 30 }),
    ]);
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);

    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'swipe',
      origin: { x: 175, y: 100 },
    });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(22);
    expect(room.scene.maps[0]!.tokens[2]!.hpCurrent).toBe(22);
  });

  it('конус способности монстра исходит от монстра, а не от присланной точки', () => {
    const statblock: TokenStatblock = {
      abilities: { ...DEFAULT_ABILITIES },
      saveDc: 12,
      actions: [
        {
          id: 'breath',
          name: 'Дыхание',
          source: 'monster',
          costs: ['action'],
          targeting: { kind: 'area', range: 60, area: { shape: 'cone', size: 20 } },
          ability: {
            save: { ability: 'dex' },
            damage: { dice: '2d6', types: ['fire'] },
          },
        },
      ],
    };
    const room = makeRoom([
      makeToken('t1', { statblock, x: 125, y: 125, hpMax: '30', hpCurrent: 30 }),
      makeToken('t2', { x: 225, y: 125, hpMax: '30', hpCurrent: 30 }),
      makeToken('t3', { x: 175, y: 175, hpMax: '30', hpCurrent: 30 }),
    ]);
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);

    // Точка прицела на клетке t3: при якоре от монстра t3 вне конуса, t2 — внутри.
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'breath',
      origin: { x: 175, y: 175 },
      direction: { x: 400, y: 125 },
    });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(22);
    expect(room.scene.maps[0]!.tokens[2]!.hpCurrent).toBe(30);
  });

  it('способность-область за стену не применяется: нет чистого пути', () => {
    const statblock: TokenStatblock = {
      abilities: { ...DEFAULT_ABILITIES },
      saveDc: 12,
      actions: [
        {
          id: 'swipe',
          name: 'Хвостовой удар',
          source: 'monster',
          costs: ['action'],
          targeting: { kind: 'area', range: 0, area: { shape: 'sphere', size: 10 } },
          ability: {
            save: { ability: 'dex' },
            damage: { dice: '2d6', types: ['bludgeoning'] },
          },
        },
      ],
    };
    const room = makeRoom([
      makeToken('t1', { statblock }),
      makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30 }),
    ]);
    room.scene.maps[0]!.walls = [{ id: 'w1', x1: 125, y1: 50, x2: 125, y2: 150, kind: 'wall' }];
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'swipe',
      origin: { x: 175, y: 100 },
    });

    expect(
      f.selfEvents('chat:error').some((e) => (e.payload as { code?: string } | undefined)?.code === 'noClearPath')
    ).toBe(true);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
  });

  it('легендарная способность-заклинание кастуется из полного каталога без слота', () => {
    const statblock: TokenStatblock = {
      abilities: { ...DEFAULT_ABILITIES },
      actions: [
        {
          id: 'spell1',
          name: 'Волшебные стрелы',
          source: 'monster',
          costs: [],
          legendaryCost: 1,
          spellKey: 'XPHB:Magic Missile',
        },
      ],
    };
    const room = makeRoom([makeToken('t1', { statblock }), makeToken('t2', { hpMax: '30', hpCurrent: 30 })]);
    const combat = combatOf(room);
    combat.entries.push(
      { id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' },
      { id: 's1', tokenId: 't1', name: 'A', imageUrl: '', initiative: 10, bonus: '', legendaryOwnerId: 'e1' }
    );
    combat.currentIndex = 2;
    combat.turns.e1!.legendaryRemaining = 3;
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'spell1', targetIds: ['t2'] });
    rand.mockRestore();

    expect(combat.turns.e1!.actionUsed).toBe(false);
    expect(combat.turns.e1!.legendaryRemaining).toBe(2);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBeLessThan(30);
  });

  it('легендарная способность недоступна на своём ходу', () => {
    const statblock: TokenStatblock = {
      abilities: { ...DEFAULT_ABILITIES },
      actions: [
        {
          id: 'spell1',
          name: 'Волшебные стрелы',
          source: 'monster',
          costs: [],
          legendaryCost: 1,
          spellKey: 'XPHB:Magic Missile',
        },
      ],
    };
    const room = makeRoom([makeToken('t1', { statblock }), makeToken('t2', { hpMax: '30', hpCurrent: 30 })]);
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'spell1', targetIds: ['t2'] });

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
    expect(
      f.selfEvents('chat:error').some((e) => (e.payload as { code?: string } | undefined)?.code === 'legendaryOnly')
    ).toBe(true);
  });
});

describe('action:use — призыв существа из библиотеки (способность босса)', () => {
  const wolf = (overrides: Partial<LibraryItem> = {}): LibraryItem => ({
    id: 'lib-wolf',
    name: 'Волк',
    description: '',
    imageUrl: '',
    cells: 1,
    round: false,
    initiativeBonus: '',
    isPlayerToken: false,
    owner: '',
    attacks: [],
    ac: '13',
    hpMax: '11',
    showStats: false,
    canInteract: false,
    damageDefenses: [],
    ...overrides,
  });

  const summonStatblock = (libraryItemId: string, range = 60): TokenStatblock => ({
    abilities: { ...DEFAULT_ABILITIES },
    actions: [
      {
        id: 'callWolf',
        name: 'Зов волка',
        source: 'monster',
        costs: ['action'],
        targeting: { kind: 'point', range },
        ability: { summon: { libraryItemId } },
      },
    ],
  });

  const setup = (opts: { library?: LibraryItem[]; range?: number } = {}) => {
    const room = makeRoom([
      makeToken('t1', { x: 100, y: 100, faction: 'enemy', statblock: summonStatblock('lib-wolf', opts.range) }),
    ]);
    const map = room.scene.maps[0]!;
    map.width = 1000;
    map.height = 1000;
    room.library = opts.library ?? [wolf()];
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    return { room, map, f };
  };

  const lastError = (f: ReturnType<typeof makeCtx>) =>
    f.selfEvents('chat:error').at(-1)?.payload as { code?: string } | undefined;

  it('спавнит выбранное существо в клетке точки: независимый токен, своя инициатива, действие потрачено', () => {
    const { room, map, f } = setup();
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'callWolf', origin: { x: 225, y: 125 } });

    expect(map.tokens).toHaveLength(2);
    const summon = map.tokens[1]!;
    expect(summon).toMatchObject({
      name: 'Волк',
      hpMax: '11',
      hpCurrent: 11,
      ac: '13',
      cells: 1,
      x: 225,
      y: 125,
      faction: 'enemy',
      ownerId: '',
      isPlayerToken: false,
    });
    expect(summon.summon).toBeUndefined();
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(combatOf(room).entries.some((e) => e.tokenId === summon.id)).toBe(true);
  });

  it('без клетки, вне дальности и без существа в библиотеке — ошибка без траты действия', () => {
    const noPoint = setup();
    noPoint.f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'callWolf' });
    expect(lastError(noPoint.f)?.code).toBe('summonNoPoint');
    expect(combatOf(noPoint.room).turns.e1!.actionUsed).toBe(false);

    const far = setup();
    far.f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'callWolf', origin: { x: 900, y: 100 } });
    expect(lastError(far.f)?.code).toBe('outOfRange');
    expect(combatOf(far.room).turns.e1!.actionUsed).toBe(false);

    const missing = setup({ library: [] });
    missing.f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'callWolf', origin: { x: 225, y: 125 } });
    expect(lastError(missing.f)?.code).toBe('summonNoCreature');
    expect(combatOf(missing.room).turns.e1!.actionUsed).toBe(false);

    const playerToken = setup({ library: [wolf({ isPlayerToken: true })] });
    playerToken.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'callWolf',
      origin: { x: 225, y: 125 },
    });
    expect(lastError(playerToken.f)?.code).toBe('summonNoCreature');
    expect(combatOf(playerToken.room).turns.e1!.actionUsed).toBe(false);
  });

  it('занятое место: призыв встаёт на ближайшую свободную клетку; всё занято — summonNoSpace', () => {
    const free = setup();
    free.map.tokens.push(makeToken('blocker', { x: 225, y: 125 }));
    free.f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'callWolf', origin: { x: 225, y: 125 } });
    expect(free.map.tokens).toHaveLength(3);
    const summon = free.map.tokens[2]!;
    expect(summon.x !== 225 || summon.y !== 125).toBe(true);
    expect(summon.summon).toBeUndefined();

    const full = setup();
    for (let col = 2; col <= 6; col++) {
      for (let row = 0; row <= 4; row++) {
        full.map.tokens.push(
          makeToken(`b-${col}-${row}`, { x: (col + 0.5) * 50, y: (row + 0.5) * 50 })
        );
      }
    }
    full.f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'callWolf', origin: { x: 225, y: 125 } });
    expect(lastError(full.f)?.code).toBe('summonNoSpace');
    expect(combatOf(full.room).turns.e1!.actionUsed).toBe(false);
  });
});
