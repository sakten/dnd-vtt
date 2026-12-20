import type {
  ItemDef,
  ItemHookReactionDef,
  ItemReactionEffect,
  ItemReactionHook,
  ItemReactionStatusDef,
  ReactionOption,
  Token,
} from 'shared/domain';
import { isHookItemReaction } from 'shared/domain';
import {
  findItemDef,
  isIncapacitated,
  itemChargeKey,
  itemEffectToAutomation,
  itemUseKey,
  sideMatches,
} from 'shared/rules';
import { rollDice } from 'shared';
import type { Room } from '../roomTypes';
import { hasResourceFor, sheetOfToken, withinFeet } from '../rooms';
import { audienceOf, reactionSlotFree, type ReactionChoice } from '../room/reactionRules';
import type { ConnCtx } from './context';
import { applyDamage } from './damage';
import { applyEffectTo } from './effectsApply';
import { pushRollMessage, pushSaveMessage } from './messages';
import { performCounterAttack } from './reactions/opportunity';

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

interface ResourceInfo {
  affordable: boolean;
  resource?: { key: string; cost: number; left: number };
}

function reactionResourceInfo(
  room: Room,
  controllerId: string,
  itemId: string,
  reaction: ItemHookReactionDef
): ResourceInfo {
  if (reaction.use) {
    const key = itemUseKey(itemId, reaction.use);
    const entry = room.resources[controllerId]?.resources.find((r) => r.key === key);
    if (!entry || entry.current < 1 || !hasResourceFor(room, controllerId, key, 1)) return { affordable: false };
    return { affordable: true, resource: { key, cost: 1, left: entry.current } };
  }
  const cost = Math.max(0, Math.round(reaction.chargeCost ?? 0));
  if (cost > 0) {
    const key = itemChargeKey(itemId);
    const entry = room.resources[controllerId]?.resources.find((r) => r.key === key);
    if (!entry || entry.current < cost || !hasResourceFor(room, controllerId, key, cost)) {
      return { affordable: false };
    }
    return { affordable: true, resource: { key, cost, left: entry.current } };
  }
  return { affordable: true };
}

/** Доступные реакции токена под хук (с учётом зарядов/использований). */
export function hookReactionMatchesFor(
  room: Room,
  token: Token,
  hookKind: ItemReactionHook['kind'],
  protectedToken?: Token
): HookReactionMatch[] {
  const { controllerId: cid, sheet } = sheetOfToken(room, token);
  if (!cid || !sheet) return [];
  const out: HookReactionMatch[] = [];
  for (const item of sheet.inventory ?? []) {
    if (!item.equipped) continue;
    const def = findItemDef(item.key, room.customItems);
    if (!def) continue;
    for (const reaction of def.mechanics.reactions ?? []) {
      if (!isHookItemReaction(reaction) || reaction.hook.kind !== hookKind) continue;
      if (reaction.hook.kind === 'allyHitByAttack' || reaction.hook.kind === 'allyDamaged') {
        if (!protectedToken) continue;
        if (!withinFeet(room, token, protectedToken, reaction.hook.radiusFeet)) continue;
      }
      const info = reactionResourceInfo(room, cid, item.id, reaction);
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
  return itemEffectToAutomation(name, {
    duration: status.duration ?? { type: 'rounds', rounds: 10 },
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
  let saved = false;
  if (effect.save) {
    const save = ctx.manager.rollSave(room, attacker, effect.save.ability, effect.save.dc);
    pushSaveMessage(ctx, room, {
      author: reactor.name,
      subject: `${reactionName} · ${attacker.name}`,
      roll: save.roll,
      success: save.success,
    });
    saved = save.success;
  }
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
  const { controllerId: cid, sheet } = sheetOfToken(room, reactor);
  if (!cid || !sheet) return false;
  const item = sheet.inventory?.find((entry) => entry.id === parsed.itemId && entry.equipped);
  const def = item ? findItemDef(item.key, room.customItems) : undefined;
  const reaction = def?.mechanics.reactions?.find(
    (entry) => isHookItemReaction(entry) && entry.id === parsed.reactionId
  );
  if (!item || !def || !reaction || !isHookItemReaction(reaction)) return false;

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
  if (
    reaction.effect.kind !== 'negateCrit' &&
    !reactionEffectMatchesDamageType(reaction.effect, context.damageType ? [context.damageType] : [])
  ) {
    return false;
  }
  if (reaction.effect.kind === 'takeHit' && mods.takeHit) return false;
  if (!reactionSlotFree(ctx.manager, room, choice.mapId, reactor)) return false;
  const info = reactionResourceInfo(room, cid, item.id, reaction);
  if (!info.affordable) return false;
  if (!ctx.manager.spendSlot(room, choice.mapId, reactor, 'reaction')) return false;
  if (info.resource) {
    ctx.manager.spendResource(room, cid, info.resource.key, info.resource.cost);
    ctx.emitResources(room, cid);
  }
  logReaction(ctx, room, reactor, def, reaction);

  const effect = reaction.effect;
  switch (effect.kind) {
    case 'acBonus':
      mods.extraAc = (mods.extraAc ?? 0) + effect.amount;
      break;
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
}

function needsDamageSource(effect: ItemReactionEffect): boolean {
  return effect.kind === 'attackResponse' || effect.kind === 'counterAttack';
}

/** Доступные реакции токенов на получение урона (хуки damaged / allyDamaged). */
export function collectDamageHookReactions(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  target: Token,
  attacker: Token | null,
  damageTypes: readonly string[]
): HitHookReactionSource[] {
  const out: HitHookReactionSource[] = [];
  const eligible = (match: HookReactionMatch) =>
    reactionEffectMatchesDamageType(match.reaction.effect, damageTypes) &&
    (!!attacker || !needsDamageSource(match.reaction.effect));
  if (!isIncapacitated(target.conditions) && reactionSlotFree(ctx.manager, room, mapId, target)) {
    const matches = hookReactionMatchesFor(room, target, 'damaged').filter(eligible);
    if (matches.length) out.push({ token: target, audience: audienceOf(ctx.manager, room, mapId, target), matches });
  }
  for (const helper of ctx.manager.findMap(room, mapId)?.tokens ?? []) {
    if (helper.id === target.id || helper.id === attacker?.id) continue;
    if (isIncapacitated(helper.conditions)) continue;
    if (!sideMatches(helper, target, 'ally')) continue;
    if (!reactionSlotFree(ctx.manager, room, mapId, helper)) continue;
    const matches = hookReactionMatchesFor(room, helper, 'allyDamaged', target).filter(eligible);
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
  const { controllerId: cid, sheet } = sheetOfToken(room, reactor);
  if (!cid || !sheet) return false;
  const item = sheet.inventory?.find((entry) => entry.id === parsed.itemId && entry.equipped);
  const def = item ? findItemDef(item.key, room.customItems) : undefined;
  const reaction = def?.mechanics.reactions?.find(
    (entry) => isHookItemReaction(entry) && entry.id === parsed.reactionId
  );
  if (!item || !def || !reaction || !isHookItemReaction(reaction)) return false;

  if (reaction.hook.kind === 'damaged') {
    if (reactor.id !== context.target.id) return false;
  } else if (reaction.hook.kind === 'allyDamaged') {
    if (reactor.id === context.target.id || reactor.id === context.attacker?.id) return false;
    if (!sideMatches(reactor, context.target, 'ally')) return false;
    if (!withinFeet(room, reactor, context.target, reaction.hook.radiusFeet)) return false;
  } else {
    return false;
  }
  if (!reactionEffectMatchesDamageType(reaction.effect, context.damageTypes)) return false;
  if (needsDamageSource(reaction.effect) && !context.attacker) return false;
  if (reaction.effect.kind === 'takeDamage' && state.takeDamage) return false;
  if (!reactionSlotFree(ctx.manager, room, choice.mapId, reactor)) return false;
  const info = reactionResourceInfo(room, cid, item.id, reaction);
  if (!info.affordable) return false;
  if (!ctx.manager.spendSlot(room, choice.mapId, reactor, 'reaction')) return false;
  if (info.resource) {
    ctx.manager.spendResource(room, cid, info.resource.key, info.resource.cost);
    ctx.emitResources(room, cid);
  }
  logReaction(ctx, room, reactor, def, reaction);

  const effect = reaction.effect;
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
    default:
      break;
  }
  ctx.syncCombat(room, choice.mapId);
  return true;
}
