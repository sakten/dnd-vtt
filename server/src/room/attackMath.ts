import {
  resolveAttack,
  rollMode,
  withAdvantage,
  withRollParts,
  type RollParts,
} from 'shared/rules';
import {
  isCriticalFail,
  isCriticalHit,
  rollDice,
  type DiceRollResult,
} from 'shared';

export interface AttackHitInput {
  attackExpr: string;
  advCount: number;
  disCount: number;
  penalty: number;
  critMin: number;
  /** AC цели; 0 — сравнивать не надо (только бросок). */
  targetAc: number;
  /** Доп. авто-крит (попадание в парализованную/спящую цель). */
  autoCrit?: boolean;
}

export interface AttackHitResult {
  hitRoll: DiceRollResult;
  crit: boolean;
  /** undefined — AC неизвестен, сравнение не проводилось. */
  hitSuccess: boolean | undefined;
}

/** Бросок атаки: d20 + модификатор/штраф и сравнение с AC. */
export function attackHitRoll(input: AttackHitInput): AttackHitResult {
  const adv = rollMode(input.advCount, input.disCount);
  const hitRoll = rollDice(withAdvantage(input.attackExpr, adv));
  const crit = isCriticalHit(hitRoll, input.critMin) || input.autoCrit === true;
  const hitSuccess =
    input.targetAc > 0
      ? resolveAttack(hitRoll.total + input.penalty, crit, isCriticalFail(hitRoll), input.targetAc)
      : undefined;
  return { hitRoll, crit, hitSuccess };
}

/** Бросок урона: модификаторы эффектов и удвоение костей при крите. */
export function attackDamageRoll(damageExpr: string, effectParts: RollParts | undefined, crit: boolean): DiceRollResult {
  const expr =
    effectParts && (effectParts.flat || effectParts.dice) ? withRollParts(damageExpr, effectParts) : damageExpr;
  return rollDice(expr, Math.random, { doubleDice: crit });
}

/** Модификаторы урона от реакции (Uncanny Dodge, Parry). */
export interface WeaponDamageMods {
  /** Половина урона (успешная реакция). */
  halveDamage?: boolean;
  /** Бонус к AC до следующей атаки (Warding Flare и т.п.). */
  extraAc?: number;
  /** Плоское снижение урона (порезы от камня). */
  flatReduction?: number;
  /** Бонус к урону (после попадания). */
  extraDamage?: number;
  /** Перенаправление урона: вместо цели его получает указанный токен. */
  redirect?: { reactorId: string; mapId: string };
  /** Реакция предмета «принять удар на себя»: урон идёт указанному токену. */
  takeHit?: { tokenId: string; mapId: string };
  /** Не пересчитывать попадание по КЗ новой цели (принять удар на себя). */
  skipHitRecheck?: boolean;
  /** Реакция «погасить критический удар»: крит считается обычным попаданием. */
  negateCrit?: boolean;
  /** Реакция «снизить урон до нуля». */
  zeroDamage?: boolean;
  /** Выбранные реакции на попадание (choiceOnHit). */
  riders?: string[];
  /** Кости смайта (Searing/Ensnaring): добавляются к урону. */
  smiteDice?: string;
  /** Замена выражения урона (Lightning Arrow). */
  replaceExpr?: string;
  /** Замена типа урона (Lightning Arrow). */
  replaceDamageType?: string;
}

/** AC после модификаторов реакций (щит, Warding Flare и т.п.). */
export function acAfterMods(baseAc: number, mods: WeaponDamageMods | undefined): number {
  return baseAc + (mods?.extraAc ?? 0);
}

/**
 * Итог броска после окна промаха (переброс за вдохновение/бонус): попадание,
 * если добавка реально подняла бросок выше AC; иначе null. Натуральная 1
 * (fumble) — всегда промах, бонусы её не превращают в попадание.
 */
export function totalAfterMissWindow(
  baseTotal: number,
  bonus: number,
  inspiration: number,
  crit: boolean,
  fumble: boolean,
  acAfter: number
): number | null {
  const total = baseTotal + bonus + inspiration;
  return bonus + inspiration > 0 && resolveAttack(total, crit, fumble, acAfter) ? total : null;
}

/** Суммирует модификаторы урона от нескольких реакций; булевы флаги — по OR. */
export function mergeDamageMods(a: WeaponDamageMods, b: WeaponDamageMods): WeaponDamageMods {
  const extraAc = (a.extraAc ?? 0) + (b.extraAc ?? 0);
  const flatReduction = (a.flatReduction ?? 0) + (b.flatReduction ?? 0);
  const extraDamage = (a.extraDamage ?? 0) + (b.extraDamage ?? 0);
  return {
    ...a,
    ...b,
    ...(a.halveDamage || b.halveDamage ? { halveDamage: true } : {}),
    ...(extraAc ? { extraAc } : {}),
    ...(flatReduction ? { flatReduction } : {}),
    ...(extraDamage ? { extraDamage } : {}),
    ...((b.redirect ?? a.redirect) ? { redirect: b.redirect ?? a.redirect } : {}),
    ...((a.takeHit ?? b.takeHit) ? { takeHit: a.takeHit ?? b.takeHit } : {}),
    ...(b.skipHitRecheck ?? a.skipHitRecheck ? { skipHitRecheck: true } : {}),
    ...(a.negateCrit || b.negateCrit ? { negateCrit: true } : {}),
    ...(a.zeroDamage || b.zeroDamage ? { zeroDamage: true } : {}),
  };
}
