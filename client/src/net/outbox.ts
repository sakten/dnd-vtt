import type { StoreGet } from '../store/types';

/** Потолок офлайн-очереди: защита от бесконечного роста при долгом обрыве. */
const OUTBOX_LIMIT = 200;

interface OutboxEntry {
  event: string;
  payload: unknown;
  /** Ключ троттлинга: офлайн храним только последний payload. */
  key?: string;
}

const outbox: OutboxEntry[] = [];

/**
 * Гейт очереди: закрыт, пока сокет не подтвердил `room:joined`.
 * В тестах/до `init()` открыт, поэтому прямые эмиты проходят как раньше.
 */
let gateClosed = false;

export function setOutboxGate(closed: boolean): void {
  gateClosed = closed;
}

export function isOutboxOpen(): boolean {
  return !gateClosed;
}

/** Поставить событие в очередь; payload клонируется на момент действия. */
export function queueEvent(event: string, payload: unknown, key?: string): void {
  let copy = payload;
  try {
    copy = structuredClone(payload);
  } catch {
    // Не все payload-ы клонируются; в худшем случае сохраняем ссылку.
  }
  if (key) {
    const existing = outbox.findIndex((entry) => entry.key === key);
    if (existing >= 0) {
      outbox[existing] = { event, payload: copy, key };
      return;
    }
  }
  outbox.push({ event, payload: copy, ...(key ? { key } : {}) });
  if (outbox.length > OUTBOX_LIMIT) outbox.shift();
}

/** Отправить накопленное после `room:joined`, сохранив порядок. */
export function flushOutbox(get: StoreGet): void {
  const socket = get().socket;
  if (!socket || socket.connected === false || gateClosed) return;
  const entries = outbox.splice(0, outbox.length);
  for (const entry of entries) {
    (socket as unknown as { emit: (event: string, payload: unknown) => void }).emit(entry.event, entry.payload);
  }
}

export function clearOutbox(): void {
  outbox.length = 0;
}

/** Только для тестов/диагностики. */
export function outboxSize(): number {
  return outbox.length;
}
