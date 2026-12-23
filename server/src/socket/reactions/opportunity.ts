import {
  type ActionDef,
  type AttackEntry,
  type ReactionOption,
  type Token,
} from 'shared/domain';
import { reactionEffects } from 'shared/domain';
import {
  applyAttackAbilityOverride,
  gridDistanceFeet,
  hasCondition,
  hostileTokens as hostile,
  isHigh,
  isIncapacitated,
  loadoutOf,
  monsterAbilityAutomation,
  monsterStats,
  pathLeavesReach,
  restrictionsFor,
  seesInvisible,
  unarmedStrikeEntry,
} from 'shared/rules';
import type { Room } from '../../roomTypes';
import type { ConnCtx } from '../context';
import { executeAutomation } from '../automation';
import { actorStats } from '../../room/actor';
import { shapeStatblock } from '../../room/shape';
import { controllerIdOfToken, gridSizeOfMap, sheetOfToken } from '../../rooms';
import { hasHpTracking } from '../damage';
import { attackUnseen } from '../../room/vision';
import { resolveWeaponAttackWithReactions } from './attack';
import { isReactionPending, openReactionWindow, type ReactionOfferInput } from './queue';
import { audienceOf, hasPayableSpecial, reactionSlotFree, type ReactionChoice } from '../../room/reactionRules';
import { applyReactionChoice, reactionSpellOptions } from './spellReactions';
import {
  applyLeaveReachHookReaction,
  hookReactionMatchesFor,
  hookReactionOption,
} from '../itemHookReactions';

/** Источник атаки по возможности: оружие/атаки текущего облика или melee-способность статблока. */
export interface OpportunitySource {
  name: string;
  /** Атака из `attacks[]` (оружие, атаки формы): бросок через `resolveWeaponAttack`. */
  weapon?: AttackEntry;
  /** Melee-способность статблока (зверь/монстр): через `executeAutomation`. */
  action?: ActionDef;
}

/** Melee-атаки текущего облика: в форме — статблок зверя (actorStats), иначе своё оружие. */
function meleeWeapons(room: Room, token: Token): AttackEntry[] {
  const { sheet } = sheetOfToken(room, token);
  const stats = actorStats(room, token);
  const hasSheet = !!sheet;
  const context = {
    abilities: stats.abilities ?? {},
    classes: sheet?.classes ?? [],
    ...(sheet?.choices ? { choices: sheet.choices } : {}),
  };
  const attacks = hasSheet
    ? stats.attacks
    : loadoutOf({
        attacks: stats.attacks,
        inventory: token.inventory,
        customItems: room.customItems,
        effects: token.effects,
        ...context,
      }).attacks;
  return attacks.map((a) => applyAttackAbilityOverride(a, token.effects, context)).filter((a) => {
    if (!a.hit) return false;
    // «Без дистанции» — атаки статблоков (укус и т.п.); у персонажа такую запись
    // (например, добавленный вручную кантрип-«выстрел») в OA не предлагаем.
    if (a.rangeType === 'none') return !hasSheet;
    if (a.rangeType !== 'melee') return false;
    // Персонаж: досягаемость выше оружейной — ручная запись-заклинание (Fire Bolt 120 фт).
    return !hasSheet || a.rangeNormal <= CHARACTER_MELEE_REACH_FT;
  });
}

/** Melee-способности статблока (у зверей атаки лежат в actions, не в attacks). */
function meleeAbilities(token: Token): ActionDef[] {
  return (shapeStatblock(token)?.actions ?? []).filter((a) => a.ability?.attack?.rangeType === 'melee');
}

/**
 * Все подходящие атаки для OA: оружие/атаки формы → melee-способности статблока →
 * безоружный удар персонажа (только без формы: у зверя своих безоружных нет).
 * Персонажу в OA предлагаем только настоящее ближнее оружие/безоружный удар:
 * «без дистанции» и «досягаемость» 60–120 фт — это ручные записи-заклинания
 * (например, «Огненный снаряд»), им в OA не место.
 */
export function opportunitySources(ctx: ConnCtx, room: Room, token: Token): OpportunitySource[] {
  const out: OpportunitySource[] = meleeWeapons(room, token).map((w) => ({ name: w.name, weapon: w }));
  for (const action of meleeAbilities(token)) out.push({ name: action.name, action });
  if (out.length || token.shape) return out;
  const { sheet } = sheetOfToken(room, token);
  if (!sheet) return out;
  const abilities = ctx.manager.abilitiesForToken(room, token) ?? {};
  const unarmed = unarmedStrikeEntry(undefined, { abilities, classes: sheet.classes, choices: sheet.choices });
  return [{ name: unarmed.name, weapon: unarmed }];
}

/** Максимальная досягаемость оружия ближнего боя персонажа (дальше — запись не оружие). */
const CHARACTER_MELEE_REACH_FT = 15;

/** Первая подходящая атака (без выбора) — авто-OA и ответные атаки черт. */
export function opportunityAttack(ctx: ConnCtx, room: Room, token: Token): OpportunitySource | null {
  return opportunitySources(ctx, room, token)[0] ?? null;
}

/** Контратака (реакция предмета/черты): первая подходящая атака или melee-способность по противнику. */
export function performCounterAttack(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  reactor: Token,
  opponent: Token
): void {
  if (isIncapacitated(reactor.conditions) || hasCondition(reactor.conditions, 'dead')) return;
  if (isHigh(reactor) !== isHigh(opponent)) return;
  const source = opportunityAttack(ctx, room, reactor);
  if (!source) return;
  if (source.weapon) {
    resolveWeaponAttackWithReactions(ctx, {
      attacker: reactor,
      attackerMapId: mapId,
      target: opponent,
      targetMapId: mapId,
      attack: source.weapon,
      prefix: reactor.name,
      author: reactor.name,
      ignoreRange: true,
    });
  } else if (source.action) {
    const def = monsterAbilityAutomation(source.action);
    if (def) {
      executeAutomation(ctx, {
        caster: reactor,
        mapId,
        def,
        targets: [opponent],
        stats: monsterStats(shapeStatblock(reactor), source.action.ability),
        author: reactor.name,
      });
    }
  }
  ctx.syncCombat(room, mapId);
}

/** Немедленная атака по возможности (без окна). `sourceIndex` — выбранный вариант. */
export function executeOpportunityAttack(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  reactor: Token,
  mover: Token,
  sourceIndex = 0
): void {
  // Мёртвый/недееспособный реактор атаку по возможности не проводит.
  if (isIncapacitated(reactor.conditions) || hasCondition(reactor.conditions, 'dead')) return;
  // Высоко ↔ земля ближний бой и OA невозможны; высокие между собой — можно.
  if (isHigh(reactor) !== isHigh(mover)) return;
  const source = opportunitySources(ctx, room, reactor)[sourceIndex];
  if (!source) return;
  if (!ctx.manager.spendSlot(room, mapId, reactor, 'reaction')) return;
  ctx.systemMessage(room, {
    code: 'reactions.opportunity',
    params: { name: reactor.name, target: mover.name },
  });
  if (source.weapon) {
    // Полный резолв с окнами: промах/попадание OA могут вызвать реакции (Guided Strike, Shield).
    const result = resolveWeaponAttackWithReactions(ctx, {
      attacker: reactor,
      attackerMapId: mapId,
      target: mover,
      targetMapId: mapId,
      attack: source.weapon,
      prefix: reactor.name,
      author: reactor.name,
      ignoreRange: true,
    });
    if (result.error) {
      ctx.systemMessage(room, {
        code: 'reactions.opportunityError',
        params: { name: reactor.name, error: result.error.code, ...(result.error.params ?? {}) },
      });
    }
  } else if (source.action) {
    const def = monsterAbilityAutomation(source.action);
    if (def) {
      executeAutomation(ctx, {
        caster: reactor,
        mapId,
        def,
        targets: [mover],
        stats: monsterStats(shapeStatblock(reactor), source.action.ability),
        author: reactor.name,
      });
    }
  }
  ctx.syncCombat(room, mapId);
}

/** Триггер leaveReach: авто-OA или окно, если у реактора есть оплачиваемые спец-реакции. */
export function triggerOpportunityAttacks(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  mover: Token,
  path: { x: number; y: number }[],
  onDone?: () => void,
  opts: { takeoff?: boolean } = {}
): void {
  const finish = () => {
    const currentRoom = ctx.getRoom();
    if (currentRoom) ctx.syncCombat(currentRoom, mapId);
    onDone?.();
  };
  if (isReactionPending(room.code)) {
    onDone?.();
    return;
  }
  const map = ctx.manager.findMap(room, mapId);
  if (!map || (!opts.takeoff && path.length < 2)) {
    onDone?.();
    return;
  }
  // «Отход»: движение в этом ходу не провоцирует атаки по возможности.
  if (ctx.manager.turnForToken(room, mapId, mover)?.disengaged) {
    onDone?.();
    return;
  }
  // Эффекты движения без провокации (Мантия вдохновения).
  if (restrictionsFor(mover.conditions, mover.effects).ignoresOpportunityAttacks) {
    onDone?.();
    return;
  }
  const size = gridSizeOfMap(map);

  const offers: ReactionOfferInput[] = [];
  for (const reactor of map.tokens) {
    if (reactor.id === mover.id) continue;
    if (!hostile(reactor, mover)) continue;
    if (isIncapacitated(reactor.conditions)) continue;
    // Мёртвый не реагирует (RAW: атака по возможности — действие живого существа).
    if (hasCondition(reactor.conditions, 'dead')) continue;
    // RAW: атака по возможности — только по существу, которое реактор видит.
    // Слепой/невидящий невидимого не реагирует; стены и тьма — общий расчёт видимости.
    if (hasCondition(reactor.conditions, 'blinded')) continue;
    if (hasCondition(mover.conditions, 'invisible') && !seesInvisible(reactor.effects)) continue;
    if (attackUnseen(room, reactor, mover, map).unseenTarget) continue;
    if (restrictionsFor(reactor.conditions, reactor.effects).noOpportunityAttacks) continue;
    if (!reactionSlotFree(ctx.manager, room, mapId, reactor)) continue;
    // Высоко ↔ земля не обмениваются OA; высокие между собой — обмениваются.
    if (isHigh(reactor) !== isHigh(mover)) continue;
    if (opts.takeoff) {
      // Взлёт провоцирует OA только у наземных врагов в 5 фт.
      if (gridDistanceFeet(reactor, mover, size) > 5) continue;
    } else if (!pathLeavesReach(path, reactor, mover, size)) {
      continue;
    }
    const sources = opportunitySources(ctx, room, reactor);
    const itemMatches = hookReactionMatchesFor(room, reactor, 'enemyLeavesReach', mover).filter(
      (match) =>
        sources.length > 0 ||
        reactionEffects(match.reaction).some((effect) => effect.kind !== 'counterAttack')
    );
    if (!sources.length && !itemMatches.length) continue;
    // Авто-OA без окна: единственный вариант и нет оплачиваемых спец-реакций.
    if (
      sources.length === 1 &&
      !itemMatches.length &&
      !hasPayableSpecial(ctx.manager, room, mapId, reactor)
    ) {
      executeOpportunityAttack(ctx, room, mapId, reactor, mover, 0);
      continue;
    }
    const options: ReactionOption[] = [
      ...sources.map((s, i) => ({
        id: sources.length === 1 ? 'opportunity' : `opportunity:${i}`,
        name: `Атака по возможности: ${s.name}`,
        kind: 'opportunity' as const,
      })),
      ...reactionSpellOptions(room, reactor, 'leaveReach'),
      ...itemMatches.map(hookReactionOption),
    ];
    offers.push({ token: reactor, audience: audienceOf(ctx.manager, room, mapId, reactor), options });
  }
  if (!offers.length) {
    onDone?.();
    return;
  }

  openReactionWindow(ctx, room, {
    mapId,
    trigger: 'leaveReach',
    sourceName: mover.name,
    offers: offers.map((offer) => ({
      ...offer,
      apply: (choice: ReactionChoice): boolean => {
        const currentRoom = ctx.getRoom();
        if (!choice.optionId || !currentRoom) return true;
        const reactor = ctx.manager.findToken(currentRoom, mapId, choice.tokenId);
        const target = ctx.manager.findToken(currentRoom, mapId, mover.id);
        if (!reactor || !target) return true;
        const opportunityIndex =
          choice.optionId === 'opportunity'
            ? 0
            : choice.optionId.startsWith('opportunity:')
              ? Number(choice.optionId.slice('opportunity:'.length))
              : null;
        if (choice.optionId.startsWith('item:reaction:')) {
          applyLeaveReachHookReaction(ctx, currentRoom, choice, { mapId, mover: target, path });
        } else if (opportunityIndex !== null && Number.isInteger(opportunityIndex)) {
          executeOpportunityAttack(ctx, currentRoom, mapId, reactor, target, opportunityIndex);
        } else {
          applyReactionChoice(ctx, currentRoom, choice, []);
        }
        return true;
      },
    })),
    // Двигатель повержен (в т.ч. дочерними окнами атаки) — оставшихся не спрашиваем.
    stop: () => {
      const currentRoom = ctx.getRoom();
      const target = currentRoom ? ctx.manager.findToken(currentRoom, mapId, mover.id) : undefined;
      if (!currentRoom || !target || !hasHpTracking(currentRoom, target)) return false;
      const cid = controllerIdOfToken(currentRoom, target);
      const hp = cid ? currentRoom.resources[cid]?.hp.current : target.hpCurrent;
      return hp !== undefined && hp <= 0;
    },
    done: finish,
  });
}
