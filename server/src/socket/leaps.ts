import { gridOfMap, type LeapPromptOffer, type Token } from 'shared/domain';
import {
  canSee,
  cellCenter,
  gridDistanceFeet,
  hasCondition,
  hostileTokens,
  isBanished,
  seesHidden,
  seesInvisible,
  tokenCells,
} from 'shared/rules';
import type { Room } from '../roomTypes';
import { controllerIdOfToken } from '../room/helpers';
import { actorStats } from '../room/actor';
import { isDmViewer } from '../room/roles';
import type { ConnCtx } from './context';
import { attackSight } from '../room/vision';
import { openPrompt } from './prompts';

/**
 * Кандидаты отскока: другое живое существо в `feet` от текущей цели, которое
 * кастер реально видит (свет/тьма/мгла/сенсы/невидимость), кроме уже выбранных.
 * Для выбора на карте `fogSight` учитывается так же, как в клиентской вуали.
 */
export function leapCandidates(
  room: Room,
  mapId: string,
  caster: Token,
  from: Token,
  hitIds: Set<string>,
  feet: number,
  opts: { hostileOnly?: boolean } = {}
): Token[] {
  const map = room.scene.maps.find((m) => m.id === mapId);
  if (!map) return [];
  const grid = gridOfMap(map, room.scene.grid);
  const sight = attackSight(room, map);
  const senses = actorStats(room, caster).senses;
  const edgeCells = Math.max(0, (caster.cells ?? 1) / 2);
  const fogSight = Math.max(0, Math.round(room.optionalRules.fogSight ?? 0));
  return map.tokens.filter((token) => {
    if (
      token.id === caster.id ||
      token.id === from.id ||
      hitIds.has(token.id) ||
      isBanished(token) ||
      hasCondition(token.conditions, 'dead') ||
      (opts.hostileOnly && !hostileTokens(caster, token))
    ) {
      return false;
    }
    const distanceFeet = gridDistanceFeet(from, token, grid.size);
    if (distanceFeet > feet) return false;
    if (hasCondition(token.conditions, 'invisible') && !seesInvisible(caster.effects)) return false;
    const casterFeet = gridDistanceFeet(caster, token, grid.size);
    if (hasCondition(token.conditions, 'hidden') && !seesHidden({ senses, effects: caster.effects }, casterFeet)) {
      return false;
    }
    return tokenCells(token, grid).some((key) => {
      const [cx, cy] = key.split(',').map(Number);
      if (cx === undefined || cy === undefined || Number.isNaN(cx) || Number.isNaN(cy)) return false;
      return canSee(caster, cellCenter(cx, cy, grid), senses, sight, { fogSight, edgeCells });
    });
  });
}

/**
 * Открывает общее окно отскока контролёру кастера и DM. Один вызов на каст:
 * caller выставляет состояние окна до вызова. false — кандидатов/адресатов нет.
 */
export function offerLeap(
  ctx: ConnCtx,
  args: {
    room: Room;
    mapId: string;
    caster: Token;
    from: Token;
    spellKey: string;
    spellName: string;
    leapsLeft: number;
    feet: number;
    hitIds: Set<string>;
    /** Причина выбора цели: отскок Chromatic Orb, рикошет или перенаправление промаха. */
    reason?: 'leap' | 'miss' | 'redirect';
    /** Только враждебные кастеру существа (рикошет Brittle Bone). */
    hostileOnly?: boolean;
    resume: (target: Token | null) => void;
  }
): boolean {
  const candidates = leapCandidates(args.room, args.mapId, args.caster, args.from, args.hitIds, args.feet, {
    hostileOnly: args.hostileOnly,
  });
  if (!candidates.length) return false;
  const audience = new Set<string>();
  const controller = controllerIdOfToken(args.room, args.caster);
  if (controller) audience.add(controller);
  for (const player of args.room.players) {
    if (isDmViewer(args.room, player.id)) audience.add(player.id);
  }
  if (!audience.size) return false;

  const payload: LeapPromptOffer = {
    kind: 'leap',
    mapId: args.mapId,
    casterId: args.caster.id,
    casterName: args.caster.name,
    spellKey: args.spellKey,
    spellName: args.spellName,
    sourceTokenId: args.from.id,
    leapsLeft: args.leapsLeft,
    ...(args.reason ? { reason: args.reason } : {}),
    candidates: candidates.map((token) => ({ id: token.id, name: token.name })),
  };
  const ids = new Set(candidates.map((token) => token.id));
  return (
    openPrompt(ctx, {
      room: args.room,
      payload,
      active: audience,
      onRespond: (response) => {
        if (response.kind !== 'leap') return;
        const target =
          response.targetId && ids.has(response.targetId)
            ? ctx.manager.findToken(args.room, args.mapId, response.targetId) ?? null
            : null;
        // Перепроверяем фильтр на момент ответа: цель могла умереть/сдвинуться,
        // пока окно было открыто.
        const stillValid =
          !!target &&
          leapCandidates(args.room, args.mapId, args.caster, args.from, args.hitIds, args.feet, {
            hostileOnly: args.hostileOnly,
          }).some((token) => token.id === target.id);
        args.resume(stillValid ? target : null);
      },
      onTimeout: () => args.resume(null),
    }) !== null
  );
}
