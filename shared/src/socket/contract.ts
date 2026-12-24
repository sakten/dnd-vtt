import type { ActionCost, FlexCastMode, MetamagicCast, ReactionOffer } from '../domain/actions';
import type { PromptOffer, PromptResponse } from '../domain/prompts';
import type { ChatMessage, ErrorPayload, RollKind } from '../domain/chat';
import type { SpellFxPayload } from '../domain/fx';
import type { CombatState } from '../domain/combat';
import type { Player, RollAnimPayload, RoomView, OptionalRules } from '../domain/room';
import type { SpellDef } from '../domain/spell';
import type { ChestContents, InventoryDelta, InventoryItem, ItemDef } from '../domain/items';
import type { Chest, FogState, GridSettings, LightArea, MapInfo, MapLight, VisionSettings, Wall, DrawStroke, DeploymentSettings } from '../domain/scene';
import type { CharacterSheet, PlayerResources } from '../domain/sheet';
import type { LibraryItem, Token, TokenFields } from '../domain/token';

/** Ошибка ack-ответа: единый контракт для всех клиентских запросов. */
export type AckError = { error: ErrorPayload };

/** Успешный ack: `ok: true` плюс данные конкретного события. */
export type Ack<T = Record<never, never>> = (res: ({ ok: true } & T) | AckError) => void;

/** Ack со своим успешным payload без обязательного `ok` (admin:list). */
export type AckList<T> = (res: T | AckError) => void;

export interface ServerToClientEvents {
  'room:joined': (payload: {
    room: RoomView;
    selfId: string;
    sheet: CharacterSheet | null;
    resources: PlayerResources | null;
  }) => void;
  'room:renamed': (payload: { name: string }) => void;
  /** Настройки комнаты (режим тестов, опциональные правила). */
  'room:settings': (payload: { testMode: boolean; optionalRules: OptionalRules }) => void;
  /** Кастомные заклинания комнаты (R16 срез 5): импорт/удаление DM, видно всем. */
  'room:customSpecs': (customSpecs: SpellDef[]) => void;
  /** Кастомные предметы комнаты (зелья конструктора): импорт/удаление DM, видно всем. */
  'room:customItems': (customItems: ItemDef[]) => void;
  'sheet:update': (payload: { sheet: CharacterSheet; inventoryDelta?: InventoryDelta }) => void;
  'resources:update': (resources: PlayerResources) => void;
  'character:update': (payload: { playerId: string; libraryItemId: string | null }) => void;
  'maps:update': (payload: { maps: MapInfo[]; activeMapId: string | null }) => void;
  /** Полная синхронизация карт без сброса UI/камеры (откат боевого действия). */
  'maps:sync': (payload: { maps: MapInfo[]; activeMapId: string | null }) => void;
  'map:bring': (payload: { activeMapId: string }) => void;
  'fog:update': (payload: { mapId: string; fog: FogState }) => void;
  'walls:update': (payload: { mapId: string; walls: Wall[] }) => void;
  /** Сундуки карты (состояние/настройки/удаление; содержимое сюда не входит). */
  'chests:update': (payload: { mapId: string; chests: Chest[] }) => void;
  /** Содержимое сундука изменилось: открытые окна перезапрашивают его через chest:view. */
  'chest:changed': (payload: { mapId: string; chestId: string }) => void;
  'vision:update': (payload: { mapId: string; vision: VisionSettings }) => void;
  'areas:update': (payload: { mapId: string; lightAreas: LightArea[] }) => void;
  /** Размещённые DM источники света карты. */
  'lights:update': (payload: { mapId: string; lights: MapLight[] }) => void;
  /** Настройки расстановки карты (скрытие до токена и зоны). */
  'deployment:update': (payload: { mapId: string; deployment: DeploymentSettings }) => void;
  /** Зоны/области заклинаний карты (без полного снапшота сцены). */
  'zones:update': (payload: { mapId: string; zones: MapInfo['zones'] }) => void;
  'library:update': (library: LibraryItem[]) => void;
  'combat:update': (payload: { mapId: string; combat: CombatState }) => void;
  'grid:update': (payload: { mapId: string; grid: GridSettings }) => void;
  'token:add': (payload: { mapId: string; token: Token }) => void;
  'token:update': (payload: { mapId: string; token: Token }) => void;
  'token:remove': (payload: { mapId: string; id: string }) => void;
  /** Токен пошёл по пути: клиенты анимируют (позиция станет авторитетной по token:move). */
  'token:walk': (payload: { mapId: string; id: string; path: { x: number; y: number }[]; moveId?: string }) => void;
  'chat:message': (message: ChatMessage) => void;
  /** Сообщения отменённого боевого действия помечаются «отменено». */
  'chat:cancelled': (ids: string[]) => void;
  'chat:error': (payload: ErrorPayload | string) => void;
  /** Сколько боевых действий можно откатить на карте (0..3). */
  'undo:state': (payload: { mapId: string; count: number }) => void;
  'players:update': (players: Player[]) => void;
  /** Окно реакции для контролёра токена (или DM для NPC). */
  'reaction:offer': (offer: ReactionOffer) => void;
  /** Окно закрыто (ответили/таймаут/скип). */
  'reaction:close': (payload: { id: string }) => void;
  /** Общее окно выбора по ходу резолва (отскок, переброс урона и т.п.). */
  'prompt:offer': (offer: PromptOffer) => void;
  /** Окно закрыто (ответили/таймаут/отмена). */
  'prompt:close': (payload: { id: string }) => void;
  /** Показать анимацию d20 бросающему игроку (шанс задан в его настройке). */
  'roll:anim': (payload: RollAnimPayload) => void;
  /** Косметический эффект применения (заклинание/черта/способность монстра). */
  'fx:play': (payload: SpellFxPayload) => void;
  /** Эфемерный штрих рисования на карте (виден всем, у клиентов гаснет через 10 с). */
  'draw:stroke': (payload: DrawStroke) => void;
  'player:kicked': () => void;
  'room:deleted': () => void;
  'pong': () => void;
}

export interface ClientToServerEvents {
  'room:create': (
    payload: { name: string; clientId: string; adminToken?: string; roomName?: string; test?: boolean },
    cb: Ack
  ) => void;
  'room:join': (
    payload: { code: string; name: string; clientId: string },
    cb: Ack
  ) => void;
  /** Смена настроек комнаты (режим тестов, опциональные правила); сервер проверяет реального DM. */
  'room:settings:set': (payload: { testMode?: boolean; optionalRules?: Partial<OptionalRules> }) => void;
  /** Импорт кастомного заклинания (только DM): JSON полной записи или копии `extends`+`patch`. */
  'custom:import': (payload: { json: string }) => void;
  /** Удаление кастомного заклинания комнаты (только DM). */
  'custom:remove': (key: string) => void;
  /** Импорт/сохранение кастомного предмета комнаты (зелье конструктора, только DM): JSON полной записи. */
  'customItem:import': (payload: { json: string }) => void;
  /** Удаление кастомного предмета комнаты (только DM). */
  'customItem:remove': (key: string) => void;
  'map:add': (payload: { name: string; url: string; width: number; height: number; grid?: GridSettings }) => void;
  'map:remove': (id: string) => void;
  'map:rename': (payload: { id: string; name: string }) => void;
  'map:bring:request': (id: string) => void;
  'fog:update': (payload: { mapId: string; fog: FogState }) => void;
  'walls:update': (payload: { mapId: string; walls: Wall[] }) => void;
  'vision:update': (payload: { mapId: string; vision: VisionSettings }) => void;
  'areas:update': (payload: { mapId: string; lightAreas: LightArea[] }) => void;
  'lights:update': (payload: { mapId: string; lights: MapLight[] }) => void;
  'deployment:update': (payload: { mapId: string; deployment: DeploymentSettings }) => void;
  'library:add': (payload: TokenFields) => void;
  'library:patch': (payload: { id: string; patch: Partial<LibraryItem> }) => void;
  'library:remove': (id: string) => void;
  'combat:start': (payload: { mapId: string }) => void;
  'combat:end': (payload: { mapId: string }) => void;
  'combat:add': (payload: { mapId: string; tokenId: string }) => void;
  'combat:addMap': (payload: { mapId: string }) => void;
  'combat:remove': (payload: { mapId: string; id: string }) => void;
  'combat:entryUpdate': (payload: {
    mapId: string;
    id: string;
    patch: { name?: string; initiative?: number; bonus?: string };
  }) => void;
  'combat:move': (payload: { mapId: string; id: string; toIndex: number }) => void;
  'combat:roll': (payload: { mapId: string; id?: string }) => void;
  'combat:clear': (payload: { mapId: string }) => void;
  'combat:endTurn': (payload: { mapId: string; turnSeq?: number }) => void;
  'combat:setTurn': (payload: { mapId: string; id?: string; index?: number }) => void;
  'combat:setMovement': (payload: {
    mapId: string;
    tokenId: string;
    used: number;
    diagonals?: number;
    /** Ломаная пути (мировые координаты) для проверки атак по возможности. */
    path?: { x: number; y: number }[];
  }) => void;
  /** Отменить последнее боевое действие (только DM, в активном бою, до 3 действий). */
  'combat:undo': (payload: { mapId: string }) => void;
  'grid:update': (payload: { mapId: string; grid: GridSettings }) => void;
  /** Открыть/закрыть дверь (DM — всегда; игрок — контролируемый токен в 5 фт). */
  'door:toggle': (payload: { mapId: string; wallId: string; advantage?: 'a' | 'd' }) => void;
  /** Штрих рисования: сервер валидирует и раздаёт остальным (без персиста). */
  'draw:stroke': (payload: DrawStroke) => void;
  /** Настройки двери (только DM): «только для ведущего» и Сл взлома. */
  'door:update': (payload: { mapId: string; wallId: string; patch: { dmOnly?: boolean; pickDc?: number } }) => void;
  /** Поставить сундук на клетку (только DM). */
  'chest:add': (payload: { mapId: string; x: number; y: number }) => void;
  /** Удалить сундук (только DM). */
  'chest:remove': (payload: { mapId: string; chestId: string }) => void;
  /** Настройки сундука (только DM): «только для ведущего» и Сл взлома. */
  'chest:update': (payload: { mapId: string; chestId: string; patch: { dmOnly?: boolean; pickDc?: number } }) => void;
  /** Открыть/закрыть сундук (DM — всегда; игрок — только закрыть→открыть, рядом и вне боя). */
  'chest:toggle': (payload: { mapId: string; chestId: string; advantage?: 'a' | 'd' }) => void;
  /** Содержимое сундука: DM — всегда, игрок — по открытому сундуку с соседней клетки вне боя. */
  'chest:view': (payload: { mapId: string; chestId: string }, cb: Ack<{ contents: ChestContents }>) => void;
  /** Забрать стопку или всё содержимое в лист персонажа. */
  'chest:take': (
    payload: { mapId: string; chestId: string; itemId?: string; all?: boolean },
    cb: Ack<{ contents: ChestContents }>
  ) => void;
  /** DM кладёт предмет в сундук (с количеством для стопки). */
  'chest:put': (
    payload: { mapId: string; chestId: string; itemKey: string; qty?: number },
    cb: Ack<{ contents: ChestContents }>
  ) => void;
  /** DM убирает предмет из сундука. */
  'chest:removeItem': (
    payload: { mapId: string; chestId: string; itemId: string },
    cb: Ack<{ contents: ChestContents }>
  ) => void;
  'player:remove': (payload: { id: string }) => void;
  'token:create': (payload: { mapId: string; libraryItemId: string; x: number; y: number }) => void;
  'token:move': (payload: { mapId: string; id: string; x: number; y: number }) => void;
  /** Начало похода токена по пути (анимация у всех; позицию фиксирует token:move). */
  'token:walk': (payload: { mapId: string; id: string; path: { x: number; y: number }[]; moveId?: string }) => void;
  /** Шаг похода по клетке: сервер обрабатывает вход/выход зон (без рассылки позиции). */
  'token:step': (payload: { mapId: string; id: string; x: number; y: number }) => void;
  'token:lock': (payload: { mapId: string; id: string; lock: boolean }) => void;
  /** Изменить высоту полёта: вверх (0→15) или вниз (15→0), 15 фт движения в бою. */
  'token:fly': (payload: { mapId: string; id: string; direction: 'up' | 'down' }) => void;
  'token:patch': (payload: { mapId: string; id: string; patch: Partial<Token> }) => void;
  /** Инвентарь монстра/NPC-токена (только DM; у персонажей — инвентарь листа). */
  'token:inventory': (payload: { mapId: string; id: string; inventory: InventoryItem[] }) => void;
  /** Быстрое изменение HP токена (только DM): delta>0 — лечение, <0 — урон. */
  'token:hp': (payload: { mapId: string; id: string; delta: number }) => void;
  /** DM применяет любое зелье к любому токену без списания из инвентаря и траты хода. */
  'token:applyPotion': (payload: { mapId: string; tokenId: string; itemKey: string }) => void;
  'token:remove': (payload: { mapId: string; id: string }) => void;
  /** Принять форму Wild Shape (друид, известная форма из листа). */
  'token:shape': (payload: { mapId: string; id: string; formKey: string }) => void;
  /** Вернуться в свою форму (Wild Shape/Polymorph). */
  'token:revert': (payload: { mapId: string; id: string }) => void;
  'chat:send': (text: string) => void;
  'dice:roll': (payload: {
    expression: string;
    label?: string;
    rollKind?: RollKind;
    subject?: string;
  }) => void;
  'dice:attack': (payload: {
    tokenId?: string;
    targetId?: string;
    attackIndex: number;
    advantage?: 'a' | 'd';
  }) => void;
  /** Личная настройка: шанс 0–100 показать анимацию d20 при атаках и проверках. */
  'player:rollAnimChance': (payload: { value: number }) => void;
  'action:use': (payload: {
    mapId: string;
    tokenId: string;
    actionId: string;
    targetIds?: string[];
    attackIndex?: number;
    advantage?: 'a' | 'd';
    slot?: ActionCost;
    /** Атака второй рукой (Light/Nick): урон без модификатора характеристики (кроме отрицательного). */
    offhand?: boolean;
    /** Прорубающее (Cleave): вторая цель последнего попадания этим оружием. */
    cleave?: boolean;
    /** Точка привязки области (мировые координаты) для способностей-областей. */
    origin?: { x: number; y: number };
    /** Направление конуса/линии (мировая точка). */
    direction?: { x: number; y: number };
    /** Telekinesis: точка назначения для выбранной цели (мировые координаты). */
    placements?: { targetId: string; x: number; y: number }[];
    /** Выбор количества ресурса (Sharpen the Blade: 1–3 ки). */
    featureAmount?: number;
    /** Выбор варианта применения черты (Обольщающая магия: «charmed»/«frightened»). */
    variant?: string;
    /** Активный предмет: сколько зарядов потратить (апкаст жезла: 1–3). */
    itemCharges?: number;
    /** Выбор состояния для снятия (активный предмет: Малое восстановление). */
    condition?: string;
  }) => void;
  'spell:cast': (payload: {
    mapId: string;
    tokenId: string;
    spellKey: string;
    /** Круг ячейки (апкаст); для кантрипа не нужен. */
    slotLevel?: number;
    targetIds?: string[];
    advantage?: 'a' | 'd';
    /** Выбранная метамагия (оплата ОЧ и эффект при касте). */
    metamagic?: MetamagicCast;
    /** Flex Caster: Upcast (доп. ячейка) или Downcast (базовый круг + возврат 1 круга). */
    flex?: FlexCastMode;
    /** Точка привязки области (мировые координаты) для spellHasArea. */
    origin?: { x: number; y: number };
    /** Направление конуса/линии (мировая точка). */
    direction?: { x: number; y: number };
    /** Тонкая стена цепочкой панелей: узлы (панель 10 фт, 8 направлений). */
    path?: { x: number; y: number }[];
    /** Тонкая стена: сторона выталкивания разрезанных существ ('a'/'b'; нет — сторона кастера). */
    pushSide?: 'a' | 'b';
    /** Выбранная форма призыва (Find Familiar): ключ каталога бестиария. */
    summonKey?: string;
    /** Вариант заклинания (Dragon's Breath: тип урона выдоха). */
    variant?: string;
    /** Выбор состояния для снятия (Lesser/Greater Restoration). */
    condition?: string;
    /** Scatter: точка назначения на каждую цель (мировые координаты). */
    placements?: { targetId: string; x: number; y: number }[];
    /** Телепорт с пассажиром (Dimension Door, Thunder Step): существо, взятое с собой. */
    passengerId?: string;
  }) => void;
  /** Досрочно прекратить концентрацию заклинателя (снять его эффекты). */
  'spell:endConcentration': (payload: { mapId: string; tokenId: string }) => void;
  /** Ответ на общее окно выбора; kind должен совпасть с типом окна. */
  'prompt:respond': (payload: { id: string; response: PromptResponse }) => void;
  /** Ответ на окно реакции: optionId=null — пропустить. */
  'reaction:respond': (payload: { id: string; optionId: string | null }) => void;
  /** DM принудительно пропускает все оставшиеся окна (для монстров/зависших). */
  'reaction:forceSkip': (payload: { id: string }) => void;
  'sheet:update': (sheet: CharacterSheet) => void;
  /** Патч листа: сервер применяет только ключи, изменённые относительно `base`. */
  'sheet:patch': (payload: { sheet: CharacterSheet; base: CharacterSheet }) => void;
  /** Передать предмет из рюкзака другому онлайн-игроку с персонажем. */
  'item:give': (payload: { toPlayerId: string; itemId: string; qty: number }, cb: Ack) => void;
  /** DM: read-only лист игрока по его токену (контроллер в room.controllers). */
  'sheet:get': (
    payload: { mapId: string; tokenId: string },
    cb: (res: { sheet: CharacterSheet | null; playerId?: string; playerName?: string }) => void
  ) => void;
  /** Реальный DM берёт управление офлайн-игроком (его лист/ресурсы). */
  'player:actAs': (
    payload: { mapId: string; tokenId: string },
    cb: Ack<{
      playerId: string;
      playerName: string;
      libraryItemId: string;
      sheet: CharacterSheet;
      resources: PlayerResources;
    }>
  ) => void;
  /** Завершить управление игроком. */
  'player:actAsStop': (cb: Ack) => void;
  /** Патч ресурсов: `base` — снимок до правки, `resources` — черновик; сервер трёхсторонне мержит с текущим состоянием. */
  'resources:patch': (payload: { base: PlayerResources; resources: PlayerResources; baseRev: number }) => void;
  'player:setCharacter': (
    payload: { libraryItemId: string | null },
    cb: Ack
  ) => void;
  'resources:hitDie': (payload: { die?: number }) => void;
  'resources:deathSave': (payload?: { expression?: string }) => void;
  /** Отдых: сервер применяет восстановление; долгий снимает эффекты и концентрацию. */
  'resources:rest': (payload: { type: 'short' | 'long' }) => void;
  /** Магическое восстановление волшебника: какие потраченные ячейки вернуть. */
  'resources:arcaneRecovery': (payload: { slots: { level: number; count: number }[] }) => void;
  'admin:list': (
    payload: { adminToken: string },
    cb: AckList<{ rooms: { code: string; name: string; players: number; maps: number; test?: boolean }[] }>
  ) => void;
  'admin:create': (
    payload: { adminToken: string; name: string; clientId: string; roomName?: string; test?: boolean },
    cb: Ack<{ code: string }>
  ) => void;
  'admin:join': (
    payload: { adminToken: string; code: string; clientId: string; name: string },
    cb: Ack
  ) => void;
  'admin:delete': (
    payload: { adminToken: string; code: string },
    cb: Ack
  ) => void;
  'admin:rename': (
    payload: { adminToken: string; code: string; name: string },
    cb: Ack
  ) => void;
  /** Записать отложенные сохранения комнат на диск (смоук/админ). */
  'admin:flush': (
    payload: { adminToken: string },
    cb: Ack
  ) => void;
  'ping': () => void;
}
