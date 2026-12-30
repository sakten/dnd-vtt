import {
  type AbilityKey,
  type ItemDef,
  type ItemHookReactionDef,
  type ReactionOption,
  type ReactionTriggerKind,
  type Token,
} from 'shared/domain';
import { reactionEffects } from 'shared/domain';
import { hostileTokens, isIncapacitated, sideMatches } from 'shared/rules';
import { rollDice, type DiceRollResult } from 'shared';
import type { Room } from '../roomTypes';
import { withinFeet } from '../rooms';
import { audienceOf, reactionSlotFree, type ReactionChoice } from '../room/reactionRules';
import type { ConnCtx } from './context';
import { openReactionWindow, type ReactionOfferInput } from './reactions/queue';
import { bonusDieOptions, spendBonusDie } from './bonusDice';
import {
  equippedReactionItem,
  hookReactionMatchesFor,
  hookReactionOption,
  parseHookReactionOptionId,
  reactionResourceInfo,
  spendReactionResource,
} from './itemHookReactions';
import { prepareSaveRoll, type SaveRollOptions } from '../room/effects';
import { pushRollMessage, pushSaveMessage } from './messages';
import { runAbilityTriggers } from './abilityTriggers';

export type SaveHookKind = 'saveFailed' | 'allySaveFailed' | 'enemySavePassed';

export interface SaveRequest {
  target: Token;
  ability: AbilityKey;
  dc: number;
  opts?: SaveRollOptions;
  /** Автор/подпись для сообщений о перебросе (если есть). */
  author?: string;
  subject?: string;
  /** Будет ли провал спасброска наносить урон (для «принять урон на себя»). */
  damageExpected?: boolean;
}

export interface SaveState {
  target: Token;
  ability: AbilityKey;
  dc: number;
  roll: DiceRollResult;
  autoFail: boolean;
  /** Суммарный бонус/штраф других реакций к итогу броска. */
  delta: number;
  forced?: 'success' | 'failure';
  success: boolean;
  /** Хук 11 «принять урон на себя»: кому идёт урон проваленного спаса. */
  damageBearer?: { token: Token; mapId: string };
  /** Формула броска для чистого переброса (с теми же модификаторами). */
  expression: string;
  author?: string;
  subject?: string;
  damageExpected?: boolean;
}

export function recomputeSaveSuccess(state: SaveState): void {
  if (state.forced) state.success = state.forced === 'success';
  else state.success = !state.autoFail && state.roll.total + state.delta >= state.dc;
  if (state.success) state.damageBearer = undefined;
}

export function rollSaveState(room: Room, req: SaveRequest): SaveState {
  const prepared = prepareSaveRoll(room, req.target, req.ability, req.opts);
  const roll = rollDice(prepared.expression);
  const state: SaveState = {
    target: req.target,
    ability: req.ability,
    dc: req.dc,
    roll,
    autoFail: prepared.autoFail,
    delta: 0,
    success: false,
    expression: prepared.expression,
    ...(req.author ? { author: req.author } : {}),
    ...(req.subject ? { subject: req.subject } : {}),
    ...(req.damageExpected !== undefined ? { damageExpected: req.damageExpected } : {}),
  };
  recomputeSaveSuccess(state);
  return state;
}

function saveOptionId(baseId: string, index: number, total: number): string {
  return total === 1 ? baseId : `${baseId}@save:${index}`;
}

function effectValue(ctx: ConnCtx, room: Room, reactor: Token, reactionName: string, value: number | string, sign: 1 | -1): number {
  if (typeof value === 'number') return Math.max(1, Math.round(value));
  const roll = rollDice(value);
  const amount = Math.max(1, roll.total);
  pushRollMessage(ctx, room, {
    author: reactor.name,
    roll,
    kind: 'plain',
    params: { subject: `${reactionName} (${sign > 0 ? '+' : '−'}${amount} к спасброску)` },
  });
  return amount;
}

function logSaveReaction(ctx: ConnCtx, room: Room, reactor: Token, def: ItemDef, reaction: ItemHookReactionDef): void {
  ctx.systemMessage(room, {
    code: 'reactions.itemReaction',
    params: { name: reactor.name, reaction: reaction.name, item: def.name },
  });
}

/** Итог спасброска с накопленными реакциями: бонус/штраф виден в числе и разбивке. */
function saveRollWithDelta(roll: DiceRollResult, delta: number): DiceRollResult {
  if (!delta) return roll;
  const suffix = delta > 0 ? ` + ${delta}` : ` - ${Math.abs(delta)}`;
  return {
    ...roll,
    modifier: roll.modifier + delta,
    total: roll.total + delta,
    breakdown: `${roll.breakdown}${suffix}`,
    expression: `${roll.expression}${suffix}`,
  };
}

/** Новая карточка спасброска после реакции (успех/провал и итог с бонусом). */
function pushUpdatedSaveMessage(
  ctx: ConnCtx,
  room: Room,
  state: SaveState,
  author: string,
  note: string
): void {
  const base = state.subject ?? state.target.name;
  pushSaveMessage(ctx, room, {
    author,
    subject: `${base} · ${note}`,
    roll: saveRollWithDelta(state.roll, state.delta),
    success: state.success,
  });
}

function applySaveHookReaction(
  ctx: ConnCtx,
  room: Room,
  choice: ReactionChoice,
  state: SaveState,
  baseOptionId: string,
  expectedHook: SaveHookKind
): boolean {
  const parsed = parseHookReactionOptionId(baseOptionId);
  if (!parsed) return false;
  const reactor = ctx.manager.findToken(room, choice.mapId, choice.tokenId);
  if (!reactor) return false;
  const equipped = equippedReactionItem(room, reactor, parsed.itemId);
  if (!equipped) return false;
  const { item, def } = equipped;
  const reaction = def.mechanics.reactions?.find((entry) => entry.id === parsed.reactionId);
  if (!reaction) return false;
  const hook = reaction.hook;
  if (hook.kind !== expectedHook) return false;
  if (hook.kind === 'saveFailed') {
    if (state.success || reactor.id !== state.target.id) return false;
  } else if (hook.kind === 'allySaveFailed') {
    if (state.success) return false;
    if (reactor.id === state.target.id) return false;
    if (!sideMatches(reactor, state.target, 'ally')) return false;
    if (!withinFeet(room, reactor, state.target, hook.radiusFeet)) return false;
  } else if (hook.kind === 'enemySavePassed') {
    if (!state.success) return false;
    if (reactor.id === state.target.id) return false;
    if (!hostileTokens(reactor, state.target)) return false;
    if (!withinFeet(room, reactor, state.target, hook.radiusFeet)) return false;
  }
  if (
    (hook.kind === 'saveFailed' || hook.kind === 'allySaveFailed' || hook.kind === 'enemySavePassed') &&
    hook.ability &&
    hook.ability !== state.ability
  ) {
    return false;
  }
  const allowed =
    hook.kind === 'saveFailed'
      ? ['rerollSave', 'saveBonus', 'saveSuccess']
      : hook.kind === 'allySaveFailed'
        ? ['rerollSave', 'saveBonus', 'saveSuccess', 'takeDamage']
        : ['rerollSave', 'savePenalty', 'saveFailure'];
  const applicable = reactionEffects(reaction).filter((effect) => {
    if (!allowed.includes(effect.kind)) return false;
    if (effect.kind === 'takeDamage' && (state.damageBearer || state.damageExpected === false)) return false;
    return true;
  });
  if (!applicable.length) return false;
  if (!reactionSlotFree(ctx.manager, room, choice.mapId, reactor)) return false;
  const info = reactionResourceInfo(room, reactor, item.id, reaction);
  if (!info.affordable) return false;
  if (!ctx.manager.spendSlot(room, choice.mapId, reactor, 'reaction')) return false;
  spendReactionResource(ctx, room, choice.mapId, reactor, info);
  logSaveReaction(ctx, room, reactor, def, reaction);

  for (const effect of applicable) {
    switch (effect.kind) {
      case 'rerollSave':
        state.forced = undefined;
        state.roll = rollDice(state.expression);
        recomputeSaveSuccess(state);
        pushUpdatedSaveMessage(ctx, room, state, reactor.name, 'переброс');
        break;
      case 'saveBonus': {
        state.forced = undefined;
        const amount = effectValue(ctx, room, reactor, reaction.name, effect.value, 1);
        state.delta += amount;
        recomputeSaveSuccess(state);
        pushUpdatedSaveMessage(ctx, room, state, reactor.name, `${reaction.name} (+${amount})`);
        break;
      }
      case 'savePenalty': {
        state.forced = undefined;
        const amount = effectValue(ctx, room, reactor, reaction.name, effect.value, -1);
        state.delta -= amount;
        recomputeSaveSuccess(state);
        pushUpdatedSaveMessage(ctx, room, state, reactor.name, `${reaction.name} (−${amount})`);
        break;
      }
      case 'saveSuccess':
        state.forced = 'success';
        recomputeSaveSuccess(state);
        pushUpdatedSaveMessage(ctx, room, state, reactor.name, reaction.name);
        break;
      case 'saveFailure':
        state.forced = 'failure';
        recomputeSaveSuccess(state);
        pushUpdatedSaveMessage(ctx, room, state, reactor.name, reaction.name);
        break;
      case 'takeDamage':
        state.damageBearer = { token: reactor, mapId: choice.mapId };
        break;
      default:
        break;
    }
  }
  ctx.syncCombat(room, choice.mapId);
  return true;
}

interface OfferGroup {
  token: Token;
  options: ReactionOption[];
  actions: Map<string, (currentRoom: Room, choice: ReactionChoice) => void>;
}

const saveFailedTriggersFired = new WeakSet<SaveState>();

/** Автотриггеры «провален сейв» (способности боссов и предметов) — после окна реакций. */
function fireSaveFailedTriggers(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  saves: SaveState[]
): void {
  for (const state of saves) {
    if (state.success || saveFailedTriggersFired.has(state)) continue;
    saveFailedTriggersFired.add(state);
    runAbilityTriggers(ctx, room, mapId, state.target, 'saveFailed', { ability: state.ability });
  }
}

/**
 * Единое окно реакций на спасброски: хуки 10–12 и кости вдохновения.
 * Мутирует `saves` (итог/перебросы/бонусы/принятие урона) и
 * вызывает `resume`, когда новых предложений больше нет. false — окно не открывалось.
 */
export function openSaveReactionWindow(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  saves: SaveState[],
  resume: () => void,
  trigger: ReactionTriggerKind = 'save'
): boolean {
  if (!saves.length) return false;
  const offered = new Set<string>();
  const run = (): boolean => {
    const currentRoom = ctx.getRoom();
    if (!currentRoom) return false;
    const groups = new Map<string, OfferGroup>();
    const ensureGroup = (token: Token): OfferGroup => {
      let group = groups.get(token.id);
      if (!group) {
        group = { token, options: [], actions: new Map() };
        groups.set(token.id, group);
      }
      return group;
    };
    const addOption = (
      token: Token,
      option: ReactionOption,
      action: (currentRoom: Room, choice: ReactionChoice) => void
    ): void => {
      const group = ensureGroup(token);
      const key = `${token.id}|${option.id}`;
      if (offered.has(key) || group.actions.has(option.id)) return;
      offered.add(key);
      group.options.push(option);
      group.actions.set(option.id, action);
    };

    saves.forEach((state, index) => {
      const suffix = (baseId: string) => saveOptionId(baseId, index, saves.length);
      const map = ctx.manager.findMap(currentRoom, mapId);
      if (!map) return;
      if (!state.success) {
        // Кости вдохновения на самой цели (без слота реакции).
        for (const opt of bonusDieOptions(state.target)) {
          const baseId = opt.id;
          addOption(state.target, { ...opt, id: suffix(baseId) }, (current, choice) => {
            if (state.success) return;
            const effectId = baseId.slice('bonusdie:'.length);
            const bonus = spendBonusDie(ctx, current, choice.mapId, state.target, effectId);
            if (bonus <= 0) return;
            state.delta += bonus;
            recomputeSaveSuccess(state);
            pushUpdatedSaveMessage(ctx, current, state, state.target.name, `${opt.name} (+${bonus})`);
            if (state.success) {
              ctx.systemMessage(current, {
                code: 'automation.bardicSuccess',
                params: { name: state.target.name },
              });
            }
          });
        }
        if (reactionSlotFree(ctx.manager, currentRoom, mapId, state.target)) {
          // Хук 10: ты провалил сейв.
          for (const match of hookReactionMatchesFor(
            currentRoom,
            state.target,
            'saveFailed',
            undefined,
            state.ability
          )) {
            const base = hookReactionOption(match);
            const baseId = base.id;
            addOption(state.target, { ...base, id: suffix(baseId) }, (current, choice) => {
              applySaveHookReaction(ctx, current, choice, state, baseId, 'saveFailed');
            });
          }
        }
        // Хук 11: союзник в радиусе провалил сейв.
        for (const helper of map.tokens) {
          if (helper.id === state.target.id) continue;
          if (isIncapacitated(helper.conditions)) continue;
          if (!sideMatches(helper, state.target, 'ally')) continue;
          if (!reactionSlotFree(ctx.manager, currentRoom, mapId, helper)) continue;
          for (const match of hookReactionMatchesFor(
            currentRoom,
            helper,
            'allySaveFailed',
            state.target,
            state.ability
          )) {
            if (
              state.damageExpected === false &&
              reactionEffects(match.reaction).every((effect) => effect.kind === 'takeDamage')
            ) {
              continue;
            }
            const base = hookReactionOption(match);
            const baseId = base.id;
            addOption(helper, { ...base, id: suffix(baseId) }, (current, choice) => {
              applySaveHookReaction(ctx, current, choice, state, baseId, 'allySaveFailed');
            });
          }
        }
      } else {
        // Хук 12: противник в радиусе прошёл сейв.
        for (const holder of map.tokens) {
          if (holder.id === state.target.id) continue;
          if (isIncapacitated(holder.conditions)) continue;
          if (!hostileTokens(holder, state.target)) continue;
          if (!reactionSlotFree(ctx.manager, currentRoom, mapId, holder)) continue;
          for (const match of hookReactionMatchesFor(
            currentRoom,
            holder,
            'enemySavePassed',
            state.target,
            state.ability
          )) {
            const base = hookReactionOption(match);
            const baseId = base.id;
            addOption(holder, { ...base, id: suffix(baseId) }, (current, choice) => {
              applySaveHookReaction(ctx, current, choice, state, baseId, 'enemySavePassed');
            });
          }
        }
      }
    });

    const offers: ReactionOfferInput[] = [];
    for (const group of groups.values()) {
      if (!group.options.length) continue;
      offers.push({
        token: group.token,
        audience: audienceOf(ctx.manager, currentRoom, mapId, group.token),
        options: group.options,
        apply: (choice: ReactionChoice): boolean => {
          const roomNow = ctx.getRoom();
          if (!roomNow || !choice.optionId) return true;
          group.actions.get(choice.optionId)?.(roomNow, choice);
          return true;
        },
      });
    }
    if (!offers.length) {
      fireSaveFailedTriggers(ctx, currentRoom, mapId, saves);
      return false;
    }
    const first = saves[0]!;
    return openReactionWindow(ctx, currentRoom, {
      mapId,
      trigger,
      sourceName: first.subject ?? first.target.name,
      offers,
      done: () => {
        const roomAfter = ctx.getRoom();
        if (!roomAfter) return;
        if (run()) return;
        fireSaveFailedTriggers(ctx, roomAfter, mapId, saves);
        resume();
      },
    });
  };
  return run();
}

/**
 * Удобный вход для одиночного спасброска: бросок + сообщение + окно реакций.
 * Возвращает true, если окно открыто (продолжение придёт в onResolved позже);
 * false — реакций нет, onResolved уже вызван синхронно.
 */
export function resolveSaveWithReactions(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  req: SaveRequest,
  onResolved: (state: SaveState) => void
): boolean {
  const state = rollSaveState(room, req);
  const subject = req.subject ?? `${req.target.name}`;
  pushSaveMessage(ctx, room, {
    ...(req.author ? { author: req.author } : {}),
    subject,
    roll: state.roll,
    success: state.success,
  });
  const finish = () => {
    if (!ctx.getRoom()) return;
    onResolved(state);
  };
  if (openSaveReactionWindow(ctx, room, mapId, [state], finish)) return true;
  finish();
  return false;
}
