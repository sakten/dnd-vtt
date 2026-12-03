import type { PromptPayload, PromptResponse, Token } from 'shared/domain';
import type { Room } from '../roomTypes';
import { controllerIdOfToken } from '../room/helpers';
import { isDmViewer } from '../room/roles';
import type { ConnCtx } from './context';
import { fail } from './errors';
import { openPrompt } from './prompts';

export const SORCERY_POINTS = 'sorcerer:sorceryPoints';

export function sorceryPointsOf(room: Room, controllerId: string | null): number {
  if (!controllerId) return 0;
  return room.resources[controllerId]?.resources.find((r) => r.key === SORCERY_POINTS)?.current ?? 0;
}

/**
 * Общее окно траты очков чародейства (Empowered/Seeking): аудитория —
 * контролёр кастера и DM, payload получает текущее число ОЧ.
 */
export function openSorceryPrompt(
  ctx: ConnCtx,
  args: {
    room: Room;
    caster: Token;
    cost: number;
    payload: (points: number) => PromptPayload;
    onRespond: (response: PromptResponse, controllerId: string | null) => void;
    onTimeout: () => void;
  }
): boolean {
  const controllerId = controllerIdOfToken(args.room, args.caster) ?? null;
  const points = sorceryPointsOf(args.room, controllerId);
  if (points < args.cost) return false;
  const audience = new Set<string>();
  if (controllerId) audience.add(controllerId);
  for (const player of args.room.players) {
    if (isDmViewer(args.room, player.id)) audience.add(player.id);
  }
  if (!audience.size) return false;
  return (
    openPrompt(ctx, {
      room: args.room,
      payload: args.payload(points),
      active: audience,
      onRespond: (response) => args.onRespond(response, controllerId),
      onTimeout: args.onTimeout,
    }) !== null
  );
}

/** Списывает 1 ОЧ; ошибка noResource — как у обычной метамагии. */
export function spendSorceryPoint(
  ctx: ConnCtx,
  room: Room,
  controllerId: string | null,
  name = 'Метамагия'
): boolean {
  if (!controllerId || !ctx.manager.hasResource(room, controllerId, SORCERY_POINTS, 1)) {
    fail(ctx, 'noResource', { key: SORCERY_POINTS, name });
    return false;
  }
  ctx.manager.spendResource(room, controllerId, SORCERY_POINTS, 1);
  ctx.emitResources(room, controllerId);
  return true;
}
