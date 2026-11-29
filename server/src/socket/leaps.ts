import {
  gridDistanceFeet,
  gridOfMap,
  hostileTokens,
  isBanished,
  tokenVisibleFrom,
  wallsWithZones,
  type LeapPromptOffer,
  type Token,
} from 'shared';
import type { Room } from '../roomTypes';
import { controllerIdOfToken } from '../room/helpers';
import { isDmViewer, type ConnCtx } from './context';
import { openPrompt } from './prompts';

/** Кандидаты отскока: другое существо в `feet` от текущей цели, видимое кастеру, кроме уже выбранных. */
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
  const walls = wallsWithZones(map.walls, map.zones, grid);
  return map.tokens.filter(
    (token) =>
      token.id !== caster.id &&
      token.id !== from.id &&
      !hitIds.has(token.id) &&
      !isBanished(token) &&
      (!opts.hostileOnly || hostileTokens(caster, token)) &&
      gridDistanceFeet(from, token, grid.size) <= feet &&
      tokenVisibleFrom(caster, token, walls, grid)
  );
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
    /** Причина выбора цели: отскок Chromatic Orb или рикошет при промахе. */
    reason?: 'leap' | 'miss';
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
    ...(args.reason === 'miss' ? { reason: 'miss' as const } : {}),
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
        args.resume(target);
      },
      onTimeout: () => args.resume(null),
    }) !== null
  );
}
