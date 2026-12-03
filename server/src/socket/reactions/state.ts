/**
 * Лёгкий реестр «в комнате есть незакрытое окно реакции». Queue обновляет
 * флаг, guards читают его без runtime-зависимости от самого queue.
 */
const pendingRooms = new Set<string>();

export function setReactionPending(roomCode: string, pending: boolean): void {
  if (pending) pendingRooms.add(roomCode);
  else pendingRooms.delete(roomCode);
}

export function isReactionPending(roomCode: string): boolean {
  return pendingRooms.has(roomCode);
}
