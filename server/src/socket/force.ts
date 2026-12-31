import { creatureSizeOf, gridOfMap, sizeAtMost, sizeRank, snapToGrid, type Token } from 'shared/domain';
import {
  conditionName,
  hasCondition,
  isBanished,
  rectCrossesWalls,
  tokenCells,
  wallsWithZones,
} from 'shared/rules';
import type { Room } from '../roomTypes';
import { tokenConditionImmunities } from '../room/effects';
import type { ConnCtx } from './context';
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

type Dir = -1 | 0 | 1;

/** Направление от источника к цели, квантованное до 8 сторон сетки. */
function pushDirection(source: Token, target: Token): { dx: Dir; dy: Dir } | null {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return null;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const sx = Math.sign(dx) as Dir;
  const sy = Math.sign(dy) as Dir;
  // Сектор ±22.5° от диагонали — диагональный шаг, иначе — по большей оси.
  const diagonal = Math.min(ax, ay) > Math.max(ax, ay) * Math.tan(Math.PI / 8);
  if (diagonal) return { dx: sx, dy: sy };
  return ax >= ay ? { dx: sx, dy: 0 } : { dx: 0, dy: sy };
}

function rectOf(token: Pick<Token, 'w' | 'h'>, x: number, y: number) {
  return { x: x - token.w / 2, y: y - token.h / 2, w: token.w, h: token.h };
}

function unionRect(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
) {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/**
 * Вынужденное перемещение (push/pull): шаги по клеткам сетки строго от/к источнику
 * (в т.ч. диагональные), стена или чужой токен на пути останавливают движение.
 * Координаты всегда остаются на узлах сетки для размера цели; подошва не входит в стены.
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
  const grid = gridOfMap(map, room.scene.grid);
  const cell = grid.size;
  let moved = 0;
  if (!force.maxSize || sizeAtMost(target.cells, force.maxSize)) {
    const steps = force.feet > 0 ? Math.max(1, Math.round(force.feet / 5)) : 0;
    const dir = pushDirection(source, target);
    if (steps > 0 && dir && cell > 0) {
      const sign = force.kind === 'pull' ? -1 : 1;
      const dx = dir.dx * sign * cell;
      const dy = dir.dy * sign * cell;
      const walls = wallsWithZones(map.walls, map.zones, grid);
      const occupied = new Set<string>();
      for (const other of map.tokens) {
        if (other.id === target.id || isBanished(other)) continue;
        for (const key of tokenCells(other, grid)) occupied.add(key);
      }
      const fitsBounds = (x: number, y: number): boolean => {
        const r = rectOf(target, x, y);
        const eps = 1e-6;
        if (map.width > 0 && (r.x < -eps || r.x + r.w > map.width + eps)) return false;
        if (map.height > 0 && (r.y < -eps || r.y + r.h > map.height + eps)) return false;
        return true;
      };
      // Исходная позиция выравнивается по узлу сетки (нечётные — центр клетки, чётные — пересечение).
      let x = snapToGrid(target.x, grid.offsetX, cell, target.cells);
      let y = snapToGrid(target.y, grid.offsetY, cell, target.cells);
      for (let i = 0; i < steps; i++) {
        const nx = x + dx;
        const ny = y + dy;
        if (!fitsBounds(nx, ny)) break;
        const nextCells = tokenCells({ x: nx, y: ny, w: target.w, h: target.h }, grid);
        if (nextCells.some((key) => occupied.has(key))) break;
        // Проверяем заметаемый прямоугольник: стена на границе старой/новой клеток
        // (или внутри угла большой подошвы) не даст «проехать сквозь» или впечататься.
        const swept = unionRect(rectOf(target, x, y), rectOf(target, nx, ny));
        const inset = 1;
        const inner = {
          x: swept.x + inset,
          y: swept.y + inset,
          w: Math.max(1, swept.w - inset * 2),
          h: Math.max(1, swept.h - inset * 2),
        };
        if (rectCrossesWalls(inner, walls, 'move')) break;
        x = nx;
        y = ny;
        moved += 1;
      }
      if (moved > 0) {
        target.x = x;
        target.y = y;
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
