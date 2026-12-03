import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TokenFields } from 'shared/domain';
import { makeCombatRoom as makeRoom, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { LEAVE_GRACE_MS } from './constants';

describe('интеграция: полное соединение', () => {
  it('room:create → map:add → library:add → token:add', () => {
    const f = makeConnCtx(makeRoom([], {}), { dm: true, all: true });

    f.invoke('room:create', { name: 'Мастер', clientId: 'dm', roomName: 'Игра' }, () => void 0);
    const code = f.ctx.roomCode!;
    const room = f.manager.get(code)!;
    expect(room.name).toBe('Игра');
    expect(f.selfEvents('room:joined')).toHaveLength(1);

    f.invoke('map:add', { name: 'Карта', url: '/uploads/m.png', width: 800, height: 600 });
    expect(room.scene.maps).toHaveLength(1);
    const mapId = room.scene.maps[0]!.id;

    f.invoke('library:add', { name: 'Гоблин' } as TokenFields);
    expect(room.library).toHaveLength(1);
    const item = room.library[0]!;

    f.invoke('token:create', { mapId, libraryItemId: item.id, x: 50, y: 50 });
    expect(room.scene.maps[0]!.tokens).toHaveLength(1);
  });

  it('room:create с test помечает комнату; без маркера — нет', () => {
    const marked = makeConnCtx(makeRoom([], {}), { dm: true, all: true });
    marked.invoke('room:create', { name: 'Мастер', clientId: 'dm', test: true }, () => void 0);
    const listed = marked.manager.listRooms().find((r) => r.code === marked.ctx.roomCode);
    expect(listed?.test).toBe(true);
    expect(marked.manager.get(marked.ctx.roomCode!)?.test).toBe(true);

    const plain = makeConnCtx(makeRoom([], {}), { dm: true, all: true });
    plain.invoke('room:create', { name: 'Мастер', clientId: 'dm' }, () => void 0);
    const listedPlain = plain.manager.listRooms().find((r) => r.code === plain.ctx.roomCode);
    expect(listedPlain?.test).toBeUndefined();
  });
});

describe('интеграция: отключение', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('через LEAVE_GRACE_MS игрок помечается отключённым', () => {
    vi.useFakeTimers();
    const room = makeRoom([makeToken('t1')], {});
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: 's:p1' });
    const f = makeConnCtx(room, { playerId: 'p1', all: true });

    f.disconnect();
    expect(room.players.find((p) => p.id === 'p1')!.isConnected).toBe(true);

    f.advance(LEAVE_GRACE_MS);
    expect(room.players.find((p) => p.id === 'p1')!.isConnected).toBe(false);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'room.left')).toBe(true);
  });

  it('последний игрок уходит — комната пишется сразу, без ожидания debounce', () => {
    vi.useFakeTimers();
    const room = makeRoom([makeToken('t1')], {});
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: 's:p1' });
    const f = makeConnCtx(room, { playerId: 'p1', all: true });
    const flush = vi.mocked(f.manager.flushRoom);

    f.disconnect();
    f.advance(LEAVE_GRACE_MS);

    expect(flush).toHaveBeenCalledWith(room.code);
  });
});
