import { type ReactionOption } from 'shared/domain';
import { isCriticalFail } from 'shared';
import type { Room } from '../../roomTypes';
import type { ConnCtx } from '../context';
import { availableChoiceRiders } from '../attackRiders';
import {
  applyWeaponAttackDamage,
  prepareWeaponAttack,
  rollPreparedAttack,
  weaponAttackContext,
  type AttackResolveInput,
  type AttackResolveResult,
  type WeaponAttackPlan,
} from '../attackResolve';
import { acAfterMods, type WeaponDamageMods } from '../../room/attackMath';
import { applySmiteChoice, availableSmites, type SmiteOption } from '../smites';
import { gateAttackOnTarget } from '../triggers';
import { openReactionWindow, type ReactionOfferInput } from './queue';
import { audienceOf, type ReactionChoice } from '../../room/reactionRules';
import { applyAttackRollChoices, openRedirectWindow, preRollOffers } from './features';
import { createAttackWindowChain, offerDamageReactions } from './windows';
import { openRangedAttackIntercept } from '../itemReactions';

/** Опции смайтов для окон реакций (общие для попадания и промаха). */
function smiteReactionOptions(smites: SmiteOption[]): ReactionOption[] {
  return smites.map((smite) => ({
    id: smite.id,
    name: smite.name,
    kind: 'spell' as const,
    spellKey: smite.spellKey,
    levels: smite.levels,
  }));
}

/** Фазы после броска: промах → attackMiss, попадание → attackHit, затем урон. */
function continueAfterRoll(
  ctx: ConnCtx,
  room: Room,
  input: AttackResolveInput,
  result: AttackResolveResult,
  plan: WeaponAttackPlan,
  beforeDamage?: (resume: (extraDice?: string) => void) => boolean
): AttackResolveResult {
  const target = plan.target;
  const targetMapId = plan.targetMapId;
  const windowPlan = {
    attacker: plan.attacker,
    attackerMapId: plan.attackerMapId,
    target,
    targetMapId,
    damageType: plan.attack.damageType,
    rangeType: plan.attack.rangeType,
  };

  // Отложенные после урона эффекты смайтов (Banishing: изгнание при остатке ≤ 50 HP).
  const smiteAfterDamage: (() => void)[] = [];
  // Lightning Arrow: урон оружия заменяется костями (промах — половина).
  let hitReplacement: { expr: string; damageType: string; half: boolean } | undefined;
  const applyDamage = (mods: WeaponDamageMods = {}, extraDice?: string) => {
    // Наездник заклинания (Green-Flame Blade) суммируется со смайтом из окна и
    // костями хитов Fueled Spellfire.
    const combined: WeaponDamageMods =
      input.riderDice || extraDice
        ? {
            ...mods,
            smiteDice: [mods.smiteDice, input.riderDice, extraDice].filter(Boolean).join(' + '),
          }
        : mods;
    const withReplace: WeaponDamageMods = hitReplacement
      ? {
          ...combined,
          replaceExpr: hitReplacement.expr,
          replaceDamageType: hitReplacement.damageType,
          halveDamage: hitReplacement.half || combined.halveDamage,
        }
      : combined;
    // Реакция предмета «принять удар на себя»: урон получает носитель-защитник,
    // попадание уже состоялось — КЗ новой цели не пересчитываем.
    const taken = mods.takeHit ? ctx.manager.findToken(room, mods.takeHit.mapId, mods.takeHit.tokenId) : undefined;
    const hitTarget = taken ?? plan.target;
    const hitMapId = taken && mods.takeHit ? mods.takeHit.mapId : plan.targetMapId;
    const effectivePlanBase = taken && hitTarget ? { ...plan, target: hitTarget, targetMapId: hitMapId } : plan;
    const effectivePlan =
      mods.negateCrit && effectivePlanBase.crit
        ? { ...effectivePlanBase, crit: false }
        : effectivePlanBase;
    const effectiveMods = taken ? { ...withReplace, skipHitRecheck: true } : withReplace;
    const damage = applyWeaponAttackDamage(ctx, effectivePlan, effectiveMods);
    if (!damage) return;
    result.damageRoll = damage.roll;
    input.afterHit?.(damage);
    for (const hook of smiteAfterDamage) hook();
    // Отражение атак: полностью погашен удар — окно «перенаправить» (1 фокус).
    if (mods.redirect && damage.roll.total <= (mods.flatReduction ?? 0) && plan.attacker && hitMapId) {
      openRedirectWindow(ctx, room, hitMapId, effectivePlan, mods.redirect);
      return;
    }
    if (damage.applied > 0 && hitTarget && hitMapId && plan.attacker) {
      offerDamageReactions(ctx, room, hitMapId, hitTarget, plan.attacker, {
        amount: damage.applied,
        damageType: hitReplacement?.damageType ?? plan.attack.damageType,
      });
    }
  };

  // Необязательные наездники и смайты атакующего (Ошеломляющий удар, Searing/Ensnaring): окно после попадания.
  const applyDamageWithRiders = (mods: WeaponDamageMods = {}) => {
    const currentRoom = ctx.getRoom();
    const riders = currentRoom && plan.attacker ? availableChoiceRiders(ctx, currentRoom, plan.attacker, plan.attack) : [];
    const smites =
      currentRoom && plan.attacker
        ? availableSmites(
            ctx,
            currentRoom,
            plan.attackerMapId ?? targetMapId ?? '',
            plan.attacker,
            plan.attack,
            plan.attack.rangeType !== 'ranged'
          )
        : [];
    const applyWithSpellfire = (nextMods: WeaponDamageMods) => {
      const resume = (extraDice?: string) => applyDamage(nextMods, extraDice);
      if (beforeDamage?.(resume)) return;
      resume();
    };
    if ((!riders.length && !smites.length) || !plan.attacker || !plan.attackerMapId || !currentRoom) {
      applyWithSpellfire(mods);
      return;
    }
    const windowMapId = targetMapId ?? plan.attackerMapId;
    const activated: string[] = [];
    let smiteDice = '';
    openReactionWindow(ctx, currentRoom, {
      mapId: windowMapId,
      trigger: 'attackHit',
      sourceName: target?.name,
      offers: [
        {
          token: plan.attacker,
          audience: audienceOf(ctx.manager, currentRoom, plan.attackerMapId, plan.attacker),
          options: [
            ...riders.map((rider) => ({
              id: `rider:${rider.id}`,
              name: rider.name,
              kind: 'feature' as const,
              resourceKey: rider.resourceKey,
              resourceAmount: rider.resourceAmount,
              iconKey: rider.iconKey ?? rider.id,
            })),
            ...smiteReactionOptions(smites),
          ],
          apply: (choice: ReactionChoice): boolean => {
            const roomAfter = ctx.getRoom();
            if (!choice.optionId || !roomAfter) return true;
            if (choice.optionId.startsWith('rider:')) {
              activated.push(choice.optionId.slice('rider:'.length));
              return true;
            }
            if (choice.optionId.startsWith('smite:') && plan.attacker && target && targetMapId) {
              const applied = applySmiteChoice(ctx, roomAfter, targetMapId, plan.attacker, target, choice.optionId);
              if (applied?.dice) smiteDice = smiteDice ? `${smiteDice} + ${applied.dice}` : applied.dice;
              if (applied?.replaceDamage) hitReplacement = applied.replaceDamage;
              if (applied?.afterDamage) smiteAfterDamage.push(applied.afterDamage);
            }
            return true;
          },
        },
      ],
      done: () => {
        const roomAfter = ctx.getRoom();
        if (!roomAfter) return;
        applyWithSpellfire({ ...mods, riders: activated, ...(smiteDice ? { smiteDice } : {}) });
        ctx.syncCombat(roomAfter, windowMapId);
      },
    });
  };

  // Атака по возможности не проверяет дистанцию, но окна реакций открывает как обычная:
  // вложенные паузы (промах/попадание) отыгрывают до продолжения очереди реакций.
  let missSmiteChoice: string | undefined;
  /** Смайты на промах (Lightning Arrow и подобные) — доп. оффер окна промаха. */
  const missOffers = (): ReactionOfferInput[] => {
    if (!plan.attacker || !plan.attackerMapId) return [];
    const missSmites = availableSmites(ctx, room, plan.attackerMapId, plan.attacker, plan.attack, false, {
      onMiss: true,
    });
    if (!missSmites.length) return [];
    return [
      {
        token: plan.attacker,
        audience: audienceOf(ctx.manager, room, plan.attackerMapId, plan.attacker),
        options: smiteReactionOptions(missSmites),
        apply: (choice: ReactionChoice): boolean => {
          if (choice.optionId) missSmiteChoice = choice.optionId;
          return true;
        },
      },
    ];
  };

  const targetAc = (): number =>
    target ? ctx.manager.acForToken(room, target, weaponAttackContext(plan.attack)) : 0;
  const chain = createAttackWindowChain({
    ctx,
    room,
    plan: windowPlan,
    crit: () => result.crit === true,
    fumble: () => (result.hitRoll ? isCriticalFail(result.hitRoll) : false),
    ac: targetAc,
    recheckAc: (mods) => acAfterMods(targetAc(), mods),
    canOpenHitWindows: () => result.hitSuccess === true,
    onlyItemHooks: () => result.crit === true,
    missOffers,
    onMissBonus: (bonus) => {
      plan.penalty += bonus;
      plan.hitSuccess = true;
      result.hitSuccess = true;
    },
    onHit: (mods) => applyDamageWithRiders(mods),
    onMiss: (miss) => {
      // +10 не хватило — попадания нет, Graze как за промах (смайт на промах не применяется).
      if (miss.windowOpened && miss.bonus > 0) {
        applyWeaponAttackDamage(ctx, plan, miss.mods);
        return;
      }
      if (miss.windowOpened && missSmiteChoice && plan.attacker && target && targetMapId) {
        const currentRoom = ctx.getRoom();
        if (currentRoom) {
          const applied = applySmiteChoice(ctx, currentRoom, targetMapId, plan.attacker, target, missSmiteChoice, {
            onMiss: true,
          });
          if (applied?.replaceDamage) hitReplacement = applied.replaceDamage;
          if (applied?.afterDamage) smiteAfterDamage.push(applied.afterDamage);
        }
        applyDamage(miss.mods);
        return;
      }
      // Graze: промах оружием с мастерством — урон по модификатору характеристики.
      applyWeaponAttackDamage(ctx, plan, miss.mods);
    },
  });

  const total = result.hitRoll ? result.hitRoll.total + plan.penalty : 0;
  if (result.hitSuccess === false && target && targetMapId) {
    chain.miss(total, targetAc());
    return result;
  }

  // Попадание: Shield/черты цели перед уроном.
  chain.hit(total);
  return result;
}

/** Атака с окнами: до броска (Warding Flare/перехват щитом), после броска (Shield/черты/промах), затем урон. */
export function resolveWeaponAttackWithReactions(
  ctx: ConnCtx,
  input: AttackResolveInput,
  opts: {
    beforeRoll?: () => boolean;
    afterCommit?: () => void;
    /** Перед броском урона (Fueled Spellfire): true — окно открыто, урон ждёт resume. */
    beforeDamage?: (resume: (extraDice?: string) => void) => boolean;
  } = {}
): AttackResolveResult {
  const room = ctx.getRoom();
  // Sanctuary: защищённая цель заставляет атакующего пройти спас или потерять атаку.
  if (room && gateAttackOnTarget(ctx, room, input.attacker, input.target)) return {};
  if (!room) return {};
  // Arrow-Catching Shield: реакция «принять дальнюю атаку на себя» до броска и AC цели.
  if (input.attack.rangeType === 'ranged' && input.target && input.targetMapId) {
    const holder: AttackResolveResult = {};
    const opened = openRangedAttackIntercept(
      ctx,
      room,
      input.targetMapId,
      input.target,
      input.attacker,
      input.attacker?.name ?? input.prefix ?? '',
      (newTarget) => {
        if (!ctx.getRoom()) return;
        const nextInput =
          newTarget && newTarget.id !== input.target!.id ? { ...input, target: newTarget } : input;
        Object.assign(holder, resolveWeaponAttackFlow(ctx, nextInput, opts));
      }
    );
    if (opened) return holder;
  }
  return resolveWeaponAttackFlow(ctx, input, opts);
}

function resolveWeaponAttackFlow(
  ctx: ConnCtx,
  input: AttackResolveInput,
  opts: {
    beforeRoll?: () => boolean;
    afterCommit?: () => void;
    beforeDamage?: (resume: (extraDice?: string) => void) => boolean;
  }
): AttackResolveResult {
  const room = ctx.getRoom();
  const prepared = prepareWeaponAttack(ctx, input);
  if (prepared.error) return { error: prepared.error };
  const prep = prepared.prep;
  if (!room || !prep) return {};

  const rollAndContinue = (extraDisadvantage: boolean): AttackResolveResult => {
    if (opts.beforeRoll && !opts.beforeRoll()) return {};
    // Атака состоялась (слоты списаны): Shadow Blade — клинок брошен и т.п.
    opts.afterCommit?.();
    const rolled = rollPreparedAttack(ctx, prep, { extraDisadvantage });
    if (!rolled.plan) return rolled.result;
    return continueAfterRoll(ctx, room, input, rolled.result, rolled.plan, opts.beforeDamage);
  };

  // Окно до броска (attackRoll): Warding Flare и подобные.
  const preOffers = preRollOffers(ctx, room, prep);
  if (preOffers.length) {
    const holder: AttackResolveResult = {};
    const mapId = prep.input.targetMapId ?? prep.input.attackerMapId ?? '';
    let imposed = false;
    openReactionWindow(ctx, room, {
      mapId,
      trigger: 'attackRoll',
      sourceName: prep.input.attacker?.name,
      offers: preOffers.map((offer) => ({
        ...offer,
        apply: (choice: ReactionChoice): boolean => {
          const currentRoom = ctx.getRoom();
          if (currentRoom && choice.optionId) {
            imposed = applyAttackRollChoices(ctx, currentRoom, prep, [choice], mapId) || imposed;
          }
          return true;
        },
      })),
      done: () => {
        Object.assign(holder, rollAndContinue(imposed));
      },
    });
    return holder;
  }

  return rollAndContinue(false);
}
