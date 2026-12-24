import { MAX_DEPLOYMENT_AREAS, MAX_FOG_CELLS, MAX_LIGHT_AREAS, MAX_MAP_LIGHTS, MAX_WALL_SEGMENTS } from 'shared/domain';
import { t } from '../../i18n';
import { applyMapGrid, setDeployment, setFog, setLightAreas, setLights, setVision, setWalls, setZones, withMaps } from '../../domain/scene';
import { activeMapOf } from '../selectors';
import { emit, emitInMap, emitThrottled, flushThrottled } from '../helpers';
import { UI_RESET } from '../uiReset';
import type { GameState, Slice } from '../types';

export const createMapSlice: Slice<Pick<GameState, 'onMapsUpdate' | 'onMapsSync' | 'onMapBring' | 'onFogUpdate' | 'onWallsUpdate' | 'onVisionUpdate' | 'onAreasUpdate' | 'onLightsUpdate' | 'onDeploymentUpdate' | 'onZonesUpdate' | 'onGridUpdate' | 'addMap' | 'removeMap' | 'renameMap' | 'switchMap' | 'bringMap' | 'updateGrid' | 'toggleDoor' | 'updateDoor' | 'setDoorMenu' | 'updateFog' | 'updateWalls' | 'updateVision' | 'updateAreas' | 'updateLights' | 'updateDeployment'>> = (set, get) => {
  // Клиент режет payload теми же лимитами, что и сервер: локальная и серверная версии не расходятся.
  const limitError = (what: string, max: number) =>
    get().onChatError(t('ui.store.limit', { what, max }));
  return {
    onMapsUpdate: ({ maps, activeMapId }) => {
      set((s) => {
        const current = s.viewMapId;
        const valid = current !== null && maps.some((m) => m.id === current);
        const nextView = valid ? current : activeMapId ?? maps[0]?.id ?? null;
        return {
          ...UI_RESET,
          scene: withMaps(s.scene, maps, activeMapId),
          viewMapId: nextView,
        };
      });
      window.setTimeout(() => get().fitView(), 30);
    },

    // Откат боя: обновляем карты целиком, но сохраняем камеру, выделение и режимы UI.
    onMapsSync: ({ maps, activeMapId }) => {
      set((s) => {
        const current = s.viewMapId;
        const valid = current !== null && maps.some((m) => m.id === current);
        const nextView = valid ? current : activeMapId ?? maps[0]?.id ?? null;
        const tokenExists = (id: string | null) =>
          !id || maps.some((m) => m.tokens.some((t) => t.id === id));
        return {
          scene: withMaps(s.scene, maps, activeMapId),
          viewMapId: nextView,
          ...(tokenExists(s.selectedTokenId) ? {} : { selectedTokenId: null }),
          ...(tokenExists(s.hoverTokenId) ? {} : { hoverTokenId: null }),
        };
      });
    },

    onMapBring: ({ activeMapId }) => {
      set({ ...UI_RESET, viewMapId: activeMapId });
      window.setTimeout(() => get().fitView(), 30);
    },

    onFogUpdate: ({ mapId, fog }) => set((s) => ({ scene: setFog(s.scene, mapId, fog) })),
    onWallsUpdate: ({ mapId, walls }) => set((s) => ({ scene: setWalls(s.scene, mapId, walls) })),
    onVisionUpdate: ({ mapId, vision }) => set((s) => ({ scene: setVision(s.scene, mapId, vision) })),
    onAreasUpdate: ({ mapId, lightAreas }) => set((s) => ({ scene: setLightAreas(s.scene, mapId, lightAreas) })),
    onLightsUpdate: ({ mapId, lights }) => set((s) => ({ scene: setLights(s.scene, mapId, lights) })),
    onDeploymentUpdate: ({ mapId, deployment }) =>
      set((s) => ({ scene: setDeployment(s.scene, mapId, deployment) })),
    onZonesUpdate: ({ mapId, zones }) => set((s) => ({ scene: setZones(s.scene, mapId, zones) })),
    onGridUpdate: ({ mapId, grid }) =>
      set((s) => ({ scene: applyMapGrid({ ...s.scene, grid }, mapId, grid) })),

    addMap: (name, url, width, height, grid) => {
      emit(get, 'map:add', { name, url, width, height, ...(grid ? { grid } : {}) });
    },

    removeMap: (id) => {
      emit(get, 'map:remove', id);
    },

    renameMap: (id, name) => {
      emit(get, 'map:rename', { id, name });
    },

    switchMap: (id) => {
      set({ ...UI_RESET, viewMapId: id });
      get().fitView();
    },

    bringMap: (id) => {
      emit(get, 'map:bring:request', id);
    },

    updateGrid: (patch, mapId) => {
      if (!get().socket) return;
      const target = mapId ?? activeMapOf(get())?.id ?? null;
      if (!target) {
        // Карты нет — правим только дефолт комнаты (новые карты начнут с него).
        set((s) => ({ scene: { ...s.scene, grid: { ...s.scene.grid, ...patch } } }));
        return;
      }
      set((s) => {
        const map = s.scene.maps.find((m) => m.id === target);
        if (!map) return {};
        const grid = { ...map.grid, ...patch };
        // Дефолт комнаты — последняя настроенная сетка.
        return { scene: applyMapGrid({ ...s.scene, grid }, target, grid) };
      });
      emitThrottled(get, `grid:${target}`, 150, 'grid:update', () => {
        const map = get().scene.maps.find((m) => m.id === target);
        return map ? { mapId: target, grid: map.grid } : undefined;
      });
    },

    toggleDoor: (wallId) => {
      // Сначала досылаем отложенный патч стен (там ещё закрытая дверь), иначе он
      // может прийти после door:toggle и вернуть дверь в прежнее состояние.
      const state = get();
      const mapId = state.viewMapId;
      if (mapId) flushThrottled(`walls:${mapId}`);
      // Галка Adv/Dis над ROLL даёт преимущество/помеху на взлом запертой двери вне боя.
      const map = mapId ? state.scene.maps.find((m) => m.id === mapId) : undefined;
      const door = map?.walls.find((w) => w.id === wallId && w.kind === 'door');
      const check =
        !!state.rollMode && !!door && !door.open && (door.pickDc ?? 0) > 0 && !map?.combat.active;
      emitInMap(get, 'door:toggle', { wallId, ...(check ? { advantage: state.rollMode! } : {}) });
      if (check) set({ rollMode: null });
    },

    updateDoor: (mapId, wallId, patch) => {
      emit(get, 'door:update', { mapId, wallId, patch });
    },

    setDoorMenu: (doorMenuId) => set({ doorMenuId }),

    updateFog: (mapId, fog) => {
      if (!get().socket) return;
      const hidden = fog.hidden.slice(0, MAX_FOG_CELLS);
      if (hidden.length !== fog.hidden.length) limitError(t('ui.store.fogCells'), MAX_FOG_CELLS);
      const next = hidden.length === fog.hidden.length ? fog : { ...fog, hidden };
      set((s) => ({ scene: setFog(s.scene, mapId, next) }));
      emitThrottled(get, `fog:${mapId}`, 120, 'fog:update', () => {
        const latest = get().scene.maps.find((m) => m.id === mapId)?.fog;
        return latest ? { mapId, fog: latest } : undefined;
      });
    },

    updateWalls: (mapId, walls) => {
      if (!get().socket) return;
      const next = walls.slice(0, MAX_WALL_SEGMENTS);
      if (next.length !== walls.length) limitError(t('ui.store.walls'), MAX_WALL_SEGMENTS);
      set((s) => ({ scene: setWalls(s.scene, mapId, next) }));
      emitThrottled(get, `walls:${mapId}`, 150, 'walls:update', () => {
        const latest = get().scene.maps.find((m) => m.id === mapId)?.walls;
        return latest ? { mapId, walls: latest } : undefined;
      });
    },

    updateVision: (mapId, vision) => {
      if (!get().socket) return;
      set((s) => ({ scene: setVision(s.scene, mapId, vision) }));
      emit(get, 'vision:update', { mapId, vision });
    },

    updateAreas: (mapId, areas) => {
      if (!get().socket) return;
      const next = areas.slice(0, MAX_LIGHT_AREAS);
      if (next.length !== areas.length) limitError(t('ui.store.areas'), MAX_LIGHT_AREAS);
      set((s) => ({ scene: setLightAreas(s.scene, mapId, next) }));
      emitThrottled(get, `areas:${mapId}`, 150, 'areas:update', () => {
        const latest = get().scene.maps.find((m) => m.id === mapId)?.lightAreas;
        return latest ? { mapId, lightAreas: latest } : undefined;
      });
    },

    updateLights: (mapId, lights) => {
      if (!get().socket) return;
      const next = lights.slice(0, MAX_MAP_LIGHTS);
      if (next.length !== lights.length) limitError(t('ui.store.lights'), MAX_MAP_LIGHTS);
      set((s) => ({ scene: setLights(s.scene, mapId, next) }));
      emitThrottled(get, `lights:${mapId}`, 150, 'lights:update', () => {
        const latest = get().scene.maps.find((m) => m.id === mapId)?.lights;
        return latest ? { mapId, lights: latest } : undefined;
      });
    },

    updateDeployment: (mapId, deployment) => {
      if (!get().socket) return;
      const next = { ...deployment, areas: deployment.areas.slice(0, MAX_DEPLOYMENT_AREAS) };
      set((s) => ({ scene: setDeployment(s.scene, mapId, next) }));
      emit(get, 'deployment:update', { mapId, deployment: next });
    },
  };
};
