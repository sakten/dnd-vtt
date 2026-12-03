import { gridOfMap, type MapInfo, type Token } from 'shared/domain';
import {
  mapLightCells,
  sightContextOf,
  unseenBetween,
  wallsWithZones,
  type SightContext,
} from 'shared/rules';
import type { Room } from '../roomTypes';
import { actorStats } from './actor';

/** Собирает контекст видимости карты для атак (свет, зоны, стены). */
export function attackSight(room: Room, map: MapInfo): SightContext {
  const grid = gridOfMap(map, room.scene.grid);
  // Свет от токенов (Light, Daylight, Dancing Lights) — часть карты: в мультикарте у каждого своя.
  return {
    ...sightContextOf(map, grid),
    light: mapLightCells(map.tokens, map.zones ?? [], grid, wallsWithZones(map.walls, map.zones, grid), undefined, map.lights),
  };
}

/** Скрыт ли атакующий/цель от другого (adv/dis): общий расчёт невидимости и освещения. */
export function attackUnseen(
  room: Room,
  attacker: Token,
  target: Token,
  map: MapInfo,
  sight: SightContext = attackSight(room, map)
): { unseenTarget: boolean; unseenAttacker: boolean } {
  return unseenBetween(
    attacker,
    target,
    actorStats(room, attacker).senses,
    actorStats(room, target).senses,
    sight
  );
}
