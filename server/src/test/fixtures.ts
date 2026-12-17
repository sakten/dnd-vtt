import {
  DEFAULT_GRID,
  defaultDeployment,
  defaultFog,
  emptyCombatState,
  emptyTurnState,
  type Token,
} from 'shared/domain';
import type { Room } from '../roomTypes';

export { makeResources, makeToken } from 'shared/testing';

function baseRoom(tokens: Token[], controllers: Record<string, string>, combat = emptyCombatState()): Room {
  return {
    code: 'TEST',
    name: 'T',
    scene: {
      maps: [
        {
          id: 'm1',
          name: 'M',
          url: '',
          width: 0,
          height: 0,
          tokens,
          zones: [],          walls: [],
          chests: [],
          vision: { los: false, darkness: false },
          lightAreas: [],
          lights: [],
          deployment: defaultDeployment(),
          fog: defaultFog(DEFAULT_GRID),
          grid: { ...DEFAULT_GRID },
          combat,
        },
      ],
      activeMapId: 'm1',
      grid: { ...DEFAULT_GRID },
    },
    library: [],
    sheets: {},
    chat: [],
    players: [],
    nextZ: 0,
    resources: {},
    chestItems: {},
    controllers,
    customSpecs: [],
    customItems: [],
    testMode: false,
    optionalRules: { surrounded: false, fogSight: 0 },
  };
}

/** Комната без боя; любые поля можно переопределить. */
export function makeRoom(overrides: Partial<Room> = {}): Room {
  return { ...baseRoom([], {}), ...overrides };
}

/** Комната с активным боем (инициатива e1/t1) — для тестов хендлеров. */
export function makeCombatRoom(tokens: Token[], controllers: Record<string, string> = {}): Room {
  const combat = {
    ...emptyCombatState(),
    active: true,
    round: 1,
    currentIndex: 0,
    entries: [{ id: 'e1', tokenId: 't1', name: 'A', imageUrl: '', initiative: 10, bonus: '' }],
    turns: { e1: { ...emptyTurnState(30), movementUsed: 0 } },
  };
  return baseRoom(tokens, controllers, combat);
}
