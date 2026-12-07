# Карта файлов: где что искать

Назад: [ARCHITECTURE.md](../../ARCHITECTURE.md) · [docs/README.md](../README.md).

File-level индекс: сначала «симптом → файл», затем разбивка по слоям. Новый модуль-точка входа — одна строка здесь; механики — в `docs/features/*`, без дублирования.

## Симптом → точка входа

| Что меняем / ищем | Начать с | Рядом |
|---|---|---|
| Панель действий, фильтр заклинаний по уровню | `client/src/components/ActionPanel.tsx` | `client/src/lib/useActionContext.ts`, `client/src/lib/actionRules.ts`, `client/src/components/actionIcons.tsx` |
| Чипы состояний/эффектов над токеном | `client/src/components/ConditionsOverlay.tsx` | `ConditionChips.tsx`, `EffectChips.tsx`, `client/src/lib/visibility.ts`, `client/src/lib/useVision.ts` |
| Туман, вуаль, видимость клеток | `shared/src/rules/vision.ts` (`visibleCells`/`canSee`) | `client/src/lib/fog.ts`, `client/src/lib/useVision.ts`, `client/src/components/table/VeilLayer.tsx` |
| Перетаскивание токена, маршрут, OA | `client/src/components/TokenView.tsx` | `client/src/lib/walk.ts`, `shared/src/rules/movement.ts`, `server/src/socket/token.ts`, `server/src/socket/reactions/opportunity.ts` |
| Карта, стены, двери, свет | `server/src/socket/map.ts`, `server/src/socket/doors.ts` | `client/src/lib/light.ts`, `client/src/components/LightPanel.tsx`, `shared/src/rules/walls.ts`, `shared/src/rules/zoneWalls.ts` |
| Каст заклинания и автоматизация | `client/src/components/SpellPopover.tsx` | `server/src/socket/spells.ts`, `spellResolve.ts`, `spellTargeting.ts`, `server/src/socket/automation/execute.ts`, `shared/src/rules/automation/` |
| Атака, урон, сопротивления | `server/src/socket/attackResolve.ts` | `attackRiders.ts`, `damage.ts`, `masteries.ts`, `shared/src/rules/combat.ts`, `shared/src/rules/effects.ts` |
| Классы, черты, ресурсы | `shared/src/rules/classes.ts`, `classActions.ts`, `resources.ts` | `server/src/socket/actions.ts`, `sheet.ts`, `resources.ts`, `client/src/components/CharacterSheetModal.tsx`, `ResourcesPanel.tsx` |
| Зоны, призывы, формы | `server/src/socket/zones.ts`, `summons.ts`, `forms.ts` | `server/src/room/shape.ts`, `shared/src/rules/areas.ts`, `client/src/components/ZoneLayer.tsx` |
| Лист, библиотека, меню токена | `server/src/socket/sheet.ts`, `library.ts` | `client/src/components/CharacterSheetModal.tsx`, `TokenPanel.tsx`, `TokenMenu.tsx`, `client/src/lib/sheet.ts` |
| Бой, инициатива, броски, чат | `server/src/socket/combat.ts`, `chat.ts`, `dice.ts` | `shared/src/rules/combat.ts`, `shared/src/dice.ts`, `client/src/components/InitiativeBar.tsx`, `ChatPanel.tsx` |
| Вход, админка, настройки комнаты | `server/src/socket/room.ts`, `admin.ts` | `server/src/rooms.ts`, `client/src/screens/JoinScreen.tsx`, `AdminScreen.tsx`, `RoomSettingsModal.tsx` |
| Локализация и имена | `client/src/i18n/ru.ts`, `en.ts` | `client/src/i18n/names.ts`, `shared/src/labels.ts`, `shared/src/rules/text.ts` |
| Каталог, генерация данных | `scripts/build-*.ts` | `shared/src/data/*.json` (генерируемые), `shared/src/spellsData.ts`, `shared/src/rules/spells.ts` |
| Тесты, фикстуры, smoke/e2e | `server/src/test/fixtures.ts`, `server/src/test/ctx.ts` | `client/src/test/fixtures.ts`, `scripts/smoke/`, `scripts/e2e/` |
| Новое socket-событие | `shared/src/socket/contract.ts` | `server/src/socket/<домен>.ts`, `server/src/socket/guards.ts`, `server/src/socket/context.ts`, `client/src/net/bridge.ts`, `client/src/store/slices/` |
| Новое окно выбора по ходу резолва | `shared/src/domain/prompts.ts` | `server/src/socket/prompts.ts` (`openPrompt`), `client/src/components/PromptHost.tsx` |
| Состояние клиента | `client/src/store/types.ts` | `client/src/store/slices/`, `selectors.ts`, `hooks.ts`, `client/src/net/bridge.ts` |
| FX-эффекты заклинаний | `client/src/components/spellFx/SpellFxOverlay.tsx` | `spellFx/timeline.ts`, `spellFx/textures.ts`, `spellFx/mask.ts` |

## Имя способности → файлы

Индекс не перечисляет все заклинания и черты: механику ищи в `docs/features/<тема>.md`, там же пути. Здесь — частые имена, с которых начинают:

| Способность | UI | Правила/сервер |
|---|---|---|
| Lay on Hands / Наложение рук | `client/src/components/ActionPanel.tsx` (пикер `lay-picker`) | `shared/src/rules/paladin.ts`, `server/src/socket/paladin.ts` |
| Chromatic Orb / отскок | `client/src/components/LeapPrompt.tsx` | `shared/src/rules/spells.ts` (`SPELL_LEAPS`), `server/src/socket/leaps.ts`, `server/src/socket/automation/execute.ts` |
| Empowered Spell / переброс урона | `client/src/components/DamageRerollPrompt.tsx` | `server/src/socket/empowered.ts`, `shared/src/dice.ts` (`rerollDamageDice`), `server/src/socket/automation/execute.ts` |
| Seeking Spell / переброс промаха | `client/src/components/SeekingRerollPrompt.tsx` | `server/src/socket/seeking.ts`, `server/src/socket/automation/execute.ts` |
| Wild Shape / Дикий облик | `ActionPanel.tsx`, `ShapePicker.tsx`, `WildShapeForm.tsx` | `shared/src/rules/wildShape.ts`, `server/src/room/shape.ts` |
| Smite / смайты паладина | `SpellPopover.tsx` (райдер после попадания) | `server/src/socket/smites.ts`, `shared/src/rules/paladin.ts` |
| Metamagic / метамагия | `ActionPanel.tsx`, `SpellPopover.tsx` | `shared/src/rules/metamagic.ts` |
| Maneuvers / манёвры | `ActionPanel.tsx` (кнопки черт) | `shared/src/rules/maneuvers.ts`, `server/src/socket/maneuvers.ts` |
| Concentration / концентрация | `ResourcesPanel.tsx`, `EffectChips.tsx` | `server/src/room/effects.ts`, `shared/src/rules/effects.ts` |
| Rage / Ярость | `ActionPanel.tsx` (кнопка черты) | `shared/src/rules/classActions.ts`, `server/src/socket/actions.ts` |

Если имени нет в таблице: `grep -ri "<имя>" docs/features shared/src/rules server/src/socket client/src/components` — один проход, затем открыть найденный feature-документ.

## shared

- `src/domain/` — типы без логики: `token`, `sheet`, `combat`, `effects`, `actions`, `scene` (сетка/туман/карта), `chat` (структурные метки бросков), `room`, `sense`, `automation`, `damage`, `fx`.
- `src/normalize/` — нормализаторы входящих данных (`scene`, `token`, `sheet`, `effects`, `actions`, `attacks`, `combat`, `sense`, `guards`); реестр полей токена/предмета — `src/fields.ts`.
- `src/rules/` — правила и данные:
  - ядро: `control` (общее правило контроля), `actions`, `combat`, `movement`, `resources`, `conditions`, `effects`, `sheet`;
  - заклинания: `spells`, `spellCast`, `spellLimits`, `spellChoices`, `automation`, `automationActions`, `automation/` (schema/compile/specs), `classActions`, `subclassSpells`, `featureAutomation`, `features`, `feats`, `invocations`, `maneuvers`, `metamagic`, `optional`;
  - мир: `vision` (`canSee`/`visionRadiiCells`/`sightCrossingKind`), `walls`, `zoneWalls`, `areas`, `targeting`, `appearance`;
  - контент: `classes`, `races`, `bestiary`, `bestiaryIcon`, `weapons`, `creatureArt`, `text`, `monsterAbilities`;
  - классовые подсистемы: `draconic`, `runeKnight`, `kensei`, `paladin`, `wildShape`, `loadout`, `hands`, `silence`.
- `src/socket/contract.ts` — единственный источник имён socket-событий (68 client→server).
- `src/labels.ts` — RU-каталоги урона/характеристик/навыков; `src/dice.ts` — парсер и броски.
- `src/data/*.json` — генерируемые снимки 5e.tools; `spellsData.ts`/`bestiaryData.ts`/`maneuversData.ts` — ленивые чанки. Правки — только сборщиками.
- `src/rules.ts`/`src/index.ts` — публичные баррели.

## server

- Вход и инфраструктура: `src/index.ts` (Express/Socket.IO/статика/uploads/health), `config.ts` (env), `store.ts` (персистентность комнат), `rooms.ts` (`RoomManager`), `roomNormalize.ts` (`hydrateRoom`), `socket.ts` (подключение и `ping`).
- `src/room/` — `actor` (кто действует), `playerName` (канонический ключ имени для входа), `tokens` (контроль/перемещение), `combat`, `effects` (жизненный цикл эффектов/спасброски/изгнание), `resources`, `shape` (Wild Shape/формы), `helpers`.
- `src/socket/` — регистраторы по доменам:
  - сессия/комната: `room`, `admin`, `chat`, `dice`, `rollAnim`;
  - карта: `map` (туман/сетка/свет/видимость/расстановка), `doors`, `draw`;
  - существа: `token`, `library`, `sheet`, `resources`, `forms`;
  - игровые действия: `actions` (базовые действия/черты/зоны-действия), `spells`, `spellResolve`, `spellTargeting`, `automation/`, `attackResolve`, `attackRiders`, `damage`, `masteries`, `maneuvers`, `smites`;
  - эффекты мира: `zones`, `summons`, `effectsApply`, `misdirect`, `triggers`;
  - реакции: `reactions/` (`opportunity`, `spellReactions`, `windows`, `queue`, `attack`, `features`).
- Общее для хендлеров: `guards.ts` (права/скоупы), `context.ts` (рассылка, `visibleToken`), `messages.ts` (сборка чата).
- `src/test/` — `fixtures.ts` (комнаты/токены), `ctx.ts` (in-memory транспорт, `invoke`/`emitted`), `setup.ts`.

## client

- Вход: `main.tsx`, `App.tsx`; экраны — `src/screens/` (`JoinScreen`, `AdminScreen`, `TableScreen`).
- Транспорт: `src/net/socket.ts` (создание), `src/net/bridge.ts` (события → стор, реконнект, автовход).
- Стор: `src/store/useGameStore.ts` (композиция), `types.ts`, `selectors.ts`/`hooks.ts`, `slices/` (`room`, `maps`, `library`, `combat`, `actions`, `tokens`, `chat`, `sheet`, `view`, `reactions`, `draw`, `fx`, `rollAnim`, `rollMode`, `settings`).
- Стол: `components/TableTop.tsx` (композиция 5 слоёв), `components/table/` (`ObjectsLayer`/`AimLayer`/`TokenLayer`/`VeilLayer`/`ZoneTargetLayer`/`DrawLayer`), `TokenView.tsx`; камера/кисти/drop — `lib/useMapCamera`, `useFogBrush`, `useAreaBrush`, `useDeploymentBrush`, `useTokenDrop`.
- Панели и окна: `ActionPanel` (действия/заклинания), `SpellPopover`, `AimPanel`, `SpellsPanel`, `SpellPicker`, `TokenPanel`, `TokenMenu`, `ChatPanel`, `InitiativeBar`, `ResourcesPanel`, `CharacterSheetModal`, `RoomSettingsModal`, `GridSettingsModal`, `OptionalRulesModal`, `LightPanel`, `DeploymentPanel`.
- Заклинания: `SpellIcon`/`spellIcons` (иконки), `lib/spellText` (тултипы), `lib/useSpells`/`spells` (ленивый каталог), `lib/actionRules`, `lib/spellConstructor` (конструктор), `SpellConstructorModal`.
- Правила/UX-логика в `src/lib/`: `control` (права UI), `actionRules`, `visibility`, `fog`, `light`, `walk`, `tableAttacks`, `tokenInteraction`, `deployment`, `spellText`, `spellKits`, `ac`, `hpBars`, `saves`, `damageDice`; геометрия — `wallGeometry`, `wallRender`, `wallDraw`, `zoneRender`, `doorRender`.
- Ввод изображений/сетки: `lib/api`, `useImage`, `imageVariants`, `gridDetect`, `gridDetectImage`, `wallDetect`, `wallDetectImage`.
- i18n: `i18n/index.ts` (`t`, язык), `ru.ts`/`en.ts`, `names.ts` (имена канона), `domain.ts`/`rolls.ts`/`system.ts`/`errors.ts`.
- Стили: `styles.css` + `styles/*.css` по фичам (`actions`, `table`, `chat`, `sheet`, …).
- `src/test/fixtures.ts` — `makeToken`/`makeMap`/`makeScene`/`fakeSocket`; `src/lab/` — локальная лаба (не в git).

## scripts

- Сборщики данных: `build-spells.ts` (+ spellcasting), `build-catalog.ts`, `build-features.ts`, `build-feats.ts`, `build-invocations.ts`, `build-maneuvers.ts`, `build-races.ts`, `build-weapons.ts`, `build-bestiary.ts`; запуск — `npm run <имя>`.
- Проверки: `check-docs.mjs`, `check-screenshots.mjs`, `check-dev.mjs`, `vitest-quiet.mjs`.
- Интеграционные: `smoke.mjs` + `smoke/*` (серверные сокет-сценарии), `e2e.mjs` + `e2e/*` (Puppeteer), `lib/` (helpers, cleanup, png).
- Deploy-инварианты: `*.deploy.test.ts` в `shared`/`server` — только `npm run test:deploy`/`verify`.

## Как искать быстрее

1. **Событие:** имя из `shared/src/socket/contract.ts` → `grep "'<event>'" server/src/socket` → ветка клиента в `store/slices/*` + `net/bridge.ts`.
2. **Текст в UI:** ключ ищи в `client/src/i18n/ru.ts`, затем `grep "t('<ключ>')"`.
3. **Стиль:** класс из JSX (`ap-`, `vtt-`, `chat-`, …) → `client/src/styles/*.css`.
4. **Правило/число:** сначала `shared/src/rules/*`, не клиент; клиентские проверки — только UX.
5. **Данные 5e.tools:** не править JSON вручную — менять сборщик и пересобирать.
6. **Непонятная точка входа:** смотреть `docs/features/*` по теме, затем эту таблицу; не грепать весь репозиторий.
