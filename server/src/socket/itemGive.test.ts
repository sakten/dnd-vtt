import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_INVENTORY_ITEMS,
  type CharacterSheet,
  type ChatMessage,
  type InventoryItem,
} from 'shared/domain';
import { ITEMS } from 'shared/rules';
import { makeConnCtx, type TestCtx } from '../test/ctx';
import { makeRoom } from '../test/fixtures';
import type { Room } from '../roomTypes';
import { registerItemGiveHandlers } from './itemGive';

const potion = ITEMS.find((item) => item.consumable === 'potion')!;
const gear = ITEMS.find((item) => !item.consumable)!;

function sheet(name: string, inventory: InventoryItem[] = []): CharacterSheet {
  return {
    name,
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

function makeGiveRoom(opts: { p1?: InventoryItem[]; p2?: InventoryItem[] } = {}) {
  const room: Room = makeRoom({
    players: [
      { id: 'p1', name: 'Алиса', role: 'player', isConnected: true, socketId: null },
      { id: 'p2', name: 'Боб', role: 'player', isConnected: true, socketId: null },
      { id: 'dm', name: 'Мастер', role: 'dm', isConnected: true, socketId: null },
      { id: 'p3', name: 'Офлайн', role: 'player', isConnected: false, socketId: null },
      { id: 'p4', name: 'Безлиста', role: 'player', isConnected: true, socketId: null },
    ],
    sheets: {
      p1: sheet('Алиса', opts.p1 ?? []),
      p2: sheet('Боб', opts.p2 ?? []),
      dm: sheet('Мастер', []),
    },
  });
  return room;
}

function setup(room: Room) {
  const player = makeConnCtx(room, { playerId: 'p1' });
  registerItemGiveHandlers(player.ctx);
  return player;
}

interface AckResult {
  ok?: boolean;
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

afterEach(() => vi.restoreAllMocks());

describe('item:give', () => {
  it('делит стопку, сливает с уже имеющейся и шлёт обоим sheet:update с дельтой и сообщение в чат', () => {
    const room = makeGiveRoom({
      p1: [
        { id: 'pot', key: potion.key, qty: 5 },
        { id: 'gear', key: gear.key },
      ],
      p2: [{ id: 'p2-pot', key: potion.key, qty: 2 }],
    });
    const player = setup(room);

    const res = callAck(player, 'item:give', { toPlayerId: 'p2', itemId: 'pot', qty: 2 });
    expect(res).toEqual({ ok: true });
    expect(room.sheets.p1!.inventory).toEqual([
      { id: 'pot', key: potion.key, qty: 3 },
      { id: 'gear', key: gear.key },
    ]);
    expect(room.sheets.p2!.inventory).toEqual([{ id: 'p2-pot', key: potion.key, qty: 4 }]);

    const senderUpdate = player.emitted.find((e) => e.to === 's:self' && e.event === 'sheet:update')!
      .payload as { sheet: CharacterSheet; inventoryDelta: unknown };
    expect(senderUpdate.inventoryDelta).toEqual({
      updated: [{ id: 'pot', qty: 3 }],
      added: [],
      removed: [],
    });
    const targetUpdate = player.emitted.find((e) => e.to === 's:p2' && e.event === 'sheet:update')!
      .payload as { sheet: CharacterSheet; inventoryDelta: unknown };
    expect(targetUpdate.sheet.inventory).toEqual([{ id: 'p2-pot', key: potion.key, qty: 4 }]);
    expect(targetUpdate.inventoryDelta).toEqual({
      updated: [{ id: 'p2-pot', qty: 4 }],
      added: [],
      removed: [],
    });

    const chat = player.emitted
      .filter((e) => e.event === 'chat:message')
      .map((e) => e.payload as ChatMessage)
      .find((m) => m.kind === 'text' && m.system?.code === 'items.given');
    expect(chat && chat.kind === 'text' ? chat.system?.params : undefined).toMatchObject({
      from: 'Алиса',
      to: 'Боб',
      itemKey: potion.key,
      count: ' ×2',
    });

    // Остаток стопки отдаётся целиком: предмет исчезает у отправителя и появляется у получателя.
    const rest = callAck(player, 'item:give', { toPlayerId: 'p2', itemId: 'pot', qty: 3 });
    expect(rest).toEqual({ ok: true });
    expect(room.sheets.p1!.inventory).toEqual([{ id: 'gear', key: gear.key }]);
    expect(room.sheets.p2!.inventory).toEqual([{ id: 'p2-pot', key: potion.key, qty: 7 }]);
    const removeTargetUpdate = player.emitted
      .filter((e) => e.to === 's:p2' && e.event === 'sheet:update')
      .at(-1)!.payload as { inventoryDelta: unknown };
    expect(removeTargetUpdate.inventoryDelta).toEqual({
      updated: [{ id: 'p2-pot', qty: 7 }],
      added: [],
      removed: [],
    });
  });

  it('создаёт новую стопку/предмет у получателя и отдаёт предмет из рюкзака без экипировки', () => {
    const room = makeGiveRoom({
      p1: [
        { id: 'pot', key: potion.key, qty: 4 },
        { id: 'gear', key: gear.key },
      ],
    });
    const player = setup(room);

    expect(callAck(player, 'item:give', { toPlayerId: 'p2', itemId: 'pot', qty: 3 })).toEqual({ ok: true });
    expect(room.sheets.p2!.inventory).toMatchObject([{ key: potion.key, qty: 3 }]);
    expect(room.sheets.p2!.inventory![0]).not.toHaveProperty('beltSlot');
    const targetUpdate = player.emitted.find((e) => e.to === 's:p2' && e.event === 'sheet:update')!
      .payload as { inventoryDelta: { added: InventoryItem[] } };
    expect(targetUpdate.inventoryDelta.added).toMatchObject([{ key: potion.key, qty: 3 }]);

    expect(callAck(player, 'item:give', { toPlayerId: 'p2', itemId: 'gear', qty: 1 })).toEqual({ ok: true });
    expect(room.sheets.p1!.inventory).toEqual([{ id: 'pot', key: potion.key, qty: 1 }]);
    expect(room.sheets.p2!.inventory).toHaveLength(2);
    expect(room.sheets.p2!.inventory![1]).toMatchObject({ key: gear.key });
    expect(room.sheets.p2!.inventory![1]).not.toHaveProperty('equipped');
    const gearUpdate = player.emitted
      .filter((e) => e.to === 's:self' && e.event === 'sheet:update')
      .at(-1)!.payload as { inventoryDelta: unknown };
    expect(gearUpdate.inventoryDelta).toEqual({ updated: [], added: [], removed: ['gear'] });
  });

  it('отклоняет экипированное/с пояса, себя, DM, офлайн, без листа, плохое количество и неизвестный предмет', () => {
    const room = makeGiveRoom({
      p1: [
        { id: 'eq', key: gear.key, equipped: true },
        { id: 'belt', key: potion.key, qty: 2, beltSlot: 1 },
        { id: 'back', key: potion.key, qty: 3 },
        { id: 'single', key: gear.key },
      ],
    });
    const player = setup(room);
    const expectError = (payload: unknown, code: string) => {
      expect(callAck(player, 'item:give', payload).error?.code).toBe(code);
    };

    expectError({ toPlayerId: 'p2', itemId: 'eq', qty: 1 }, 'itemNotInBackpack');
    expectError({ toPlayerId: 'p2', itemId: 'belt', qty: 1 }, 'itemNotInBackpack');
    expectError({ toPlayerId: 'p1', itemId: 'back', qty: 1 }, 'itemGiveTargetInvalid');
    expectError({ toPlayerId: 'dm', itemId: 'back', qty: 1 }, 'itemGiveTargetInvalid');
    expectError({ toPlayerId: 'p3', itemId: 'back', qty: 1 }, 'itemGiveTargetInvalid');
    expectError({ toPlayerId: 'p4', itemId: 'back', qty: 1 }, 'sheetNotFound');
    expectError({ toPlayerId: 'p2', itemId: 'back', qty: 0 }, 'itemGiveBadQty');
    expectError({ toPlayerId: 'p2', itemId: 'back', qty: 4 }, 'itemGiveBadQty');
    expectError({ toPlayerId: 'p2', itemId: 'back', qty: 1.5 }, 'itemGiveBadQty');
    expectError({ toPlayerId: 'p2', itemId: 'single', qty: 2 }, 'itemGiveBadQty');
    expectError({ toPlayerId: 'p2', itemId: 'missing', qty: 1 }, 'itemNotFound');
    expect(errorCodes(player.emitted, 's:self')).toContain('itemNotInBackpack');
    expect(room.sheets.p1!.inventory).toHaveLength(4);
    expect(room.sheets.p2!.inventory).toEqual([]);
  });

  it('переполненный инвентарь получателя — отказ, листы не меняются', () => {
    const full: InventoryItem[] = Array.from({ length: MAX_INVENTORY_ITEMS }, (_, i) => ({
      id: `i${i}`,
      key: gear.key,
    }));
    const room = makeGiveRoom({ p1: [{ id: 'back', key: gear.key }], p2: full });
    const player = setup(room);

    expect(callAck(player, 'item:give', { toPlayerId: 'p2', itemId: 'back', qty: 1 }).error?.code).toBe(
      'itemGiveInventoryFull'
    );
    expect(errorCodes(player.emitted, 's:self')).toContain('itemGiveInventoryFull');
    expect(room.sheets.p1!.inventory).toEqual([{ id: 'back', key: gear.key }]);
    expect(room.sheets.p2!.inventory).toHaveLength(MAX_INVENTORY_ITEMS);
  });
});
