import { randomUUID } from 'node:crypto';
import {
  DEFAULT_SPEED,
  defaultDeployment,
  defaultFog,
  emptyCombatState,
  statNumber,
  type ChatMessage,
  type LibraryItem,
  type MapInfo,
  type GridSettings,
  type Token,
  type TokenFields,
} from 'shared/domain';
import { controlsToken as controlsTokenRule } from 'shared/rules';
import { normalizeConditions, normalizeTokenFields, normalizeTokenFieldsPatch } from 'shared';
import type { Room } from '../roomTypes';
import { controllerIdOfItem } from './helpers';

/** Зависимости домена сущностей: сохранение комнаты. */
export interface TokenDeps {
  saveSoon(room: Room): void;
}

export function findMap(room: Room, id: string): MapInfo | null {
  return room.scene.maps.find((m) => m.id === id) ?? null;
}

export function findToken(room: Room, mapId: string, id: string): Token | null {
  return findMap(room, mapId)?.tokens.find((t) => t.id === id) ?? null;
}

export function addMap(
  m: TokenDeps,
  room: Room,
  input: { name: string; url: string; width: number; height: number; grid?: GridSettings }
): MapInfo {
  // Сетка новой карты: переданная (авто-выравнивание) или текущий дефолт комнаты.
  const grid = input.grid ? { ...input.grid } : { ...room.scene.grid };
  const map: MapInfo = {
    ...input,
    id: randomUUID(),
    tokens: [],
    zones: [],    walls: [],
    chests: [],
    vision: { los: false, darkness: false },
    lightAreas: [],
    lights: [],
    deployment: defaultDeployment(),
    fog: defaultFog(grid),
    grid,
    combat: emptyCombatState(),
  };
  room.scene.maps.push(map);
  room.scene.activeMapId = map.id;
  m.saveSoon(room);
  return map;
}

export function removeMap(m: TokenDeps, room: Room, id: string) {
  room.scene.maps = room.scene.maps.filter((mm) => mm.id !== id);
  if (room.scene.activeMapId === id) room.scene.activeMapId = room.scene.maps[0]?.id ?? null;
  m.saveSoon(room);
}

export function renameMap(m: TokenDeps, room: Room, id: string, name: string) {
  const map = findMap(room, id);
  if (!map) return;
  map.name = name;
  m.saveSoon(room);
}

export function addLibraryItem(
  m: TokenDeps,
  room: Room,
  input: TokenFields,
  createdBy = ''
): LibraryItem {
  const conditions = normalizeConditions((input as { conditions?: unknown }).conditions);
  const item: LibraryItem = {
    ...normalizeTokenFields(input, 60),
    id: randomUUID(),
    ...(createdBy ? { createdBy } : {}),
    ...(conditions.length ? { conditions } : {}),
  };
  room.library.push(item);
  m.saveSoon(room);
  return item;
}

export function updateLibraryItem(
  m: TokenDeps,
  room: Room,
  id: string,
  patch: Partial<LibraryItem>,
  includeDm: boolean,
  includePlayerToken = false
) {
  const item = room.library.find((i) => i.id === id);
  if (!item) return;
  Object.assign(item, normalizeTokenFieldsPatch(patch, item, { includeDm, includePlayerToken }));
  if (Array.isArray(patch.conditions)) {
    const conditions = normalizeConditions(patch.conditions);
    if (conditions.length) item.conditions = conditions;
    else delete item.conditions;
  }
  m.saveSoon(room);
}

export function removeLibraryItem(m: TokenDeps, room: Room, id: string) {
  room.library = room.library.filter((i) => i.id !== id);
  m.saveSoon(room);
}

/**
 * Обнуляет производные статы токена персонажа: истина — лист/ресурсы (см. `actorStats`).
 * Один инвариант для спавна (`addToken`) и загрузки комнаты (`hydrateRoom`).
 */
export function clearCharacterStats(token: Token): void {
  token.ac = '';
  token.hpMax = '';
  token.hpCurrent = 0;
  token.hpTemp = 0;
  token.speed = DEFAULT_SPEED;
  token.senses = [];
  token.attacks = [];
  token.damageDefenses = [];
  token.initiativeBonus = '';
}

export function addToken(
  m: TokenDeps,
  room: Room,
  mapId: string,
  item: LibraryItem,
  x: number,
  y: number,
  ownerId: string
): Token | null {
  const map = findMap(room, mapId);
  if (!map) return null;
  const fields = normalizeTokenFields(item);
  const character = controllerIdOfItem(room, item.id) !== undefined;
  // У монстра HP полное из максимума; у персонажа статы резолвит actorStats (ниже чистятся).
  const token: Token = {
    ...fields,
    hpCurrent: character ? 0 : statNumber(fields.hpMax),
    hpTemp: 0,
    speed: DEFAULT_SPEED,
    // Восприятие и высота из шаблона библиотеки; у персонажа senses заменит лист.
    senses: fields.senses ?? [],
    elevation: character ? 0 : fields.elevation ?? 0,
    id: randomUUID(),
    libraryItemId: item.id,
    x,
    y,
    w: fields.cells * map.grid.size,
    h: fields.cells * map.grid.size,
    scale: 1,
    rotation: 0,
    z: ++room.nextZ,
    visible: true,
    ownerId,
    lockedBy: null,
    // Персонажи — союзники; всё, что DM вытаскивает из библиотеки (монстры/NPC) — враги.
    faction: fields.isPlayerToken ? 'ally' : 'enemy',
    // Состояния шаблона копируются каждому выставленному токену отдельным набором.
    conditions: normalizeConditions(item.conditions),
    effects: [],
  };
  if (character) clearCharacterStats(token);
  map.tokens.push(token);
  m.saveSoon(room);
  return token;
}

export function characterName(room: Room, mapId: string, playerId: string): string {
  const libId = room.controllers[playerId];
  if (!libId) return '';
  const placed = findMap(room, mapId)?.tokens.find((t) => t.libraryItemId === libId);
  if (placed) return placed.name;
  return room.library.find((i) => i.id === libId)?.name ?? '';
}

export function playerControlsToken(room: Room, mapId: string, playerId: string, token: Token): boolean {
  const currentCharacterId = room.controllers[playerId] ?? null;
  const charName = characterName(room, mapId, playerId);
  // Прямо контролируемые токены этой карты: их цели под Dominate тоже слушаются игрока.
  const map = findMap(room, mapId);
  const controlledTokenIds = new Set<string>();
  if (map) {
    for (const t of map.tokens) {
      if (controlsTokenRule({ selfId: playerId, currentCharacterId, charName, token: t })) {
        controlledTokenIds.add(t.id);
      }
    }
  }
  return controlsTokenRule({
    selfId: playerId,
    currentCharacterId,
    charName,
    token,
    ...(controlledTokenIds.size ? { controlledTokenIds } : {}),
  });
}

export function clearControllersForItem(m: TokenDeps, room: Room, libraryItemId: string): string[] {
  const cleared: string[] = [];
  for (const [pid, lid] of Object.entries(room.controllers)) {
    if (lid === libraryItemId) {
      delete room.controllers[pid];
      cleared.push(pid);
    }
  }
  if (cleared.length) m.saveSoon(room);
  return cleared;
}

export function removeToken(m: TokenDeps, room: Room, mapId: string, id: string) {
  const map = findMap(room, mapId);
  if (!map) return;
  map.tokens = map.tokens.filter((t) => t.id !== id);
  m.saveSoon(room);
}

export function clearLocks(room: Room, playerId: string) {
  for (const map of room.scene.maps) {
    for (const token of map.tokens) {
      if (token.lockedBy === playerId) token.lockedBy = null;
    }
  }
}

/** Обрезка и лимит истории чата комнаты. */
export function addMessage(m: TokenDeps, room: Room, message: ChatMessage) {
  room.chat.push(message);
  if (room.chat.length > 300) room.chat.splice(0, room.chat.length - 300);
  m.saveSoon(room);
}
