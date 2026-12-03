import {
  actionTargeting,
  gridOfMap,
  type ActionCost,
  type ActionDef,
  type AttackEntry,
  type CharacterSheet,
  type Token,
} from 'shared/domain';
import {
  applyAttackAbilityOverride,
  applyWeaponOverrides,
  automationForAction,
  casterStats,
  classFeatures,
  combineRollMode,
  consumeSlotTurn,
  featureActionAutomation,
  findBaseAction,
  findUnarmedAttack,
  firstSentence,
  gridDistanceFeet,
  gripAdjustedDamage,
  handOf,
  isBanished,
  LARGE_FORM_END_ACTION,
  LARGE_FORM_END_DEF,
  legendaryOnly,
  loadoutOf,
  masteryAccessible,
  monsterStats,
  parseZoneTargetId,
  raceActionAutomation,
  raceActionStats,
  raceActions,
  restrictionsFor,
  rightGrip,
  sheetProficiencyExpr,
  slotSpendable,
  unarmedStrikeEntry as computedUnarmedStrike,
  weaponAttackEntry,
  weaponByKey,
  weaponContextOf,
  weaponHasProperty,
  weaponMastery,
  withAdvantage,
  withRollParts,
} from 'shared/rules';
import { rollDice } from 'shared';
import type { ConnCtx } from './context';
import { executeAutomation } from './automation';
import { fail } from './errors';
import { rejectIfIncapacitated, rejectIfReaction, rejectIfSpellsBlocked, scopedToken, type Scope } from './guards';
import { validateAreaOrigin, validateCreatureTargets } from './targeting';
import { shapeAttacks, shapeStatblock } from '../room/shape';
import { checkPartsForToken } from '../room/effects';
import { toggleFamiliarSenses } from './summons';
import { agileParryEligible, applyAgileParry } from './kensei';
import { isManeuverAction, rollManualManeuver } from './maneuvers';
import { specialAction } from './specialActions';
import { applyTacticalShift } from './fighter';
import { resolveZoneSectionAttack } from './zoneAttacks';
import { markShadowBladeThrown, shadowBladeAttackAllowed } from './shadowBlade';
import { pushRollMessage, pushSaveMessage } from './messages';
import { resolveSpellCastWithReactions, resolveWeaponAttackWithReactions } from './reactions';
import { maybeRollAnim } from './rollAnim';
import { findSpell } from '../spells';
import { casterStatsFor, spellStatsFor } from './spellStats';
import { collectSpellCast } from './spellTargeting';
import { validateSpellCast } from './spellResolve';


import { actionTargets, chooseSlot } from './actions/common';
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
    const { roll, success } = ctx.manager.rollSave(room, token, escape.ability, escape.dc);
    pushSaveMessage(ctx, room, { author: token.name, subject: escape.label ?? effect.name, roll, success });
    if (!success) return;
    finish();
    ctx.systemMessage(room, {
      code: 'actions.recovered',
      params: { name: token.name, action: escape.label ?? 'Выпутаться', effect: effect.name },
    });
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






/** Безоружный удар: явная атака из листа переопределяет расчёт, иначе — общие правила. */
function unarmedStrikeEntry(
  ctx: ConnCtx,
  room: Scope['room'],
  token: Token,
  sheet: CharacterSheet | undefined
): AttackEntry {
  const explicit = findUnarmedAttack(sheet?.attacks) ?? findUnarmedAttack(token.attacks);
  const abilities = ctx.manager.abilitiesForToken(room, token) ?? {};
  return computedUnarmedStrike(explicit, {
    abilities,
    classes: sheet?.classes ?? [],
    choices: sheet?.choices,
  });
}

export function registerActionHandlers(ctx: ConnCtx) {
  const { socket, manager, isDm, syncCombat, systemMessage } = ctx;

    ctx.on('action:use', ({ mapId, tokenId, actionId, targetIds, attackIndex, advantage, slot, offhand, cleave, origin, direction, placements, featureAmount, variant }) => {
      if (!ctx.playerId || typeof actionId !== 'string') return;
      if (rejectIfReaction(ctx)) return;
      const scope = scopedToken(ctx, mapId, tokenId);
      if (!scope) return;
      const { room, token, character } = scope;
      if (rejectIfIncapacitated(ctx, token)) return;
      // Изгнанные (Banishment) — не на поле: целью действия быть не могут.
      const requested = Array.isArray(targetIds) ? targetIds.filter((id): id is string => typeof id === 'string') : [];
      if (requested.some((id) => isBanished(manager.findToken(room, mapId, id)))) {
        fail(ctx, 'spellNoTarget');
        return;
      }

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
        const parsedPlacements = Array.isArray(placements)
          ? placements
              .filter(
                (p) =>
                  p && typeof p.targetId === 'string' && Number.isFinite(p.x) && Number.isFinite(p.y)
              )
              .slice(0, 5)
          : [];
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
        useZoneAction(ctx, room, mapId, actionId, { slot, origin, targetIds: requested });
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
        const range = abilityTargeting?.range ?? (action.ability.attack?.rangeType === 'melee' ? 5 : 30);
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
        // В форме зверя безоружного удара нет (действуют атаки статблока формы).
        if (action.id === 'unarmedStrike' && token.shape) {
          fail(ctx, 'noWeapon');
          return;
        }
        const index = Math.round(Number(attackIndex));
        // В форме (Wild Shape/Polymorph) оружие и атаки — из статблока зверя, не из листа.
        const fromSheet = sheet && !token.shape ? sheet : undefined;
        const loadout = loadoutOf({
          attacks: fromSheet ? fromSheet.attacks : shapeAttacks(token),
          hands: fromSheet?.hands,
          effects: token.effects,
          ...weaponContextOf(sheet),
        });
        const attacks: AttackEntry[] = loadout.attacks;
        const entry = action.id === 'unarmedStrike' ? unarmedStrikeEntry(ctx, room, token, sheet) : attacks[index];
        if (!entry || (action.id === 'attack' && !Number.isFinite(index))) {
          fail(ctx, 'noWeapon');
          return;
        }
        // Синтетический клинок тени: запись допустима только у живого эффекта с клинком в руке.
        if (!shadowBladeAttackAllowed(token, entry)) {
          fail(ctx, 'noWeapon');
          return;
        }
        const unarmed = action.id === 'unarmedStrike' || entry.kind === 'unarmed';
        // Agile Parry (кэнсэй): безоружный удар частью действия «Атака» с melee-кэнсэй-оружием.
        const agileParry = agileParryEligible(ctx, room, mapId, token, sheet, action.id, offhand);
        const offTurn = manager.turnStateFor(room, mapId, token);
        const offRestrictions = restrictionsFor(token.conditions, token.effects);
        let attackEntry =
          action.id === 'unarmedStrike'
            ? applyAttackAbilityOverride(entry, token.effects, {
                abilities: manager.abilitiesForToken(room, token) ?? {},
                classes: sheet?.classes ?? [],
              })
            : entry;
        let offhandNick = false;
        if (cleave) {
          // Прорубающее: вторая цель в 5 фт от цели последнего попадания и в досягаемости,
          // частью действия «Атака», раз в ход; урон без модификатора.
          const weapon = entry.weaponKey ? weaponByKey(entry.weaponKey) : undefined;
          const chosenId = targetIds?.[0];
          const from = offTurn?.cleaveFrom ? manager.findToken(room, mapId, offTurn.cleaveFrom) : null;
          const chosen = typeof chosenId === 'string' ? manager.findToken(room, mapId, chosenId) : null;
          if (
            !offTurn ||
            offTurn.cleaveUsed ||
            unarmed ||
            !weapon ||
            weapon.rangeType !== 'melee' ||
            weaponMastery(entry, sheet?.classes) !== 'Cleave' ||
            !from ||
            !chosen
          ) {
            fail(ctx, 'actionSpent');
            return;
          }
          const map = manager.findMap(room, mapId);
          const grid = gridOfMap(map, room.scene.grid);
          const betweenFeet = gridDistanceFeet(from, chosen, grid.size);
          const reachFeet = gridDistanceFeet(token, chosen, grid.size);
          if (betweenFeet > 5 || reachFeet > (entry.rangeNormal || 5)) {
            fail(ctx, 'outOfRange', { feet: Math.round(Math.max(betweenFeet, reachFeet)) });
            return;
          }
          const abilities = manager.abilitiesForToken(room, token) ?? {};
          const weaponContext = {
            abilities,
            classes: sheet?.classes ?? [],
            ...(sheet ? { proficiency: sheetProficiencyExpr(sheet) } : {}),
          };
          attackEntry = {
            ...applyAttackAbilityOverride(
              applyWeaponOverrides(
                weaponAttackEntry(weapon, weaponContext, { offhand: true }),
                token.effects,
                weaponContext,
                { offhand: true }
              ),
              token.effects,
              weaponContext,
              { offhand: true }
            ),
            name: entry.name || weapon.name,
          };
        } else if (offhand) {
          // Атака второй рукой (Light): лёгкое оружие, отличное от оружия прошлой атаки;
          // Nick с доступом к мастерствам — частью действия, без бонусного.
          const weapon = entry.weaponKey ? weaponByKey(entry.weaponKey) : undefined;
          if (unarmed || !weapon || !weapon.properties.includes('L')) {
            fail(ctx, 'actionSpent');
            return;
          }
          // Оффхенд бьёт оружием левой руки (S1): индекс должен совпадать с рукой.
          if (sheet) {
            const leftAttack = handOf(loadout, 'left');
            if (!leftAttack || leftAttack.id !== entry.id) {
              fail(ctx, 'actionSpent');
              return;
            }
          }
          offhandNick = weapon.mastery.includes('Nick') && masteryAccessible(sheet?.classes);
          if (offTurn) {
            const last = offTurn.lastWeaponKey ? weaponByKey(offTurn.lastWeaponKey) : undefined;
            if (!last?.properties.includes('L') || offTurn.lastWeaponKey === weapon.key) {
              fail(ctx, 'actionSpent');
              return;
            }
            if (offhandNick ? offTurn.nickUsed : !slotSpendable(offTurn, offRestrictions, 'bonus')) {
              fail(ctx, 'actionSpent');
              return;
            }
          }
          const abilities = manager.abilitiesForToken(room, token) ?? {};
          const weaponContext = {
            abilities,
            classes: sheet?.classes ?? [],
            ...(sheet ? { proficiency: sheetProficiencyExpr(sheet) } : {}),
          };
          attackEntry = {
            ...applyAttackAbilityOverride(
              applyWeaponOverrides(
                weaponAttackEntry(weapon, weaponContext, { offhand: true }),
                token.effects,
                weaponContext,
                { offhand: true }
              ),
              token.effects,
              weaponContext,
              { offhand: true }
            ),
            name: entry.name || weapon.name,
          };
        } else if (!manager.canAttack(room, mapId, token, { unarmed })) {
          fail(ctx, 'actionSpent');
          return;
        } else if (sheet && !unarmed && entry.weaponKey) {
          // Универсальное оружие: кость по хвату (левая свободна — двуручная).
          const weapon = weaponByKey(entry.weaponKey);
          if (weapon?.properties.includes('V') && weapon.versatileDamage) {
            attackEntry = {
              ...entry,
              damage: gripAdjustedDamage(entry.damage, weapon, rightGrip(loadout.attacks, loadout.hands)),
            };
          }
        }

        // Списание обычной атаки (не Cleave/offhand) в момент броска; ошибки до броска ресурс не тратят.
        const spendPlainAttack = () => {
          if (!manager.canAttack(room, mapId, token, { unarmed })) {
            fail(ctx, 'actionSpent');
            return false;
          }
          manager.consumeAttack(room, mapId, token, {
            unarmed,
            loading: weaponHasProperty(attackEntry, 'LD'),
          });
          const turn = manager.turnStateFor(room, mapId, token);
          if (turn) turn.lastWeaponKey = attackEntry.weaponKey;
          syncCombat(room, mapId);
          return true;
        };

        // Тонкая стена-зона (Wall of Ice): атака по секции `zone:<id>#<n>`.
        const zoneRef = typeof targetIds?.[0] === 'string' ? parseZoneTargetId(targetIds[0]) : undefined;
        if (zoneRef) {
          if (cleave || offhand) {
            fail(ctx, 'actionSpent');
            return;
          }
          resolveZoneSectionAttack(ctx, room, {
            attacker: token,
            mapId,
            attack: attackEntry,
            ref: zoneRef,
            author,
            advantage,
            beforeRoll: spendPlainAttack,
          });
          return;
        }

        const targetId = targetIds?.[0];
        const target: Token | null = typeof targetId === 'string' ? manager.findToken(room, mapId, targetId) ?? null : null;
        const result = resolveWeaponAttackWithReactions(
          ctx,
          {
            attacker: token,
            attackerMapId: mapId,
            target,
            targetMapId: target ? mapId : null,
            attack: attackEntry,
            prefix: token.name,
            advantage,
            author,
          },
          {
            // Атака списывается в момент броска; ошибки до броска не тратят ресурс.
            beforeRoll: () => {
              if (cleave) {
                const turn = manager.turnStateFor(room, mapId, token);
                if (turn) {
                  if (turn.cleaveUsed) {
                    fail(ctx, 'actionSpent');
                    return false;
                  }
                  turn.cleaveUsed = true;
                  turn.cleaveFrom = undefined;
                  turn.cleaveWeapon = undefined;
                  turn.lastWeaponKey = attackEntry.weaponKey;
                }
                syncCombat(room, mapId);
                return true;
              }
              if (offhand) {
                const turn = manager.turnStateFor(room, mapId, token);
                if (turn) {
                  if (offhandNick) {
                    if (turn.nickUsed) {
                      fail(ctx, 'actionSpent');
                      return false;
                    }
                    turn.nickUsed = true;
                  } else if (!consumeSlotTurn(turn, restrictionsFor(token.conditions, token.effects), 'bonus')) {
                    fail(ctx, 'actionSpent');
                    return false;
                  }
                  turn.lastWeaponKey = attackEntry.weaponKey;
                }
                syncCombat(room, mapId);
                return true;
              }
              const ok = spendPlainAttack();
              if (ok && agileParry) applyAgileParry(ctx, room, mapId, token);
              return ok;
            },
            // Shadow Blade: метание — клинок исчезает из руки (возврат бонусным действием).
            afterCommit: () => markShadowBladeThrown(ctx, room, mapId, token, attackEntry),
          }
        );
        if (result.error) {
          socket.emit('chat:error', result.error);
          return;
        }
        return;
      }

      if (action.spellKey) {
        if (rejectIfSpellsBlocked(ctx, token)) return;
        const spell = findSpell(action.spellKey, room);
        if (!spell) return;
        const spellResourceAmount = action.resourceKey
          ? Math.max(1, action.resourceAmount ?? 1)
          : 0;
        if (
          spellResourceAmount &&
          !manager.hasResource(room, ctx.playerId, action.resourceKey!, spellResourceAmount)
        ) {
          fail(ctx, 'noResource', { key: action.resourceKey!, name: action.name });
          return;
        }
        const stats = casterStatsFor(room, token, action.spellKey) ?? spellStatsFor(room, token) ?? monsterStats(shapeStatblock(token), undefined);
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
          manager.spendResource(room, ctx.playerId, action.resourceKey!, spellResourceAmount);
          ctx.emitResources(room, ctx.playerId);
        }
        if (action.recharge) manager.startAbilityCooldown(room, mapId, token, action.id, action.recharge);
        syncCombat(room, mapId);
        const result = resolveSpellCastWithReactions(ctx, input);
        if (result.error) socket.emit('chat:error', result.error);
        return;
      }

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
        ? manager.hasResource(room, ctx.playerId, action.resourceKey, resourceCost)
          ? action.resourceKey
          : action.fallbackResourceKey &&
              manager.hasResource(room, ctx.playerId, action.fallbackResourceKey, resourceCost)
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
        manager.spendResource(room, ctx.playerId, payKey, resourceCost);
        ctx.emitResources(room, ctx.playerId);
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
    });
}

