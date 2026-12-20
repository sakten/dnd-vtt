import { type Token } from 'shared/domain';
import {
  canFly,
  conditionName,
  hasCondition,
  isHigh,
  isIncapacitated,
} from 'shared/rules';
import { rollDice } from 'shared';
import type { Room } from '../roomTypes';
import { actorStats } from '../room/actor';
import type { ConnCtx } from './context';
import { applyDamage, hasHpTracking } from './damage';

/**
 * Падение с высоты: 1d6 дробящего и prone. Управляемое снижение сюда не
 * попадает — оно просто меняет altitude на 0.
 */
export function fallFromAltitude(ctx: ConnCtx, room: Room, mapId: string, token: Token): void {
  if (!isHigh(token)) return;
  const map = ctx.manager.findMap(room, mapId);
  if (!map || !map.tokens.some((t) => t.id === token.id)) return;
  // Сбрасываем высоту до урона: applyHp не должен запускать падение повторно.
  token.altitude = 0;
  token.elevation = 0;
  const roll = rollDice('1d6');
  applyDamage(ctx, {
    target: token,
    mapId,
    amount: roll.total,
    damageType: 'bludgeoning',
    roll,
    author: token.name,
    params: { subject: `${token.name} — падение`, damageType: 'bludgeoning' },
    onResolved: (result) => {
      if (!ctx.manager.findToken(room, mapId, token.id)) return;
      ctx.systemMessage(room, {
        code: 'system.movement.fell',
        params: { name: token.name, damage: result.amount },
      });
    },
  });
  // Урон мог удалить призыв/токен с карты.
  if (!ctx.manager.findToken(room, mapId, token.id)) return;
  if (!hasCondition(token.conditions, 'prone')) {
    token.conditions.push({ key: 'prone', name: conditionName('prone'), rounds: null });
  }
  ctx.emitChanged(room, [{ mapId, token }]);
}

/**
 * Приводит высоту в согласованное состояние после любого серверного события:
 * высоко можно оставаться только если полёт ещё доступен, носитель жив,
 * не недееспособен и не лежит.
 */
export function settleAltitudes(ctx: ConnCtx, room: Room): void {
  for (const map of room.scene.maps) {
    for (const token of [...map.tokens]) {
      // Состояние без живого эффекта-источника (legacy-снимок или ручной патч)
      // не должно держать полёт: иначе `flying` без Fly оставляет бейдж и кнопки.
      const effectIds = new Set(token.effects.map((e) => e.id));
      const conditions = token.conditions.filter((c) => !c.effectId || effectIds.has(c.effectId));
      if (conditions.length !== token.conditions.length) {
        token.conditions = conditions;
        ctx.emitChanged(room, [{ mapId: map.id, token }]);
      }
      if (!isHigh(token)) continue;
      const hp = hasHpTracking(room, token) ? actorStats(room, token).hp.current : undefined;
      const mustFall =
        !canFly(token) ||
        isIncapacitated(token.conditions) ||
        hasCondition(token.conditions, 'prone') ||
        hasCondition(token.conditions, 'dead') ||
        (hp !== undefined && hp <= 0);
      if (mustFall) fallFromAltitude(ctx, room, map.id, token);
    }
  }
}
