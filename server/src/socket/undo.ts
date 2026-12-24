import type { CharacterSheet, ChestContents, PlayerResources, Scene } from 'shared/domain';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { fail } from './errors';
import { pendingPrompts } from './prompts';
import { isReactionPending } from './reactions/state';

/** Глубина истории откатов на карту. */
export const MAX_UNDO = 3;

interface UndoSnapshot {
  scene: Scene;
  sheets: Record<string, CharacterSheet>;
  resources: Record<string, PlayerResources>;
  chestItems: Record<string, ChestContents>;
}

interface UndoEntry {
  mapId: string;
  /** JSON-снимок боевого состояния до действия (меньше памяти, чем structuredClone). */
  snapshot: string;
  /**
   * Последнее сообщение чата до действия: отменяем всё, что появилось после него.
   * ID, а не индекс — чат обрезается до 300 сообщений при переполнении.
   */
  chatTailId: string | null;
  /** Время снимка: запасной ориентир, если старое хвостовое сообщение уже вытеснено из чата. */
  startedAt: number;
  ts: number;
}

interface MovementSession {
  tokenId: string;
  entry: UndoEntry;
  /** token:lock(false) уже пришёл: следующий combat:setMovement ещё относится к этому движению. */
  closedByLock: boolean;
}

interface MapHistory {
  entries: UndoEntry[];
  movement: MovementSession | null;
}

/** История живёт только в памяти сервера и чистится при старте/конце боя. */
const histories = new WeakMap<Room, Map<string, MapHistory>>();

export interface UndoCapture {
  kind: 'entry' | 'coalesce';
  mapId: string;
  tokenId?: string;
  movement: boolean;
  closeAfter: boolean;
  snapshot?: string;
  chatTailId?: string | null;
  startedAt?: number;
  pendingBefore?: boolean;
}

function chatTailIdOf(room: Room): string | null {
  return room.chat[room.chat.length - 1]?.id ?? null;
}

function beginCapture(room: Room, target: EventTarget): UndoCapture {
  return {
    kind: 'entry',
    ...target,
    snapshot: stateJson(room),
    chatTailId: chatTailIdOf(room),
    startedAt: Date.now(),
    pendingBefore: isBusy(room),
  };
}

function historyOf(room: Room, mapId: string, create: boolean): MapHistory | undefined {
  let byMap = histories.get(room);
  if (!byMap) {
    if (!create) return undefined;
    byMap = new Map();
    histories.set(room, byMap);
  }
  let history = byMap.get(mapId);
  if (!history && create) {
    history = { entries: [], movement: null };
    byMap.set(mapId, history);
  }
  return history;
}

function stateJson(room: Room): string {
  return JSON.stringify({
    scene: room.scene,
    sheets: room.sheets,
    resources: room.resources,
    chestItems: room.chestItems ?? {},
  } satisfies UndoSnapshot);
}

function isBusy(room: Room): boolean {
  return isReactionPending(room.code) || pendingPrompts(room.code).length > 0;
}

function combatActive(room: Room, mapId: string): boolean {
  return room.scene.maps.find((map) => map.id === mapId)?.combat.active === true;
}

export function undoCount(room: Room, mapId: string): number {
  return historyOf(room, mapId, false)?.entries.length ?? 0;
}

function emitUndoState(ctx: ConnCtx, room: Room, mapId: string): void {
  ctx.broadcastAll('undo:state', { mapId, count: undoCount(room, mapId) });
}

/** Отправляет новому участнику счётчики откатов по картам с непустой историей. */
export function emitUndoInitial(ctx: ConnCtx, room: Room, playerId: string): void {
  for (const map of room.scene.maps) {
    const count = undoCount(room, map.id);
    if (count > 0) ctx.emitTo(room, playerId, 'undo:state', { mapId: map.id, count });
  }
}

interface EventTarget {
  mapId: string;
  tokenId?: string;
  movement: boolean;
  closeAfter: boolean;
}

function eventTarget(room: Room, event: string, payload: unknown): EventTarget | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  const mapId = typeof p.mapId === 'string' ? p.mapId : null;
  switch (event) {
    case 'action:use':
    case 'spell:cast':
    case 'token:applyPotion':
    case 'combat:endTurn':
      return mapId ? { mapId, movement: false, closeAfter: false } : null;
    case 'dice:attack': {
      // Бросок со листа без токена не привязан к карте/бою — не откатываем.
      const tokenId = typeof p.tokenId === 'string' ? p.tokenId : null;
      if (!tokenId) return null;
      const map = room.scene.maps.find((entry) => entry.tokens.some((token) => token.id === tokenId));
      return map ? { mapId: map.id, tokenId, movement: false, closeAfter: false } : null;
    }
    case 'token:move':
    case 'token:step': {
      const tokenId = typeof p.id === 'string' ? p.id : null;
      return mapId && tokenId ? { mapId, tokenId, movement: true, closeAfter: false } : null;
    }
    case 'combat:setMovement': {
      const tokenId = typeof p.tokenId === 'string' ? p.tokenId : null;
      return mapId && tokenId ? { mapId, tokenId, movement: true, closeAfter: true } : null;
    }
    case 'token:fly': {
      const tokenId = typeof p.id === 'string' ? p.id : null;
      return mapId && tokenId ? { mapId, tokenId, movement: true, closeAfter: true } : null;
    }
    default:
      return null;
  }
}

/** Снимок до обработки события (вызывается из обёртки ctx.on). */
export function beginUndoEvent(ctx: ConnCtx, event: string, payload: unknown): UndoCapture | null {
  const room = ctx.getRoom();
  if (!room) return null;
  const target = eventTarget(room, event, payload);
  if (!target || !combatActive(room, target.mapId)) return null;
  const existing = historyOf(room, target.mapId, false);
  if (target.movement) {
    if (event === 'token:fly') {
      // Взлёт/посадка — отдельное действие (взлёт может тянуть OA).
      if (existing) existing.movement = null;
      return beginCapture(room, target);
    }
    const session = existing?.movement;
    if (session && session.tokenId === target.tokenId) {
      if (!session.closedByLock || event === 'combat:setMovement') {
        return { kind: 'coalesce', ...target };
      }
      existing!.movement = null;
    } else if (session) {
      existing!.movement = null;
    }
  }
  return beginCapture(room, target);
}

const MOVEMENT_EVENTS = new Set([
  'token:move',
  'token:step',
  'token:walk',
  'token:lock',
  'combat:setMovement',
  'token:fly',
]);

function closeMovementSessions(room: Room): void {
  const maps = histories.get(room);
  if (!maps) return;
  for (const history of maps.values()) history.movement = null;
}

function clearMapHistory(ctx: ConnCtx, room: Room, mapId: string): void {
  const maps = histories.get(room);
  if (maps) maps.delete(mapId);
  emitUndoState(ctx, room, mapId);
}

/** Завершение события: коммит снимка в историю либо коалесцинг шагов движения. */
export function finishUndoEvent(
  ctx: ConnCtx,
  event: string,
  payload: unknown,
  capture: UndoCapture | null
): void {
  const room = ctx.getRoom();
  if (!room) return;
  if (event === 'combat:undo') return; // откат сам управляет историей
  if (event === 'combat:start' || event === 'combat:end' || event === 'combat:clear') {
    const mapId =
      payload && typeof payload === 'object' && typeof (payload as Record<string, unknown>).mapId === 'string'
        ? ((payload as Record<string, unknown>).mapId as string)
        : null;
    if (!mapId) return;
    const active = combatActive(room, mapId);
    const shouldClear = event === 'combat:start' ? active : !active;
    if (shouldClear) clearMapHistory(ctx, room, mapId);
    return;
  }
  if (event === 'token:lock') {
    if (payload && typeof payload === 'object') {
      const p = payload as Record<string, unknown>;
      if (typeof p.mapId === 'string' && typeof p.id === 'string' && p.lock === false) {
        const history = historyOf(room, p.mapId, false);
        if (history?.movement && history.movement.tokenId === p.id) history.movement.closedByLock = true;
      }
    }
    return;
  }
  if (!capture) {
    if (!MOVEMENT_EVENTS.has(event)) closeMovementSessions(room);
    return;
  }
  if (capture.kind === 'coalesce') {
    if (capture.closeAfter) {
      const history = historyOf(room, capture.mapId, false);
      if (history) history.movement = null;
    }
    return;
  }
  // Любое не-перемещение завершает открытую сессию движения (следующий шаг начнёт новый откат).
  if (!capture.movement) closeMovementSessions(room);
  const after = stateJson(room);
  const pendingNow = isBusy(room);
  const chatChanged = chatTailIdOf(room) !== (capture.chatTailId ?? null);
  const changed = after !== capture.snapshot || chatChanged || (pendingNow && !capture.pendingBefore);
  if (!changed) return;
  const entry: UndoEntry = {
    mapId: capture.mapId,
    snapshot: capture.snapshot!,
    chatTailId: capture.chatTailId ?? null,
    startedAt: capture.startedAt ?? Date.now(),
    ts: Date.now(),
  };
  const history = historyOf(room, capture.mapId, true)!;
  history.entries.push(entry);
  while (history.entries.length > MAX_UNDO) history.entries.shift();
  if (capture.movement && !capture.closeAfter && capture.tokenId) {
    history.movement = { tokenId: capture.tokenId, entry, closedByLock: false };
  } else if (capture.movement) {
    history.movement = null;
  }
  emitUndoState(ctx, room, capture.mapId);
}

/** После отката раздаём восстановленную сцену/листы/ресурсы без сброса камеры и UI. */
function broadcastRestored(ctx: ConnCtx, room: Room): void {
  for (const player of room.players) {
    const maps = room.scene.maps.map((map) => ({
      ...map,
      tokens: map.tokens.map((token) => ctx.visibleToken(room, token, player.id, map.id)),
    }));
    ctx.emitTo(room, player.id, 'maps:sync', { maps, activeMapId: room.scene.activeMapId });
    if (room.resources[player.id]) ctx.emitResources(room, player.id);
    if (room.sheets[player.id]) {
      ctx.emitTo(room, player.id, 'sheet:update', { sheet: room.sheets[player.id]! });
    }
  }
  ctx.notifyPlayers(room);
}

export function registerUndoHandlers(ctx: ConnCtx): void {
  ctx.on('combat:undo', ({ mapId }) => {
    if (!ctx.isDm()) {
      fail(ctx, 'dmOnly');
      return;
    }
    const room = ctx.getRoom();
    if (!room || typeof mapId !== 'string') return;
    if (!combatActive(room, mapId)) {
      fail(ctx, 'undoEmpty');
      return;
    }
    if (isBusy(room)) {
      fail(ctx, 'undoPending');
      return;
    }
    const history = historyOf(room, mapId, false);
    const entry = history?.entries.pop();
    if (!history || !entry) {
      fail(ctx, 'undoEmpty');
      return;
    }
    history.movement = null;
    let snapshot: UndoSnapshot;
    try {
      snapshot = JSON.parse(entry.snapshot) as UndoSnapshot;
    } catch {
      fail(ctx, 'badRequest');
      return;
    }
    room.scene = snapshot.scene;
    room.sheets = snapshot.sheets ?? {};
    room.resources = snapshot.resources ?? {};
    room.chestItems = snapshot.chestItems ?? {};
    const cancelledIds: string[] = [];
    let startIndex = 0;
    if (entry.chatTailId) {
      const tailIndex = room.chat.findIndex((message) => message.id === entry.chatTailId);
      if (tailIndex >= 0) {
        startIndex = tailIndex + 1;
      } else {
        // Хвост до действия уже вытеснен лимитом чата — отменяем сообщения новее снимка.
        const byTime = room.chat.findIndex((message) => message.ts >= entry.startedAt);
        startIndex = byTime >= 0 ? byTime : room.chat.length;
      }
    }
    for (let index = startIndex; index < room.chat.length; index += 1) {
      const message = room.chat[index];
      if (message && !message.cancelled) {
        message.cancelled = true;
        cancelledIds.push(message.id);
      }
    }
    broadcastRestored(ctx, room);
    if (cancelledIds.length) ctx.broadcastAll('chat:cancelled', cancelledIds);
    emitUndoState(ctx, room, mapId);
  });
}
