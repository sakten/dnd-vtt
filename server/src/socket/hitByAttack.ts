import type { Token } from 'shared';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { applyDamage } from './damage';
import { applyTriggerDamage } from './triggerDamage';
import { currentTurnKey } from './triggers';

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
  const turnKey = currentTurnKey(ctx, room, mapId);
  for (const effect of defender.effects) {
    for (const trigger of effect.triggers ?? []) {
      if (trigger.on !== 'hitByAttack' || !trigger.damage) continue;
      applyTriggerDamage(ctx, room, mapId, trigger, defender, attacker, {
        turnKey,
        feature: effect.name,
        messageCode: 'automation.hitByAttack',
      }, (input) => applyDamage(ctx, input));
    }
  }
}
