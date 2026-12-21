import { normalizeInventory } from 'shared';
import { effectiveAbilities, sheetMods, syncResources, syncTokenItemResources } from 'shared/rules';
import { importCustomItem } from '../customItems';
import { importCustomSpell } from '../customSpells';
import { tokensOfLibraryItem } from '../room/helpers';
import type { Room } from '../roomTypes';
import { findSpellDef } from '../spells';
import type { ConnCtx } from './context';
import { asString } from './decode';
import { fail } from './errors';
import { syncItemEffects } from './itemEffects';

/** Лимит JSON кастомного спелла: запись канона ~2–4 КБ, с запасом на патчи. */
const MAX_CUSTOM_JSON = 100_000;

/** Пересобрать скрытые эффекты и авто-ресурсы надетых предметов после правки/удаления кастомных записей. */
function resyncCustomItems(ctx: ConnCtx, room: Room): void {
  for (const [playerId, sheet] of Object.entries(room.sheets)) {
    const libraryItemId = room.controllers[playerId];
    if (libraryItemId) {
      const tokens = tokensOfLibraryItem(room, libraryItemId);
      for (const { mapId, token } of tokens) {
        syncItemEffects(ctx, room, mapId, token, sheet.inventory);
      }
      if (tokens.length) ctx.emitChanged(room, tokens);
    }
    const prev = room.resources[playerId];
    if (prev) {
      room.resources[playerId] = syncResources(
        prev,
        sheet.classes,
        sheetMods(effectiveAbilities(sheet)),
        'soft',
        sheet.choices,
        sheet.race,
        sheet.inventory,
        room.customItems
      );
      ctx.emitResources(room, playerId);
    }
  }
  for (const map of room.scene.maps) {
    for (const token of map.tokens) {
      if (!token.inventory?.length) continue;
      const normalized = normalizeInventory(token.inventory, { customItems: room.customItems });
      if (normalized.length) token.inventory = normalized;
      else delete token.inventory;
      syncTokenItemResources(token, room.customItems);
      syncItemEffects(ctx, room, map.id, token, token.inventory);
      ctx.emitChanged(room, [{ mapId: map.id, token }]);
    }
  }
}

/**
 * Кастомные заклинания комнаты (R16 срез 5): импорт — только DM, запись в
 * `room.customSpecs` (полная слитая `SpellDef`), рассылка всем — по ним кастуют
 * и игроки. Ошибка импорта — `chat:error` (`customInvalid`), без записи.
 */
export function registerCustomHandlers(ctx: ConnCtx) {
  ctx.on('custom:import', ({ json }) => {
    const room = ctx.dmRoom();
    if (!room) return;
    const text = asString(json, MAX_CUSTOM_JSON);
    if (!text) {
      fail(ctx, 'customInvalid');
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      fail(ctx, 'customInvalid');
      return;
    }
    let record;
    try {
      record = importCustomSpell(raw, (key) => findSpellDef(room, key));
    } catch {
      fail(ctx, 'customInvalid');
      return;
    }
    room.customSpecs = [...room.customSpecs.filter((s) => s.key !== record.key), record];
    ctx.manager.saveSoon(room);
    ctx.broadcastAll('room:customSpecs', room.customSpecs);
  });

  ctx.on('custom:remove', (key) => {
    const room = ctx.dmRoom();
    const spellKey = asString(key, 120);
    if (!room || !spellKey) return;
    const next = room.customSpecs.filter((s) => s.key !== spellKey);
    if (next.length === room.customSpecs.length) return;
    room.customSpecs = next;
    ctx.manager.saveSoon(room);
    ctx.broadcastAll('room:customSpecs', room.customSpecs);
  });

  // Кастомные предметы комнаты (зелья конструктора): импорт/удаление — только DM.
  ctx.on('customItem:import', ({ json }) => {
    const room = ctx.dmRoom();
    if (!room) return;
    const text = asString(json, MAX_CUSTOM_JSON);
    if (!text) {
      fail(ctx, 'customInvalid');
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      fail(ctx, 'customInvalid');
      return;
    }
    let record;
    try {
      record = importCustomItem(raw);
    } catch {
      fail(ctx, 'customInvalid');
      return;
    }
    room.customItems = [...room.customItems.filter((item) => item.key !== record.key), record];
    resyncCustomItems(ctx, room);
    ctx.manager.saveSoon(room);
    ctx.broadcastAll('room:customItems', room.customItems);
  });

  ctx.on('customItem:remove', (key) => {
    const room = ctx.dmRoom();
    const itemKey = asString(key, 120);
    if (!room || !itemKey) return;
    const next = room.customItems.filter((item) => item.key !== itemKey);
    if (next.length === room.customItems.length) return;
    room.customItems = next;
    resyncCustomItems(ctx, room);
    ctx.manager.saveSoon(room);
    ctx.broadcastAll('room:customItems', room.customItems);
  });
}
