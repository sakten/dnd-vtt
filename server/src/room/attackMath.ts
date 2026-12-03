import {
  isCriticalFail,
  isCriticalHit,
  resolveAttack,
  rollDice,
  rollMode,
  withAdvantage,
  withRollParts,
  type DiceRollResult,
  type RollParts,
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
  /** Выбранные реакции на попадание (choiceOnHit). */
  riders?: string[];
  /** Кости смайта (Searing/Ensnaring): добавляются к урону. */
  smiteDice?: string;
  /** Замена выражения урона (Lightning Arrow). */
  replaceExpr?: string;
  /** Замена типа урона (Lightning Arrow). */
  replaceDamageType?: string;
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
  };
}
