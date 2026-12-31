
import {
  type AbilityKey,
  type AttackEntry,
  type ErrorPayload,
  type RollLabelParams,
  type Token,
} from 'shared/domain';
import {
  attackRange,
  attackRollParts,
  attackSubject,
  altitudeDiffers,
  autoCrit,
  collectAttackSources,
  distanceWithAltitude,
  isHigh,
  combineRollParts,
  critDamageRollParts,
  critRangeFor,
  critThresholdFor,
  damageRollParts,
  exhaustionRollPenalty,
  gridDistanceFeet,
  hostileTokens,
  isKenseiAttack,
  isSurrounded,
  isUnarmedAttack,
  kenseiMonkLevel,
  lightLevelAt,
  magicalDamageType,
  magicWeaponAttacks,
  modifiedValue,
  proficiencyBonus,
  attackRollExpression,
  resolveAbilityMods,
  resolveAttack,
  seesInvisible,
  seesHidden,
  shadowBladeEffectIdOf,
  sheetProficiencyExpr,
  sourcesCounts,
  takenDamageParts,
  tokenVisibleFrom,
  wallsWithZones,
  weaponRolls,
  weaponHasProperty,
  withRollParts,
  type ModifierContext,
} from 'shared/rules';
import { DiceParseError, isCriticalHit, parseDiceExpression, type DiceRollResult } from 'shared';
import type { ConnCtx } from './context';
import type { Room } from '../roomTypes';
import { actorStats, creatureTypeOf } from '../room/actor';
import { attackDamageRoll, attackHitRoll, type WeaponDamageMods } from '../room/attackMath';
import { attackSight, attackUnseen } from '../room/vision';
import { applyAttackRiders } from './attackRiders';
import { applyDamage } from './damage';
import { removeBrokenEffects } from './effectsApply';
import { fail } from './errors';
import { fireHitByAttack } from './triggerDamage';
import { applyDamageMastery, applyHitMastery, consumeAttackRollEffects, consumeIncomingAttackEffects, grazeDamage, spendAttackCharges } from './masteries';
import { pushRollMessage } from './messages';
import { emitWeaponAttackFx } from './fx';
import { misdirectCheck } from './misdirect';
import { maybeRollAnim } from './rollAnim';
import { familiarCannotAttack } from './summons';
import { gateAttackOnTarget } from './triggers';
import { markUsedThisTurn, usedThisTurn } from './turnMarks';
import { controllerIdOfToken, gridSizeOfMap } from '../rooms';

export interface AttackResolveInput {
  /** Атакующий токен; null — атака только по листу (без токена на карте). */
  attacker: Token | null;
  attackerMapId: string | null;
  target: Token | null;
  targetMapId: string | null;
  attack: AttackEntry;
  prefix?: string;
  advantage?: 'a' | 'd';
  author: string;
  /** Атака по возможности: цель уже вышла из досягаемости, дистанцию не проверяем. */
  ignoreRange?: boolean;
  /**
   * Дистанция до цели-объекта (секция стены): расчёт по токену не подходит,
   * вызывающий передаёт футы до ближайшей точки и помеху от дистанции.
   */
  rangeOverride?: {
    distanceFeet: number;
    disadvantage?: boolean;
    disadvantageCode?: RollLabelParams['disadvantage'];
  };
  /** КЗ цели-объекта вместо `acForToken` (секция стены). */
  targetAcOverride?: number;
  /** Типизированные кости урона от заклинания-наездника (`1d8fire`) — на попадании. */
  riderDice?: string;
  /** Броски атаки/урона от этой характеристики вместо Силы/Ловкости (True Strike). */
  attackAbility?: AbilityKey;
  /** Хук после нанесения урона попаданием (Green-Flame Blade: вторичная цель). */
  afterHit?: (damage: WeaponDamageResult) => void;
}

export interface AttackResolveResult {
  /** Причина, почему атаку нельзя совершить (вне дистанции и т.п.). */
  error?: ErrorPayload;
  hitSuccess?: boolean;
  crit?: boolean;
  hitRoll?: DiceRollResult;
  damageRoll?: DiceRollResult;
}

/** Данные атаки, достаточные для отложенного нанесения урона (после окна реакций). */
export interface WeaponAttackPlan {
  attacker: Token | null;
  attackerMapId: string | null;
  target: Token | null;
  targetMapId: string | null;
  attack: AttackEntry;
  author: string;
  hitRoll?: DiceRollResult;
  hitSuccess: boolean | undefined;
  crit: boolean;
  penalty: number;
  baseParams: RollLabelParams;
  damageExpr: string;
}

export interface WeaponAttackRoll {
  result: AttackResolveResult;
  /** План урона; отсутствует, если атака невозможна/промах без урона. */
  plan?: WeaponAttackPlan;
}

/** Данные атаки, посчитанные до броска (для окна реакций до попадания). */
export interface WeaponAttackPrep {
  input: AttackResolveInput;
  hasTarget: boolean;
  distanceFeet: number;
  advCount: number;
  disCount: number;
  forcedDisadvantageCode?: RollLabelParams['disadvantage'];
  penalty: number;
  baseParams: RollLabelParams;
  targetAc: number;
  attackExpr: string;
  damageExpr: string;
  hasHit: boolean;
  hasDamage: boolean;
  critMin: number;
}

/**
 * Дистанция/помеха и выражения атаки без броска: окно реакций (`attackRoll`,
 * например Warding Flare) должно открыться до d20.
 */
export function prepareWeaponAttack(
  ctx: ConnCtx,
  input: AttackResolveInput
): { error?: ErrorPayload; prep?: WeaponAttackPrep } {
  const { manager } = ctx;
  const room = ctx.getRoom();
  if (!room) return {};
  const { attacker, attackerMapId, target, targetMapId, attack } = input;
  // Фамильяр (Find Familiar) не атакует без Pact of the Chain.
  if (familiarCannotAttack(attacker)) {
    return { error: { code: 'familiarNoAttack', params: { name: attacker?.name ?? '' } } };
  }
  // Своё оружие в себя не наводится (мисклик по своему токену, а не боевое действие).
  if (attacker && target && attacker.id === target.id && !isUnarmedAttack(attack)) {
    return { error: { code: 'attackSelf' } };
  }
  const attackerControllerId = attacker ? controllerIdOfToken(room, attacker) : undefined;
  const attackerSheet = attackerControllerId ? room.sheets[attackerControllerId] : undefined;
  const classCritMin = attackerSheet ? critRangeFor(attackerSheet.classes) : 20;
  // Sword of Kas и подобные: эффект/предмет снижает порог крита для своего оружия (19–20).
  const critMin = Math.min(classCritMin, critThresholdFor(attacker?.effects, attack.weaponKey));
  const attackerType = creatureTypeOf(room, attacker);
  const targetType = creatureTypeOf(room, target);
  // Бонус владения — из листа (число или кость), иначе по уровням классов.
  const proficiency = attackerSheet ? sheetProficiencyExpr(attackerSheet) : String(proficiencyBonus(1));
  // Кэнсэй-оружие: атака оружием основной руки кэнсэя-монаха.
  const kenseiWeapon =
    !!attacker &&
    isKenseiAttack(
      { attacks: attackerSheet?.attacks, hands: attackerSheet?.hands, classes: attackerSheet?.classes },
      attack
    );

  let distanceFeet = 0;
  let hasTarget = false;
  let forcedDisadvantage = false;
  let forcedDisadvantageCode: RollLabelParams['disadvantage'];
  let unseenTarget = false;
  let unseenAttacker = false;
  let surrounded = false;
  let dusk = false;

  // Досягаемость: бонус эффекта учитывается только в свой ход (Battering Roots).
  const reachBonus =
    attacker && attackerMapId
      ? (() => {
          const combat = manager.combatOf(room, attackerMapId);
          if (combat?.active && !manager.isActiveToken(room, attackerMapId, attacker.id)) return 0;
          return modifiedValue(0, attacker.effects, 'reach');
        })()
      : 0;

  if (attacker && attackerMapId && target && targetMapId === attackerMapId && target.id !== attacker.id) {
    const map = manager.findMap(room, attackerMapId);
    if (map) {
      const size = gridSizeOfMap(map);
      const grid = { size, offsetX: map.grid.offsetX, offsetY: map.grid.offsetY };
      distanceFeet = distanceWithAltitude(gridDistanceFeet(attacker, target, size), attacker, target);
      if (!input.ignoreRange) {
        const adjacentEnemy = map.tokens.some(
          (t) =>
            t.id !== attacker.id &&
            hostileTokens(attacker, t) &&
            distanceWithAltitude(gridDistanceFeet(attacker, t, size), attacker, t) <= 5
        );
        const range = attackRange(attack, distanceFeet, adjacentEnemy, reachBonus, altitudeDiffers(attacker, target));
        if (range.outOfRange) {
          return {
            error: range.error ?? { code: 'attackOutOfRange', params: { feet: Math.round(distanceFeet) } },
          };
        }
        forcedDisadvantage = range.disadvantage;
        forcedDisadvantageCode = range.disadvantageCode;
      }
      // 5e: атака требует видимой цели — достаточно одной видимой клетки подошвы.
      if (!input.ignoreRange && !tokenVisibleFrom(attacker, target, wallsWithZones(map.walls, map.zones, grid), grid)) {
        return { error: { code: 'noClearPath' } };
      }
      hasTarget = true;
      const sight = attackSight(room, map);
      const unseen = attackUnseen(room, attacker, target, map, sight);
      unseenTarget = unseen.unseenTarget;
      unseenAttacker = unseen.unseenAttacker;
      // Shadow Blade: цель в сумерках/темноте — преимущество (клинок тени).
      if (shadowBladeEffectIdOf(attack)) {
        dusk = lightLevelAt(sight, { x: target.x, y: target.y }) !== 'bright';
      }
      // Опциональное правило «Окружение»: преимущество смежным врагам окружённой цели.
      surrounded =
        room.optionalRules.surrounded &&
        distanceFeet <= 5 &&
        hostileTokens(attacker, target) &&
        isSurrounded({
          target,
          tokens: map.tokens,
          grid,
          walls: wallsWithZones(map.walls, map.zones, grid),
          bounds: { width: map.width, height: map.height },
        });
    }
  } else if (attacker && attackerMapId && input.rangeOverride) {
    // Цель-объект (секция стены): дистанцию и помеху считал вызывающий (до ближайшей точки);
    // скрытность, сумерки и окружение к объекту неприменимы.
    distanceFeet = input.rangeOverride.distanceFeet;
    hasTarget = true;
    forcedDisadvantage = input.rangeOverride.disadvantage ?? false;
    forcedDisadvantageCode = input.rangeOverride.disadvantageCode;
  }

  const { hit: rawHit, damage: rawDamage } = weaponRolls(attack);
  if (!rawHit && !rawDamage) return {};

  // Преимущество/помеха: явный выбор + состояния + эффекты атакующего/цели + дистанция.
  const abilities = attacker ? manager.abilitiesForToken(room, attacker) : undefined;
  // True Strike: броски атаки и урона — от заклинательной характеристики, не Силы/Ловкости.
  const rollAbilities =
    input.attackAbility && abilities
      ? { ...abilities, str: abilities[input.attackAbility] ?? 10, dex: abilities[input.attackAbility] ?? 10 }
      : abilities;
  // Тяжёлое оружие: помеха, если профильная характеристика ниже 13 (решение владельца:
  // ближний бой — Сила, дальний — Ловкость).
  const heavyPenalty =
    weaponHasProperty(attack, 'H') && abilities
      ? (attack.rangeType === 'ranged' ? abilities.dex : abilities.str) < 13
      : false;
  // Формулы могут содержать характеристики и бонус владения: d20+str, d20+pb.
  const hit = rawHit ? resolveAbilityMods(rawHit, rollAbilities, proficiency) : '';
  const damage = rawDamage ? resolveAbilityMods(rawDamage, rollAbilities, proficiency) : '';
  const effectCtx = {
    rangeType: attack.rangeType,
    attackType: attack.rangeType === 'melee' || attack.rangeType === 'ranged' ? attack.rangeType : undefined,
    weapon: true,
    weaponKey: attack.weaponKey,
    unarmed: isUnarmedAttack(attack),
    kenseiWeapon,
    attackerType,
    targetType,
    // Бросок атаки ещё не сделан: крит-модификаторы (`filter.crit`/`nat20`) не применяются.
    crit: false,
    nat20: false,
    // Vex и подобные эффекты «против этой цели» (filter.targetId).
    targetId: target?.id,
    // Отвлекающий удар: преимущество только от атак не-источника.
    attackerId: attacker?.id,
  } as const;
  const effectParts = attackRollParts(attacker?.effects, target?.effects, effectCtx, abilities);
  // Источники adv/dis — единый сборщик (тот же, что у клиентского предпросмотра).
  const sources = collectAttackSources({
    explicit: input.advantage,
    attackerConditions: attacker?.conditions,
    targetConditions: target?.conditions,
    rangeType: attack.rangeType,
    forcedDisadvantage,
    forcedDisadvantageCode,
    heavy: heavyPenalty,
    effectMode: effectParts.mode,
    attackerEffects: attacker?.effects,
    targetEffects: target?.effects,
    effectContext: effectCtx,
    abilities,
    includeTarget: hasTarget,
    attackerHigh: isHigh(attacker),
    targetHigh: isHigh(target),
    unseenTarget,
    unseenAttacker,
    surrounded,
    dusk,
    attackerSeesInvisible: seesInvisible(attacker?.effects),
    targetSeesInvisible: seesInvisible(target?.effects),
    // Скрытый: виден с соседней клетки, истинным зрением (в пределах) или See Invisibility.
    attackerSeesHidden:
      !!attacker && !!target && hasTarget &&
      seesHidden({ effects: attacker.effects, senses: actorStats(room, attacker).senses }, distanceFeet),
    targetSeesHidden:
      !!attacker && !!target && hasTarget &&
      seesHidden({ effects: target.effects, senses: actorStats(room, target).senses }, distanceFeet),
  });
  const { advantage: advCount, disadvantage: disCount } = sourcesCounts(sources);

  const penalty = exhaustionRollPenalty(attacker?.conditions);
  // Магические атаки (Magic Weapon / предмет с «Магические атаки» / кэнсэй 6+): физический тип
  // урона в сообщениях и защитах — `magicalSlashing`/`magicalPiercing`/`magicalBludgeoning`.
  const magicWeapon =
    magicWeaponAttacks(attacker?.effects, attack.weaponKey) ||
    (kenseiWeapon && kenseiMonkLevel(attackerSheet?.classes) >= 6);
  const baseDamageType = magicWeapon ? magicalDamageType(attack.damageType) : attack.damageType;
  const baseParams: RollLabelParams = {
    subject: attackSubject(attack, input.prefix),
    distanceFeet: hasTarget ? Math.round(distanceFeet) : undefined,
    disadvantage: forcedDisadvantageCode,
    damageType: baseDamageType,
    penalty: penalty || undefined,
    sources: sources.length ? sources : undefined,
  };

  const targetAc = target
    ? manager.acForToken(room, target, weaponAttackContext(attack, { attackerType, targetType }))
    : (input.targetAcOverride ?? 0);
  const attackExpr = hit ? withRollParts(attackRollExpression(hit), { flat: effectParts.flat, dice: effectParts.dice }) : '';
  const damageParts = combineRollParts([
    damageRollParts(
      attacker?.effects,
      {
        rangeType: attack.rangeType,
        attackType: attack.rangeType === 'melee' || attack.rangeType === 'ranged' ? attack.rangeType : undefined,
        damageType: attack.damageType,
        targetId: target?.id,
        // Оружейный контекст: модификаторы с `filter.weapon` (Magic Weapon, Divine Favor).
        weapon: true,
        weaponKey: attack.weaponKey,
        unarmed: isUnarmedAttack(attack),
        kenseiWeapon,
        attackerType,
        targetType,
        // Базовый урон: крит-модификаторы (`filter.crit`/`nat20`) добавит applyWeaponAttackDamage.
        crit: false,
        nat20: false,
      },
      abilities
    ),
    // Доп. урон по цели от атак источника (Spirit Shroud: цель под аурой).
    takenDamageParts(target?.effects, attacker?.id),
  ]);
  const damageExpr = damage ? withRollParts(damage, damageParts) : '';

  return {
    prep: {
      input,
      hasTarget,
      distanceFeet,
      advCount,
      disCount,
      forcedDisadvantageCode,
      penalty,
      baseParams,
      targetAc,
      attackExpr,
      damageExpr,
      hasHit: !!hit,
      hasDamage: !!damage,
      critMin,
    },
  };
}

/** Бросок попадания/крита по подготовленным данным + сообщение в чат. */
export function rollPreparedAttack(
  ctx: ConnCtx,
  prep: WeaponAttackPrep,
  opts: { extraDisadvantage?: boolean } = {}
): WeaponAttackRoll {
  const room = ctx.getRoom();
  if (!room) return { result: {} };
  const { attacker, attackerMapId, target, targetMapId, attack, author } = prep.input;

  const disCount = prep.disCount + (opts.extraDisadvantage ? 1 : 0);
  const result: AttackResolveResult = {};

  try {
    // Формула урона — данные листа/статблока: битую отсекаем до наездников и броска попадания.
    if (prep.hasDamage) parseDiceExpression(prep.damageExpr);
    let crit = false;
    let hitSuccess: boolean | undefined;
    if (prep.hasHit) {
      const hit = attackHitRoll({
        attackExpr: prep.attackExpr,
        advCount: prep.advCount,
        disCount,
        penalty: prep.penalty,
        critMin: prep.critMin,
        targetAc: prep.targetAc,
        autoCrit: prep.hasTarget && !!target && autoCrit(target.conditions, prep.distanceFeet, attack.rangeType),
      });
      // Анимация d20 у бросающего — по личному шансу (ничего не ждёт).
      maybeRollAnim(ctx, hit.hitRoll);
      crit = hit.crit;
      hitSuccess = hit.hitSuccess;
      const params: RollLabelParams = {
        ...prep.baseParams,
        hit: hitSuccess === undefined ? undefined : hitSuccess ? 'hit' : 'miss',
      };
      pushRollMessage(ctx, room, { author, roll: hit.hitRoll, kind: 'attack', params, crit: hit.crit });
      // Анимация удара оружием/природным оружием: нужны оба токена на одной карте.
      if (attacker && attackerMapId && target && targetMapId && targetMapId === attackerMapId) {
        emitWeaponAttackFx(ctx, {
          mapId: attackerMapId,
          attacker,
          target,
          name: attack.name,
          rangeType: attack.rangeType,
          ...(attack.weaponKey ? { weaponKey: attack.weaponKey } : {}),
          ...(attack.kind ? { kind: attack.kind } : {}),
          ...(attack.damageType ? { damageType: attack.damageType } : {}),
          outcome: crit && hitSuccess ? 'crit' : hitSuccess ? 'hit' : 'miss',
        });
      }
      // Sap/Vex/Zephyr: одноразовые эффекты сгорают после броска атаки (даже промаха);
      // Zephyr Strike добавляет райдер (1d8 силовым) к урону этой атаки.
      if (attacker && attackerMapId) {
        const consumed = consumeAttackRollEffects(ctx, room, attackerMapId, attacker, target);
        if (consumed.rider) {
          prep.damageExpr = `${prep.damageExpr} + ${consumed.rider.dice}${consumed.rider.damageType}`;
        }
        spendAttackCharges(ctx, room, attackerMapId, attacker, attack);
      }
      // Отвлекающий удар: следующая чужая атака по цели потратила преимущество.
      if (target && targetMapId) consumeIncomingAttackEffects(ctx, room, targetMapId, target, attacker ?? null);
      // Invisibility: бросок атаки досрочно обрывает эффект (даже промах).
      if (attacker && attackerMapId) removeBrokenEffects(ctx, room, attackerMapId, attacker, 'ownAttackRoll');
      result.hitRoll = hit.hitRoll;
      result.hitSuccess = hitSuccess;
      result.crit = crit;
    }
    // План отдаём и при промахе: окно после промаха (Riposte) должно успеть сработать,
    // урон в этом случае не наносится (`applyWeaponAttackDamage` вернёт undefined).
    if (prep.hasDamage) {
      return {
        result,
        plan: {
          attacker,
          attackerMapId,
          target,
          targetMapId,
          attack,
          author,
          hitRoll: result.hitRoll,
          hitSuccess,
          crit,
          penalty: prep.penalty,
          baseParams: prep.baseParams,
          damageExpr: prep.damageExpr,
        },
      };
    }
  } catch (e) {
    if (!(e instanceof DiceParseError)) throw e;
    fail(ctx, 'badRoll');
  }

  return { result };
}

/**
 * Бросок атаки оружием: подготовка → бросок. Урон наносит `applyWeaponAttackDamage`
 * (после окна реакций, если оно было).
 */
export function rollWeaponAttack(ctx: ConnCtx, input: AttackResolveInput): WeaponAttackRoll {
  const { error, prep } = prepareWeaponAttack(ctx, input);
  if (error) return { result: { error } };
  if (!prep) return { result: {} };
  return rollPreparedAttack(ctx, prep);
}

export interface WeaponDamageResult {
  roll: DiceRollResult;
  /** Сколько урона реально ушло в HP (0 — защита/нет учёта HP). */
  applied: number;
}

/** Метка «Свирепый атакующий уже сработал в этом ходу». */
const SAVAGE_MARK = 'feat:XPHB:savageAttacker';

/** Свирепый атакующий: раз в ход перебрасывает кости урона оружия и берёт лучший бросок. */
function savageAttackerRoll(
  ctx: ConnCtx,
  room: Room,
  plan: WeaponAttackPlan,
  expression: string,
  crit: boolean
): DiceRollResult {
  let roll = attackDamageRoll(expression, undefined, crit);
  const attacker = plan.attacker;
  if (!attacker) return roll;
  const controllerId = controllerIdOfToken(room, attacker);
  const hasFeat = (controllerId ? room.sheets[controllerId]?.choices : undefined)?.some(
    (c) => c.kind === 'feat' && c.key === 'XPHB:savageAttacker'
  );
  if (!hasFeat || usedThisTurn(room, plan.attackerMapId ?? null, SAVAGE_MARK)) return roll;
  const again = attackDamageRoll(expression, undefined, crit);
  if (again.total > roll.total) roll = again;
  markUsedThisTurn(ctx, room, plan.attackerMapId ?? null, SAVAGE_MARK);
  return roll;
}

/** Контекст оружейной атаки для условных AC и защит от урона (Shield of Missile Attraction). */
export function weaponAttackContext(
  attack: AttackEntry,
  extra: Pick<ModifierContext, 'attackerType' | 'targetType'> = {}
): ModifierContext {
  const rangeType = attack.rangeType;
  return {
    rangeType,
    ...(rangeType === 'melee' || rangeType === 'ranged' ? { attackType: rangeType } : {}),
    weapon: true,
    ...(attack.weaponKey ? { weaponKey: attack.weaponKey } : {}),
    unarmed: isUnarmedAttack(attack),
    ...extra,
  };
}

/** Объединяет основной бросок урона с отдельным броском крит-бонуса (не удваивается критом). */
function mergeBonusDamageRoll(base: DiceRollResult, bonus: DiceRollResult, expr: string): DiceRollResult {
  return {
    ...base,
    expression: `${base.expression} + ${expr}`,
    dice: [...base.dice, ...bonus.dice],
    modifier: base.modifier + bonus.modifier,
    total: base.total + bonus.total,
    breakdown: [base.breakdown, bonus.breakdown].filter(Boolean).join(' + '),
    damageParts: [...base.damageParts, ...bonus.damageParts],
  };
}

/** Урон по плану атаки; пересчитывает попадание (реакции могли поднять AC). */
export function applyWeaponAttackDamage(
  ctx: ConnCtx,
  plan: WeaponAttackPlan,
  mods: WeaponDamageMods = {}
): WeaponDamageResult | undefined {
  const { manager } = ctx;
  const room = ctx.getRoom();
  if (!room) return undefined;
  const { target, targetMapId, attack, crit, baseParams, damageExpr } = plan;
  // Magic Weapon: физурон оружейных атак носителя идёт магическими типами (обход «nonmagical» защит).
  // One with the Blade (кэнсэй, 6 ур.): кэнсэй-оружие основной руки тоже считается магическим.
  const attackerSheet = plan.attacker
    ? (() => {
        const cid = controllerIdOfToken(room, plan.attacker!);
        return cid ? room.sheets[cid] : undefined;
      })()
    : undefined;
  const kenseiMagic =
    !!plan.attacker &&
    kenseiMonkLevel(attackerSheet?.classes) >= 6 &&
    isKenseiAttack(
      { attacks: attackerSheet?.attacks, hands: attackerSheet?.hands, classes: attackerSheet?.classes },
      plan.attack
    );
  const magicWeapon = magicWeaponAttacks(plan.attacker?.effects, attack.weaponKey) || kenseiMagic;
  const damageTypeOf = (type: string | undefined) => (magicWeapon ? magicalDamageType(type) : type);
  const attackerType = creatureTypeOf(room, plan.attacker);
  const targetType = creatureTypeOf(room, target);
  const attackCtx = weaponAttackContext(attack, { attackerType, targetType });
  const damageAttack: ModifierContext = {
    ...attackCtx,
    ...(plan.attacker ? { attackerId: plan.attacker.id } : {}),
  };
  const abilities = plan.attacker ? manager.abilitiesForToken(room, plan.attacker) : undefined;

  let hitSuccess = plan.hitSuccess;
  if (hitSuccess !== false && plan.hitRoll && target && !mods.skipHitRecheck) {
    const ac = manager.acForToken(room, target, attackCtx) + (mods.extraAc ?? 0);
    if (ac > 0) hitSuccess = resolveAttack(plan.hitRoll.total + plan.penalty, crit, false, ac);
  }
  const hit = hitSuccess !== false;
  // Graze: промах оружием с мастерством — урон, равный модификатору (0 — не наносим).
  // Замена урона (Lightning Arrow) действует и по промаху — Graze её не перекрывает.
  if (!hit && !mods.replaceExpr) {
    if (plan.attacker && plan.attackerMapId && target && targetMapId) {
      const graze = grazeDamage(ctx, room, plan.attacker, attack);
      if (graze > 0) {
        applyDamage(ctx, {
          target,
          mapId: targetMapId,
          amount: graze,
          damageType: damageTypeOf(attack.damageType),
          author: plan.author,
          params: { ...baseParams, damageType: damageTypeOf(attack.damageType) },
          attack: damageAttack,
        });
      }
    }
    return undefined;
  }
  // Mirror Image: попадание может принять образ вместо цели (урона нет).
  if (hit && target && targetMapId && misdirectCheck(ctx, room, targetMapId, target, plan.attacker)) return undefined;
  // Событие hitByAttack: ответные эффекты носителя цели (Магия проклятия) — до урона,
  // чтобы сработать, даже если сам носитель погибает от этого попадания.
  if (hit && plan.attacker && target && targetMapId) {
    fireHitByAttack(ctx, room, targetMapId, plan.attacker, target, (input) => applyDamage(ctx, input));
  }
  // Sap: попадание достаточно, урон не требуется.
  if (hit && plan.attacker && plan.attackerMapId && target && targetMapId) {
    applyHitMastery(ctx, room, targetMapId, plan.attacker, target, attack);
  }

  try {
    const ride =
      hit && plan.attacker && plan.attackerMapId
        ? applyAttackRiders(ctx, room, plan.attacker, plan.attackerMapId, plan.target, mods.riders, plan.attack, {
            target: plan.target,
            crit: crit && !mods.negateCrit,
            nat20: crit && !mods.negateCrit && !!plan.hitRoll && isCriticalHit(plan.hitRoll, 20),
            targetType,
          })
        : { expr: '', notes: [] };
    for (const note of ride.notes) ctx.systemMessage(room, { code: 'attack.riderNote', params: { note } });
    const fullDamageExpr = [mods.replaceExpr ?? damageExpr, ride.expr, mods.smiteDice].filter(Boolean).join(' + ');
    const effectiveCrit = crit && !mods.negateCrit;
    // Крит-бонусы предмета (`filter.crit` / `filter.nat20`): только при активном крите и
    // отдельным броском — крит не удваивает уже критовый бонус (Mace of Smiting и подобные).
    const natural20 = effectiveCrit && !!plan.hitRoll && isCriticalHit(plan.hitRoll, 20);
    const critParts =
      effectiveCrit && plan.attacker
        ? critDamageRollParts(plan.attacker.effects, { ...damageAttack, crit: true, nat20: natural20 }, abilities)
        : undefined;
    const critExpr =
      critParts && (critParts.flat || critParts.dice.length)
        ? withRollParts('', critParts).replace(/^\+/, '')
        : '';
    const baseRoll = savageAttackerRoll(ctx, room, plan, fullDamageExpr, effectiveCrit);
    const damageRoll = critExpr
      ? mergeBonusDamageRoll(baseRoll, attackDamageRoll(critExpr, undefined, false), critExpr)
      : baseRoll;
    // Составной урон: части броска по типам; реакции (+/-) идут в основной тип.
    const parts = damageRoll.damageParts.map((part) => ({ ...part }));
    const bonus = (mods.extraDamage ?? 0) - (mods.flatReduction ?? 0);
    if (bonus && parts.length) {
      const main = parts.find((part) => (part.damageType ?? attack.damageType) === attack.damageType) ?? parts[0]!;
      main.amount += bonus;
    }
    const typedParts = magicWeapon
      ? parts.map((part) => (part.damageType ? { ...part, damageType: magicalDamageType(part.damageType)! } : part))
      : parts;
    const mainType = mods.replaceDamageType ?? attack.damageType;
    const outcome = { roll: damageRoll, applied: 0 };
    applyDamage(ctx, {
      target,
      mapId: targetMapId,
      amount: mods.zeroDamage
        ? 0
        : Math.max(0, damageRoll.total + (mods.extraDamage ?? 0) - (mods.flatReduction ?? 0)),
      damageType: damageTypeOf(mainType),
      ...(typedParts.length ? { parts: typedParts } : {}),
      halve: mods.halveDamage,
      roll: damageRoll,
      author: plan.author,
      params: { ...baseParams, damageType: damageTypeOf(mods.replaceDamageType ?? mainType) },
      crit: effectiveCrit,
      ...(plan.attacker ? { attacker: plan.attacker, melee: attack.rangeType === 'melee', hitByAttack: hit } : {}),
      attack: damageAttack,
      onResolved: (result) => {
        outcome.applied = result.applied ? result.amount : 0;
        // Vex/Slow: срабатывают при нанесённом попаданием уроне.
        if (result.applied && hit && plan.attacker && plan.attackerMapId && target && targetMapId) {
          applyDamageMastery(ctx, room, targetMapId, plan.attacker, target, attack);
        }
      },
    });
    return outcome;
  } catch (e) {
    if (!(e instanceof DiceParseError)) throw e;
    fail(ctx, 'badRoll');
    return undefined;
  }
}

/**
 * Общая логика атаки оружием: дистанция/помеха → бросок попадания и крит →
 * урон → списание HP цели (через канон монстр/персонаж). Используется и
 * `dice:attack`, и `action:use(attack)`. Экономика действий — на вызывающем.
 * Окон реакций не открывает; для них есть `resolveWeaponAttackWithReactions`.
 */
export function resolveWeaponAttack(ctx: ConnCtx, input: AttackResolveInput): AttackResolveResult {
  const room = ctx.getRoom();
  if (room && gateAttackOnTarget(ctx, room, input.attacker, input.target)) return {};
  const { result, plan } = rollWeaponAttack(ctx, input);
  if (plan) {
    const damage = applyWeaponAttackDamage(ctx, plan);
    if (damage) result.damageRoll = damage.roll;
  }
  return result;
}
