import { create } from 'zustand';
import { DEFAULT_GRID } from 'shared/domain';
import type { GameState } from './types';
import { createRoomSlice } from './slices/room';
import { createMapSlice } from './slices/maps';
import { createChestSlice } from './slices/chests';
import { createLibrarySlice } from './slices/library';
import { createCombatSlice } from './slices/combat';
import { createActionSlice } from './slices/actions';
import { createTokenSlice } from './slices/tokens';
import { createChatSlice } from './slices/chat';
import { createSheetSlice } from './slices/sheet';
import { createDmActingSlice } from './slices/dmActing';
import { createViewSlice } from './slices/view';
import { createDrawSlice, DEFAULT_DRAW_COLOR } from './slices/draw';
import { createReactionSlice } from './slices/reactions';
import { createPromptSlice } from './slices/prompts';
import { createRollAnimSlice } from './slices/rollAnim';
import { createRollModeSlice } from './slices/rollMode';
import { createFxSlice } from './slices/fx';
import { createSettingsSlice } from './slices/settings';

export const useGameStore = create<GameState>()((set, get) => ({
  ...createRoomSlice(set, get),
  ...createMapSlice(set, get),
  ...createChestSlice(set, get),
  ...createLibrarySlice(set, get),
  ...createCombatSlice(set, get),
  ...createActionSlice(set, get),
  ...createTokenSlice(set, get),
  ...createChatSlice(set, get),
  ...createSheetSlice(set, get),
  ...createDmActingSlice(set, get),
  ...createViewSlice(set, get),
  ...createDrawSlice(set, get),
  ...createReactionSlice(set, get),
  ...createPromptSlice(set, get),
  ...createRollAnimSlice(set, get),
  ...createRollModeSlice(set, get),
  ...createFxSlice(set, get),
  ...createSettingsSlice(set, get),
    socket: null,
    socketDispose: null,
    connected: false,
    connectError: false,
    selfId: null,
    roomCode: null,
    roomName: null,
    role: 'player',
    testMode: false,
    optionalRules: { surrounded: false, fogSight: 0 },
    customSpecs: [],
    customItems: [],
    players: [],
    scene: { maps: [], activeMapId: null, grid: { ...DEFAULT_GRID } },
    viewMapId: null,
    library: [],
    sheet: null,
    sheetDelta: null,
    resources: null,
    currentCharacterId: null,
    chat: [],
    chatError: null,
    joinError: null,
    interaction: null,
    selectedTokenId: null,
    hoverTokenId: null,
    draggingTokenId: null,
    view: { x: 0, y: 0, scale: 1 },
    viewport: { w: 0, h: 0 },
    gridModalOpen: false,
    visionModalOpen: false,
    bestiaryOpen: false,
    sheetOpen: false,
    roomSettingsOpen: false,
    optionalRulesOpen: false,
    tokenMenuId: null,
    doorMenuId: null,
    chestMenuId: null,
    chestPlace: false,
    chestModal: null,
    fogMode: { active: false, tool: 'brush', action: 'hide', brush: 2 },
    wallsMode: { active: false, tool: 'wall', start: null },
    lightMode: { active: false, kind: 'darkness', place: null },
  deploymentMode: { active: false, draw: false },
    drawMode: { active: false, color: DEFAULT_DRAW_COLOR },
    strokes: [],
    wallCandidates: null,
    movingTokens: {},
    dragGhost: null,
    dragPath: null,
    critHit: null,
    reactionOffer: null,
    promptOffer: null,
    rollAnim: null,
    rollMode: null,
    undoCounts: {},
    fxQueue: [],
}));

if (typeof window !== 'undefined') {
  (window as unknown as { __vtt: typeof useGameStore }).__vtt = useGameStore;
}
