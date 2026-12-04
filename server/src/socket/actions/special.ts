import type { ActionCost, ActionDef, AreaSpec, CharacterSheet, Token } from 'shared/domain';
import {
  automationForAction,
  casterStats,
  featureActionAutomation,
  firstSentence,
  monsterStats,
  raceActionAutomation,
  raceActionStats,
} from 'shared/rules';
import type { ConnCtx } from '../context';
import { executeAutomation } from '../automation';
import { fail } from '../errors';
import { applyTacticalShift } from '../fighter';
import { isManeuverAction, rollManualManeuver } from '../maneuvers';
import { specialAction } from '../specialActions';
import { shapeStatblock } from '../../room/shape';
import type { Room } from '../../roomTypes';
import { actionTargets, chooseSlot } from './common';

export interface SpecialActionInput {
  room: Room;
  mapId: string;
  token: Token;
  sheet: CharacterSheet | undefined;
  action: ActionDef;
  actionId: string;
  requested: string[];
  variant?: string;
  featureAmount?: number;
  targetIds?: string[];
  slot?: ActionCost;
  legendarySlot: boolean;
  legendaryCost: number;
  abilityArea: AreaSpec | undefined;
  anchoredOrigin: { x: number; y: number } | null;
  direction?: { x: number; y: number };
  author: string;
  playerId: string;
  advantage?: 'a' | 'd';
}

export function useSpecialAction(ctx: ConnCtx, args: SpecialActionInput): void {
  const {
    room, mapId, token, sheet, action, actionId, requested, variant, featureAmount, targetIds, slot,
    legendarySlot, legendaryCost, abilityArea, anchoredOrigin, direction, author, playerId, advantage,
  } = args;
  const { manager, systemMessage, syncCombat } = ctx;
  const combat = manager.combatOf(room, mapId);
  const isActive = !combat?.active || manager.isActiveToken(room, mapId, token.id);
  // Прочие действия: спецмеханики валидируем до траты слота/ки, чтобы отказ ничего не стоил.
  const special = specialAction(action.id);
  const specialInput = {
    ctx,
    room,
    mapId,
    token,
    sheet,
    action,
    targetId: requested[0],
    variant,
    featureAmount,
  };
  if (special?.issue) {
    const issue = special.issue(specialInput);
    if (issue) {
      fail(ctx, issue.code, issue.params);
      return;
    }
  }
  // Sharpen the Blade: игрок выбирает 1–3 ки (payload); остальные — фиксированную стоимость.
  const resourceAmount =
    special?.resourceAmount?.(specialInput) ??
    (action.resourceKey ? Math.max(1, action.resourceAmount ?? 1) : 0);
  // Оплата ресурса: основной, иначе запасной (Знай врага — кость превосходства).
  const resourceCost = Math.max(1, resourceAmount);
  const payKey = action.resourceKey
    ? manager.hasResource(room, playerId, action.resourceKey, resourceCost)
      ? action.resourceKey
      : action.fallbackResourceKey &&
          manager.hasResource(room, playerId, action.fallbackResourceKey, resourceCost)
        ? action.fallbackResourceKey
        : undefined
    : undefined;
  if (action.resourceKey && !payKey) {
    fail(ctx, 'noResource', { key: action.resourceKey, name: action.name });
    return;
  }

  const turn = isActive ? manager.turnForToken(room, mapId, token) : null;
  const offTurnReaction = !!combat?.active && !isActive && action.costs.includes('reaction');
  if (legendarySlot) {
    if (!manager.spendLegendary(room, mapId, token, legendaryCost)) {
      fail(ctx, 'noLegendary');
      return;
    }
  } else {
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
  syncCombat(room, mapId);
  if (action.recharge) manager.startAbilityCooldown(room, mapId, token, action.id, action.recharge);

  if (payKey && resourceCost) {
    manager.spendResource(room, playerId, payKey, resourceCost);
    ctx.emitResources(room, playerId);
    if (ctx.actingPlayerId === playerId && ctx.playerId) ctx.emitResources(room, ctx.playerId);
  }

  // Спецдействия со своей серверной логикой (обмен, раскрытие защит, кэнсэй).
  if (special?.apply) {
    special.apply(specialInput);
    return;
  }

  // Автоматизированные действия (базовые/классовые) — через общий executor.
  const def =
    automationForAction(action, { classes: sheet?.classes }) ??
    featureActionAutomation(action.id, sheet?.classes, variant) ??
    raceActionAutomation(action.id, sheet?.race, sheet?.classes ?? [], variant);
  if (def) {
    const targets = actionTargets(ctx, room, mapId, token, {
      area: abilityArea,
      origin: anchoredOrigin,
      direction,
      targetIds,
      selfWhenEmpty: def.targeting?.kind === 'self',
    });
    // Классовые черты со спасбросками (Изгнание нежити, Сияние рассвета): СЛ из листа.
    const classKey = actionId.startsWith('class:') ? actionId.slice('class:'.length).split(/[:.]/)[0] : undefined;
    const stats = action.ability
      ? monsterStats(shapeStatblock(token), action.ability)
      : sheet && classKey
        ? casterStats(sheet, classKey)
        : sheet && action.id.startsWith('race:')
          ? raceActionStats(action.id, sheet)
          : null;
  executeAutomation(ctx, {
    caster: token,
    mapId,
    def: { ...def, name: action.name },
    targets,
    stats,
    author,
    advantage,
    origin: anchoredOrigin,
    direction,
    area: abilityArea ?? null,
    manual: { description: action.description ? [action.description] : undefined },
    amount: resourceAmount || undefined,
  });
  if (actionId === 'class:fighter:secondWind') applyTacticalShift(ctx, room, mapId, token, sheet);
    return;
  }

  // Заглушки: Help/Ready/Grapple/Shove/UseObject и черты без механики.
  // Манёвр без автоматизации: кость превосходства бросается в чат, эффект — по описанию.
  if (isManeuverAction(action.id) && sheet) rollManualManeuver(ctx, room, token, sheet, action.name);
  const summary = action.description ? firstSentence(action.description) : '';
  systemMessage(
    room,
    summary
      ? {
          code: 'actions.usedSummary',
          params: { name: token.name, action: action.name, summary },
        }
      : { code: 'actions.used', params: { name: token.name, action: action.name } }
  );
}
