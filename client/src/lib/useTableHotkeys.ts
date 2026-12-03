import { useEffect } from 'react';
import type { GameState } from '../store/types';
import { useGameStore } from '../store/useGameStore';
import { activeMapOf, tokenById } from '../store/selectors';
import { canControlWith } from './control';
import { wallsEscapeStep } from './wallDraw';

type HotkeyActions = Pick<
  GameState,
  'removeToken' | 'setSelected' | 'setFogMode' | 'setWallsMode' | 'setLightMode' | 'setDeploymentMode' | 'setDrawMode'
>;

/** Delete/Escape для стола: удаление выбранного токена и сброс активного инструмента. */
export function useTableHotkeys(selected: string | null, actions: HotkeyActions): void {
  const { removeToken, setSelected, setFogMode, setWallsMode, setLightMode, setDeploymentMode, setDrawMode } = actions;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Delete' && selected) {
        const st = useGameStore.getState();
        const token = tokenById(activeMapOf(st), selected);
        if (token && canControlWith(st, token)) removeToken(selected);
      }
      if (e.key === 'Escape') {
        const st = useGameStore.getState();
        if (st.interaction) {
          st.cancelInteraction();
          return;
        }
        if (wallsEscapeStep(st.wallsMode) === 'finish-chain') {
          st.setWallsMode({ start: null });
          return;
        }
        setSelected(null);
        if (st.fogMode.active) setFogMode({ active: false });
        if (st.wallsMode.active) setWallsMode({ active: false });
        if (st.lightMode.active) setLightMode({ active: false });
        if (st.deploymentMode.active) setDeploymentMode({ active: false });
        if (st.drawMode.active) setDrawMode({ active: false });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, removeToken, setSelected, setFogMode, setWallsMode, setLightMode, setDeploymentMode, setDrawMode]);
}
