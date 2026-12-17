import { activeMapOf } from '../selectors';
import type { GameState, Slice } from '../types';

export const createViewSlice: Slice<Pick<GameState, 'setView' | 'setViewport' | 'setGridModalOpen' | 'setVisionModalOpen' | 'setBestiaryOpen' | 'setSheetOpen' | 'setRoomSettingsOpen' | 'setOptionalRulesOpen' | 'setFogMode' | 'setWallsMode' | 'setLightMode' | 'setDeploymentMode' | 'setWallCandidates' | 'fitView'>> = (set, get) => {
  return {
    setView: (view) => set({ view }),
    setViewport: (viewport) => set({ viewport }),

    setGridModalOpen: (gridModalOpen) => set({ gridModalOpen }),

    setVisionModalOpen: (visionModalOpen) => set({ visionModalOpen }),

    setBestiaryOpen: (bestiaryOpen) => set({ bestiaryOpen }),

    setSheetOpen: (sheetOpen) => set({ sheetOpen }),

    setRoomSettingsOpen: (roomSettingsOpen) => set({ roomSettingsOpen }),

    setOptionalRulesOpen: (optionalRulesOpen) => set({ optionalRulesOpen }),

    setFogMode: (patch) =>
      set((s) => ({
        fogMode: { ...s.fogMode, ...patch },
        ...(patch.active === true ? { chestPlace: false } : {}),
      })),

    setWallsMode: (patch) =>
      set((s) => {
        const wallsMode = { ...s.wallsMode, ...patch };
        // Выход из режима всегда завершает цепочку.
        if (patch.active === false) wallsMode.start = null;
        return { wallsMode, ...(patch.active === true ? { chestPlace: false } : {}) };
      }),

    setLightMode: (patch) =>
      set((s) => {
        const lightMode = { ...s.lightMode, ...patch };
        // Выключили инструмент — сбрасываем и режим размещения источников.
        if (patch.active === false) lightMode.place = null;
        return { lightMode, ...(patch.active === true ? { chestPlace: false } : {}) };
      }),

    setDeploymentMode: (patch) =>
      set((s) => {
        const deploymentMode = { ...s.deploymentMode, ...patch };
        if (patch.active === false) deploymentMode.draw = false;
        return { deploymentMode, ...(patch.active === true ? { chestPlace: false } : {}) };
      }),

    setWallCandidates: (wallCandidates) => set({ wallCandidates }),

    fitView: () => {
      const { viewport } = get();
      const map = activeMapOf(get());
      if (!map || viewport.w === 0 || viewport.h === 0) return;
      const scale = Math.min(
        8,
        Math.max(0.05, Math.min(viewport.w / map.width, viewport.h / map.height) * 0.95)
      );
      const x = (viewport.w - map.width * scale) / 2;
      const y = (viewport.h - map.height * scale) / 2;
      set({ view: { x, y, scale } });
    },
  };
};
