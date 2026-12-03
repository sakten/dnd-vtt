import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';

/** Комната и игрок текущего соединения (без игрока/комнаты — null). */
export function playerScope(ctx: ConnCtx): { room: Room; playerId: string } | null {
  if (!ctx.playerId) return null;
  const room = ctx.getRoom();
  return room ? { room, playerId: ctx.playerId } : null;
}
