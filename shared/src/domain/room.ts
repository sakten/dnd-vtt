import type { ChatMessage } from './chat';
import type { Role } from './core';
import type { DiceRollResult } from '../dice';
import type { SpellDef } from './spell';
import type { Scene } from './scene';
import type { LibraryItem } from './token';
import type { ItemDef } from './items';

export interface Player {
  id: string;
  name: string;
  role: Role;
  isConnected: boolean;
  hpCurrent?: number | null;
  hpMax?: number | null;
  classKey?: string | null;
  /** Есть лист персонажа (можно передавать предметы). */
  hasCharacter?: boolean;
  /** Шанс 0–100 показать анимацию d20 при своих атаках и проверках. */
  rollAnimChance?: number;
}

/** Показ анимации броска: значение d20 уходит бросающему игроку. */
export interface RollAnimPayload {
  id: string;
  roll: DiceRollResult;
}

/** Опциональные правила комнаты (DM): по умолчанию всё выключено. */
export interface OptionalRules {
  /** «Окружение»: смежные враги (2+) атакуют цель с преимуществом. */
  surrounded: boolean;
  /** Видимость в тяжёлой мгле/тумане: клеток по прямой (0 — только своя, 1 — 4 соседние). */
  fogSight: number;
}

export interface RoomState {
  code: string;
  name: string;
  scene: Scene;
  library: LibraryItem[];
  players: Player[];
  chat: ChatMessage[];
  controllers: Record<string, string>;
  /** Кастомные заклинания комнаты (R16 срез 5): слитые записи `SpellDef` с ключом `CUSTOM:`. */
  customSpecs: SpellDef[];
  /** Кастомные предметы комнаты (зелья конструктора): записи `ItemDef` с ключом `CUSTOM:`. */
  customItems: ItemDef[];
  /** Режим тестов: все игроки получают права ведущего внутри комнаты. */
  testMode: boolean;
  /** Комната создана автотестами (smoke/e2e): чистка удаляет только помеченные. */
  test?: boolean;
  optionalRules: OptionalRules;
}

/**
 * Клиентский снимок комнаты. Серверные `sheets`/`resources`/`socketId`
 * в него не входят; сейчас совпадает с `RoomState`, но имя фиксирует границу.
 */
export type RoomView = RoomState;
