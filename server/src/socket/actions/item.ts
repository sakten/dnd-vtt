import type { ActionCost, CharacterSheet, Token } from 'shared/domain';
import {
  characterLevel,
  hasFreeHand,
  itemByKey,
  itemChargeKey,
  itemInvisibilityKey,
  parseItemActionKey,
  type SpellStats,
} from 'shared/rules';
import type { Room } from '../../roomTypes';
import { findSpell } from '../../spells';
import type { ConnCtx } from '../context';
import { applyEffectTo } from '../effectsApply';
import { fail } from '../errors';
import { rejectIfSpellsBlocked } from '../guards';
import { resolveSpellCastWithReactions } from '../reactions';
import { casterStatsFor, spellStatsFor } from '../spellStats';
import { collectSpellCast } from '../spellTargeting';
import { validateSpellCast } from '../spellResolve';
import { chooseSlot } from './common';

export interface ItemActionInput {
  room: Room;
  mapId: string;
  token: Token;
  sheet: CharacterSheet | undefined;
  actionId: string;
  targetIds: string[];
  advantage?: 'a' | 'd';
  origin?: { x: number; y: number };
  direction?: { x: number; y: number };
  slot?: ActionCost;
  itemCharges?: number;
  author: string;
  playerId: string;
}

/** Использование активного предмета из инвентаря (жезл/кольцо): заклинание или встроенный эффект. */
export function useItemAction(ctx: ConnCtx, args: ItemActionInput): void {
  const { room, mapId, token, sheet, actionId, targetIds, advantage, origin, direction, slot, author, playerId } =
    args;
  const parsed = parseItemActionKey(actionId);
  if (!parsed) return;
  const item = sheet?.inventory?.find((entry) => entry.id === parsed.itemId && entry.equipped);
  const def = item ? itemByKey(item.key) : undefined;
  const action = def?.activeActions?.find((entry) => entry.id === parsed.actionId);
  if (!item || !def || !action) {
    fail(ctx, 'itemUnavailable');
    return;
  }
  if (token.shape) {
    fail(ctx, 'shapeInForm');
    return;
  }
  if (def.slot === 'held' && sheet && !hasFreeHand(sheet)) {
    fail(ctx, 'noFreeHand');
    return;
  }
  if (action.spellKey && rejectIfSpellsBlocked(ctx, token)) return;

  // Заряды: проверяем до списания действия/целей.
  const resourceKey = itemChargeKey(item.id);
  let charges = 0;
  if (action.charges?.length) {
    const requested =
      args.itemCharges === undefined ? action.charges[0]! : Math.round(Number(args.itemCharges));
    if (!action.charges.includes(requested)) {
      fail(ctx, 'itemNoCharges');
      return;
    }
    if (!ctx.manager.hasResource(room, playerId, resourceKey, requested)) {
      fail(ctx, 'itemNoCharges');
      return;
    }
    charges = requested;
  }

  // Собираем и валидируем заклинание/эффект до траты слота действия.
  let spell: ReturnType<typeof findSpell> | undefined;
  let input: ReturnType<typeof collectSpellCast> | undefined;
  if (action.spellKey) {
    spell = findSpell(action.spellKey, room);
    if (!spell) {
      fail(ctx, 'spellNotFound');
      return;
    }
    if (!sheet) {
      fail(ctx, 'itemUnavailable');
      return;
    }
    const castLevel = spell.level + Math.max(0, charges > 0 ? charges - 1 : 0);
    const baseStats: SpellStats = casterStatsFor(room, token, spell.key) ??
      spellStatsFor(room, token) ?? { ability: sheet.spellAbility ?? 'int', mod: 0, dc: 10, attack: 3 };
    const stats: SpellStats = {
      ...baseStats,
      ...(action.dc !== undefined ? { dc: action.dc } : {}),
      ...(action.attack !== undefined ? { attack: action.attack } : {}),
    };
    input = collectSpellCast(ctx, {
      mapId,
      caster: token,
      spell,
      castLevel,
      characterLevel: characterLevel(sheet.classes),
      stats,
      targetIds,
      advantage,
      origin,
      direction,
      author,
    });
    if (!input) return;
    const invalid = validateSpellCast(room, input);
    if (invalid) {
      ctx.socket.emit('chat:error', invalid);
      return;
    }
  } else if (action.effect === 'invisibility') {
    if (token.effects.some((effect) => effect.sourceKey === itemInvisibilityKey(item.id))) {
      fail(ctx, 'itemUnavailable');
      return;
    }
  } else if (action.effect === 'endInvisibility') {
    if (!token.effects.some((effect) => effect.sourceKey === itemInvisibilityKey(item.id))) {
      fail(ctx, 'itemUnavailable');
      return;
    }
  } else {
    fail(ctx, 'itemUnavailable');
    return;
  }

  const combat = ctx.manager.combatOf(room, mapId);
  const isActive = !combat?.active || ctx.manager.isActiveToken(room, mapId, token.id);
  if (combat?.active && !isActive && !ctx.isDm()) {
    fail(ctx, 'notYourTurn');
    return;
  }
  const turn = isActive ? ctx.manager.turnForToken(room, mapId, token) : null;
  const chosen = chooseSlot(turn, [action.cost], slot);
  if (!ctx.manager.spendSlot(room, mapId, token, chosen)) {
    fail(ctx, 'noActions');
    return;
  }
  if (input?.familiarDelivery && !ctx.manager.spendSlot(room, mapId, input.familiarDelivery, 'reaction')) {
    fail(ctx, 'reactionSpent');
    return;
  }
  ctx.syncCombat(room, mapId);

  if (charges > 0) {
    ctx.manager.spendResource(room, playerId, resourceKey, charges);
    ctx.emitResources(room, playerId);
    if (ctx.actingPlayerId === playerId && ctx.playerId) ctx.emitResources(room, ctx.playerId);
  }

  if (input && spell) {
    const result = resolveSpellCastWithReactions(ctx, input);
    if (result.error) ctx.socket.emit('chat:error', result.error);
    return;
  }

  const key = itemInvisibilityKey(item.id);
  if (action.effect === 'invisibility') {
    applyEffectTo(ctx, room, {
      sourceKey: key,
      sourceId: key,
      mapId,
      target: token,
      effectDef: {
        name: def.name,
        duration: { type: 'permanent' },
        modifiers: [],
        conditions: ['invisible'],
      },
    });
  } else if (action.effect === 'endInvisibility') {
    for (const effect of token.effects.filter((entry) => entry.sourceKey === key)) {
      ctx.manager.removeEffect(room, token, effect.id);
    }
  }
  ctx.emitToken(room, 'token:update', mapId, token);
  ctx.syncCombat(room, mapId);
}
