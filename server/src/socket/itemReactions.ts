import type {
  AbilityKey,
  ItemDef,
  LegacyItemReactionDef,
  ReactionOption,
  Token,
} from 'shared/domain';
import { isHookItemReaction } from 'shared/domain';
import { findItemDef, gridDistanceFeet, isBanished, itemChargeKey } from 'shared/rules';
import { gridSizeOfMap, hasResourceFor, sheetOfToken } from '../rooms';
import type { RoomManager } from '../rooms';
import type { Room } from '../roomTypes';
import { audienceOf, reactionSlotFree, type ReactionChoice } from '../room/reactionRules';
import type { ConnCtx } from './context';
import { openReactionWindow, type ReactionOfferInput } from './reactions/queue';

/** Префикс id вариантов предметных реакций: `item:<kind>:<instanceId>`. */
export const ITEM_REACTION_PREFIX = 'item:';

/** id варианта реакции предмета (вид + экземпляр). */
export function itemReactionOptionId(reaction: Pick<LegacyItemReactionDef, 'kind'>, itemId: string): string {
  return `${ITEM_REACTION_PREFIX}${reaction.kind}:${itemId}`;
}

/** id варианта реакции → id экземпляра предмета (`null` — не опция этого вида). */
export function parseItemReactionId(optionId: string, kind: LegacyItemReactionDef['kind']): string | null {
  const prefix = itemReactionOptionId({ kind }, '');
  return optionId.startsWith(prefix) ? optionId.slice(prefix.length) : null;
}

/** Сколько зарядов стоит реакция: явное `chargeCost`, иначе 1 при зарядах у предмета. */
function reactionChargeCost(def: ItemDef, reaction: LegacyItemReactionDef): number {
  if (reaction.chargeCost !== undefined) return Math.max(0, Math.round(reaction.chargeCost));
  return (def.charges ?? 0) > 0 ? 1 : 0;
}

function chargedItemResource(room: Room, controllerId: string, itemId: string): { key: string; current: number } | null {
  const key = itemChargeKey(itemId);
  const entry = room.resources[controllerId]?.resources.find((r) => r.key === key);
  return entry ? { key, current: entry.current } : null;
}

/** Можно ли оплатить реакцию (заряды/ресурс); null — не хватает. */
function reactionAffordable(
  room: Room,
  controllerId: string,
  itemId: string,
  def: ItemDef,
  reaction: LegacyItemReactionDef
): { cost: number; resource: { key: string; current: number } | null } | null {
  const cost = reactionChargeCost(def, reaction);
  if (cost <= 0) return { cost: 0, resource: null };
  const resource = chargedItemResource(room, controllerId, itemId);
  if (!resource || resource.current < cost || !hasResourceFor(room, controllerId, resource.key, cost)) return null;
  return { cost, resource };
}

function itemReactionOption(
  itemId: string,
  def: ItemDef,
  reaction: LegacyItemReactionDef,
  resource: { key: string; current: number } | null,
  cost: number
): ReactionOption {
  return {
    id: itemReactionOptionId(reaction, itemId),
    name: resource ? `${def.name} (${resource.current})` : def.name,
    kind: 'feature',
    ...(resource ? { resourceKey: resource.key, resourceAmount: cost } : {}),
    itemKey: def.key,
    ...(resource ? { chargesLeft: resource.current } : {}),
  };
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
    const reaction = def?.mechanics.reactions?.find(
      (entry): entry is Extract<LegacyItemReactionDef, { kind: 'saveSuccess' }> =>
        !isHookItemReaction(entry) && entry.kind === 'saveSuccess' && entry.ability === ability
    );
    if (!def || !reaction) continue;
    const affordable = reactionAffordable(room, cid, item.id, def, reaction);
    if (!affordable) continue;
    out.push(itemReactionOption(item.id, def, reaction, affordable.resource, affordable.cost));
  }
  return out;
}

/** Трата слота реакции (и зарядов, если нужны) за реакцию предмета. */
function spendItemReaction(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  token: Token,
  itemId: string,
  kind: LegacyItemReactionDef['kind']
): boolean {
  const { controllerId: cid, sheet } = sheetOfToken(room, token);
  if (!cid || !sheet) return false;
  const item = sheet.inventory?.find((entry) => entry.id === itemId && entry.equipped);
  const def = item ? findItemDef(item.key, room.customItems) : undefined;
  const reaction = def?.mechanics.reactions?.find(
    (entry): entry is LegacyItemReactionDef => !isHookItemReaction(entry) && entry.kind === kind
  );
  if (!item || !def || !reaction || isHookItemReaction(reaction)) return false;
  const affordable = reactionAffordable(room, cid, item.id, def, reaction);
  if (!affordable) return false;
  if (!ctx.manager.spendSlot(room, mapId, token, 'reaction')) return false;
  if (affordable.cost > 0) {
    ctx.manager.spendResource(room, cid, itemChargeKey(item.id), affordable.cost);
    ctx.emitResources(room, cid);
  }
  ctx.syncCombat(room, mapId);
  return true;
}

/** Трата реакции и заряда Кольца уклонения; false — предмет/заряд/слот уже недоступны. */
export function spendItemSaveSuccess(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  token: Token,
  itemId: string
): boolean {
  if (!spendItemReaction(ctx, room, mapId, token, itemId, 'saveSuccess')) return false;
  ctx.systemMessage(room, { code: 'automation.evasionRing', params: { name: token.name } });
  return true;
}

/** id варианта реакции → id экземпляра предмета (`null` — не наша опция). */
export function parseItemSaveReactionId(optionId: string): string | null {
  return parseItemReactionId(optionId, 'saveSuccess');
}

/** Кандидат на реакцию «принять дальнюю атаку на себя» (Arrow-Catching Shield). */
interface RedirectCandidate {
  token: Token;
  itemId: string;
  def: ItemDef;
  reaction: Extract<LegacyItemReactionDef, { kind: 'redirectRangedAttack' }>;
  resource: { key: string; current: number } | null;
  cost: number;
}

function itemRedirectAttackCandidates(
  manager: Pick<RoomManager, 'turnStateFor'>,
  room: Room,
  mapId: string,
  attacker: Token | null,
  target: Token
): RedirectCandidate[] {
  const map = room.scene.maps.find((m) => m.id === mapId);
  if (!map) return [];
  const gridSize = gridSizeOfMap(map);
  const out: RedirectCandidate[] = [];
  for (const bearer of map.tokens) {
    if (bearer.id === target.id || bearer.id === attacker?.id) continue;
    if (isBanished(bearer)) continue;
    if (!reactionSlotFree(manager, room, mapId, bearer)) continue;
    const { controllerId: cid, sheet } = sheetOfToken(room, bearer);
    if (!cid || !sheet) continue;
    for (const item of sheet.inventory ?? []) {
      if (!item.equipped) continue;
      const def = findItemDef(item.key, room.customItems);
      const reaction = def?.mechanics.reactions?.find(
        (entry): entry is Extract<LegacyItemReactionDef, { kind: 'redirectRangedAttack' }> =>
          !isHookItemReaction(entry) && entry.kind === 'redirectRangedAttack'
      );
      if (!def || !reaction) continue;
      if (gridDistanceFeet(bearer, target, gridSize) > reaction.feet) continue;
      const affordable = reactionAffordable(room, cid, item.id, def, reaction);
      if (!affordable) continue;
      out.push({ token: bearer, itemId: item.id, def, reaction, resource: affordable.resource, cost: affordable.cost });
      break;
    }
  }
  return out;
}

/**
 * Окно реакции «принять дальнюю атаку на себя» (Arrow-Catching Shield): офферы всем,
 * у кого надет предмет с реакцией `redirectRangedAttack` и цель в радиусе. `resume`
 * получает нового носителя цели (или null); true — окно открыто, резолв продолжится в resume.
 */
export function openRangedAttackIntercept(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  target: Token,
  attacker: Token | null,
  sourceName: string,
  resume: (newTarget: Token | null) => void
): boolean {
  const candidates = itemRedirectAttackCandidates(ctx.manager, room, mapId, attacker, target);
  if (!candidates.length) return false;
  let intercepted: Token | null = null;
  const offers: ReactionOfferInput[] = [];
  for (const candidate of candidates) {
    const { token: bearer, itemId, def, reaction, resource, cost } = candidate;
    offers.push({
      token: bearer,
      audience: audienceOf(ctx.manager, room, mapId, bearer),
      options: [itemReactionOption(itemId, def, reaction, resource, cost)],
      apply: (choice: ReactionChoice): boolean => {
        const currentRoom = ctx.getRoom();
        if (!choice.optionId || !currentRoom) return true;
        const id = parseItemReactionId(choice.optionId, 'redirectRangedAttack');
        if (!id) return true;
        if (spendItemReaction(ctx, currentRoom, mapId, bearer, id, 'redirectRangedAttack')) {
          intercepted = bearer;
          return false;
        }
        return true;
      },
    });
  }
  if (!offers.length) return false;
  return openReactionWindow(ctx, room, {
    mapId,
    trigger: 'attackRoll',
    sourceName,
    offers,
    done: () => resume(intercepted),
  });
}
