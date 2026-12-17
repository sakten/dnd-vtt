import type { CharacterSheet, ChestContents, Player, PlayerResources, RoomState } from 'shared/domain';

export interface RoomPlayer extends Player {
  socketId: string | null;
  /** Локальный id браузера, которым входили в этот аккаунт (для перехвата своей же сессии). */
  clientId?: string | null;
}

/**
 * Рантайм-комната: базовый контракт `RoomState` + серверные поля.
 * Поля `RoomState` не перечисляются повторно — новое поле состояния
 * автоматически появляется в комнате, наружу маппится только `players`.
 */
export interface Room extends Omit<RoomState, 'players'> {
  players: RoomPlayer[];
  sheets: Record<string, CharacterSheet>;
  nextZ: number;
  resources: Record<string, PlayerResources>;
  /** Инвентари сундуков (ключ `${mapId}:${chestId}`), только на сервере и на диске. */
  chestItems: Record<string, ChestContents>;
}


