import type { ActionCost, Token } from 'shared/domain';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { fail } from './errors';

/**
 * Списывает слот действия (действие/бонус/реакция) и сообщает об ошибке,
 * если слот недоступен. false — слот не списан, сообщение уже отправлено.
 */
export function spendTurnSlot(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  token: Token,
  slot: ActionCost
): boolean {
  if (ctx.manager.spendSlot(room, mapId, token, slot)) return true;
  fail(ctx, slot === 'reaction' ? 'reactionSpent' : 'noActions');
  return false;
}
