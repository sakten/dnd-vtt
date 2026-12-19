import { randomUUID } from 'node:crypto';
import { normalizeSheet } from 'shared';
import {
  gridOfMap,
  snapToGrid,
  type LibraryItem,
  type MapInfo,
  type SummonDef,
  type Token,
} from 'shared/domain';
import {
  bestiaryTokenFields,
  conditionName,
  gridDistanceFeet,
  hasInvocation,
  INVOCATION_PACT_KEYS,
  isBanished,
  tokenCells,
  type SpellStats,
} from 'shared/rules';
import bestiaryData from 'shared/bestiaryData';
import { findSpell } from '../spells';
import { controllerIdOfItem } from '../room/helpers';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { fail } from './errors';
import { syncSurrounded } from './surrounded';

export interface SummonRequest {
  caster: Token;
  mapId: string;
  /** Круг ячейки, которым наложено заклинание. */
  level: number;
  def: SummonDef;
  stats: SpellStats | null;
  /** Точка призыва (клетка рядом с ней), null — рядом с кастером. */
  origin?: { x: number; y: number } | null;
  /** Выбранная форма (Find Familiar): ключ каталога. */
  summonKey?: string;
  /** Ключ заклинания (метка на токене). */
  spellKey?: string;
}

/** Фамильяр (Find Familiar) без Pact of the Chain атаковать не может. */
export function familiarCannotAttack(token: Token | null | undefined): boolean {
  return (
    !!token?.summon &&
    token.summon.spellKey === 'XPHB:Find Familiar' &&
    token.summon.pact !== true
  );
}

/** Проверка формы фамильяра по каталогу: обычная — флаг `familiar`, особая — инвокация. */
export function summonFormIssue(key: string, pactChain: boolean): 'summonNoPact' | 'summonNoForm' | undefined {
  const entry = bestiaryData.entries.find((e) => e.key === key);
  if (!entry) return 'summonNoForm';
  if (entry.pactOfChain === true) return pactChain ? undefined : 'summonNoPact';
  return entry.familiar === true ? undefined : 'summonNoForm';
}

/** Шаблон призыва из каталога (для валидации размера/места). */
export function summonEntry(key: string) {
  return bestiaryData.entries.find((e) => e.key === key);
}

/** Есть ли рядом с точкой свободное место под токен шаблона (проверка до траты ячейки). */
export function hasFreeSummonSpot(
  room: Room,
  mapId: string,
  cells: number,
  center: { x: number; y: number }
): boolean {
  const map = room.scene.maps.find((m) => m.id === mapId);
  if (!map) return false;
  // Изгнанные (Banishment) клеток не занимают.
  const occupied = new Set(
    map.tokens.filter((t) => !isBanished(t)).flatMap((token) => tokenCells(token, map.grid))
  );
  return freeSpots(map, cells, center, occupied, 1).length > 0;
}

/** Игрок, управляющий токеном-кастером (по контроллеру персонажа). */
function controllerPlayerId(room: Room, caster: Token): string | undefined {
  for (const [playerId, libraryItemId] of Object.entries(room.controllers)) {
    if (libraryItemId === caster.libraryItemId) return playerId;
  }
  return undefined;
}

/** Pact of the Chain выбран в листе кастера. */
function hasPactChain(room: Room, caster: Token): boolean {
  const playerId = controllerPlayerId(room, caster);
  const sheet = playerId ? room.sheets[playerId] : undefined;
  return !!sheet && hasInvocation(sheet, INVOCATION_PACT_KEYS.chain);
}

/** Свободные клетки для призыва: спираль от точки, проверка границ и занятости. */
function freeSpots(
  map: MapInfo,
  cells: number,
  center: { x: number; y: number },
  occupied: Set<string>,
  count: number
): { x: number; y: number }[] {
  const grid = map.grid;
  const size = gridOfMap(map).size;
  const cols = Math.max(1, Math.floor(map.width / size));
  const rows = Math.max(1, Math.floor(map.height / size));
  const cx = snapToGrid(center.x, grid.offsetX, size, cells);
  const cy = snapToGrid(center.y, grid.offsetY, size, cells);
  const col0 = Math.round((cx - grid.offsetX) / size - cells / 2);
  const row0 = Math.round((cy - grid.offsetY) / size - cells / 2);
  const out: { x: number; y: number }[] = [];
  for (let ring = 0; ring <= 2 && out.length < count; ring++) {
    for (let dx = -ring; dx <= ring && out.length < count; dx++) {
      for (let dy = -ring; dy <= ring && out.length < count; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const col = col0 + dx;
        const row = row0 + dy;
        if (col < 0 || row < 0 || col + cells > cols || row + cells > rows) continue;
        const keys: string[] = [];
        let free = true;
        for (let x = col; x < col + cells && free; x++) {
          for (let y = row; y < row + cells; y++) {
            const key = `${x},${y}`;
            if (occupied.has(key)) {
              free = false;
              break;
            }
            keys.push(key);
          }
        }
        if (!free) continue;
        for (const key of keys) occupied.add(key);
        out.push({ x: grid.offsetX + (col + cells / 2) * size, y: grid.offsetY + (row + cells / 2) * size });
      }
    }
  }
  return out;
}

/** Идентификаторы токенов кастера: он сам и его двойники-персонажи на других картах. */
export function summonSourceIds(room: Room, caster: Token): Set<string> {
  const ids = new Set<string>([caster.id]);
  // Двойники — только у персонажа игрока (один libraryItemId на нескольких картах).
  // Два одинаковых монстра из библиотеки — разные существа со своей концентрацией.
  if (caster.libraryItemId && controllerPlayerId(room, caster)) {
    for (const map of room.scene.maps) {
      for (const token of map.tokens) {
        if (token.libraryItemId === caster.libraryItemId) ids.add(token.id);
      }
    }
  }
  return ids;
}

/** Ключ эффекта «смотреть глазами фамильяра» (Find Familiar). */
export const FAMILIAR_SENSES_KEY = 'XPHB:Find Familiar:senses';

/** Сенсы формы бестиария: у старых призывов их нет — досыпаем по ключу формы/имени. */
function summonSenses(token: Token): void {
  if (token.senses.length) return;
  const formKey = token.summon?.formKey;
  const entry =
    (formKey ? bestiaryData.entries.find((e) => e.key === formKey) : undefined) ??
    bestiaryData.entries.find((e) => e.name === token.name && (e.familiar || e.pactOfChain));
  if (entry?.senses.length) token.senses = [...entry.senses];
}

/**
 * Бонусное действие Find Familiar: смотреть глазами фамильяра до начала
 * следующего хода (XPHB 2024). Своё восприятие сохраняется, обзор дополняется.
 * Повторное использование снимает эффект без траты действия.
 */
export function toggleFamiliarSenses(ctx: ConnCtx, room: Room, mapId: string, caster: Token): void {
  const map = ctx.manager.findMap(room, mapId);
  if (!map) return;
  const active = caster.effects.filter((e) => e.viewFrom && e.sourceKey === FAMILIAR_SENSES_KEY);
  if (active.length) {
    for (const effect of active) ctx.manager.removeEffect(room, caster, effect.id);
    ctx.emitToken(room, 'token:update', mapId, caster);
    ctx.syncCombat(room, mapId);
    ctx.systemMessage(room, { code: 'automation.familiarSensesEnd', params: { name: caster.name } });
    return;
  }
  const sourceIds = summonSourceIds(room, caster);
  const familiar = map.tokens.find(
    (t) => t.summon?.spellKey === 'XPHB:Find Familiar' && sourceIds.has(t.summon.casterTokenId)
  );
  if (!familiar) {
    fail(ctx, 'noFamiliar');
    return;
  }
  const grid = gridOfMap(map, room.scene.grid);
  const feet = gridDistanceFeet(caster, familiar, grid.size);
  if (feet > 100) {
    fail(ctx, 'familiarTooFar', { feet: Math.round(feet) });
    return;
  }
  const combat = ctx.manager.combatOf(room, mapId);
  const isActive = !combat?.active || ctx.manager.isActiveToken(room, mapId, caster.id);
  if (combat?.active && !isActive && !ctx.isDm()) {
    fail(ctx, 'notYourTurn');
    return;
  }
  if (!ctx.manager.spendSlot(room, mapId, caster, 'bonus')) {
    fail(ctx, 'noActions');
    return;
  }
  summonSenses(familiar);
  ctx.emitToken(room, 'token:update', mapId, familiar);
  ctx.manager.applyEffect(room, caster, {
    id: randomUUID(),
    name: 'Чувства фамильяра',
    sourceKey: FAMILIAR_SENSES_KEY,
    sourceId: caster.id,
    duration: { type: 'endOfTurn', of: 'source' },
    modifiers: [],
    viewFrom: familiar.id,
  });
  ctx.emitToken(room, 'token:update', mapId, caster);
  ctx.syncCombat(room, mapId);
  ctx.systemMessage(room, {
    code: 'automation.familiarSenses',
    params: { name: caster.name, target: familiar.name },
  });
}

/** Снимает «обзор через токен» со всех, кто на него смотрел (токен удаляется). */
export function clearViewsOfToken(ctx: ConnCtx, room: Room, tokenId: string): void {
  for (const map of room.scene.maps) {
    for (const token of map.tokens) {
      const views = token.effects.filter((e) => e.viewFrom === tokenId);
      if (!views.length) continue;
      for (const effect of views) ctx.manager.removeEffect(room, token, effect.id);
      ctx.emitToken(room, 'token:update', map.id, token);
    }
  }
}

/** Убирает один призыв: эффекты, токен, запись в бою, рассылка. */
export function removeSummonToken(ctx: ConnCtx, room: Room, mapId: string, token: Token): void {
  // Если кто-то смотрел глазами этого призыва — вернуть обычное зрение.
  clearViewsOfToken(ctx, room, token.id);
  for (const effect of [...token.effects]) ctx.manager.removeEffect(room, token, effect.id);
  ctx.manager.removeToken(room, mapId, token.id);
  ctx.broadcastAll('token:remove', { mapId, id: token.id });
  if (ctx.manager.combatOf(room, mapId)?.active) {
    ctx.manager.removeTokenFromCombat(room, mapId, token.id);
    ctx.syncCombat(room, mapId);
  }
  syncSurrounded(ctx, room, mapId);
}

/** Снимает призывы кастеров (смерть/удаление кастера). */
export function removeSummonsOf(ctx: ConnCtx, room: Room, casterTokenIds: Set<string>): number {
  let removed = 0;
  for (const map of room.scene.maps) {
    const doomed = map.tokens.filter((token) => token.summon && casterTokenIds.has(token.summon.casterTokenId));
    for (const token of doomed) {
      removeSummonToken(ctx, room, map.id, token);
      removed += 1;
    }
  }
  return removed;
}

/**
 * Сбрасывает только концентрационные призывы (Summon-*): фамильяр/скакун
 * не зависят от концентрации и остаются при касте другого заклинания.
 */
export function removeConcSummonsOf(ctx: ConnCtx, room: Room, casterTokenIds: Set<string>): number {
  let removed = 0;
  for (const map of room.scene.maps) {
    const doomed = map.tokens.filter((token) => {
      const key = token.summon?.spellKey;
      return (
        !!token.summon &&
        casterTokenIds.has(token.summon.casterTokenId) &&
        !!key &&
        findSpell(key, room)?.concentration === true
      );
    });
    for (const token of doomed) {
      removeSummonToken(ctx, room, map.id, token);
      removed += 1;
    }
  }
  return removed;
}

/** Гибель призыва-предмета (Staff of the Python): предмет-источник уничтожается. */
function destroySummonItem(ctx: ConnCtx, room: Room, casterTokenId: string, itemId: string): void {
  for (const map of room.scene.maps) {
    const caster = map.tokens.find((t) => t.id === casterTokenId);
    if (!caster) continue;
    const summonedKey = `item:${itemId}:summoned`;
    for (const effect of [...caster.effects]) {
      if (effect.sourceKey === summonedKey) ctx.manager.removeEffect(room, caster, effect.id);
    }
    ctx.emitToken(room, 'token:update', map.id, caster);
  }
  for (const [playerId, sheet] of Object.entries(room.sheets)) {
    if (!sheet.inventory?.some((entry) => entry.id === itemId)) continue;
    const inventory = sheet.inventory.filter((entry) => entry.id !== itemId);
    const updated = normalizeSheet({ ...sheet, inventory }, { customItems: room.customItems });
    room.sheets[playerId] = updated;
    ctx.emitTo(room, playerId, 'sheet:update', { sheet: updated });
  }
}

/** Призыв пал в бою: токен исчезает (эффекты/инициатива чистятся в `removeSummonToken`). */
export function checkSummonDeath(ctx: ConnCtx, room: Room, mapId: string, token: Token): void {
  if (!token.summon || token.hpCurrent > 0) return;
  const info = token.summon;
  removeSummonToken(ctx, room, mapId, token);
  if (info.itemId) destroySummonItem(ctx, room, info.casterTokenId, info.itemId);
}

/**
 * Способность монстра: призыв одного существа из библиотеки комнаты.
 * Токен независимый (без метки `summon`): остаётся при смерти/удалении призывателя,
 * не исчезает при 0 HP; в бою получает свою инициативу.
 */
function runLibrarySummon(
  ctx: ConnCtx,
  room: Room,
  map: MapInfo,
  request: SummonRequest
): Token[] {
  const itemId = request.def.libraryItemId;
  if (!itemId) return [];
  const item = room.library.find((i) => i.id === itemId);
  if (!item || item.isPlayerToken || controllerIdOfItem(room, item.id) !== undefined) return [];
  const occupied = new Set(
    map.tokens.filter((t) => !isBanished(t)).flatMap((token) => tokenCells(token, map.grid))
  );
  const center = request.origin ?? { x: request.caster.x, y: request.caster.y };
  const cells = Math.max(1, item.cells ?? 1);
  const spot = freeSpots(map, cells, center, occupied, 1)[0];
  if (!spot) return [];
  const playerId = controllerPlayerId(room, request.caster);
  const ownerName = playerId
    ? ctx.manager.characterName(room, request.mapId, playerId)
    : request.caster.owner;
  const spawnItem: LibraryItem = { ...item, owner: ownerName || '', isPlayerToken: false };
  const token = ctx.manager.addToken(room, request.mapId, spawnItem, spot.x, spot.y, playerId ?? '');
  if (!token) return [];
  token.faction = request.caster.faction;
  ctx.emitToken(room, 'token:add', request.mapId, token);
  const combat = ctx.manager.combatOf(room, request.mapId);
  if (combat?.active) {
    ctx.manager.addTokenToCombat(room, request.mapId, token);
    ctx.syncCombat(room, request.mapId);
  }
  syncSurrounded(ctx, room, request.mapId);
  return [token];
}

/**
 * Спавн призыва: шаблон каталога + скейл круга/кастера, владелец-контролёр,
 * в бою — запись сразу после кастера (Summon-*) или по своей инициативе (фамильяр).
 */
export function runSummon(ctx: ConnCtx, request: SummonRequest): Token[] {
  const room = ctx.getRoom();
  if (!room) return [];
  const map = ctx.manager.findMap(room, request.mapId);
  if (!map) return [];
  if (request.def.libraryItemId) return runLibrarySummon(ctx, room, map, request);
  const key = request.summonKey ?? request.def.creature;
  const entry = key ? bestiaryData.entries.find((e) => e.key === key) : undefined;
  if (!entry) return [];
  // Особые формы Pact of the Chain — только с выбранной инвокацией (Find Familiar).
  const pactChain = hasPactChain(room, request.caster);
  if (request.def.choices && summonFormIssue(entry.key, pactChain)) return [];

  const fields = bestiaryTokenFields(entry, {
    slotLevel: request.level,
    ...(request.stats ? { spellAttackBonus: request.stats.attack } : {}),
    ...(request.def.profile ? { profile: request.def.profile } : {}),
  });
  const playerId = controllerPlayerId(room, request.caster);
  const ownerName = playerId ? ctx.manager.characterName(room, request.mapId, playerId) : request.caster.owner;

  // Повторный призыв тем же заклинанием заменяет прежнего (фамильяр — не больше одного).
  if (request.spellKey) {
    const sourceIds = summonSourceIds(room, request.caster);
    for (const map of room.scene.maps) {
      const old = map.tokens.filter(
        (token) =>
          token.summon &&
          sourceIds.has(token.summon.casterTokenId) &&
          token.summon.spellKey === request.spellKey
      );
      for (const token of old) removeSummonToken(ctx, room, map.id, token);
    }
  }

  // Изгнанные (Banishment) клеток не занимают — призыв может встать на их место.
  const occupied = new Set(
    map.tokens.filter((t) => !isBanished(t)).flatMap((token) => tokenCells(token, map.grid))
  );
  const center = request.origin ?? { x: request.caster.x, y: request.caster.y };
  const spots = freeSpots(map, fields.cells, center, occupied, Math.max(1, request.def.count ?? 1));
  const spawned: Token[] = [];
  for (const spot of spots) {
    const item: LibraryItem = { id: randomUUID(), ...fields, owner: ownerName || '' };
    const token = ctx.manager.addToken(room, request.mapId, item, spot.x, spot.y, playerId ?? '');
    if (!token) continue;
    token.summon = {
      casterTokenId: request.caster.id,
      ...(request.spellKey ? { spellKey: request.spellKey } : {}),
      ...(entry.key ? { formKey: entry.key } : {}),
      ...(pactChain && entry.pactOfChain === true ? { pact: true } : {}),
    };
    // Сенсы формы (фамильяр: «получает преимущества особых чувств»).
  token.senses = [...entry.senses];
  // Летающая форма фамильяра: состояние «Полёт» (маршрут сквозь существ и сложную местность).
  if (request.spellKey === 'XPHB:Find Familiar' && entry.fly) {
    token.conditions.push({ key: 'flying', name: conditionName('flying'), rounds: null });
  }
  // Призыв на стороне кастера (герой → ally), иначе свои бьют по нему «по возможности».
  token.faction = request.caster.faction;
    spawned.push(token);
  }
  if (!spawned.length) return [];

  const combat = ctx.manager.combatOf(room, request.mapId);
  for (const token of spawned) {
    ctx.emitToken(room, 'token:add', request.mapId, token);
    if (!combat?.active) continue;
    if (request.def.initiative === 'afterCaster') {
      ctx.manager.addTokenToCombatAfter(room, request.mapId, token, request.caster.id);
    } else {
      ctx.manager.addTokenToCombat(room, request.mapId, token);
    }
  }
  if (combat?.active) ctx.syncCombat(room, request.mapId);
  // Новый токен меняет окружение на карте — пересчитываем авто-состояния.
  syncSurrounded(ctx, room, request.mapId);
  return spawned;
}
