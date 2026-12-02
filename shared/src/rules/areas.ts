import type { AreaSpec } from '../domain/actions';
import type { Wall } from '../domain/scene';
import type { Token } from '../domain/token';
import { crossesWalls, type WallCheckMode } from './walls';

/**
 * Геометрия областей (Ф7) на квадратной сетке: набор клеток шаблона и сбор
 * попавших существ. Общая для клиента (подсветка) и сервера (применение).
 */

export const FEET_PER_CELL = 5;

export interface AreaGrid {
  size: number;
  offsetX: number;
  offsetY: number;
}

export interface AreaPoint {
  x: number;
  y: number;
}

export type DistanceMetric = 'euclidean' | 'chebyshev';

/** Клетка, в которой лежит точка. EPS защищает от FP-погрешности на границах (139.9 × 9 = 1259.1). */
export function pointCell(p: AreaPoint, grid: AreaGrid): { cx: number; cy: number } {
  const eps = 1e-6;
  return {
    cx: Math.floor((p.x - grid.offsetX) / grid.size + eps),
    cy: Math.floor((p.y - grid.offsetY) / grid.size + eps),
  };
}

/** Центр клетки в мировых координатах. */
export function cellCenter(cx: number, cy: number, grid: AreaGrid): AreaPoint {
  return {
    x: grid.offsetX + (cx + 0.5) * grid.size,
    y: grid.offsetY + (cy + 0.5) * grid.size,
  };
}

export function areaCellKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

/** Расстояние между клетками (Чебышёв) — обзор, радиусы тьмы, подсветка пути. */
export function cellChebyshev(a: { cx: number; cy: number }, b: { cx: number; cy: number }): number {
  return Math.max(Math.abs(a.cx - b.cx), Math.abs(a.cy - b.cy));
}

/** Допуск по краям подошвы (px): координаты токенов хранятся с округлением до 0.1. */
const CELL_EDGE_EPS = 0.25;

/** Занимаемые токеном клетки (по ограничивающему прямоугольнику). */
export function tokenCells(token: Pick<Token, 'x' | 'y' | 'w' | 'h'>, grid: AreaGrid): string[] {
  const x0 = token.x - token.w / 2;
  const y0 = token.y - token.h / 2;
  const cx0 = Math.floor((x0 + CELL_EDGE_EPS - grid.offsetX) / grid.size);
  const cy0 = Math.floor((y0 + CELL_EDGE_EPS - grid.offsetY) / grid.size);
  const cx1 = Math.floor((x0 + token.w - CELL_EDGE_EPS - grid.offsetX) / grid.size);
  const cy1 = Math.floor((y0 + token.h - CELL_EDGE_EPS - grid.offsetY) / grid.size);
  const cells: string[] = [];
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cy = cy0; cy <= cy1; cy++) cells.push(areaCellKey(cx, cy));
  }
  return cells;
}

/** Расстояние между точками в футах по выбранной метрике. */
function feet(a: AreaPoint, b: AreaPoint, grid: AreaGrid, metric: DistanceMetric): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const px = metric === 'chebyshev' ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.hypot(dx, dy);
  return (px / grid.size) * FEET_PER_CELL;
}

/** Единичное направление от центра к `direction` (null, если направление не задано). */
export function directionUnit(direction: AreaPoint | null, center: AreaPoint): AreaPoint | null {
  if (!direction || (direction.x === center.x && direction.y === center.y)) return null;
  const dx = direction.x - center.x;
  const dy = direction.y - center.y;
  const len = Math.hypot(dx, dy);
  return { x: dx / len, y: dy / len };
}

/** Попадает ли точка в шаблон (та же геометрия, что у `areaCells`). Вершина шаблона — всегда внутри. */
function pointInShape(
  spec: AreaSpec,
  center: AreaPoint,
  dir: AreaPoint | null,
  p: AreaPoint,
  grid: AreaGrid,
  metric: DistanceMetric
): boolean {
  const vx = p.x - center.x;
  const vy = p.y - center.y;
  const distanceFeet = feet(p, center, grid, 'euclidean');

  switch (spec.shape) {
    case 'sphere':
    case 'cylinder': {
      const d = metric === 'chebyshev' ? Math.max(Math.abs(vx), Math.abs(vy)) : Math.hypot(vx, vy);
      return (d / grid.size) * FEET_PER_CELL <= spec.size + 1e-6;
    }
    case 'ring': {
      // Кольцо: стена от `inner` до внешнего `size`; внутри `inner` — свободная зона.
      const d = metric === 'chebyshev' ? Math.max(Math.abs(vx), Math.abs(vy)) : Math.hypot(vx, vy);
      const outer = (spec.size / FEET_PER_CELL) * grid.size;
      const inner = ((spec.inner ?? 0) / FEET_PER_CELL) * grid.size;
      return d <= outer + 1e-6 && d > inner + 1e-6;
    }
    case 'cube': {
      const half = (spec.size / 2 / FEET_PER_CELL) * grid.size;
      return Math.abs(vx) <= half + 1e-6 && Math.abs(vy) <= half + 1e-6;
    }
    case 'cone': {
      if (!dir) return Math.hypot(vx, vy) < 1e-6;
      const lengthPx = (spec.size / FEET_PER_CELL) * grid.size;
      const proj = vx * dir.x + vy * dir.y;
      if (proj < -1e-6 || distanceFeet > spec.size + 1e-6) return false;
      const unit = distanceFeet > 0 ? { x: vx / Math.hypot(vx, vy), y: vy / Math.hypot(vx, vy) } : dir;
      const cos = unit.x * dir.x + unit.y * dir.y;
      return cos >= Math.cos((53 / 2) * (Math.PI / 180)) - 1e-6 && proj <= lengthPx + 1e-6;
    }
    case 'line': {
      if (!dir) return Math.hypot(vx, vy) < 1e-6;
      const lengthPx = (spec.size / FEET_PER_CELL) * grid.size;
      const halfWidthPx = ((spec.width ?? 5) / 2 / FEET_PER_CELL) * grid.size;
      const proj = vx * dir.x + vy * dir.y;
      if (proj < -1e-6 || proj > lengthPx + 1e-6) return false;
      const perp = Math.abs(vx * dir.y - vy * dir.x);
      return perp <= halfWidthPx + 1e-6;
    }
  }
}

/** Точка внутри шаблона (для проверок по конкретной цели — вижн-зоны, атаки). */
export function areaContainsPoint(
  spec: AreaSpec,
  origin: AreaPoint,
  direction: AreaPoint | null,
  point: AreaPoint,
  grid: AreaGrid,
  metric: DistanceMetric = 'euclidean'
): boolean {
  const originCell = pointCell(origin, grid);
  const center = cellCenter(originCell.cx, originCell.cy, grid);
  return pointInShape(spec, center, directionUnit(direction, center), point, grid, metric);
}

/** Клетки подошвы токена для клетки-якоря (чётные размеры — от пересечения, нечётные — от центра). */
export function footprintCells(cx: number, cy: number, cells: number): string[] {
  const lo = Math.floor(cells / 2);
  const hi = cells % 2 === 0 ? cells / 2 - 1 : lo;
  const keys: string[] = [];
  for (let x = cx - lo; x <= cx + hi; x++) {
    for (let y = cy - lo; y <= cy + hi; y++) keys.push(areaCellKey(x, y));
  }
  return keys;
}

/** Пересекается ли подошва токена (якорь `cx,cy`, размер `cells`) с множеством клеток. */
export function footprintHits(cx: number, cy: number, cells: number, set: Set<string>): boolean {
  const lo = Math.floor(cells / 2);
  const hi = cells % 2 === 0 ? cells / 2 - 1 : lo;
  for (let x = cx - lo; x <= cx + hi; x++) {
    for (let y = cy - lo; y <= cy + hi; y++) {
      if (set.has(areaCellKey(x, y))) return true;
    }
  }
  return false;
}

/** Восемь направлений сетки: вперёд и боковая ось для шаблона конуса. */
const CONE_FORWARD: { x: number; y: number }[] = [
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
];

/**
 * Конус на сетке — шаблон 1-2-3 (и далее по 5 фт): в ряду `k` ровно `k`
 * клеток. Направление квантуется до ближайшего из восьми.
 *
 * Прямые направления: второй (и каждый чётный) ряд сдвигается в сторону
 * курсора — можно выбрать, какая из двух клеток ряда попадёт в конус.
 * Диагонали: сплошной треугольник с катетами по осям, без «дырок» и без
 * вылета за `size` по сеточной дистанции. Клетка вершины не входит.
 * Это табличное приближение формы, а не точная евклидова 53°-область.
 */
function coneCells(spec: AreaSpec, originCell: { cx: number; cy: number }, dir: AreaPoint): string[] {
  const octant = Math.round(Math.atan2(dir.y, dir.x) / (Math.PI / 4)) & 7;
  const forward = CONE_FORWARD[octant]!;
  const rows = Math.max(1, Math.round(spec.size / FEET_PER_CELL));
  const keys: string[] = [];
  // Диагональ: треугольник (a,b >= 1, a+b <= rows+1) вдоль двух осей.
  // Он симметричен относительно диагонали, связен и укладывается в rows клеток.
  if (octant % 2 === 1) {
    const ax = { x: Math.sign(forward.x), y: 0 };
    const ay = { x: 0, y: Math.sign(forward.y) };
    for (let a = 1; a <= rows; a++) {
      for (let b = 1; b <= rows - a + 1; b++) {
        keys.push(
          areaCellKey(
            originCell.cx + ax.x * a + ay.x * b,
            originCell.cy + ax.y * a + ay.y * b
          )
        );
      }
    }
    return keys;
  }
  // Прямое направление: боковая ось (в экранных координатах y вниз — по часовой).
  const lateral = { x: -forward.y, y: forward.x };
  // Куда курсор смещён от оси: туда и сдвигаем второй/чётные ряды.
  const side = dir.x * lateral.x + dir.y * lateral.y;
  const shift = side < 0 ? -1 : 1;
  for (let row = 1; row <= rows; row++) {
    const even = row % 2 === 0;
    const start = even ? (shift > 0 ? -row / 2 + 1 : -row / 2) : -(row - 1) / 2;
    for (let offset = start; offset < start + row; offset++) {
      const cx = originCell.cx + forward.x * row + lateral.x * offset;
      const cy = originCell.cy + forward.y * row + lateral.y * offset;
      keys.push(areaCellKey(cx, cy));
    }
  }
  return keys;
}

/**
 * Клетки, попавшие в шаблон. `origin` — точка привязки (для конуса/линии —
 * вершина), `direction` — направление для конуса/линии (мировая точка).
 */
export function areaCells(
  spec: AreaSpec,
  origin: AreaPoint,
  direction: AreaPoint | null,
  grid: AreaGrid,
  metric: DistanceMetric = 'euclidean'
): string[] {
  const originCell = pointCell(origin, grid);
  const center = cellCenter(originCell.cx, originCell.cy, grid);
  const dir = directionUnit(direction, center);
  if (spec.shape === 'cone' && dir) return coneCells(spec, originCell, dir);
  const span = Math.ceil((spec.size + (spec.width ?? 0)) / FEET_PER_CELL) + 2;
  const keys: string[] = [];

  for (let cx = originCell.cx - span; cx <= originCell.cx + span; cx++) {
    for (let cy = originCell.cy - span; cy <= originCell.cy + span; cy++) {
      if (pointInShape(spec, center, dir, cellCenter(cx, cy, grid), grid, metric)) keys.push(areaCellKey(cx, cy));
    }
  }

  // Вершина всегда часть шаблона (кроме кольца: центр — безопасная зона).
  if (spec.shape !== 'ring' && !keys.includes(areaCellKey(originCell.cx, originCell.cy))) {
    keys.push(areaCellKey(originCell.cx, originCell.cy));
  }
  return keys;
}

/** Все занятые клетки токена внутри шаблона (Hunger of Hadar: «полностью внутри»). */
export function tokenFullyInArea<S extends Pick<Token, 'x' | 'y' | 'w' | 'h'>>(
  token: S,
  spec: AreaSpec,
  origin: AreaPoint,
  direction: AreaPoint | null,
  grid: AreaGrid,
  metric: DistanceMetric = 'euclidean',
  walls?: Wall[],
  mode: WallCheckMode = 'sight'
): boolean {
  const cells = areaCellsSpread(spec, origin, direction, grid, walls ?? [], metric, mode);
  const own = tokenCells(token, grid);
  return own.length > 0 && own.every((key) => cells.has(key));
}

/**
 * Клетки шаблона c распространением: стены обрывают путь, углы огибаются.
 * `mode`: `sight` — обзор/свет (прозрачные стены Force не мешают), `action` —
 * применение заклинаний/эффектов (Force режет как обычная стена).
 */
export function areaCellsSpread(
  spec: AreaSpec,
  origin: AreaPoint,
  direction: AreaPoint | null,
  grid: AreaGrid,
  walls: Wall[],
  metric: DistanceMetric = 'euclidean',
  mode: WallCheckMode = 'sight'
): Set<string> {
  const cells = new Set(areaCells(spec, origin, direction, grid, metric));
  return walls.length > 0 ? spreadCells(cells, origin, grid, walls, mode) : cells;
}

/**
 * Клетки светящейся зоны (свет/тьма от точки): только напрямую видимые из вершины.
 * Стены дают тень — в отличие от `areaCellsSpread`, свет не огибает края стен.
 */
export function areaCellsLit(
  spec: AreaSpec,
  origin: AreaPoint,
  direction: AreaPoint | null,
  grid: AreaGrid,
  walls: Wall[],
  metric: DistanceMetric = 'euclidean'
): Set<string> {
  const cells = new Set(areaCells(spec, origin, direction, grid, metric));
  if (!walls.length) return cells;
  for (const key of cells) {
    const [cx, cy] = key.split(',').map(Number);
    if (cx === undefined || cy === undefined) continue;
    if (crossesWalls(origin, cellCenter(cx, cy, grid), walls, 'sight')) cells.delete(key);
  }
  return cells;
}

/** Существа, у которых хотя бы одна занятая клетка попала в шаблон. */
export function tokensInArea<S extends Pick<Token, 'x' | 'y' | 'w' | 'h'>>(
  tokens: S[],
  spec: AreaSpec,
  origin: AreaPoint,
  direction: AreaPoint | null,
  grid: AreaGrid,
  metric: DistanceMetric = 'euclidean',
  walls?: Wall[],
  mode: WallCheckMode = 'sight'
): S[] {
  // 5e: эффект распространяется по клеткам области и огибает углы; стена обрывает путь.
  const cells = areaCellsSpread(spec, origin, direction, grid, walls ?? [], metric, mode);
  return tokens.filter((t) => tokenCells(t, grid).some((key) => cells.has(key)));
}

/**
 * Видна ли от точки хотя бы одна клетка подошвы токена (5e: цель за укрытием
 * доступна, если виден её край; большие токены бьются через видимую клетку).
 * Проверка для действий (каст/атаки/реакции): силовое поле её не пропускает.
 */
export function tokenVisibleFrom(
  from: AreaPoint,
  token: Pick<Token, 'x' | 'y' | 'w' | 'h'>,
  walls: Wall[],
  grid: AreaGrid
): boolean {
  for (const key of tokenCells(token, grid)) {
    const [cx, cy] = key.split(',').map(Number);
    if (cx === undefined || cy === undefined) continue;
    if (!crossesWalls(from, cellCenter(cx, cy, grid), walls, 'action')) return true;
  }
  return false;
}

/**
 * Клетки области, достижимые от вершины: заливка по 8 соседям (диагональный шаг
 * нужен для диагональных конусов/линий), переход между клетками запрещён, если их
 * центры разделяет блокирующая стена (закрытая дверь) — касание угла тоже блокирует.
 * Укрытие за краем стены не спасает — эффект обходит препятствие по клеткам.
 */
export function spreadCells(
  cells: Set<string>,
  origin: AreaPoint,
  grid: AreaGrid,
  walls: Wall[],
  mode: WallCheckMode = 'sight'
): Set<string> {
  const start = pointCell(origin, grid);
  const startKey = areaCellKey(start.cx, start.cy);
  // Конус-шаблон может не включать клетку вершины (кастер не в области),
  // но заливка всё равно должна стартовать из неё и учитывать стены.
  const reached = new Set<string>();
  const queue: Array<{ cx: number; cy: number }> = [start];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!;
    const a = cellCenter(cur.cx, cur.cy, grid);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const) {
      const next = { cx: cur.cx + dx, cy: cur.cy + dy };
      const key = areaCellKey(next.cx, next.cy);
      if (!cells.has(key) || reached.has(key)) continue;
      if (crossesWalls(a, cellCenter(next.cx, next.cy, grid), walls, mode)) continue;
      reached.add(key);
      queue.push(next);
    }
  }
  if (cells.has(startKey)) reached.add(startKey);
  return reached;
}
