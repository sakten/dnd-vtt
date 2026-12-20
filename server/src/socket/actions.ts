import {
  actionTargeting,
  type ActionDef,
  type Token,
} from 'shared/domain';
import {
  classFeatures,
  combineRollMode,
  findBaseAction,
  isBanished,
  LARGE_FORM_END_ACTION,
  LARGE_FORM_END_DEF,
  legendaryOnly,
  raceActions,
  withAdvantage,
  withRollParts,
} from 'shared/rules';
import { rollDice } from 'shared';
import type { ConnCtx } from './context';
import { fail } from './errors';
import {
  rejectIfActingInvalid,
  rejectIfIncapacitated,
  rejectIfReaction,
  scopedToken,
  type Scope,
} from './guards';
import { validateAreaOrigin, validateCreatureTargets } from './targeting';
import { shapeStatblock } from '../room/shape';
import { checkPartsForToken } from '../room/effects';
import { controllerIdOfItem } from '../room/helpers';
import { hasFreeSummonSpot, toggleFamiliarSenses } from './summons';
import { pushRollMessage } from './messages';
import { maybeRollAnim } from './rollAnim';
import { resolveSaveWithReactions } from './saveReactions';


import { useAttackAction } from './actions/attack';
import { useSpellAction } from './actions/spell';
import { applyPotionToToken, useItemAction } from './actions/item';
import { useSpecialAction } from './actions/special';
import { useGrantedAction } from './actions/granted';
import { useZoneAction } from './actions/zone';


/** Действие «Выпутаться»/«Собраться»: проверка или спасбросок снимает эффект (Web, Dance). */
function escapeEffect(
  ctx: ConnCtx,
  scope: Scope,
  effectId: string,
  advantage?: 'a' | 'd'
): void {
  const { room, mapId, token } = scope;
  const effect = token.effects.find((e) => e.id === effectId);
  const escape = effect?.escape;
  if (!effect || !escape) return;

  const combat = ctx.manager.combatOf(room, mapId);
  const isActive = !combat?.active || ctx.manager.isActiveToken(room, mapId, token.id);
  if (combat?.active && !isActive && !ctx.isDm()) {
    fail(ctx, 'notYourTurn');
    return;
  }

  if (!ctx.manager.spendSlot(room, mapId, token, 'action')) {
    fail(ctx, 'noActions');
    return;
  }
  ctx.syncCombat(room, mapId);

  const finish = () => {
    ctx.manager.removeEffect(room, token, effect.id);
    ctx.emitToken(room, 'token:update', mapId, token);
  };

  // Повторный спасбросок действием («Собраться»): спас с владением и истощением.
  if (escape.kind === 'save') {
    resolveSaveWithReactions(
      ctx,
      room,
      mapId,
      {
        target: token,
        ability: escape.ability,
        dc: escape.dc,
        author: token.name,
        subject: escape.label ?? effect.name,
      },
      (save) => {
        if (!save.success) return;
        finish();
        ctx.systemMessage(room, {
          code: 'actions.recovered',
          params: { name: token.name, action: escape.label ?? 'Выпутаться', effect: effect.name },
        });
      }
    );
    return;
  }

  const parts = checkPartsForToken(room, token, { ability: escape.ability, skill: escape.skill });
  const userMode = advantage === 'a' || advantage === 'd' ? advantage : null;
  const expression = withRollParts(
    withAdvantage(
      ctx.manager.abilityCheckExprForToken(room, token, escape.ability, escape.skill),
      combineRollMode(parts, userMode)
    ),
    parts
  );
  const roll = rollDice(expression);
  const success = roll.total >= escape.dc;
  pushRollMessage(ctx, room, {
    author: token.name,
    roll,
    kind: 'check',
    params: { subject: escape.label ?? `Выпутаться: ${effect.name}` },
  });
  maybeRollAnim(ctx, roll);
  if (!success) return;
  finish();
  ctx.systemMessage(room, { code: 'actions.escaped', params: { name: token.name, effect: effect.name } });
}







export function registerActionHandlers(ctx: ConnCtx) {
  const { manager, isDm } = ctx;

    ctx.on('token:applyPotion', ({ mapId, tokenId, itemKey }) => {
      applyPotionToToken(ctx, mapId, tokenId, itemKey);
    });

    ctx.on('action:use', ({ mapId, tokenId, actionId, targetIds, attackIndex, advantage, slot, offhand, cleave, origin, direction, placements, featureAmount, variant, itemCharges, condition }) => {
      if (!ctx.playerId || typeof actionId !== 'string') return;
      if (rejectIfReaction(ctx)) return;
      const scope = scopedToken(ctx, mapId, tokenId);
      if (!scope) return;
      if (rejectIfActingInvalid(ctx, scope)) return;
      const { room, token, character } = scope;
      const actorId = character?.playerId ?? ctx.playerId!;
      if (rejectIfIncapacitated(ctx, token)) return;
      // Изгнанные (Banishment) — не на поле: целью действия быть не могут.
      const requested = Array.isArray(targetIds) ? targetIds.filter((id): id is string => typeof id === 'string') : [];
      if (requested.some((id) => isBanished(manager.findToken(room, mapId, id)))) {
        fail(ctx, 'spellNoTarget');
        return;
      }
      const parsedPlacements = Array.isArray(placements)
        ? placements
            .filter(
              (p) =>
                p && typeof p.targetId === 'string' && Number.isFinite(p.x) && Number.isFinite(p.y)
            )
            .slice(0, 5)
        : [];

      // «Выпутаться» (Web и подобные): действие, проверка характеристики против СЛ эффекта.
      if (actionId.startsWith('escape:')) {
        escapeEffect(ctx, scope, actionId.slice('escape:'.length), advantage);
        return;
      }

      // Find Familiar: бонусное действие «смотреть глазами фамильяра» (до начала своего хода).
      if (actionId === 'familiar:senses') {
        toggleFamiliarSenses(ctx, room, mapId, token);
        return;
      }

      // Действия, выданные эффектами (Expeditious Retreat: Рывок бонусным действием).
      if (actionId.startsWith('spell:')) {
        useGrantedAction(ctx, scope, actionId, {
          advantage,
          slot,
          origin,
          direction,
          targetIds,
          ...(parsedPlacements.length ? { placements: parsedPlacements } : {}),
        });
        return;
      }

      // Действия зон (перемещение Moonbeam/Flaming Sphere, удар силы Spiritual Weapon).
      if (actionId.startsWith('zone:')) {
        useZoneAction(ctx, room, mapId, actionId, { actor: token, slot, origin, targetIds: requested });
        return;
      }

      // Активные предметы из инвентаря персонажа (жезлы/кольца).
      if (actionId.startsWith('item:')) {
        const author = room.players.find((p) => p.id === ctx.playerId)?.name ?? '?';
        useItemAction(ctx, {
          room,
          mapId,
          token,
          sheet: character?.sheet,
          actionId,
          targetIds: requested,
          advantage,
          origin,
          direction,
          slot,
          itemCharges,
          ...(condition !== undefined ? { condition } : {}),
          ...(parsedPlacements.length ? { placements: parsedPlacements } : {}),
          author,
          playerId: actorId,
        });
        return;
      }

      const sheet = character?.sheet;
      const classAction = sheet ? classFeatures(sheet.classes, sheet.choices).find((a) => a.id === actionId) : undefined;
      const raceAction = sheet ? raceActions(sheet.race, sheet.classes).find((a) => a.id === actionId) : undefined;
      const action: ActionDef | undefined =
        shapeStatblock(token)?.actions?.find((a) => a.id === actionId) ??
        findBaseAction(actionId) ??
        classAction ??
        raceAction ??
        (actionId === LARGE_FORM_END_ACTION ? LARGE_FORM_END_DEF : undefined);
      if (!action) return;

      if (action.requiresEffect && !token.effects.some((e) => e.sourceKey === action.requiresEffect)) {
        fail(ctx, 'featureInactive');
        return;
      }

      const combat = manager.combatOf(room, mapId);
      const isActive = !combat?.active || manager.isActiveToken(room, mapId, token.id);
      // В чужой ход игрок может тратить только реакцию; DM — любые действия (как раньше).
      if (combat?.active && !isActive && !isDm() && !action.costs.includes('reaction')) {
        fail(ctx, 'notYourTurn');
        return;
      }

      const activeEntry =
        combat?.active && combat.currentIndex >= 0 ? combat.entries[combat.currentIndex] : undefined;
      const legendarySlot = !!activeEntry?.legendaryOwnerId;
      const legendaryCost = action.legendaryCost ?? 0;
      const ownedLegendary = legendaryOnly(action);
      if (legendarySlot && !ownedLegendary) {
        fail(ctx, 'legendarySlotOnly');
        return;
      }
      if (!legendarySlot && ownedLegendary) {
        fail(ctx, 'legendaryOnly');
        return;
      }
      const ownerTurn = manager.turnStateFor(room, mapId, token);
      if (action.recharge && (ownerTurn?.abilityCooldowns?.[action.id] ?? 0) > 0) {
        fail(ctx, 'recharging', { name: action.name });
        return;
      }

      // Проверки способности до списания действия: точка области и дистанция до целей.
      const abilityTargeting = actionTargeting(action);
      const abilityArea = abilityTargeting?.kind === 'area' ? abilityTargeting.area : undefined;
      const abilityOrigin = origin && Number.isFinite(origin.x) && Number.isFinite(origin.y) ? origin : null;
      // Конус/линия способности всегда исходят от носителя: присланная точка игнорируется.
      const anchoredOrigin =
        abilityArea && (abilityArea.shape === 'cone' || abilityArea.shape === 'line')
          ? { x: token.x, y: token.y }
          : abilityOrigin;
      if (action.ability) {
        const summon = action.ability.summon;
        const range = abilityTargeting?.range ?? (summon ? 60 : action.ability.attack?.rangeType === 'melee' ? 5 : 30);
        if (abilityArea) {
          if (!anchoredOrigin) {
            fail(ctx, 'noAreaPoint');
            return;
          }
          const issue = validateAreaOrigin(room, mapId, token, anchoredOrigin, range);
          if (issue) {
            fail(ctx, issue.code, issue.params);
            return;
          }
        } else if (summon) {
          if (!anchoredOrigin) {
            fail(ctx, 'summonNoPoint');
            return;
          }
          const issue = validateAreaOrigin(room, mapId, token, anchoredOrigin, range);
          if (issue) {
            fail(ctx, issue.code, issue.params);
            return;
          }
          const item = summon.libraryItemId
            ? room.library.find((i) => i.id === summon.libraryItemId)
            : undefined;
          if (!item || item.isPlayerToken || controllerIdOfItem(room, item.id) !== undefined) {
            fail(ctx, 'summonNoCreature');
            return;
          }
          if (!hasFreeSummonSpot(room, mapId, Math.max(1, item.cells ?? 1), anchoredOrigin)) {
            fail(ctx, 'summonNoSpace');
            return;
          }
        } else if (action.ability.attack || action.ability.save) {
          const targets = (Array.isArray(targetIds) ? targetIds : [])
            .filter((id): id is string => typeof id === 'string')
            .map((id) => manager.findToken(room, mapId, id))
            .filter((found): found is Token => !!found);
          const issue = validateCreatureTargets(room, mapId, token, targets, {
            rangeFeet: range,
            melee: action.ability.attack?.rangeType === 'melee',
          });
          if (issue) {
            fail(ctx, issue.code, issue.params);
            return;
          }
        }
      }

      const author = room.players.find((p) => p.id === ctx.playerId)?.name ?? '?';

      if (action.id === 'attack' || action.id === 'unarmedStrike') {
        useAttackAction(ctx, {
          room,
          mapId,
          token,
          sheet,
          action,
          targetIds,
          attackIndex,
          advantage,
          offhand,
          cleave,
          author,
        });
        return;
      }

      if (action.spellKey) {
        useSpellAction(ctx, {
          room,
          mapId,
          token,
          action,
          targetIds,
          advantage,
          origin,
          direction,
          author,
          playerId: actorId,
          legendarySlot,
          legendaryCost,
          slot,
        });
        return;
      }

      useSpecialAction(ctx, {
        room,
        mapId,
        token,
        sheet,
        action,
        actionId,
        requested,
        variant,
        featureAmount,
        targetIds,
        slot,
        legendarySlot,
        legendaryCost,
        abilityArea,
        anchoredOrigin,
        direction,
        author,
        playerId: actorId,
        advantage,
      });
    });
}

