import type { ZoneInstance } from '../domain/automation';
import { MAX_CHESTS_PER_MAP } from '../domain/items';
import { DEFAULT_GRID, DEFAULT_VISION, MAX_DEPLOYMENT_AREAS, MAX_LIGHT_AREAS, MAX_MAP_LIGHTS, MAX_WALL_SEGMENTS } from '../domain/scene';
import type { Chest, DeploymentArea, DeploymentSettings, FogState, GridSettings, LightArea, LightAreaKind, MapInfo, MapLight, Scene, VisionSettings, Wall, WallKind } from '../domain/scene';
import { normalizeCombatState } from './combat';
import { isRecord } from './guards';
import { normalizeToken } from './token';
import type { NormalizeEntityOptions } from './token';

/** Нормализация зоны: обязательны id/источник/область/точка/длительность. */
function normalizeZone(raw: unknown): ZoneInstance | null {
  if (!isRecord(raw)) return null;
  const origin = isRecord(raw.origin) ? raw.origin : null;
  if (
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.sourceKey !== 'string' ||
    typeof raw.sourceId !== 'string' ||
    !isRecord(raw.area) ||
    !origin ||
    !Number.isFinite(origin.x) ||
    !Number.isFinite(origin.y) ||
    !isRecord(raw.duration)
  ) {
    return null;
  }
  return {
    ...(raw as unknown as ZoneInstance),
    origin: { x: Number(origin.x), y: Number(origin.y) },
    occupants: Array.isArray(raw.occupants)
      ? (raw.occupants as unknown[]).filter((x): x is string => typeof x === 'string')
      : [],
  };
}

const WALL_KINDS: WallKind[] = ['wall', 'door', 'window'];

/** Нормализация видимости: флаги приводим к boolean, дефолт — выключено. */
export function normalizeVision(raw: unknown): VisionSettings {
  if (!isRecord(raw)) return { ...DEFAULT_VISION };
  return { los: raw.los === true, darkness: raw.darkness === true };
}

const LIGHT_AREA_KINDS: LightAreaKind[] = ['darkness', 'magical', 'obscured'];

/** Нормализация сетки: числовые поля с проверкой границ, остальное — из fallback. */
export function normalizeGrid(raw: unknown, fallback: GridSettings = DEFAULT_GRID): GridSettings {
  if (!isRecord(raw)) return { ...fallback };
  const size = Number(raw.size);
  const offsetX = Number(raw.offsetX);
  const offsetY = Number(raw.offsetY);
  const opacity = Number(raw.opacity);
  return {
    size: Number.isFinite(size) && size >= 5 && size <= 1000 ? size : fallback.size,
    offsetX: Number.isFinite(offsetX) ? offsetX : fallback.offsetX,
    offsetY: Number.isFinite(offsetY) ? offsetY : fallback.offsetY,
    opacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : fallback.opacity,
    color: typeof raw.color === 'string' ? raw.color : fallback.color,
    visible: typeof raw.visible === 'boolean' ? raw.visible : fallback.visible,
    snap: typeof raw.snap === 'boolean' ? raw.snap : fallback.snap,
  };
}

/** Нормализация областей тьмы/мглы: известные виды, положительные размеры, лимит. */
export function normalizeLightAreas(raw: unknown): LightArea[] {
  if (!Array.isArray(raw)) return [];
  const out: LightArea[] = [];
  for (const item of raw.slice(0, MAX_LIGHT_AREAS)) {
    if (!isRecord(item)) continue;
    const kind = LIGHT_AREA_KINDS.includes(item.kind as LightAreaKind) ? (item.kind as LightAreaKind) : null;
    if (!kind) continue;
    const x = Number(item.x);
    const y = Number(item.y);
    const w = Number(item.w);
    const h = Number(item.h);
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) continue;
    out.push({ id: String(item.id ?? ''), kind, x, y, w, h });
  }
  return out;
}

/** Источники света карты: валидные радиусы, цвет — только `#rrggbb`. */
export function normalizeMapLights(raw: unknown): MapLight[] {
  if (!Array.isArray(raw)) return [];
  const out: MapLight[] = [];
  for (const item of raw.slice(0, MAX_MAP_LIGHTS)) {
    if (!isRecord(item)) continue;
    const id = String(item.id ?? '');
    const x = Number(item.x);
    const y = Number(item.y);
    const bright = Number(item.bright);
    const dim = Number(item.dim);
    if (!id || ![x, y, bright, dim].every(Number.isFinite) || bright < 0 || dim < 0 || bright + dim <= 0) continue;
    const color = typeof item.color === 'string' && /^#[0-9a-f]{6}$/i.test(item.color) ? item.color.toLowerCase() : undefined;
    out.push({
      id,
      x,
      y,
      bright: Math.min(120, Math.round(bright)),
      dim: Math.min(120, Math.round(dim)),
      ...(color ? { color } : {}),
    });
  }
  return out;
}

/** Нормализация карты расстановки: флаг и прямоугольные зоны в пределах лимита. */
export function normalizeDeployment(raw: unknown): DeploymentSettings {
  if (!isRecord(raw)) return { enabled: false, areas: [] };
  const out: DeploymentArea[] = [];
  if (Array.isArray(raw.areas)) {
    for (const item of raw.areas.slice(0, MAX_DEPLOYMENT_AREAS)) {
      if (!isRecord(item)) continue;
      const id = String(item.id ?? '');
      const x = Number(item.x);
      const y = Number(item.y);
      const w = Number(item.w);
      const h = Number(item.h);
      if (!id || ![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) continue;
      out.push({ id, x, y, w, h });
    }
  }
  return { enabled: raw.enabled === true, areas: out };
}

/** Нормализация стены: числовые координаты, известный вид, лимит сегментов. */
export function normalizeWalls(raw: unknown): Wall[] {
  if (!Array.isArray(raw)) return [];
  const out: Wall[] = [];
  for (const item of raw.slice(0, MAX_WALL_SEGMENTS)) {
    if (!isRecord(item)) continue;
    const { x1, y1, x2, y2 } = item;
    if (![x1, y1, x2, y2].every((v) => Number.isFinite(v))) continue;
    const kind = WALL_KINDS.includes(item.kind as WallKind) ? (item.kind as WallKind) : 'wall';
    const door = kind === 'door';
    const pickDc = Number(item.pickDc);
    out.push({
      id: String(item.id ?? ''),
      kind,
      x1: Number(x1),
      y1: Number(y1),
      x2: Number(x2),
      y2: Number(y2),
      ...(door && item.open === true ? { open: true } : {}),
      // Дверные настройки — только у дверей (у стен/окон вырезаем).
      ...(door && item.dmOnly === true ? { dmOnly: true } : {}),
      ...(door && Number.isFinite(pickDc) && pickDc > 0 ? { pickDc: Math.min(40, Math.round(pickDc)) } : {}),
    });
  }
  return out;
}

/** Нормализация сундуков: id, координаты, настройки как у дверей, лимит на карту. */
export function normalizeChests(raw: unknown): Chest[] {
  if (!Array.isArray(raw)) return [];
  const out: Chest[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, MAX_CHESTS_PER_MAP)) {
    if (!isRecord(item)) continue;
    const id = String(item.id ?? '');
    const x = Number(item.x);
    const y = Number(item.y);
    if (!id || seen.has(id) || ![x, y].every(Number.isFinite)) continue;
    seen.add(id);
    const pickDc = Number(item.pickDc);
    out.push({
      id,
      x,
      y,
      ...(item.open === true ? { open: true } : {}),
      ...(item.dmOnly === true ? { dmOnly: true } : {}),
      ...(Number.isFinite(pickDc) && pickDc > 0 ? { pickDc: Math.min(40, Math.round(pickDc)) } : {}),
    });
  }
  return out;
}

/** Полная нормализация карты: своя сетка, туман по ней, токены и бой. */
export function normalizeMapInfo(
  raw: unknown,
  fallbackGrid: GridSettings,
  opts: NormalizeEntityOptions = {}
): MapInfo {
  const source = isRecord(raw) ? raw : {};
  // Сетка карты: своя (старые комнаты — из общей сетки сцены).
  const grid = normalizeGrid(source.grid, fallbackGrid);
  const fogSource = isRecord(source.fog) ? source.fog : null;
  // Клетки тумана всегда по сетке этой карты (старые данные могли «отстать»).
  const fog: FogState = {
    size: grid.size,
    offsetX: grid.offsetX,
    offsetY: grid.offsetY,
    hidden: fogSource && Array.isArray(fogSource.hidden) ? (fogSource.hidden as string[]) : [],
  };
  return {
    ...(source as unknown as MapInfo),
    tokens: Array.isArray(source.tokens) ? source.tokens.map((t) => normalizeToken(t, opts)) : [],
    zones: Array.isArray(source.zones)
      ? source.zones.map(normalizeZone).filter((z): z is ZoneInstance => !!z)
      : [],
    walls: normalizeWalls(source.walls),
    chests: normalizeChests(source.chests),
    vision: normalizeVision(source.vision),
    lightAreas: normalizeLightAreas(source.lightAreas),
    lights: normalizeMapLights(source.lights),
    deployment: normalizeDeployment(source.deployment),
    fog,
    grid,
    combat: normalizeCombatState(source.combat),
  };
}

/** Полная нормализация сцены: все карты через `normalizeMapInfo`, дефолтная сетка и активная карта. */
export function normalizeScene(raw: unknown, opts: NormalizeEntityOptions = {}): Scene {
  const source = isRecord(raw) ? raw : {};
  const grid = normalizeGrid(source.grid, DEFAULT_GRID);
  return {
    ...(source as unknown as Scene),
    maps: Array.isArray(source.maps) ? source.maps.map((m) => normalizeMapInfo(m, grid, opts)) : [],
    activeMapId: typeof source.activeMapId === 'string' ? source.activeMapId : null,
    grid,
  };
}
