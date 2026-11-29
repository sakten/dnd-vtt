import { cellCenter, crossesWalls, gridOfMap, isBanished, pointCell, tokenCells, wallsWithZones, type ErrorPayload, type Token } from 'shared';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { handleMovementZones } from './zones';
import { breakOutOfRangeEffects } from './effectsRange';

/**
 * Проверка точки телепорта (Misty Step, Scatter): не дальше `feet` от `from`
 * (по умолчанию — сам перемещаемый), внутри карты, свободна подошвой и видна.
 * `skipDistance` — дистанцию проверил вызывающий (Steel Wind Strike: правила клеток).
 * `skipSight` — путь/видимость не требуются (Dimension Door: точка может быть за стеной).
 */
export function teleportIssue(
  room: Room,
  mapId: string,
  mover: Token,
  origin: { x: number; y: number },
  feet: number,
  from?: Token,
  opts: { skipDistance?: boolean; skipSight?: boolean } = {}
): ErrorPayload | undefined {
  const map = room.scene.maps.find((m) => m.id === mapId);
  if (!map) return { code: 'teleportNoSpace' };
  const grid = gridOfMap(map, room.scene.grid);
  const anchor = from ?? mover;
  if (!opts.skipDistance) {
    const distance = (Math.hypot(origin.x - anchor.x, origin.y - anchor.y) / grid.size) * 5;
    if (distance > feet) return { code: 'outOfRange', params: { feet: Math.round(distance) } };
  }
  if (map.width > 0 && (origin.x < 0 || origin.y < 0 || origin.x > map.width || origin.y > map.height)) {
    return { code: 'teleportNoSpace' };
  }
  // Телепорт не режется силовым полем (обзор сквозь него свободен); обычные стены — режут.
  if (!opts.skipSight && crossesWalls(anchor, origin, wallsWithZones(map.walls, map.zones, grid), 'sight')) return { code: 'noClearPath' };
  // Точка назначения должна быть ровно свободна (без «подбора» соседней клетки).
  const cell = pointCell(origin, grid);
  const dest = cellCenter(cell.cx, cell.cy, grid);
  // Изгнанные (Banishment) клеток не занимают.
  const occupied = new Set(
    map.tokens.filter((t) => t.id !== mover.id && !isBanished(t)).flatMap((t) => tokenCells(t, map.grid))
  );
  const destCells = tokenCells({ x: dest.x, y: dest.y, w: mover.w, h: mover.h }, map.grid);
  if (destCells.some((key) => occupied.has(key))) return { code: 'teleportNoSpace' };
  return undefined;
}

/** Перемещает кастера в точку (центр клетки); вход в зоны учитывается, атак по возможности нет. */
export function executeTeleport(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  caster: Token,
  origin: { x: number; y: number }
): void {
  const map = ctx.manager.findMap(room, mapId);
  if (!map) return;
  const grid = gridOfMap(map, room.scene.grid);
  const cell = pointCell(origin, grid);
  const dest = cellCenter(cell.cx, cell.cy, grid);
  caster.x = dest.x;
  caster.y = dest.y;
  handleMovementZones(ctx, room, mapId);
  ctx.emitToken(room, 'token:update', mapId, caster);
  breakOutOfRangeEffects(ctx, room, caster);
}
