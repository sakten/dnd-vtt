import type { CharacterSheet, PlayerResources } from 'shared/domain';
import type { DmActing, GameState, Slice } from '../types';

type DmActingState = Pick<GameState, 'dmActing' | 'startDmActing' | 'stopDmActing'>;

/**
 * Управление офлайн-игроком: DM берёт его лист/ресурсы, а свои сохраняет
 * и возвращает при выходе. Сервер проверяет реального DM и офлайн-статус.
 */
export const createDmActingSlice: Slice<DmActingState> = (set, get) => ({
  dmActing: null,

  startDmActing: (mapId, tokenId) => {
    const { socket, dmActing } = get();
    if (!socket || dmActing) return;
    socket.emit('player:actAs', { mapId, tokenId }, (res) => {
      if ('error' in res) return;
      const state = get();
      const saved: DmActing = {
        playerId: res.playerId,
        playerName: res.playerName,
        tokenId,
        libraryItemId: res.libraryItemId,
        savedSheet: state.sheet,
        savedResources: state.resources,
        savedCurrentCharacterId: state.currentCharacterId,
      };
      set({
        dmActing: saved,
        sheet: res.sheet as CharacterSheet,
        resources: res.resources as PlayerResources,
        currentCharacterId: res.libraryItemId,
      });
    });
  },

  stopDmActing: () => {
    const acting = get().dmActing;
    if (!acting) return;
    get().socket?.emit('player:actAsStop', () => void 0);
    set({
      dmActing: null,
      sheet: acting.savedSheet,
      resources: acting.savedResources,
      currentCharacterId: acting.savedCurrentCharacterId,
    });
  },
});
