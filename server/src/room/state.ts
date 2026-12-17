import type {
  CharacterSheet,
  ChatMessage,
  ChestContents,
  LibraryItem,
  OptionalRules,
  Player,
  PlayerResources,
  Scene,
  SpellDef,
  ItemDef,
} from 'shared/domain';
import type { Room } from '../roomTypes';

/** Игрок в persisted-формате: без socketId/isConnected; clientId — durable-связь браузера. */
export type PersistedRoomPlayer = Pick<Player, 'id' | 'name' | 'role' | 'rollAnimChance'> & {
  clientId?: string | null;
};

/**
 * Формат комнаты на диске. Явный контракт, а не Omit<Room>: runtime-поля
 * (socketId/isConnected, живые ссылки) не могут просочиться в файл случайно.
 */
export interface PersistedRoom {
  code: string;
  name?: string;
  scene: Scene;
  library: LibraryItem[];
  sheets: Record<string, CharacterSheet>;
  chat: ChatMessage[];
  players: PersistedRoomPlayer[];
  nextZ: number;
  resources?: Record<string, PlayerResources>;
  /** Инвентари сундуков по ключу `${mapId}:${chestId}` (в снимок комнаты не входят). */
  chestItems?: Record<string, ChestContents>;
  controllers?: Record<string, string>;
  customSpecs: SpellDef[];
  customItems: ItemDef[];
  testMode: boolean;
  test?: boolean;
  optionalRules: OptionalRules;
}

/** Снимок рантайм-комнаты для записи на диск: глубокий клон, не зависящий от мутаций. */
export function toPersistedRoom(room: Room): PersistedRoom {
  return structuredClone({
    code: room.code,
    name: room.name,
    scene: room.scene,
    library: room.library,
    sheets: room.sheets,
    chat: room.chat,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      role: p.role,
      rollAnimChance: p.rollAnimChance ?? 0,
      clientId: p.clientId ?? null,
    })),
    nextZ: room.nextZ,
    resources: room.resources,
    chestItems: room.chestItems,
    controllers: room.controllers,
    customSpecs: room.customSpecs,
    customItems: room.customItems,
    testMode: room.testMode,
    ...(room.test ? { test: true } : {}),
    optionalRules: room.optionalRules,
  });
}
