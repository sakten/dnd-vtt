import { canFly, FLY_HEIGHT_FEET, FLY_STEP_FEET, hasCondition, isHigh, isIncapacitated, movementBlocked } from 'shared/rules';
import type { ConnCtx } from './context';
import { fail } from './errors';
import { rejectIfIncapacitated, rejectIfReaction, scopedToken } from './guards';
import { triggerOpportunityAttacks } from './reactions/opportunity';

/**
 * Домашний полёт: две высоты (0/15 фт). Взлёт из зоны досягаемости
 * провоцирует OA до изменения высоты; высоко ↔ земля ближний бой запрещён.
 */
export function registerFlightHandlers(ctx: ConnCtx) {
  ctx.on('token:fly', ({ mapId, id, direction }) => {
    if (rejectIfReaction(ctx)) return;
    const scope = scopedToken(ctx, mapId, id);
    if (!scope) return;
    const { room, token } = scope;
    if (rejectIfIncapacitated(ctx, token)) return;
    if (!ctx.isDm() && movementBlocked(token.conditions)) {
      fail(ctx, 'immobile');
      return;
    }
    if (!canFly(token)) {
      fail(ctx, 'badRequest');
      return;
    }
    if (direction !== 'up' && direction !== 'down') return;
    if (direction === 'up' && isHigh(token)) return;
    if (direction === 'down' && !isHigh(token)) return;

    const combat = ctx.manager.combatOf(room, mapId);
    const active = !!combat?.active;
    const turn = ctx.manager.turnForToken(room, mapId, token);
    if (active && !turn && !ctx.isDm()) {
      fail(ctx, 'notYourTurn');
      return;
    }
    if (active && turn && turn.movementMax - turn.movementUsed < FLY_STEP_FEET) {
      fail(ctx, 'noMovement');
      return;
    }

    const apply = () => {
      const currentRoom = ctx.getRoom();
      if (!currentRoom) return;
      const current = ctx.manager.findToken(currentRoom, mapId, id);
      if (!current) return;
      // Реакция могла сбить/убить летуна или лишить полёта до завершения взлёта.
      if (!canFly(current) || isIncapacitated(current.conditions) || hasCondition(current.conditions, 'dead')) return;
      current.altitude = direction === 'up' ? FLY_HEIGHT_FEET : 0;
      current.elevation = direction === 'up' ? FLY_HEIGHT_FEET : 0;
      if (active) {
        const currentTurn = ctx.manager.turnForToken(currentRoom, mapId, current);
        if (currentTurn) {
          ctx.manager.setMovement(
            currentRoom,
            mapId,
            current.id,
            currentTurn.movementUsed + FLY_STEP_FEET,
            currentTurn.diagonalsUsed
          );
        }
      }
      ctx.emitChanged(currentRoom, [{ mapId, token: current }]);
      ctx.syncCombat(currentRoom, mapId);
    };

    if (direction === 'up' && active) {
      // OA разрешаются, пока токен ещё на земле; onDone — уже после окна реакций.
      triggerOpportunityAttacks(ctx, room, mapId, token, [], apply, { takeoff: true });
    } else {
      // Вне боя или управляемое снижение: без OA и без урона.
      apply();
    }
  });
}
