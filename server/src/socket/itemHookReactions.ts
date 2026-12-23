import { randomUUID } from 'node:crypto';
import type {
  EffectDuration,
  EffectInstance,
  InventoryItem,
  ItemDef,
  ItemHookReactionDef,
  ItemReactionEffect,
  ItemReactionHook,
  ItemReactionStatusDef,
  ItemReactionTargetEffectDef,
  ReactionOption,
  Token,
} from 'shared/domain';
import { reactionEffects } from 'shared/domain';
import {
  d20Expr,
  findItemDef,
  gridDistanceFeet,
  hasCondition,
  hostileTokens,
  isIncapacitated,
  itemChargeKey,
  itemEffectToAutomation,
  itemUseKey,
  restoreTokenItemResource,
  sideMatches,
  spendTokenItemResource,
} from 'shared/rules';
import { rollDice } from 'shared';
import type { Room } from '../roomTypes';
import { gridSizeOfMap, sheetOfToken, withinFeet } from '../rooms';
import { audienceOf, reactionCanSee, reactionSlotFree, type ReactionChoice } from '../room/reactionRules';
import type { ConnCtx } from './context';
import { applyDamage } from './damage';
import { applyEffectTo } from './effectsApply';
import { applyForcedMovement } from './force';
import { leapCandidates } from './leaps';
import { pushRollMessage } from './messages';
import { openReactionWindow, type ReactionOfferInput } from './reactions/queue';
import { performCounterAttack } from './reactions/opportunity';
import { resolveSaveWithReactions } from './saveReactions';
import { casterStatsFor } from './spellStats';
import { runSummon } from './summons';

const OPTION_PREFIX = 'item:reaction:';

export function hookReactionOptionId(itemId: string, reactionId: string): string {
  return `${OPTION_PREFIX}${itemId}:${reactionId}`;
}

export function parseHookReactionOptionId(
  optionId: string | undefined
): { itemId: string; reactionId: string } | undefined {
  if (!optionId?.startsWith(OPTION_PREFIX)) return undefined;
  const rest = optionId.slice(OPTION_PREFIX.length);
  const sep = rest.indexOf(':');
  if (sep <= 0 || sep >= rest.length - 1) return undefined;
  return { itemId: rest.slice(0, sep), reactionId: rest.slice(sep + 1) };
}

export interface HookReactionMatch {
  item: { id: string; key: string; equipped?: boolean };
  def: ItemDef;
  reaction: ItemHookReactionDef;
  resource?: { key: string; cost: number; left: number };
}

export interface ResourceInfo {
  affordable: boolean;
  resource?: { key: string; cost: number; left: number };
}

/** Инвентарь реактора: лист персонажа или token.inventory монстра. */
function reactorInventory(room: Room, token: Token): InventoryItem[] | undefined {
  const { controllerId, sheet } = sheetOfToken(room, token);
  if (sheet) return sheet.inventory;
  return controllerId ? undefined : token.inventory;
}

/** Надетый предмет реактора по id (лист персонажа или инвентарь монстра). */
export function equippedReactionItem(
  room: Room,
  reactor: Token,
  itemId: string
): { item: InventoryItem; def: ItemDef } | null {
  const item = reactorInventory(room, reactor)?.find((entry) => entry.id === itemId && entry.equipped);
  const def = item ? findItemDef(item.key, room.customItems) : undefined;
  return item && def ? { item, def } : null;
}

export function reactionResourceInfo(
  room: Room,
  token: Token,
  itemId: string,
  reaction: ItemHookReactionDef
): ResourceInfo {
  const { controllerId: cid, sheet } = sheetOfToken(room, token);
  const characterResources = cid && sheet ? room.resources[cid]?.resources : undefined;
  const leftOf = (key: string): number =>
    characterResources ? characterResources.find((r) => r.key === key)?.current ?? 0 : token.itemResources?.[key] ?? 0;
  if (reaction.use) {
    const key = itemUseKey(itemId, reaction.use);
    const left = leftOf(key);
    if (left < 1) return { affordable: false };
    return { affordable: true, resource: { key, cost: 1, left } };
  }
  const cost = Math.max(0, Math.round(reaction.chargeCost ?? 0));
  if (cost > 0) {
    const key = itemChargeKey(itemId);
    const left = leftOf(key);
    if (left < cost) return { affordable: false };
    return { affordable: true, resource: { key, cost, left } };
  }
  return { affordable: true };
}

/** Списывает оплату реакции с ресурсов персонажа или монстра. */
export function spendReactionResource(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  reactor: Token,
  info: ResourceInfo
): void {
  if (!info.resource) return;
  const { controllerId: cid, sheet } = sheetOfToken(room, reactor);
  if (cid && sheet) {
    ctx.manager.spendResource(room, cid, info.resource.key, info.resource.cost);
    ctx.emitResources(room, cid);
    return;
  }
  if (!spendTokenItemResource(reactor, info.resource.key, info.resource.cost)) return;
  ctx.emitToken(room, 'token:update', mapId, reactor);
}

/** Доступные реакции токена под хук (с учётом зарядов/использований). */
export function hookReactionMatchesFor(
  room: Room,
  token: Token,
  hookKind: ItemReactionHook['kind'],
  protectedToken?: Token,
  ability?: string
): HookReactionMatch[] {
  const inventory = reactorInventory(room, token);
  if (!inventory) return [];
  const out: HookReactionMatch[] = [];
  for (const item of inventory) {
    if (!item.equipped) continue;
    const def = findItemDef(item.key, room.customItems);
    if (!def) continue;
    for (const reaction of def.mechanics.reactions ?? []) {
      const hook = reaction.hook;
      if (hook.kind !== hookKind) continue;
      if (!reactionEffects(reaction).length) continue;
      if (
        hook.kind === 'allyHitByAttack' ||
        hook.kind === 'allyDamaged' ||
        hook.kind === 'allySaveFailed' ||
        hook.kind === 'enemySavePassed' ||
        hook.kind === 'enemySpellCast' ||
        hook.kind === 'enemyDied' ||
        hook.kind === 'allyDowned'
      ) {
        if (!protectedToken) continue;
        if (!withinFeet(room, token, protectedToken, hook.radiusFeet)) continue;
      }
      if (hook.kind === 'saveFailed' || hook.kind === 'allySaveFailed' || hook.kind === 'enemySavePassed') {
        if (hook.ability && hook.ability !== ability) continue;
      }
      const info = reactionResourceInfo(room, token, item.id, reaction);
      if (!info.affordable) continue;
      out.push({ item, def, reaction, ...(info.resource ? { resource: info.resource } : {}) });
    }
  }
  return out;
}

/** Подходит ли эффект реакции к типам текущего урона (фильтр damageType). */
export function reactionEffectMatchesDamageType(
  effect: ItemReactionEffect,
  damageTypes: readonly string[]
): boolean {
  if (effect.kind === 'reduceDamage' || effect.kind === 'resistDamage') {
    return !effect.damageType || damageTypes.includes(effect.damageType);
  }
  if (effect.kind === 'critProtection') {
    return !effect.resist?.damageType || damageTypes.includes(effect.resist.damageType);
  }
  return true;
}

export function hookReactionOption(match: HookReactionMatch): ReactionOption {
  const { item, def, reaction, resource } = match;
  const catalog = !def.key.startsWith('CUSTOM:');
  const baseName = reaction.name === def.name ? def.name : `${reaction.name} — ${def.name}`;
  const name = resource ? `${baseName} (${resource.left})` : baseName;
  return {
    id: hookReactionOptionId(item.id, reaction.id),
    name,
    kind: 'feature',
    ...(catalog ? { itemKey: def.key } : {}),
    ...(catalog && resource ? { chargesLeft: resource.left } : {}),
    ...(resource ? { resourceKey: resource.key, resourceAmount: resource.cost } : {}),
  };
}

export interface HitHookReactionSource {
  token: Token;
  audience: string[];
  matches: HookReactionMatch[];
}

/** Офферы реакций на попадание атаки: цель (hitByAttack) и союзники в радиусе (allyHitByAttack). */
export function collectHitHookReactions(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  target: Token,
  attacker: Token | null,
  crit = false
): HitHookReactionSource[] {
  const out: HitHookReactionSource[] = [];
  if (reactionSlotFree(ctx.manager, room, mapId, target)) {
    const matches = [
      ...hookReactionMatchesFor(room, target, 'hitByAttack'),
      ...(crit ? hookReactionMatchesFor(room, target, 'critReceived') : []),
    ];
    if (matches.length) out.push({ token: target, audience: audienceOf(ctx.manager, room, mapId, target), matches });
  }
  for (const helper of ctx.manager.findMap(room, mapId)?.tokens ?? []) {
    if (helper.id === target.id || helper.id === attacker?.id) continue;
    if (isIncapacitated(helper.conditions)) continue;
    if (!sideMatches(helper, target, 'ally')) continue;
    if (!reactionSlotFree(ctx.manager, room, mapId, helper)) continue;
    const matches = hookReactionMatchesFor(room, helper, 'allyHitByAttack', target);
    if (!matches.length) continue;
    out.push({ token: helper, audience: audienceOf(ctx.manager, room, mapId, helper), matches });
  }
  return out;
}

function statusEffect(name: string, status: ItemReactionStatusDef) {
  const duration =
    status.duration && status.duration.type !== 'attack' ? status.duration : { type: 'rounds' as const, rounds: 10 };
  return itemEffectToAutomation(name, {
    duration,
    modifiers: status.modifiers ?? [],
    ...(status.conditions?.length ? { conditions: status.conditions } : {}),
  });
}

function applyStatus(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  target: Token,
  sourceKey: string,
  sourceId: string,
  name: string,
  status: ItemReactionStatusDef
): void {
  applyEffectTo(ctx, room, {
    sourceKey,
    sourceId,
    mapId,
    target,
    effectDef: statusEffect(name, status),
    untilSaveDc: 10,
  });
}

function applyAttackResponse(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  reactor: Token,
  itemId: string,
  reaction: ItemHookReactionDef,
  attacker: Token,
  effect: Extract<ItemReactionEffect, { kind: 'attackResponse' }>
): void {
  const reactionName = reaction.name;
  const applyOutcome = (saved: boolean): void => {
    if (effect.damage && (!saved || effect.save?.halfDamage === true)) {
      const roll = rollDice(effect.damage.dice);
      const amount = saved ? Math.floor(roll.total / 2) : roll.total;
      const damageType = effect.damage.damageType;
      applyDamage(ctx, {
        target: attacker,
        mapId,
        amount,
        damageType,
        roll,
        author: reactor.name,
        kind: 'damage',
        params: { subject: `${reactionName} · ${attacker.name}`, damageType },
      });
    }
    if (!saved && (effect.conditions?.length || effect.modifiers?.length)) {
      applyStatus(
        ctx,
        room,
        mapId,
        attacker,
        `item-reaction:${itemId}:${reaction.id}:target`,
        reactor.id,
        reactionName,
        effect
      );
    }
  };
  if (effect.save) {
    resolveSaveWithReactions(
      ctx,
      room,
      mapId,
      {
        target: attacker,
        ability: effect.save.ability,
        dc: effect.save.dc,
        author: reactor.name,
        subject: `${reactionName} · ${attacker.name}`,
        damageExpected: !!effect.damage,
      },
      (save) => applyOutcome(save.success)
    );
    return;
  }
  applyOutcome(false);
}

function logReaction(ctx: ConnCtx, room: Room, reactor: Token, item: ItemDef, reaction: ItemHookReactionDef): void {
  ctx.systemMessage(room, {
    code: 'reactions.itemReaction',
    params: { name: reactor.name, reaction: reaction.name, item: item.name },
  });
}

function applyReductionMods(
  ctx: ConnCtx,
  room: Room,
  reactor: Token,
  reactionName: string,
  spec: { value?: number | string; halve?: boolean; zero?: boolean },
  mods: { halveDamage?: boolean; flatReduction?: number; zeroDamage?: boolean }
): void {
  if (spec.zero) mods.zeroDamage = true;
  if (spec.halve) mods.halveDamage = true;
  if (spec.value !== undefined) {
    let reduction: number;
    if (typeof spec.value === 'number') {
      reduction = Math.max(0, Math.round(spec.value));
    } else {
      const roll = rollDice(spec.value);
      reduction = Math.max(0, roll.total);
      pushRollMessage(ctx, room, {
        author: reactor.name,
        roll,
        kind: 'plain',
        params: { subject: `${reactionName} (−${reduction} урона)` },
      });
    }
    mods.flatReduction = (mods.flatReduction ?? 0) + reduction;
  }
}

export interface HitHookReactionContext {
  protectedToken: Token;
  targetMapId: string;
  attacker: Token | null;
  crit?: boolean;
  damageType?: string;
}

/**
 * Применяет выбранную реакцию предмета в окне попадания.
 * Возвращает false, если вариант уже недоступен (без траты ресурсов).
 */
export function applyHitHookReaction(
  ctx: ConnCtx,
  room: Room,
  choice: ReactionChoice,
  mods: {
    extraAc?: number;
    halveDamage?: boolean;
    flatReduction?: number;
    takeHit?: { tokenId: string; mapId: string };
    negateCrit?: boolean;
    zeroDamage?: boolean;
  },
  context: HitHookReactionContext
): boolean {
  const parsed = parseHookReactionOptionId(choice.optionId ?? undefined);
  if (!parsed) return false;
  const reactor = ctx.manager.findToken(room, choice.mapId, choice.tokenId);
  if (!reactor) return false;
  const equipped = equippedReactionItem(room, reactor, parsed.itemId);
  if (!equipped) return false;
  const { item, def } = equipped;
  const reaction = def.mechanics.reactions?.find(
    (entry) => entry.id === parsed.reactionId
  );
  if (!reaction) return false;

  // Проверка хука и дистанции (вариант могли подделать/устареть).
  if (reaction.hook.kind === 'hitByAttack') {
    if (reactor.id !== context.protectedToken.id) return false;
  } else if (reaction.hook.kind === 'critReceived') {
    if (reactor.id !== context.protectedToken.id || context.crit !== true) return false;
  } else if (reaction.hook.kind === 'allyHitByAttack') {
    if (reactor.id === context.protectedToken.id || reactor.id === context.attacker?.id) return false;
    if (!sideMatches(reactor, context.protectedToken, 'ally')) return false;
    if (!withinFeet(room, reactor, context.protectedToken, reaction.hook.radiusFeet)) return false;
  } else {
    return false;
  }
  const applicable = reactionEffects(reaction).filter((effect) => {
    if (
      effect.kind !== 'negateCrit' &&
      !reactionEffectMatchesDamageType(effect, context.damageType ? [context.damageType] : [])
    ) {
      return false;
    }
    if (needsDamageSource(effect) && !context.attacker) return false;
    if (effect.kind === 'takeHit' && mods.takeHit) return false;
    return true;
  });
  if (!applicable.length) return false;
  if (!reactionSlotFree(ctx.manager, room, choice.mapId, reactor)) return false;
  const info = reactionResourceInfo(room, reactor, item.id, reaction);
  if (!info.affordable) return false;
  if (!ctx.manager.spendSlot(room, choice.mapId, reactor, 'reaction')) return false;
  spendReactionResource(ctx, room, choice.mapId, reactor, info);
  logReaction(ctx, room, reactor, def, reaction);

  for (const effect of applicable) {
    switch (effect.kind) {
      case 'reduceDamage':
        applyReductionMods(ctx, room, reactor, reaction.name, effect, mods);
        break;
      case 'takeHit':
        mods.takeHit = { tokenId: reactor.id, mapId: choice.mapId };
        break;
      case 'negateCrit':
        mods.negateCrit = true;
        break;
      case 'critProtection':
        if (effect.reduce) applyReductionMods(ctx, room, reactor, reaction.name, effect.reduce, mods);
        if (effect.resist) {
          applyStatus(
            ctx,
            room,
            choice.mapId,
            reactor,
            `item-reaction:${item.id}:${reaction.id}:resist`,
            reactor.id,
            reaction.name,
            {
              modifiers: [
                {
                  target: 'damage',
                  mode: effect.resist.mode,
                  ...(effect.resist.damageType ? { filter: { damageType: effect.resist.damageType } } : {}),
                },
              ],
              duration: effect.resist.duration ?? { type: 'rounds', rounds: 10 },
            }
          );
        }
        break;
      case 'attackResponse':
        if (context.attacker) {
          applyAttackResponse(ctx, room, choice.mapId, reactor, item.id, reaction, context.attacker, effect);
        }
        break;
      case 'applyEffect': {
        const selfHook = reaction.hook.kind === 'hitByAttack' || reaction.hook.kind === 'critReceived';
        const recipient = selfHook ? reactor : context.protectedToken;
        const recipientMapId = selfHook ? choice.mapId : context.targetMapId;
        // Модификатор КЗ из эффекта работает и против текущей атаки (как Щит/Защита КЗ).
        const acBonus = (effect.modifiers ?? []).reduce((sum, mod) => {
          if (mod.target !== 'ac' || mod.mode !== 'add') return sum;
          const value = typeof mod.value === 'number' ? mod.value : Number(mod.value);
          return Number.isFinite(value) ? sum + value : sum;
        }, 0);
        if (acBonus) mods.extraAc = (mods.extraAc ?? 0) + acBonus;
        if (effect.duration?.type === 'attack') break;
        applyStatus(
          ctx,
          room,
          recipientMapId,
          recipient,
          `item-reaction:${item.id}:${reaction.id}`,
          reactor.id,
          reaction.name,
          effect
        );
        break;
      }
      case 'counterAttack':
        if (context.attacker) performCounterAttack(ctx, room, choice.mapId, reactor, context.attacker);
        break;
      default:
        break;
    }
  }
  ctx.syncCombat(room, choice.mapId);
  return true;
}

export interface DamageHookContext {
  target: Token;
  mapId: string;
  attacker: Token | null;
  damageTypes: string[];
  existingDefenses: { type: 'resistance' | 'immunity' | 'vulnerability'; damageType: string }[];
}

export interface DamageReactionState {
  /** Текущий урон после защит/реакций (до HP). */
  amount: number;
  /** Реакция «принять урон на себя»: урон получает другой токен. */
  takeDamage?: { tokenId: string; mapId: string };
  /** Хук 16 «остаться на 1 HP»: не дать урону опустить цель до 0 HP. */
  stayAtOne?: boolean;
}

const ALLY_DOWNED_EFFECTS = ['heal', 'stayAtOneHp', 'moveAlly'];

function needsDamageSource(effect: ItemReactionEffect): boolean {
  return effect.kind === 'attackResponse' || effect.kind === 'counterAttack';
}

/** Доступные реакции токенов на получение урона (хуки damaged / allyDamaged / allyDowned). */
export function collectDamageHookReactions(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  target: Token,
  attacker: Token | null,
  damageTypes: readonly string[],
  wouldDropToZero = false
): HitHookReactionSource[] {
  const out: HitHookReactionSource[] = [];
  const eligible = (match: HookReactionMatch) =>
    reactionEffects(match.reaction).some(
      (effect) =>
        reactionEffectMatchesDamageType(effect, damageTypes) &&
        (!!attacker || !needsDamageSource(effect))
    );
  const helperEligible = (match: HookReactionMatch) =>
    eligible(match) &&
    (match.reaction.hook.kind !== 'allyDowned' ||
      reactionEffects(match.reaction).every((effect) => ALLY_DOWNED_EFFECTS.includes(effect.kind)));
  if (
    !isIncapacitated(target.conditions) &&
    !hasCondition(target.conditions, 'dead') &&
    reactionSlotFree(ctx.manager, room, mapId, target)
  ) {
    const matches = hookReactionMatchesFor(room, target, 'damaged').filter(eligible);
    if (matches.length) out.push({ token: target, audience: audienceOf(ctx.manager, room, mapId, target), matches });
  }
  for (const helper of ctx.manager.findMap(room, mapId)?.tokens ?? []) {
    if (helper.id === target.id || helper.id === attacker?.id) continue;
    if (isIncapacitated(helper.conditions) || hasCondition(helper.conditions, 'dead')) continue;
    if (!sideMatches(helper, target, 'ally')) continue;
    if (!reactionSlotFree(ctx.manager, room, mapId, helper)) continue;
    const matches = [
      ...hookReactionMatchesFor(room, helper, 'allyDamaged', target),
      ...(wouldDropToZero ? hookReactionMatchesFor(room, helper, 'allyDowned', target) : []),
    ].filter(helperEligible);
    if (!matches.length) continue;
    out.push({ token: helper, audience: audienceOf(ctx.manager, room, mapId, helper), matches });
  }
  return out;
}

/**
 * Применяет выбранную реакцию на урон (хуки damaged / allyDamaged).
 * Возвращает false, если вариант уже недоступен (без траты ресурсов).
 */
export function applyDamageHookReaction(
  ctx: ConnCtx,
  room: Room,
  choice: ReactionChoice,
  state: DamageReactionState,
  context: DamageHookContext
): boolean {
  const parsed = parseHookReactionOptionId(choice.optionId ?? undefined);
  if (!parsed) return false;
  const reactor = ctx.manager.findToken(room, choice.mapId, choice.tokenId);
  if (!reactor) return false;
  const equipped = equippedReactionItem(room, reactor, parsed.itemId);
  if (!equipped) return false;
  const { item, def } = equipped;
  const reaction = def.mechanics.reactions?.find(
    (entry) => entry.id === parsed.reactionId
  );
  if (!reaction) return false;

  if (reaction.hook.kind === 'damaged') {
    if (reactor.id !== context.target.id) return false;
  } else if (reaction.hook.kind === 'allyDamaged') {
    if (reactor.id === context.target.id || reactor.id === context.attacker?.id) return false;
    if (!sideMatches(reactor, context.target, 'ally')) return false;
    if (!withinFeet(room, reactor, context.target, reaction.hook.radiusFeet)) return false;
  } else if (reaction.hook.kind === 'allyDowned') {
    if (reactor.id === context.target.id) return false;
    if (!sideMatches(reactor, context.target, 'ally')) return false;
    if (!withinFeet(room, reactor, context.target, reaction.hook.radiusFeet)) return false;
  } else {
    return false;
  }
  const effects = reactionEffects(reaction);
  if (!effects.length) return false;
  if (reaction.hook.kind === 'allyDowned' && effects.some((effect) => !ALLY_DOWNED_EFFECTS.includes(effect.kind))) {
    return false;
  }
  const applicable = effects.filter((effect) => {
    if (!reactionEffectMatchesDamageType(effect, context.damageTypes)) return false;
    if (needsDamageSource(effect) && !context.attacker) return false;
    if (effect.kind === 'stayAtOneHp' && state.stayAtOne) return false;
    if (effect.kind === 'takeDamage' && state.takeDamage) return false;
    return true;
  });
  if (!applicable.length) return false;
  if (!reactionSlotFree(ctx.manager, room, choice.mapId, reactor)) return false;
  const info = reactionResourceInfo(room, reactor, item.id, reaction);
  if (!info.affordable) return false;
  if (!ctx.manager.spendSlot(room, choice.mapId, reactor, 'reaction')) return false;
  spendReactionResource(ctx, room, choice.mapId, reactor, info);
  logReaction(ctx, room, reactor, def, reaction);

  for (const effect of applicable) {
    switch (effect.kind) {
      case 'reduceDamage': {
        if (effect.damageType && !context.damageTypes.includes(effect.damageType)) break;
        if (effect.zero) {
          state.amount = 0;
          break;
        }
        if (effect.halve) state.amount = Math.floor(state.amount / 2);
        if (effect.value !== undefined) {
          const reduction =
            typeof effect.value === 'number'
              ? Math.max(0, Math.round(effect.value))
              : (() => {
                  const roll = rollDice(effect.value);
                  pushRollMessage(ctx, room, {
                    author: reactor.name,
                    roll,
                    kind: 'plain',
                    params: { subject: `${reaction.name} (−${Math.max(0, roll.total)} урона)` },
                  });
                  return Math.max(0, roll.total);
                })();
          state.amount = Math.max(0, state.amount - reduction);
        }
        break;
      }
      case 'resistDamage': {
        const matchingTypes = effect.damageType ? [effect.damageType] : context.damageTypes;
        if (effect.damageType && !context.damageTypes.includes(effect.damageType)) break;
        applyStatus(
          ctx,
          room,
          context.mapId,
          context.target,
          `item-reaction:${item.id}:${reaction.id}:resist`,
          reactor.id,
          reaction.name,
          {
            modifiers: [
              {
                target: 'damage',
                mode: effect.mode,
                ...(effect.damageType ? { filter: { damageType: effect.damageType } } : {}),
              },
            ],
            duration: effect.duration ?? { type: 'rounds', rounds: 10 },
          }
        );
        const affectsCurrent = matchingTypes.some((type) => context.damageTypes.includes(type));
        if (affectsCurrent) {
          const already = context.existingDefenses.some(
            (defense) =>
              (defense.type === 'resistance' || defense.type === 'immunity') &&
              (defense.damageType === '*' || matchingTypes.includes(defense.damageType))
          );
          if (effect.mode === 'immunity') state.amount = 0;
          else if (!already) state.amount = Math.floor(state.amount / 2);
        }
        break;
      }
      case 'takeDamage':
        state.takeDamage = { tokenId: reactor.id, mapId: choice.mapId };
        break;
      case 'tempHp':
        if (ctx.manager.grantTempHp(room, context.target, Math.max(1, Math.round(effect.amount)))) {
          ctx.emitToken(room, 'token:update', context.mapId, context.target);
        }
        break;
      case 'attackResponse':
        if (context.attacker) {
          applyAttackResponse(ctx, room, choice.mapId, reactor, item.id, reaction, context.attacker, effect);
        }
        break;
      case 'counterAttack':
        if (context.attacker) performCounterAttack(ctx, room, choice.mapId, reactor, context.attacker);
        break;
      case 'applyEffect':
        applyStatus(
          ctx,
          room,
          context.mapId,
          context.target,
          `item-reaction:${item.id}:${reaction.id}`,
          reactor.id,
          reaction.name,
          effect
        );
        break;
      case 'heal':
        applyHealTo(ctx, room, context.mapId, context.target, reaction.name, effect);
        break;
      case 'stayAtOneHp':
        state.stayAtOne = true;
        break;
      case 'moveAlly':
        applyForcedMovement(ctx, room, context.mapId, reactor, context.target, { kind: 'pull', feet: 300 });
        break;
      default:
        break;
    }
  }
  ctx.syncCombat(room, choice.mapId);
  return true;
}

/** Воздействие на цель атаки: спасбросок цели, урон, статус и/или притягивание. */
function applyTargetEffect(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  reactor: Token,
  target: Token,
  itemId: string,
  reaction: ItemHookReactionDef,
  effect: ItemReactionTargetEffectDef
): void {
  const applyOutcome = (saved: boolean): void => {
    if (effect.damage && (!saved || effect.save?.halfDamage === true)) {
      const roll = rollDice(effect.damage.dice);
      const amount = saved ? Math.floor(roll.total / 2) : roll.total;
      const damageType = effect.damage.damageType;
      applyDamage(ctx, {
        target,
        mapId,
        amount,
        damageType,
        roll,
        author: reactor.name,
        kind: 'damage',
        params: { subject: `${reaction.name} · ${target.name}`, damageType },
      });
    }
    if (saved) return;
    if (effect.conditions?.length || effect.modifiers?.length) {
      applyStatus(
        ctx,
        room,
        mapId,
        target,
        `item-reaction:${itemId}:${reaction.id}:target`,
        reactor.id,
        reaction.name,
        effect
      );
    }
    if (effect.pullFeet && ctx.manager.findMap(room, mapId)) {
      applyForcedMovement(ctx, room, mapId, reactor, target, { kind: 'pull', feet: effect.pullFeet });
    }
  };
  if (effect.save) {
    resolveSaveWithReactions(
      ctx,
      room,
      mapId,
      {
        target,
        ability: effect.save.ability,
        dc: effect.save.dc,
        author: reactor.name,
        subject: `${reaction.name} · ${target.name}`,
        damageExpected: !!effect.damage,
      },
      (save) => applyOutcome(save.success)
    );
    return;
  }
  applyOutcome(false);
}

/** Перемещение цели реакции: отбросить/притянуть/сбить с ног, опционально спасбросок. */
function applyMoveTarget(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  reactor: Token,
  target: Token,
  reaction: ItemHookReactionDef,
  effect: Extract<ItemReactionEffect, { kind: 'moveTarget' }>,
  opts: { pullToBearer?: boolean } = {}
): void {
  const applyMove = (): void => {
    if (opts.pullToBearer) {
      // Притянуть вплотную к носителю: шаги к источнику останавливаются у его клетки.
      applyForcedMovement(ctx, room, mapId, reactor, target, { kind: 'pull', feet: 300 });
    } else if (effect.move === 'prone') {
      applyForcedMovement(ctx, room, mapId, reactor, target, { kind: 'push', feet: 0, prone: true });
    } else {
      applyForcedMovement(ctx, room, mapId, reactor, target, {
        kind: effect.move,
        feet: effect.feet ?? 5,
      });
    }
  };
  if (effect.save && !opts.pullToBearer) {
    resolveSaveWithReactions(
      ctx,
      room,
      mapId,
      {
        target,
        ability: effect.save.ability,
        dc: effect.save.dc,
        author: reactor.name,
        subject: `${reaction.name} · ${target.name}`,
        damageExpected: false,
      },
      (save) => {
        if (!save.success) applyMove();
      }
    );
    return;
  }
  applyMove();
}

function applyHealTo(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  target: Token,
  reactionName: string,
  effect: Extract<ItemReactionEffect, { kind: 'heal' }>
): void {
  if (typeof effect.amount === 'number') {
    applyDamage(ctx, {
      target,
      mapId,
      amount: Math.max(1, Math.round(effect.amount)),
      kind: 'heal',
    });
    return;
  }
  const roll = rollDice(effect.amount);
  applyDamage(ctx, {
    target,
    mapId,
    amount: roll.total,
    kind: 'heal',
    roll,
    author: target.name,
    params: { subject: reactionName },
  });
}

function restoreItemResource(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  reactor: Token,
  itemId: string,
  def: ItemDef,
  effect: Extract<ItemReactionEffect, { kind: 'restoreResource' }>
): void {
  const { controllerId: cid, sheet } = sheetOfToken(room, reactor);
  if (cid && sheet) {
    const resources = room.resources[cid]?.resources;
    if (!resources) return;
    if (effect.resource === 'charges') {
      const entry = resources.find((r) => r.key === itemChargeKey(itemId));
      const max = Math.max(1, Math.round(def.charges ?? 0));
      if (!entry || entry.current >= max) return;
      entry.current += 1;
      ctx.emitResources(room, cid);
      return;
    }
    if (!effect.use) return;
    const useId = effect.use;
    const entry = resources.find((r) => r.key === itemUseKey(itemId, useId));
    const slot = def.uses?.find((use) => use.id === useId);
    const max = Math.max(1, Math.round(slot?.max ?? 1));
    if (!entry || entry.current >= max) return;
    entry.current += 1;
    ctx.emitResources(room, cid);
    return;
  }
  const key =
    effect.resource === 'charges'
      ? itemChargeKey(itemId)
      : effect.use
        ? itemUseKey(itemId, effect.use)
        : undefined;
  if (!key || !reactor.itemResources || !(key in reactor.itemResources)) return;
  const max =
    effect.resource === 'charges'
      ? Math.max(1, Math.round(def.charges ?? 0))
      : Math.max(1, Math.round(def.uses?.find((use) => use.id === effect.use)?.max ?? 1));
  if (!restoreTokenItemResource(reactor, key, max, 1)) return;
  ctx.emitToken(room, 'token:update', mapId, reactor);
}

/** Реакции носителя на собственное попадание (hitWithAttack) и крит (critDealt). */
export function collectOffensiveHitHookReactions(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  attacker: Token,
  crit: boolean
): HookReactionMatch[] {
  if (!reactionSlotFree(ctx.manager, room, mapId, attacker)) return [];
  const matches = hookReactionMatchesFor(room, attacker, 'hitWithAttack');
  if (crit) matches.push(...hookReactionMatchesFor(room, attacker, 'critDealt'));
  return matches;
}

export interface OffensiveHitHookContext {
  attacker: Token;
  target: Token;
  mapId: string;
  crit: boolean;
}

/** Применяет реакцию носителя на своё попадание/крит. */
export function applyOffensiveHitHookReaction(
  ctx: ConnCtx,
  room: Room,
  choice: ReactionChoice,
  context: OffensiveHitHookContext
): boolean {
  const parsed = parseHookReactionOptionId(choice.optionId ?? undefined);
  if (!parsed) return false;
  const reactor = ctx.manager.findToken(room, choice.mapId, choice.tokenId);
  if (!reactor || reactor.id !== context.attacker.id) return false;
  const equipped = equippedReactionItem(room, reactor, parsed.itemId);
  if (!equipped) return false;
  const { item, def } = equipped;
  const reaction = def.mechanics.reactions?.find(
    (entry) => entry.id === parsed.reactionId
  );
  if (!reaction) return false;
  const hookKind = reaction.hook.kind;
  if (hookKind === 'critDealt') {
    if (!context.crit) return false;
  } else if (hookKind !== 'hitWithAttack') {
    return false;
  }
  const allowedKinds =
    hookKind === 'hitWithAttack'
      ? ['targetEffect', 'moveTarget']
      : ['targetEffect', 'moveTarget', 'heal', 'tempHp', 'restoreResource'];
  const applicable = reactionEffects(reaction).filter((effect) => allowedKinds.includes(effect.kind));
  if (!applicable.length) return false;
  if (!reactionSlotFree(ctx.manager, room, choice.mapId, reactor)) return false;
  const info = reactionResourceInfo(room, reactor, item.id, reaction);
  if (!info.affordable) return false;
  if (!ctx.manager.spendSlot(room, choice.mapId, reactor, 'reaction')) return false;
  spendReactionResource(ctx, room, choice.mapId, reactor, info);
  logReaction(ctx, room, reactor, def, reaction);

  for (const effect of applicable) {
    switch (effect.kind) {
      case 'targetEffect':
        applyTargetEffect(ctx, room, context.mapId, reactor, context.target, item.id, reaction, effect);
        break;
      case 'moveTarget':
        applyMoveTarget(ctx, room, context.mapId, reactor, context.target, reaction, effect);
        break;
      case 'heal':
        applyHealTo(ctx, room, choice.mapId, reactor, reaction.name, effect);
        break;
      case 'tempHp':
        if (ctx.manager.grantTempHp(room, reactor, Math.max(1, Math.round(effect.amount)))) {
          ctx.emitToken(room, 'token:update', choice.mapId, reactor);
        }
        break;
      case 'restoreResource':
        restoreItemResource(ctx, room, choice.mapId, reactor, item.id, def, effect);
        break;
      default:
        break;
    }
  }
  ctx.syncCombat(room, choice.mapId);
  return true;
}

/** Реакции цели на промах по ней атакой (missedByAttack). */
export function collectMissedByAttackHookReactions(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  target: Token,
  attacker: Token | null,
  fumble = false
): HookReactionMatch[] {
  if (!attacker) return [];
  if (!reactionSlotFree(ctx.manager, room, mapId, target)) return [];
  const matches = hookReactionMatchesFor(room, target, 'missedByAttack');
  if (fumble) matches.push(...hookReactionMatchesFor(room, target, 'enemyFumbled'));
  return matches.filter((match) =>
    reactionEffects(match.reaction).some(
      (effect) => effect.kind === 'counterAttack' || effect.kind === 'attackResponse'
    )
  );
}

export function applyMissedByAttackHookReaction(
  ctx: ConnCtx,
  room: Room,
  choice: ReactionChoice,
  context: { target: Token; attacker: Token | null; fumble?: boolean }
): boolean {
  if (!context.attacker) return false;
  const parsed = parseHookReactionOptionId(choice.optionId ?? undefined);
  if (!parsed) return false;
  const reactor = ctx.manager.findToken(room, choice.mapId, choice.tokenId);
  if (!reactor || reactor.id !== context.target.id) return false;
  const equipped = equippedReactionItem(room, reactor, parsed.itemId);
  if (!equipped) return false;
  const { item, def } = equipped;
  const reaction = def.mechanics.reactions?.find(
    (entry) => entry.id === parsed.reactionId
  );
  if (!reaction) return false;
  if (reaction.hook.kind === 'enemyFumbled') {
    if (!context.fumble) return false;
  } else if (reaction.hook.kind !== 'missedByAttack') {
    return false;
  }
  const applicable = reactionEffects(reaction).filter(
    (effect) => effect.kind === 'counterAttack' || effect.kind === 'attackResponse'
  );
  if (!applicable.length) return false;
  if (!reactionSlotFree(ctx.manager, room, choice.mapId, reactor)) return false;
  const info = reactionResourceInfo(room, reactor, item.id, reaction);
  if (!info.affordable) return false;
  if (!ctx.manager.spendSlot(room, choice.mapId, reactor, 'reaction')) return false;
  spendReactionResource(ctx, room, choice.mapId, reactor, info);
  logReaction(ctx, room, reactor, def, reaction);

  for (const effect of applicable) {
    if (effect.kind === 'attackResponse') {
      applyAttackResponse(ctx, room, choice.mapId, reactor, item.id, reaction, context.attacker, effect);
    } else {
      performCounterAttack(ctx, room, choice.mapId, reactor, context.attacker);
    }
  }
  ctx.syncCombat(room, choice.mapId);
  return true;
}

/** Кандидаты для перенаправления промахнувшейся атаки (враждебные, в радиусе от цели). */
export function missRedirectCandidates(
  room: Room,
  mapId: string,
  attacker: Token,
  from: Token,
  radiusFeet: number
): Token[] {
  return leapCandidates(room, mapId, attacker, from, new Set(), radiusFeet, { hostileOnly: true });
}

/** Реакции атакующего на собственный промах (missWithAttack). */
export function collectMissWithAttackHookReactions(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  attacker: Token,
  target: Token,
  fumble: boolean
): HookReactionMatch[] {
  if (!reactionSlotFree(ctx.manager, room, mapId, attacker)) return [];
  return hookReactionMatchesFor(room, attacker, 'missWithAttack').filter(
    (match) => usableMissAttackEffects(room, mapId, attacker, target, match.reaction, fumble).length > 0
  );
}

const MISS_ATTACK_EFFECT_KINDS = ['rerollAttack', 'addAttackBonus', 'targetEffect', 'redirectAttack'];

function usableMissAttackEffects(
  room: Room,
  mapId: string,
  attacker: Token,
  target: Token,
  reaction: ItemHookReactionDef,
  fumble: boolean
): ItemReactionEffect[] {
  return reactionEffects(reaction).filter((effect) => {
    if (!MISS_ATTACK_EFFECT_KINDS.includes(effect.kind)) return false;
    if (fumble && effect.kind === 'addAttackBonus') return false;
    if (effect.kind === 'redirectAttack') {
      return missRedirectCandidates(room, mapId, attacker, target, effect.radiusFeet).length > 0;
    }
    return true;
  });
}

export type MissAttackHookOutcome =
  | { kind: 'targetEffect' }
  | { kind: 'bonus'; amount: number }
  | { kind: 'reroll'; bonus?: number; advantage?: boolean }
  | { kind: 'redirect'; radiusFeet: number; reactionName: string };

/** Применяет реакцию на собственный промах; возвращает действие для окна промаха. */
export function applyMissWithAttackHookReaction(
  ctx: ConnCtx,
  room: Room,
  choice: ReactionChoice,
  context: { attacker: Token; target: Token; mapId: string }
): MissAttackHookOutcome | null {
  const parsed = parseHookReactionOptionId(choice.optionId ?? undefined);
  if (!parsed) return null;
  const reactor = ctx.manager.findToken(room, choice.mapId, choice.tokenId);
  if (!reactor || reactor.id !== context.attacker.id) return null;
  const equipped = equippedReactionItem(room, reactor, parsed.itemId);
  if (!equipped) return null;
  const { item, def } = equipped;
  const reaction = def.mechanics.reactions?.find(
    (entry) => entry.id === parsed.reactionId
  );
  if (!reaction) return null;
  if (reaction.hook.kind !== 'missWithAttack') return null;
  const applicable = usableMissAttackEffects(
    room,
    choice.mapId,
    reactor,
    context.target,
    reaction,
    false
  );
  if (!applicable.length) return null;
  if (!reactionSlotFree(ctx.manager, room, choice.mapId, reactor)) return null;
  const info = reactionResourceInfo(room, reactor, item.id, reaction);
  if (!info.affordable) return null;
  if (!ctx.manager.spendSlot(room, choice.mapId, reactor, 'reaction')) return null;
  spendReactionResource(ctx, room, choice.mapId, reactor, info);
  logReaction(ctx, room, reactor, def, reaction);

  let bonusTotal = 0;
  let reroll: { bonus: number; advantage: boolean } | undefined;
  let redirect: Extract<ItemReactionEffect, { kind: 'redirectAttack' }> | undefined;
  for (const effect of applicable) {
    if (effect.kind === 'targetEffect') {
      applyTargetEffect(ctx, room, choice.mapId, reactor, context.target, item.id, reaction, effect);
    } else if (effect.kind === 'addAttackBonus') {
      let amount: number;
      if (typeof effect.value === 'number') {
        amount = Math.max(1, Math.round(effect.value));
      } else {
        const roll = rollDice(effect.value);
        amount = Math.max(1, roll.total);
        pushRollMessage(ctx, room, {
          author: reactor.name,
          roll,
          kind: 'plain',
          params: { subject: `${reaction.name} (+${amount} к атаке)` },
        });
      }
      bonusTotal += amount;
    } else if (effect.kind === 'rerollAttack') {
      reroll = {
        bonus: (reroll?.bonus ?? 0) + (effect.bonus ?? 0),
        advantage: (reroll?.advantage ?? false) || effect.advantage === true,
      };
    } else if (effect.kind === 'redirectAttack' && !redirect) {
      redirect = effect;
    }
  }
  ctx.syncCombat(room, choice.mapId);
  if (reroll) {
    const bonus = reroll.bonus + bonusTotal;
    return {
      kind: 'reroll',
      ...(bonus ? { bonus } : {}),
      ...(reroll.advantage ? { advantage: true } : {}),
    };
  }
  if (redirect) return { kind: 'redirect', radiusFeet: redirect.radiusFeet, reactionName: reaction.name };
  if (bonusTotal > 0) return { kind: 'bonus', amount: bonusTotal };
  return { kind: 'targetEffect' };
}

/** Хук 13: реакторы-противники в радиусе, видящие кастера. */
export function collectEnemySpellCastHookReactions(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  caster: Token
): HitHookReactionSource[] {
  const map = ctx.manager.findMap(room, mapId);
  if (!map) return [];
  const out: HitHookReactionSource[] = [];
  for (const reactor of map.tokens) {
    if (reactor.id === caster.id) continue;
    if (!hostileTokens(reactor, caster)) continue;
    if (isIncapacitated(reactor.conditions) || hasCondition(reactor.conditions, 'dead')) continue;
    if (!reactionSlotFree(ctx.manager, room, mapId, reactor)) continue;
    if (!reactionCanSee(room, mapId, reactor, caster)) continue;
    const matches = hookReactionMatchesFor(room, reactor, 'enemySpellCast', caster);
    if (!matches.length) continue;
    out.push({ token: reactor, audience: audienceOf(ctx.manager, room, mapId, reactor), matches });
  }
  return out;
}

export interface SpellCastHookContext {
  mapId: string;
  caster: Token;
  spellKey: string;
  spellName: string;
}

export type SpellCastHookOutcome =
  | { kind: 'proceed' }
  | { kind: 'cancelled' }
  | { kind: 'after'; run: () => void };

/** Применяет выбранную реакцию на каст (хук 13). null — вариант не относится к предметам. */
export function applySpellCastHookReaction(
  ctx: ConnCtx,
  room: Room,
  choice: ReactionChoice,
  context: SpellCastHookContext
): SpellCastHookOutcome | null {
  const parsed = parseHookReactionOptionId(choice.optionId ?? undefined);
  if (!parsed) return null;
  const reactor = ctx.manager.findToken(room, choice.mapId, choice.tokenId);
  if (!reactor) return null;
  const equipped = equippedReactionItem(room, reactor, parsed.itemId);
  if (!equipped) return null;
  const { item, def } = equipped;
  const reaction = def.mechanics.reactions?.find((entry) => entry.id === parsed.reactionId);
  if (!reaction) return null;
  if (reaction.hook.kind !== 'enemySpellCast') return null;
  const spellEffects = reactionEffects(reaction);
  const allowedKinds = ['interruptSpell', 'absorbSpell', 'attackResponse'];
  if (!spellEffects.length || spellEffects.some((effect) => !allowedKinds.includes(effect.kind))) {
    return null;
  }
  const caster = ctx.manager.findToken(room, context.mapId, context.caster.id) ?? context.caster;
  if (reactor.id === caster.id || !hostileTokens(reactor, caster)) return null;
  if (!withinFeet(room, reactor, caster, reaction.hook.radiusFeet)) return null;
  if (!reactionCanSee(room, context.mapId, reactor, caster)) return null;
  if (
    isIncapacitated(reactor.conditions) ||
    hasCondition(reactor.conditions, 'dead') ||
    !reactionSlotFree(ctx.manager, room, choice.mapId, reactor)
  ) {
    return null;
  }
  const info = reactionResourceInfo(room, reactor, item.id, reaction);
  if (!info.affordable) return null;
  if (!ctx.manager.spendSlot(room, choice.mapId, reactor, 'reaction')) return null;
  spendReactionResource(ctx, room, choice.mapId, reactor, info);
  logReaction(ctx, room, reactor, def, reaction);

  const absorb = spellEffects.filter(
    (effect): effect is Extract<ItemReactionEffect, { kind: 'absorbSpell' }> => effect.kind === 'absorbSpell'
  );
  const interrupts = spellEffects.filter(
    (effect): effect is Extract<ItemReactionEffect, { kind: 'interruptSpell' }> =>
      effect.kind === 'interruptSpell'
  );
  const responses = spellEffects.filter(
    (effect): effect is Extract<ItemReactionEffect, { kind: 'attackResponse' }> =>
      effect.kind === 'attackResponse'
  );
  if (absorb.length) {
    for (const effect of absorb) {
      if (effect.tempHp !== undefined) {
        if (ctx.manager.grantTempHp(room, reactor, Math.max(1, Math.round(effect.tempHp)))) {
          ctx.emitToken(room, 'token:update', choice.mapId, reactor);
        }
      } else if (effect.restore) {
        restoreItemResource(ctx, room, choice.mapId, reactor, item.id, def, {
          kind: 'restoreResource',
          resource: effect.restore,
          ...(effect.use ? { use: effect.use } : {}),
        });
      }
    }
    ctx.systemMessage(room, {
      code: 'reactions.itemSpellAbsorbed',
      params: { name: reactor.name, caster: caster.name, spell: context.spellName },
    });
    ctx.syncCombat(room, choice.mapId);
    return { kind: 'cancelled' };
  }

  for (const effect of interrupts) {
    const mod = casterStatsFor(room, caster, context.spellKey)?.mod ?? 0;
    const roll = rollDice(d20Expr(mod));
    pushRollMessage(ctx, room, {
      author: caster.name,
      roll,
      kind: 'check',
      params: { subject: `${reaction.name}: ${caster.name} (СЛ ${effect.dc})` },
    });
    if (roll.total < effect.dc) {
      ctx.systemMessage(room, {
        code: 'reactions.itemSpellInterrupted',
        params: { name: reactor.name, caster: caster.name, spell: context.spellName },
      });
      ctx.syncCombat(room, choice.mapId);
      return { kind: 'cancelled' };
    }
  }

  if (responses.length) {
    // Ответ кастеру — после разрешения заклинания.
    const itemId = item.id;
    const casterId = caster.id;
    const reactorId = reactor.id;
    const targetMapId = context.mapId;
    return {
      kind: 'after',
      run: () => {
        const currentRoom = ctx.getRoom();
        if (!currentRoom) return;
        const r = ctx.manager.findToken(currentRoom, choice.mapId, reactorId);
        const c = ctx.manager.findToken(currentRoom, targetMapId, casterId);
        if (!r || !c) return;
        for (const responseEffect of responses) {
          applyAttackResponse(ctx, currentRoom, targetMapId, r, itemId, reaction, c, responseEffect);
        }
        ctx.syncCombat(currentRoom, targetMapId);
      },
    };
  }
  ctx.syncCombat(room, choice.mapId);
  return { kind: 'proceed' };
}

/** Хук 14: применяет выбранную реакцию на выход противника из зоны контроля. */
export function applyLeaveReachHookReaction(
  ctx: ConnCtx,
  room: Room,
  choice: ReactionChoice,
  context: { mapId: string; mover: Token; path: { x: number; y: number }[] }
): boolean {
  const parsed = parseHookReactionOptionId(choice.optionId ?? undefined);
  if (!parsed) return false;
  const reactor = ctx.manager.findToken(room, choice.mapId, choice.tokenId);
  if (!reactor) return false;
  const equipped = equippedReactionItem(room, reactor, parsed.itemId);
  if (!equipped) return false;
  const { item, def } = equipped;
  const reaction = def.mechanics.reactions?.find((entry) => entry.id === parsed.reactionId);
  if (!reaction) return false;
  if (reaction.hook.kind !== 'enemyLeavesReach') return false;
  const applicable = reactionEffects(reaction).filter(
    (effect) =>
      effect.kind === 'counterAttack' || effect.kind === 'stopMovement' || effect.kind === 'moveTarget'
  );
  if (!applicable.length) return false;
  const mover = ctx.manager.findToken(room, context.mapId, context.mover.id) ?? context.mover;
  if (mover.id === reactor.id || !hostileTokens(reactor, mover)) return false;
  if (
    isIncapacitated(reactor.conditions) ||
    hasCondition(reactor.conditions, 'dead') ||
    !reactionSlotFree(ctx.manager, room, choice.mapId, reactor)
  ) {
    return false;
  }
  const info = reactionResourceInfo(room, reactor, item.id, reaction);
  if (!info.affordable) return false;
  if (!ctx.manager.spendSlot(room, choice.mapId, reactor, 'reaction')) return false;
  spendReactionResource(ctx, room, choice.mapId, reactor, info);
  logReaction(ctx, room, reactor, def, reaction);

  for (const effect of applicable) {
    if (effect.kind === 'counterAttack') {
      performCounterAttack(ctx, room, choice.mapId, reactor, mover);
      ctx.syncCombat(room, choice.mapId);
      continue;
    }
    if (effect.kind === 'moveTarget') {
      applyMoveTarget(ctx, room, context.mapId, reactor, mover, reaction, effect, {
        pullToBearer: effect.move === 'pull',
      });
      ctx.syncCombat(room, choice.mapId);
      continue;
    }
    const stop = (): void => {
      const map = ctx.manager.findMap(room, context.mapId);
      if (!map) return;
      const size = gridSizeOfMap(map);
      let stopPoint: { x: number; y: number } | undefined;
      for (let i = 0; i < context.path.length - 1; i++) {
        const before = gridDistanceFeet(
          { ...context.path[i]!, w: mover.w, h: mover.h },
          reactor,
          size
        );
        const after = gridDistanceFeet(
          { ...context.path[i + 1]!, w: mover.w, h: mover.h },
          reactor,
          size
        );
        if (before <= 5 && after > 5) {
          stopPoint = context.path[i]!;
          break;
        }
      }
      if (stopPoint) {
        mover.x = stopPoint.x;
        mover.y = stopPoint.y;
      }
      const id = randomUUID();
      const duration: EffectDuration = { type: 'endOfTurn', of: 'target' };
      ctx.manager.applyEffect(room, mover, {
        id,
        name: reaction.name,
        sourceKey: `item-reaction:${item.id}:${reaction.id}:stop`,
        sourceId: reactor.id,
        duration,
        modifiers: [{ id: `${id}:m0`, target: 'speed', mode: 'multiply', value: 0 }],
      });
      ctx.emitToken(room, 'token:update', context.mapId, mover);
      ctx.syncCombat(room, choice.mapId);
    };
    if (effect.save) {
      resolveSaveWithReactions(
        ctx,
        room,
        context.mapId,
        {
          target: mover,
          ability: effect.save.ability,
          dc: effect.save.dc,
          author: reactor.name,
          subject: `${reaction.name} · ${mover.name}`,
          damageExpected: false,
        },
        (save) => {
          if (!save.success) stop();
        }
      );
    } else {
      stop();
    }
  }
  return true;
}

/** Хук 15: реакторы-противники в радиусе от павшего врага. */
export function collectEnemyDiedHookReactions(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  deadToken: Token
): HitHookReactionSource[] {
  const map = ctx.manager.findMap(room, mapId);
  if (!map) return [];
  const out: HitHookReactionSource[] = [];
  for (const bearer of map.tokens) {
    if (bearer.id === deadToken.id) continue;
    if (!hostileTokens(bearer, deadToken)) continue;
    if (isIncapacitated(bearer.conditions) || hasCondition(bearer.conditions, 'dead')) continue;
    if (!reactionSlotFree(ctx.manager, room, mapId, bearer)) continue;
    const matches = hookReactionMatchesFor(room, bearer, 'enemyDied', deadToken);
    if (!matches.length) continue;
    out.push({ token: bearer, audience: audienceOf(ctx.manager, room, mapId, bearer), matches });
  }
  return out;
}

/** Открывает окно реакций на смерть противника в радиусе (хук 15). */
export function triggerEnemyDiedHookReactions(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  deadToken: Token
): void {
  const sources = collectEnemyDiedHookReactions(ctx, room, mapId, deadToken);
  if (!sources.length) return;
  const offers: ReactionOfferInput[] = sources.map((source) => ({
    token: source.token,
    audience: source.audience,
    options: source.matches.map(hookReactionOption),
    apply: (choice: ReactionChoice): boolean => {
      const currentRoom = ctx.getRoom();
      if (currentRoom && choice.optionId) {
        applyEnemyDiedHookReaction(ctx, currentRoom, choice, { mapId, deadToken });
      }
      return true;
    },
  }));
  openReactionWindow(ctx, room, {
    mapId,
    trigger: 'enemyDied',
    sourceName: deadToken.name,
    offers,
    done: () => {
      const currentRoom = ctx.getRoom();
      if (currentRoom) ctx.syncCombat(currentRoom, mapId);
    },
  });
}

function applyEnemyDiedHookReaction(
  ctx: ConnCtx,
  room: Room,
  choice: ReactionChoice,
  context: { mapId: string; deadToken: Token }
): boolean {
  const parsed = parseHookReactionOptionId(choice.optionId ?? undefined);
  if (!parsed) return false;
  const reactor = ctx.manager.findToken(room, choice.mapId, choice.tokenId);
  if (!reactor) return false;
  const equipped = equippedReactionItem(room, reactor, parsed.itemId);
  if (!equipped) return false;
  const { item, def } = equipped;
  const reaction = def.mechanics.reactions?.find((entry) => entry.id === parsed.reactionId);
  if (!reaction) return false;
  if (reaction.hook.kind !== 'enemyDied') return false;
  const allowed = ['heal', 'tempHp', 'burst', 'applyEffect', 'summon', 'empowerNextAttack'];
  const applicable = reactionEffects(reaction).filter((effect) => allowed.includes(effect.kind));
  if (!applicable.length) return false;
  const deadToken = ctx.manager.findToken(room, context.mapId, context.deadToken.id);
  if (!deadToken) return false;
  if (reactor.id === deadToken.id || !hostileTokens(reactor, deadToken)) return false;
  if (!withinFeet(room, reactor, deadToken, reaction.hook.radiusFeet)) return false;
  if (
    isIncapacitated(reactor.conditions) ||
    hasCondition(reactor.conditions, 'dead') ||
    !reactionSlotFree(ctx.manager, room, choice.mapId, reactor)
  ) {
    return false;
  }
  const info = reactionResourceInfo(room, reactor, item.id, reaction);
  if (!info.affordable) return false;
  if (!ctx.manager.spendSlot(room, choice.mapId, reactor, 'reaction')) return false;
  spendReactionResource(ctx, room, choice.mapId, reactor, info);
  logReaction(ctx, room, reactor, def, reaction);

  for (const effect of applicable) {
    switch (effect.kind) {
      case 'heal':
        applyHealTo(ctx, room, context.mapId, reactor, reaction.name, effect);
        break;
      case 'tempHp':
        if (ctx.manager.grantTempHp(room, reactor, Math.max(1, Math.round(effect.amount)))) {
          ctx.emitToken(room, 'token:update', context.mapId, reactor);
        }
        break;
      case 'applyEffect':
        applyStatus(
          ctx,
          room,
          context.mapId,
          reactor,
          `item-reaction:${item.id}:${reaction.id}`,
          reactor.id,
          reaction.name,
          effect
        );
        break;
      case 'burst':
        applyDeathBurst(ctx, room, context.mapId, reactor, deadToken, item.id, reaction, effect);
        break;
      case 'summon': {
        const libraryItem = room.library.find((entry) => entry.id === effect.libraryItemId);
        if (libraryItem && !libraryItem.isPlayerToken) {
          runSummon(ctx, {
            caster: reactor,
            mapId: context.mapId,
            level: 1,
            def: { libraryItemId: effect.libraryItemId, duration: { type: 'permanent' }, initiative: 'own' },
            stats: null,
            origin: { x: deadToken.x, y: deadToken.y },
          });
        }
        break;
      }
      case 'empowerNextAttack': {
        const id = randomUUID();
        const modifiers: EffectInstance['modifiers'] = [];
        if (effect.damage) {
          modifiers.push({
            id: `${id}:dmg`,
            target: 'damage',
            mode: 'add',
            value: `${effect.damage.dice}${effect.damage.damageType}`,
          });
        }
        if (effect.attackBonus !== undefined) {
          modifiers.push({ id: `${id}:atk`, target: 'attack', mode: 'add', value: effect.attackBonus });
        }
        if (effect.advantage) {
          modifiers.push({ id: `${id}:adv`, target: 'attack', mode: 'advantage' });
        }
        if (modifiers.length) {
          ctx.manager.applyEffect(room, reactor, {
            id,
            name: reaction.name,
            sourceKey: `item-reaction:${item.id}:${reaction.id}`,
            sourceId: reactor.id,
            duration: { type: 'permanent' },
            modifiers,
            consumeOnAttackRoll: true,
          });
          ctx.emitToken(room, 'token:update', context.mapId, reactor);
        }
        break;
      }
      default:
        break;
    }
  }
  ctx.syncCombat(room, context.mapId);
  return true;
}

function applyDeathBurst(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  reactor: Token,
  deadToken: Token,
  itemId: string,
  reaction: ItemHookReactionDef,
  effect: Extract<ItemReactionEffect, { kind: 'burst' }>
): void {
  const map = ctx.manager.findMap(room, mapId);
  if (!map) return;
  const targets = map.tokens.filter(
    (token) =>
      token.id !== deadToken.id &&
      token.id !== reactor.id &&
      !hasCondition(token.conditions, 'dead') &&
      hostileTokens(reactor, token) &&
      withinFeet(room, deadToken, token, effect.radiusFeet)
  );
  if (!targets.length) return;
  const damageRoll = rollDice(effect.damage.dice);
  pushRollMessage(ctx, room, {
    author: reactor.name,
    roll: damageRoll,
    kind: 'damage',
    params: { subject: `${reaction.name} · ${deadToken.name}`, damageType: effect.damage.damageType },
  });
  const applyTarget = (index: number): void => {
    const currentRoom = ctx.getRoom();
    if (!currentRoom) return;
    const target = targets[index];
    if (!target) return;
    const applyOutcome = (saved: boolean): void => {
      const roomNow = ctx.getRoom();
      if (!roomNow) return;
      const targetNow = ctx.manager.findToken(roomNow, mapId, target.id);
      if (targetNow) {
        if (!saved || effect.save?.halfDamage === true) {
          const amount = saved ? Math.floor(damageRoll.total / 2) : damageRoll.total;
          if (amount > 0) {
            applyDamage(ctx, {
              target: targetNow,
              mapId,
              amount,
              damageType: effect.damage.damageType,
            });
          }
        }
        if (!saved && effect.conditions?.length) {
          applyStatus(
            ctx,
            roomNow,
            mapId,
            targetNow,
            `item-reaction:${itemId}:${reaction.id}:target`,
            reactor.id,
            reaction.name,
            {
              conditions: effect.conditions,
              duration: effect.duration ?? { type: 'rounds', rounds: 10 },
            }
          );
        }
      }
      applyTarget(index + 1);
    };
    if (effect.save) {
      resolveSaveWithReactions(
        ctx,
        currentRoom,
        mapId,
        {
          target,
          ability: effect.save.ability,
          dc: effect.save.dc,
          author: reactor.name,
          subject: `${reaction.name} · ${target.name}`,
          damageExpected: true,
        },
        (save) => applyOutcome(save.success)
      );
    } else {
      applyOutcome(false);
    }
  };
  applyTarget(0);
}
