import { type Token, type TriggerInstance } from 'shared/domain';
import { effectTriggersOn, sheetProficiencyBonus } from 'shared/rules';
import { rollDice } from 'shared';
import type { Room } from '../roomTypes';
import { sheetOfToken } from '../rooms';
import type { ApplyDamageInput, DamageApplication } from './damage';
import type { ConnCtx } from './context';
import { markUsedThisTurn, usedThisTurn } from './turnMarks';

export type ApplyDamageFn = (input: ApplyDamageInput) => DamageApplication;

export interface TriggerDamageOptions {
  /** Ближняя атака (meleeOnly). */
  melee?: boolean;
  /** Временные HP носителя до урона (requiresTempHp). */
  tempBefore?: number;
  /** Ключ метки «раз в ход» на состоянии боя; без него oncePerTurn не ограничивается. */
  onceKey?: string;
  /** Засчитывать урон носителю эффекта (ответка); иначе — без атакующего. */
  creditOwner?: boolean;
  /** Имя эффекта для системного сообщения. */
  feature?: string;
  /** Код системного сообщения (`automation.retaliate` / `automation.hitByAttack`). */
  messageCode: string;
}

/**
 * Общий расчёт ответного урона из триггера: кубики/фикс/бонус владения,
 * условия (melee/temp HP/метка), oncePerTurn и сообщение. Само применение
 * урона передаётся колбэком, чтобы не плодить циклы `damage ↔ triggers`.
 */
export function applyTriggerDamage(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  trigger: TriggerInstance,
  owner: Token,
  source: Token | null | undefined,
  options: TriggerDamageOptions,
  apply: ApplyDamageFn
): boolean {
  const damage = trigger.damage;
  if (!damage) return false;
  const target = damage.to === 'source' ? source : owner;
  if (!target) return false;
  if (damage.to === 'source' && target.id === owner.id) return false;
  if (damage.meleeOnly && !options.melee) return false;
  if (damage.requiresTempHp && !(options.tempBefore && options.tempBefore > 0)) return false;
  if (damage.oncePerTurn && options.onceKey && usedThisTurn(room, mapId, options.onceKey)) return false;
  if (
    damage.requiresMark &&
    !target.effects.some(
      (mark) => mark.mark === true && mark.sourceKey === damage.requiresMark && mark.sourceId === owner.id
    )
  ) {
    return false;
  }

  let amount = damage.amount ?? 0;
  if (damage.proficiency) {
    const { sheet } = sheetOfToken(room, owner);
    amount = sheet ? sheetProficiencyBonus(sheet) : 0;
  } else if (damage.dice) {
    amount = rollDice(damage.dice).total;
  }
  if (amount <= 0) return false;

  const result = apply({
    target,
    mapId,
    amount,
    ...(damage.damageType ? { damageType: damage.damageType } : {}),
    ...(options.creditOwner ? { attacker: owner } : {}),
  });
  if (!result.applied) return false;
  if (damage.oncePerTurn && options.onceKey) {
    markUsedThisTurn(ctx, room, mapId, options.onceKey);
  }
  ctx.systemMessage(room, {
    code: options.messageCode,
    params: {
      name: owner.name,
      feature: options.feature ?? owner.name,
      target: target.name,
      amount: result.amount,
      type: damage.damageType ?? '',
    },
  });
  return true;
}

/**
 * Событие `hitByAttack`: носитель эффекта получил попадание броском атаки.
 * Триггеры (`damage.to:'source'`) обрабатываются общим `applyTriggerDamage`;
 * применение урона передаётся колбэком, чтобы не тянуть `damage` в цикл.
 */
export function fireHitByAttack(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  attacker: Token | null | undefined,
  defender: Token | null | undefined,
  apply: ApplyDamageFn
): void {
  if (!attacker || !defender || attacker.id === defender.id) return;
  for (const { effect, trigger, index } of effectTriggersOn(defender.effects, 'hitByAttack')) {
    if (!trigger.damage) continue;
    applyTriggerDamage(ctx, room, mapId, trigger, defender, attacker, {
      onceKey: `trigger:${effect.id}:${index}`,
      feature: effect.name,
      messageCode: 'automation.hitByAttack',
    }, apply);
  }
}
