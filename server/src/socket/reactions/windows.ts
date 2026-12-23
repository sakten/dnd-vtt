import { type AttackEntry, type ReactionOption, type Token } from 'shared/domain';
import {
  absorbTypesOf,
  isIncapacitated,
  resolveAttack,
  saveConditionReactionOf,
  wardReactionOf,
  type ReactionFeatureDef,
} from 'shared/rules';
import { rollDice, type DiceRollResult } from 'shared';
import type { Room } from '../../roomTypes';
import type { ConnCtx } from '../context';
import { withinFeet } from '../../rooms';
import {
  acAfterMods,
  mergeDamageMods,
  totalAfterMissWindow,
  type WeaponDamageMods,
} from '../../room/attackMath';
import { applyBonusDieChoices, applyCombatInspirationChoices, bonusDieOptions } from '../bonusDice';
import {
  applyCounterAttack,
  applyRollBonusChoices,
  availableFeatureReactions,
  featureOffer,
  featureOption,
  findFeatureReaction,
  rollBonusOffers,
  spendFeatureCost,
} from './features';
import { featureKind, type HitWindowQuery } from './featureKinds';
import { applyDamage } from '../damage';
import { audienceOf, reactionOfferAllowed, reactionSlotFree, type ReactionChoice } from '../../room/reactionRules';
import { openReactionWindow, type ReactionOfferInput } from './queue';
import { acBonusOf, applyFountReaction, applyReactionChoice, applyWardReaction, reactionSpellOptions } from './spellReactions';
import {
  applyHitHookReaction,
  applyMissWithAttackHookReaction,
  applyMissedByAttackHookReaction,
  applyOffensiveHitHookReaction,
  collectHitHookReactions,
  collectMissWithAttackHookReactions,
  collectMissedByAttackHookReactions,
  collectOffensiveHitHookReactions,
  hookReactionOption,
} from '../itemHookReactions';
import { offerLeap } from '../leaps';

/**
 * Окна реакций на бросок атаки (R2/R8.8): общий слой для оружия и заклинательных
 * атак. Резолверы передают минимальный план атаки и колбэк продолжения; выбор
 * реакций превращается в бонус к броску / модификаторы урона.
 */

/** Данные атаки, нужные окнам реакций (общие для оружия и заклинаний/способностей). */
export interface AttackWindowPlan {
  attacker: Token | null;
  attackerMapId: string | null;
  target: Token | null;
  targetMapId: string | null;
  damageType?: string;
  rangeType?: AttackEntry['rangeType'];
  hitRoll?: DiceRollResult;
  hitSuccess: boolean | undefined;
  crit: boolean;
  penalty: number;
}

/** Выбранные в окне попадания черты → модификаторы урона (половина/AC/снижение). */
function attackWindowMods(ctx: ConnCtx, room: Room, mapId: string, choices: ReactionChoice[]): WeaponDamageMods {
  let mods: WeaponDamageMods = {};
  for (const choice of choices) {
    if (!choice.optionId?.startsWith('feature:')) continue;
    const id = choice.optionId.slice('feature:'.length);
    const choiceMapId = choice.mapId ?? mapId;
    const reactor = ctx.manager.findToken(room, choiceMapId, choice.tokenId);
    if (!reactor) continue;
    const def = availableFeatureReactions(room, reactor, 'attackHit').find((d) => d.id === id);
    if (!def) continue;
    if (!spendFeatureCost(ctx, room, reactor, choiceMapId, def)) continue;
    const next = featureKind(def)?.hitMods?.({ ctx, room, mapId: choiceMapId, reactor, def });
    if (next) mods = mergeDamageMods(mods, next);
  }
  return mods;
}

/** Ответная реакция вида (Гром бури): 1d8 грома по нанёсшему урон. */
function applyDamageBackReaction(
  ctx: ConnCtx,
  room: Room,
  choice: ReactionChoice,
  source: Token,
  def: ReactionFeatureDef
): void {
  const reactor = ctx.manager.findToken(room, choice.mapId, choice.tokenId);
  if (!reactor) return;
  if (!spendFeatureCost(ctx, room, reactor, choice.mapId, def)) return;
  const roll = rollDice(def.dice ?? '1d8');
  const damageType = def.damageType ?? 'thunder';
  applyDamage(ctx, {
    target: source,
    mapId: choice.mapId,
    amount: roll.total,
    damageType,
    roll,
    author: reactor.name,
    kind: 'damage',
    params: { subject: `${def.name} · ${source.name}`, damageType },
  });
}

/** Окно «получен урон»: Hellish Rebuke, Возмездие и Primordial Ward (иммунитет реакцией). */
export function offerDamageReactions(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  target: Token,
  source: Token,
  damage: { amount: number; damageType?: string } = { amount: 0 }
): void {
  if (isIncapacitated(target.conditions)) return;
  if (!reactionSlotFree(ctx.manager, room, mapId, target)) return;
  const features = availableFeatureReactions(room, target, 'damage').filter((def) => {
    if (featureKind(def)?.damageWindow !== true) return false;
    if (def.rangeFeet && !withinFeet(room, target, source, def.rangeFeet)) return false;
    return true;
  });
  // Primordial Ward: реакция на урон одного из типов эффекта — иммунитет к нему.
  const wardType = damage.damageType;
  const ward = wardType ? target.effects.find((e) => wardReactionOf(e)?.types.includes(wardType)) : undefined;
  // Fount of Moonlight: вспышка по видимому существу в 60 фт, нанёсшему урон.
  const fount = target.effects.find((e) => {
    const reaction = saveConditionReactionOf(e);
    return !!reaction && reactionOfferAllowed(room, mapId, target, source, reaction.feet);
  });
  const options: ReactionOption[] = [
    ...reactionSpellOptions(room, target, 'damage'),
    ...features.map((def) => featureOption(def, room, target)),
    ...(ward
      ? [
          {
            id: `ward:${ward.id}`,
            name: 'Иммунитет (реакция)',
            kind: 'effect' as const,
            spellKey: ward.sourceKey ?? 'XGE:Primordial Ward',
          },
        ]
      : []),
    ...(fount
      ? [
          {
            id: `fount:${fount.id}`,
            name: 'Ослепляющая вспышка (реакция)',
            kind: 'effect' as const,
            spellKey: fount.sourceKey ?? 'XPHB:Fount of Moonlight',
          },
        ]
      : []),
  ];
  if (!options.length) return;
  const audience = audienceOf(ctx.manager, room, mapId, target);
  if (!audience.length) return;
  openReactionWindow(ctx, room, {
    mapId,
    trigger: 'damage',
    sourceName: source.name,
    offers: [
      {
        token: target,
        audience,
        options,
        apply: (choice: ReactionChoice): boolean => {
          const currentRoom = ctx.getRoom();
          if (!choice.optionId || !currentRoom) return true;
          if (choice.optionId.startsWith('feature:')) {
            const id = choice.optionId.slice('feature:'.length);
            const def = findFeatureReaction(currentRoom, target, ['damage'], id);
            if (def && featureKind(def)?.damageBack === true) {
              applyDamageBackReaction(ctx, currentRoom, choice, source, def);
            } else {
              applyCounterAttack(ctx, currentRoom, choice, source);
            }
          } else if (choice.optionId.startsWith('ward:')) applyWardReaction(ctx, currentRoom, choice, damage);
          else if (choice.optionId.startsWith('fount:')) applyFountReaction(ctx, currentRoom, choice, source);
          else applyReactionChoice(ctx, currentRoom, choice, [source]);
          return true;
        },
      },
    ],
    done: () => {
      const currentRoom = ctx.getRoom();
      if (currentRoom) ctx.syncCombat(currentRoom, mapId);
    },
  });
}

export interface AttackMissRerollResult {
  total: number;
  crit: boolean;
  fumble: boolean;
  hit: boolean;
}

export interface AttackMissWindowOutcome {
  bonus: number;
  inspiration: number;
  reroll?: AttackMissRerollResult;
  redirectedTo?: { target: Token; mapId: string };
}

export interface AttackMissWindowOptions {
  fumble?: boolean;
  reroll?: (spec: { bonus?: number; advantage?: boolean }, target: Token) => AttackMissRerollResult | null;
}

/**
 * Окно после промаха: реакции предметов на свой промах (missWithAttack) и на
 * чужой промах (missedByAttack), Ответный удар цели, Направленный удар (+10) и
 * кости вдохновения (не на нат. 1).
 */
export function openAttackMissWindows(
  ctx: ConnCtx,
  room: Room,
  plan: Pick<AttackWindowPlan, 'attacker' | 'attackerMapId' | 'target' | 'targetMapId' | 'rangeType'>,
  onResolved: (outcome: AttackMissWindowOutcome) => void,
  extraOffers: ReactionOfferInput[] = [],
  opts: AttackMissWindowOptions = {}
): boolean {
  const { target, targetMapId } = plan;
  if (!target || !targetMapId) return false;
  const melee = plan.rangeType !== 'ranged';
  const features = availableFeatureReactions(room, target, 'attackMiss').filter(
    (def) => featureKind(def)?.missWindow?.({ def, melee }) ?? false
  );
  const offers: ReactionOfferInput[] = [];
  let bonus = 0;
  let inspiration = 0;
  let rerollOutcome: AttackMissRerollResult | undefined;
  let redirectedTo: { target: Token; mapId: string } | undefined;
  let redirectPending = false;
  let finished = false;
  const finish = (): void => {
    if (finished) return;
    finished = true;
    onResolved({
      bonus,
      inspiration,
      ...(rerollOutcome ? { reroll: rerollOutcome } : {}),
      ...(redirectedTo ? { redirectedTo } : {}),
    });
  };

  const targetOptions: ReactionOption[] = [];
  if (reactionSlotFree(ctx.manager, room, targetMapId, target)) {
    targetOptions.push(...features.map((def) => featureOption(def, room, target)));
    targetOptions.push(
      ...collectMissedByAttackHookReactions(ctx, room, targetMapId, target, plan.attacker, opts.fumble === true).map(
        hookReactionOption
      )
    );
  }
  if (targetOptions.length) {
    offers.push({
      token: target,
      audience: audienceOf(ctx.manager, room, targetMapId, target),
      options: targetOptions,
      apply: (choice: ReactionChoice): boolean => {
        const currentRoom = ctx.getRoom();
        if (!currentRoom || !choice.optionId) return true;
        if (choice.optionId.startsWith('item:reaction:')) {
          applyMissedByAttackHookReaction(ctx, currentRoom, choice, {
            target,
            attacker: plan.attacker,
            fumble: opts.fumble === true,
          });
        } else {
          applyCounterAttack(ctx, currentRoom, choice, plan.attacker);
        }
        return true;
      },
    });
  }

  // Реакции атакующего на свой промах (хук missWithAttack).
  const attackerOptions: ReactionOption[] = [];
  const attacker = plan.attacker;
  const attackerMapId = plan.attackerMapId;
  if (attacker && attackerMapId) {
    const hookMatches = collectMissWithAttackHookReactions(
      ctx,
      room,
      targetMapId,
      attacker,
      target,
      opts.fumble === true
    );
    attackerOptions.push(...hookMatches.map(hookReactionOption));
  }

  // Натуральная 1 — автопромах: бонусы к броску (+10, кости вдохновения) не могут
  // превратить её в попадание, поэтому не предлагаем их тратить.
  if (!opts.fumble) {
    for (const offer of rollBonusOffers(ctx, room, plan)) {
      if (attacker && offer.token.id === attacker.id) {
        attackerOptions.push(...offer.options);
        continue;
      }
      offers.push({
        ...offer,
        apply: (choice: ReactionChoice): boolean => {
          const currentRoom = ctx.getRoom();
          if (currentRoom) bonus += applyRollBonusChoices(ctx, currentRoom, [choice]);
          return true;
        },
      });
    }
    // Бардовское вдохновение: кости на самом атакующем (без реакции).
    if (attacker) {
      attackerOptions.push(...bonusDieOptions(attacker));
    }
  }

  if (attacker && attackerMapId && attackerOptions.length) {
    const applyAttacker = (choice: ReactionChoice): boolean => {
      const currentRoom = ctx.getRoom();
      if (!currentRoom || !choice.optionId) return true;
      if (choice.optionId.startsWith('item:reaction:')) {
        const outcome = applyMissWithAttackHookReaction(ctx, currentRoom, choice, {
          attacker,
          target,
          mapId: targetMapId,
        });
        if (!outcome) return true;
        if (outcome.kind === 'bonus') {
          bonus += outcome.amount;
          return true;
        }
        if (outcome.kind === 'reroll') {
          const result = opts.reroll?.(
            {
              ...(outcome.bonus ? { bonus: outcome.bonus } : {}),
              ...(outcome.advantage ? { advantage: true } : {}),
            },
            target
          );
          if (result) {
            rerollOutcome = result;
            if (result.hit) return false;
          }
          return true;
        }
        if (outcome.kind === 'redirect') {
          const opened = offerLeap(ctx, {
            room: currentRoom,
            mapId: targetMapId,
            caster: attacker,
            from: target,
            spellKey: 'item:reaction',
            spellName: outcome.reactionName,
            leapsLeft: 1,
            feet: outcome.radiusFeet,
            hitIds: new Set(),
            reason: 'redirect',
            hostileOnly: true,
            resume: (nextTarget) => {
              if (!ctx.getRoom()) return;
              if (nextTarget) redirectedTo = { target: nextTarget, mapId: targetMapId };
              redirectPending = false;
              finish();
            },
          });
          if (opened) {
            redirectPending = true;
            return false;
          }
          return true;
        }
        return true;
      }
      if (choice.optionId.startsWith('bonusdie:')) {
        inspiration += applyBonusDieChoices(ctx, currentRoom, plan, [choice]);
        return true;
      }
      if (choice.optionId.startsWith('feature:')) {
        bonus += applyRollBonusChoices(ctx, currentRoom, [choice]);
        return true;
      }
      return true;
    };
    offers.push({
      token: attacker,
      audience: audienceOf(ctx.manager, room, attackerMapId, attacker),
      options: attackerOptions,
      apply: applyAttacker,
    });
  }

  if (!offers.length && !extraOffers.length) return false;
  return openReactionWindow(ctx, room, {
    mapId: targetMapId,
    trigger: 'attackMiss',
    sourceName: plan.attacker?.name,
    offers: [...offers, ...extraOffers],
    done: () => {
      const currentRoom = ctx.getRoom();
      if (!currentRoom) {
        if (!finished) {
          finished = true;
          onResolved({ bonus: 0, inspiration: 0 });
        }
        return;
      }
      ctx.syncCombat(currentRoom, targetMapId);
      if (redirectPending) return;
      finish();
    },
  });
}

/** Условия открытия окна попадания: AC и итог броска уже посчитаны резолвером. */
export interface AttackHitWindowInput {
  ac: number;
  total: number;
  melee: boolean;
  crit?: boolean;
  /** Только реакции предметов (без черт/заклинаний). */
  itemOnly?: boolean;
}

/** Окно попадания: Shield/Absorb/Отражение/Режущие слова у цели и защитников-союзников. */
export function openAttackHitWindows(
  ctx: ConnCtx,
  room: Room,
  plan: Pick<AttackWindowPlan, 'attacker' | 'attackerMapId' | 'target' | 'targetMapId' | 'damageType'>,
  input: AttackHitWindowInput,
  onResolved: (mods: WeaponDamageMods) => void
): boolean {
  const { target, targetMapId } = plan;
  if (!target || !targetMapId) return false;
  const { ac, total, melee } = input;
  const itemOnly = input.itemOnly === true;
  const features = !itemOnly ? availableFeatureReactions(room, target, 'attackHit').filter((def) => {
    const query: HitWindowQuery = {
      ctx,
      room,
      mapId: targetMapId,
      reactor: target,
      protectedToken: target,
      def,
      self: true,
      melee,
      total,
      ac,
      damageType: plan.damageType,
      attacker: plan.attacker,
    };
    return featureKind(def)?.hitWindow?.(query) ?? false;
  }) : [];
  const spellOpts = !itemOnly
    ? reactionSpellOptions(room, target, 'attackHit').filter((o) => {
        const absorb = absorbTypesOf(o.spellKey ?? '');
        if (absorb.length) return !!plan.damageType && absorb.includes(plan.damageType);
        return total < ac + acBonusOf(room, o);
      })
    : [];
  const options: ReactionOption[] = [
    ...(itemOnly ? [] : spellOpts),
    ...(itemOnly ? [] : features.map((def) => featureOption(def, room, target))),
    ...(itemOnly ? [] : bonusDieOptions(target, 'ac')),
  ];
  // Реакции предметов: попадание по себе (hitByAttack) и по союзнику в радиусе (allyHitByAttack).
  const hookSources = collectHitHookReactions(ctx, room, targetMapId, target, plan.attacker, input.crit === true);
  const targetHook = hookSources.find((source) => source.token.id === target.id);
  if (targetHook) options.push(...targetHook.matches.map(hookReactionOption));
  // Опции защитников-союзников: Щит духов (снижение урона) и Защитный манёвр (+AC).
  const helperOffers: ReactionOfferInput[] = [];
  for (const helper of itemOnly ? [] : ctx.manager.findMap(room, targetMapId)?.tokens ?? []) {
    if (helper.id === target.id || helper.id === plan.attacker?.id) continue;
    if (isIncapacitated(helper.conditions)) continue;
    if (!reactionSlotFree(ctx.manager, room, targetMapId, helper)) continue;
    const defs = availableFeatureReactions(room, helper, 'attackHit').filter((def) => {
      const query: HitWindowQuery = {
        ctx,
        room,
        mapId: targetMapId,
        reactor: helper,
        protectedToken: target,
        def,
        self: false,
        melee,
        total,
        ac,
        damageType: plan.damageType,
        attacker: plan.attacker,
      };
      return featureKind(def)?.hitWindow?.(query) ?? false;
    });
    if (!defs.length) continue;
    helperOffers.push(featureOffer(ctx, room, targetMapId, helper, defs));
  }
  // Реакции предметов у защитников-союзников (allyHitByAttack).
  for (const source of hookSources) {
    if (source.token.id === target.id) continue;
    const hookOptions = source.matches.map(hookReactionOption);
    const existing = helperOffers.find((offer) => offer.token.id === source.token.id);
    if (existing) {
      existing.options.push(...hookOptions);
    } else {
      helperOffers.push({
        token: source.token,
        audience: source.audience,
        options: hookOptions,
      });
    }
  }
  // Боевое вдохновение (Доблесть): кость атакующего в урон — без реакции.
  const attackerOffers: ReactionOfferInput[] = [];
  if (!itemOnly && plan.attacker && plan.attackerMapId) {
    const dice = bonusDieOptions(plan.attacker, 'damage');
    if (dice.length) {
      attackerOffers.push({
        token: plan.attacker,
        audience: audienceOf(ctx.manager, room, plan.attackerMapId, plan.attacker),
        options: dice,
      });
    }
  }
  const mods: WeaponDamageMods = {};
  const applyChoice = (choice: ReactionChoice): boolean => {
    const currentRoom = ctx.getRoom();
    if (!choice.optionId || !currentRoom) return true;
    // «Принять удар на себя» уже выбран — остальные варианты окна не применяем.
    if (mods.takeHit) return true;
    if (choice.optionId.startsWith('item:reaction:')) {
      applyHitHookReaction(ctx, currentRoom, choice, mods, {
        protectedToken: target,
        targetMapId,
        attacker: plan.attacker,
        crit: input.crit === true,
        ...(plan.damageType ? { damageType: plan.damageType } : {}),
      });
      return true;
    }
    const combat = applyCombatInspirationChoices(ctx, currentRoom, plan, target, [choice]);
    if (combat.extraDamage) mods.extraDamage = (mods.extraDamage ?? 0) + combat.extraDamage;
    if (combat.extraAc) mods.extraAc = (mods.extraAc ?? 0) + combat.extraAc;
    const extra = attackWindowMods(ctx, currentRoom, targetMapId, [choice]);
    if (extra.halveDamage) mods.halveDamage = true;
    if (extra.flatReduction) mods.flatReduction = (mods.flatReduction ?? 0) + extra.flatReduction;
    if (extra.extraAc) mods.extraAc = (mods.extraAc ?? 0) + extra.extraAc;
    if (extra.redirect) mods.redirect = extra.redirect;
    if (choice.optionId.startsWith('spell:')) {
      applyReactionChoice(ctx, currentRoom, choice, [target], plan.damageType);
    }
    return true;
  };
  const offers: ReactionOfferInput[] = [];
  if (options.length && reactionSlotFree(ctx.manager, room, targetMapId, target)) {
    offers.push({
      token: target,
      audience: audienceOf(ctx.manager, room, targetMapId, target),
      options,
      apply: applyChoice,
    });
  }
  for (const offer of helperOffers) offers.push({ ...offer, apply: applyChoice });
  for (const offer of attackerOffers) offers.push({ ...offer, apply: applyChoice });
  if (!offers.length) return false;
  return openReactionWindow(ctx, room, {
    mapId: targetMapId,
    trigger: 'attackHit',
    sourceName: plan.attacker?.name,
    offers,
    done: () => {
      const currentRoom = ctx.getRoom();
      if (!currentRoom) {
        onResolved({});
        return;
      }
      ctx.syncCombat(currentRoom, targetMapId);
      onResolved(mods);
    },
  });
}

/** Часть плана атаки, нужная окнам реакций (общая для оружия и заклинаний). */
export type AttackWindowRef = Pick<
  AttackWindowPlan,
  'attacker' | 'attackerMapId' | 'target' | 'targetMapId' | 'damageType' | 'rangeType'
>;

/** Чем закончился промах после всех окон: моды и причина. */
export interface AttackWindowMiss {
  /** Модификаторы, накопленные окнами (Щит, Направленный удар…). */
  mods: WeaponDamageMods;
  /** Бонус окна промаха, не превративший промах в попадание (0 — окна не было). */
  bonus: number;
  /** Окно промаха открывалось (даже если опции не выбраны). */
  windowOpened: boolean;
  /** Промах вызван окном попадания (Щит/Парирование), а не исходным броском. */
  negatedByHitWindow: boolean;
}

export interface AttackWindowChainOptions {
  ctx: ConnCtx;
  room: Room;
  plan: AttackWindowRef;
  /** Крит броска: влияет на повторную проверку попадания после окон. */
  crit: () => boolean;
  /** Натуральная 1: автопромах, бонусы окна промаха его не превращают в попадание. */
  fumble?: () => boolean;
  /** AC указанной цели для окна попадания (пересчитывается между вложенными окнами). */
  ac: (target: Token) => number;
  /** AC после модификаторов окна; по умолчанию — свежий AC + `mods.extraAc`. */
  recheckAc?: (mods: WeaponDamageMods, target: Token) => number;
  /** Открывать ли окно попадания (нет карты, крит и т.п.). */
  canOpenHitWindows?: () => boolean;
  /** В окне попадания предлагать только реакции предметов (крит оружием). */
  onlyItemHooks?: () => boolean;
  /** Доп. офферы окна промаха (смайты на промах, Lightning Arrow и подобные). */
  missOffers?: () => ReactionOfferInput[];
  /** Бонус окна промаха принят (Направленный удар): обновить штраф/флаги атаки. */
  onMissBonus?: (bonus: number) => void;
  /** Попадание окончательно подтверждено (для флагов `hitSuccess` резолвера). */
  onHitConfirmed?: () => void;
  /** Переброс промахнувшейся атаки (хук missWithAttack). */
  reroll?: (
    spec: { bonus?: number; advantage?: boolean },
    target: Token
  ) => AttackMissRerollResult | null;
  /** Попадание подтверждено после всех окон. */
  onHit: (mods: WeaponDamageMods, target: Token | null, mapId: string | null, total: number) => void;
  /** Атака промахнулась после всех окон. */
  onMiss: (miss: AttackWindowMiss, target: Token | null, mapId: string | null) => void;
}

/**
 * Общая оркестрация окон атаки (P5): попадание → окно попадания → пересчёт AC
 * с накопленными `carry` → реакции атакующего на попадание/крит → промах → окно
 * промаха (включая реакции на промах и перенаправление) → снова попадание.
 */
export function createAttackWindowChain(opts: AttackWindowChainOptions): {
  /** Исходный бросок — попадание. */
  hit: (total: number, carry?: WeaponDamageMods) => void;
  /** Исходный бросок — промах; `ac` — AC для порога окна промаха. */
  miss: (total: number, ac: number, carry?: WeaponDamageMods) => void;
} {
  const { ctx, room, plan } = opts;
  const recheckAc =
    opts.recheckAc ??
    ((mods: WeaponDamageMods, target: Token) => acAfterMods(opts.ac(target), mods));
  let currentTarget = plan.target;
  let currentMapId = plan.targetMapId;

  const planFor = (target: Token, mapId: string): AttackWindowRef => ({
    ...plan,
    target,
    targetMapId: mapId,
  });

  const openMiss = (baseTotal: number, acAfter: number, carry: WeaponDamageMods, negated: boolean): void => {
    if (!currentTarget || !currentMapId) return;
    const targetNow = currentTarget;
    const mapNow = currentMapId;
    const finish = (windowOpened: boolean, bonus: number): void =>
      opts.onMiss({ mods: carry, bonus, windowOpened, negatedByHitWindow: negated }, targetNow, mapNow);
    const opened = openAttackMissWindows(
      ctx,
      room,
      planFor(targetNow, mapNow),
      (outcome) => {
        if (!ctx.getRoom()) return;
        const added = outcome.bonus + outcome.inspiration;
        const critNow = opts.crit();
        const fumbleNow = opts.fumble?.() ?? false;
        if (outcome.redirectedTo) {
          const next = outcome.redirectedTo;
          const total = baseTotal + added;
          const acNext = opts.ac(next.target);
          currentTarget = next.target;
          currentMapId = next.mapId;
          if (resolveAttack(total, critNow, fumbleNow, acNext)) {
            if (added > 0) opts.onMissBonus?.(added);
            opts.onHitConfirmed?.();
            openHit(total, carry);
            return;
          }
          openMiss(total, acNext, carry, negated);
          return;
        }
        if (outcome.reroll) {
          const total = outcome.reroll.total + added;
          if (resolveAttack(total, critNow, fumbleNow, acAfter)) {
            if (added > 0) opts.onMissBonus?.(added);
            opts.onHitConfirmed?.();
            openHit(total, carry);
            return;
          }
          finish(true, added);
          return;
        }
        // Бросок мог остаться промахом (+10 не хватило) — попадания нет.
        const total = totalAfterMissWindow(
          baseTotal,
          outcome.bonus,
          outcome.inspiration,
          critNow,
          fumbleNow,
          acAfter
        );
        if (total === null) {
          finish(true, added);
          return;
        }
        opts.onMissBonus?.(added);
        opts.onHitConfirmed?.();
        openHit(total, carry);
      },
      opts.missOffers?.() ?? [],
      {
        fumble: opts.fumble?.() ?? false,
        ...(opts.reroll ? { reroll: opts.reroll } : {}),
      }
    );
    if (!opened) finish(false, 0);
  };

  const proceedAfterHit = (
    all: WeaponDamageMods,
    targetNow: Token | null,
    mapNow: string | null,
    total: number
  ): void => {
    const attacker = plan.attacker;
    if (!attacker || !targetNow || !mapNow) {
      opts.onHit(all, targetNow, mapNow, total);
      return;
    }
    const hookTaken = all.takeHit
      ? ctx.manager.findToken(room, all.takeHit.mapId, all.takeHit.tokenId)
      : undefined;
    const hookTarget = hookTaken ?? targetNow;
    const hookMapId = hookTaken && all.takeHit ? all.takeHit.mapId : mapNow;
    const critNow = opts.crit() && !all.negateCrit;
    const matches = collectOffensiveHitHookReactions(ctx, room, hookMapId, attacker, critNow);
    if (!matches.length) {
      opts.onHit(all, targetNow, mapNow, total);
      return;
    }
    const opened = openReactionWindow(ctx, room, {
      mapId: hookMapId,
      trigger: 'attackHit',
      sourceName: hookTarget.name,
      offers: [
        {
          token: attacker,
          audience: audienceOf(ctx.manager, room, hookMapId, attacker),
          options: matches.map(hookReactionOption),
          apply: (choice: ReactionChoice): boolean => {
            const currentRoom = ctx.getRoom();
            if (currentRoom && choice.optionId) {
              applyOffensiveHitHookReaction(ctx, currentRoom, choice, {
                attacker,
                target: hookTarget,
                mapId: hookMapId,
                crit: critNow,
              });
            }
            return true;
          },
        },
      ],
      done: () => {
        const currentRoom = ctx.getRoom();
        if (!currentRoom) return;
        ctx.syncCombat(currentRoom, hookMapId);
        opts.onHit(all, targetNow, mapNow, total);
      },
    });
    if (!opened) opts.onHit(all, targetNow, mapNow, total);
  };

  const openHit = (total: number, carry: WeaponDamageMods): void => {
    if (!currentTarget || !currentMapId || !(opts.canOpenHitWindows?.() ?? true)) {
      opts.onHit(carry, currentTarget, currentMapId, total);
      return;
    }
    const targetNow = currentTarget;
    const mapNow = currentMapId;
    const opened = openAttackHitWindows(
      ctx,
      room,
      planFor(targetNow, mapNow),
      {
        ac: opts.ac(targetNow),
        total,
        melee: plan.rangeType !== 'ranged',
        crit: opts.crit(),
        itemOnly: opts.onlyItemHooks?.() === true,
      },
      (mods) => {
        if (!ctx.getRoom()) return;
        const all = mergeDamageMods(carry, mods);
        // Shield/Парирование: AC мог вырасти после реакций — пересчитываем попадание.
        const acNow = recheckAc(all, targetNow);
        if (acNow <= 0 || resolveAttack(total, opts.crit(), false, acNow)) {
          proceedAfterHit(all, targetNow, mapNow, total);
          return;
        }
        // Щит/Режущие слова превратили попадание в промах: снова окно промаха.
        openMiss(total, acNow, all, true);
      }
    );
    if (!opened) proceedAfterHit(carry, targetNow, mapNow, total);
  };

  return {
    hit: (total, carry = {}) => openHit(total, carry),
    miss: (total, ac, carry = {}) => openMiss(total, ac, carry, false),
  };
}
