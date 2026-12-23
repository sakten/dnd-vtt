import { describe, expect, it } from 'vitest';
import { type CharacterSheet } from 'shared/domain';
import { normalizeSheet } from 'shared';
import { makeConnCtx } from '../test/ctx';
import { makeResources, makeRoom, makeToken } from '../test/fixtures';
import { scopedToken } from './guards';
import { registerSheetHandlers } from './sheet';

function sheet(className: string): CharacterSheet {
  return normalizeSheet({
    name: 'Иван',
    abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
    classes: [{ className, level: 5 }],
  });
}

function roomWithPlayerSheet() {
  const room = makeRoom({ controllers: { p1: 'lib1' } });
  room.scene.maps[0]!.tokens.push(makeToken('t1', { libraryItemId: 'lib1' }));
  room.sheets.p1 = sheet('wizard');
  room.resources.p1 = makeResources();
  return room;
}

describe('sheet:update: смена класса', () => {
  it('отдаёт клиенту новый лист и ресурсы нового класса', () => {
    const room = makeRoom({ controllers: { p1: 'lib1' } });
    room.sheets.p1 = sheet('fighter');
    room.resources.p1 = makeResources({
      resources: [{ id: 'r1', key: 'fighter:secondWind', name: 'Второе дыхание', current: 1, max: 1, reset: 'short', auto: true }],
    });
    const f = makeConnCtx(room, { playerId: 'p1' });
    registerSheetHandlers(f.ctx);

    f.invoke('sheet:update', sheet('barbarian'));

    const sent = f.selfEvents('sheet:update').at(-1)?.payload as { sheet: CharacterSheet };
    expect(sent.sheet.classes[0]?.className).toBe('barbarian');
    expect(room.sheets.p1!.classes[0]?.className).toBe('barbarian');

    const resources = f.selfEvents('resources:update').at(-1)?.payload as {
      resources: { key?: string }[];
    };
    expect(resources.resources.some((r) => r.key?.startsWith('fighter:'))).toBe(false);
    expect(resources.resources.some((r) => r.key === 'barbarian:rage')).toBe(true);
  });

  it('снимает инвокации старого варлока при смене класса', () => {
    const room = makeRoom({ controllers: { p1: 'lib1' } });
    room.sheets.p1 = normalizeSheet({
      name: 'Иван',
      classes: [{ className: 'warlock', level: 5 }],
      invocations: ['XPHB:Pact of the Chain'],
    });
    room.resources.p1 = makeResources();
    const f = makeConnCtx(room, { playerId: 'p1' });
    registerSheetHandlers(f.ctx);

    f.invoke('sheet:update', { ...room.sheets.p1, classes: [{ className: 'druid', level: 5 }] });

    const sent = f.selfEvents('sheet:update').at(-1)?.payload as { sheet: CharacterSheet };
    expect(room.sheets.p1!.invocations).toBeUndefined();
    expect(sent.sheet.invocations).toBeUndefined();
  });
});

describe('sheet:patch: merge с базой', () => {
  it('применяет только изменённое поле, чужие правки сохраняет', () => {
    const room = makeRoom({ controllers: { p1: 'lib1' } });
    room.sheets.p1 = normalizeSheet({ name: 'Текущее', speed: 30, classes: [{ className: 'fighter', level: 5 }] });
    room.resources.p1 = makeResources();
    const f = makeConnCtx(room, { playerId: 'p1' });
    registerSheetHandlers(f.ctx);

    const base = normalizeSheet({ name: 'Старое', speed: 30, classes: [{ className: 'fighter', level: 5 }] });
    const draft = normalizeSheet({ name: 'Старое', speed: 40, classes: [{ className: 'fighter', level: 5 }] });
    f.invoke('sheet:patch', { base, sheet: draft });

    expect(room.sheets.p1!.name).toBe('Текущее');
    expect(room.sheets.p1!.speed).toBe(40);
  });

  it('сохраняет щит в левой руке, даже если в листе осталась легаси-метка hands.left=shield', () => {
    const room = makeRoom({ controllers: { p1: 'lib1' } });
    const base = normalizeSheet({
      name: 'Иван',
      hands: { left: 'shield' },
      inventory: [{ id: 'sh', key: 'XPHB:Shield' }],
    });
    expect(base.hands).toEqual({ left: 'shield' });
    room.sheets.p1 = base;
    room.resources.p1 = makeResources();
    const f = makeConnCtx(room, { playerId: 'p1' });
    registerSheetHandlers(f.ctx);

    const draft: CharacterSheet = {
      ...base,
      inventory: [{ id: 'sh', key: 'XPHB:Shield', equipped: true, hand: 'left' }],
    };
    f.invoke('sheet:patch', { base, sheet: draft });

    expect(room.sheets.p1!.inventory).toEqual([{ id: 'sh', key: 'XPHB:Shield', equipped: true, hand: 'left' }]);
    expect(room.sheets.p1!.hands).toBeUndefined();
  });

  it('удаляет опциональное поле, если в черновике его нет', () => {
    const room = makeRoom({ controllers: { p1: 'lib1' } });
    room.sheets.p1 = normalizeSheet({ name: 'Иван', race: { key: 'XPHB:Goliath' } });
    room.resources.p1 = makeResources();
    const f = makeConnCtx(room, { playerId: 'p1' });
    registerSheetHandlers(f.ctx);

    const base = normalizeSheet({ name: 'Иван', race: { key: 'XPHB:Goliath' } });
    const draft = normalizeSheet({ name: 'Иван' });
    f.invoke('sheet:patch', { base, sheet: draft });

    expect(room.sheets.p1!.race).toBeUndefined();
  });
});

describe('sheet:get: DM read-only', () => {
  it('DM получает лист игрока по выставленному токену', () => {
    const room = roomWithPlayerSheet();
    const f = makeConnCtx(room, { dm: true });
    registerSheetHandlers(f.ctx);
    let result: { sheet: CharacterSheet | null; playerId?: string } | undefined;

    f.invoke('sheet:get', { mapId: 'm1', tokenId: 't1' }, (res) => {
      result = res;
    });

    expect(result?.playerId).toBe('p1');
    expect(result?.sheet?.name).toBe('Иван');
  });

  it('игрок не получает чужой лист', () => {
    const room = roomWithPlayerSheet();
    const f = makeConnCtx(room, { playerId: 'p2' });
    registerSheetHandlers(f.ctx);
    let result: { sheet: CharacterSheet | null } | undefined;

    f.invoke('sheet:get', { mapId: 'm1', tokenId: 't1' }, (res) => {
      result = res;
    });

    expect(result?.sheet).toBeNull();
  });

  it('токен без контроллера возвращает null', () => {
    const room = makeRoom();
    room.scene.maps[0]!.tokens.push(makeToken('t1'));
    const f = makeConnCtx(room, { dm: true });
    registerSheetHandlers(f.ctx);
    let result: { sheet: CharacterSheet | null } | undefined;

    f.invoke('sheet:get', { mapId: 'm1', tokenId: 't1' }, (res) => {
      result = res;
    });

    expect(result?.sheet).toBeNull();
  });
});

describe('player:actAs', () => {
  function actingRoom() {
    const room = roomWithPlayerSheet();
    room.players.push({ id: 'p1', name: 'Иван', role: 'player', isConnected: false, socketId: null });
    const f = makeConnCtx(room, { dm: true });
    // Тест-кит выдаёт сокеты всем игрокам комнаты; для офлайн-кейса снимаем его.
    room.players.find((p) => p.id === 'p1')!.socketId = null;
    registerSheetHandlers(f.ctx);
    return { room, f };
  }

  it('реальный DM берёт управление офлайн-игроком', () => {
    const { f } = actingRoom();
    let result: { ok?: boolean; playerId?: string; error?: { code?: string } } | undefined;

    f.invoke('player:actAs', { mapId: 'm1', tokenId: 't1' }, (res) => {
      result = res;
    });

    expect(result?.ok).toBe(true);
    expect(result?.playerId).toBe('p1');
    expect(f.ctx.actingPlayerId).toBe('p1');
    expect(scopedToken(f.ctx, 'm1', 't1')?.character?.playerId).toBe('p1');
  });

  it('нельзя взять онлайн-игрока', () => {
    const { room, f } = actingRoom();
    room.players.find((p) => p.id === 'p1')!.socketId = 's:p1';
    let result: { ok?: boolean; playerId?: string; error?: { code?: string } } | undefined;

    f.invoke('player:actAs', { mapId: 'm1', tokenId: 't1' }, (res) => {
      result = res;
    });

    expect(result?.error?.code).toBe('playerOnline');
    expect(f.ctx.actingPlayerId).toBeNull();
  });

  it('testMode не даёт управлять чужим листом', () => {
    const { room, f } = actingRoom();
    room.testMode = true;
    room.players.push({ id: 'p2', name: 'Наблюдатель', role: 'player', isConnected: true, socketId: 's:self' });
    const observer = makeConnCtx(room, { playerId: 'p2' });
    registerSheetHandlers(observer.ctx);
    let result: { ok?: boolean; playerId?: string; error?: { code?: string } } | undefined;

    observer.invoke('player:actAs', { mapId: 'm1', tokenId: 't1' }, (res) => {
      result = res;
    });

    expect(result?.error?.code).toBe('dmOnly');
    expect(observer.ctx.actingPlayerId).toBeNull();
    expect(f.ctx.actingPlayerId).toBeNull();
  });
});