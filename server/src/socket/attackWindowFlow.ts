import { resolveAttack } from 'shared';
import type { ConnCtx } from './context';
import type { Room } from '../roomTypes';
import { mergeDamageMods, type WeaponDamageMods } from '../room/attackMath';
import type { ReactionOfferInput } from './reactions/queue';
import { openAttackHitWindows, openAttackMissWindows, type AttackWindowPlan } from './reactions/windows';

/** Часть плана атаки, нужная окнам реакций (общая для оружия и заклинаний). */
export type AttackWindowRef = Pick<
  AttackWindowPlan,
  'attacker' | 'attackerMapId' | 'target' | 'targetMapId' | 'damageType' | 'rangeType'
>;

/** AC после модификаторов окна попадания (Щит, Парирование и т.п.). */
export function acAfterMods(baseAc: number, mods: WeaponDamageMods | undefined): number {
  return baseAc + (mods?.extraAc ?? 0);
}

/**
 * Итог броска после окна промаха (Направленный удар, кости вдохновения):
 * null — бонуса нет или итог всё ещё ниже AC.
 */
export function totalAfterMissWindow(
  baseTotal: number,
  bonus: number,
  inspiration: number,
  crit: boolean,
  acAfter: number
): number | null {
  const total = baseTotal + bonus + inspiration;
  return bonus + inspiration > 0 && resolveAttack(total, crit, false, acAfter) ? total : null;
}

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
  /** AC цели для окна попадания (пересчитывается между вложенными окнами). */
  ac: () => number;
  /** AC после модификаторов окна; по умолчанию — свежий AC + `mods.extraAc`. */
  recheckAc?: (mods: WeaponDamageMods) => number;
  /** Открывать ли окно попадания (нет карты, крит и т.п.). */
  canOpenHitWindows?: () => boolean;
  /** Доп. офферы окна промаха (смайты на промах, Lightning Arrow и подобные). */
  missOffers?: () => ReactionOfferInput[];
  /** Бонус окна промаха принят (Направленный удар): обновить штраф/флаги атаки. */
  onMissBonus?: (bonus: number) => void;
  /** Попадание подтверждено после всех окон. */
  onHit: (mods: WeaponDamageMods) => void;
  /** Атака промахнулась после всех окон. */
  onMiss: (miss: AttackWindowMiss) => void;
}

/**
 * Общая оркестрация окон атаки (P5): попадание → окно попадания → пересчёт AC
 * с накопленными `carry` → промах → окно промаха → бонус +10/вдохновения → снова
 * попадание. Специфика (смайты, Seeking/Empowered, лучи, отскок) остаётся в колбэках.
 */
export function createAttackWindowChain(opts: AttackWindowChainOptions): {
  /** Исходный бросок — попадание. */
  hit: (total: number, carry?: WeaponDamageMods) => void;
  /** Исходный бросок — промах; `ac` — AC для порога окна промаха. */
  miss: (total: number, ac: number, carry?: WeaponDamageMods) => void;
} {
  const { ctx, room, plan } = opts;
  const recheckAc = opts.recheckAc ?? ((mods: WeaponDamageMods) => acAfterMods(opts.ac(), mods));

  const openMiss = (baseTotal: number, acAfter: number, carry: WeaponDamageMods, negated: boolean): void => {
    const finish = (windowOpened: boolean, bonus: number): void =>
      opts.onMiss({ mods: carry, bonus, windowOpened, negatedByHitWindow: negated });
    if (!plan.target || !plan.targetMapId) {
      finish(false, 0);
      return;
    }
    const opened = openAttackMissWindows(
      ctx,
      room,
      plan,
      ({ bonus, inspiration }) => {
        if (!ctx.getRoom()) return;
        // Бросок мог остаться промахом (+10 не хватило) — попадания нет.
        const total = totalAfterMissWindow(baseTotal, bonus, inspiration, opts.crit(), acAfter);
        if (total === null) {
          finish(true, bonus + inspiration);
          return;
        }
        opts.onMissBonus?.(bonus + inspiration);
        openHit(total, carry);
      },
      opts.missOffers?.() ?? []
    );
    if (!opened) finish(false, 0);
  };

  const openHit = (total: number, carry: WeaponDamageMods): void => {
    if (!plan.target || !plan.targetMapId || !(opts.canOpenHitWindows?.() ?? true)) {
      opts.onHit(carry);
      return;
    }
    const opened = openAttackHitWindows(
      ctx,
      room,
      plan,
      { ac: opts.ac(), total, melee: plan.rangeType !== 'ranged' },
      (mods) => {
        if (!ctx.getRoom()) return;
        const all = mergeDamageMods(carry, mods);
        // Shield/Парирование: AC мог вырасти после реакций — пересчитываем попадание.
        const acNow = recheckAc(all);
        if (acNow <= 0 || resolveAttack(total, opts.crit(), false, acNow)) {
          opts.onHit(all);
          return;
        }
        // Щит/Режущие слова превратили попадание в промах: снова окно промаха.
        openMiss(total, acNow, all, true);
      }
    );
    if (!opened) opts.onHit(carry);
  };

  return {
    hit: (total, carry = {}) => openHit(total, carry),
    miss: (total, ac, carry = {}) => openMiss(total, ac, carry, false),
  };
}
