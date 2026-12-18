import { t } from '../../i18n';
import { errorText } from '../../i18n/errors';
import { emit } from '../helpers';
import { beginOptimistic, settleOptimistic } from '../optimistic';
import type { GameState, Slice } from '../types';

export const createSheetSlice: Slice<Pick<GameState, 'onSheetUpdate' | 'onResourcesUpdate' | 'onCharacterUpdate' | 'setSheet' | 'giveItem' | 'updateResources' | 'rest' | 'arcaneRecovery' | 'setCurrentCharacter' | 'rollHitDie' | 'rollDeathSave'>> = (set, get) => {
  return {
    onSheetUpdate: ({ sheet, inventoryDelta }) => {
      if (!inventoryDelta) {
        set({ sheet });
        return;
      }
      const state = get();
      set({
        sheet,
        sheetDelta: { seq: (state.sheetDelta?.seq ?? 0) + 1, delta: inventoryDelta },
      });
    },
    onResourcesUpdate: (resources) => {
      settleOptimistic('resources:update');
      set({ resources });
    },

    onCharacterUpdate: ({ playerId, libraryItemId }) => {
      if (playerId === get().selfId) set({ currentCharacterId: libraryItemId });
    },

    setSheet: (sheet, base) => {
      emit(get, 'sheet:patch', { sheet, base });
    },

    giveItem: (toPlayerId, itemId, qty) => {
      const socket = get().socket;
      if (!socket) return;
      socket.emit('item:give', { toPlayerId, itemId, qty }, () => void 0);
    },

    updateResources: (updater) => {
      const prev = get().resources;
      if (!prev) return;
      const resources = updater(prev);
      set({ resources });
      beginOptimistic(
        get,
        'resources:update',
        () => set({ resources: prev }),
        t('ui.store.resourcesRevert')
      );
      emit(get, 'resources:patch', { base: prev, resources, baseRev: prev.rev ?? 0 });
    },

    rest: (type) => {
      emit(get, 'resources:rest', { type });
    },

    arcaneRecovery: (slots) => {
      emit(get, 'resources:arcaneRecovery', { slots });
    },

    setCurrentCharacter: (libraryItemId) => {
      const socket = get().socket;
      if (!socket) return;
      socket.emit('player:setCharacter', { libraryItemId }, (res) => {
        if ('error' in res) window.alert(errorText(res.error));
      });
    },

    rollHitDie: (die) => {
      emit(get, 'resources:hitDie', { die });
    },

    rollDeathSave: (expression) => {
      emit(get, 'resources:deathSave', { expression });
    },

  };
};
