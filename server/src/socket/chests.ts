import { randomUUID } from 'node:crypto';
import {
  MAX_CHESTS_PER_MAP,
  MAX_ITEM_STACK,
  snapToGrid,
  type Chest,
  type ChestContents,
  type MapInfo,
  type Token,
} from 'shared/domain';
import {
  addItemToChestContents,
  combineRollMode,
  emptyChestContents,
  findItemDef,
  inChestReach,
  takeFromChestContents,
  withAdvantage,
  withRollParts,
} from 'shared/rules';
import { normalizeSheet, rollDice, type Ack, type ErrorCode } from 'shared';
import type { Room } from '../roomTypes';
import { gridSizeOfMap } from '../rooms';
import { checkPartsForToken } from '../room/effects';
import type { ConnCtx } from './context';
import { asString } from './decode';
import { pickExpression } from './doors';
import { fail } from './errors';
import { pushRollMessage } from './messages';
import { maybeRollAnim } from './rollAnim';
import { saveCharacterSheet } from './sheet';

/** Ключ инвентаря сундука в `Room.chestItems` / persisted-комнате. */
export function chestStorageKey(mapId: string, chestId: string): string {
  return `${mapId}:${chestId}`;
}

function chestIn(room: Room, mapId: string, chestId: string): { map: MapInfo; chest: Chest } | null {
  const map = room.scene.maps.find((m) => m.id === mapId);
  const chest = map?.chests?.find((c) => c.id === chestId);
  return map && chest ? { map, chest } : null;
}

function slotsOf(room: Room, mapId: string, chestId: string): ChestContents {
  const key = chestStorageKey(mapId, chestId);
  const existing = room.chestItems[key];
  if (existing) return existing;
  const empty = emptyChestContents();
  room.chestItems[key] = empty;
  return empty;
}

function copyContents(contents: ChestContents): ChestContents {
  return contents.map((slot) => (slot ? { ...slot } : null));
}

/** Может ли игрок взаимодействовать с сундуком с какого-то из своих токенов. */
function interactionActor(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  tokens: Token[],
  chest: Chest,
  cellPx: number
): Token | undefined {
  return tokens.find(
    (t) =>
      (t.isPlayerToken || t.canInteract) &&
      ctx.canControlToken(room, mapId, t) &&
      inChestReach(t, chest, cellPx)
  );
}

/** Причина отказа для игрока (DM — null): рядом свой токен, не dmOnly, не бой, сундук открыт. */
function playerAccessIssue(
  ctx: ConnCtx,
  room: Room,
  map: MapInfo,
  chest: Chest,
  cellPx: number
): ErrorCode | null {
  if (ctx.isDm()) return null;
  if (!ctx.playerId) return 'chestOutOfReach';
  const actor = interactionActor(ctx, room, map.id, map.tokens, chest, cellPx);
  if (!actor) return 'chestOutOfReach';
  if (chest.dmOnly) return 'chestDmOnly';
  if (map.combat.active) return 'chestInCombat';
  if (!chest.open) return 'chestClosed';
  return null;
}

function reject<T>(ctx: ConnCtx, cb: Ack<T> | undefined, code: ErrorCode): void {
  fail(ctx, code);
  cb?.({ error: { code } });
}

function broadcastChests(ctx: ConnCtx, map: MapInfo): void {
  ctx.broadcastAll('chests:update', { mapId: map.id, chests: map.chests });
}

export function registerChestHandlers(ctx: ConnCtx) {
  ctx.on('chest:add', (payload) => {
    const room = ctx.dmRoom();
    if (!room) return;
    const mapId = asString(payload?.mapId);
    if (!mapId) return;
    const map = room.scene.maps.find((m) => m.id === mapId);
    if (!map) return;
    const rawX = Number(payload?.x);
    const rawY = Number(payload?.y);
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return;
    const grid = map.grid;
    const x = snapToGrid(rawX, grid.offsetX, grid.size, 1);
    const y = snapToGrid(rawY, grid.offsetY, grid.size, 1);
    if (x < 0 || y < 0 || x > map.width || y > map.height) {
      fail(ctx, 'chestOutOfBounds');
      return;
    }
    if (!map.chests) map.chests = [];
    if (map.chests.length >= MAX_CHESTS_PER_MAP) {
      fail(ctx, 'badRequest');
      return;
    }
    const chest: Chest = { id: randomUUID(), x, y };
    map.chests.push(chest);
    room.chestItems[chestStorageKey(map.id, chest.id)] = emptyChestContents();
    broadcastChests(ctx, map);
  });

  ctx.on('chest:remove', (payload) => {
    const room = ctx.dmRoom();
    if (!room) return;
    const mapId = asString(payload?.mapId);
    const chestId = asString(payload?.chestId);
    const found = room && mapId && chestId ? chestIn(room, mapId, chestId) : null;
    if (!room || !found || !mapId || !chestId) return;
    found.map.chests = found.map.chests.filter((c) => c.id !== chestId);
    delete room.chestItems[chestStorageKey(mapId, chestId)];
    broadcastChests(ctx, found.map);
  });

  ctx.on('chest:update', (payload) => {
    const room = ctx.dmRoom();
    if (!room) return;
    const mapId = asString(payload?.mapId);
    const chestId = asString(payload?.chestId);
    const patch = payload?.patch;
    const found = room && mapId && chestId ? chestIn(room, mapId, chestId) : null;
    if (!found || !mapId || !chestId || !patch || typeof patch !== 'object') return;
    const { chest, map } = found;
    if (typeof patch.dmOnly === 'boolean') {
      if (patch.dmOnly) chest.dmOnly = true;
      else delete chest.dmOnly;
    }
    if (typeof patch.pickDc === 'number' && Number.isFinite(patch.pickDc)) {
      const dc = Math.min(40, Math.max(0, Math.round(patch.pickDc)));
      if (dc > 0) chest.pickDc = dc;
      else delete chest.pickDc;
    }
    broadcastChests(ctx, map);
  });

  ctx.on('chest:toggle', (payload) => {
    const room = ctx.getRoom();
    if (!room) return;
    const mapId = asString(payload?.mapId);
    const chestId = asString(payload?.chestId);
    const found = mapId && chestId ? chestIn(room, mapId, chestId) : null;
    if (!found || !mapId || !chestId) return;
    const { map, chest } = found;

    // DM/тест-режим: открывает и закрывает всегда, замок не ломается.
    if (ctx.isDm()) {
      chest.open = !chest.open;
      broadcastChests(ctx, map);
      return;
    }

    const playerId = ctx.playerId;
    if (!playerId) return;
    const cellPx = gridSizeOfMap(map);
    const actor = interactionActor(ctx, room, mapId, map.tokens, chest, cellPx);
    if (!actor) {
      fail(ctx, 'chestOutOfReach');
      return;
    }
    if (chest.dmOnly) {
      fail(ctx, 'chestDmOnly');
      return;
    }
    // Закрывает только DM; игрок кликом по открытому сундуку запрашивает содержимое.
    if (chest.open) {
      fail(ctx, 'chestCloseDmOnly');
      return;
    }
    if (map.combat.active) {
      fail(ctx, 'chestInCombat');
      return;
    }

    const dc = chest.pickDc ?? 0;
    if (dc > 0) {
      const userMode = payload?.advantage === 'a' || payload?.advantage === 'd' ? payload.advantage : null;
      const parts = checkPartsForToken(room, actor, { ability: 'dex', skill: 'sleightOfHand' });
      const expression = withRollParts(
        withAdvantage(pickExpression(room, actor), combineRollMode(parts, userMode)),
        parts
      );
      const roll = rollDice(expression);
      const success = roll.total >= dc;
      pushRollMessage(ctx, room, {
        author: actor.name,
        roll,
        kind: 'check',
        params: {
          subject: 'Взлом сундука',
          subjectKey: 'chestPick',
          dc,
          checkOutcome: success ? 'success' : 'fail',
        },
      });
      maybeRollAnim(ctx, roll);
      if (!success) return;
      delete chest.pickDc; // взломан: следующим игрокам взламывать не нужно
      chest.open = true;
      broadcastChests(ctx, map);
      return;
    }

    chest.open = true;
    broadcastChests(ctx, map);
  });

  ctx.on('chest:view', (payload, cb) => {
    const room = ctx.getRoom();
    const mapId = asString(payload?.mapId);
    const chestId = asString(payload?.chestId);
    const found = room && mapId && chestId ? chestIn(room, mapId, chestId) : null;
    if (!room || !found || !mapId || !chestId) {
      reject(ctx, cb, 'badRequest');
      return;
    }
    const { map, chest } = found;
    const issue = playerAccessIssue(ctx, room, map, chest, gridSizeOfMap(map));
    if (issue) {
      reject(ctx, cb, issue);
      return;
    }
    cb?.({ ok: true, contents: copyContents(slotsOf(room, map.id, chest.id)) });
  });

  ctx.on('chest:take', (payload, cb) => {
    const room = ctx.getRoom();
    const mapId = asString(payload?.mapId);
    const chestId = asString(payload?.chestId);
    const found = room && mapId && chestId ? chestIn(room, mapId, chestId) : null;
    if (!room || !found || !mapId || !chestId) {
      reject(ctx, cb, 'badRequest');
      return;
    }
    const { map, chest } = found;
    const issue = playerAccessIssue(ctx, room, map, chest, gridSizeOfMap(map));
    if (issue) {
      reject(ctx, cb, issue);
      return;
    }
    const targetId = ctx.actingPlayerId ?? ctx.playerId;
    const sheet = targetId ? room.sheets[targetId] : undefined;
    if (!targetId || !sheet) {
      reject(ctx, cb, 'sheetNotFound');
      return;
    }
    const all = payload?.all === true;
    const itemId = typeof payload?.itemId === 'string' ? payload.itemId : undefined;
    if (!all && !itemId) {
      reject(ctx, cb, 'chestItemNotFound');
      return;
    }
    const key = chestStorageKey(map.id, chest.id);
    const slots = slotsOf(room, map.id, chest.id);
    const result = takeFromChestContents(slots, sheet.inventory ?? [], {
      ...(all ? { all: true } : { itemId }),
      customItems: room.customItems,
    });
    if (!result) {
      const missing = !all && !slots.some((slot) => slot?.id === itemId);
      reject(ctx, cb, missing ? 'chestItemNotFound' : 'chestInventoryFull');
      return;
    }
    room.chestItems[key] = result.contents;
    const updated = normalizeSheet({ ...sheet, inventory: result.inventory }, { customItems: room.customItems });
    const changed = saveCharacterSheet(ctx, room, targetId, updated);
    ctx.emitTo(room, targetId, 'sheet:update', { sheet: updated });
    if (ctx.playerId && ctx.playerId !== targetId) ctx.socket.emit('sheet:update', { sheet: updated });
    ctx.emitResources(room, targetId);
    ctx.emitChanged(room, changed);
    ctx.notifyPlayers(room);
    ctx.broadcast('chest:changed', { mapId: map.id, chestId: chest.id });
    cb?.({ ok: true, contents: copyContents(result.contents) });
  });

  ctx.on('chest:put', (payload, cb) => {
    const room = ctx.dmRoom();
    const mapId = asString(payload?.mapId);
    const chestId = asString(payload?.chestId);
    const found = room && mapId && chestId ? chestIn(room, mapId, chestId) : null;
    if (!room || !found || !mapId || !chestId) {
      reject(ctx, cb, 'badRequest');
      return;
    }
    const { map, chest } = found;
    const def = typeof payload?.itemKey === 'string' ? findItemDef(payload.itemKey, room.customItems) : undefined;
    if (!def) {
      reject(ctx, cb, 'itemUnavailable');
      return;
    }
    const rawQty = Number(payload?.qty);
    const qty = def.consumable
      ? Number.isFinite(rawQty)
        ? Math.min(MAX_ITEM_STACK, Math.max(1, Math.round(rawQty)))
        : 1
      : 1;
    const key = chestStorageKey(map.id, chest.id);
    const next = addItemToChestContents(slotsOf(room, map.id, chest.id), def, qty);
    if (!next) {
      reject(ctx, cb, 'chestFull');
      return;
    }
    room.chestItems[key] = next;
    ctx.broadcast('chest:changed', { mapId: map.id, chestId: chest.id });
    cb?.({ ok: true, contents: copyContents(next) });
  });

  ctx.on('chest:removeItem', (payload, cb) => {
    const room = ctx.dmRoom();
    const mapId = asString(payload?.mapId);
    const chestId = asString(payload?.chestId);
    const found = room && mapId && chestId ? chestIn(room, mapId, chestId) : null;
    if (!room || !found || !mapId || !chestId) {
      reject(ctx, cb, 'badRequest');
      return;
    }
    const { map, chest } = found;
    const itemId = typeof payload?.itemId === 'string' ? payload.itemId : '';
    const slots = slotsOf(room, map.id, chest.id);
    if (!itemId || !slots.some((slot) => slot?.id === itemId)) {
      reject(ctx, cb, 'chestItemNotFound');
      return;
    }
    const next = slots.map((slot) => (slot?.id === itemId ? null : slot ? { ...slot } : null));
    room.chestItems[chestStorageKey(map.id, chest.id)] = next;
    ctx.broadcast('chest:changed', { mapId: map.id, chestId: chest.id });
    cb?.({ ok: true, contents: copyContents(next) });
  });
}
