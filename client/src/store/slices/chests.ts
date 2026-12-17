import type { ChestContents } from 'shared/domain';
import { setChests } from '../../domain/scene';
import { emit, emitInMap } from '../helpers';
import type { GameState, Slice } from '../types';

type ChestSlice = Pick<
  GameState,
  | 'onChestsUpdate'
  | 'onChestChanged'
  | 'addChest'
  | 'removeChest'
  | 'updateChest'
  | 'toggleChest'
  | 'setChestMenu'
  | 'setChestPlace'
  | 'openChestView'
  | 'closeChestModal'
  | 'takeChestItem'
  | 'takeAllChestItems'
  | 'putChestItem'
  | 'removeChestItem'
>;

const copyContents = (contents: ChestContents): ChestContents =>
  contents.map((slot) => (slot ? { ...slot } : null));

export const createChestSlice: Slice<ChestSlice> = (set, get) => {
  const isDmView = () => {
    const s = get();
    return s.role === 'dm' || s.testMode;
  };

  /** Тихий перезапрос содержимого для уже открытого окна (после chest:changed). */
  const refreshChestView = (mapId: string, chestId: string) => {
    const socket = get().socket;
    if (!socket) return;
    socket.emit('chest:view', { mapId, chestId }, (res) => {
      const modal = get().chestModal;
      if (!modal || modal.mapId !== mapId || modal.chestId !== chestId) return;
      if ('error' in res) {
        set({ chestModal: null });
        return;
      }
      set({
        chestModal: { ...modal, contents: copyContents(res.contents) },
      });
    });
  };

  const runModalAction = (
    event: 'chest:take' | 'chest:put' | 'chest:removeItem',
    payloadOf: (modal: { mapId: string; chestId: string }) => Record<string, unknown>
  ) => {
    const modal = get().chestModal;
    const socket = get().socket;
    if (!modal || !socket) return;
    if (modal.busy) return;
    set({ chestModal: { ...modal, busy: true } });
    const { mapId, chestId } = modal;
    const payload = { mapId, chestId, ...payloadOf({ mapId, chestId }) };
    if (event === 'chest:take') {
      socket.emit('chest:take', payload as never, (res) => {
        const cur = get().chestModal;
        if (!cur || cur.mapId !== mapId || cur.chestId !== chestId) return;
        if ('error' in res) {
          set({ chestModal: { ...cur, busy: false } });
          return;
        }
        set({ chestModal: { ...cur, busy: false, contents: copyContents(res.contents) } });
      });
    } else if (event === 'chest:put') {
      socket.emit('chest:put', payload as never, (res) => {
        const cur = get().chestModal;
        if (!cur || cur.mapId !== mapId || cur.chestId !== chestId) return;
        if ('error' in res) {
          set({ chestModal: { ...cur, busy: false } });
          return;
        }
        set({ chestModal: { ...cur, busy: false, contents: copyContents(res.contents) } });
      });
    } else {
      socket.emit('chest:removeItem', payload as never, (res) => {
        const cur = get().chestModal;
        if (!cur || cur.mapId !== mapId || cur.chestId !== chestId) return;
        if ('error' in res) {
          set({ chestModal: { ...cur, busy: false } });
          return;
        }
        set({ chestModal: { ...cur, busy: false, contents: copyContents(res.contents) } });
      });
    }
  };

  return {
    onChestsUpdate: ({ mapId, chests }) => {
      set((s) => {
        const scene = setChests(s.scene, mapId, chests);
        const patch: Partial<GameState> = { scene };
        if (s.chestMenuId && !chests.some((c) => c.id === s.chestMenuId)) patch.chestMenuId = null;
        if (s.chestModal && s.chestModal.mapId === mapId) {
          const chest = chests.find((c) => c.id === s.chestModal!.chestId);
          const dmView = s.role === 'dm' || s.testMode;
          // Игрок теряет окно, если сундук удалили или закрыли (закрывает только DM).
          if (!chest || (!dmView && !chest.open)) patch.chestModal = null;
        }
        return patch;
      });
    },

    onChestChanged: ({ mapId, chestId }) => {
      const modal = get().chestModal;
      if (!modal || modal.mapId !== mapId || modal.chestId !== chestId) return;
      if (!isDmView()) {
        const map = get().scene.maps.find((m) => m.id === mapId);
        const chest = map?.chests?.find((c) => c.id === chestId);
        if (!chest?.open) {
          set({ chestModal: null });
          return;
        }
      }
      refreshChestView(mapId, chestId);
    },

    addChest: (mapId, x, y) => {
      emit(get, 'chest:add', { mapId, x, y });
    },

    removeChest: (mapId, chestId) => {
      emit(get, 'chest:remove', { mapId, chestId });
    },

    updateChest: (mapId, chestId, patch) => {
      emit(get, 'chest:update', { mapId, chestId, patch });
    },

    toggleChest: (chestId) => {
      const state = get();
      const map = state.scene.maps.find((m) => m.id === state.viewMapId);
      const chest = map?.chests?.find((c) => c.id === chestId);
      // Галка Adv/Dis над ROLL даёт преимущество/помеху на взлом запертого сундука вне боя.
      const check =
        !!state.rollMode && !!chest && !chest.open && (chest.pickDc ?? 0) > 0 && !map?.combat.active;
      emitInMap(get, 'chest:toggle', { chestId, ...(check ? { advantage: state.rollMode! } : {}) });
      if (check) set({ rollMode: null });
    },

    setChestMenu: (chestMenuId) => set({ chestMenuId }),

    setChestPlace: (active) =>
      set((s) => ({
        chestPlace: active,
        ...(active
          ? {
              chestMenuId: null,
              doorMenuId: null,
              fogMode: { ...s.fogMode, active: false },
              wallsMode: { ...s.wallsMode, active: false, start: null },
              lightMode: { ...s.lightMode, active: false, place: null },
              deploymentMode: { ...s.deploymentMode, active: false, draw: false },
              drawMode: { ...s.drawMode, active: false },
            }
          : {}),
      })),

    openChestView: (mapId, chestId) => {
      const socket = get().socket;
      if (!socket) return;
      socket.emit('chest:view', { mapId, chestId }, (res) => {
        if ('error' in res) return;
        set({
          chestModal: { mapId, chestId, contents: copyContents(res.contents), busy: false },
        });
      });
    },

    closeChestModal: () => set({ chestModal: null }),

    takeChestItem: (itemId) => {
      runModalAction('chest:take', () => ({ itemId }));
    },

    takeAllChestItems: () => {
      runModalAction('chest:take', () => ({ all: true }));
    },

    putChestItem: (itemKey, qty) => {
      runModalAction('chest:put', () => ({ itemKey, ...(typeof qty === 'number' ? { qty } : {}) }));
    },

    removeChestItem: (itemId) => {
      runModalAction('chest:removeItem', () => ({ itemId }));
    },
  };
};
