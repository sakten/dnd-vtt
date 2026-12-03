import type { ActionCost, AreaSpec, AttackEntry, CharacterSheet, Token, TurnState } from 'shared/domain';
import { actionSlotAvailable, findUnarmedAttack, unarmedStrikeEntry as computedUnarmedStrike } from 'shared/rules';
import type { ConnCtx } from '../context';
import { areaTokens } from '../areaTokens';
import type { Scope } from '../guards';

/** Слот, которым будет оплачено действие: запрошенный, если доступен, иначе первый доступный. */
export function chooseSlot(turn: TurnState | null, costs: ActionCost[], requested?: ActionCost): ActionCost {
  const order = requested && costs.includes(requested) ? [requested, ...costs.filter((c) => c !== requested)] : costs;
  if (!turn) return order[0] ?? 'action';
  return order.find((c) => actionSlotAvailable(turn, c)) ?? order[order.length - 1] ?? 'action';
}

/**
 * Цели действия: область от точки, выбранные id или сам носитель.
 * Общий сбор для обычных (`action:use`) и выданных эффектом действий.
 */
export function actionTargets(
  ctx: ConnCtx,
  room: Scope['room'],
  mapId: string,
  token: Token,
  opts: {
    area?: AreaSpec;
    origin?: { x: number; y: number } | null;
    direction?: { x: number; y: number } | null;
    targetIds?: unknown;
    selfWhenEmpty?: boolean;
  }
): Token[] {
  const targets: Token[] = [];
  if (opts.area && opts.origin) {
    return areaTokens(ctx, room, mapId, opts.area, opts.origin, {
      direction: opts.direction ?? null,
      excludeId: token.id,
    });
  }
  for (const id of Array.isArray(opts.targetIds) ? opts.targetIds : []) {
    if (typeof id !== 'string') continue;
    const found = ctx.manager.findToken(room, mapId, id);
    if (found) targets.push(found);
  }
  if (!targets.length && opts.selfWhenEmpty) targets.push(token);
  return targets;
}

/** Безоружный удар: явная атака из листа переопределяет расчёт, иначе — общие правила. */
export function unarmedStrikeEntry(
  ctx: ConnCtx,
  room: Scope['room'],
  token: Token,
  sheet: CharacterSheet | undefined
): AttackEntry {
  const explicit = findUnarmedAttack(sheet?.attacks) ?? findUnarmedAttack(token.attacks);
  const abilities = ctx.manager.abilitiesForToken(room, token) ?? {};
  return computedUnarmedStrike(explicit, {
    abilities,
    classes: sheet?.classes ?? [],
    choices: sheet?.choices,
  });
}
