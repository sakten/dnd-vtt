import type { Room } from '../roomTypes';

/**
 * Права ведущего: реальная роль dm либо включённый режим тестов комнаты.
 * Живёт в room/*, чтобы socket-модули не тянули runtime-зависимость от context.
 */
export function isDmViewer(room: Room, viewerId: string | null): boolean {
  if (!viewerId) return false;
  const viewer = room.players.find((p) => p.id === viewerId);
  if (!viewer) return false;
  return viewer.role === 'dm' || room.testMode === true;
}

/** Только реальный ведущий (режим тестов прав не даёт). */
export function isRealDm(room: Room, viewerId: string | null): boolean {
  if (!viewerId) return false;
  return room.players.find((p) => p.id === viewerId)?.role === 'dm';
}
