import type { Room } from '../roomTypes';
import { combatOf } from '../room/combat';
import type { ConnCtx } from './context';

/**
 * Единый механизм «раз в ход»: метки на состоянии боя карты.
 * Ключ хода — `round:entryId`; вне боя — `out`. Внутри боя метки прошлых
 * ходов не мешают: проверка идёт по префиксу текущего хода.
 */
function turnKeyOf(room: Room, mapId: string | null): string | null {
  if (!mapId) return null;
  const combat = combatOf(room, mapId);
  if (!combat) return null;
  const entry = combat.active && combat.currentIndex >= 0 ? combat.entries[combat.currentIndex] : undefined;
  return entry ? `${combat.round}:${entry.id}` : 'out';
}

/** Уже сработало в текущем ходу (метка `key` на состоянии боя)? */
export function usedThisTurn(room: Room, mapId: string | null, key: string): boolean {
  const turn = turnKeyOf(room, mapId);
  const marks = mapId ? combatOf(room, mapId)?.turnMarks : undefined;
  return !!turn && (marks?.includes(`${turn}:${key}`) ?? false);
}

/** Ставит метку «сработало в этом ходу» и убирает метки прошлых ходов. */
export function markUsedThisTurn(ctx: ConnCtx, room: Room, mapId: string | null, key: string): void {
  const turn = turnKeyOf(room, mapId);
  const combat = mapId ? combatOf(room, mapId) : null;
  if (!turn || !combat) return;
  const prefix = `${turn}:`;
  combat.turnMarks = [...(combat.turnMarks ?? []).filter((mark) => mark.startsWith(prefix)), `${prefix}${key}`];
  ctx.manager.saveSoon(room);
}
