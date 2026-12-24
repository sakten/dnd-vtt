import type {
  ActionCost,
  CharacterSheet,
  ChatMessage,
  PromptOffer,
  PromptResponse,
  Chest,
  ChestContents,
  DrawStroke,
  DeploymentSettings,
  ErrorPayload,
  FogState,
  GridSettings,
  InventoryDelta,
  ItemDef,
  LibraryItem,
  LightArea,
  LightAreaKind,
  MapLight,
  OptionalRules,
  Player,
  PlayerResources,
  ReactionOffer,
  Role,
  RollAnimPayload,
  RollKind,
  Scene,
  SpellDef,
  SpellFxPayload,
  Token,
  TokenFields,
  VisionSettings,
  Wall,
} from 'shared/domain';
import type { FoundPath } from 'shared/rules';
import type { ServerToClientEvents } from 'shared';
import type { Lang } from '../i18n';
import type { AppSocket } from '../net/socket';
import type { DiceRollFace } from '../domain/dice';
import type {
  Interaction,
  MultiTargetState,
  Point,
  ScatterState,
  SpellCastPayload,
  StartAimPayload,
  TargetingState,
} from '../domain/interaction';

export interface ViewState {
  x: number;
  y: number;
  scale: number;
}

export interface FogMode {
  active: boolean;
  tool: 'brush' | 'rect';
  action: 'hide' | 'reveal';
  brush: number;
}

export interface WallsMode {
  active: boolean;
  /** window — стеклянная стена: обзор сквозь неё проходит, проход блокируется. */
  tool: 'wall' | 'door' | 'window';
  /** Якорь текущей цепочки (последняя точка); null — цепочка завершена. */
  start: { x: number; y: number } | null;
}

export interface LightMode {
  active: boolean;
  kind: LightAreaKind;
  /** Режим размещения источника света; null — тянем прямоугольник области тьмы. */
  place: { bright: number; dim: number; color: string } | null;
}

export interface DrawMode {
  active: boolean;
  color: string;
}

export interface DeploymentMode {
  active: boolean;
  /** Идёт рисование одной зоны: после отпускания кисть выключается. */
  draw: boolean;
}

/** Штрих рисования в сторе: когда исчезнет (performance.now). */
export interface MapStroke extends DrawStroke {
  expiresAt: number;
}

/** Открытое окно содержимого сундука (содержимое приходит только по запросу с сервера). */
export interface ChestModalState {
  mapId: string;
  chestId: string;
  contents: ChestContents;
  busy: boolean;
}

export interface MovingToken {
  points: { x: number; y: number }[];
  duration: number;
  /** Свой поход: по завершении клиент фиксирует позицию на сервере. */
  own: boolean;
  /** Время старта/получения похода: поздний монтаж токена не проигрывает старое движение. */
  startedAt?: number;
  /** Число диагоналей на начало похода (чередование 5-10-5). */
  diagonalsBefore: number;
  /** Стоимость шагов из маршрута (местность/зоны: стена ×4, трудная ×2). */
  steps?: number[];
}

export interface CritHit {
  id: string;
  author: string;
  label?: string;
  total: number;
}

/** Косметический эффект применения в очереди: не стартовать раньше `notBefore` (мс, performance.now). */
export interface FxCast extends SpellFxPayload {
  notBefore: number;
  /** Когда эффект поставлен в очередь (performance.now): старые в фоне пропускаем. */
  queuedAt: number;
}

/** DM временно действует за офлайн-игрока: хранит его данные и снимок своего листа. */
export interface DmActing {
  playerId: string;
  playerName: string;
  tokenId: string;
  libraryItemId: string;
  savedSheet: CharacterSheet | null;
  savedResources: PlayerResources | null;
  savedCurrentCharacterId: string | null;
}

export interface GameState {
  socket: AppSocket | null;
  /** Снятие моста сокета (слушатели + heartbeat) для `disposeSocket`. */
  socketDispose: (() => void) | null;
  connected: boolean;
  /** Последняя попытка подключения завершилась ошибкой (для экрана входа). */
  connectError: boolean;
  selfId: string | null;
  roomCode: string | null;
  roomName: string | null;
  role: Role;
  /** Язык интерфейса (i18n). */
  lang: Lang;
  /** Режим тестов комнаты: у всех игроков права ведущего. */
  testMode: boolean;
  /** Опциональные правила комнаты (DM): «Окружение» и т.п. */
  optionalRules: OptionalRules;
  /** Кастомные заклинания комнаты (`CUSTOM:`, R16 срез 5) — видны всем игрокам. */
  customSpecs: SpellDef[];
  /** Кастомные предметы комнаты (зелья конструктора, `CUSTOM:`) — видны всем игрокам. */
  customItems: ItemDef[];
  players: Player[];
  scene: Scene;
  viewMapId: string | null;
  library: LibraryItem[];
  sheet: CharacterSheet | null;
  /** Последнее точечное изменение инвентаря (передача предмета) для вливания в черновик. */
  sheetDelta: { seq: number; delta: InventoryDelta } | null;
  resources: PlayerResources | null;
  currentCharacterId: string | null;
  /** Реальный DM управляет офлайн-игроком (лист/ресурсы подменены). */
  dmActing: DmActing | null;
  chat: ChatMessage[];
  chatError: string | null;
  joinError: string | null;
  /** Активное взаимодействие с картой (цель/область/мульти-цели), не более одного. */
  interaction: Interaction | null;
  selectedTokenId: string | null;
  hoverTokenId: string | null;
  draggingTokenId: string | null;
  view: ViewState;
  viewport: { w: number; h: number };
  gridModalOpen: boolean;
  visionModalOpen: boolean;
  bestiaryOpen: boolean;
  /** Открыта карточка персонажа (клик по портрету в панели действий / кнопка в чате). */
  sheetOpen: boolean;
  /** Открыта модалка настроек комнаты (только реальный DM). */
  roomSettingsOpen: boolean;
  /** Открыто окно опциональных правил (только реальный DM). */
  optionalRulesOpen: boolean;
  tokenMenuId: string | null;
  /** Дверь, у которой открыт мини-UI (id стены). */
  doorMenuId: string | null;
  /** Сундук, у которого открыт мини-UI. */
  chestMenuId: string | null;
  /** Режим установки сундука (DM): следующий клик по карте ставит сундук. */
  chestPlace: boolean;
  /** Открытое окно содержимого сундука. */
  chestModal: ChestModalState | null;
  fogMode: FogMode;
  wallsMode: WallsMode;
  lightMode: LightMode;
  drawMode: DrawMode;
  deploymentMode: DeploymentMode;
  /** Эфемерные штрихи рисования (видит вся комната, гаснут через 10 с). */
  strokes: MapStroke[];
  critHit: CritHit | null;
  /** Активные окна реакций (R1). */
  reactionOffer: ReactionOffer | null;
  /** Общее окно выбора (отскок, Empowered Spell и подобные). */
  promptOffer: PromptOffer | null;
  /** Анимация выпавших d20 (по личному шансу): взятые кубики подсвечены, отброшенные тускнеют. */
  rollAnim: { id: string; dice: DiceRollFace[]; startedAt: number } | null;
  /** Косметический эффект применения в очереди: не стартовать раньше `notBefore` (мс, performance.now). */
  fxQueue: FxCast[];
  /** Галка Adv/Dis над ROLL: применяется к следующему своему броску, включая чеки в игре. */
  rollMode: 'a' | 'd' | null;
  /** Доступные откаты боевых действий по картам (0..3); сервер шлёт только счётчик. */
  undoCounts: Record<string, number>;

  init: () => void;
  /** Снять мост и отключить сокет (HMR/тесты/выход из комнаты в будущем). */
  disposeSocket: () => void;
  joinRoom: (code: string, name: string) => void;
  sendChat: (text: string) => void;
  rollDice: (expression: string, label?: string, meta?: { rollKind?: RollKind; subject?: string }) => void;
  rollAttack: (payload: {
    tokenId?: string;
    targetId?: string;
    attackIndex: number;
    advantage?: 'a' | 'd';
  }) => void;
  setSheet: (sheet: CharacterSheet, base: CharacterSheet) => void;
  /** Передать предмет из рюкзака другому игроку (сервер проверит правила и пришлёт ошибку в чат). */
  giveItem: (toPlayerId: string, itemId: string, qty: number) => void;
  /** DM: взять управление офлайн-игроком по его токену. */
  startDmActing: (mapId: string, tokenId: string) => void;
  /** DM: выйти из управления и вернуть свой лист/ресурсы. */
  stopDmActing: () => void;
  updateResources: (updater: (resources: PlayerResources) => PlayerResources) => void;
  /** Отдых: восстановление и (для долгого) чистку эффектов считает сервер. */
  rest: (type: 'short' | 'long') => void;
  /** Магическое восстановление: сервер проверяет бюджет и возвращает ячейки. */
  arcaneRecovery: (slots: { level: number; count: number }[]) => void;
  setCurrentCharacter: (libraryItemId: string | null) => void;
  rollHitDie: (die: number) => void;
  rollDeathSave: (expression: string) => void;
  removePlayer: (id: string) => void;
  /** Добавить карту; grid — сразу задать её сетку (авто-выравнивание). */
  addMap: (name: string, url: string, width: number, height: number, grid?: GridSettings) => void;
  removeMap: (id: string) => void;
  renameMap: (id: string, name: string) => void;
  switchMap: (id: string) => void;
  bringMap: (id: string) => void;
  addLibraryItem: (fields: TokenFields) => void;
  updateLibraryItem: (id: string, patch: Partial<LibraryItem>) => void;
  removeLibraryItem: (id: string) => void;
  /** Патч сетки карты (по умолчанию — активной); без карт — дефолт комнаты. */
  updateGrid: (patch: Partial<GridSettings>, mapId?: string) => void;
  /** Открыть/закрыть дверь на активной карте (права проверит сервер). */
  toggleDoor: (wallId: string) => void;
  /** Настройки двери (только DM): «только для ведущего» и Сл взлома. */
  updateDoor: (mapId: string, wallId: string, patch: { dmOnly?: boolean; pickDc?: number }) => void;
  addTokenAt: (libraryItemId: string, x: number, y: number) => void;
  removeToken: (id: string) => void;
  moveToken: (id: string, x: number, y: number) => void;
  /** Начать поход по пути: анимация у всех, позиция фиксируется по завершении. */
  startTokenWalk: (id: string, path: FoundPath) => void;
  /** Завершить поход: свой клиент фиксирует позицию/учёт на сервере. */
  finishTokenWalk: (id: string, walked: { x: number; y: number }[]) => void;
  /** Шаг похода: сервер обрабатывает вход/выход зон. */
  stepTokenWalk: (id: string, x: number, y: number) => void;
  clearMoving: (id: string) => void;
  /** Анимируемые перемещения токенов (у всех клиентов). */
  movingTokens: Record<string, MovingToken>;
  /** Прозрачная копия на старте перетаскивания (локально у тянущего). */
  dragGhost: { id: string; x: number; y: number } | null;
  setDragGhost: (ghost: { id: string; x: number; y: number } | null) => void;
  /** Маршрут текущего перетаскивания (превью, локально у тянущего). */
  dragPath: FoundPath | null;
  setDragPath: (path: FoundPath | null) => void;
  lockToken: (id: string, lock: boolean) => void;
  /** Изменить высоту полёта: вверх (0→15) или вниз (15→0). */
  flyToken: (id: string, direction: 'up' | 'down') => void;
  setTokenFields: (id: string, patch: Partial<Token>) => void;
  /** Принять форму Wild Shape по ключу известной формы (сервер проверит права и ресурс). */
  shapeToken: (id: string, formKey: string) => void;
  /** Вернуться в свою форму (Wild Shape/Polymorph). */
  revertShape: (id: string) => void;
  setView: (view: ViewState) => void;
  setViewport: (v: { w: number; h: number }) => void;
  /** Сменить язык интерфейса (RU/EN); выбор сохраняется в localStorage. */
  setLang: (lang: Lang) => void;
  setSelected: (id: string | null) => void;
  /** Войти в режим выбора цели для способности/заклинания/атаки. */
  startTargeting: (targeting: TargetingState) => void;
  cancelTargeting: () => void;
  /** Сбросить любой активный режим взаимодействия (Esc/отмена). */
  cancelInteraction: () => void;
  /** Клик по цели: применяет способность по выбранному токену. */
  resolveTargeting: (targetId: string) => void;
  /** Выбор состояния для снятия (Lesser/Greater Restoration). */
  chooseCondition: (key: string) => void;
  cancelCondition: () => void;
  setDragging: (id: string | null) => void;
  setGridModalOpen: (open: boolean) => void;
  setVisionModalOpen: (open: boolean) => void;
  setBestiaryOpen: (open: boolean) => void;
  setSheetOpen: (open: boolean) => void;
  setRoomSettingsOpen: (open: boolean) => void;
  setOptionalRulesOpen: (open: boolean) => void;
  /** Сменить режим тестов (сервер применяет только от реального DM). */
  setRoomSettings: (testMode: boolean) => void;
  /** Сменить опциональные правила (сервер применяет только от реального DM). */
  setOptionalRules: (rules: OptionalRules) => void;
  /** Импорт кастомного заклинания (сервер применяет только от реального DM). */
  importCustomSpell: (json: string) => void;
  /** Удаление кастомного заклинания комнаты (только реальный DM). */
  removeCustomSpell: (key: string) => void;
  setTokenMenu: (id: string | null) => void;
  setDoorMenu: (id: string | null) => void;
  onChestsUpdate: (payload: { mapId: string; chests: Chest[] }) => void;
  onChestChanged: (payload: { mapId: string; chestId: string }) => void;
  addChest: (mapId: string, x: number, y: number) => void;
  removeChest: (mapId: string, chestId: string) => void;
  updateChest: (mapId: string, chestId: string, patch: { dmOnly?: boolean; pickDc?: number }) => void;
  /** Открыть/закрыть сундук на активной карте (права проверит сервер). */
  toggleChest: (chestId: string) => void;
  setChestMenu: (id: string | null) => void;
  setChestPlace: (active: boolean) => void;
  /** Запросить содержимое сундука и открыть окно (игроку — только открытый рядом). */
  openChestView: (mapId: string, chestId: string) => void;
  closeChestModal: () => void;
  takeChestItem: (itemId: string) => void;
  takeAllChestItems: () => void;
  putChestItem: (itemKey: string, qty?: number) => void;
  removeChestItem: (itemId: string) => void;
  setFogMode: (patch: Partial<FogMode>) => void;
  updateFog: (mapId: string, fog: FogState) => void;
  setWallsMode: (patch: Partial<WallsMode>) => void;
  updateWalls: (mapId: string, walls: Wall[]) => void;
  updateVision: (mapId: string, vision: VisionSettings) => void;
  setLightMode: (patch: Partial<LightMode>) => void;
  updateAreas: (mapId: string, areas: LightArea[]) => void;
  /** Размещённые источники света карты (DM; свет и тени считаются как у заклинаний). */
  updateLights: (mapId: string, lights: MapLight[]) => void;
  setDeploymentMode: (patch: Partial<DeploymentMode>) => void;
  updateDeployment: (mapId: string, deployment: DeploymentSettings) => void;
  setDrawMode: (patch: Partial<DrawMode>) => void;
  /** Добавить свой штрих: сразу локально и на сервер (остальным). */
  commitStroke: (points: { x: number; y: number }[]) => void;
  /** Получен штрих от другого клиента (или эхо) — в стор с временем жизни. */
  onDrawStroke: (payload: DrawStroke) => void;
  /** Убрать истёкшие штрихи. */
  pruneStrokes: () => void;
  /** Кандидаты авто-поиска стен (превью до применения). */
  wallCandidates: Wall[] | null;
  setWallCandidates: (walls: Wall[] | null) => void;
  startCombat: () => void;
  endCombat: () => void;
  addCombatant: (tokenId: string) => void;
  addMapCombatants: () => void;
  removeCombatant: (id: string) => void;
  updateCombatant: (id: string, patch: { name?: string; initiative?: number; bonus?: string }) => void;
  moveCombatant: (id: string, toIndex: number) => void;
  rollInitiative: (id?: string) => void;
  clearCombat: () => void;
  endTurn: () => void;
  setTurn: (id: string) => void;
  /** DM: откатить последнее боевое действие на текущей карте. */
  combatUndo: () => void;
  runAction: (
    tokenId: string,
    actionId: string,
    extra?: {
      targetIds?: string[];
      attackIndex?: number;
      advantage?: 'a' | 'd';
      slot?: ActionCost;
      offhand?: boolean;
      cleave?: boolean;
      featureAmount?: number;
      variant?: string;
      itemCharges?: number;
      condition?: string;
      origin?: Point;
      direction?: Point;
      placements?: { targetId: string; x: number; y: number }[];
    }
  ) => void;
  castSpell: (payload: SpellCastPayload) => void;
  startAim: (payload: StartAimPayload) => void;
  /** Ведение области за курсором (с клампом по дистанции). */
  aimToCursor: (cursor: { x: number; y: number }) => void;
  cancelAim: () => void;
  confirmAim: () => void;
  /** Тонкая стена цепочкой: завершить постановку и скастовать (≥1 панели). */
  finishWall: () => void;
  /** Тонкая стена: переключить сторону выталкивания (авто → A → B). */
  cycleWallPush: () => void;
  skipPassenger: () => void;
  /** Досрочно прекратить концентрацию персонажа. */
  endConcentration: (tokenId: string) => void;
  /** Быстрое изменение HP токена (DM): delta>0 — лечение, <0 — урон. */
  adjustTokenHp: (tokenId: string, delta: number) => void;
  /** Выбор цели на каждый снаряд; когда все выбраны — каст. */
  startMultiTarget: (payload: Omit<MultiTargetState, 'targets'>) => void;
  addMultiTarget: (targetId: string) => void;
  /** Применить выбранных целей меньше максимума. */
  finishMultiTarget: () => void;
  cancelMultiTarget: () => void;
  /** Scatter: до N целей, затем точка назначения на каждую (последний клик кастует). */
  startScatter: (payload: Omit<ScatterState, 'phase' | 'targets' | 'placements'>) => void;
  toggleScatterTarget: (targetId: string) => void;
  scatterToPlaces: () => void;
  /** «Назад»: точки сбрасываются, возврат к выбору целей. */
  scatterBack: () => void;
  placeScatterPoint: (point: { x: number; y: number }) => void;
  setHoverToken: (id: string | null) => void;
  fitView: () => void;
  onConnected: () => void;
  onConnectError: () => void;
  onDisconnected: () => void;
  onJoinError: (message: string) => void;
  onRoomJoined: (payload: Parameters<ServerToClientEvents['room:joined']>[0]) => void;
  onRoomRenamed: (payload: Parameters<ServerToClientEvents['room:renamed']>[0]) => void;
  onRoomSettings: (payload: Parameters<ServerToClientEvents['room:settings']>[0]) => void;
  onCustomSpecs: (customSpecs: SpellDef[]) => void;
  onCustomItems: (customItems: ItemDef[]) => void;
  importCustomItem: (json: string) => void;
  removeCustomItem: (key: string) => void;
  onRoomClosed: (message: string) => void;
  onPlayersUpdate: (players: Player[]) => void;
  onMapsUpdate: (payload: Parameters<ServerToClientEvents['maps:update']>[0]) => void;
  onMapsSync: (payload: Parameters<ServerToClientEvents['maps:sync']>[0]) => void;
  onMapBring: (payload: Parameters<ServerToClientEvents['map:bring']>[0]) => void;
  onFogUpdate: (payload: Parameters<ServerToClientEvents['fog:update']>[0]) => void;
  onWallsUpdate: (payload: Parameters<ServerToClientEvents['walls:update']>[0]) => void;
  onVisionUpdate: (payload: Parameters<ServerToClientEvents['vision:update']>[0]) => void;
  onAreasUpdate: (payload: Parameters<ServerToClientEvents['areas:update']>[0]) => void;
  onLightsUpdate: (payload: Parameters<ServerToClientEvents['lights:update']>[0]) => void;
  onDeploymentUpdate: (payload: Parameters<ServerToClientEvents['deployment:update']>[0]) => void;
  onZonesUpdate: (payload: Parameters<ServerToClientEvents['zones:update']>[0]) => void;
  onGridUpdate: (payload: { mapId: string; grid: GridSettings }) => void;
  onLibraryUpdate: (library: LibraryItem[]) => void;
  onCombatUpdate: (payload: Parameters<ServerToClientEvents['combat:update']>[0]) => void;
  onUndoState: (payload: Parameters<ServerToClientEvents['undo:state']>[0]) => void;
  onTokenAdd: (payload: Parameters<ServerToClientEvents['token:add']>[0]) => void;
  onTokenUpdate: (payload: Parameters<ServerToClientEvents['token:update']>[0]) => void;
  onTokenRemove: (payload: Parameters<ServerToClientEvents['token:remove']>[0]) => void;
  onTokenWalk: (payload: Parameters<ServerToClientEvents['token:walk']>[0]) => void;
  onChatMessage: (message: ChatMessage) => void;
  onChatCancelled: (ids: string[]) => void;
  onChatError: (payload: ErrorPayload | string) => void;
  onSheetUpdate: (payload: Parameters<ServerToClientEvents['sheet:update']>[0]) => void;
  onResourcesUpdate: (resources: PlayerResources) => void;
  onCharacterUpdate: (payload: Parameters<ServerToClientEvents['character:update']>[0]) => void;
  onReactionOffer: (offer: ReactionOffer) => void;
  onReactionClose: (payload: { id: string }) => void;
  respondReaction: (id: string, optionId: string | null) => void;
  forceSkipReaction: (id: string) => void;
  onPromptOffer: (offer: PromptOffer) => void;
  onPromptClose: (payload: { id: string }) => void;
  respondPrompt: (id: string, response: PromptResponse) => void;
  /** Показ анимации d20 (значение уже брошено сервером). */
  onRollAnim: (payload: RollAnimPayload) => void;
  /** Личная настройка: шанс 0–100 показать анимацию d20. */
  setRollAnimChance: (value: number) => void;
  clearRollAnim: () => void;
  /** Установить/сбросить режим преимущества для следующего броска. */
  setRollMode: (mode: 'a' | 'd' | null) => void;
  /** Получен косметический эффект применения (fx:play). */
  onFxPlay: (payload: SpellFxPayload) => void;
  /** Эффект проигран — убрать из очереди. */
  dequeueFx: (id: string) => void;
  /** Очистить очередь (вкладка ушла в фон — копить нечего). */
  clearFxQueue: () => void;
}

export type StoreSet = (partial: Partial<GameState> | ((state: GameState) => Partial<GameState>)) => void;
export type StoreGet = () => GameState;
export type Slice<T> = (set: StoreSet, get: StoreGet) => T;
