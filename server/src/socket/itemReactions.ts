import type { AbilityKey, ReactionOption, Token } from 'shared/domain';
import { findItemDef, itemChargeKey } from 'shared/rules';
import { hasResourceFor, sheetOfToken } from '../rooms';
import type { RoomManager } from '../rooms';
import type { Room } from '../roomTypes';
import { reactionSlotFree } from '../room/reactionRules';
import type { ConnCtx } from './context';

/** id варианта реакции Кольца уклонения: `item:evasion:<instanceId>`. */
export const ITEM_SAVE_REACTION_PREFIX = 'item:evasion:';

function chargedItemResource(room: Room, controllerId: string, itemId: string): { key: string; current: number } | null {
  const key = itemChargeKey(itemId);
  const entry = room.resources[controllerId]?.resources.find((r) => r.key === key);
  return entry ? { key, current: entry.current } : null;
}

/**
 * Реакции предметов на провал спасброска (Кольцо уклонения): надетый предмет с
 * `mechanics.saveSuccessReaction` под характеристику, есть заряд и свободная реакция.
 */
export function itemSaveSuccessOptions(
  manager: Pick<RoomManager, 'turnStateFor'>,
  room: Room,
  mapId: string,
  token: Token,
  ability: AbilityKey
): ReactionOption[] {
  if (!reactionSlotFree(manager, room, mapId, token)) return [];
  const { controllerId: cid, sheet } = sheetOfToken(room, token);
  if (!cid || !sheet) return [];
  const out: ReactionOption[] = [];
  for (const item of sheet.inventory ?? []) {
    if (!item.equipped) continue;
    const def = findItemDef(item.key, room.customItems);
    if (!def?.mechanics.saveSuccessReaction || def.mechanics.saveSuccessReaction.ability !== ability) continue;
    const resource = chargedItemResource(room, cid, item.id);
    if (!resource || resource.current <= 0) continue;
    if (!hasResourceFor(room, cid, resource.key, 1)) continue;
    out.push({
      id: `${ITEM_SAVE_REACTION_PREFIX}${item.id}`,
      name: `${def.name} (${resource.current})`,
      kind: 'feature',
      resourceKey: resource.key,
      resourceAmount: 1,
      itemKey: def.key,
      chargesLeft: resource.current,
    });
  }
  return out;
}

/** Трата реакции и заряда Кольца уклонения; false — предмет/заряд/слот уже недоступны. */
export function spendItemSaveSuccess(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  token: Token,
  itemId: string
): boolean {
  const { controllerId: cid, sheet } = sheetOfToken(room, token);
  if (!cid || !sheet) return false;
  const item = sheet.inventory?.find((entry) => entry.id === itemId && entry.equipped);
  const def = item ? findItemDef(item.key, room.customItems) : undefined;
  if (!item || !def?.mechanics.saveSuccessReaction) return false;
  const resource = chargedItemResource(room, cid, item.id);
  if (!resource || resource.current <= 0 || !hasResourceFor(room, cid, resource.key, 1)) return false;
  if (!ctx.manager.spendSlot(room, mapId, token, 'reaction')) return false;
  ctx.manager.spendResource(room, cid, resource.key, 1);
  ctx.emitResources(room, cid);
  ctx.syncCombat(room, mapId);
  ctx.systemMessage(room, { code: 'automation.evasionRing', params: { name: token.name } });
  return true;
}

/** id варианта реакции → id экземпляра предмета (`null` — не наша опция). */
export function parseItemSaveReactionId(optionId: string): string | null {
  return optionId.startsWith(ITEM_SAVE_REACTION_PREFIX) ? optionId.slice(ITEM_SAVE_REACTION_PREFIX.length) : null;
}
