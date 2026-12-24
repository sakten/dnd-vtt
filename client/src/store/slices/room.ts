import { attachSocketBridge, joinRoomWithTimeout } from '../../net/bridge';
import { clearOutbox, flushOutbox, setOutboxGate } from '../../net/outbox';
import { createSocket } from '../../net/socket';
import { newId } from '../../lib/id';
import { emit } from '../helpers';
import { clearOptimistic } from '../optimistic';
import { UI_RESET } from '../uiReset';
import type { GameState, Slice } from '../types';

export const createRoomSlice: Slice<Pick<GameState, 'init' | 'disposeSocket' | 'onConnected' | 'onConnectError' | 'onDisconnected' | 'onJoinError' | 'onRoomJoined' | 'onRoomRenamed' | 'onRoomSettings' | 'onCustomSpecs' | 'onCustomItems' | 'onRoomClosed' | 'onPlayersUpdate' | 'joinRoom' | 'removePlayer' | 'setRoomSettings' | 'setOptionalRules' | 'importCustomSpell' | 'removeCustomSpell' | 'importCustomItem' | 'removeCustomItem'>> = (set, get) => {
  return {
    init: () => {
      if (get().socket) return;
      // До подтверждения `room:joined` socket.io отправил бы буфер раньше join.
      setOutboxGate(true);
      const socket = createSocket();
      const socketDispose = attachSocketBridge(socket, get);
      set({ socket, socketDispose });
    },

    disposeSocket: () => {
      const { socket, socketDispose } = get();
      socketDispose?.();
      socket?.disconnect();
      setOutboxGate(true);
      clearOutbox();
      set({ socket: null, socketDispose: null, connected: false });
    },

    onConnected: () => {
      setOutboxGate(true);
      set({ connected: true, connectError: false });
    },

    onConnectError: () => set({ connectError: true }),

    onDisconnected: () => {
      setOutboxGate(true);
      clearOptimistic();
      set({ connected: false, draggingTokenId: null, hoverTokenId: null });
    },
    onJoinError: (joinError) => {
      setOutboxGate(true);
      clearOutbox();
      set({ joinError });
    },

    onRoomJoined: ({ room, selfId, sheet, resources }) => {
      const player = room.players.find((p) => p.id === selfId);
      clearOptimistic();
      set({
        ...UI_RESET,
        roomCode: room.code,
        roomName: room.name,
        selfId,
        role: player?.role ?? 'player',
        testMode: room.testMode === true,
        optionalRules: room.optionalRules ?? { surrounded: false, fogSight: 0 },
        customSpecs: room.customSpecs ?? [],
        customItems: room.customItems ?? [],
        players: room.players,
        scene: room.scene,
        viewMapId: room.scene.activeMapId,
        library: room.library ?? [],
        sheet: sheet ?? null,
        resources: resources ?? null,
        currentCharacterId: room.controllers?.[selfId] ?? null,
        dmActing: null,
        chat: room.chat,
        undoCounts: {},
        joinError: null,
      });
      // Снимок комнаты уже в сторе: можно досылать действия, накопленные
      // до/во время переподключения.
      setOutboxGate(false);
      flushOutbox(get);
    },

    onRoomRenamed: ({ name }) => set({ roomName: name }),

    onRoomSettings: ({ testMode, optionalRules }) =>
      set((s) => ({
        testMode: testMode === true,
        optionalRules: optionalRules ?? s.optionalRules,
      })),

    onCustomSpecs: (customSpecs) => set({ customSpecs }),

    onCustomItems: (customItems) => set({ customItems }),

    importCustomSpell: (json) => {
      emit(get, 'custom:import', { json });
    },

    removeCustomSpell: (key) => {
      emit(get, 'custom:remove', key);
    },

    importCustomItem: (json) => {
      emit(get, 'customItem:import', { json });
    },

    removeCustomItem: (key) => {
      emit(get, 'customItem:remove', key);
    },

    setRoomSettings: (testMode) => {
      emit(get, 'room:settings:set', { testMode });
    },

    setOptionalRules: (rules) => {
      emit(get, 'room:settings:set', { optionalRules: rules });
    },

    onRoomClosed: (joinError) => {
      setOutboxGate(true);
      clearOutbox();
      clearOptimistic();
      set({
        ...UI_RESET,
        roomCode: null,
        roomName: null,
        joinError,
        resources: null,
        currentCharacterId: null,
        dmActing: null,
        critHit: null,
        undoCounts: {},
      });
    },

    onPlayersUpdate: (players) => set({ players }),

    joinRoom: (code, name) => {
      const socket = get().socket;
      if (!socket) return;
      setOutboxGate(true);
      clearOutbox();
      const playerId = localStorage.getItem('vtt-player') ?? newId();
      localStorage.setItem('vtt-player', playerId);
      set({ joinError: null });
      joinRoomWithTimeout(
        socket,
        { code: code.trim().toUpperCase(), name, clientId: playerId },
        (message) => set({ joinError: message })
      );
    },

    removePlayer: (id) => {
      emit(get, 'player:remove', { id });
    },
  };
};
