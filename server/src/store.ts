import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAT_SAVE_DEBOUNCE_MS, SAVE_DEBOUNCE_MS, SAVE_MAX_AGE_MS } from './config';
import type { PersistedRoom } from './room/state';

export const HERE = path.dirname(fileURLToPath(import.meta.url));

export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(HERE, '..', 'data');

export const ROOMS_DIR = path.join(DATA_DIR, 'rooms');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
/** Картинки существ: иконки каталога (128) и токены карты (256). */
export const BESTIARY_ICONS_DIR = path.join(DATA_DIR, 'bestiary', 'icons');
export const BESTIARY_TOKENS_DIR = path.join(DATA_DIR, 'bestiary', 'tokens');

export async function ensureDirs() {
  await fs.mkdir(ROOMS_DIR, { recursive: true });
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
  await fs.mkdir(BESTIARY_ICONS_DIR, { recursive: true });
  await fs.mkdir(BESTIARY_TOKENS_DIR, { recursive: true });
}

export interface SaveStatus {
  /** Сколько комнат имеет незаписанные изменения (комната или чат). */
  pendingRooms: number;
  /** Возраст самой старой незаписанной комнаты, мс. */
  oldestPendingMs: number;
  /** Возраст последней успешной записи, мс; `null` — записей ещё не было. */
  lastWriteAgoMs: number | null;
  /** Запись висит дольше двух max-age — вероятная проблема с диском. */
  stale: boolean;
}

export interface RoomRepository {
  loadAll(): Promise<PersistedRoom[]>;
  /** Сохранить с дебаунсом: комната и чат — раздельными файлами (по умолчанию 2 мин, env). */
  save(code: string, snapshot: () => PersistedRoom, chat?: () => PersistedRoom['chat']): void;
  /** Немедленно записать отложенные комнату и чат (выход последнего игрока). */
  flushRoom(code: string): Promise<void>;
  /** Отменить отложенные записи и удалить файлы комнаты (включая чат). */
  remove(code: string): Promise<void>;
  /** Записать все отложенные комнаты и чаты (остановка сервера). */
  flush(): Promise<void>;
  /** Диагностика персистенции для health. */
  status(): SaveStatus;
}

export interface RoomRepositoryOptions {
  /** Каталог данных (по умолчанию `server/data/rooms`). */
  dir?: string;
  roomDebounceMs?: number;
  chatDebounceMs?: number;
  /** Максимальный возраст незаписанных изменений (по умолчанию `SAVE_MAX_AGE_MS`). */
  maxAgeMs?: number;
}

interface PendingRoomSave {
  snapshot: () => PersistedRoom;
  timer?: ReturnType<typeof setTimeout>;
  maxAgeTimer?: ReturnType<typeof setTimeout>;
}

interface PendingChatSave {
  chat: () => PersistedRoom['chat'];
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * Персистенция комнат: комната (`<code>.json`) и чат (`<code>.chat.json`) —
 * раздельные файлы с debounce, атомарной записью и flush. Чат пишется только
 * при изменении и реже (история растёт — не переписываем её на каждое событие).
 */
export function createRoomRepository(options: RoomRepositoryOptions = {}): RoomRepository {
  const dir = options.dir ?? ROOMS_DIR;
  const roomDelay = options.roomDebounceMs ?? SAVE_DEBOUNCE_MS;
  const chatDelay = options.chatDebounceMs ?? CHAT_SAVE_DEBOUNCE_MS;
  const maxAge = options.maxAgeMs ?? SAVE_MAX_AGE_MS;
  const roomTimers = new Map<string, PendingRoomSave>();
  const chatTimers = new Map<string, PendingChatSave>();
  /** JSON последней записанной истории чата: без изменений файл не трогаем. */
  const lastChat = new Map<string, string>();
  /** Хвост файловых операций комнаты: записи и удаление идут строго по очереди. */
  const chains = new Map<string, Promise<void>>();
  /** Поколение комнаты: `remove` инвалидирует отложенные записи (начатая — доигрывается до unlink). */
  const generations = new Map<string, number>();
  /** Время первой незаписанной правки: для max-age и health. */
  const pendingSince = new Map<string, number>();
  /** Время последней успешной записи комнаты/чата. */
  const lastWriteAt = new Map<string, number>();

  const roomPath = (code: string) => path.join(dir, `${code}.json`);
  const chatPath = (code: string) => path.join(dir, `${code}.chat.json`);
  const generationOf = (code: string) => generations.get(code) ?? 0;

  /**
   * Ставит операцию в очередь комнаты. Поколение проверяется в момент запуска:
   * если комнату успели удалить, запись не выполняется и не воскрешает файл.
   */
  const enqueue = (code: string, generation: number, task: () => Promise<void>): Promise<void> => {
    const prev = chains.get(code) ?? Promise.resolve();
    const next = prev.then(async () => {
      if (generation !== generationOf(code)) return;
      await task();
    });
    chains.set(code, next.catch(() => void 0));
    return next;
  };

  const writeJson = async (target: string, json: string) => {
    await fs.mkdir(dir, { recursive: true });
    // Уникальный tmp: параллельные записи одной комнаты (таймер + flush) не пересекаются.
    const tmp = `${target}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(tmp, json);
      await fs.rename(tmp, target);
    } catch (e) {
      await fs.unlink(tmp).catch(() => void 0);
      throw e;
    }
  };

  const writeRoom = (code: string, room: PersistedRoom) => {
    const { chat: _chat, ...rest } = room;
    return writeJson(roomPath(code), JSON.stringify(rest));
  };

  const markPending = (code: string) => {
    if (!pendingSince.has(code)) pendingSince.set(code, Date.now());
  };

  const clearPendingIfIdle = (code: string) => {
    if (!roomTimers.has(code) && !chatTimers.has(code)) pendingSince.delete(code);
  };

  const noteWrite = (code: string) => {
    lastWriteAt.set(code, Date.now());
  };

  const writeRoomNow = (code: string, snapshot: () => PersistedRoom): Promise<void> => {
    return enqueue(code, generationOf(code), () => writeRoom(code, snapshot()))
      .then(() => noteWrite(code))
      .catch((e) => {
        console.error(`Не удалось сохранить комнату ${code}:`, e);
      })
      .finally(() => clearPendingIfIdle(code));
  };

  const writeChatNow = (code: string, chat: () => PersistedRoom['chat']): Promise<void> => {
    const json = JSON.stringify(chat());
    if (json === (lastChat.get(code) ?? '[]')) {
      clearPendingIfIdle(code);
      return Promise.resolve();
    }
    lastChat.set(code, json);
    return enqueue(code, generationOf(code), () => writeJson(chatPath(code), json))
      .then(() => noteWrite(code))
      .catch((e) => {
        console.error(`Не удалось сохранить чат ${code}:`, e);
      })
      .finally(() => clearPendingIfIdle(code));
  };

  /** Немедленная запись отложенных комнаты и чата. */
  async function flushRoom(code: string): Promise<void> {
    const room = roomTimers.get(code);
    const chat = chatTimers.get(code);
    if (!room && !chat) return;
    if (room) {
      if (room.timer) clearTimeout(room.timer);
      if (room.maxAgeTimer) clearTimeout(room.maxAgeTimer);
      roomTimers.delete(code);
    }
    if (chat) {
      if (chat.timer) clearTimeout(chat.timer);
      chatTimers.delete(code);
    }
    await Promise.all([
      ...(room ? [writeRoomNow(code, room.snapshot)] : []),
      ...(chat ? [writeChatNow(code, chat.chat)] : []),
    ]);
    clearPendingIfIdle(code);
  }

  const scheduleRoomDebounce = (code: string, entry: PendingRoomSave) => {
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      if (roomTimers.get(code) !== entry) return;
      if (entry.maxAgeTimer) clearTimeout(entry.maxAgeTimer);
      roomTimers.delete(code);
      void writeRoomNow(code, entry.snapshot);
    }, roomDelay);
  };

  const scheduleRoomMaxAge = (code: string, entry: PendingRoomSave) => {
    if (entry.maxAgeTimer) clearTimeout(entry.maxAgeTimer);
    entry.maxAgeTimer = setTimeout(() => {
      if (roomTimers.get(code) !== entry) return;
      void flushRoom(code);
    }, maxAge);
  };

  const scheduleChatDebounce = (code: string, entry: PendingChatSave) => {
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      if (chatTimers.get(code) !== entry) return;
      chatTimers.delete(code);
      void writeChatNow(code, entry.chat);
    }, chatDelay);
  };

  return {
    async loadAll() {
      await fs.mkdir(dir, { recursive: true });
      const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.json') && !f.endsWith('.chat.json'));
      const rooms: PersistedRoom[] = [];
      for (const file of files) {
        try {
          const raw = await fs.readFile(path.join(dir, file), 'utf8');
          const room = JSON.parse(raw) as PersistedRoom;
          const code = typeof room.code === 'string' && room.code ? room.code : file.replace(/\.json$/, '');
          // Чат до этого среза лежал в файле комнаты: подхватываем отдельный файл, если он есть.
          const chatRaw = await fs.readFile(chatPath(code), 'utf8').catch(() => null);
          if (chatRaw !== null) {
            try {
              room.chat = JSON.parse(chatRaw) as PersistedRoom['chat'];
            } catch (e) {
              console.warn(`Не удалось прочитать чат комнаты ${code}:`, e);
            }
          }
          lastChat.set(code, JSON.stringify(room.chat ?? []));
          rooms.push(room);
        } catch (e) {
          console.warn(`Не удалось прочитать комнату ${file}:`, e);
        }
      }
      return rooms;
    },
    save(code, snapshot, chat) {
      markPending(code);
      const existing = roomTimers.get(code);
      if (existing) {
        existing.snapshot = snapshot;
        scheduleRoomDebounce(code, existing);
      } else {
        const entry: PendingRoomSave = { snapshot };
        roomTimers.set(code, entry);
        scheduleRoomDebounce(code, entry);
        scheduleRoomMaxAge(code, entry);
      }

      if (!chat) return;
      const existingChat = chatTimers.get(code);
      if (existingChat) {
        existingChat.chat = chat;
        scheduleChatDebounce(code, existingChat);
      } else {
        const entry: PendingChatSave = { chat };
        chatTimers.set(code, entry);
        scheduleChatDebounce(code, entry);
      }
    },
    flushRoom,
    remove(code) {
      const room = roomTimers.get(code);
      if (room) {
        if (room.timer) clearTimeout(room.timer);
        if (room.maxAgeTimer) clearTimeout(room.maxAgeTimer);
        roomTimers.delete(code);
      }
      const chat = chatTimers.get(code);
      if (chat) {
        if (chat.timer) clearTimeout(chat.timer);
        chatTimers.delete(code);
      }
      pendingSince.delete(code);
      const generation = generationOf(code) + 1;
      generations.set(code, generation);
      return enqueue(code, generation, async () => {
        lastChat.delete(code);
        lastWriteAt.delete(code);
        await Promise.all([
          fs.unlink(roomPath(code)).catch(() => void 0),
          fs.unlink(chatPath(code)).catch(() => void 0),
        ]);
      });
    },
    async flush() {
      const codes = new Set([...roomTimers.keys(), ...chatTimers.keys()]);
      await Promise.all([...codes].map((code) => flushRoom(code)));
    },
    status() {
      const now = Date.now();
      let oldestPendingMs = 0;
      for (const since of pendingSince.values()) {
        oldestPendingMs = Math.max(oldestPendingMs, now - since);
      }
      let last: number | null = null;
      for (const at of lastWriteAt.values()) {
        last = last === null ? at : Math.max(last, at);
      }
      return {
        pendingRooms: pendingSince.size,
        oldestPendingMs,
        lastWriteAgoMs: last === null ? null : now - last,
        stale: oldestPendingMs > maxAge * 2,
      };
    },
  };
}

export function roomUploadDir(code: string) {
  return path.join(UPLOADS_DIR, code);
}

export function removeRoomUploadDir(code: string) {
  fs.rm(roomUploadDir(code), { recursive: true, force: true }).catch(() => void 0);
}

export async function dirSize(dir: string): Promise<number> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let total = 0;
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += await dirSize(full);
    } else {
      try {
        total += (await fs.stat(full)).size;
      } catch {
        void 0;
      }
    }
  }
  return total;
}
