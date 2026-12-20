import { creatureSizeOf, gridOfMap, sizeAtMost, sizeRank, type Token } from 'shared/domain';
import { conditionName, crossesWalls, hasCondition, wallsWithZones } from 'shared/rules';
import type { Room } from '../roomTypes';
import { tokenConditionImmunities } from '../room/effects';
import type { ConnCtx } from './context';
import { gridSizeOfMap } from '../rooms';
import { syncSurrounded } from './surrounded';
import { breakOutOfRangeEffects } from './effectsRange';

export interface ForcedMovement {
  kind: 'push' | 'pull';
  feet: number;
  /** Предел размера цели для перемещения (Repelling Blast — Large и меньше; Huge не двигается). */
  maxSize?: 'normal' | 'large' | 'huge';
  /** Сбить с ног при срабатывании (Shield of the Cavalier). */
  prone?: boolean;
  /** Сбить с ног только если цель не крупнее источника (Shield of the Cavalier). */
  proneIfSizeAtMostSource?: boolean;
}

/**
 * Вынужденное перемещение (push/pull): шаги по клетке строго от/к источнику,
 * сплошная стена или чужой токен на пути останавливают движение.
 * `maxSize` ограничивает применимость (Repelling Blast — Large и меньше; Huge не двигается).
 */
export function applyForcedMovement(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  source: Token | null,
  target: Token,
  force: ForcedMovement
): void {
  if (!source || source.id === target.id) return;
  const map = ctx.manager.findMap(room, mapId);
  if (!map) return;
  let moved = 0;
  if (!force.maxSize || sizeAtMost(target.cells, force.maxSize)) {
    const size = gridSizeOfMap(map);
    const walls = wallsWithZones(map.walls, map.zones, gridOfMap(map, room.scene.grid));
    const steps = force.feet > 0 ? Math.max(1, Math.round(force.feet / 5)) : 0;
    const dx = target.x - source.x;
    const dy = target.y - source.y;
    const len = Math.hypot(dx, dy);
    if (len) {
      const sign = force.kind === 'pull' ? -1 : 1;
      const stepX = (dx / len) * size * sign;
      const stepY = (dy / len) * size * sign;
      for (let i = 0; i < steps; i++) {
        const nx = target.x + stepX;
        const ny = target.y + stepY;
        if (nx < 0 || ny < 0 || nx > map.width || ny > map.height) break;
        if (crossesWalls({ x: target.x, y: target.y }, { x: nx, y: ny }, walls, 'move')) break;
        const clash = map.tokens.some(
          (t) => t.id !== target.id && Math.hypot(t.x - nx, t.y - ny) < (size * (t.cells + target.cells)) / 2
        );
        if (clash) break;
        target.x = nx;
        target.y = ny;
        moved += 1;
      }
    }
  }
  let proned = false;
  const canProne =
    force.prone === true ||
    (force.proneIfSizeAtMostSource === true &&
      sizeRank(creatureSizeOf(target.cells)) <= sizeRank(creatureSizeOf(source.cells)));
  if (
    canProne &&
    !hasCondition(target.conditions, 'prone') &&
    !tokenConditionImmunities(room, target).has('prone')
  ) {
    target.conditions.push({ key: 'prone', name: conditionName('prone'), rounds: null });
    proned = true;
  }
  if (!moved && !proned) return;
  ctx.emitToken(room, 'token:update', mapId, target);
  ctx.emitChanged(room, [{ mapId, token: target }]);
  if (moved) {
    syncSurrounded(ctx, room, mapId);
    breakOutOfRangeEffects(ctx, room, target);
  }
}
