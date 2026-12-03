import { gridOfMap, type ErrorPayload, type Token } from 'shared/domain';
import {
  cellCenter,
  crossesWalls,
  isBanished,
  pointCell,
  tokenCells,
  wallsWithZones,
} from 'shared/rules';
import type { Room } from '../roomTypes';

/**
 * Проверка точки телепорта (Misty Step, Scatter): не дальше `feet` от `from`
 * (по умолчанию — сам перемещаемый), точка в пределах карты, чистый путь и свободные клетки.
 * `skipDistance` — игнорировать дальность (Steel Wind Strike: скачок между целями).
 * `skipSight` — точка может быть вне видимости (Dimension Door: прыжок сквозь стену).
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
  // Точка должна быть в пределах карты и не за стеной; открытая дверь путь не режет.
  if (!opts.skipSight && crossesWalls(anchor, origin, wallsWithZones(map.walls, map.zones, grid), 'sight')) {
    return { code: 'noClearPath' };
  }
  // Клетка прибытия должна быть свободна (нельзя ставить в занятую клетку).
  const cell = pointCell(origin, grid);
  const dest = cellCenter(cell.cx, cell.cy, grid);
  // Изгнанный (Banishment) в поле не считается препятствием.
  const occupied = new Set(
    map.tokens.filter((t) => t.id !== mover.id && !isBanished(t)).flatMap((t) => tokenCells(t, map.grid))
  );
  const destCells = tokenCells({ x: dest.x, y: dest.y, w: mover.w, h: mover.h }, map.grid);
  if (destCells.some((key) => occupied.has(key))) return { code: 'teleportNoSpace' };
  return undefined;
}
