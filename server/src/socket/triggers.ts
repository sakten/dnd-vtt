import {
  applyDamageDefenses,
  type ArmorCategory,
  type DamageDefense,
  type DamageDefenseType,
  type EffectInstance,
  type RollLabelParams,
  type Token,
  type TriggerInstance,
} from 'shared/domain';
import {
  damageLinks,
  damageReduceTriggers,
  elementalBaneTriggers,
  equippedArmor,
  gridDistanceFeet,
  hasCondition,
  linksDamage,
  retaliationTriggers,
  triggerOn,
} from 'shared/rules';
import { rollDice, type DiceRollResult } from 'shared';
import { gridSizeOfMap, sheetOfToken } from '../rooms';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { runAbilityTriggers } from './abilityTriggers';
import { removeBrokenEffects } from './effectsApply';
import { pushRollMessage, pushSaveMessage } from './messages';
import { applyTriggerDamage, type ApplyDamageFn } from './triggerDamage';
import { markUsedThisTurn, usedThisTurn } from './turnMarks';
import { openSaveReactionWindow, rollSaveState } from './saveReactions';
import { triggerEnemyDiedHookReactions } from './itemHookReactions';

/**
 * Диспетчеры триггеров (R14, `AUTOMATION.md` §3.2): единые точки событий
 * `targetedByAttack` (гейт) и `damaged` (фазы before/after). Порядок фаз —
 * контракт, закреплённый тестами. hp-level операции (wake/Death Ward/repeatSave)
 * остаются в HP-пайплайне и зажигаются только событием урона (`damageEvent`),
 * но не ручными правками HP мастера.
 */

export interface DamageEvent {
  target: Token;
  mapId: string;
  attacker?: Token;
  /** Ближняя атака — ответный урон срабатывает. */
  melee?: boolean;
  /** Урон нанесён попаданием атаки — триггеры hitByAttack срабатывают после урона. */
  hitByAttack?: boolean;
  /** Урон нельзя уменьшить: защиты, Resistance и перенос Warding Bond пропускаются. */
  unreducible?: boolean;
  defenses: DamageDefense[];
  /** Части урона (или одна группа) — как пришли в `applyDamage`. */
  groups: { amount: number; damageType?: string }[];
  groupTypes: string[];
  /** Сумма урона после защит/половины; фазы меняют её на месте. */
  amount: number;
  /** Заметка защит (сопротивления/иммунитеты) для карточки броска. */
  note?: DamageDefenseType;
  /** Внутреннее состояние фаз: сработавшие снижения урона (Resistance/Мастер тяжёлого доспеха). */
  reductions?: { effect: EffectInstance; type: string; reducedBy: number }[];
  /** HP цели до урона (Death Ward/ответка читают её). */
  hpBefore: number;
  /** Временные HP до урона (Armor of Agathys: ответка только если были). */
  tempBefore: number;
  /** Карточка броска: фаза `before` печатает её между снижением и бейном. */
  roll?: DiceRollResult;
  author?: string;
  params?: RollLabelParams;
  crit?: boolean;
}

/** Снимает все связи Warding Bond, ведущие на павшего/исчезнувшего источника. */
function dropDamageLinks(ctx: ConnCtx, room: Room, sourceId: string): void {
  for (const map of room.scene.maps) {
    for (const token of map.tokens) {
      for (const effect of [...token.effects]) {
        if (!linksDamage(effect)) continue;
        if (effect.sourceId !== sourceId) continue;
        if (ctx.manager.removeEffect(room, token, effect.id)) ctx.emitToken(room, 'token:update', map.id, token);
      }
    }
  }
}

/** Warding Bond: урон носителя переносится на источник тем же количеством (без защит, ≤60 фт). */
function transferLinkedDamage(ctx: ConnCtx, room: Room, mapId: string, target: Token, amount: number): void {
  const sourceIds = damageLinks(target.effects);
  if (!sourceIds.length) return;
  const mapInfo = ctx.manager.findMap(room, mapId);
  if (!mapInfo) return;
  const grid = gridSizeOfMap(mapInfo);
  for (const sourceId of sourceIds) {
    const effect = target.effects.find((e) => e.sourceId === sourceId && linksDamage(e));
    if (!effect) continue;
    const drop = (): void => {
      if (ctx.manager.removeEffect(room, target, effect.id)) ctx.emitToken(room, 'token:update', mapId, target);
    };
    const located = ctx.manager.locateToken(room, sourceId);
    if (!located || located.mapId !== mapId || gridDistanceFeet(target, located.token, grid) > 60) {
      drop();
      continue;
    }
    // Перенос — тоже получение урона: hp-триггеры источника зажигаются.
    ctx.applyHp(room, located.mapId, located.token, -amount, { damageEvent: true });
    if ((located.token.hpCurrent ?? 0) <= 0) dropDamageLinks(ctx, room, sourceId);
  }
}

/** Надетая категория доспеха цели: инвентарь листа персонажа или инвентарь монстра. */
function equippedArmorCategory(room: Room, token: Token): ArmorCategory | undefined {
  const { controllerId: cid, sheet } = sheetOfToken(room, token);
  const inventory = sheet ? sheet.inventory : cid ? undefined : token.inventory;
  if (!inventory) return undefined;
  return equippedArmor({ inventory }, room.customItems).armor?.category;
}

/** Все подходящие по типу/условиям снижения урона у цели. */
function damageReductionsFor(
  room: Room,
  e: DamageEvent
): { effect: EffectInstance; type: string; dice: string }[] {
  const out: { effect: EffectInstance; type: string; dice: string }[] = [];
  let armor: ArmorCategory | undefined;
  let armorChecked = false;
  for (const { effect, trigger } of damageReduceTriggers(e.target.effects)) {
    const reduce = trigger.reduce;
    // С зарядами — пока не кончились; без зарядов — постоянное снижение (Кольцо тепла).
    if (!reduce || (effect.charges && effect.charges.remaining <= 0)) continue;
    if (reduce.attackOnly && !e.hitByAttack) continue;
    if (reduce.requiresArmor) {
      if (!armorChecked) {
        armor = equippedArmorCategory(room, e.target);
        armorChecked = true;
      }
      if (armor !== reduce.requiresArmor) continue;
    }
    const type = e.groupTypes.find((t) => reduce.types.includes(t));
    if (type) out.push({ effect, type, dice: reduce.dice });
  }
  return out;
}

/** Elemental Bane: эффект с триггером «раз в ход», чей тип есть в уроне и не срабатывал в текущем ходу. */
function elementalBaneFor(
  room: Room,
  mapId: string,
  target: Token,
  damageTypes: string[]
): { effect: EffectInstance; trigger: TriggerInstance; mark: string } | undefined {
  for (const { effect, trigger } of elementalBaneTriggers(target.effects)) {
    const extra = trigger.extraDamage;
    if (!extra) continue;
    const mark = `bane:${effect.id}`;
    if (!usedThisTurn(room, mapId, mark) && damageTypes.includes(extra.damageType)) {
      return { effect, trigger, mark };
    }
  }
  return undefined;
}

type DamagePhase = 'before' | 'after';

interface DamageStep {
  phase: DamagePhase;
  run: (ctx: ConnCtx, room: Room, e: DamageEvent, apply?: ApplyDamageFn) => void;
}

/** Снижение урона (Resistance/Кольцо тепла/Мастер тяжёлого доспеха): сумма режется, заряд тратится. */
function reduceStep(ctx: ConnCtx, room: Room, e: DamageEvent): void {
  if (e.unreducible) return;
  for (const reduction of damageReductionsFor(room, e)) {
    if (e.amount <= 0) break;
    const reducedBy = rollDice(reduction.dice).total;
    const charges = reduction.effect.charges;
    if (charges) charges.remaining = Math.max(0, charges.remaining - 1);
    e.amount = Math.max(0, e.amount - reducedBy);
    (e.reductions ??= []).push({ ...reduction, reducedBy });
  }
}

/** Карточка броска урона — между снижением и Elemental Bane (как раньше). */
function rollCardStep(ctx: ConnCtx, room: Room, e: DamageEvent): void {
  if (!e.roll || !e.author || !e.params) return;
  pushRollMessage(ctx, room, {
    author: e.author,
    roll: e.roll,
    kind: 'damage',
    params: { ...e.params, damageNote: e.note },
    crit: e.crit,
  });
}

/** Сообщение о сработавших снижениях (Resistance/Мастер тяжёлого доспеха) — после карточки. */
function reduceMessageStep(ctx: ConnCtx, room: Room, e: DamageEvent): void {
  if (!e.reductions?.length) return;
  ctx.emitToken(room, 'token:update', e.mapId, e.target);
  for (const reduction of e.reductions) {
    ctx.systemMessage(room, {
      code: 'automation.damageReduce',
      params: { name: e.target.name, amount: reduction.reducedBy, type: reduction.type },
    });
  }
}

/** Elemental Bane: первый урон выбранного типа за ход — доп. кости того же типа. */
function baneStep(ctx: ConnCtx, room: Room, e: DamageEvent): void {
  const bane = e.amount > 0 ? elementalBaneFor(room, e.mapId, e.target, e.groupTypes) : undefined;
  if (!bane) return;
  const extra = bane.trigger.extraDamage!;
  const baneRoll = rollDice(extra.dice);
  const defense = e.unreducible
    ? { amount: baneRoll.total }
    : applyDamageDefenses(baneRoll.total, extra.damageType, e.defenses);
  e.amount += defense.amount;
  markUsedThisTurn(ctx, room, e.mapId, bane.mark);
  const source = bane.effect.sourceId ? ctx.manager.locateToken(room, bane.effect.sourceId)?.token : undefined;
  pushRollMessage(ctx, room, {
    author: source?.name ?? bane.effect.name,
    roll: baneRoll,
    kind: 'damage',
    params: {
      subject: `${bane.effect.name} · ${e.target.name}`,
      damageType: extra.damageType,
      damageNote: defense.note,
    },
  });
}

/** Warding Bond: урон носителя переносится на источник тем же количеством (≤60 фт). */
function linkStep(ctx: ConnCtx, room: Room, e: DamageEvent): void {
  if (e.unreducible) return;
  transferLinkedDamage(ctx, room, e.mapId, e.target, e.amount);
}

/** Триггеры монстра «при получении урона» — на каждый урон. */
function abilityTakeDamageStep(ctx: ConnCtx, room: Room, e: DamageEvent): void {
  runAbilityTriggers(ctx, room, e.mapId, e.target, 'takeDamage');
}

/** Триггеры монстра «при смерти» — переход HP к 0. */
function abilityDeathStep(ctx: ConnCtx, room: Room, e: DamageEvent): void {
  if (e.hpBefore > 0 && (e.target.hpCurrent ?? 0) <= 0) runAbilityTriggers(ctx, room, e.mapId, e.target, 'death');
}

/** Триггеры «при получении удара» — после урона от попадания атакой. */
function abilityHitByAttackStep(ctx: ConnCtx, room: Room, e: DamageEvent): void {
  if (e.hitByAttack) runAbilityTriggers(ctx, room, e.mapId, e.target, 'hitByAttack', { attacker: e.attacker });
}

/** Хук 15: противник умер в радиусе — реакции предметов носителей. */
function itemEnemyDiedStep(ctx: ConnCtx, room: Room, e: DamageEvent): void {
  if (e.hpBefore > 0 && hasCondition(e.target.conditions, 'dead')) {
    triggerEnemyDiedHookReactions(ctx, room, e.mapId, e.target);
  }
}

/** Носитель с триггером `ownDamageDealt`/`endEffect` нанёс урон — эффект обрывается (Invisibility). */
function breakOwnDamageDealtStep(ctx: ConnCtx, room: Room, e: DamageEvent): void {
  if (!e.attacker || e.attacker.id === e.target.id) return;
  removeBrokenEffects(ctx, room, e.mapId, e.attacker, 'ownDamageDealt');
}

/** Ответный урон источнику (`damage.to:'source'`) — Armor of Agathys, Fire Shield, Shadowmoor Hexer. */
function retaliateStep(ctx: ConnCtx, room: Room, e: DamageEvent, apply?: ApplyDamageFn): void {
  if (!apply || !e.attacker || e.attacker.id === e.target.id) return;
  for (const { effect, trigger, index } of retaliationTriggers(e.target.effects)) {
    applyTriggerDamage(ctx, room, e.mapId, trigger, e.target, e.attacker, {
      melee: e.melee,
      tempBefore: e.tempBefore,
      onceKey: `trigger:${effect.id}:${index}`,
      creditOwner: true,
      feature: effect.name,
      messageCode: 'automation.retaliate',
    }, apply);
  }
}

/**
 * Реестр шагов события `damaged`: фаза и порядок — контракт (закреплён тестами).
 * Новые реакции добавляются шагом, а не правкой `applyDamage`.
 */
const DAMAGE_STEPS: DamageStep[] = [
  { phase: 'before', run: reduceStep },
  { phase: 'before', run: rollCardStep },
  { phase: 'before', run: reduceMessageStep },
  { phase: 'before', run: baneStep },
  { phase: 'after', run: linkStep },
  { phase: 'after', run: abilityTakeDamageStep },
  { phase: 'after', run: abilityDeathStep },
  { phase: 'after', run: abilityHitByAttackStep },
  { phase: 'after', run: itemEnemyDiedStep },
  { phase: 'after', run: breakOwnDamageDealtStep },
  { phase: 'after', run: retaliateStep },
];

/** Прогон фазы события урона в объявленном порядке реестра. */
export function runDamagePhase(
  phase: DamagePhase,
  ctx: ConnCtx,
  room: Room,
  e: DamageEvent,
  apply?: ApplyDamageFn
): void {
  for (const step of DAMAGE_STEPS) if (step.phase === phase) step.run(ctx, room, e, apply);
}

/** Фаза `before`: до применения HP (Resistance, карточка, Elemental Bane). */
export function beforeDamage(ctx: ConnCtx, room: Room, e: DamageEvent, apply?: ApplyDamageFn): void {
  runDamagePhase('before', ctx, room, e, apply);
}

/** Фаза `after`: после применения HP (Warding Bond, триггеры монстра, обрыв эффектов). */
export function afterDamage(ctx: ConnCtx, room: Room, e: DamageEvent, apply?: ApplyDamageFn): void {
  runDamagePhase('after', ctx, room, e, apply);
}

/**
 * Гейт `targetedByAttack` (Sanctuary): атакующий защищённую цель проходит спас Мдр
 * (СЛ каста) или теряет атаку/заклинание. Возвращает true — цель заблокирована.
 * Синхронный вариант для низкоуровневых вызовов/тестов; боевые пути используют
 * `checkAttackGate` с окном реакций.
 */
export function gateAttackOnTarget(
  ctx: ConnCtx,
  room: Room,
  attacker: Token | null | undefined,
  target: Token | null | undefined
): boolean {
  if (!attacker || !target || attacker.id === target.id) return false;
  const ward = target.effects.find((e) => triggerOn(e, 'targetedByAttack')?.save);
  if (!ward) return false;
  const dc = triggerOn(ward, 'targetedByAttack')?.save?.dc ?? 10;
  const { roll, success } = ctx.manager.rollSave(room, attacker, 'wis', dc);
  pushSaveMessage(ctx, room, { author: attacker.name, subject: `Sanctuary · ${attacker.name}`, roll, success });
  if (success) return false;
  ctx.systemMessage(room, {
    code: 'automation.sanctuary',
    params: { name: target.name, attacker: attacker.name },
  });
  return true;
}

export type AttackGateOutcome = 'allowed' | 'blocked' | 'pending';

/**
 * Асинхронный гейт Sanctuary через окно реакций. При успехе/отсутствии защиты
 * синхронно вызывает `onAllowed`; `pending` — окно открыто, `onAllowed` придёт позже.
 */
export function checkAttackGate(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  attacker: Token | null | undefined,
  target: Token | null | undefined,
  onAllowed: () => void
): AttackGateOutcome {
  if (!attacker || !target || attacker.id === target.id) {
    onAllowed();
    return 'allowed';
  }
  const ward = target.effects.find((e) => triggerOn(e, 'targetedByAttack')?.save);
  if (!ward) {
    onAllowed();
    return 'allowed';
  }
  const dc = triggerOn(ward, 'targetedByAttack')?.save?.dc ?? 10;
  const subject = `Sanctuary · ${attacker.name}`;
  const state = rollSaveState(room, {
    target: attacker,
    ability: 'wis',
    dc,
    author: attacker.name,
    subject,
    damageExpected: false,
  });
  pushSaveMessage(ctx, room, { author: attacker.name, subject, roll: state.roll, success: state.success });
  const finish = (): void => {
    if (state.success) {
      onAllowed();
      return;
    }
    ctx.systemMessage(room, {
      code: 'automation.sanctuary',
      params: { name: target.name, attacker: attacker.name },
    });
  };
  if (openSaveReactionWindow(ctx, room, mapId, [state], finish, 'save')) return 'pending';
  finish();
  return state.success ? 'allowed' : 'blocked';
}
