import { type CharacterSheet } from 'shared/domain';
import {
  effectiveAbilities,
  effectiveCharacterMaxHp,
  emptyResources,
  mergeSheetDraft,
  sheetMods,
  syncResources,
} from 'shared/rules';
import { isRecord, normalizeSheet } from 'shared';
import type { Room } from '../roomTypes';
import { isRealDm } from '../room/roles';
import type { ConnCtx } from './context';
import { fail } from './errors';
import { syncFeatureEffects } from './features';
import { rejectIfReaction } from './guards';
import { syncItemEffects } from './itemEffects';
import { playerScope } from './scope';

/**
 * Сохранить нормализованный лист персонажа: имя, ресурсы, эффекты предметов/черт.
 * Возвращает изменённых персонажей (для рассылки токенов); события листа шлют вызывающие.
 */
export function saveCharacterSheet(
  ctx: ConnCtx,
  room: Room,
  playerId: string,
  normalized: CharacterSheet
): ReturnType<ConnCtx['manager']['characterTokens']> {
  const previous = room.sheets[playerId];
  room.sheets[playerId] = normalized;
  // Имя персонажа из листа — в имя игрока в списке комнаты.
  const charName = normalized.name.trim();
  const selfPlayer = room.players.find((p) => p.id === playerId);
  if (selfPlayer && charName && selfPlayer.name !== charName) {
    selfPlayer.name = charName.slice(0, 30);
  }
  const mode = ctx.classIdentity(previous?.classes) === ctx.classIdentity(normalized.classes) ? 'soft' : 'full';
  const prevRes = room.resources[playerId];
  const synced = syncResources(
    prevRes ?? emptyResources(),
    normalized.classes,
    sheetMods(effectiveAbilities(normalized)),
    mode,
    normalized.choices,
    normalized.race,
    normalized.inventory,
    room.customItems
  );
  const hpMax = effectiveCharacterMaxHp(normalized);
  synced.hp = {
    ...synced.hp,
    max: hpMax,
    current: prevRes ? synced.hp.current : hpMax,
  };
  room.resources[playerId] = synced;
  // Сначала учитываем уже висящие maxHp-эффекты (Aid и т.п.), затем
  // добавляем/снимаем фичевые эффекты: иначе их бонус посчитается дважды.
  ctx.manager.syncCharacterMaxHp(room, playerId);
  const changed = ctx.manager.characterTokens(room, playerId);
  for (const c of changed) {
    syncFeatureEffects(ctx, room, c.mapId, c.token, normalized.classes, normalized.choices, normalized.race);
    syncItemEffects(ctx, room, c.mapId, c.token, normalized.inventory);
  }
  ctx.manager.syncCharacterMaxHp(room, playerId);
  return changed;
}

export function registerSheetHandlers(ctx: ConnCtx) {
  const { socket, emitChanged } = ctx;

  /** Общая часть сохранения листа: имя, ресурсы, эффекты, рассылка. */
  const applySheet = (room: Room, playerId: string, normalized: CharacterSheet) => {
    const changed = saveCharacterSheet(ctx, room, playerId, normalized);
    socket.emit('sheet:update', { sheet: normalized });
    ctx.emitResources(room, playerId);
    emitChanged(room, changed);
    ctx.notifyPlayers(room);
  };

  ctx.on('sheet:update', (sheet) => {
    const scope = playerScope(ctx);
    if (!scope) return;
    if (rejectIfReaction(ctx, true)) return;
    const { room, playerId } = scope;
    if (!isRecord(sheet)) return;
    applySheet(room, playerId, normalizeSheet(sheet, { customItems: room.customItems }));
  });

  ctx.on('sheet:patch', (payload) => {
    const scope = playerScope(ctx);
    if (!scope) return;
    if (rejectIfReaction(ctx, true)) return;
    const { room, playerId } = scope;
    if (!isRecord(payload) || !isRecord(payload.sheet) || !isRecord(payload.base)) return;
    const customItems = { customItems: room.customItems };
    const current = room.sheets[playerId] ?? normalizeSheet({}, customItems);
    applySheet(
      room,
      playerId,
      mergeSheetDraft(
        current,
        payload.base as Partial<CharacterSheet>,
        payload.sheet as Partial<CharacterSheet>,
        customItems
      )
    );
  });

  // DM read-only: лист игрока по выставленному на карте токену. Привязка идёт
  // через room.controllers (libraryItemId → playerId), а не через клиентский id.
  ctx.on('sheet:get', ({ mapId, tokenId }, cb) => {
    const room = ctx.getRoom();
    if (!room || !isRealDm(room, ctx.playerId) || typeof mapId !== 'string' || typeof tokenId !== 'string') {
      cb({ sheet: null });
      return;
    }
    const token = ctx.manager.findToken(room, mapId, tokenId);
    const playerId = token?.libraryItemId
      ? Object.keys(room.controllers).find((id) => room.controllers[id] === token.libraryItemId)
      : undefined;
    const sheet = playerId ? room.sheets[playerId] : undefined;
    cb({
      sheet: sheet ?? null,
      ...(playerId ? { playerId } : {}),
      ...(playerId ? { playerName: room.players.find((p) => p.id === playerId)?.name } : {}),
    });
  });

  // DM берёт управление офлайн-игроком: только реальный DM и только пока игрок
  // без сокета. Действия дальше резолвят его лист/ресурсы через scopedToken.
  ctx.on('player:actAs', ({ mapId, tokenId }, cb) => {
    const room = ctx.getRoom();
    if (!room || !isRealDm(room, ctx.playerId)) {
      fail(ctx, 'dmOnly');
      cb({ error: { code: 'dmOnly' } });
      return;
    }
    if (typeof mapId !== 'string' || typeof tokenId !== 'string') {
      cb({ error: { code: 'tokenNotFound' } });
      return;
    }
    const token = ctx.manager.findToken(room, mapId, tokenId);
    if (!token?.libraryItemId) {
      fail(ctx, 'tokenNotFound');
      cb({ error: { code: 'tokenNotFound' } });
      return;
    }
    const playerId = Object.keys(room.controllers).find((id) => room.controllers[id] === token.libraryItemId);
    const player = playerId ? room.players.find((p) => p.id === playerId) : undefined;
    const sheet = playerId ? room.sheets[playerId] : undefined;
    if (!playerId || !player || !sheet) {
      fail(ctx, 'sheetNotFound');
      cb({ error: { code: 'sheetNotFound' } });
      return;
    }
    if (player.socketId || player.isConnected === true) {
      fail(ctx, 'playerOnline');
      cb({ error: { code: 'playerOnline' } });
      return;
    }
    ctx.actingPlayerId = playerId;
    cb({
      ok: true,
      playerId,
      playerName: player.name,
      libraryItemId: token.libraryItemId,
      sheet,
      resources: room.resources[playerId] ?? emptyResources(),
    });
  });

  ctx.on('player:actAsStop', (cb) => {
    ctx.actingPlayerId = null;
    cb({ ok: true });
  });
}
