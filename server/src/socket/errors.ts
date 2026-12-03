import type { ErrorCode, ErrorParams } from 'shared/domain';
import type { ConnCtx } from './context';

export type { ActionIssue, ErrorCode, ErrorParams } from 'shared/domain';

/** Отправляет ошибку игроку в чат (единая точка для хендлеров). */
export function fail(ctx: ConnCtx, code: ErrorCode, params?: ErrorParams) {
  const clean: Record<string, string | number> = {};
  if (params?.feet !== undefined) clean.feet = params.feet;
  if (params?.key !== undefined) clean.key = params.key;
  if (params?.name !== undefined) clean.name = params.name;
  if (params?.max !== undefined) clean.max = params.max;
  ctx.socket.emit('chat:error', Object.keys(clean).length ? { code, params: clean } : { code });
}
