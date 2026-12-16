import type { ActionCost, ActionDef, Token } from 'shared/domain';
import { monsterStats } from 'shared/rules';
import type { ConnCtx } from '../context';
import { fail } from '../errors';
import { rejectIfSpellsBlocked } from '../guards';
import { shapeStatblock } from '../../room/shape';
import type { Room } from '../../roomTypes';
import { findSpell } from '../../spells';
import { resolveSpellCastWithReactions } from '../reactions';
import { casterStatsFor, spellStatsFor } from '../spellStats';
import { collectSpellCast } from '../spellTargeting';
import { validateSpellCast } from '../spellResolve';
import { chooseSlot } from './common';

export interface SpellActionInput {
  room: Room;
  mapId: string;
  token: Token;
  action: ActionDef;
  targetIds?: string[];
  advantage?: 'a' | 'd';
  origin?: { x: number; y: number };
  direction?: { x: number; y: number };
  author: string;
  playerId: string;
  legendarySlot: boolean;
  legendaryCost: number;
  slot?: ActionCost;
}

export function useSpellAction(ctx: ConnCtx, args: SpellActionInput): void {
  const { room, mapId, token, action, targetIds, advantage, origin, direction, author, playerId, legendarySlot, legendaryCost, slot } = args;
  const spellKey = action.spellKey;
  if (!spellKey) return;
  const { manager, socket, syncCombat } = ctx;
  const combat = manager.combatOf(room, mapId);
  const isActive = !combat?.active || manager.isActiveToken(room, mapId, token.id);
  if (rejectIfSpellsBlocked(ctx, token)) return;
  const spell = findSpell(spellKey, room);
  if (!spell) return;
  const spellResourceAmount = action.resourceKey
    ? Math.max(1, action.resourceAmount ?? 1)
    : 0;
  if (
    spellResourceAmount &&
    !manager.hasResource(room, playerId, action.resourceKey!, spellResourceAmount)
  ) {
    fail(ctx, 'noResource', { key: action.resourceKey!, name: action.name });
    return;
  }
  const stats = casterStatsFor(room, token, spellKey) ?? spellStatsFor(room, token) ?? monsterStats(shapeStatblock(token), undefined);
  const input = collectSpellCast(ctx, {
    mapId,
    caster: token,
    spell,
    castLevel: spell.level,
    characterLevel: 1,
    stats,
    // Классовая способность с self-таргетингом всегда бьёт только себя.
    targetIds: action.targeting?.kind === 'self' ? [token.id] : targetIds,
    advantage,
    origin,
    direction,
    author,
  });
  if (!input) return;
  const invalid = validateSpellCast(room, input);
  if (invalid) {
    socket.emit('chat:error', invalid);
    return;
  }
  if (legendarySlot) {
    if (!manager.spendLegendary(room, mapId, token, legendaryCost)) {
      fail(ctx, 'noLegendary');
      return;
    }
  } else {
    const turn = isActive ? manager.turnForToken(room, mapId, token) : null;
    const offTurnReaction = !!combat?.active && !isActive && action.costs.includes('reaction');
    const chosen: ActionCost = offTurnReaction ? 'reaction' : chooseSlot(turn, action.costs, slot);
    if (!manager.spendSlot(room, mapId, token, chosen)) {
      fail(ctx, offTurnReaction ? 'reactionSpent' : 'noActions');
      return;
    }
    if (legendaryCost && !manager.spendLegendary(room, mapId, token, legendaryCost)) {
      fail(ctx, 'noLegendary');
      return;
    }
  }
  if (spellResourceAmount) {
    manager.spendResource(room, playerId, action.resourceKey!, spellResourceAmount);
    ctx.emitResources(room, playerId);
  if (ctx.actingPlayerId === playerId && ctx.playerId) ctx.emitResources(room, ctx.playerId);
  }
  if (input.familiarDelivery && !manager.spendSlot(room, mapId, input.familiarDelivery, 'reaction')) {
    fail(ctx, 'reactionSpent');
    return;
  }
  if (action.recharge) manager.startAbilityCooldown(room, mapId, token, action.id, action.recharge);
  syncCombat(room, mapId);
  const result = resolveSpellCastWithReactions(ctx, input);
  if (result.error) socket.emit('chat:error', result.error);
  return;
}
