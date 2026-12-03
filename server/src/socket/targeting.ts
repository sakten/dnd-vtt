import { gridOfMap, type Token } from 'shared/domain';
import {
  altitudeDiffers,
  cellNearTargetFeet,
  crossesWalls,
  distanceWithAltitude,
  gridDistanceFeet,
  pointCell,
  tokenVisibleFrom,
  wallsWithZones,
} from 'shared/rules';
import type { Room } from '../roomTypes';
import type { ActionIssue } from './errors';

export interface CreatureTargetsOptions {
  /** Максимальная дистанция в футах; null/undefined/0 — не проверять. */
  rangeFeet?: number | null;
  /** Точка отсчёта вместо кастера (эффекты `from: 'origin'`). */
  origin?: { x: number; y: number } | null;
  /** Ближний бой: разница высот блокирует атаку. */
  melee?: boolean;
}

/**
 * Единая проверка целей-существ для атак/способностей/выданных действий:
 * дистанция, видимость и (для melee) разница высот.
 */
export function validateCreatureTargets(
  room: Room,
  mapId: string,
  caster: Token,
  targets: readonly Token[],
  opts: CreatureTargetsOptions = {}
): ActionIssue | undefined {
  const map = room.scene.maps.find((m) => m.id === mapId);
  const grid = gridOfMap(map, room.scene.grid);
  const walls = wallsWithZones(map?.walls ?? [], map?.zones, grid);
  const origin = opts.origin ?? null;
  const cell = origin ? pointCell(origin, grid) : null;

  for (const target of targets) {
    if (target.id === caster.id) continue;

    if (opts.melee && !origin && altitudeDiffers(caster, target)) {
      return {
        code: 'attackOutOfReach',
        params: { feet: Math.round(gridDistanceFeet(caster, target, grid.size)) },
      };
    }

    const feet = cell
      ? cellNearTargetFeet(cell.cx, cell.cy, target, grid)
      : distanceWithAltitude(gridDistanceFeet(caster, target, grid.size), caster, target);
    if (opts.rangeFeet !== undefined && opts.rangeFeet !== null && opts.rangeFeet > 0 && feet > opts.rangeFeet) {
      return { code: 'outOfRange', params: { feet: Math.round(feet) } };
    }

    if (map && !tokenVisibleFrom(origin ?? caster, target, walls, grid)) {
      return { code: 'noClearPath' };
    }
  }

  return undefined;
}

/**
 * Проверка точки области: дистанция от кастера и чистый путь. Для конусов/линий
 * точка уже привязана к носителю, поэтому вызывающий передаёт её как есть.
 */
export function validateAreaOrigin(
  room: Room,
  mapId: string,
  caster: Token,
  origin: { x: number; y: number },
  rangeFeet?: number | null
): ActionIssue | undefined {
  const map = room.scene.maps.find((m) => m.id === mapId);
  const grid = gridOfMap(map, room.scene.grid);
  const feet = (Math.hypot(origin.x - caster.x, origin.y - caster.y) / grid.size) * 5;
  if (rangeFeet !== undefined && rangeFeet !== null && rangeFeet > 0 && feet > rangeFeet) {
    return { code: 'outOfRange', params: { feet: Math.round(feet) } };
  }
  if (map && crossesWalls(caster, origin, wallsWithZones(map.walls, map.zones, grid), 'action')) {
    return { code: 'noClearPath' };
  }
  return undefined;
}
