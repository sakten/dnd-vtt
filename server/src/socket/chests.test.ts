import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHEST_SLOTS,
  MAX_INVENTORY_ITEMS,
  type CharacterSheet,
  type ChatMessage,
  type ChestContents,
  type InventoryItem,
  type RollMessage,
} from 'shared/domain';
import { emptyChestContents, ITEMS } from 'shared/rules';
import { makeConnCtx, type TestCtx } from '../test/ctx';
import { makeRoom, makeToken } from '../test/fixtures';
import type { Room } from '../roomTypes';
import { toPersistedRoom } from '../room/state';
import { hydrateRoom } from '../roomNormalize';
import { registerChestHandlers } from './chests';

const potion = ITEMS.find((item) => item.consumable === 'potion')!;
const gear = ITEMS.find((item) => !item.consumable)!;

function sheet(inventory: InventoryItem[] = []): CharacterSheet {
  return {
    name: 'Иван',
    abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 },
    proficiencyBonus: '2',
    saves: {},
    skills: {},
    attacks: [],
    classes: [],
    spells: [],
    hpMax: '',
    ac: '',
    speed: 30,
    senses: [],
    damageDefenses: [],
    inventory,
  };
}

/** Комната с открытым/закрытым сундуком в клетке (1,1) и токеном игрока p1 слева от него. */
function makeChestRoom(opts: { inventory?: InventoryItem[]; open?: boolean } = {}) {
  const room: Room = makeRoom({
    controllers: { p1: 'lib1' },
    sheets: { p1: sheet(opts.inventory ?? []) },
  });
  const map = room.scene.maps[0]!;
  map.width = 500;
  map.height = 500;
  map.chests = [{ id: 'c1', x: 75, y: 75, ...(opts.open ? { open: true } : {}) }];
  const token = makeToken('t1', { libraryItemId: 'lib1', isPlayerToken: true, x: 25, y: 75 });
  map.tokens.push(token);
  room.chestItems['m1:c1'] = emptyChestContents();
  return { room, map, token };
}

interface AckResult {
  ok?: boolean;
  contents?: ChestContents;
  error?: { code: string };
}

function callAck(t: TestCtx, event: string, payload: unknown): AckResult {
  let result: AckResult | undefined;
  (t.invoke as unknown as (ev: string, p: unknown, cb: (r: AckResult) => void) => void)(
    event,
    payload,
    (r) => {
      result = r;
    }
  );
  return result!;
}

const errorCodes = (events: { to: string; event: string; payload: unknown }[], self: string) =>
  events
    .filter((e) => e.to === self && e.event === 'chat:error')
    .map((e) => (e.payload as { code: string }).code);

const rolls = (events: { event: string; payload: unknown }[]): RollMessage[] =>
  events
    .filter((e) => e.event === 'chat:message')
    .map((e) => e.payload as ChatMessage)
    .filter((m): m is RollMessage => m.kind === 'roll');

function setupDm(room: Room) {
  const dm = makeConnCtx(room, { dm: true });
  registerChestHandlers(dm.ctx);
  return dm;
}

function setupPlayer(room: Room) {
  const player = makeConnCtx(room, { playerId: 'p1' });
  registerChestHandlers(player.ctx);
  return player;
}

afterEach(() => vi.restoreAllMocks());

describe('chest CRUD (DM)', () => {
  it('DM ставит сундук со снапом к клетке, игрок — нет; за границей карты отказ', () => {
    const { room, map } = makeChestRoom();
    const dm = setupDm(room);
    dm.invoke('chest:add', { mapId: 'm1', x: 280, y: 120 });
    const added = map.chests.find((c) => c.id !== 'c1')!;
    expect(added).toMatchObject({ x: 275, y: 125 });
    expect(room.chestItems[`m1:${added.id}`]).toHaveLength(CHEST_SLOTS);
    expect(dm.emitted.some((e) => e.event === 'chests:update')).toBe(true);

    dm.invoke('chest:add', { mapId: 'm1', x: 900, y: 900 });
    expect(errorCodes(dm.emitted, 's:self')).toContain('chestOutOfBounds');

    const before = map.chests.length;
    const player = setupPlayer(room);
    player.invoke('chest:add', { mapId: 'm1', x: 280, y: 120 });
    expect(map.chests).toHaveLength(before);
  });

  it('DM меняет dmOnly/Сл (клампит и убирает нулём) и удаляет сундук вместе с инвентарём', () => {
    const { room, map } = makeChestRoom();
    room.chestItems['m1:c1']![0] = { id: 'i1', key: potion.key, qty: 2 };
    const dm = setupDm(room);

    dm.invoke('chest:update', { mapId: 'm1', chestId: 'c1', patch: { dmOnly: true, pickDc: 99 } });
    expect(map.chests[0]).toMatchObject({ dmOnly: true, pickDc: 40 });
    dm.invoke('chest:update', { mapId: 'm1', chestId: 'c1', patch: { dmOnly: false, pickDc: 0 } });
    expect(map.chests[0]!.dmOnly).toBeUndefined();
    expect(map.chests[0]!.pickDc).toBeUndefined();

    const player = setupPlayer(room);
    player.invoke('chest:update', { mapId: 'm1', chestId: 'c1', patch: { dmOnly: true, pickDc: 15 } });
    expect(map.chests[0]!.dmOnly).toBeUndefined();

    dm.invoke('chest:remove', { mapId: 'm1', chestId: 'c1' });
    expect(map.chests).toHaveLength(0);
    expect(room.chestItems['m1:c1']).toBeUndefined();
  });
});

describe('chest:toggle (открытие/закрытие/взлом)', () => {
  it('DM открывает и закрывает всегда, даже в бою и с замком', () => {
    const { room, map } = makeChestRoom();
    map.combat.active = true;
    map.chests[0]!.pickDc = 15;
    const dm = setupDm(room);

    dm.invoke('chest:toggle', { mapId: 'm1', chestId: 'c1' });
    expect(map.chests[0]!.open).toBe(true);
    expect(map.chests[0]!.pickDc).toBe(15);
    dm.invoke('chest:toggle', { mapId: 'm1', chestId: 'c1' });
    expect(map.chests[0]!.open).toBe(false);
  });

  it('игрок открывает открытый? нет: закрытый рядом и вне боя; закрыть может только DM', () => {
    const { room, map } = makeChestRoom();
    const player = setupPlayer(room);
    player.invoke('chest:toggle', { mapId: 'm1', chestId: 'c1' });
    expect(map.chests[0]!.open).toBe(true);
    expect(player.emitted.some((e) => e.event === 'chests:update')).toBe(true);

    player.invoke('chest:toggle', { mapId: 'm1', chestId: 'c1' });
    expect(map.chests[0]!.open).toBe(true);
    expect(errorCodes(player.emitted, 's:self')).toContain('chestCloseDmOnly');
  });

  it('отказы игроку: далеко, dmOnly, бой', () => {
    const { room, map, token } = makeChestRoom();
    map.chests[0]!.dmOnly = true;
    const player = setupPlayer(room);
    player.invoke('chest:toggle', { mapId: 'm1', chestId: 'c1' });
    expect(errorCodes(player.emitted, 's:self')).toContain('chestDmOnly');

    map.chests[0]!.dmOnly = false;
    map.combat.active = true;
    player.invoke('chest:toggle', { mapId: 'm1', chestId: 'c1' });
    expect(errorCodes(player.emitted, 's:self')).toContain('chestInCombat');
    expect(map.chests[0]!.open).toBeUndefined();

    map.combat.active = false;
    token.x = 300;
    player.invoke('chest:toggle', { mapId: 'm1', chestId: 'c1' });
    expect(errorCodes(player.emitted, 's:self')).toContain('chestOutOfReach');
  });

  it('замок: бросок Ловкости рук карточкой; провал не открывает, успех снимает замок', () => {
    const { room, map } = makeChestRoom();
    map.chests[0]!.pickDc = 15;
    const player = setupPlayer(room);

    vi.spyOn(Math, 'random').mockReturnValue(0);
    player.invoke('chest:toggle', { mapId: 'm1', chestId: 'c1' });
    expect(map.chests[0]!.open).toBeUndefined();
    expect(rolls(player.emitted).at(-1)?.labelParams).toMatchObject({
      subject: 'Взлом сундука',
      subjectKey: 'chestPick',
      dc: 15,
      checkOutcome: 'fail',
    });

    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    player.invoke('chest:toggle', { mapId: 'm1', chestId: 'c1' });
    expect(map.chests[0]!.open).toBe(true);
    expect(map.chests[0]!.pickDc).toBeUndefined();
    expect(rolls(player.emitted).at(-1)?.labelParams).toMatchObject({
      subject: 'Взлом сундука',
      subjectKey: 'chestPick',
      checkOutcome: 'success',
    });
  });
});

describe('chest:put / removeItem / view', () => {
  it('DM кладёт стопки и предметы, 17-й не-расходник — chestFull; игрок класть не может', () => {
    const { room } = makeChestRoom();
    const dm = setupDm(room);

    const first = callAck(dm, 'chest:put', { mapId: 'm1', chestId: 'c1', itemKey: potion.key, qty: 2 });
    expect(first.ok).toBe(true);
    expect(first.contents![0]).toMatchObject({ key: potion.key, qty: 2 });
    const second = callAck(dm, 'chest:put', { mapId: 'm1', chestId: 'c1', itemKey: potion.key, qty: 3 });
    expect(second.contents![0]).toMatchObject({ key: potion.key, qty: 5 });

    const bad = callAck(dm, 'chest:put', { mapId: 'm1', chestId: 'c1', itemKey: 'NOPE:Missing' });
    expect(bad.error?.code).toBe('itemUnavailable');

    for (let i = 0; i < CHEST_SLOTS - 1; i++) {
      const res = callAck(dm, 'chest:put', { mapId: 'm1', chestId: 'c1', itemKey: gear.key });
      expect(res.ok).toBe(true);
    }
    const full = callAck(dm, 'chest:put', { mapId: 'm1', chestId: 'c1', itemKey: gear.key });
    expect(full.error?.code).toBe('chestFull');

    const itemId = first.contents![0]!.id;
    const removed = callAck(dm, 'chest:removeItem', { mapId: 'm1', chestId: 'c1', itemId });
    expect(removed.ok).toBe(true);
    expect(removed.contents![0]).toBeNull();
    expect(room.chestItems['m1:c1']![0]).toBeNull();

    const player = setupPlayer(room);
    const before = JSON.stringify(room.chestItems['m1:c1']);
    callAck(player, 'chest:put', { mapId: 'm1', chestId: 'c1', itemKey: potion.key });
    expect(JSON.stringify(room.chestItems['m1:c1'])).toBe(before);
  });

  it('содержимое: DM видит всегда; игрок — только открытый сундук с соседней клетки, вне боя и не dmOnly', () => {
    const { room, map, token } = makeChestRoom();
    room.chestItems['m1:c1']![0] = { id: 'p1', key: potion.key, qty: 3 };
    const dm = setupDm(room);
    expect(callAck(dm, 'chest:view', { mapId: 'm1', chestId: 'c1' }).contents?.[0]).toMatchObject({ qty: 3 });

    const player = setupPlayer(room);
    expect(callAck(player, 'chest:view', { mapId: 'm1', chestId: 'c1' }).error?.code).toBe('chestClosed');

    map.chests[0]!.open = true;
    expect(callAck(player, 'chest:view', { mapId: 'm1', chestId: 'c1' }).contents?.[0]).toMatchObject({ qty: 3 });

    map.chests[0]!.dmOnly = true;
    expect(callAck(player, 'chest:view', { mapId: 'm1', chestId: 'c1' }).error?.code).toBe('chestDmOnly');
    map.chests[0]!.dmOnly = false;

    map.combat.active = true;
    expect(callAck(player, 'chest:view', { mapId: 'm1', chestId: 'c1' }).error?.code).toBe('chestInCombat');
    // DM в бою содержимое по-прежнему видит.
    expect(callAck(dm, 'chest:view', { mapId: 'm1', chestId: 'c1' }).ok).toBe(true);
    map.combat.active = false;

    token.x = 300;
    expect(callAck(player, 'chest:view', { mapId: 'm1', chestId: 'c1' }).error?.code).toBe('chestOutOfReach');
  });

  it('в снимок комнаты (toState) инвентари сундуков не попадают', () => {
    const { room } = makeChestRoom();
    room.chestItems['m1:c1']![0] = { id: 'p1', key: potion.key, qty: 3 };
    const manager = setupDm(room).manager;
    const state = manager.toState(room);
    expect(state).not.toHaveProperty('chestItems');
    expect(JSON.stringify(state)).not.toContain(potion.key);
  });
});

describe('chest:take', () => {
  it('игрок забирает стопку (сливается с поясом) и «забрать всё»; sheet:update и chest:changed', () => {
    const { room } = makeChestRoom({
      open: true,
      inventory: [{ id: 'inv1', key: potion.key, qty: 2, beltSlot: 1 }],
    });
    room.chestItems['m1:c1']![0] = { id: 's1', key: potion.key, qty: 3 };
    room.chestItems['m1:c1']![1] = { id: 's2', key: gear.key };
    const player = setupPlayer(room);

    const first = callAck(player, 'chest:take', { mapId: 'm1', chestId: 'c1', itemId: 's1' });
    expect(first.ok).toBe(true);
    expect(first.contents![0]).toBeNull();
    expect(room.sheets.p1!.inventory![0]).toMatchObject({ id: 'inv1', key: potion.key, qty: 5, beltSlot: 1 });
    expect(player.emitted.some((e) => e.event === 'sheet:update')).toBe(true);
    expect(player.emitted.some((e) => e.event === 'chest:changed')).toBe(true);

    const rest = callAck(player, 'chest:take', { mapId: 'm1', chestId: 'c1', all: true });
    expect(rest.ok).toBe(true);
    expect(rest.contents!.every((slot) => slot === null)).toBe(true);
    expect(room.sheets.p1!.inventory).toHaveLength(2);
    expect(room.sheets.p1!.inventory![1]).toMatchObject({ key: gear.key });
    expect(room.sheets.p1!.inventory![1]).not.toHaveProperty('equipped');
  });

  it('бой, закрытый сундук и далёкий токен не дают забрать', () => {
    const { room, map, token } = makeChestRoom();
    room.chestItems['m1:c1']![0] = { id: 's1', key: gear.key };
    const player = setupPlayer(room);
    expect(callAck(player, 'chest:take', { mapId: 'm1', chestId: 'c1', all: true }).error?.code).toBe('chestClosed');

    map.chests[0]!.open = true;
    map.combat.active = true;
    expect(callAck(player, 'chest:take', { mapId: 'm1', chestId: 'c1', all: true }).error?.code).toBe('chestInCombat');
    map.combat.active = false;

    token.x = 300;
    expect(callAck(player, 'chest:take', { mapId: 'm1', chestId: 'c1', all: true }).error?.code).toBe('chestOutOfReach');
    expect(room.chestItems['m1:c1']![0]).toMatchObject({ id: 's1' });
  });

  it('полный инвентарь (100 предметов) — отказ и сундук не меняется', () => {
    const fullInventory: InventoryItem[] = Array.from({ length: MAX_INVENTORY_ITEMS }, (_, i) => ({
      id: `i${i}`,
      key: gear.key,
    }));
    const { room, map } = makeChestRoom({ open: true, inventory: fullInventory });
    map.chests[0]!.open = true;
    room.chestItems['m1:c1']![0] = { id: 's1', key: gear.key };
    const player = setupPlayer(room);
    const res = callAck(player, 'chest:take', { mapId: 'm1', chestId: 'c1', all: true });
    expect(res.error?.code).toBe('chestInventoryFull');
    expect(errorCodes(player.emitted, 's:self')).toContain('chestInventoryFull');
    expect(room.chestItems['m1:c1']![0]).toMatchObject({ id: 's1' });
    expect(room.sheets.p1!.inventory).toHaveLength(MAX_INVENTORY_ITEMS);
  });
});

describe('chest persistence', () => {
  it('инвентарь сундука сохраняется и восстанавливается; чужие ключи отбрасываются', () => {
    const { room } = makeChestRoom();
    room.chestItems['m1:c1']![0] = { id: 's1', key: potion.key, qty: 4 };
    room.chestItems['m1:c1']![1] = { id: 's2', key: gear.key };
    room.chestItems['m1:ghost'] = emptyChestContents();
    room.chestItems['ghost:c1'] = emptyChestContents();
    const persisted = structuredClone(toPersistedRoom(room));
    expect(persisted.chestItems?.['m1:c1']?.[0]).toMatchObject({ key: potion.key, qty: 4 });

    const hydrated = hydrateRoom(persisted);
    expect(hydrated.chestItems['m1:c1']?.[0]).toMatchObject({ key: potion.key, qty: 4 });
    expect(hydrated.chestItems['m1:c1']?.[1]).toMatchObject({ key: gear.key });
    expect(hydrated.chestItems['m1:ghost']).toBeUndefined();
    expect(hydrated.chestItems['ghost:c1']).toBeUndefined();
    expect(hydrated.scene.maps[0]!.chests).toHaveLength(1);
  });
});
