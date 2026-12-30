import { rollDice } from 'shared';
import type { AttackEntry, ItemDef, ItemOnHitConditionDef, ItemOnHitDef, Token } from 'shared/domain';
import {
  findItemDef,
  hasTokenItemResource,
  itemChargeKey,
  itemEffectToAutomation,
  itemUseKey,
  restrictionsFor,
  scaleItemDiceByCharges,
  spendTokenItemResource,
} from 'shared/rules';
import { hasResourceFor, sheetOfToken } from '../rooms';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { applyEffectTo } from './effectsApply';
import { resolveSaveWithReactions } from './saveReactions';
import { applyDamage } from './damage';
import { applyForcedMovement } from './force';
import { creatureTypeOf } from '../room/actor';
import type { ChoiceRider } from './attackRiders';

/** Контекст попадания для условий on-hit (крит, тип цели, bloodied). */
export interface ItemOnHitContext {
  target?: Token | null;
  crit?: boolean;
  nat20?: boolean;
  targetType?: string;
}

/** Выполнены ли условия райдера (крит/нат. 20, тип цели, bloodied). */
export function itemOnHitConditionMatches(
  condition: ItemOnHitConditionDef | undefined,
  ctx: ItemOnHitContext,
  room: Room
): boolean {
  if (!condition) return true;
  if (condition.crit === 'any' && !ctx.crit) return false;
  if (condition.crit === 'nat20' && !ctx.nat20) return false;
  const target = ctx.target;
  const type = ctx.targetType ?? (target ? creatureTypeOf(room, target) : undefined);
  if (condition.targetTypes?.length && (!type || !condition.targetTypes.includes(type))) return false;
  if (condition.excludeTargetTypes?.length && type && condition.excludeTargetTypes.includes(type)) return false;
  if (condition.bloodied) {
    if (!target) return false;
    const max = Number(target.hpMax);
    if (!(max > 0) || (target.hpCurrent ?? 0) * 2 > max) return false;
  }
  return true;
}

const ON_HIT_PREFIX = 'irider:';

/** id варианта окна попадания: `irider:<itemId>:<riderId>[@<charges>]`. */
export function itemOnHitOptionId(itemId: string, riderId: string, charges = 0): string {
  return `${ON_HIT_PREFIX}${itemId}:${riderId}${charges > 0 ? `@${charges}` : ''}`;
}

export function parseItemOnHitOptionId(
  id: string
): { itemId: string; riderId: string; charges: number } | null {
  if (!id.startsWith(ON_HIT_PREFIX)) return null;
  const rest = id.slice(ON_HIT_PREFIX.length);
  const colon = rest.indexOf(':');
  if (colon <= 0 || colon >= rest.length - 1) return null;
  const itemId = rest.slice(0, colon);
  const tail = rest.slice(colon + 1);
  const at = tail.lastIndexOf('@');
  const riderId = at > 0 ? tail.slice(0, at) : tail;
  const parsed = at > 0 ? Number(tail.slice(at + 1)) : 0;
  const charges = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
  return { itemId, riderId, charges };
}

function optionName(base: string, rider: ItemOnHitDef, n: number): string {
  const parts: string[] = [];
  if (rider.damage) {
    const dice = rider.damage.perCharge ? scaleItemDiceByCharges(rider.damage.dice, n) : rider.damage.dice;
    parts.push(`+${dice} ${rider.damage.damageType}`);
  }
  if (rider.save) parts.push(`${rider.save.ability.toUpperCase()} ${rider.save.dc}`);
  if (rider.heal) parts.push(`heal ${rider.heal}`);
  if (rider.pushFeet) parts.push(`push ${rider.pushFeet} ft`);
  if (rider.bonusAction) parts.push('bonus action');
  return parts.length ? `${base} (${parts.join(', ')})` : base;
}

function bonusActionAvailable(
  ctx: ConnCtx,
  room: Room,
  mapId: string | null,
  token: Token
): boolean {
  if (!mapId) return true;
  const combat = ctx.manager.combatOf(room, mapId);
  if (!combat?.active) return true;
  const turn = ctx.manager.turnForToken(room, mapId, token);
  if (!turn || turn.bonusActionUsed) return false;
  return !restrictionsFor(token.conditions, token.effects).noBonus;
}

function itemDefOnHit(room: Room, key: string): ItemDef | undefined {
  return findItemDef(key, room.customItems);
}

/**
 * Варианты райдеров попадания предметом в руке (Staff of Striking/Withering/Thunder and Lightning).
 * Атака должна идти оружием с тем же `weaponKey`, что у предмета (`XPHB:Quarterstaff`).
 */
export function availableItemOnHitOptions(
  ctx: ConnCtx,
  room: Room,
  attacker: Token,
  attack?: AttackEntry,
  hitCtx: ItemOnHitContext = {}
): ChoiceRider[] {
  if (!attack?.weaponKey) return [];
  const { controllerId: cid, sheet } = sheetOfToken(room, attacker);
  const inventory = sheet ? sheet.inventory : cid ? undefined : attacker.inventory;
  if (!inventory) return [];
  const mapId = ctx.manager.locateToken(room, attacker.id)?.mapId ?? null;
  const has = (key: string, amount: number) =>
    cid ? hasResourceFor(room, cid, key, amount) : hasTokenItemResource(attacker, key, amount);
  const out: ChoiceRider[] = [];
  for (const item of inventory) {
    if (!item.equipped || !item.hand) continue;
    const def = itemDefOnHit(room, item.key);
    if (!def?.weapon || def.weapon.weaponKey !== attack.weaponKey || !def.onHit?.length) continue;
    for (const rider of def.onHit) {
      if (!itemOnHitConditionMatches(rider.condition, hitCtx, room)) continue;
      const base = rider.name ?? def.name;
      if (rider.charges?.length) {
        for (const n of rider.charges) {
          if (!has(itemChargeKey(item.id), n)) continue;
          out.push({
            id: itemOnHitOptionId(item.id, rider.id, n),
            name: optionName(base, rider, n),
            resourceKey: itemChargeKey(item.id),
            resourceAmount: n,
            group: `${item.id}:${rider.id}`,
            ...(rider.bonusAction ? { bonusAction: true } : {}),
          });
        }
        continue;
      }
      if (rider.bonusAction && !bonusActionAvailable(ctx, room, mapId, attacker)) continue;
      const key = rider.use ? itemUseKey(item.id, rider.use) : undefined;
      if (key && !has(key, 1)) continue;
      out.push({
        id: itemOnHitOptionId(item.id, rider.id),
        name: optionName(base, rider, 1),
        ...(key ? { resourceKey: key, resourceAmount: 1 } : {}),
        group: `${item.id}:${rider.id}`,
        ...(rider.bonusAction ? { bonusAction: true } : {}),
      });
    }
  }
  return out;
}

/** Применяет выбранные в окне попадания райдеры предметов: оплата, доп. урон, спас/эффект. */
export function applyItemOnHitRiders(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  attacker: Token,
  target: Token | null | undefined,
  activated: string[] | undefined,
  hitCtx: ItemOnHitContext = {}
): { parts: string[]; notes: string[] } {
  const parts: string[] = [];
  const notes: string[] = [];
  const ids = (activated ?? []).filter((id) => id.startsWith(ON_HIT_PREFIX));
  if (!ids.length) return { parts, notes };
  const { controllerId: cid, sheet } = sheetOfToken(room, attacker);
  const inventory = sheet ? sheet.inventory : cid ? undefined : attacker.inventory;
  if (!inventory) return { parts, notes };
  const has = (key: string, amount: number) =>
    cid ? hasResourceFor(room, cid, key, amount) : hasTokenItemResource(attacker, key, amount);
  const spend = (key: string, amount: number): void => {
    if (cid) {
      ctx.manager.spendResource(room, cid, key, amount);
      ctx.emitResources(room, cid);
      return;
    }
    if (spendTokenItemResource(attacker, key, amount)) ctx.emitToken(room, 'token:update', mapId, attacker);
  };
  for (const raw of ids) {
    const parsed = parseItemOnHitOptionId(raw);
    if (!parsed) continue;
    const item = inventory.find((entry) => entry.id === parsed.itemId && entry.equipped && entry.hand);
    const def = item ? itemDefOnHit(room, item.key) : undefined;
    const rider = def?.onHit?.find((entry) => entry.id === parsed.riderId);
    if (!item || !def || !rider) continue;
    if (!itemOnHitConditionMatches(rider.condition, { ...hitCtx, target: target ?? hitCtx.target }, room)) continue;
    const n = rider.charges?.length ? parsed.charges : 1;
    if (rider.charges?.length && (!n || !rider.charges.includes(n))) continue;
    const base = rider.name ?? def.name;
    const note = optionName(base, rider, n);
    // Проверки оплаты до списания (окно попадания заморожено, но проверяем явно).
    const chargeKey = rider.charges?.length ? itemChargeKey(item.id) : undefined;
    if (chargeKey && !has(chargeKey, n)) continue;
    const useKey = rider.use ? itemUseKey(item.id, rider.use) : undefined;
    if (useKey && !has(useKey, 1)) continue;
    if (rider.bonusAction && !bonusActionAvailable(ctx, room, mapId, attacker)) continue;
    if (chargeKey) spend(chargeKey, n);
    if (useKey) spend(useKey, 1);
    if (rider.bonusAction) {
      ctx.manager.spendSlot(room, mapId, attacker, 'bonus');
      ctx.syncCombat(room, mapId);
    }
    if (rider.damage) {
      const dice = rider.damage.perCharge ? scaleItemDiceByCharges(rider.damage.dice, n) : rider.damage.dice;
      parts.push(`${dice}${rider.damage.damageType}`);
    }
    if (rider.heal) {
      const roll = rollDice(rider.heal);
      applyDamage(ctx, {
        target: attacker,
        mapId,
        amount: roll.total,
        kind: 'heal',
        roll,
        author: attacker.name,
        params: { subject: base },
      });
    }
    if (rider.pushFeet && rider.pushFeet > 0 && target) {
      applyForcedMovement(ctx, room, mapId, attacker, target, {
        kind: 'push',
        feet: Math.max(5, Math.round(rider.pushFeet)),
      });
    }
    if (rider.pullFeet && rider.pullFeet > 0 && target) {
      applyForcedMovement(ctx, room, mapId, attacker, target, {
        kind: 'pull',
        feet: Math.max(5, Math.round(rider.pullFeet)),
      });
    }
    notes.push(`${attacker.name}: ${note}`);
    const riderSave = rider.save;
    if (riderSave && target) {
      resolveSaveWithReactions(
        ctx,
        room,
        mapId,
        {
          target,
          ability: riderSave.ability,
          dc: riderSave.dc,
          opts: { conditionsAutoFail: true },
          author: attacker.name,
          subject: `${base} · ${target.name}`,
          damageExpected: false,
        },
        (state) => {
          if (state.success) return;
          applyEffectTo(ctx, room, {
            sourceKey: `item:${item.id}:onHit:${rider.id}`,
            sourceId: attacker.id,
            mapId,
            target,
            effectDef: itemEffectToAutomation(riderSave.onFail.name ?? def.name, riderSave.onFail),
          });
          ctx.emitToken(room, 'token:update', mapId, target);
        }
      );
    }
  }
  return { parts, notes };
}
