import type { AbilityKey, ItemReactionDef, ItemDef, ReactionOption, Token } from 'shared/domain';
import { findItemDef, itemChargeKey } from 'shared/rules';
import { hasResourceFor, sheetOfToken } from '../rooms';
import type { RoomManager } from '../rooms';
import type { Room } from '../roomTypes';
import { reactionSlotFree } from '../room/reactionRules';
import type { ConnCtx } from './context';

/** Префикс id вариантов предметных реакций: `item:<kind>:<instanceId>`. */
export const ITEM_REACTION_PREFIX = 'item:';

/** id варианта реакции предмета (вид + экземпляр). */
export function itemReactionOptionId(reaction: Pick<ItemReactionDef, 'kind'>, itemId: string): string {
  return `${ITEM_REACTION_PREFIX}${reaction.kind}:${itemId}`;
}

/** Сколько зарядов стоит реакция: явное `chargeCost`, иначе 1 при зарядах у предмета. */
function reactionChargeCost(def: ItemDef, reaction: ItemReactionDef): number {
  if (reaction.chargeCost !== undefined) return Math.max(0, Math.round(reaction.chargeCost));
  return (def.charges ?? 0) > 0 ? 1 : 0;
}

function chargedItemResource(room: Room, controllerId: string, itemId: string): { key: string; current: number } | null {
  const key = itemChargeKey(itemId);
  const entry = room.resources[controllerId]?.resources.find((r) => r.key === key);
  return entry ? { key, current: entry.current } : null;
}

function saveSuccessReaction(def: ItemDef, ability: AbilityKey): ItemReactionDef | undefined {
  return def.mechanics.reactions?.find(
    (reaction) => reaction.kind === 'saveSuccess' && reaction.ability === ability
  );
}

/**
 * Реакции предметов на провал спасброска (Кольцо уклонения): надетый предмет с
 * реакцией `saveSuccess` под характеристику, есть заряд (если нужен) и свободная реакция.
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
    if (!def) continue;
    const reaction = saveSuccessReaction(def, ability);
    if (!reaction) continue;
    const cost = reactionChargeCost(def, reaction);
    const resource = cost > 0 ? chargedItemResource(room, cid, item.id) : null;
    if (cost > 0 && (!resource || resource.current < cost || !hasResourceFor(room, cid, resource.key, cost))) {
      continue;
    }
    out.push({
      id: itemReactionOptionId(reaction, item.id),
      name: resource ? `${def.name} (${resource.current})` : def.name,
      kind: 'feature',
      ...(resource ? { resourceKey: resource.key, resourceAmount: cost } : {}),
      itemKey: def.key,
      ...(resource ? { chargesLeft: resource.current } : {}),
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
  const reaction = def?.mechanics.reactions?.find((entry) => entry.kind === 'saveSuccess');
  if (!item || !def || !reaction) return false;
  const cost = reactionChargeCost(def, reaction);
  const resource = cost > 0 ? chargedItemResource(room, cid, item.id) : null;
  if (cost > 0 && (!resource || resource.current < cost || !hasResourceFor(room, cid, resource.key, cost))) {
    return false;
  }
  if (!ctx.manager.spendSlot(room, mapId, token, 'reaction')) return false;
  if (cost > 0) {
    ctx.manager.spendResource(room, cid, itemChargeKey(item.id), cost);
    ctx.emitResources(room, cid);
  }
  ctx.syncCombat(room, mapId);
  ctx.systemMessage(room, { code: 'automation.evasionRing', params: { name: token.name } });
  return true;
}

/** id варианта реакции → id экземпляра предмета (`null` — не наша опция). */
export function parseItemSaveReactionId(optionId: string): string | null {
  const prefix = itemReactionOptionId({ kind: 'saveSuccess' }, '');
  return optionId.startsWith(prefix) ? optionId.slice(prefix.length) : null;
}
