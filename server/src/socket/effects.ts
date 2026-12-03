import { type Token } from 'shared/domain';
import { repeatSaveOf, triggerOn } from 'shared/rules';
import { rollDice } from 'shared';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { applyDamage, singleDamageType } from './damage';
import { pushSaveMessage } from './messages';
import { removeConcSummonsOf, summonSourceIds } from './summons';
import { endShapesOf } from './shapeLifecycle';
import { removeZonesOfSource } from './zones';

/**
 * Триггеры эффектов в начале хода носителя (Heroism: врем. HP; смайты: повторный урон).
 * Вызывается до `tickEffects('start')`: урон ложится, затем идёт спасбросок untilSave.
 */
export function tickEffectTriggers(ctx: ConnCtx, room: Room, mapId: string, token: Token) {
  for (const effect of [...token.effects]) {
    const trigger = triggerOn(effect, 'startOfTurn')?.turn;
    if (!trigger) continue;
    if (trigger.tempHp && trigger.tempHp > 0) {
      ctx.manager.grantTempHp(room, token, trigger.tempHp);
      const cid = ctx.manager.controllerOfToken(room, token);
      if (cid) ctx.emitResources(room, cid);
      ctx.emitToken(room, 'token:update', mapId, token);
    }
    const damage = trigger.damage;
    if (!damage?.dice) continue;
    const roll = rollDice(damage.dice);
    if (roll.total <= 0) continue;
    const damageType = singleDamageType(damage.types);
    applyDamage(ctx, {
      target: token,
      mapId,
      amount: roll.total,
      damageType,
      roll,
      author: effect.name,
      kind: 'damage',
      params: { subject: `${effect.name} · ${token.name}`, damageType },
    });
  }
}

/**
 * Триггеры эффектов в конце хода носителя: отложенный урон (Vitriolic Sphere).
 * Одноразовые — после срабатывания эффект снимается целиком.
 */
export function tickEndTurnEffectTriggers(ctx: ConnCtx, room: Room, mapId: string, token: Token) {
  for (const effect of [...token.effects]) {
    const trigger = triggerOn(effect, 'endOfTurn')?.turn;
    if (!trigger) continue;
    const damage = trigger.damage;
    if (damage?.dice) {
      const roll = rollDice(damage.dice);
      if (roll.total > 0) {
        const damageType = singleDamageType(damage.types);
        applyDamage(ctx, {
          target: token,
          mapId,
          amount: roll.total,
          damageType,
          roll,
          author: effect.name,
          kind: 'damage',
          params: { subject: `${effect.name} · ${token.name}`, damageType },
        });
      }
    }
    if (ctx.manager.removeEffect(room, token, effect.id)) ctx.emitToken(room, 'token:update', mapId, token);
  }
}

/**
 * Повторные спасброски эффектов «от урона» (Hideous Laughter): успех снимает
 * эффект вместе с состояниями; преимущество — в триггере (XPHB).
 */
export function rollDamageSavesOnDamage(ctx: ConnCtx, room: Room, mapId: string, token: Token) {
  const pending = token.effects.filter((e) => e.duration.type === 'untilSave' && repeatSaveOf(e));
  for (const effect of pending) {
    const duration = effect.duration;
    if (duration.type !== 'untilSave') continue;
    const repeat = repeatSaveOf(effect);
    const { roll, success } = ctx.manager.rollSave(room, token, duration.ability, duration.dc, {
      advantage: repeat?.advantage,
    });
    pushSaveMessage(ctx, room, { subject: `${effect.name} · ${token.name}`, roll, success });
    if (success) {
      ctx.manager.removeEffect(room, token, effect.id);
      ctx.emitToken(room, 'token:update', mapId, token);
    }
  }
}

/**
 * Прекращает концентрацию кастера (и его двойников-персонажей на других картах):
 * эффекты, зоны концентрации, концентрационные призывы и формы. Рассылает
 * изменённые токены; возвращает их список.
 */
export function endConcentrationOf(
  ctx: ConnCtx,
  room: Room,
  caster: Token,
  opts: { zones?: 'concentration' | 'all' } = {}
): { mapId: string; token: Token }[] {
  const changed: { mapId: string; token: Token }[] = [];
  const sourceIds = summonSourceIds(room, caster);
  for (const sourceId of sourceIds) {
    for (const c of ctx.manager.clearConcentration(room, sourceId)) changed.push(c);
    removeZonesOfSource(ctx, room, sourceId, opts.zones === 'all' ? {} : { onlyConcentration: true });
  }
  removeConcSummonsOf(ctx, room, sourceIds);
  endShapesOf(ctx, room, sourceIds);
  ctx.emitChanged(room, changed);
  return changed;
}

/**
 * Проверка концентрации при получении урона (СЛ 10 или половина урона).
 * Провал — эффекты концентрации снимаются, в чат уходит бросок и системка.
 */
export function rollConcentrationOnDamage(ctx: ConnCtx, room: Room, token: Token, damage: number) {
  if (!Number.isFinite(damage) || damage <= 0) return;
  const result = ctx.manager.concentrationCheck(room, token, damage);
  if (!result) return;
  pushSaveMessage(ctx, room, { subject: `Концентрация: ${result.names.join(', ')}`, roll: result.roll, success: result.success });
  if (!result.success) {
    ctx.emitChanged(room, result.changed);
    endConcentrationOf(ctx, room, token);
    ctx.systemMessage(room, {
      code: 'concentration.broken',
      params: { name: token.name, effects: result.names.join(', ') },
    });
  }
}
