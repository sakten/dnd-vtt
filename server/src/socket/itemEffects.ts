import type { InventoryItem, Token } from 'shared/domain';
import { equippedItemEffects, itemEffectOwner } from 'shared/rules';
import type { Room } from '../roomTypes';
import { tokensOfLibraryItem } from '../room/helpers';
import type { ConnCtx } from './context';
import { applyEffectTo } from './effectsApply';

/** Старые sourceKey активных эффектов (до унификации `item:<id>:<actionId>`) — чистка сохранённых комнат. */
const LEGACY_ACTION_PREFIXES = ['item-invis:', 'item-invuln:'];

/** Снимает с токена скрытые эффекты надетых предметов, которых больше нет в инвентаре. */
function pruneItemEffects(
  ctx: ConnCtx,
  room: Room,
  token: Token,
  inventory: readonly InventoryItem[] | undefined
): void {
  const desired = new Set(equippedItemEffects(inventory, room.customItems).map((spec) => spec.sourceKey));
  const equippedIds = new Set((inventory ?? []).filter((item) => item.equipped).map((item) => item.id));
  for (const effect of [...token.effects]) {
    const key = effect.sourceKey;
    if (!key || desired.has(key)) continue;
    if (key.startsWith('item:')) {
      const owner = itemEffectOwner(key);
      // Пассивный эффект без совпадения устарел (список эффектов изменился);
      // эффект активного действия живёт, пока предмет надет.
      if (!owner || owner.passive || !equippedIds.has(owner.itemId)) {
        ctx.manager.removeEffect(room, token, effect.id);
      }
      continue;
    }
    const legacyPrefix = LEGACY_ACTION_PREFIXES.find((prefix) => key.startsWith(prefix));
    if (legacyPrefix && !equippedIds.has(key.slice(legacyPrefix.length))) {
      ctx.manager.removeEffect(room, token, effect.id);
    }
  }
}

/** Прописывает токену скрытые эффекты надетых предметов инвентаря (идемпотентно). */
export function syncItemEffects(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  token: Token,
  inventory: readonly InventoryItem[] | undefined
): void {
  pruneItemEffects(ctx, room, token, inventory);
  for (const { sourceKey, effectDef } of equippedItemEffects(inventory, room.customItems)) {
    applyEffectTo(ctx, room, {
      sourceKey,
      sourceId: sourceKey,
      mapId,
      effectDef,
      target: token,
    });
  }
}

/** Пересобирает эффекты предметов у всех токенов персонажа (при смене листа/привязки). */
export function syncItemEffectsForItem(
  ctx: ConnCtx,
  room: Room,
  libraryItemId: string,
  inventory: readonly InventoryItem[] | undefined
): void {
  const tokens = tokensOfLibraryItem(room, libraryItemId);
  for (const { mapId, token } of tokens) syncItemEffects(ctx, room, mapId, token, inventory);
  ctx.emitChanged(room, tokens);
}
