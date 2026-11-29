import type { Token } from 'shared';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { applyDamage } from './damage';
import { applyTriggerDamage } from './triggerDamage';

/**
 * Событие `hitByAttack`: носитель эффекта получил попадание броском атаки.
 * Триггеры (`damage.to:'source'`) обрабатываются общим `applyTriggerDamage`.
 */
export function fireHitByAttack(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  attacker: Token | null | undefined,
  defender: Token | null | undefined
): void {
  if (!attacker || !defender || attacker.id === defender.id) return;
  for (const effect of defender.effects) {
    for (const [index, trigger] of (effect.triggers ?? []).entries()) {
      if (trigger.on !== 'hitByAttack' || !trigger.damage) continue;
      applyTriggerDamage(ctx, room, mapId, trigger, defender, attacker, {
        onceKey: `trigger:${effect.id}:${index}`,
        feature: effect.name,
        messageCode: 'automation.hitByAttack',
      }, (input) => applyDamage(ctx, input));
    }
  }
}
