import { type CharacterSheet, type Token } from 'shared/domain';
import { isCharacterToken, restrictionsFor } from 'shared/rules';
import type { Room } from '../roomTypes';
import { isRealDm } from '../room/roles';
import type { ConnCtx } from './context';
import { fail } from './errors';
import { isReactionPending } from './reactions/state';

export interface Scope {
  room: Room;
  mapId: string;
  token: Token;
  /** Реальный DM или режим тестов комнаты. */
  isDm: boolean;
  /** Заполнено, если токен — персонаж игрока соединения (действия из листа). */
  character: { playerId: string; sheet?: CharacterSheet } | null;
}

export interface ScopeOptions {
  /** Только реальный DM/режим тестов. */
  dmOnly?: boolean;
}

/**
 * Комната + карта + токен по payload: типы id, поиск токена и (по умолчанию)
 * права контролёра/DM. При любой неудаче — null.
 */
export function scopedToken(ctx: ConnCtx, mapId: unknown, tokenId: unknown, opts: ScopeOptions = {}): Scope | null {
  const room = ctx.getRoom();
  if (!room || typeof mapId !== 'string' || typeof tokenId !== 'string') return null;
  const token = ctx.manager.findToken(room, mapId, tokenId);
  if (!token) return null;
  const isDm = ctx.isDm();
  if (opts.dmOnly && !isDm) return null;
  if (!ctx.canControlToken(room, mapId, token)) return null;
  const playerId = ctx.playerId;
  const selfCharacterId =
    playerId && isCharacterToken(room.controllers[playerId], token) ? playerId : null;
  // Реальный DM может действовать за офлайн-игрока, выбранного токеном.
  const actingId = ctx.actingPlayerId;
  const actingPlayer = actingId ? room.players.find((p) => p.id === actingId) : undefined;
  const actingValid =
    !!actingId &&
    !!actingPlayer &&
    isRealDm(room, playerId) &&
    !actingPlayer.socketId &&
    actingPlayer.isConnected !== true &&
    room.controllers[actingId] === token.libraryItemId;
  const characterId = selfCharacterId ?? (actingValid ? actingId : null);
  const character = characterId
    ? { playerId: characterId, sheet: room.sheets[characterId] }
    : null;
  return { room, mapId, token, isDm, character };
}

/** DM действует за игрока: токен должен принадлежать актору, игрок — быть офлайн. */
export function rejectIfActingInvalid(ctx: ConnCtx, scope: Scope): boolean {
  if (!ctx.actingPlayerId) return false;
  const target = scope.room.players.find((p) => p.id === ctx.actingPlayerId);
  if (
    scope.character?.playerId === ctx.actingPlayerId &&
    target &&
    !target.socketId &&
    target.isConnected !== true
  ) {
    return false;
  }
  ctx.actingPlayerId = null;
  fail(ctx, 'playerOnline');
  return true;
}

/** true — открыто окно реакции, действие отклонено (в чат — сообщение, если не silent). */
export function rejectIfReaction(ctx: ConnCtx, silent = false): boolean {
  const room = ctx.getRoom();
  if (!room || !isReactionPending(room.code)) return false;
  if (!silent) fail(ctx, 'reactionPending');
  return true;
}

/** true — действия запрещены (недееспособность или ограничения эффекта): отклонено. */
export function rejectIfIncapacitated(ctx: ConnCtx, token: Token): boolean {
  const all = restrictionsFor(token.conditions, token.effects);
  if (!all.noActions) return false;
  // DM обходит только состояния; запрет действия от эффекта (Command/Slow) действует и для него.
  if (ctx.isDm() && !all.noActionsFromEffect) return false;
  fail(ctx, 'incapacitated');
  return true;
}

/** true — каст заклинаний запрещён эффектом (Ярость и подобные): отклонено. */
export function rejectIfSpellsBlocked(ctx: ConnCtx, token: Token): boolean {
  if (ctx.isDm() || !restrictionsFor(token.conditions, token.effects).noSpells) return false;
  fail(ctx, 'spellsBlocked');
  return true;
}
