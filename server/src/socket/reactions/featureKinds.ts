import { abilityMod, type Token } from 'shared/domain';
import {
  bardicDie,
  hostileTokens,
  superiorityDie,
  type ReactionFeatureDef,
} from 'shared/rules';
import { rollDice } from 'shared';
import type { Room } from '../../roomTypes';
import { withinFeet } from '../../rooms';
import type { ConnCtx } from '../context';
import type { WeaponDamageMods } from '../../room/attackMath';
import { pushRollMessage } from '../messages';
import { classLevelOf, diceMax, reactionOfferAllowed } from '../../room/reactionRules';

/** Кость реакционной черты: фиксированная или по уровню класса. */
export function reactionDieExpr(def: ReactionFeatureDef, room: Room, token: Token): string | undefined {
  if (def.diceFrom === 'bard') return `1d${bardicDie(classLevelOf(room, token, 'bard') || 1)}`;
  if (def.diceFrom === 'superiority') {
    return `1d${superiorityDie(classLevelOf(room, token, def.className ?? 'fighter') || 1)}`;
  }
  return def.dice;
}

/** Режущие слова: враждебный атакующий в дистанции; союзникам — ещё и видимость. */
function inAttackReach(q: HitWindowQuery): boolean {
  if (q.def.hostileSource && (!q.attacker || !hostileTokens(q.reactor, q.attacker))) return false;
  if (q.self) {
    return !q.def.rangeFeet || (!!q.attacker && withinFeet(q.room, q.reactor, q.attacker, q.def.rangeFeet));
  }
  if (!q.attacker) return false;
  return reactionOfferAllowed(q.room, q.mapId, q.reactor, q.attacker, q.def.rangeFeet);
}

/** Условия окна попадания для черты (AC/итог броска уже посчитаны). */
export interface HitWindowQuery {
  ctx: ConnCtx;
  room: Room;
  mapId: string;
  reactor: Token;
  /** Цель атаки, которую защищает черта (для дистанции до защищаемого). */
  protectedToken: Token;
  def: ReactionFeatureDef;
  /** Черта защищает саму цель атаки, иначе — союзника/защитника. */
  self: boolean;
  melee: boolean;
  total: number;
  ac: number;
  damageType?: string;
  attacker?: Token | null;
}

/** Контекст применения выбора в окне попадания (ресурс уже списан). */
export interface HitModsContext {
  ctx: ConnCtx;
  room: Room;
  mapId: string;
  reactor: Token;
  def: ReactionFeatureDef;
}

/**
 * Стратегия реакционной черты по `kind`: где предлагать и что делать при выборе.
 * Общая точка вместо if-цепочек по kind в окнах реакций.
 */
export interface ReactionKindStrategy {
  /** Окно до броска (attackRoll): Warding Flare. */
  preRoll?: true;
  /** Ответная атака (Riposte/Retaliation). */
  counterAttack?: true;
  /** Бонус к броску (Направленный удар/Точный удар). */
  rollBonus?: true;
  /** Окно попадания: предлагать черту. */
  hitWindow?: (q: HitWindowQuery) => boolean;
  /** Выбор в окне попадания: модификаторы урона/AC. */
  hitMods?: (q: HitModsContext) => WeaponDamageMods | undefined;
  /** Окно промаха: предлагать (доп. к trigger). */
  missWindow?: (q: { def: ReactionFeatureDef; melee: boolean }) => boolean;
  /** Окно «получен урон». */
  damageWindow?: true;
  /** Ответный урон (Гром бури). */
  damageBack?: true;
}

const STRATEGIES: Partial<Record<ReactionFeatureDef['kind'], ReactionKindStrategy>> = {
  halveDamage: {
    hitWindow: ({ self }) => self,
    hitMods: () => ({ halveDamage: true }),
  },
  reduceDamage: {
    hitWindow: (q) => {
      if (q.def.meleeOnly && !q.melee) return false;
      if (q.self ? q.def.targets !== 'self' : q.def.targets !== 'creature') return false;
      if (q.def.damageTypes?.length && (!q.damageType || !q.def.damageTypes.includes(q.damageType))) {
        return false;
      }
      if (!q.self && !reactionOfferAllowed(q.room, q.mapId, q.reactor, q.protectedToken, q.def.rangeFeet)) {
        return false;
      }
      return q.self || q.total > 0;
    },
    hitMods: ({ ctx, room, mapId, reactor, def }) => {
      const expr = reactionDieExpr(def, room, reactor);
      if (!expr) return undefined;
      const roll = rollDice(expr);
      let reduction = roll.total;
      const abilityKeys = def.abilityChoice?.length ? def.abilityChoice : def.abilityBonus ? [def.abilityBonus] : [];
      if (abilityKeys.length) {
        const abilities = (ctx.manager.abilitiesForToken(room, reactor) ?? {}) as Partial<Record<string, number>>;
        reduction += Math.max(...abilityKeys.map((key) => abilityMod(abilities[key] ?? 10)));
      }
      if (def.levelBonusClass) reduction += classLevelOf(room, reactor, def.levelBonusClass);
      pushRollMessage(ctx, room, {
        author: reactor.name,
        roll,
        kind: 'plain',
        params: { subject: `${def.name} (−${reduction} урона)` },
      });
      return {
        flatReduction: reduction,
        ...(def.redirect ? { redirect: { reactorId: reactor.id, mapId } } : {}),
      };
    },
  },
  acBonus: {
    hitWindow: (q) => {
      if (!q.self || (q.def.meleeOnly && !q.melee)) return false;
      const margin = q.def.diceFrom
        ? (() => {
            const expr = reactionDieExpr(q.def, q.room, q.reactor);
            return expr ? diceMax(expr) : 0;
          })()
        : q.def.amount ?? 0;
      return q.total < q.ac + margin;
    },
    hitMods: ({ ctx, room, reactor, def }) => {
      const expr = def.diceFrom
        ? reactionDieExpr(def, room, reactor)
        : def.dice ?? `1d${superiorityDie(classLevelOf(room, reactor, def.className ?? '') || 1)}`;
      if (!expr) return undefined;
      const roll = rollDice(expr);
      pushRollMessage(ctx, room, {
        author: reactor.name,
        roll,
        kind: 'plain',
        params: { subject: `${def.name} (+${roll.total} к AC)` },
      });
      return { extraAc: roll.total };
    },
  },
  acBonusAlly: {
    hitWindow: (q) => {
      if (q.self || q.total >= q.ac + (q.def.dice ? diceMax(q.def.dice) : 0)) return false;
      return reactionOfferAllowed(q.room, q.mapId, q.reactor, q.protectedToken, q.def.rangeFeet);
    },
    hitMods: ({ ctx, room, reactor, def }) => {
      const roll = rollDice(def.dice ?? '1d8');
      pushRollMessage(ctx, room, {
        author: reactor.name,
        roll,
        kind: 'plain',
        params: { subject: `${def.name} (+${roll.total} к AC)` },
      });
      return { extraAc: roll.total };
    },
  },
  rollPenalty: {
    hitWindow: (q) => {
      if (!inAttackReach(q)) return false;
      const expr = reactionDieExpr(q.def, q.room, q.reactor);
      return !!expr && q.total - diceMax(expr) < q.ac;
    },
    hitMods: ({ ctx, room, reactor, def }) => {
      const expr = reactionDieExpr(def, room, reactor);
      if (!expr) return undefined;
      const roll = rollDice(expr);
      pushRollMessage(ctx, room, {
        author: reactor.name,
        roll,
        kind: 'plain',
        params: { subject: `${def.name} (−${roll.total} к атаке)` },
      });
      return { extraAc: roll.total };
    },
  },
  damagePenalty: {
    hitWindow: (q) => inAttackReach(q),
    hitMods: ({ ctx, room, reactor, def }) => {
      const expr = reactionDieExpr(def, room, reactor);
      if (!expr) return undefined;
      const roll = rollDice(expr);
      pushRollMessage(ctx, room, {
        author: reactor.name,
        roll,
        kind: 'plain',
        params: { subject: `${def.name} (−${roll.total} урона)` },
      });
      return { flatReduction: roll.total };
    },
  },
  disadvantage: { preRoll: true },
  counterAttack: {
    counterAttack: true,
    missWindow: ({ def, melee }) => !def.meleeOnly || melee,
    damageWindow: true,
  },
  damageBack: { damageWindow: true, damageBack: true },
  rollBonus: { rollBonus: true },
};

export function featureKind(def: ReactionFeatureDef): ReactionKindStrategy | undefined {
  return STRATEGIES[def.kind];
}
