import { describe, expect, it } from 'vitest';
import { DEFAULT_GRID, emptyCombatState } from 'shared/domain';
import { makeConnCtx } from '../test/ctx';
import { makeRoom, makeToken } from '../test/fixtures';
import { registerMapHandlers } from './map';

/** Комната с двумя картами: своя сетка, туман и токен у каждой. */
function makeTwoMapRoom() {
  const room = makeRoom();
  room.scene.maps[0]!.tokens.push(makeToken('t1', { x: 13, y: 17 }));
  room.scene.maps.push({
    ...room.scene.maps[0]!,
    id: 'm2',
    name: 'M2',
    tokens: [makeToken('t2', { x: 13, y: 17, w: 30, h: 30 })],
    grid: { ...DEFAULT_GRID, size: 30 },
    fog: { size: 30, offsetX: 0, offsetY: 0, hidden: [] },
    combat: emptyCombatState(),
  });
  return room;
}

describe('grid:update (независимые сетки карт)', () => {
  it('DM меняет сетку только выбранной карты, соседняя не тронута', () => {
    const room = makeTwoMapRoom();
    const dm = makeConnCtx(room, { dm: true });
    registerMapHandlers(dm.ctx);

    dm.invoke('grid:update', { mapId: 'm1', grid: { ...DEFAULT_GRID, size: 70 } });

    const m1 = room.scene.maps[0]!;
    expect(m1.grid.size).toBe(70);
    expect(m1.fog.size).toBe(70);
    expect(m1.tokens[0]!.w).toBe(70);
    expect(m1.tokens[0]!.x).toBe(35); // снап по новой сетке (клетка 1, чётная привязка)

    const m2 = room.scene.maps[1]!;
    expect(m2.grid.size).toBe(30);
    expect(m2.fog.size).toBe(30);
    expect(m2.tokens[0]!.w).toBe(30);
    expect(m2.tokens[0]!.x).toBe(13);

    // Дефолт комнаты — последняя настроенная сетка (для новых карт).
    expect(room.scene.grid.size).toBe(70);
    const sent = dm.emitted.filter((e) => e.event === 'grid:update');
    expect(sent[0]!.payload).toMatchObject({ mapId: 'm1', grid: { size: 70 } });
  });

  it('игрок не может менять сетку', () => {
    const room = makeTwoMapRoom();
    const player = makeConnCtx(room, { playerId: 'p1' });
    registerMapHandlers(player.ctx);

    player.invoke('grid:update', { mapId: 'm1', grid: { ...DEFAULT_GRID, size: 70 } });
    expect(room.scene.maps[0]!.grid.size).toBe(DEFAULT_GRID.size);
    expect(room.scene.maps[0]!.tokens[0]!.w).toBe(50);
  });

  it('map:add принимает сетку новой карты (авто-выравнивание)', () => {
    const room = makeTwoMapRoom();
    const dm = makeConnCtx(room, { dm: true });
    registerMapHandlers(dm.ctx);

    dm.invoke('map:add', {
      name: 'Новая',
      url: '/uploads/new.png',
      width: 800,
      height: 600,
      grid: { ...DEFAULT_GRID, size: 25 },
    });

    const added = room.scene.maps[2]!;
    expect(added.grid.size).toBe(25);
    expect(added.fog.size).toBe(25);
    expect(added.deployment.enabled).toBe(false);
    // Существующие карты не изменились.
    expect(room.scene.maps[0]!.grid.size).toBe(50);
    expect(room.scene.maps[1]!.grid.size).toBe(30);
    // Добавивший сразу переключается на новую карту.
    expect(dm.selfEvents('map:bring')).toEqual([{ to: 's:self', event: 'map:bring', payload: { activeMapId: added.id } }]);
  });
});

describe('deployment:update (расстановка)', () => {
  it('DM включает скрытие и задаёт зоны; сервер нормализует и рассылает', () => {
    const room = makeTwoMapRoom();
    const dm = makeConnCtx(room, { dm: true });
    registerMapHandlers(dm.ctx);

    dm.invoke('deployment:update', {
      mapId: 'm1',
      deployment: {
        enabled: true,
        areas: [
          { id: 'a1', x: 0, y: 0, w: 100, h: 50 },
          { id: '', x: 0, y: 0, w: 50, h: 50 },
          { id: 'bad', x: 0, y: 0, w: 0, h: 50 },
        ],
      },
    });

    expect(room.scene.maps[0]!.deployment).toEqual({
      enabled: true,
      areas: [{ id: 'a1', x: 0, y: 0, w: 100, h: 50 }],
    });
    const sent = dm.emitted.find((e) => e.event === 'deployment:update');
    expect(sent?.payload).toMatchObject({ mapId: 'm1', deployment: room.scene.maps[0]!.deployment });
  });

  it('игрок не может менять расстановку', () => {
    const room = makeTwoMapRoom();
    const player = makeConnCtx(room, { playerId: 'p1' });
    registerMapHandlers(player.ctx);

    player.invoke('deployment:update', {
      mapId: 'm1',
      deployment: { enabled: true, areas: [{ id: 'a1', x: 0, y: 0, w: 50, h: 50 }] },
    });

    expect(room.scene.maps[0]!.deployment).toEqual({ enabled: false, areas: [] });
    expect(player.emitted.some((e) => e.event === 'deployment:update')).toBe(false);
  });
});

describe('lights:update (размещённые источники света)', () => {
  it('DM ставит источники, сервер нормализует и рассылает', () => {
    const room = makeTwoMapRoom();
    const dm = makeConnCtx(room, { dm: true });
    registerMapHandlers(dm.ctx);

    dm.invoke('lights:update', {
      mapId: 'm1',
      lights: [
        { id: 'l1', x: 25, y: 75, bright: 20, dim: 20, color: '#FFAA00' },
        { id: '', x: 0, y: 0, bright: 10, dim: 10 },
      ],
    });

    expect(room.scene.maps[0]!.lights).toEqual([
      { id: 'l1', x: 25, y: 75, bright: 20, dim: 20, color: '#ffaa00' },
    ]);
    const sent = dm.emitted.find((e) => e.event === 'lights:update');
    expect(sent?.payload).toMatchObject({ mapId: 'm1', lights: room.scene.maps[0]!.lights });
  });

  it('игрок не может ставить свет', () => {
    const room = makeTwoMapRoom();
    const player = makeConnCtx(room, { playerId: 'p1' });
    registerMapHandlers(player.ctx);

    player.invoke('lights:update', { mapId: 'm1', lights: [{ id: 'l1', x: 0, y: 0, bright: 20, dim: 20 }] });

    expect(room.scene.maps[0]!.lights).toEqual([]);
    expect(player.emitted.some((e) => e.event === 'lights:update')).toBe(false);
  });
});
