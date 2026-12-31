import { type ReactionOption, type Token } from 'shared/domain';
import { isCriticalFail, isCriticalHit } from 'shared';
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
  type WeaponAttackPrep,
} from '../attackResolve';
import { checkAttackGate } from '../triggers';
import { acAfterMods, attackHitRoll, type WeaponDamageMods } from '../../room/attackMath';
import { autoCrit, hasTokenItemResource } from 'shared/rules';
import { controllerIdOfToken, hasResourceFor } from '../../rooms';
import { applySmiteChoice, availableSmites, type SmiteOption } from '../smites';
import type { ItemOnHitContext } from '../itemOnHit';
import { openReactionWindow, type ReactionOfferInput } from './queue';
import { audienceOf, type ReactionChoice } from '../../room/reactionRules';
import { applyAttackRollChoices, openRedirectWindow, preRollOffers } from './features';
import { createAttackWindowChain, offerDamageReactions } from './windows';
import { pushRollMessage } from '../messages';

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

/** Вариант в цепочке окон райдеров с метаданными совместимости и стоимости. */
interface RiderWindowOption {
  option: ReactionOption;
  group: string;
  resourceKey?: string;
  resourceAmount?: number;
  bonusAction: boolean;
}

/** Фазы после броска: промах → attackMiss, попадание → attackHit, затем урон. */
function continueAfterRoll(
  ctx: ConnCtx,
  room: Room,
  input: AttackResolveInput,
  result: AttackResolveResult,
  plan: WeaponAttackPlan,
  prep: WeaponAttackPrep,
  extraDisadvantage: boolean,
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
  const applyDamage = (mods: WeaponDamageMods = {}, extraDice?: string, planNow: WeaponAttackPlan = plan) => {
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
    const hitTarget = taken ?? planNow.target;
    const hitMapId = taken && mods.takeHit ? mods.takeHit.mapId : planNow.targetMapId;
    const effectivePlanBase =
      taken && hitTarget ? { ...planNow, target: hitTarget, targetMapId: hitMapId } : planNow;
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
    if (mods.redirect && damage.roll.total <= (mods.flatReduction ?? 0) && planNow.attacker && hitMapId) {
      openRedirectWindow(ctx, room, hitMapId, effectivePlan, mods.redirect);
      return;
    }
    if (damage.applied > 0 && hitTarget && hitMapId && planNow.attacker) {
      offerDamageReactions(ctx, room, hitMapId, hitTarget, planNow.attacker, {
        amount: damage.applied,
        damageType: hitReplacement?.damageType ?? planNow.attack.damageType,
      });
    }
  };

  // Необязательные наездники и смайты атакующего (Ошеломляющий удар, Searing/Ensnaring):
  // цепочка окон после попадания — после выбора, если остались варианты, окно открывается
  // снова; отказ/таймаут повторно не открывает и применяет уже выбранное.
  const applyDamageWithRiders = (mods: WeaponDamageMods = {}, planNow: WeaponAttackPlan = plan) => {
    const currentRoom = ctx.getRoom();
    const targetNow = planNow.target;
    const targetMapNow = planNow.targetMapId;
    const applyWithSpellfire = (nextMods: WeaponDamageMods) => {
      const resume = (extraDice?: string) => applyDamage(nextMods, extraDice, planNow);
      if (beforeDamage?.(resume)) return;
      resume();
    };
    if (!currentRoom || !planNow.attacker || !planNow.attackerMapId) {
      applyWithSpellfire(mods);
      return;
    }
    const attacker = planNow.attacker;
    const attackerMapId = planNow.attackerMapId;
    const windowMapId = targetMapNow ?? attackerMapId;
    const cid = controllerIdOfToken(currentRoom, attacker);
    const hitCtx: ItemOnHitContext = {
      target: targetNow,
      crit: planNow.crit && !mods.negateCrit,
      nat20:
        planNow.crit &&
        !mods.negateCrit &&
        !!planNow.hitRoll &&
        isCriticalHit(planNow.hitRoll, 20),
    };
    const activated: string[] = [];
    const chosen: ReactionOption[] = [];
    const selectedGroups = new Set<string>();
    const pendingSpend = new Map<string, number>();
    let bonusActionUsed = false;
    let smiteDice = '';
    let finished = false;

    const canAfford = (roomNow: Room, key: string, amount: number): boolean =>
      cid ? hasResourceFor(roomNow, cid, key, amount) : hasTokenItemResource(attacker, key, amount);

    const buildOptions = (roomNow: Room): RiderWindowOption[] => {
      const riderOptions: RiderWindowOption[] = availableChoiceRiders(
        ctx,
        roomNow,
        attacker,
        planNow.attack,
        hitCtx
      ).map((choice) => ({
        option: {
          id: `rider:${choice.id}`,
          name: choice.name,
          kind: 'feature' as const,
          resourceKey: choice.resourceKey,
          resourceAmount: choice.resourceAmount,
          iconKey: choice.iconKey ?? choice.id,
        },
        group: choice.group ?? choice.id,
        resourceKey: choice.resourceKey,
        resourceAmount: choice.resourceAmount ?? 1,
        bonusAction: choice.bonusAction === true,
      }));
      const smites = bonusActionUsed
        ? []
        : availableSmites(
            ctx,
            roomNow,
            attackerMapId,
            attacker,
            planNow.attack,
            planNow.attack.rangeType !== 'ranged'
          );
      const smiteOptions: RiderWindowOption[] = smiteReactionOptions(smites).map((option) => ({
        option,
        group: 'smite',
        bonusAction: true,
      }));
      return [...riderOptions, ...smiteOptions].filter((entry) => {
        if (selectedGroups.has(entry.group)) return false;
        if (bonusActionUsed && entry.bonusAction) return false;
        if (entry.resourceKey) {
          const reserved = pendingSpend.get(entry.resourceKey) ?? 0;
          if (!canAfford(roomNow, entry.resourceKey, reserved + (entry.resourceAmount ?? 1))) return false;
        }
        return true;
      });
    };

    const finish = () => {
      if (finished) return;
      finished = true;
      const roomAfter = ctx.getRoom();
      if (!roomAfter) return;
      applyWithSpellfire({
        ...mods,
        riders: activated,
        ...(smiteDice ? { smiteDice } : {}),
      });
      ctx.syncCombat(roomAfter, windowMapId);
    };

    const ask = (entries?: RiderWindowOption[]) => {
      const roomNow = ctx.getRoom();
      if (!roomNow) return;
      const list = entries ?? buildOptions(roomNow);
      if (!list.length) {
        finish();
        return;
      }
      let advanced = false;
      const opened = openReactionWindow(ctx, roomNow, {
        mapId: windowMapId,
        trigger: 'attackHit',
        sourceName: targetNow?.name,
        offers: [
          {
            token: attacker,
            audience: audienceOf(ctx.manager, roomNow, attackerMapId, attacker),
            options: list.map((entry) => entry.option),
            ...(chosen.length ? { chosen: [...chosen] } : {}),
            apply: (choice: ReactionChoice): boolean => {
              const roomAfter = ctx.getRoom();
              const optionId = choice.optionId;
              if (!roomAfter || !optionId) return true;
              if (optionId.startsWith('rider:')) {
                const picked = list.find((entry) => entry.option.id === optionId);
                if (!picked) return true;
                activated.push(optionId.slice('rider:'.length));
                chosen.push(picked.option);
                selectedGroups.add(picked.group);
                if (picked.bonusAction) bonusActionUsed = true;
                if (picked.resourceKey) {
                  pendingSpend.set(
                    picked.resourceKey,
                    (pendingSpend.get(picked.resourceKey) ?? 0) + (picked.resourceAmount ?? 1)
                  );
                }
                advanced = true;
                return true;
              }
              if (optionId.startsWith('smite:') && targetNow && targetMapNow) {
                const picked = list.find(
                  (entry) =>
                    entry.option.kind === 'spell' &&
                    entry.option.spellKey &&
                    (optionId === entry.option.id ||
                      optionId.startsWith(`smite:${entry.option.spellKey}@`))
                );
                const applied = applySmiteChoice(
                  ctx,
                  roomAfter,
                  targetMapNow,
                  attacker,
                  targetNow,
                  optionId
                );
                if (!applied) return true;
                if (applied.dice) smiteDice = smiteDice ? `${smiteDice} + ${applied.dice}` : applied.dice;
                if (applied.replaceDamage) hitReplacement = applied.replaceDamage;
                if (applied.afterDamage) smiteAfterDamage.push(applied.afterDamage);
                if (picked) {
                  chosen.push(picked.option);
                  selectedGroups.add(picked.group);
                }
                selectedGroups.add('smite');
                bonusActionUsed = true;
                advanced = true;
                return true;
              }
              return true;
            },
          },
        ],
        done: () => {
          if (!advanced) {
            finish();
            return;
          }
          const nextRoom = ctx.getRoom();
          if (!nextRoom) return;
          const next = buildOptions(nextRoom);
          if (!next.length) {
            finish();
            return;
          }
          ask(next);
        },
      });
      if (!opened) finish();
    };

    const initial = buildOptions(currentRoom);
    if (!initial.length) {
      applyWithSpellfire(mods);
      return;
    }
    ask(initial);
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

  const targetAc = (targetNow: Token | null = plan.target): number =>
    targetNow ? ctx.manager.acForToken(room, targetNow, weaponAttackContext(plan.attack)) : 0;
  const chain = createAttackWindowChain({
    ctx,
    room,
    plan: windowPlan,
    crit: () => result.crit === true,
    fumble: () => (result.hitRoll ? isCriticalFail(result.hitRoll) : false),
    ac: targetAc,
    recheckAc: (mods, targetNow) => acAfterMods(targetAc(targetNow), mods),
    canOpenHitWindows: () => result.hitSuccess === true,
    onlyItemHooks: () => result.crit === true,
    missOffers,
    onMissBonus: (bonus) => {
      plan.penalty += bonus;
      plan.hitSuccess = true;
      result.hitSuccess = true;
    },
    onHitConfirmed: () => {
      plan.hitSuccess = true;
      result.hitSuccess = true;
    },
    reroll: (spec, rerollTarget) => {
      if (!prep.hasHit) return null;
      const bonus = Math.max(0, Math.round(spec.bonus ?? 0));
      const next = attackHitRoll({
        attackExpr: prep.attackExpr,
        advCount: prep.advCount + (spec.advantage ? 1 : 0),
        disCount: prep.disCount + (extraDisadvantage ? 1 : 0),
        penalty: plan.penalty + bonus,
        critMin: prep.critMin,
        targetAc: targetAc(rerollTarget),
        autoCrit:
          prep.hasTarget &&
          !!rerollTarget &&
          autoCrit(rerollTarget.conditions, prep.distanceFeet, plan.attack.rangeType),
      });
      plan.penalty += bonus;
      plan.hitRoll = next.hitRoll;
      plan.hitSuccess = next.hitSuccess;
      plan.crit = next.crit;
      result.hitRoll = next.hitRoll;
      result.hitSuccess = next.hitSuccess;
      result.crit = next.crit;
      pushRollMessage(ctx, room, {
        author: plan.author,
        roll: next.hitRoll,
        kind: 'attack',
        params: {
          ...plan.baseParams,
          subject: `${plan.baseParams.subject ?? plan.attack.name} · переброс`,
          hit: next.hitSuccess === undefined ? undefined : next.hitSuccess ? 'hit' : 'miss',
          penalty: plan.penalty || undefined,
        },
        crit: next.crit,
      });
      return {
        total: next.hitRoll.total + plan.penalty,
        crit: next.crit,
        fumble: isCriticalFail(next.hitRoll),
        hit: next.hitSuccess === true,
      };
    },
    onHit: (mods, hitTarget, hitMapId, total) => {
      if (!hitTarget || !hitMapId) {
        applyDamageWithRiders(mods, plan);
        return;
      }
      const hitRoll = result.hitRoll ?? plan.hitRoll;
      const planNow: WeaponAttackPlan = {
        ...plan,
        target: hitTarget,
        targetMapId: hitMapId,
        hitRoll,
        hitSuccess: true,
        crit: result.crit === true,
        penalty: hitRoll ? total - hitRoll.total : plan.penalty,
      };
      applyDamageWithRiders(mods, planNow);
    },
    onMiss: (miss, missTarget, missMapId) => {
      if (!missTarget || !missMapId) {
        applyWeaponAttackDamage(ctx, plan, miss.mods);
        return;
      }
      const planNow: WeaponAttackPlan = {
        ...plan,
        target: missTarget,
        targetMapId: missMapId,
        hitRoll: result.hitRoll ?? plan.hitRoll,
        hitSuccess: false,
        crit: result.crit === true,
      };
      // +10 не хватило — попадания нет, Graze как за промах (смайт на промах не применяется).
      if (miss.windowOpened && miss.bonus > 0) {
        applyWeaponAttackDamage(ctx, planNow, miss.mods);
        return;
      }
      if (miss.windowOpened && missSmiteChoice && planNow.attacker && missTarget && missMapId) {
        const currentRoom = ctx.getRoom();
        if (currentRoom) {
          const applied = applySmiteChoice(ctx, currentRoom, missMapId, planNow.attacker, missTarget, missSmiteChoice, {
            onMiss: true,
          });
          if (applied?.replaceDamage) hitReplacement = applied.replaceDamage;
          if (applied?.afterDamage) smiteAfterDamage.push(applied.afterDamage);
        }
        applyDamage(miss.mods, undefined, planNow);
        return;
      }
      // Graze: промах оружием с мастерством — урон по модификатору характеристики.
      applyWeaponAttackDamage(ctx, planNow, miss.mods);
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
  if (!room) return {};
  const holder: AttackResolveResult = {};
  const proceed = (): void => {
    if (!ctx.getRoom()) return;
    Object.assign(holder, resolveWeaponAttackFlow(ctx, input, opts));
  };
  // Sanctuary: защищённая цель заставляет атакующего пройти спас или потерять атаку.
  const mapId = input.targetMapId ?? input.attackerMapId ?? '';
  const gate = checkAttackGate(ctx, room, mapId, input.attacker, input.target, proceed);
  if (gate === 'blocked') return {};
  return holder;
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
    return continueAfterRoll(ctx, room, input, rolled.result, rolled.plan, prep, extraDisadvantage, opts.beforeDamage);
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
