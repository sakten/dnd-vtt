import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SPEED } from 'shared/domain';
import { registerTokenHandlers } from '../token';
import { registerActionHandlers } from '../actions';
import { registerResourceHandlers } from '../resources';
import { registerDiceHandlers } from '../dice';
import { makeCombatRoom as makeRoom, makeToken } from '../../test/fixtures';
import { makeConnCtx as makeCtx } from '../../test/ctx';
import { combatOf, casterSheet, casterResources } from '../../test/handlers';

describe('token:update права', () => {
  it('игрок-контролёр меняет hpTemp/conditions, но не faction/speed/statblock', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    const f = makeCtx(room, { playerId: 'p1' });
    registerTokenHandlers(f.ctx);
    const token = room.scene.maps[0]!.tokens[0]!;

    f.invoke('token:patch', {
      mapId: 'm1',
      id: 't1',
      patch: {
        hpTemp: 5,
        faction: 'enemy',
        speed: 50,
        statblock: { abilities: { str: 20, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } },
      },
    });

    expect(token.hpTemp).toBe(5);
    expect(token.faction).toBe('neutral');
    expect(token.speed).toBe(DEFAULT_SPEED);
    expect(token.statblock).toBeUndefined();
  });

  it('игрок не меняет elevation, DM — может', () => {
    const room = makeRoom(
      [
        makeToken('t1', {
          libraryItemId: 'lib1',
          hpMax: '10',
          hpCurrent: 10,
          conditions: [{ key: 'flying', name: 'Летит', rounds: null }],
        }),
      ],
      { p1: 'lib1' }
    );
    const token = room.scene.maps[0]!.tokens[0]!;
    const player = makeCtx(room, { playerId: 'p1' });
    registerTokenHandlers(player.ctx);
    player.invoke('token:patch', { mapId: 'm1', id: 't1', patch: { elevation: 15 } });
    expect(token.elevation ?? 0).toBe(0);

    const dm = makeCtx(room, { dm: true });
    registerTokenHandlers(dm.ctx);
    dm.invoke('token:patch', { mapId: 'm1', id: 't1', patch: { elevation: 15 } });
    expect(token.elevation).toBe(15);
  });

  it('DM двигает и меняет HP токена игрока', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1', isPlayerToken: true, x: 25, y: 25, hpMax: '20', hpCurrent: 20 })],
      { p1: 'lib1' }
    );
    const f = makeCtx(room, { dm: true });
    registerTokenHandlers(f.ctx);
    const token = room.scene.maps[0]!.tokens[0]!;

    f.invoke('token:move', { mapId: 'm1', id: 't1', x: 175, y: 175 });
    f.invoke('token:hp', { mapId: 'm1', id: 't1', delta: -5 });

    expect(token.x).toBe(175);
    expect(token.y).toBe(175);
    expect(token.hpCurrent).toBe(15);
  });

  it('ресайз не налезает на другой токен', () => {
    const room = makeRoom(
      [
        makeToken('t1', { x: 25, y: 25 }),
        makeToken('t2', { x: 75, y: 25 }),
      ],
      {}
    );
    const f = makeCtx(room, { dm: true });
    registerTokenHandlers(f.ctx);
    const [token, other] = room.scene.maps[0]!.tokens;

    f.invoke('token:patch', { mapId: 'm1', id: 't1', patch: { cells: 2 } });

    const error = f.emitted.find((e) => e.event === 'chat:error')?.payload as { code?: string } | undefined;
    expect(error?.code).toBe('tokenNoSpace');
    expect(token!.cells).toBe(1);
    expect(token!.w).toBe(50);
    expect(other!.cells).toBe(1);
  });

  it('смена размера центрирует токен и двигает origin привязанной зоны', () => {
    const zone = {
      id: 'z1',
      name: 'Aura',
      sourceKey: 'TEST:Aura',
      sourceId: 't1',
      origin: { x: 75, y: 75 },
      area: { shape: 'sphere' as const, size: 30 },
      duration: { type: 'permanent' as const },
      anchor: 'source' as const,
      occupants: [],
    };
    const room = makeRoom([makeToken('t1', { x: 75, y: 75 })], {});
    room.scene.maps[0]!.zones = [zone];
    const f = makeCtx(room, { dm: true });
    registerTokenHandlers(f.ctx);
    const token = room.scene.maps[0]!.tokens[0]!;

    f.invoke('token:patch', { mapId: 'm1', id: 't1', patch: { cells: 2 } });

    expect(token.w).toBe(100);
    expect(token.h).toBe(100);
    expect(token.x).toBe(100);
    expect(token.y).toBe(100);
    expect(room.scene.maps[0]!.zones[0]!.origin).toEqual({ x: 100, y: 100 });
  });

  it('DM меняет faction/speed/statblock', () => {
    const room = makeRoom([makeToken('t1')], {});
    const f = makeCtx(room, { dm: true });
    registerTokenHandlers(f.ctx);
    const token = room.scene.maps[0]!.tokens[0]!;

    f.invoke('token:patch', {
      mapId: 'm1',
      id: 't1',
      patch: {
        faction: 'enemy',
        speed: 50,
        statblock: { abilities: { str: 20, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } },
      },
    });

    expect(token.faction).toBe('enemy');
    expect(token.speed).toBe(50);
    expect(token.statblock?.abilities.str).toBe(20);
  });

  it('ручное добавление состояния не пробивает иммунитет Heroism', () => {
    const room = makeRoom([
      makeToken('t1', {
        effects: [
          {
            id: 'hero',
            name: 'Heroism',
            sourceKey: 'XPHB:Heroism',
            sourceId: 't2',
            concentration: true,
            duration: { type: 'concentration' },
            modifiers: [],
            conditionImmunities: ['frightened'],
          },
        ],
      }),
    ]);
    const f = makeCtx(room, { dm: true });
    registerTokenHandlers(f.ctx);
    const token = room.scene.maps[0]!.tokens[0]!;

    f.invoke('token:patch', {
      mapId: 'm1',
      id: 't1',
      patch: { conditions: [{ key: 'frightened', name: 'Испуган' }] },
    });
    expect(token.conditions.some((c) => c.key === 'frightened')).toBe(false);

    f.invoke('token:patch', {
      mapId: 'm1',
      id: 't1',
      patch: { conditions: [{ key: 'blinded', name: 'Ослеплён' }] },
    });
    expect(token.conditions.some((c) => c.key === 'blinded')).toBe(true);
  });
});

describe('состояния (ограничения и авто-эффекты)', () => {
  it('состояние не даёт двигать токен игроку', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1', conditions: [{ key: 'grappled', name: 'Схвачен', rounds: null }] })],
      { p1: 'lib1' }
    );
    const f = makeCtx(room, { playerId: 'p1' });
    registerTokenHandlers(f.ctx);

    f.invoke('token:move', { mapId: 'm1', id: 't1', x: 500, y: 500 });

    expect(room.scene.maps[0]!.tokens[0]!.x).toBe(0);
    expect(f.emitted.some((e) => e.event === 'chat:error')).toBe(true);
  });

  it('недееспособный не действует', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1', conditions: [{ key: 'stunned', name: 'Ошеломлён', rounds: null }] })],
      { p1: 'lib1' }
    );
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'dash' });

    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
    expect(f.emitted.some((e) => e.event === 'chat:error')).toBe(true);
  });

  it('авто-крит по парализованной цели в упор', () => {
    const room = makeRoom(
      [
        makeToken('t1', { x: 100, y: 100 }),
        makeToken('t2', {
          x: 100,
          y: 100,
          hpMax: '50',
          hpCurrent: 50,
          conditions: [{ key: 'paralyzed', name: 'Парализован', rounds: null }],
        }),
      ],
      {}
    );
    room.scene.maps[0]!.tokens[0]!.attacks = [
      { name: 'Меч', hit: 'd20+20', damage: '1d6', damageType: 'slashing', rangeType: 'melee', rangeNormal: 5, rangeLong: 0 },
    ];
    const f = makeCtx(room, { dm: true });
    registerDiceHandlers(f.ctx);

    f.invoke('dice:attack', { tokenId: 't1', targetId: 't2', attackIndex: 0 });

    const damage = room.chat.find((m) => m.kind === 'roll' && m.rollKind === 'damage');
    expect(damage && (damage as { crit?: boolean }).crit).toBe(true);
  });
});

describe('отдых и удаление токена', () => {
  it('хит дайс лечит кость + модификатор Телосложения', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, con: 16 },
      classes: [{ className: 'fighter', level: 3 }],
    };
    room.resources.p1 = {
      ...casterResources(),
      hp: { current: 10, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      hitDice: [{ die: 10, current: 3, max: 3 }],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5); // d10 = 6
    const f = makeCtx(room, { playerId: 'p1' });
    registerResourceHandlers(f.ctx);

    f.invoke('resources:hitDie', { die: 10 });
    rand.mockRestore();

    expect(room.resources.p1!.hitDice[0]!.current).toBe(2);
    expect(room.resources.p1!.hp.current).toBe(10 + 6 + 3); // кость + Телосложение (+3)
    const msg = room.chat.find((m) => m.kind === 'roll') as
      | { roll?: { expression?: string; total?: number }; label?: string; rollKind?: string; labelParams?: { subject?: string } }
      | undefined;
    expect(msg?.roll?.expression).toBe('1d10+3');
    expect(msg?.roll?.total).toBe(9);
    expect(msg?.label).toBeUndefined();
    expect(msg?.rollKind).toBe('plain');
    expect(msg?.labelParams?.subject).toBe('Хит дайс d10 (лечение 9)');
  });

  it('долгий отдых снимает эффекты и восстанавливает HP', () => {
    const room = makeRoom(
      [
        makeToken('t1', {
          libraryItemId: 'lib1',
          effects: [
            {
              id: 'ef1',
              name: 'Aid',
              duration: { type: 'permanent' },
              modifiers: [{ id: 'm1', target: 'maxHp', mode: 'add', value: 5 }],
            },
          ],
        }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), hpMax: '20' };
    room.resources.p1 = {
      ...casterResources(),
      hp: { current: 15, max: 25, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    };
    const f = makeCtx(room, { playerId: 'p1' });
    registerResourceHandlers(f.ctx);

    f.invoke('resources:rest', { type: 'long' });

    expect(room.resources.p1!.hp.max).toBe(20);
    expect(room.resources.p1!.hp.current).toBe(20);
    expect(room.scene.maps[0]!.tokens[0]!.effects).toHaveLength(0);
  });

  it('долгий отдых снимает зоны без концентрации (Daylight)', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.scene.maps[0]!.zones.push({
      id: 'z1',
      name: 'Daylight',
      sourceKey: 'XPHB:Daylight',
      sourceId: 't1',
      origin: { x: 200, y: 100 },
      direction: null,
      area: { shape: 'sphere', size: 60 },
      duration: { type: 'permanent' },
      light: { bright: 60, dim: 60, sunlight: true },
      occupants: [],
    });
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerResourceHandlers(f.ctx);

    f.invoke('resources:rest', { type: 'long' });

    expect(room.scene.maps[0]!.zones).toHaveLength(0);
  });

  it('долгий отдых возвращает из формы (своя Wild Shape и Polymorph-цель)', () => {
    const room = makeRoom(
      [
        makeToken('t1', {
          libraryItemId: 'lib1',
          cells: 2,
          x: 100,
          y: 100,
          shape: { key: 'XMM:Wolf', name: 'Wolf', kind: 'wildShape', hp: 6, maxHp: 6, ownCells: 1 },
          effects: [
            {
              id: 'conc1',
              name: 'Polymorph',
              sourceKey: 'XPHB:Polymorph',
              sourceId: 't1',
              concentration: true,
              duration: { type: 'concentration' },
              modifiers: [],
            },
          ],
        }),
        makeToken('t2', {
          libraryItemId: 'lib1',
          x: 300,
          y: 100,
          shape: { key: 'XMM:Wolf', name: 'Wolf', kind: 'polymorph', hp: 11, maxHp: 11, sourceTokenId: 't1' },
        }),
      ],
      { p1: 'lib1' }
    );
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerResourceHandlers(f.ctx);

    f.invoke('resources:rest', { type: 'long' });

    const [t1, t2] = room.scene.maps[0]!.tokens;
    expect(t1!.shape).toBeUndefined();
    expect(t1!.cells).toBe(1); // подошва вернулась к своей
    expect(t1!.effects).toHaveLength(0); // якорь концентрации Polymorph снят
    expect(t2!.shape).toBeUndefined();
  });

  it('удаление кастера снимает его концентрацию с других токенов', () => {
    const room = makeRoom(
      [
        makeToken('t1'),
        makeToken('t2', {
          effects: [
            {
              id: 'ef1',
              name: 'Hex',
              concentration: true,
              sourceId: 't1',
              duration: { type: 'concentration' },
              modifiers: [],
            },
          ],
        }),
      ],
      {}
    );
    const f = makeCtx(room, { dm: true });
    registerTokenHandlers(f.ctx);

    f.invoke('token:remove', { mapId: 'm1', id: 't1' });

    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')?.effects).toHaveLength(0);
  });

  it('удаление чужого токена в бою не сбрасывает действия активного', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100 }),
      ],
      { p1: 'lib1' }
    );
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    const turn = combatOf(room).turns.e1!;
    turn.actionUsed = true;
    turn.bonusActionUsed = true;
    turn.reactionUsed = true;
    turn.movementUsed = 20;
    const f = makeCtx(room, { dm: true });
    registerTokenHandlers(f.ctx);

    f.invoke('token:remove', { mapId: 'm1', id: 't2' });

    expect(turn.actionUsed).toBe(true);
    expect(turn.bonusActionUsed).toBe(true);
    expect(turn.reactionUsed).toBe(true);
    expect(turn.movementUsed).toBe(20);
    expect(combatOf(room).turns.e1).toBe(turn);
  });

  it('удаление активного токена начинает ход следующего с нуля', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100 }),
      ],
      { p1: 'lib1' }
    );
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    combatOf(room).turns.e2 = { ...combatOf(room).turns.e1!, actionUsed: true, movementUsed: 15 };
    const f = makeCtx(room, { dm: true });
    registerTokenHandlers(f.ctx);

    f.invoke('token:remove', { mapId: 'm1', id: 't1' });

    expect(combatOf(room).turns.e2!.actionUsed).toBe(false);
    expect(combatOf(room).turns.e2!.movementUsed).toBe(0);
  });

  it('снятие эффекта-цели через меню токена гасит концентрацию кастера', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100 }),
      ],
      { p1: 'lib1' }
    );
    const caster = room.scene.maps[0]!.tokens[0]!;
    const target = room.scene.maps[0]!.tokens[1]!;
    caster.effects = [
      {
        id: 'anchor',
        name: 'Sleep',
        concentration: true,
        anchor: true,
        sourceId: 't1',
        sourceKey: 'XPHB:Sleep',
        duration: { type: 'concentration' },
        modifiers: [],
      },
    ];
    target.effects = [
      {
        id: 'ef1',
        name: 'Sleep',
        concentration: true,
        sourceId: 't1',
        sourceKey: 'XPHB:Sleep',
        duration: { type: 'concentration' },
        triggers: [{ on: 'damaged', endEffect: true }],
        modifiers: [],
      },
    ];
    combatOf(room).turns.e1!.concentrationId = 'anchor';
    const f = makeCtx(room, { dm: true });
    registerTokenHandlers(f.ctx);

    f.invoke('token:patch', { mapId: 'm1', id: 't2', patch: { effects: [] } });

    expect(caster.effects).toHaveLength(0);
    expect(combatOf(room).turns.e1!.concentrationId).toBeNull();
  });
});
