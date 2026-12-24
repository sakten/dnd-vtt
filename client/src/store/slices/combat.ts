import { setCombat } from '../../domain/scene';
import { emitInMap } from '../helpers';
import type { GameState, Slice } from '../types';

export const createCombatSlice: Slice<Pick<GameState, 'onCombatUpdate' | 'onUndoState' | 'startCombat' | 'endCombat' | 'addCombatant' | 'addMapCombatants' | 'removeCombatant' | 'updateCombatant' | 'moveCombatant' | 'rollInitiative' | 'clearCombat' | 'endTurn' | 'setTurn' | 'combatUndo'>> = (set, get) => {
  return {
    onCombatUpdate: ({ mapId, combat }) => set((s) => ({ scene: setCombat(s.scene, mapId, combat) })),

    onUndoState: ({ mapId, count }) =>
      set((s) => ({ undoCounts: { ...s.undoCounts, [mapId]: Math.max(0, Math.round(count)) } })),

    startCombat: () => emitInMap(get, 'combat:start', {}),

    endCombat: () => emitInMap(get, 'combat:end', {}),

    addCombatant: (tokenId) => emitInMap(get, 'combat:add', { tokenId }),

    addMapCombatants: () => emitInMap(get, 'combat:addMap', {}),

    removeCombatant: (id) => emitInMap(get, 'combat:remove', { id }),

    updateCombatant: (id, patch) => emitInMap(get, 'combat:entryUpdate', { id, patch }),

    moveCombatant: (id, toIndex) => emitInMap(get, 'combat:move', { id, toIndex }),

    rollInitiative: (id) => emitInMap(get, 'combat:roll', id ? { id } : {}),

    clearCombat: () => emitInMap(get, 'combat:clear', {}),

    endTurn: () => {
      const { viewMapId, scene } = get();
      const combat = viewMapId ? scene.maps.find((map) => map.id === viewMapId)?.combat : undefined;
      emitInMap(get, 'combat:endTurn', combat ? { turnSeq: combat.turnSeq ?? 0 } : {});
    },

    setTurn: (id) => emitInMap(get, 'combat:setTurn', { id }),

    combatUndo: () => emitInMap(get, 'combat:undo', {}),
  };
};
