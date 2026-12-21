# Maps, fog, walls, doors and vision

Назад: [ARCHITECTURE.md](../../ARCHITECTURE.md).

Сцена и пространство: карты, сетка, стены/двери, туман, зоны видимости и библиотека.

## Карты, туман, библиотека, сетка, стены, двери

`socket/map.ts` (`fog:update`/`grid:update {mapId,grid}`/`walls:update`/`vision:update`/`areas:update`/`zones:update`/`deployment:update` — видимость DM: обзор + «Темнота» + области + расстановка)/`doors.ts` (`door:toggle`: DM всегда; игрок —
контролируемый токен `isPlayerToken`/`canInteract` в 5 фт от края подошвы, `dmOnly` запрет, `pickDc>0` в бою запрет, вне боя чек Ловкости рук, успех снимает замок; `door:update` — настройки DM)/`library.ts`,
`shared/src/normalize/scene.ts` (**сетка у каждой карты своя**: `MapInfo.grid`, `scene.grid` — дефолт комнаты; `Wall.dmOnly`/`pickDc` — только у дверей), `shared/src/rules/walls.ts` (LOS/проход + `segmentRectDistance`),
`rules/vision.ts` (`canSee`/`visionKindAt`/`sightContextOf`), `rules/areas.ts` (`areaContainsPoint`), `rules/sheet.ts` (`bonusPart` — владение/экспертиза числом или костью: `d4` + экспертиза → `2d4`;
`d20Check`/`d20Expr`/`fmtMod` — единые формулы проверок и бросков d20; им строятся проверки двери и «Выпутаться»); клиент `store/slices/maps.ts` (`updateGrid`/`applyMapGrid`, `activeGridOf`, `toggleDoor` c
`flushThrottled`, `updateDoor`, `doorMenuId`)/`library.ts`, `TableTop.tsx` (двери видны игрокам, курсор-замочек и клик по двери; стены — DM; вуаль обзора), `DoorMenu`/`ObjectMenu` (мини-UI двери: открыть/закрыть, DM —
«только для ведущего», Сл взлома, удаление), `DoorView.tsx` (деревянная створка с петлёй и ручкой, косяки-рама; длиннее клетки — двустворчатая; анимация 200 мс) + `lib/doorRender.ts` (геометрия створок/петель:
`doorGeometry`/`doorLeaves`, чистая), `GridLayer`, `WallsPanel.tsx`, `LightPanel.tsx` («Тьма»), `VisionSettingsModal.tsx` (окно «Обзор»), `lib/gridDetect.ts`/`lib/wallDetect.ts`; видимые клетки/зрители — `shared/src/rules/vision.ts` (`visibleCells`/`visionViewers`), хук — `client/src/lib/useVision.ts`

Источники света: `lights:update` (`server/src/socket/map.ts`), `MapLight`/`MAX_MAP_LIGHTS` (`shared/src/domain/scene.ts`), клиент `LightLayer.tsx`; `LightPanel` — готовые источники (свеча/факел/фонарь/костёр) и области тьмы/мглы. Маркеры источников видны игрокам над туманом, но под вуалью обзора.

Сундуки (`MapInfo.chests`, `Chest`): DM ставит объект 1×1 (`chest:add`/`chest:remove`/`chest:update`), внутри сетка 4×4 (`CHEST_SLOTS`,
`shared/src/rules/chests.ts`) со стопками; инвентарь хранится на сервере (`Room.chestItems`, persists отдельно от `RoomState`) и отдаётся только по `chest:view`
(DM — всегда; игрок — открытый сундук с соседней клетки, вне боя; `chest:toggle`/`chest:take`/`chest:put`/`chest:removeItem`). Закрывает только DM;
игроки забирают (`chest:take` в лист персонажа), DM кладёт/убирает; блокируют движение (`planWalk`), но не обзор; клиент — `ChestView.tsx`, `ChestMenu.tsx`,
`ChestModal.tsx`, кнопка тулбара «Сундук».

Передача предметов между игроками: ПКМ по предмету рюкзака в листе → «Отдать: имя» (онлайн-игроки кроме себя и DM, только с листом персонажа;
стопка делится ползунком). `item:give` (`server/src/socket/itemGive.ts`) атомарно переносит предмет в рюкзак получателя, отклоняет при переполнении,
шлёт обоим `sheet:update` с `inventoryDelta` (вливается в открытый черновик `CharacterSheetModal`) и системное сообщение в чат;
правила — `shared/src/rules/items.ts` (`takeInventoryItemForGive`, `inventoryDelta`), UI — `InventoryPanel.tsx`.

Инвентарь монстра/NPC-токена хранится в `Token.inventory` (только DM, `token:inventory`, вкладка «Предметы» в `TokenMenu`):
предметы добавляются из каталога/кастомов, надетые дают скрытые пассивные эффекты (`syncItemEffects`), а `abilitySet`/`abilityBonus`
учитываются в `effectiveTokenAbilities`/`actorStats`; паспорт `armor` AC монстра не пересчитывает — работают только модификаторы `+AC`.
Активные действия и расходники монстра доступны DM в панели действий (`action:use`), заряды и именованные использования
хранятся в `Token.itemResources` (`syncTokenItemResources`). Предметы-оружие дают монстру синтетическую атаку (`loadoutOf`),
on-hit райдеры (`itemOnHit.ts`) и реакции/спасброски (`itemHookReactions.ts`, `saveReactions.ts`) работают через инвентарь
токена и его `itemResources`.

Броня и руки в инвентаре: слоты `armor` и две руки (`held` — правая/левая, щит `shield` — только левая; `InventoryItem.hand`);
конфликты с оружием и двуручным хватом снимаются в `normalize/sheet.ts` (`reconcileHands`), хват/свободные руки —
`rules/hands.ts` (`handOccupied`/`hasFreeHand`/`rightGrip` учитывают предметы инвентаря). Стандартная броня XPHB (13,
`standard: true`, паспорт `armor`) — в общем каталоге `items.json`; `stealthDisadvantage` даёт помеху Скрытности через
скрытый эффект предмета. AC: `rules/armor.ts` (`sheetBaseAc`) — при `sheet.acManual === true` берётся поле `ac`
(галка «Ручной AC» в карточке), иначе по правилам: доспех (лёгкий +Лов, средний +Лов ≤ `dexMax`, тяжёлый без Лов) +
щит, без доспеха 10 + Лов; паспорт `armor` учитывается и у кастомных предметов комнаты (`findItemDef` с `customItems`), эффекты-бонусы (+1 AC и т.п.) применяются поверх как раньше.

Расстановка: `MapInfo.deployment` (`enabled` + прямоугольные зоны, лимит 20) нормализуется в `normalize/scene.ts`; `deployment:update` — только DM.
`DeploymentPanel` включает галку «скрывать карту до расстановки» и рисует зоны (`lib/useDeploymentBrush.ts`).
`lib/deployment.ts` скрывает карту игроку, у которого нет своего токена на карте, но есть доступный токен в библиотеке;
`VeilLayer` рисует серую маску с прорезями зон, токены под ней скрыты, `useTokenDrop` не даёт бросить токен вне зоны. DM и игроки без персонажей видят карту как обычно.

Библиотека: `client/src/lib/libraryVisibility.ts` оставляет игроку созданные им предметы, его персонажа (`currentCharacterId`) и предметы с совпадающим `owner`; автор — скрытое поле `LibraryItem.createdBy`, DM и режим тестов видят всё. Сервер по-прежнему отдаёт библиотеку целиком (модель доверия), фильтр — в `TokenPanel`.

## Восприятие (зрение) и тьма

`shared/src/domain/sense.ts` (`SENSE_TYPES`: darkvision/blindsight/devilsight/truesight — истинное зрение раскрывает скрытых, `MAX_SENSES`), `normalize/sense.ts`, `labels.ts` (`SENSE_NAMES`); лист —
`CharacterSheet.senses`, токен — `Token.senses` (зеркалится `room/resources.ts`), редактор — `client/src/components/SensesForm.tsx`; области `LightArea` (`darkness`/`magical`/`obscured`) и вижн-зоны заклинаний
(`flags.blocksLight` → магическая тьма, `flags.obscured: heavy` → мгла; Darkness/Fog Cloud/Cloudkill/Sleet Storm, Hunger of Hadar, Stinking Cloud) — `rules/vision.ts` (`canSee`/`visibleCells` — единый предикат клетки, `visionRadiiCells`, `visionKindAt`, `tokenSenses`, `visionViewers` —
сенсы токена + эффектов, Darkvision; `sightCrossingKind` — мгла/магическая тьма блокируют обзор **сквозь** (Wall of Thorns, туман), `canSee(..., { ignoreAreas })` — вход вслепую), атаки — `socket/attackResolve.ts`
(невидимость → adv/dis RAW, у видящего невидимого снимается — `attackSources` с флагами `attackerSeesInvisible`/`targetSeesInvisible`); скрытие невидимых — клиентское `lib/visibility.ts` (`invisibilityViewFor`: чужим
токен скрыт, контролёр/DM видят полупрозрачным, See Invisibility раскрывает; скрытые (`hidden`) — контролируемым токеном с соседней клетки, истинным зрением или See Invisibility; `TokenLayer`/`ConditionsOverlay`, «?» в
`InitiativeBar` у несоюзных)

Опция комнаты **«Видимость в мгле»** (`OptionalRules.fogSight`, 0–10): `shared/src/rules/vision.ts` (`visibleCells`) раскрывает в тяжёлой мгле клетки по манхэттенскому радиусу (0 — только своя, 1 — четыре соседние, далее на клетку во все стороны), а `canSee(..., { fogSight })` использует
ту же опцию для чипов `ConditionsOverlay` — иначе эффекты на видимых в тумане токенах скрывались бы. Это только отображение:
помеха атакам по целям в мгле остаётся серверной (`attackUnseen`), без blindsight её не снимает.

Движение в тяжёлой мгле/магической тьме без подходящего зрения — «слепой марш» (`planWalk`, флаг `march`): клик по любой клетке ведёт токен по прямой до первого препятствия (стена, закрытая дверь, край карты, враг) или занятой цели; остановка — на последней свободной клетке. Видимую цель ведёт обычный A*, а остановка при появлении врага учитывает `fogSight`.
