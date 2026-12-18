import type { InventoryItem, Token } from 'shared/domain';
import { equippedItemEffects } from 'shared/rules';
import type { Room } from '../roomTypes';
import { tokensOfLibraryItem } from '../room/helpers';
import type { ConnCtx } from './context';
import { applyEffectTo } from './effectsApply';

const ITEM_PREFIX = 'item:';

/** Снимает с токена скрытые эффекты надетых предметов, которых больше нет в инвентаре. */
function pruneItemEffects(
  ctx: ConnCtx,
  room: Room,
  token: Token,
  inventory: readonly InventoryItem[] | undefined
): void {
  const desired = new Set(equippedItemEffects(inventory).map((spec) => spec.sourceKey));
  const equippedIds = new Set((inventory ?? []).filter((item) => item.equipped).map((item) => item.id));
  const dynamicPrefixes = ['item-invis:', 'item-invuln:'];
  for (const effect of [...token.effects]) {
    const key = effect.sourceKey;
    if (!key) continue;
    if (key.startsWith(ITEM_PREFIX) && !desired.has(key)) {
      ctx.manager.removeEffect(room, token, effect.id);
    } else if (
      dynamicPrefixes.some(
        (prefix) => key.startsWith(prefix) && !equippedIds.has(key.slice(prefix.length))
      )
    ) {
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
  for (const { sourceKey, effectDef } of equippedItemEffects(inventory)) {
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
