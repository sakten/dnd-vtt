import {
  gridOfMap,
  type CharacterSheet,
  type GridSettings,
  type MapInfo,
  type Token,
} from 'shared/domain';
import { gridDistanceFeet } from 'shared/rules';
import type { Room } from '../roomTypes';

/** id игрока-контролёра токена (персонажа/призыва). */
export function controllerIdOfToken(room: Room, token: Token): string | undefined {
  return Object.keys(room.controllers).find((pid) => room.controllers[pid] === token.libraryItemId);
}

/** Контролёр токена и его лист персонажа (если есть). */
export function sheetOfToken(room: Room, token: Token): { controllerId?: string; sheet?: CharacterSheet } {
  const controllerId = controllerIdOfToken(room, token);
  return { controllerId, sheet: controllerId ? room.sheets[controllerId] : undefined };
}

/** Размер клетки карты в футах (дефолт 50). */
export function gridSizeOfMap(map: MapInfo): number {
  return gridOfMap(map).size;
}

/** Сетка карты, на которой лежит токен; без карты — дефолт комнаты, затем 50. */
export function gridOfToken(room: Room, token: Token): GridSettings {
  const map = room.scene.maps.find((m) => m.tokens.some((t) => t.id === token.id));
  return gridOfMap(map, room.scene.grid);
}

/** Размер клетки карты, на которой лежит токен (дефолт комнаты/50). */
export function gridSizeOfToken(room: Room, token: Token): number {
  return gridOfToken(room, token).size;
}

/** Токены в пределах N футов друг от друга по сетке их карты. */
export function withinFeet(room: Room, a: Token, b: Token, feet: number): boolean {
  return gridDistanceFeet(a, b, gridSizeOfToken(room, a)) <= feet;
}

/** id игрока-контролёра предмета библиотеки. */
export function controllerIdOfItem(room: Room, libraryItemId: string): string | undefined {
  return Object.keys(room.controllers).find((pid) => room.controllers[pid] === libraryItemId);
}

/** Есть ли у игрока ресурс в нужном количестве. */
export function hasResourceFor(room: Room, playerId: string, key: string, amount = 1): boolean {
  const item = room.resources[playerId]?.resources.find((r) => r.key === key);
  return !!item && item.current >= amount;
}

/** Токен по id (линейный поиск по картам). */
export function findTokenById(room: Room, id: string): Token | null {
  for (const map of room.scene.maps) {
    const token = map.tokens.find((t) => t.id === id);
    if (token) return token;
  }
  return null;
}

/** Источник Dominate у токена (для траты его реакции); null — токен не под контролем. */
export function dominationSourceOf(room: Room, token: Token): Token | null {
  const sourceId = token.effects.find((e) => e.dominates && e.sourceId)?.sourceId;
  return sourceId ? findTokenById(room, sourceId) : null;
}

/** Все токены, привязанные к предмету библиотеки (персонаж/призыв), на всех картах. */
export function tokensOfLibraryItem(room: Room, libraryItemId: string): { mapId: string; token: Token }[] {
  const out: { mapId: string; token: Token }[] = [];
  for (const map of room.scene.maps) {
    for (const token of map.tokens) {
      if (token.libraryItemId === libraryItemId) out.push({ mapId: map.id, token });
    }
  }
  return out;
}

/** Токен и id карты, на которой он лежит. */
export function locateToken(room: Room, id: string): { mapId: string; token: Token } | null {
  for (const map of room.scene.maps) {
    const token = map.tokens.find((t) => t.id === id);
    if (token) return { mapId: map.id, token };
  }
  return null;
}
