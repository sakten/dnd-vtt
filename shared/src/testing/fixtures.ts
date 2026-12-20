/**
 * Общие фабрики доменных объектов для тестов client/server.
 * Только данные `shared/domain`, без Node/DOM и без тестовых фреймворков.
 */
import {
  DEFAULT_GRID,
  DEFAULT_SPEED,
  defaultDeployment,
  defaultFog,
  emptyCombatState,
  type GridSettings,
  type MapInfo,
  type PlayerResources,
  type Scene,
  type Token,
} from '../domain';

/** Токен с дефолтами для тестов (клетка 50 фт: w/h = 50). */
export function makeToken(id: string, overrides: Partial<Token> = {}): Token {
  return {
    id,
    libraryItemId: '',
    name: id,
    description: '',
    imageUrl: '',
    cells: 1,
    round: false,
    initiativeBonus: '',
    isPlayerToken: false,
    owner: '',
    attacks: [],
    ac: '',
    hpMax: '',
    showStats: false,
    canInteract: false,
    x: 0,
    y: 0,
    w: 50,
    h: 50,
    scale: 1,
    rotation: 0,
    z: 0,
    visible: true,
    ownerId: '',
    lockedBy: null,
    hpCurrent: 0,
    hpTemp: 0,
    faction: 'neutral',
    speed: DEFAULT_SPEED,
    senses: [],
    conditions: [],
    effects: [],
    damageDefenses: [],
    ...overrides,
  };
}

export function makeMap(id: string, tokens: Token[] = [], grid: GridSettings = DEFAULT_GRID): MapInfo {
  return {
    id,
    name: id,
    url: '',
    width: 500,
    height: 500,
    tokens,
    zones: [],    walls: [],
    chests: [],
    vision: { los: false, darkness: false },
    lightAreas: [],
    lights: [],
    deployment: defaultDeployment(),
    fog: defaultFog(grid),
    grid,
    combat: emptyCombatState(),
  };
}

export function makeScene(maps: MapInfo[] = [makeMap('m1'), makeMap('m2')], activeMapId: string | null = 'm1'): Scene {
  return { maps, activeMapId, grid: { ...DEFAULT_GRID } };
}

/** Ресурсы игрока с дефолтами. */
export function makeResources(overrides: Partial<PlayerResources> = {}): PlayerResources {
  return {
    rev: 0,
    hp: { current: 0, max: 0, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    hitDice: [],
    spellSlots: [],
    pact: { current: 0, max: 0, level: 0 },
    resources: [],
    notes: '',
    ...overrides,
  };
}
