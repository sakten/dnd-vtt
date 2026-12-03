import { randomUUID } from 'node:crypto';
import type { PromptOffer, PromptPayload, PromptResponse } from 'shared/domain';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';

/** Сколько ждём ответ на окно выбора по умолчанию (мс). */
export const PROMPT_TIMEOUT_MS = 30_000;

interface PendingPrompt {
  id: string;
  roomCode: string;
  room: Room;
  ctx: ConnCtx;
  payload: PromptPayload;
  active: Set<string>;
  visible: Set<string>;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
  onRespond: (response: PromptResponse) => void;
  onTimeout: () => void;
}

const pending = new Map<string, PendingPrompt>();

/**
 * Общее окно выбора: рассылает `prompt:offer`, хранит audience/таймер и
 * маршрутизирует `prompt:respond` в колбэк фичи. `visibility:'all'` — окно
 * видят все (реакции), `active` — только адресаты.
 */
export function openPrompt(
  ctx: ConnCtx,
  args: {
    room: Room;
    payload: PromptPayload;
    active: Set<string>;
    visibility?: 'active' | 'all';
    ttl?: number;
    onRespond: (response: PromptResponse) => void;
    onTimeout?: () => void;
  }
): string | null {
  if (!args.active.size) return null;
  const id = randomUUID();
  const expiresAt = Date.now() + (args.ttl ?? PROMPT_TIMEOUT_MS);
  const visible = new Set<string>();
  for (const player of args.room.players) {
    const active = args.active.has(player.id);
    if (!active && args.visibility !== 'all') continue;
    visible.add(player.id);
    const offer: PromptOffer = { ...args.payload, id, active, expiresAt };
    ctx.emitTo(args.room, player.id, 'prompt:offer', offer);
  }
  const timer = setTimeout(() => finish(id, null), args.ttl ?? PROMPT_TIMEOUT_MS);
  timer.unref?.();
  pending.set(id, {
    id,
    roomCode: args.room.code,
    room: args.room,
    ctx,
    payload: args.payload,
    active: new Set(args.active),
    visible,
    expiresAt,
    timer,
    onRespond: args.onRespond,
    onTimeout: args.onTimeout ?? (() => void 0),
  });
  return id;
}

/** Закрывает окно принудительно (DM-скип/отмена). */
export function closePrompt(id: string): void {
  finish(id, null);
}

function finish(id: string, response: PromptResponse | null): void {
  const state = pending.get(id);
  if (!state) return;
  pending.delete(id);
  clearTimeout(state.timer);
  for (const playerId of state.visible) state.ctx.emitTo(state.room, playerId, 'prompt:close', { id });
  try {
    if (response) state.onRespond(response);
    else state.onTimeout();
  } catch (err) {
    console.error(`prompt ${state.payload.kind} error (${state.roomCode}):`, err);
  }
}

/** Активные окна комнаты (тесты/диагностика). */
export function pendingPrompts(roomCode: string): PromptOffer[] {
  return [...pending.values()]
    .filter((p) => p.roomCode === roomCode)
    .map((p) => ({ ...p.payload, id: p.id, active: true, expiresAt: p.expiresAt }));
}

export function registerPromptHandlers(ctx: ConnCtx) {
  ctx.on('prompt:respond', ({ id, response }) => {
    if (typeof id !== 'string' || !response) return;
    const state = pending.get(id);
    const room = ctx.getRoom();
    if (!state || !room || room.code !== state.roomCode) return;
    // Отвечает адресат окна или DM; зритель не управляет резолвом.
    if (!ctx.isDm() && !(ctx.playerId && state.active.has(ctx.playerId))) return;
    if (response.kind !== state.payload.kind) return;
    finish(id, response);
  });
}
