import type { AbilityKey, AbilityTriggerKind, ActionDef, InventoryItem, Token } from 'shared/domain';
import {
  findItemDef,
  hasTokenItemResource,
  itemChargeKey,
  itemTriggerAutomation,
  monsterAbilityAutomation,
  monsterStats,
  spendTokenItemResource,
} from 'shared/rules';
import { rollDice } from 'shared';
import type { Room } from '../roomTypes';
import { hasResourceFor, sheetOfToken } from '../rooms';
import type { ConnCtx } from './context';
import { executeAutomation } from './automation';
import { markUsedThisTurn, usedThisTurn } from './turnMarks';

/** Токены, чьи триггерные способности/предметы сейчас исполняются (защита от самозацикливания). */
const running = new Set<string>();

export interface AbilityTriggerOptions {
  /** Характеристика спасброска для фильтра `saveFailed`; задаётся хуком спасброска. */
  ability?: AbilityKey;
  attacker?: Token | null;
}

function tokenInventory(room: Room, token: Token): InventoryItem[] | undefined {
  const { controllerId: cid, sheet } = sheetOfToken(room, token);
  if (sheet) return sheet.inventory;
  return cid ? undefined : token.inventory;
}

function hasItemCharges(room: Room, token: Token, key: string, amount: number): boolean {
  const { controllerId: cid, sheet } = sheetOfToken(room, token);
  return cid && sheet ? hasResourceFor(room, cid, key, amount) : hasTokenItemResource(token, key, amount);
}

function spendItemCharges(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  token: Token,
  key: string,
  amount: number
): void {
  const { controllerId: cid, sheet } = sheetOfToken(room, token);
  if (cid && sheet) {
    ctx.manager.spendResource(room, cid, key, amount);
    ctx.emitResources(room, cid);
    return;
  }
  if (spendTokenItemResource(token, key, amount)) ctx.emitToken(room, 'token:update', mapId, token);
}

function applyTriggerTempHp(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  token: Token,
  feature: string,
  formula: string | undefined
): void {
  if (!formula) return;
  let amount: number;
  try {
    amount = rollDice(formula).total;
  } catch {
    return;
  }
  if (amount <= 0) return;
  if (!ctx.manager.grantTempHp(room, token, amount)) return;
  const cid = ctx.manager.controllerOfToken(room, token);
  if (cid) ctx.emitResources(room, cid);
  ctx.emitToken(room, 'token:update', mapId, token);
  ctx.systemMessage(room, {
    code: 'automation.tempHp',
    params: { name: token.name, feature, targets: `${token.name} +${amount} врем. HP` },
  });
}

/**
 * Автосрабатывание триггеров: способности боссов (`MonsterAbilityDef.trigger`) и
 * триггеры надетых предметов (`ItemTriggerDef`) — «при уроне/смерти/попадании/
 * провале сейва», без окна реакции. Цели собираются в радиусе вокруг токена.
 */
export function runAbilityTriggers(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  token: Token,
  trigger: AbilityTriggerKind,
  opts: AbilityTriggerOptions = {}
): void {
  if (running.has(token.id)) return;
  running.add(token.id);
  try {
    const actions: ActionDef[] = (token.statblock?.actions ?? []).filter(
      (a) => a.ability?.trigger === trigger
    );
    for (const action of actions) {
      const ability = action.ability;
      if (!ability) continue;
      if (trigger === 'saveFailed' && ability.triggerAbility && ability.triggerAbility !== opts.ability) continue;
      const def = monsterAbilityAutomation(action);
      if (!def) continue;
      // Триггерные атаки не поддерживаем: их окна реакций асинхронны и рвут цепочку урона.
      if (def.resolution === 'attack') continue;
      const mark = `trigger:${token.id}:ability:${action.id}`;
      if (ability.oncePerTurn && usedThisTurn(room, mapId, mark)) continue;
      if (ability.oncePerTurn) markUsedThisTurn(ctx, room, mapId, mark);
      applyTriggerTempHp(ctx, room, mapId, token, action.name, ability.tempHp);
      executeAutomation(ctx, {
        caster: token,
        mapId,
        def,
        targets: [],
        stats: monsterStats(token.statblock, ability),
        author: token.name,
      });
    }

    for (const item of tokenInventory(room, token) ?? []) {
      if (!item.equipped) continue;
      const def = findItemDef(item.key, room.customItems);
      const triggers = def?.mechanics.triggers;
      if (!def || !triggers?.length) continue;
      for (const tr of triggers) {
        if (tr.trigger !== trigger) continue;
        if (trigger === 'saveFailed' && tr.triggerAbility && tr.triggerAbility !== opts.ability) continue;
        const cost = Math.max(0, Math.round(tr.chargeCost ?? 0));
        const chargeKey = itemChargeKey(item.id);
        if (cost > 0 && !hasItemCharges(room, token, chargeKey, cost)) continue;
        const mark = `trigger:${token.id}:item:${item.id}:${tr.id}`;
        if (tr.oncePerTurn && usedThisTurn(room, mapId, mark)) continue;
        const label = tr.name?.trim() || def.name;
        if (cost > 0) spendItemCharges(ctx, room, mapId, token, chargeKey, cost);
        if (tr.oncePerTurn) markUsedThisTurn(ctx, room, mapId, mark);
        applyTriggerTempHp(ctx, room, mapId, token, label, tr.tempHp);
        const hasTargets = !!(tr.damage || tr.effects?.length || tr.force);
        const hasSelfEffects = !!tr.selfEffects?.length;
        if (hasTargets || hasSelfEffects) {
          executeAutomation(ctx, {
            caster: token,
            mapId,
            def: itemTriggerAutomation(item.id, tr, def.name),
            targets: [],
            stats: monsterStats(token.statblock, { save: tr.save, dc: tr.dc }),
            author: token.name,
          });
        }
      }
    }
  } finally {
    running.delete(token.id);
  }
}
