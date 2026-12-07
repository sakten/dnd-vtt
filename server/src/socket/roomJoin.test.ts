import { describe, expect, it } from 'vitest';
import { normalizeSheet } from 'shared';
import { makeRoom } from '../test/fixtures';
import { makeConnCtx, type TestCtx } from '../test/ctx';
import { hydrateRoom } from '../roomNormalize';
import { toPersistedRoom } from '../room/state';

interface JoinRes {
  ok?: boolean;
  error?: { code: string };
}

function joinAck(f: TestCtx, payload: { code: string; name: string; clientId: string }): Promise<JoinRes> {
  return new Promise((resolve) => {
    f.invoke('room:join', payload, resolve);
  });
}

function setup() {
  const room = makeRoom();
  const a = makeConnCtx(room, { all: true });
  const b = makeConnCtx(room, { all: true });
  return { room, a, b };
}

describe('вход в комнату по имени', () => {
  it('повторный вход тем же браузером — тот же игрок, имя без учёта регистра', async () => {
    const { room, a } = setup();
    expect((await joinAck(a, { code: room.code, name: 'Грим', clientId: 'c1' })).ok).toBe(true);
    expect((await joinAck(a, { code: room.code, name: 'грим', clientId: 'c1' })).ok).toBe(true);
    expect(room.players).toHaveLength(1);
    expect(room.players[0]!.name).toBe('Грим');
  });

  it('имя занято живой сессией другого браузера — nameTaken', async () => {
    const { room, a, b } = setup();
    await joinAck(a, { code: room.code, name: 'Грим', clientId: 'c1' });
    const res = await joinAck(b, { code: room.code, name: 'грим', clientId: 'c2' });
    expect(res.error?.code).toBe('nameTaken');
    expect(room.players).toHaveLength(1);
  });

  it('вариант имени с латиницей и невидимыми символами — тот же игрок', async () => {
    const { room, a, b } = setup();
    await joinAck(a, { code: room.code, name: 'Надарр', clientId: 'c1' });
    room.players[0]!.socketId = null; // как после disconnect
    // Лат. «a» вместо кириллической «а» + zero-width space.
    const res = await joinAck(b, { code: room.code, name: 'Нaдарр\u200B', clientId: 'c2' });
    expect(res.ok).toBe(true);
    expect(room.players).toHaveLength(1);
    expect(room.players[0]!.id).toBe('c1');
    expect(room.players[0]!.clientId).toBe('c2');
  });

  it('вариант имени занят живой сессией — nameTaken, без второго игрока', async () => {
    const { room, a, b } = setup();
    await joinAck(a, { code: room.code, name: 'Надарр', clientId: 'c1' });
    const res = await joinAck(b, { code: room.code, name: 'Нaдарр', clientId: 'c2' });
    expect(res.error?.code).toBe('nameTaken');
    expect(room.players).toHaveLength(1);
  });

  it('имя из одних невидимых символов — badRequest', async () => {
    const { room, a } = setup();
    const res = await joinAck(a, { code: room.code, name: '\u200B\u200B', clientId: 'c1' });
    expect(res.error?.code).toBe('badRequest');
    expect(room.players).toHaveLength(0);
  });

  it('после отключения другой браузер входит в тот же аккаунт', async () => {
    const { room, a, b } = setup();
    await joinAck(a, { code: room.code, name: 'Грим', clientId: 'c1' });
    room.players[0]!.socketId = null; // как после disconnect
    const res = await joinAck(b, { code: room.code, name: 'Грим', clientId: 'c2' });
    expect(res.ok).toBe(true);
    expect(room.players).toHaveLength(1);
    expect(room.players[0]!.id).toBe('c1');
    expect(room.players[0]!.isConnected).toBe(true);
  });

  it('clientId из снимка переживает перезагрузку комнаты', async () => {
    const { room, a, b } = setup();
    await joinAck(a, { code: room.code, name: 'Грим', clientId: 'c1' });
    room.players[0]!.socketId = null; // как после disconnect
    // Второе устройство входит по имени и запоминает свой clientId.
    await joinAck(b, { code: room.code, name: 'Грим', clientId: 'c2' });

    const restored = hydrateRoom(structuredClone(toPersistedRoom(room)));
    const c = makeConnCtx(restored, { all: true });
    // Имя в листе могло смениться, но браузер c2 всё ещё узнаётся.
    const res = await joinAck(c, { code: restored.code, name: 'Новое имя', clientId: 'c2' });
    expect(res.ok).toBe(true);
    expect(restored.players).toHaveLength(1);
    expect(restored.players[0]!.id).toBe('c1');
  });

  it('при легаси-дублях выбирает аккаунт с листом, а не пустую запись', async () => {
    const { room, a } = setup();
    room.players.push({ id: 'ghost', name: 'Грим', role: 'player', isConnected: false, socketId: null });
    room.players.push({ id: 'real', name: 'Грим', role: 'player', isConnected: false, socketId: null });
    room.sheets.real = normalizeSheet({ name: 'Грим' });

    const res = await joinAck(a, { code: room.code, name: 'грим', clientId: 'c1' });

    expect(res.ok).toBe(true);
    expect(room.players.find((p) => p.id === 'c1')).toBeUndefined();
    expect(room.players.find((p) => p.socketId !== null)?.id).toBe('real');
  });

  it('имя ведущего нельзя занять чужому, но ведущий входит со своим браузером', async () => {
    const { room, a, b } = setup();
    room.players.push({ id: 'dm1', name: 'Мастер', role: 'dm', isConnected: false, socketId: null, clientId: 'dm1' });
    const foreign = await joinAck(a, { code: room.code, name: 'мастер', clientId: 'c1' });
    expect(foreign.error?.code).toBe('nameTaken');
    const own = await joinAck(b, { code: room.code, name: 'Мастер', clientId: 'dm1' });
    expect(own.ok).toBe(true);
    expect(room.players).toHaveLength(1);
  });

  it('пустое имя — badRequest', async () => {
    const { room, a } = setup();
    const res = await joinAck(a, { code: room.code, name: '   ', clientId: 'c1' });
    expect(res.error?.code).toBe('badRequest');
    expect(room.players).toHaveLength(0);
  });
});
