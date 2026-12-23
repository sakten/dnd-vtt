import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Stage, Layer } from 'react-konva';
import Konva from 'konva';
import type { AttackSource, Chest, Wall, ZoneInstance } from 'shared/domain';
import { snapToGrid } from 'shared/domain';
import {
  altitudeDiffers,
  areaCellKey,
  areaCells,
  attackRange,
  cellNearTargetFeet,
  inChestReach,
  collectAttackSources,
  creatureTargetIssue,
  distanceWithAltitude,
  gridDistanceFeet,
  hostileTokens,
  isBanished,
  isHigh,
  isSurrounded,
  isThinWallSpell,
  lightLevelAt,
  metamagicRangeFeet,
  modifiedValue,
  pointCell,
  reachableCells,
  seesInvisible,
  seesHidden,
  segmentRectDistance,
  effectiveAbilities,
  effectiveTokenAbilities,
  shadowBladeEffectIdOf,
  sightContextOf,
  sourcesMode,
  spreadCells,
  teleportCellsNearTargets,
  tokenCells,
  tokensCrossingSegments,
  unseenBetween,
  visibleCells,
  wallPushPlan,
  wallsWithZones,
  weaponHasProperty,
  zoneVisionKind,
  zoneTargetId,
  zoneWallSegments,
} from 'shared/rules';
import { useGameStore } from '../store/useGameStore';
import { useActiveMap } from '../store/hooks';
import { activeGridOf, activeMapOf, tokenById } from '../store/selectors';
import { t } from '../i18n';
import { useVisionViewers } from '../lib/useVision';
import { canControlWith, useIsDm } from '../lib/control';
import { newId } from '../lib/id';
import { fogRects as buildFogRects, type WorldPoint } from '../lib/fog';
import { useMapCamera } from '../lib/useMapCamera';
import { usePanKeys } from '../lib/usePanKeys';
import { useInvisibilityView, useBanishView, visionHiddenTokens } from '../lib/visibility';
import { useFogBrush } from '../lib/useFogBrush';
import { useAreaBrush } from '../lib/useAreaBrush';
import { useDeploymentBrush } from '../lib/useDeploymentBrush';
import { deploymentPendingOf } from '../lib/deployment';
import { useTokenDrop } from '../lib/useTokenDrop';
import { attackEntryOf, attackRangeTypeOf } from '../lib/tableAttacks';
import { distToSegment } from '../lib/wallGeometry';
import GridLayer from './GridLayer';
import ZoneLayer from './ZoneLayer';
import LightLayer from './LightLayer';
import { useMapLight } from '../lib/light';
import ConditionsOverlay from './ConditionsOverlay';
import AttackPreview, { type AttackPreviewData } from './AttackPreview';
import TokenNameHint from './TokenNameHint';
import { useSpellByKey } from '../lib/useSpells';
import MapSprite from './table/MapSprite';
import ObjectsLayer from './table/ObjectsLayer';
import AimLayer from './table/AimLayer';
import ZoneTargetLayer from './table/ZoneTargetLayer';
import TokenLayer from './table/TokenLayer';
import DrawLayer from './table/DrawLayer';
import VeilLayer from './table/VeilLayer';
import { buildFxMask, type FxMask } from './spellFx/mask';

const SpellFxOverlay = lazy(() => import('./spellFx/SpellFxOverlay'));

export default function TableTop() {
  const containerRef = useRef<HTMLDivElement>(null);
  /** Слой токенов (вместе с прицелом): e2e помечает его канвас, чтобы не зависеть от порядка слоёв. */
  const tokenLayerRef = useRef<Konva.Layer>(null);
  useEffect(() => {
    let raf = 0;
    let tries = 0;
    // Канвас слоя появляется не мгновенно: помечаем его кадром-позже (e2e ищет по `data-vtt-layer`).
    const mark = () => {
      const canvas = tokenLayerRef.current?.getCanvas()._canvas;
      if (canvas) {
        canvas.dataset.vttLayer = 'tokens';
        return;
      }
      if (tries++ < 120) raf = requestAnimationFrame(mark);
    };
    mark();
    return () => cancelAnimationFrame(raf);
  }, []);
  const { size, toWorld, handleWheel, handleStageDrag } = useMapCamera(containerRef);
  const { onDragOver, onDrop } = useTokenDrop(containerRef);
  usePanKeys();

  const [wallCursor, setWallCursor] = useState<{ x: number; y: number } | null>(null);
  const [attackCursor, setAttackCursor] = useState<WorldPoint | null>(null);
  const [doorHover, setDoorHover] = useState<{ id: string; state: 'open' | 'blocked' } | null>(null);
  const wallPressRef = useRef<{ x: number; y: number } | null>(null);

  const view = useGameStore((s) => s.view);
  const grid = useGameStore(activeGridOf);
  const setSelected = useGameStore((s) => s.setSelected);
  const isDm = useIsDm();
  const interaction = useGameStore((s) => s.interaction);
  const cancelInteraction = useGameStore((s) => s.cancelInteraction);
  const resolveTargeting = useGameStore((s) => s.resolveTargeting);
  const promptOffer = useGameStore((s) => s.promptOffer);
  const respondPrompt = useGameStore((s) => s.respondPrompt);
  const leapOffer = promptOffer?.kind === 'leap' && promptOffer.active ? promptOffer : null;
  const hoverTokenId = useGameStore((s) => s.hoverTokenId);
  const optionalRules = useGameStore((s) => s.optionalRules);
  const fogMode = useGameStore((s) => s.fogMode);
  const wallsMode = useGameStore((s) => s.wallsMode);
  const setWallsMode = useGameStore((s) => s.setWallsMode);
  const wallStart = wallsMode.start;
  const updateWalls = useGameStore((s) => s.updateWalls);
  const lightMode = useGameStore((s) => s.lightMode);
  const chestPlace = useGameStore((s) => s.chestPlace);
  const setChestPlace = useGameStore((s) => s.setChestPlace);
  const addChest = useGameStore((s) => s.addChest);
  const drawMode = useGameStore((s) => s.drawMode);
  const deploymentMode = useGameStore((s) => s.deploymentMode);
  const updateAreas = useGameStore((s) => s.updateAreas);
  const updateLights = useGameStore((s) => s.updateLights);
  const dragGhost = useGameStore((s) => s.dragGhost);
  const dragPath = useGameStore((s) => s.dragPath);
  const wallCandidates = useGameStore((s) => s.wallCandidates);
  const aimToCursor = useGameStore((s) => s.aimToCursor);
  const confirmAim = useGameStore((s) => s.confirmAim);
  const placeScatterPoint = useGameStore((s) => s.placeScatterPoint);
  const aim = interaction?.mode === 'aim' ? interaction.aim : null;
  // Подсказка при действии зоны: пунктирный радиус от якоря (перемещение/удар).
  const aimRangeCircle = useMemo(() => {
    if (!aim?.anchor || !aim.rangeFeet) return null;
    return { x: aim.anchor.x, y: aim.anchor.y, radius: (aim.rangeFeet / 5) * (grid.size || 50) };
  }, [aim, grid.size]);
  const targeting = interaction?.mode === 'target' ? interaction.target : null;
  const multiTarget = interaction?.mode === 'multi' ? interaction.multi : null;
  const scatter = interaction?.mode === 'scatter' ? interaction.scatter : null;
  const activeMap = useActiveMap();
  const leapTargets = useMemo(() => {
    if (!leapOffer || !activeMap) return [];
    const ids = new Set(leapOffer.candidates.map((candidate) => candidate.id));
    return activeMap.tokens.filter((token) => ids.has(token.id));
  }, [leapOffer, activeMap]);
  const sheet = useGameStore((s) => s.sheet);
  const currentCharacterId = useGameStore((s) => s.currentCharacterId);
  const hiddenSet = useMemo(() => new Set(activeMap?.fog.hidden ?? []), [activeMap?.fog.hidden]);
  // Невидимость: скрытие от чужих и «?» вместо иконок в трекере инициативы.
  const invisibility = useInvisibilityView();
  // Изгнанные (Banishment): не-DM не видят токен вовсе, DM — призраком.
  const banished = useBanishView();

  const fogBrush = useFogBrush(activeMap);
  const areaBrush = useAreaBrush(activeMap);
  const deploymentBrush = useDeploymentBrush(activeMap);
  const rectPreview = fogBrush.rectPreview ?? areaBrush.rectPreview ?? deploymentBrush.rectPreview;
  const deploymentPending = useGameStore(deploymentPendingOf);
  const deploymentAreas = activeMap?.deployment?.areas ?? [];

  // Границы расчёта вижна: вьюпорт ∩ карта, с запасом 2 клетки и квантованием по 2 клетки.
  const cellBounds = useMemo(() => {
    const map = activeMap;
    if (!map || size.w === 0) return null;
    const cell = map.fog.size || 50;
    const quant = (v: number) => Math.floor(v / 2) * 2;
    const left = (-view.x / view.scale - map.fog.offsetX) / cell - 2;
    const top = (-view.y / view.scale - map.fog.offsetY) / cell - 2;
    const right = ((size.w - view.x) / view.scale - map.fog.offsetX) / cell + 2;
    const bottom = ((size.h - view.y) / view.scale - map.fog.offsetY) / cell + 2;
    return { cx0: quant(left), cy0: quant(top), cx1: quant(right), cy1: quant(bottom) };
  }, [activeMap, view, size]);
  const viewers = useVisionViewers();

  useEffect(() => {
    if (!wallsMode.active) {
      setWallCursor(null);
    }
  }, [wallsMode.active]);

  useEffect(() => {
    if (!targeting) setAttackCursor(null);
  }, [targeting]);

  // id активной записи инициативы, которой управляет текущий пользователь (для подсветки хода).
  const activeControlId = useGameStore((s) => {
    const map = activeMapOf(s);
    if (!map || !map.combat.active || map.combat.currentIndex < 0) return null;
    const entry = map.combat.entries[map.combat.currentIndex];
    if (!entry?.tokenId) return null;
    const token = tokenById(map, entry.tokenId);
    if (!token || !canControlWith(s, token)) return null;
    return entry.id;
  });

  const movementCells = useMemo(() => {
    if (!activeMap || !activeControlId) return [];
    const combat = activeMap.combat;
    const entry = combat.entries.find((e) => e.id === activeControlId);
    const token = entry?.tokenId ? tokenById(activeMap, entry.tokenId) : undefined;
    const turn = combat.turns[activeControlId];
    if (!entry || !token || !turn) return [];
    const remaining = Math.max(0, turn.movementMax - turn.movementUsed);
    const size = grid.size || 50;
    const vc = pointCell({ x: token.x, y: token.y }, { size, offsetX: grid.offsetX, offsetY: grid.offsetY });
    const maxCx = Math.ceil(activeMap.width / size);
    const maxCy = Math.ceil(activeMap.height / size);
    const cells: { x: number; y: number; size: number }[] = [];
    for (const { cx: gx, cy: gy } of reachableCells(vc.cx, vc.cy, remaining, turn.diagonalsUsed)) {
      if (gx < 0 || gy < 0 || gx >= maxCx || gy >= maxCy) continue;
      if (!isDm && hiddenSet.has(areaCellKey(gx, gy))) continue;
      cells.push({ x: grid.offsetX + gx * size, y: grid.offsetY + gy * size, size });
    }
    return cells;
  }, [activeMap, activeControlId, grid, isDm, hiddenSet]);

  const aimCells = useMemo(() => {
    if (!aim || !aim.origin) return [];
    // Тонкая стена (Wall of Ice): предпросмотр — плита по границе клеток (`aimWallSegments`), не клетки.
    if (aim.spellKey && isThinWallSpell(aim.spellKey)) return [];
    const size = grid.size || 50;
    const g = { size, offsetX: grid.offsetX, offsetY: grid.offsetY };
    // Призыв: клетка выбирается как место токена — подсвечиваем ровно её.
    if (aim.summon) {
      const cell = pointCell(aim.origin, g);
      const cx = cell.cx;
      const cy = cell.cy;
      const maxCx = Math.ceil((activeMap?.width ?? 0) / size);
      const maxCy = Math.ceil((activeMap?.height ?? 0) / size);
      if (cx < 0 || cy < 0) return [];
      if (activeMap && (cx >= maxCx || cy >= maxCy)) return [];
      return [{ x: g.offsetX + cx * size, y: g.offsetY + cy * size, size }];
    }
    const keys = new Set(areaCells(aim.spec, aim.origin, aim.direction, g));
    // Предпросмотр с распространением: эффект огибает углы, сплошная стена обрывает путь.
    const spread =
      activeMap && activeMap.walls.length > 0 ? spreadCells(keys, aim.origin, g, activeMap.walls) : keys;
    const maxCx = Math.ceil((activeMap?.width ?? 0) / size);
    const maxCy = Math.ceil((activeMap?.height ?? 0) / size);
    const out: { x: number; y: number; size: number }[] = [];
    for (const key of spread) {
      const [cx, cy] = key.split(',').map(Number);
      if (cx === undefined || cy === undefined || cx < 0 || cy < 0) continue;
      if (activeMap && (cx >= maxCx || cy >= maxCy)) continue;
      if (!isDm && hiddenSet.has(key)) continue;
      out.push({ x: g.offsetX + cx * size, y: g.offsetY + cy * size, size });
    }
    return out;
  }, [aim, grid, activeMap, isDm, hiddenSet]);

  // Предпросмотр тонкой стены: цепочка панелей или сегменты по границам клеток (совпадает с сервером).
  const aimWallSegments = useMemo(() => {
    if (aim?.chain) {
      const path = aim.wallPath ?? [];
      const segments: { a: { x: number; y: number }; b: { x: number; y: number } }[] = [];
      for (let i = 1; i < path.length; i++) segments.push({ a: path[i - 1]!, b: path[i]! });
      if (path.length && aim.direction) segments.push({ a: path[path.length - 1]!, b: aim.direction });
      return segments;
    }
    if (!aim?.origin || !aim.spellKey || !isThinWallSpell(aim.spellKey)) return [];
    const size = grid.size || 50;
    return zoneWallSegments(
      { area: aim.spec, origin: aim.origin, direction: aim.direction },
      { size, offsetX: grid.offsetX, offsetY: grid.offsetY }
    );
  }, [aim, grid.size, grid.offsetX, grid.offsetY]);

  // Превью выталкивания: куда уйдут существа, которых режет стена — поставленные панели
  // и панель под курсором (клик её поставит). Рисуется поверх токенов (VeilLayer).
  const wallPushGhosts = useMemo(() => {
    if (!aim?.chain || !activeMap) return [];
    const path = aim.wallPath ?? [];
    if (!path.length) return [];
    const size = grid.size || 50;
    const area = { size, offsetX: grid.offsetX, offsetY: grid.offsetY };
    const segments = zoneWallSegments({ area: aim.spec, origin: path[0]!, direction: null, wallPath: path }, area);
    if (aim.direction) segments.push({ a: path[path.length - 1]!, b: aim.direction, section: segments.length });
    if (!segments.length) return [];
    const tokens = activeMap.tokens.filter((t) => !isBanished(t));
    const cut = tokensCrossingSegments(tokens, segments);
    if (!cut.length) return [];
    const bounds =
      activeMap.width > 0 && activeMap.height > 0
        ? { cols: Math.ceil(activeMap.width / size), rows: Math.ceil(activeMap.height / size) }
        : null;
    const moves = wallPushPlan({
      segments,
      tokens,
      cut,
      grid: area,
      bounds,
      walls: wallsWithZones(activeMap.walls ?? [], activeMap.zones, area),
      side: aim.pushSide,
      caster: tokenById(activeMap, aim.tokenId) ?? null,
    });
    return moves.map((move) => {
      const token = tokens.find((t) => t.id === move.tokenId);
      return { x: move.x, y: move.y, w: token?.w ?? size, h: token?.h ?? size };
    });
  }, [aim, activeMap, grid.size, grid.offsetX, grid.offsetY]);

  const multiTargetTokens = useMemo(() => {
    if (!multiTarget || !activeMap) return [];
    return multiTarget.targets
      .map((id) => tokenById(activeMap, id))
      .filter((t): t is NonNullable<typeof t> => !!t);
  }, [multiTarget, activeMap]);

  // Scatter: выбранные цели подсвечиваются номерами, поставленные точки — пинами.
  const scatterTokens = useMemo(() => {
    if (!scatter || !activeMap) return [];
    return scatter.targets
      .map((id) => tokenById(activeMap, id))
      .filter((t): t is NonNullable<typeof t> => !!t);
  }, [scatter, activeMap]);
  const scatterPins = useMemo(
    () => (scatter ? scatter.placements.map((p) => ({ x: p.x, y: p.y })) : []),
    [scatter]
  );

  const spellByKey = useSpellByKey();
  // Свет заклинаний: общий с вуалью — учитывается и в предпросмотре атаки (невидимость).
  const lightMap = useMapLight();
  const measure = useMemo(() => {
    if (!activeMap || !targeting || !hoverTokenId) return null;
    const from = targeting.tokenId ? tokenById(activeMap, targeting.tokenId) : null;
    const to = tokenById(activeMap, hoverTokenId);
    if (!from || !to || from.id === to.id) return null;
    const size = grid.size || 50;
    const feet = distanceWithAltitude(gridDistanceFeet(from, to, size), from, to);
    const attack = attackEntryOf(targeting, from, sheet, currentCharacterId);
    const spell = targeting.kind === 'spell' ? spellByKey.get(targeting.spellKey) : undefined;
    const rangeType = attackRangeTypeOf(targeting, from, sheet, currentCharacterId) ?? spell?.spellAttack ?? null;
    if (!rangeType) return { from, to, feet, attackMode: undefined, advantage: [], disadvantage: [] };
    // Те же входы, что у серверного броска: один сборщик — один результат.
    const abilities =
      from.libraryItemId && from.libraryItemId === currentCharacterId && sheet
        ? effectiveAbilities(sheet)
        : effectiveTokenAbilities(from, useGameStore.getState().customItems);
    const adjacentEnemy = activeMap.tokens.some(
      (t) =>
        t.id !== from.id &&
        t.visible !== false &&
        !isBanished(t) &&
        hostileTokens(from, t) &&
        distanceWithAltitude(gridDistanceFeet(from, t, size), from, t) <= 5
    );
    const range = attack
      ? attackRange(attack, feet, adjacentEnemy, modifiedValue(0, from.effects, 'reach'), altitudeDiffers(from, to))
      : null;
    const sight = {
      ...sightContextOf(activeMap, { size, offsetX: grid.offsetX, offsetY: grid.offsetY }),
      light: lightMap,
    };
    const unseen = unseenBetween(from, to, from.senses, to.senses, sight);
    const heavy =
      !!attack && weaponHasProperty(attack, 'H') && !!abilities
        ? (rangeType === 'ranged' ? abilities.dex : abilities.str) < 13
        : false;
    const explicit = 'advantage' in targeting ? targeting.advantage : undefined;
    const surrounded =
      optionalRules.surrounded &&
      feet <= 5 &&
      hostileTokens(from, to) &&
      isSurrounded({
        target: to,
        tokens: activeMap.tokens,
        grid: { size, offsetX: grid.offsetX, offsetY: grid.offsetY },
        walls: activeMap.walls,
        bounds: { width: activeMap.width, height: activeMap.height },
      });
    const sources = collectAttackSources({
      explicit,
      attackerConditions: from.conditions,
      targetConditions: to.conditions,
      rangeType,
      forcedDisadvantage: range?.disadvantage,
      forcedDisadvantageCode: range?.disadvantageCode,
      heavy,
      attackerHigh: isHigh(from),
      targetHigh: isHigh(to),
      unseenTarget: unseen.unseenTarget,
      unseenAttacker: unseen.unseenAttacker,
      surrounded,
      // Shadow Blade: цель в сумерках/темноте — преимущество клинка тени.
      dusk: !!attack && !!shadowBladeEffectIdOf(attack) && lightLevelAt(sight, { x: to.x, y: to.y }) !== 'bright',
      attackerSeesInvisible: seesInvisible(from.effects),
      targetSeesInvisible: seesInvisible(to.effects),
      attackerSeesHidden: seesHidden(from, feet),
      targetSeesHidden: seesHidden(to, feet),
      attackerEffects: from.effects,
      targetEffects: to.effects,
      effectContext: {
        rangeType,
        attackType: rangeType === 'melee' || rangeType === 'ranged' ? rangeType : undefined,
        weapon: !!attack,
        // Тип цели для модификаторов с filter.targetTypes (как creatureTypeOf на сервере).
        targetType: to.shape
          ? 'beast'
          : to.statblock?.creatureType ??
            (to.character || to.libraryItemId === currentCharacterId ? 'humanoid' : undefined),
        // Эффекты «против этой цели» (Vex): преимущество следующей атаки.
        targetId: to.id,
        // Отвлекающий удар: преимущество только от атак не-источника.
        attackerId: from.id,
      },
      abilities,
    });
    return {
      from,
      to,
      feet,
      attackMode: sourcesMode(sources) ?? null,
      advantage: sources.filter((s) => s.side === 'advantage'),
      disadvantage: sources.filter((s) => s.side === 'disadvantage'),
    };
  }, [activeMap, targeting, hoverTokenId, grid.size, grid.offsetX, grid.offsetY, sheet, currentCharacterId, spellByKey, optionalRules, lightMap]);

  const attackPreview = useMemo<AttackPreviewData | null>(() => {
    if (!measure || (!measure.advantage.length && !measure.disadvantage.length)) return null;
    const { to } = measure;
    return {
      x: view.x + (to.x + to.w / 2) * view.scale + 10,
      y: view.y + (to.y - to.h / 2) * view.scale - 10,
      mode: measure.attackMode ?? null,
      advantage: measure.advantage as AttackSource[],
      disadvantage: measure.disadvantage as AttackSource[],
    };
  }, [measure, view.x, view.y, view.scale]);

  const fog = activeMap?.fog;
  const fogRects = useMemo(() => (fog ? buildFogRects(fog) : []), [fog]);

  // Вуаль зависит от стен/тьмы/областей/зон/размера карты и зрителей — не от любых
  // патчей токенов (HP, состояния, имя), иначе пересчёт на каждое изменение.
  const veilActive = !!activeMap;
  const veilWalls = activeMap?.walls;
  const veilVision = activeMap?.vision;
  const veilAreas = activeMap?.lightAreas;
  const veilZones = activeMap?.zones;
  const veilWidth = activeMap?.width ?? 0;
  const veilHeight = activeMap?.height ?? 0;
  const visionView = useMemo(() => {
    if (!veilActive || isDm || deploymentPending) return null;
    const cell = grid.size || 50;
    const gridSpec = { size: cell, offsetX: grid.offsetX, offsetY: grid.offsetY };
    const compute = (zones: typeof veilZones, bounds = cellBounds) =>
      visibleCells({
        ...sightContextOf(
          { walls: veilWalls ?? [], vision: veilVision!, lightAreas: veilAreas ?? [], zones: zones ?? [] },
          gridSpec
        ),
        width: veilWidth,
        height: veilHeight,
        bounds,
        viewers: viewers ?? [],
        fogSight: optionalRules.fogSight,
        light: lightMap,
      });
    const base = compute(veilZones);
    if (base === null) return null;
    // Для разметки самой вижн-зоны её собственная тьма/мгла не должна скрывать её клетки.
    // Считаем по bbox зоны, а не по всему вьюпорту — цена пропорциональна площади зоны.
    const zoneBounds = (zone: ZoneInstance) => {
      let cx0 = Infinity;
      let cy0 = Infinity;
      let cx1 = -Infinity;
      let cy1 = -Infinity;
      for (const key of areaCells(zone.area, zone.origin, zone.direction ?? null, gridSpec)) {
        const [cx, cy] = key.split(',').map(Number);
        cx0 = Math.min(cx0, cx ?? 0);
        cy0 = Math.min(cy0, cy ?? 0);
        cx1 = Math.max(cx1, cx ?? 0);
        cy1 = Math.max(cy1, cy ?? 0);
      }
      return Number.isFinite(cx0) ? { cx0, cy0, cx1, cy1 } : undefined;
    };
    const byZone = new Map<string, Set<string>>();
    for (const zone of veilZones ?? []) {
      if (zoneVisionKind(zone) === null) continue;
      const bounds = zoneBounds(zone);
      if (!bounds) continue;
      const set = compute(
        (veilZones ?? []).filter((z) => z.id !== zone.id),
        bounds
      );
      if (set) byZone.set(zone.id, set);
    }
    const cols = Math.ceil(veilWidth / cell);
    const rows = Math.ceil(veilHeight / cell);
    const cx0 = Math.max(0, cellBounds?.cx0 ?? 0);
    const cy0 = Math.max(0, cellBounds?.cy0 ?? 0);
    const cx1 = Math.min(cols - 1, cellBounds?.cx1 ?? cols - 1);
    const cy1 = Math.min(rows - 1, cellBounds?.cy1 ?? rows - 1);
    const rects: { x: number; y: number; size: number }[] = [];
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const key = areaCellKey(cx, cy);
        if (base.has(key) || hiddenSet.has(key)) continue;
        rects.push({
          x: grid.offsetX + cx * cell,
          y: grid.offsetY + cy * cell,
          size: cell,
        });
      }
    }
    return { rects, base, byZone };
  }, [
    veilActive,
    veilWalls,
    veilVision,
    veilAreas,
    veilZones,
    veilWidth,
    veilHeight,
    isDm,
    deploymentPending,
    hiddenSet,
    viewers,
    cellBounds,
    grid,
    lightMap,
    optionalRules.fogSight,
  ]);

  // Токены вне видимых клеток (тьма/стены): игрок не должен наводить на них курсор
  // и узнавать имя — они не рисуются, пока не попадут в обзор.
  const visionHidden = useMemo(() => {
    if (!visionView || !activeMap) return new Set<string>();
    return visionHiddenTokens(activeMap.tokens, visionView.base, {
      size: grid.size || 50,
      offsetX: grid.offsetX,
      offsetY: grid.offsetY,
    });
  }, [visionView, activeMap, grid.size, grid.offsetX, grid.offsetY]);

  // Мульти-цель: подсветка существ, которых можно выбрать (дистанция, стены, туман, обзор).
  const eligibleTargets = useMemo(() => {
    if (!multiTarget || !activeMap) return [];
    const caster = tokenById(activeMap, multiTarget.tokenId);
    const spell = multiTarget.spellKey ? spellByKey.get(multiTarget.spellKey) : undefined;
    const rangeFeet = spell ? metamagicRangeFeet(spell, undefined, multiTarget.metamagic?.key) : null;
    if (!caster || rangeFeet === null) return [];
    const g = { size: grid.size || 50, offsetX: grid.offsetX, offsetY: grid.offsetY };
    return activeMap.tokens.filter((t) => {
      if (t.id === caster.id || isBanished(t) || invisibility.hidden.has(t.id)) return false;
      const cells = tokenCells(t, g);
      if (!isDm && cells.some((key) => hiddenSet.has(key))) return false;
      if (visionView && !cells.some((key) => visionView.base.has(key))) return false;
      return creatureTargetIssue(caster, t, activeMap.walls, g, rangeFeet) === undefined;
    });
  }, [multiTarget, activeMap, spellByKey, grid, isDm, hiddenSet, visionView, invisibility.hidden]);

  // Spiritual Weapon: цель — в 5 фт от выбранной точки силы (каст и удар зоной).
  const targetEligible = useMemo(() => {
    if (!activeMap || targeting?.kind !== 'action' || !targeting.origin || !targeting.nearFeet) return [];
    const origin = targeting.origin;
    const nearFeet = targeting.nearFeet;
    const g = { size: grid.size || 50, offsetX: grid.offsetX, offsetY: grid.offsetY };
    const cell = pointCell(origin, g);
    return activeMap.tokens.filter((t) => {
      if (t.id === targeting.tokenId || isBanished(t) || invisibility.hidden.has(t.id)) return false;
      const cells = tokenCells(t, g);
      if (!isDm && cells.some((key) => hiddenSet.has(key))) return false;
      if (visionView && !cells.some((key) => visionView.base.has(key))) return false;
      return cellNearTargetFeet(cell.cx, cell.cy, t, g) <= nearFeet;
    });
  }, [targeting, activeMap, grid, isDm, hiddenSet, visionView, invisibility.hidden]);

  // Клетки-кандидаты: Steel Wind Strike (телепорт рядом с целями) и Telekinesis (перенос цели).
  const teleportCells = useMemo(() => {
    if (!activeMap) return [];
    const g = { size: grid.size || 50, offsetX: grid.offsetX, offsetY: grid.offsetY };
    let keys: string[] | null = null;
    if (aim?.nearTargets && aim.nearFeet && aim.targetIds?.length) {
      const targets = aim.targetIds.map((id) => tokenById(activeMap, id)).filter((t) => !!t);
      keys = teleportCellsNearTargets(targets, activeMap.tokens, g, activeMap.walls, aim.nearFeet, aim.tokenId);
    } else if (scatter?.kind === 'telekinesis' && scatter.phase === 'places' && scatter.destFeet) {
      const currentId = scatter.targets[scatter.placements.length];
      const target = currentId ? tokenById(activeMap, currentId) : null;
      if (target) {
        keys = teleportCellsNearTargets([target], activeMap.tokens, g, activeMap.walls, scatter.destFeet, target.id);
      }
    } else if (scatter?.kind === 'catSpring' && scatter.phase === 'places') {
      const caster = tokenById(activeMap, scatter.tokenId);
      if (caster) {
        keys = teleportCellsNearTargets(
          [caster],
          activeMap.tokens,
          g,
          activeMap.walls,
          scatter.destFeet ?? 10,
          caster.id
        );
      }
    }
    if (!keys) return [];
    const bounded = activeMap.width > 0 && activeMap.height > 0;
    const maxCx = Math.ceil(activeMap.width / g.size);
    const maxCy = Math.ceil(activeMap.height / g.size);
    const out: { x: number; y: number; size: number }[] = [];
    for (const key of keys) {
      const [cx, cy] = key.split(',').map(Number);
      if (cx === undefined || cy === undefined || cx < 0 || cy < 0) continue;
      if (bounded && (cx >= maxCx || cy >= maxCy)) continue;
      if (!isDm && hiddenSet.has(key)) continue;
      out.push({ x: g.offsetX + cx * g.size, y: g.offsetY + cy * g.size, size: g.size });
    }
    return out;
  }, [aim, scatter, activeMap, grid, isDm, hiddenSet]);

  // Маска для оверлея эффектов: игрок видит анимацию только в видимых клетках (DM — везде).
  const fxMask = useMemo<FxMask | null>(() => {
    if (!visionView || !activeMap) return null;
    const cell = grid.size || 50;
    const cols = Math.ceil(activeMap.width / cell);
    const rows = Math.ceil(activeMap.height / cell);
    const blocked: string[] = [];
    for (const r of visionView.rects) {
      blocked.push(`${Math.round((r.x - grid.offsetX) / cell)},${Math.round((r.y - grid.offsetY) / cell)}`);
    }
    for (const key of hiddenSet) blocked.push(key);
    return buildFxMask({ cell, offsetX: grid.offsetX, offsetY: grid.offsetY, cols, rows, blocked });
  }, [visionView, hiddenSet, grid, activeMap]);

  const snapWall = (p: { x: number; y: number }) => ({
    x: snapToGrid(p.x, grid.offsetX, grid.size, 0),
    y: snapToGrid(p.y, grid.offsetY, grid.size, 0),
  });

  /** Поставить источник света в центр клетки (режим `lightMode.place`). */
  const placeLight = (world: { x: number; y: number }) => {
    if (!activeMap || !lightMode.place) return;
    const cell = grid.size || 50;
    const p = {
      x: snapToGrid(world.x, grid.offsetX, cell, 1),
      y: snapToGrid(world.y, grid.offsetY, cell, 1),
    };
    updateLights(activeMap.id, [
      ...(activeMap.lights ?? []),
      {
        id: newId(),
        x: p.x,
        y: p.y,
        bright: lightMode.place.bright,
        dim: lightMode.place.dim,
        color: lightMode.place.color,
      },
    ]);
  };

  const handleMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    // В режиме рисования ввод перехватывает DrawLayer (пока не идёт прицеливание).
    if (drawMode.active && !interaction) return;
    // Выбор цели отскока идёт кликом по токену, карта не должна реагировать.
    if (leapOffer) return;
    if (deploymentMode.draw) {
      if (!isDm) return;
      e.evt.preventDefault();
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      if (stage && pointer) deploymentBrush.begin(toWorld(stage, pointer));
      return;
    }
    if (wallsMode.active) {
      // Запоминаем точку нажатия левой кнопкой: короткий клик ставит узел, драг — панорамирует карту.
      const pointer = e.evt.button === 0 ? e.target.getStage()?.getPointerPosition() : null;
      wallPressRef.current = pointer ? { x: pointer.x, y: pointer.y } : null;
      return;
    }
    if (lightMode.active) {
      if (!isDm) return;
      e.evt.preventDefault();
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      if (!stage || !pointer) return;
      // Режим размещения источников: клик ставит свет (в т.ч. поверх токена), прямоугольник не тянем.
      if (lightMode.place) {
        if (e.evt.button !== 0) return;
        placeLight(toWorld(stage, pointer));
        return;
      }
      areaBrush.begin(toWorld(stage, pointer));
      return;
    }
    if (!fogMode.active) {
      if (aim || targeting) return;
      if (e.target === e.target.getStage()) {
        setSelected(null);
      }
      return;
    }
    e.evt.preventDefault();
    const stage = e.target.getStage();
    const pointer = stage?.getPointerPosition();
    if (!stage || !pointer) return;
    fogBrush.begin(toWorld(stage, pointer));
  };

  const handleMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (drawMode.active && !interaction) return;
    if (deploymentMode.draw) {
      if (!deploymentBrush.rectPreview) return;
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      if (stage && pointer) deploymentBrush.move(toWorld(stage, pointer));
      return;
    }
    if (wallsMode.active) {
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      if (stage && pointer) setWallCursor(snapWall(toWorld(stage, pointer)));
      return;
    }
    if (lightMode.active) {
      if (lightMode.place || !areaBrush.rectPreview) return;
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      if (!stage || !pointer) return;
      areaBrush.move(toWorld(stage, pointer));
      return;
    }
    if (aim) {
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      if (stage && pointer) aimToCursor(toWorld(stage, pointer));
      return;
    }
    if (targeting) {
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      if (stage && pointer) setAttackCursor(toWorld(stage, pointer));
      return;
    }
    // Игрок: курсор-замочек над дверью (открытый — можно, закрытый — только DM).
    if (!isDm) {
      if (deploymentPending) {
        setDoorHover(null);
        return;
      }
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      if (!stage || !pointer) return;
      const door = doorAt(toWorld(stage, pointer));
      if (!door) setDoorHover(null);
      else {
        const state: 'open' | 'blocked' = !door.dmOnly && playerDoorReach(door) ? 'open' : 'blocked';
        setDoorHover({ id: door.id, state });
      }
      return;
    }
    if (!fogMode.active) return;
    const stage = e.target.getStage();
    const pointer = stage?.getPointerPosition();
    if (!stage || !pointer) return;
    fogBrush.move(toWorld(stage, pointer));
  };

  const handleMouseUp = () => {
    if (drawMode.active && !interaction) return;
    if (deploymentMode.draw) {
      deploymentBrush.end();
      return;
    }
    if (lightMode.active) {
      if (!lightMode.place) areaBrush.end();
      return;
    }
    if (!fogMode.active) return;
    fogBrush.end();
  };

  /** Дверь под курсором (в пределах 10px экранных). */
  const doorAt = (world: { x: number; y: number }): Wall | null =>
    activeMap?.walls.find((w) => w.kind === 'door' && distToSegment(world, w) <= 10 / view.scale) ?? null;

  /** Сундук под курсором: его клетка 1×1 с центром в `chest.x/y`. */
  const chestAt = (world: { x: number; y: number }): Chest | null => {
    if (!activeMap?.chests?.length) return null;
    const half = (activeMap.grid.size || 50) / 2;
    return (
      activeMap.chests.find(
        (c) => Math.abs(world.x - c.x) <= half && Math.abs(world.y - c.y) <= half
      ) ?? null
    );
  };

  /** Есть ли у игрока подходящий токен на соседней с сундуком клетке (как на сервере). */
  const playerChestReach = (chest: Chest): boolean => {
    const st = useGameStore.getState();
    const map = activeMapOf(st);
    if (!map) return false;
    const cell = map.grid.size || 50;
    return map.tokens.some(
      (t) =>
        (t.isPlayerToken || t.canInteract) &&
        !isBanished(t) &&
        canControlWith(st, t) &&
        inChestReach(t, chest, cell)
    );
  };

  /** Есть ли у игрока подходящий токен в 5 фт от двери (как на сервере). */
  const playerDoorReach = (door: Wall): boolean => {
    const st = useGameStore.getState();
    const map = activeMapOf(st);
    if (!map) return false;
    const cell = map.grid.size || 50;
    return map.tokens.some(
      (t) =>
        (t.isPlayerToken || t.canInteract) &&
        !isBanished(t) &&
        canControlWith(st, t) &&
        segmentRectDistance(
          { x: door.x1, y: door.y1 },
          { x: door.x2, y: door.y2 },
          { x: t.x - t.w / 2, y: t.y - t.h / 2, w: t.w, h: t.h }
        ) <=
          cell + 1e-6
    );
  };

  const handleClick = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (drawMode.active && !interaction) return;
    if (leapOffer) return;
    if (deploymentMode.active) return;
    if (deploymentPending) return;
    // Правая/средняя кнопка не применяет действие (ПКМ в режиме прицела — отмена в onContextMenu).
    if (e.evt instanceof MouseEvent && e.evt.button !== 0) return;
    if (chestPlace) {
      if (!isDm || !activeMap) return;
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      if (!stage || !pointer) return;
      const world = toWorld(stage, pointer);
      const mapGrid = activeMap.grid;
      const x = snapToGrid(world.x, mapGrid.offsetX, mapGrid.size, 1);
      const y = snapToGrid(world.y, mapGrid.offsetY, mapGrid.size, 1);
      if (x < 0 || y < 0 || x > activeMap.width || y > activeMap.height) return;
      addChest(activeMap.id, x, y);
      setChestPlace(false);
      return;
    }
    if (wallsMode.active) {
      if (!isDm || e.evt.button !== 0) return;
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      const press = wallPressRef.current;
      wallPressRef.current = null;
      if (!stage || !pointer || !activeMap) return;
      if (press && (pointer.x - press.x) ** 2 + (pointer.y - press.y) ** 2 > 25) return;
      const raw = toWorld(stage, pointer);
      const door = activeMap.walls.find(
        (w) => w.kind === 'door' && distToSegment(raw, w) <= 10 / view.scale
      );
      if (door) {
        // В режиме «Стены» клик по двери — тоггл (как раньше).
        updateWalls(
          activeMap.id,
          activeMap.walls.map((w) => (w.id === door.id ? { ...w, open: !w.open } : w))
        );
        return;
      }
      const p = snapWall(raw);
      if (!wallStart) {
        setWallsMode({ start: p });
        return;
      }
      if (p.x === wallStart.x && p.y === wallStart.y) return;
      updateWalls(activeMap.id, [
        ...activeMap.walls,
        { id: newId(), kind: wallsMode.tool, x1: wallStart.x, y1: wallStart.y, x2: p.x, y2: p.y },
      ]);
      setWallsMode({ start: p });
      return;
    }
    if (!isDm && activeMap && e.evt.button === 0 && !aim && !targeting && !scatter && !wallsMode.active && !fogMode.active && !lightMode.active) {
      const st = useGameStore.getState();
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      const world = stage && pointer ? toWorld(stage, pointer) : null;
      const chest = world ? chestAt(world) : null;
      if (chest) {
        st.setDoorMenu(null);
        if (chest.open) {
          // Открытый сундук: содержимое видит только тот, кто кликнул по нему с соседней клетки.
          st.setChestMenu(null);
          st.openChestView(activeMap.id, chest.id);
          return;
        }
        if (chest.dmOnly || !playerChestReach(chest)) {
          st.setChestMenu(null);
          return;
        }
        if (chest.pickDc) st.setChestMenu(chest.id);
        else {
          st.setChestMenu(null);
          st.toggleChest(chest.id);
        }
        return;
      }
      const door = world ? doorAt(world) : null;
      if (!door || door.dmOnly || !playerDoorReach(door)) {
        st.setDoorMenu(null);
        st.setChestMenu(null);
        return;
      }
      // Незапертая дверь открывается кликом сразу; запертая — меню со взломом.
      st.setChestMenu(null);
      if (door.pickDc) st.setDoorMenu(door.id);
      else st.toggleDoor(door.id);
      return;
    }
    if (isDm && activeMap && e.evt.button === 0 && !scatter && !fogMode.active && !lightMode.active) {
      // Клик — открыть/закрыть (незапертую) / содержимое открытого сундука, ПКМ — мини-UI.
      const st = useGameStore.getState();
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      if (stage && pointer) {
        const world = toWorld(stage, pointer);
        const chest = chestAt(world);
        if (chest) {
          st.setDoorMenu(null);
          if (chest.open) {
            st.setChestMenu(null);
            st.openChestView(activeMap.id, chest.id);
          } else {
            st.setChestMenu(null);
            st.toggleChest(chest.id);
          }
          return;
        }
        const door = doorAt(world);
        if (door) {
          st.setChestMenu(null);
          if (door.pickDc) st.setDoorMenu(door.id);
          else st.toggleDoor(door.id);
          return;
        }
        st.setDoorMenu(null);
        st.setChestMenu(null);
      }
    }
    if (aim) {
      e.evt.preventDefault();
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      if (stage && pointer) {
        aimToCursor(toWorld(stage, pointer));
        confirmAim();
      }
      return;
    }
    if (scatter) {
      e.evt.preventDefault();
      const stage = e.target.getStage();
      const pointer = stage?.getPointerPosition();
      if (stage && pointer) placeScatterPoint(toWorld(stage, pointer));
      return;
    }
    if (targeting && !fogMode.active) cancelInteraction();
  };

  return (
    <div
      ref={containerRef}
      className={`table-top${aim || targeting || multiTarget || scatter || leapOffer ? ' targeting' : ''}${drawMode.active ? ' drawing' : ''}${chestPlace ? ' chest-placing' : ''}${doorHover ? ` door-${doorHover.state}` : ''}`}
      data-testid="table-top"
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {size.w > 0 && size.h > 0 && (
        <Stage
          width={size.w}
          height={size.h}
          x={view.x}
          y={view.y}
          scaleX={view.scale}
          scaleY={view.scale}
          draggable={!fogMode.active && !lightMode.active && !deploymentMode.draw && !aim && !multiTarget && !targeting && !scatter && !leapOffer && !drawMode.active && !chestPlace}
          onWheel={handleWheel}
          onDragMove={handleStageDrag}
          onDragEnd={handleStageDrag}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setDoorHover(null)}
          onMouseUp={handleMouseUp}
          onClick={handleClick}
          onContextMenu={(e) => {
            // ПКМ в режиме отскока — отказ от выбора цели.
            if (leapOffer) {
              e.evt.preventDefault();
              respondPrompt(leapOffer.id, { kind: 'leap', targetId: null });
              return;
            }
            // ПКМ в режиме применения/прицеливания — отмена (а не подтверждение).
            if (interaction) {
              e.evt.preventDefault();
              cancelInteraction();
              return;
            }
            if (!isDm || !activeMap) return;
            const stage = e.target.getStage();
            const pointer = stage?.getPointerPosition();
            if (!stage || !pointer) return;
            const p = toWorld(stage, pointer);
            if (chestPlace) {
              e.evt.preventDefault();
              setChestPlace(false);
              return;
            }
            if (lightMode.active) {
              e.evt.preventDefault();
              const hit = activeMap.lightAreas.find(
                (a) => p.x >= a.x && p.x <= a.x + a.w && p.y >= a.y && p.y <= a.y + a.h
              );
              if (hit) {
                updateAreas(activeMap.id, activeMap.lightAreas.filter((a) => a.id !== hit.id));
                return;
              }
              const light = (activeMap.lights ?? []).find(
                (l) => Math.hypot(l.x - p.x, l.y - p.y) <= 14 / view.scale
              );
              if (light) updateLights(activeMap.id, (activeMap.lights ?? []).filter((l) => l.id !== light.id));
              return;
            }
            if (!wallsMode.active) {
              // ПКМ по двери/сундуку — мини-UI с настройками (ЛКМ просто открывает/закрывает).
              const st = useGameStore.getState();
              const chest = chestAt(p);
              if (chest) {
                e.evt.preventDefault();
                st.setDoorMenu(null);
                st.setChestMenu(chest.id);
                return;
              }
              const door = doorAt(p);
              if (door) {
                e.evt.preventDefault();
                st.setChestMenu(null);
                st.setDoorMenu(door.id);
              }
              return;
            }
            e.evt.preventDefault();
            const hit = activeMap.walls.find((w) => distToSegment(p, w) <= 10 / view.scale);
            if (hit) updateWalls(activeMap.id, activeMap.walls.filter((w) => w.id !== hit.id));
            // ПКМ по пустому месту — завершаем цепочку, нарисованное остаётся.
            else setWallsMode({ start: null });
          }}
          onTouchStart={(e) => {
            if (lightMode.active && lightMode.place && isDm) {
              const stage = e.target.getStage();
              const pointer = stage?.getPointerPosition();
              if (stage && pointer) {
                e.evt.preventDefault();
                placeLight(toWorld(stage, pointer));
                return;
              }
            }
            if (!fogMode.active && e.target === e.target.getStage()) {
              setSelected(null);
            }
          }}
        >
          <Layer listening={false}>
            {activeMap && <MapSprite map={activeMap} />}
            <ObjectsLayer
              map={activeMap}
              isDm={isDm}
              viewScale={view.scale}
              cellPx={grid.size || 50}
              grid={grid}
              visibleCells={visionView?.base ?? null}
              hiddenCells={hiddenSet}
              doorHover={doorHover}
              wallCandidates={wallCandidates}
              wallStart={wallStart}
              wallCursor={wallCursor}
              fogRects={deploymentPending ? [] : fogRects}
              rectPreview={rectPreview}
            />
            <GridLayer grid={grid} view={view} viewport={size} />
          </Layer>
          <Layer listening={false}>
            <LightLayer
              tokens={(activeMap?.tokens ?? []).filter((t) => !isBanished(t))}
              zones={activeMap?.zones ?? []}
              lights={activeMap?.lights ?? []}
              grid={grid}
              dimmed={!!visionView}
              viewScale={view.scale}
            />
            <ZoneLayer
              zones={activeMap?.zones ?? []}
              grid={grid}
              walls={activeMap?.walls ?? []}
              mode={visionView ? 'fills' : 'full'}
              subtleLabels={isDm}
            />
          </Layer>
          {targeting && (
            <Layer>
              <ZoneTargetLayer
                zones={activeMap?.zones ?? []}
                grid={grid}
                walls={activeMap?.walls ?? []}
                whole={targeting.kind === 'spell' && targeting.zones === true}
                onPick={(zoneId, section) => resolveTargeting(zoneTargetId(zoneId, section))}
                onPickZone={(zoneId) => resolveTargeting(zoneTargetId(zoneId, 0))}
              />
            </Layer>
          )}
          <Layer ref={tokenLayerRef}>
            <AimLayer
              movementCells={movementCells}
              aim={aim}
              aimCells={aimCells}
              wallSegments={aimWallSegments}
              rangeCircle={aimRangeCircle}
              multiTargetTokens={scatter ? scatterTokens : multiTargetTokens}
              eligibleTokens={leapOffer ? leapTargets : multiTarget ? eligibleTargets : targetEligible}
              teleportCells={teleportCells}
              scatterPins={scatterPins}
              viewScale={view.scale}
            />
            <TokenLayer
              map={activeMap}
              isDm={isDm}
              hidden={hiddenSet}
              invisibleHidden={invisibility.hidden}
              visionHidden={visionHidden}
              banishedHidden={banished}
              allHidden={deploymentPending}
              dragGhost={dragGhost}
              dragPath={dragPath}
              viewScale={view.scale}
              gridSize={grid.size || 50}
            />
          </Layer>
          <Layer listening={false}>
            <VeilLayer
              visionView={visionView}
              zones={activeMap?.zones ?? []}
              grid={grid}
              walls={activeMap?.walls ?? []}
              measure={measure}
              attackCursor={attackCursor}
              pushGhosts={wallPushGhosts}
              viewScale={view.scale}
              deploymentMask={
                deploymentPending && activeMap
                  ? { width: activeMap.width, height: activeMap.height, areas: deploymentAreas }
                  : null
              }
              deploymentAreas={isDm ? deploymentAreas : []}
            />
          </Layer>
          {activeMap && <DrawLayer map={activeMap} active={drawMode.active} color={drawMode.color} />}
        </Stage>
      )}
      {deploymentPending && (
        <div className="deployment-hint">
          {deploymentAreas.length > 0 ? t('ui.deployment.zoneHint') : t('ui.deployment.hint')}
        </div>
      )}
      <AttackPreview data={attackPreview} />
      <TokenNameHint />
      <ConditionsOverlay />
      <Suspense fallback={null}>
        <SpellFxOverlay mask={fxMask} />
      </Suspense>
    </div>
  );
}
