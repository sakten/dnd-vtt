---
title: "DND VTT — полный аудит 2026-12-02"
aliases:
  - DND VTT audit full
  - Полный аудит DND VTT 2026-12-02
tags:
  - audit
  - dnd-vtt
  - architecture
  - full
created: 2026-12-02
updated: 2026-12-02
status: active
---

# Полный аудит DND VTT

> [!info] Методика
> Аудит текущего рабочего дерева `E:\MyProjects\DND_VTT`, включая незакоммиченные правки полёта/высоты. Девять параллельных срезов: границы/циклы, дублирование, крупные модули, типы/производительность, синхронизация состояния, инварианты правил, протокол/совместимость, i18n/a11y, зависимости/ops.
>
> **440** продовых файлов, ~**93k** строк; **203** тестовых файла, ~**47k** строк. Тесты: shared **1009**, server **884**, client **454** — зелёные. Покрытие: shared **88.3%**, server **83%**, client **37.9%**.

> [!success] Что проверено и в порядке
> - Границы слоёв: 0 cross-layer relative-импортов; `shared` не тянет DOM/node.
> - Socket-контракт: 70/70 C2S обрабатываются, 36/36 S2C имеют клиентский listener.
> - Strict TypeScript: реальных `any` и `@ts-ignore` нет.
> - Тесты shared/server сильные; атомарная запись комнат; lockfile; systemd `Restart=always`.
> - Konva-слои вынесены в `components/table/*`; многие панели разделены.
> - `ru`/`en`: 2121 ключ, паритет ключей и плейсхолдеров; все 105 `ErrorCode` переведены.
> - Прямые зависимости в основном MIT/Apache-2.0; дублей `react`/`konva`/`three`/`socket.io-client` в бандле нет.

> [!danger] Главный вывод
> Риск не в слоях, а в **потере/порче состояния**, **дублировании правил с реальными расхождениями**, **размазанном жизненном цикле концентрации**, **god-модулях** и **отсутствии версии протокола/схемы**.

## Содержание

- [[#P1. Блокеры]]
- [[#P2. Высокий приоритет]]
- [[#P3. Хвост]]
- [[#Отложено. Производительность]]
- [[#Что не является проблемой]]
- [[#План срезов]]
- [[#Ограничения аудита]]
- [[2026-12-02-dnd-vtt-audit-top20|20 главных пунктов]]

## P1. Блокеры

### P1-01. Комната может не сохраняться вообще

**Где:** `server/src/config.ts:15` (`SAVE_DEBOUNCE_MS=120000`), `server/src/store.ts:125-135` (каждый `save()` сбрасывает таймер), `server/src/socket/context.ts:143-167` (`persist()` после каждого события), `DEPLOY.md:11` (бэкапы не настроены).

**Суть:** при активной игре события идут чаще, чем раз в 2 минуты, поэтому debounce не срабатывает часами. Падение/OOM/`kill -9` теряет всю сессию, а не последние 2 минуты.

**Фикс:** максимальный возраст снапшота (30–60 с) независимо от debounce; flush при уходе последнего игрока и перед `admin:delete`; ежедневный бэкап `server/data`; health с возрастом последней записи; тест `kill -9`.

### P1-02. Клиентские формы пишут целый устаревший снапшот

**Где:** `client/src/components/TokenMenu.tsx:75-104,139-151`; `client/src/components/ResourcesPanel.tsx`; `client/src/components/CharacterSheetModal.tsx:61-72`; `server/src/socket/token.ts:184-253`; `server/src/socket/resources.ts:26-41`.

**Суть:** черновик инициализируется только при открытии. Пока меню открыто, серверные HP/условия/эффекты могут измениться; «Готово» отправляет старые `hpCurrent`, `conditions`, `elevation` и откатывает чужие изменения. Устаревшая `elevation=15` после падения возвращает полёт и вызывает второе падение с 1d6.

**Фикс:** хранить снапшот «как было» и отправлять только dirty-поля; `rev`/`ifMatch` на токен/ресурсы/лист с авто-resync; высоту и max HP считать на сервере; `elevation` менять только через `token:fly` или DM-инвариант.

### P1-03. Две вкладки на один `clientId`

**Где:** `server/src/socket/room.ts:54-72` (`existing.socketId = socket.id`), `server/src/socket/context.ts:224-261` (`emitTo` только в один сокет).

**Суть:** вторая вкладка получает token/resources, первая — только broadcast (чат/бой/стены). Правки первой применяются сервером, но эха нет → откат и тост; ресурсы из первой могут откатить урон, нанесённый во второй.

**Фикс:** set сокетов игрока и веерная доставка либо явное вытеснение старой вкладки с баннером и запретом optimistic-записи.

### P1-04. `combat:endTurn` не идемпотентен

**Где:** `server/src/socket/combat.ts:87-112`, `client/src/components/InitiativeBar.tsx:108-115`.

**Суть:** двойной клик DM запускает два end/start: пропускается ход, дважды тикают длительности/спасброски; у призыва/фамильяра — то же.

**Фикс:** `expectedEntryId`/`turnSeq` в payload, сервер игнорирует несовпадение; кнопку выключать до `combat:update`/ack.

### P1-05. Офлайн-очередь теряет действия

**Где:** `client/src/net/bridge.ts:65-73`, `client/src/store/helpers.ts:67-82`, `client/src/store/slices/room.ts:29-33`, `server/src/socket/guards.ts:8-12`.

**Суть:** socket.io сливает `sendBuffer` до `connect`, а `room:join` отправляется уже в обработчике `connect`. Сервер видит `ctx.roomCode=null` и молча выходит; optimistic-патчи уже сняты — действие исчезает.

**Фикс:** не эмитить без `connected`; своя очередь, сливаемая после `room:joined`; `commandId` + ack для HP/endTurn/ресурсов.

### P1-06. Max HP от Tough/Aid затирается и умножается

**Где:** `server/src/socket/resources.ts:35-36`, `server/src/room/effects.ts:448-452`, `server/src/socket/features.ts:46-70`.

**Суть:** `resources:update` пересчитывает `hp.max` из листа, затирая бонус эффекта; при снятии эффекта бонус вычитается ещё раз. У персонажа с двумя токенами бонус применяется дважды, потому что `res.hp` один, а эффект накладывается на каждый токен.

**Фикс:** max HP = `effectiveCharacterMaxHp(sheet)` + агрегированные `maxHp`-модификаторы (дедуп по источнику); не доверять клиентскому `hp.max`; тест Tough + temp HP + отдых.

### P1-07. Три дыры жизненного цикла концентрации

**Где:** `server/src/socket/automation/execute.ts:974-1006` (utility возвращается до `dropConcentration`), `server/src/socket/zones.ts:460-481` (истечение зоны не снимает anchor), `server/src/room/effects.ts:754-771` (удаление эффекта-цели вне prune).

**Суть:** можно получить две концентрации (Far Step при активном Hex); истечение Moonbeam оставляет «концентрирующегося» кастера; отдых/`breakRange` цели оставляет концентрацию на Bless.

**Фикс:** одна точка завершения концентрации/зоны; `endZone` вызывает `pruneConcentration`/`clearConcentration`; удаление concentration-эффекта всегда проходит через prune.

### P1-08. Экономика действий и дистанции проверяются неравномерно

**Где:** `server/src/socket/spells.ts:303-308,353` (результат `spendSlot` игнорируется), `shared/src/rules/actions.ts:32-41` (`attackAvailable` не знает `actionOrBonusOnly`), `server/src/socket/actions.ts:758-798` (range/LOS только для attack, не для save/granted).

**Суть:** под Slow каст Shield/reaction проходит при `noReactions`; бонус → атака действием разрешена; драконье дыхание/Heat Metal бьют через всю карту без range/LOS.

**Фикс:** `spendTurnSlot(ctx, {...}) -> 'ok' | ErrorCode`, проверять `slotSpendable` и результат; `attackAvailable` учитывает `actionOrBonusOnly`; единый `validateCreatureTargets` для save/attack/granted.

### P1-09. Death/HP/формы

**Где:** `server/src/socket/resources.ts:196-198` (натуральная 20 → 2 успеха), `server/src/room/effects.ts:927-951` (massive damage), `server/src/room/effects.ts:805-812` (Wild Shape при 0 HP).

**Суть:** nat 20 не восстанавливает 1 HP; урон 30 при max 10 и текущих 5 оставляет `unconscious`, а не `dead`; Wild Shape остаётся при своих HP 0/смерти, давая AC/атаки зверя.

**Фикс:** nat 20 → 1 HP и сброс счётчиков; massive damage → 3 провала/`dead`; `endShapeToken` при `isIncapacitated`/`dead`; тесты на 20/1, massive, Wild Shape 0 HP.

### P1-10. Distant Spell для зон

**Где:** `server/src/socket/spellTargeting.ts:126-138` (`spellRangeFeet` без метамагии), `server/src/socket/spells.ts:271-292` (метамагия ставится после `collectSpellCast`), `server/src/socket/spellResolve.ts:130-137` (`metamagicRangeFeet`).

**Суть:** Fireball/Distant Spell на 200 фт клиент даёт навести, `collectSpellCast` отклоняет по базовым 150; `validateSpellCast` уже не выполняется.

**Фикс:** передавать метамагию/инвокации в `collectSpellCast` до проверки или оставить проверку точки только в `validateSpellCast`; общий `castSpotIssue`.

### P1-11. Админ-токен fail-open

**Где:** `server/src/socket/admin.ts:5-12`; `DEPLOY.md:67` утверждает обратное.

**Суть:** без `VTT_ADMIN_TOKEN` `admin:list/create/join/delete/flush` и `room:create` доступны без токена.

**Фикс:** fail-closed или явный `VTT_ALLOW_NO_ADMIN=1`; fail-fast при старте; health/startup-лог; исправить runbook.

### P1-12. 11 prod-уязвимостей

**Где:** `npm audit --omit=dev` на 02.12.2026: 34 всего, 11 prod (1 critical, 8 high, 2 moderate). Достижимы `multer` (DoS загрузок), `ws`/`engine.io` (DoS сокетов), `sharp` (CVE librsvg; SVG не принимается, но патч тривиален).

**Фикс:** обновить `multer` ≥2.5, `sharp` ≥0.35.6, `socket.io`/`engine.io`, `express` 4.22.3; прогнать `verify`; добавить `npm audit --omit=dev` в проверки.

### P1-13. Квота загрузок и `/uploads`

**Где:** `server/src/index.ts:145` (квота после записи), `server/src/index.ts:190` (`express.static` без авторизации), `server/src/config.ts:11`.

**Суть:** параллельные загрузки проскакивают квоту; глобального лимита диска нет; UUID-файлы доступны без проверки комнаты; удаление папки fire-and-forget.

**Фикс:** резервировать место до записи, учитывать производные, глобальная квота/мониторинг, авторизованная раздача, дождаться удаления и логировать ошибки.

## P2. Высокий приоритет

### Архитектура и контракт

| ID    | Проблема                                                                                                                                                            | Где                                                                                                         | Фикс                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| P2-01 | 41-модульный runtime-цикл вокруг `context.ts` (126 runtime-рёбер; с type-only — 57 модулей)                                                                         | `socket/context.ts:23 → effects.ts:3 → forms.ts:8 → guards.ts:5 → reactions/queue.ts:4 → context.ts`        | Вынести `isDmViewer` в `room/roles.ts`; сузить зависимости до `socket/ports.ts`                           |
| P2-02 | Инверсия `domain → rules`: `domain/room.ts` и `socket/contract.ts` импортируют `SpellDef`/`MetamagicCast` из rules                                                  | `shared/src/domain/room.ts:4`, `shared/src/socket/contract.ts:7-8`                                          | Перенести `SpellDef`/`SpellAuto` в `domain/automation.ts`, `MetamagicCast` в `domain/actions.ts`          |
| P2-03 | ESLint-границы слабые: globals browser+node для всех TS; `no-restricted-imports` ловит только bare `server/*`/`client/*`, не relative; shared node/DOM не запрещены | `eslint.config.mjs:18,35,44,54`                                                                             | Отдельные globals по слоям; паттерны `**/server/**`, `**/client/**`; graph-check в deploy-тестах          |
| P2-04 | Barrel `shared` — 923 имени из 85 модулей; `rules.ts` — 683 имени из 51; компилятор automation выставлен наружу                                                     | `shared/src/index.ts`, `shared/src/rules.ts`                                                                | Явный public API; compiler — в subpath `shared/automation`; корень — domain + contract + стабильные rules |
| P2-05 | Сервер импортирует корневой barrel 96 раз; Node ESM не делает tree-shaking; грузятся все 85 модулей                                                                 | `server/src/socket/context.ts:2-17` и др.                                                                   | Subpath-экспорты `shared/domain`, `shared/rules`; постепенный перевод импортов                            |
| P2-06 | 18 имён событий в обе стороны, 6 с разным payload; `ErrorCode` вне shared; 9 ack могут не ответить; runtime-валидации нет                                           | `shared/src/socket/contract.ts`, `server/src/socket/errors.ts:4`, `server/src/socket/context.ts:156-168`    | Развести имена по направлению; typed ack/error; `ErrorCode` в shared; runtime-схемы                       |
| P2-07 | Нет `protocolVersion`/capabilities; старые вкладки после рестарта ломаются на новых prompt/payload                                                                  | `shared/src/socket/contract.ts`, `client/src/net/bridge.ts:65-83`                                           | Handshake с версией/capabilities, отказ несовместимому join, принудительный reload                        |
| P2-08 | Нет `schemaVersion` у `PersistedRoom`; `hydrateRoom` «всё или ничего»; один `null` в `sheets` теряет комнату; `customSpecs` валидируются поверхностно               | `server/src/roomTypes.ts:26-31`, `server/src/roomNormalize.ts:69-137`, `server/src/customSpells.ts:155-162` | Версия схемы + миграции/quarantine; посекционная гидратация; полная проверка спеков + deploy-фикстуры     |
| P2-09 | `roomTypes.ts` — type-hub на 76 type-only импортов; нет разделения `Room`/`RoomView`/`PersistedRoom`                                                                | `server/src/roomTypes.ts:14`                                                                                | Разделить runtime/DTO/persisted; маппинг в `room/state.ts`                                                |
| P2-10 | Type-only циклы домена (5 модулей) и компилятора automation (4 модуля)                                                                                              | `domain/actions.ts:2`, `rules/automation/materialize.ts:3`, `compile.ts:45`, `variants.ts:2`                | Вынести общие примитивы/типы в `domain/base.ts` и `automation/types.ts`                                   |
| P2-11 | Клиентский `lib`/`store` зависит от компонентов (`DiceRollFace`, `spellIcons`)                                                                                      | `client/src/lib/rollAnimTiming.ts:1`, `client/src/store/types.ts:35`, `client/src/lib/spellIcons.ts:9`      | Перенести типы/загрузчик в `client/src/domain` или `lib`                                                  |
| P2-12 | UI-хабы с высоким churn: `TableTop` 35 импортов/74 правки, `ActionPanel` 25/56, `TableScreen` 30                                                                    | см. файлы                                                                                                   | Вынести хуки/leaf-компоненты, не меняя API                                                                |

### Крупные модули и обязанности

| ID | Модуль | Строк | Что смешано | Фикс |
|---|---|---:|---|---|
| P2-13 | `SpellConstructorModal.tsx` | 3198 | Стейт + патчинг спеки + JSON + i18n + 25 derived-флагов + wizard + форма; `blankZoneAction` строит правила в UI | `constructor/patch.ts`, `model.ts`, `useConstructorDraft.ts`, stage-компоненты; effects — в `EffectListEditor` |
| P2-14 | `ActionPanel.tsx` | 1395 | Рендер + DnD + resize + tooltip + активация фич (123-строчный `activateFeature`) | `lib/actionPanelItems.ts` (дескрипторы вместо JSX), `useFeatureActivation`, `usePanelColumns`, `ActionPanel/*` |
| P2-15 | `TableTop.tsx` | 1100 | Камера/drop/кисти/стены/двери/leap/scatter/aim + click-intent + `measure` + `visionView` | `lib/table/clickIntent.ts`, `lib/vision/veilRects.ts`, `useAttackMeasure`, `useDoorTool` |
| P2-16 | `server/src/socket/actions.ts` | 1242 | Один `action:use` 591 строка: auth, поиск действия, turn/legendary, range, attack, spell, special, automation | `handlers/actions/{attack,spell,granted,zone}.ts`, `spendActionCost`; `registerActionHandlers` < 100 L |
| P2-17 | `automation/execute.ts` | 1220 | `runWeaponAttacks` 411, `resolveRay` 327, дубли `rollAll/applyAll`; секвенция/промпты/урон/FX/концентрация | `automation/run.ts`, `weaponSequence.ts` с явным `SequenceState`, `prompts.ts` |
| P2-18 | `RoomManager` (`rooms.ts`) | 589 / 96 методов | Persistence + DTO + ~80 делегатов в `room/*`; любой новый вызов = новый метод | `RoomRegistry` отдельно; доменный фасад по `Tokens/Combat/Effects`; новые операции — напрямую из `room/*` |
| P2-19 | `SpellPopover.tsx` | 716 | 188-строчный `submit`: выбор доставки + payload + спец-кейсы; нет тестов | `lib/castDelivery.ts` (чистая `pickCastDelivery`), `CastOptions` |
| P2-20 | `TokenView.tsx` | 587 | `computeRoute`, drag, RAF-анимация ходьбы + рендер; нет тестов | `lib/walk/route.ts`, `useTokenDrag`, `useWalkAnimation` |
| P2-21 | `spellResolve.ts` | 518 | `validateSpellCast` 337 строк, 64 выхода по коду; порядок проверок — неявный контракт | `spell/validators/*.ts` — упорядоченный массив валидаторов по семьям |
| P2-22 | `room/effects.ts` | 1023 | `tickEffects` 177/9 каналов + HP/смерть + концентрация + иммунитеты | `effects/tick.ts`, `effects/hp.ts`, `effects/concentration.ts`, явный `TickOutcome` |
| P2-23 | `zones.ts` | 689 | Свои duration/concentration (`tickZones`, `concentrationAlive`) vs `effects.ts`; `applyZonePayload` 102 | Общий `durationTick`/`concentrationAlive` в `room/effects`; payload — в `zones/payload.ts` |
| P2-24 | `automation/{spec,schema,compile}.ts` | 569+1445+1345 | 4 представления одной спеки; `validateSpec` отдельный visitor; schema руками | `automation/validate.ts` — единый visitor; schema генерировать/проверять; compile — только компиляция |
| P2-25 | `EffectListEditor.tsx` | 657 | ~25 мутаторов + адаптеры `ValueExpr` + словари + `LightFields`; стал UI-китом | `lib/effectDraft.ts`, `ui/options.ts`, секции `EffectExtras/Uses/Escape` |
| P2-26 | `MonsterAbilityEditor.tsx` | 669 | Полный инлайн-редактор способности; третий экземпляр duration/area | `AbilityCard`, `abilityPatch.ts`, общие словари |

### Дубли правил с реальными расхождениями

| ID | Что дублируется | Где | Уже расходится |
|---|---|---|---|
| P2-27 | Валидация клинковых кантрипов | `spellResolve.ts:156-188`, `bladeCantrips.ts:41-77` | `rangeLong` учитывается только в валидации; `overridden` (Shillelagh) — только в резолве |
| P2-28 | Сбор преимуществ/помех и reach | `attackResolve.ts:265-395`, `automation/execute.ts:323-393`, `TableTop.tsx:345-440` | Клиент применяет `reach` всегда; сервер — только в свой ход; senses из разных источников; `advantageInZone` только в одной копии |
| P2-29 | Движок зон: спас/урон/лечение | `zones.ts:100-195`, `automation/execute.ts:731-891` | Зона игнорирует `damageRollParts`, Empowered/Spellfire/вдохновение |
| P2-30 | Проверка свободного места | `teleport.ts:35-43`, `token.ts:165-183`, `forms.ts:48-78`, `summons.ts:62-75,93-136`, `maneuverSwap.ts:58-81`, `room/effects.ts:62-90` | Разные inset; `shapeSpotFree` не игнорирует `isBanished` |
| P2-31 | Лечение хитами/отдыхом | `resources.ts:43-77,80-101` vs `room/effects.ts:900-971`, `socket/damage.ts:151-165` | `healBlocked`/`maximizeHealing`/temp HP/форма не учитываются |
| P2-32 | AC | `room/combat.ts:351-354`, `client/lib/ac.ts:15-24`, `TokenMenu.tsx:121-127`, `LoadoutPanel.tsx:54`, `ResourcesPanel.tsx:142-150` | 5 приоритетов источников; Wild Shape/Polymorph показывают разное |
| P2-33 | `TokenSummon.formKey` | `domain/token.ts:44`, `socket/summons.ts:340-345`, `shared/src/fields.ts:164-173` | Теряется при `normalizeSummon` — после рестарта фамильяр/сенсы работают иначе |
| P2-34 | Смайты | `shared/rules/spellCast.ts:137-167` (3 таблицы), `automation/specs/smites.ts`, `socket/smites.ts:93-106` | Новый смайт требует 3–4 правок; `SMITE_RANGE` может молча скрыть |
| P2-35 | Дальность заклинаний и высота | `spellResolve.ts:412-418` (`creatureTargetIssue` без altitude), `automation/execute.ts:249-253` (проверка после списания) | Melee-спелл по летающей цели: валидация пропускает, слот тратится, резолв отказывает |
| P2-36 | `ActionCost` | `domain/actions.ts:5-13`, `normalize/actions.ts:18`, `MonsterAbilityEditor.tsx:33-38` | UI знает 4 из 8 значений; `legendary/lair/movement/special` отображаются как «Действие» |
| P2-37 | Примитивы форм | `SpellConstructorModal` (106 `<Field>`, 41 checkbox-row), `MonsterAbilityEditor`, `EffectListEditor` | Разные clamp/min/max; `toggleCondition`/`toggleImmunity` почти дословно |
| P2-38 | Socket-handler boilerplate | 69 `ctx.on`; 20 `rejectIfReaction`, 15 `scopedToken`; author lookup 9 раз; ручные `saveSoon` | Новый handler легко забывает guard; лишние saveSoon |
| P2-39 | Иммунитеты к состояниям | `room/effects.ts:313-331,536-555`, `socket/token.ts:241-245`, `CharacterSheetModal.tsx:52-59` | `immuneFromSource` отсутствует в ручной правке; форма/статблок расходятся |
| P2-40 | Тик условий и тик эффектов | `room/effects.ts:274-307` vs `486-662` | Два жизненных цикла, разные сообщения/порядок; правила расходятся |

### Синхронизация состояния (системно)

| ID | Проблема | Где | Фикс |
|---|---|---|---|
| P2-41 | Snapshot-паттерн: локальный черновик → запись целиком без базы | TokenMenu, CharacterSheet, Resources, SpellConstructor, map-слои (fog/walls/areas/lights с trailing-throttle) | `rev`/`ifMatch` + dirty-поля + авто-resync; серверные инварианты производных полей |
| P2-42 | Окно реакции блокирует движение частично и молча; OA тихо пропускаются | `guards.ts:49-55`, `token.ts:84-132`, `combat.ts:126-151` | Блокировать всё движение с `fail` или ставить OA в очередь; убрать silent-отказы |
| P2-43 | Поход не персистится; `movingTokens` переживает reconnect и доигрывает устаревший ход | `slices/room.ts:29-33`, `uiReset.ts:5-13`, `TokenView.tsx:212-297` | Чистить `movingTokens/dragGhost` в `onDisconnected`/`onRoomJoined`; серверное намерение похода |
| P2-44 | Блокировка токена только UI; сервер не проверяет `lockedBy`, снять может любой | `token.ts:134-141`, `room/tokens.ts:218-224`, `room.ts:141-149` | Серверный lease (`lockedBy` + expiry), проверка владельца на move/update/unlock |
| P2-45 | Таймаут reconnect-join стирает комнату, хотя сервер уже впустил игрока | `bridge.ts:17-35,65-73`, `slices/room.ts:85-96` | Retry с backoff без очистки; отличать `roomNotFound` от таймаута; рефетч снапшота |
| P2-46 | `room:joined` сбрасывает карту/выделение и не чистит reaction/prompt | `slices/room.ts:35-57`, `uiReset.ts:5-13` | Сохранять `viewMapId`; включить офферы в сброс; рефетч окон после join |
| P2-47 | Один слот `promptOffer` против множества серверных промптов | `slices/prompts.ts:8`, `PromptHost.tsx:8`, `socket/prompts.ts:23` | Клиентская очередь по `id` или серверный запрет второго промпта адресату |
| P2-48 | Удалённая комната может воскреснуть из позднего таймера | `store.ts:59-78,125-135`, `rooms.ts:74-81`, `prompts.ts:53,76-88` | Tombstone/deleted-флаг; проверка `manager.get(code)` в `saveSoon`; таймеры проверяют живость |
| P2-49 | `CharacterSheetModal`/`ActionPanel` сохраняют лист целиком без версии | `CharacterSheetModal.tsx:61-72,403-413`, `slices/sheet.ts:9-21`, `socket/sheet.ts:16-56` | `rev` листа + отказ устаревшему сохранению; field-level patch |

### Тесты, i18n, ops

| ID | Проблема | Где | Фикс |
|---|---|---|---|
| P2-50 | Client coverage 37.9%; `handlers.test.ts` 8441/223/105; `makeToken` продублирован | `server/src/socket/handlers.test.ts`, `server/src/test/fixtures.ts`, `client/src/test/fixtures.ts` | Разбить по доменам; общий test-kit; покрывать `client/src/lib` и панели; mutation/parity |
| P2-51 | Захардкоженный английский в `RollMenu`; русские серверные `name`/`subject` в EN-чате; сырой `system.movement.fell` | `RollMenu.tsx:152-232`, `attackRiders.ts:205`, `fall.ts:41-44`, `i18n/system.ts:29` | Коды вместо строк; `movement.fell` без двойного префикса; тест разрешения system-кодов |
| P2-52 | Модалки без dialog-семантики/focus trap/возврата фокуса; карта/инициатива/чат mouse-only | `Modal.tsx:36-49`, `PromptFrame.tsx:46-51`, `TableTop.tsx:910-918`, `MapsPanel.tsx:123-129` | Единый `Dialog`; кнопки вместо div/img; `aria-pressed`; `role=log/status` |
| P2-53 | Нет адаптивности: фиксированные панели 360/380/320/340, один media-query, тач-таргеты 18–28 px | `styles/chat.css:1-14`, `join.css:9-19`, `actions.css:1-6`, `resources.css:26` | Breakpoints/max-width, сворачиваемые панели, тач-таргеты ≥40 px или desktop-only |
| P2-54 | Ops: health всегда `ok`, `uncaughtException` не завершает процесс, нет бэкапов/rollback | `server/src/index.ts:31-41,92`, `DEPLOY.md:11` | Flush + `exit(1)` при фатальных; health с записью/возрастом; снимок перед деплоем |
| P2-55 | Лицензии: non-SRD корпус, нет `LICENSE`/`NOTICE`/видимой атрибуции; `D&D VTT` в имени | `shared/src/data/spells.json`, `Legal_TODO.md:25-39`, `README.md` | SRD-only профиль, LICENSE/NOTICE, страница атрибуции, переименование при публичном релизе |
| P2-56 | Сборщики тянут 5e.tools с `main` без пиннинга/checksum/schema-валидации | `scripts/build-*.ts:12-14`, `data.deploy.test.ts:36-50` | Закрепить commit SHA, sha256 исходников, schema-валидация, vendored-снимок |
| P2-57 | Наблюдаемость: нет access/audit-логов, слабый контекст ошибок, метрик/алертов нет | `server/src/index.ts:217`, `socket/context.ts:161-162` | Структурные логи с room/player/request-id, audit, метрики, ротация |
| P2-58 | Воспроизводимость: нет `packageManager`/`.nvmrc`; npm 10 vs 11 `allowScripts`; Dockerfile root/no healthcheck | `package.json:47-49`, `Dockerfile:1,7,15` | Закрепить Node/npm, digest base image, non-root, HEALTHCHECK, tini |
| P2-59 | HTTP-харденинг/rate limit: нет CSP/HSTS/frame-ancestors, rate limit на join/admin/upload, `maxHttpBufferSize=10MB` | `server/src/index.ts:24,59-63`, `DEPLOY.md:83-90` | helmet/CSP/HSTS, rate limit, уменьшить buffer, логировать попытки |

## P3. Хвост

| ID | Проблема | Где | Фикс |
|---|---|---|---|
| P3-01 | 40 `as unknown as`, 295 non-null, 7 `eslint-disable`; `ctx.on` стирает payload-типы, `LooseSocket`/`as never` | `server/src/socket/context.ts:156-168`, `client/src/store/helpers.ts:59-112`, `fields.ts:209-253` | Generic `ctx.on`, typed emit, `pickFields`/mapped type, `satisfies` для field specs |
| P3-02 | 15 мёртвых экспортов и мёртвые методы стора; `useFeatureText` не вызывается — описания черт не загружаются | `server/src/spells.ts:17`, `shared/src/rules/hands.ts:18,39`, `client/src/i18n/useLocalizedText.ts:55` | Удалить или подключить; `knip`/`ts-prune` в CI |
| P3-03 | Одинаковые имена типов с противоположным смыслом: `AppSocket` client/server; `Point`/`WorldPoint` дублируются | `client/src/net/socket.ts:4`, `server/src/socket/context.ts:31`, `client/domain/interaction.ts:4`, `shared/rules/walls.ts:4` | `ClientSocket`/`ServerSocket`; общие геометрические типы в shared |
| P3-04 | 48 non-null в `SpellConstructorModal`; условия размазаны, новая ветка даёт TypeError | `SpellConstructorModal.tsx:197,487,1346,1398,1485` | Локальные дефолты/`patchNested`/явные проверки |
| P3-05 | Дубли `token:update`/лишние broadcast на один тик; `pruned` не дедуплицируется с `changedTokens` | `socket/conditions.ts:73-83`, `room/effects.ts:624-625`, `context.ts:265-292` | Дедуп по `token.id`, один `emitChanged` на handler |
| P3-06 | `ActionCost` в трёх местах; UI знает 4 из 8 | `domain/actions.ts:5-13`, `normalize/actions.ts:18`, `MonsterAbilityEditor.tsx:33-38` | `ACTION_COSTS` + i18n-карта из shared |
| P3-07 | Три редактора выбора фич (~470 строк) с разными лимитами/причинами | `InvocationsForm`, `ManeuversForm`, `MetamagicForm`, `WildShapeForm` | `FeatureChoicePicker<T>` с адаптером |
| P3-08 | `EffectListEditor` — редактор + словарь + UI-кит; адаптеры `ValueExpr` не тестируются | `EffectListEditor.tsx:29-178,491-636` | `lib/effectDraft.ts`, `ui/options.ts`, `ConditionChipGroup` |
| P3-09 | `custom:import` без ack/версии: ошибка приходит в чат после закрытия модалки | `SpellConstructorModal.tsx:646-657` | Ack + версия/`ifMatch` |
| P3-10 | Admin/test-события в продуктовом контракте (`admin:*`, `room:create.test`) | `shared/socket/contract.ts:72,235-261` | Отдельный `AdminEvents`, не включать в клиентский `AppSocket` |
| P3-11 | Клиент доверяет S2C без нормализации; новый `ChatMessage.kind` роняет чат | `net/bridge.ts:110-143`, `ChatPanel.tsx:128-161` | Нормализация на границе, fallback-рендер, Error Boundary |
| P3-12 | `main.tsx` — 17 `import.meta.glob` и 36 lab-id; дев-лаборатории в продуктовом entrypoint | `main.tsx:13-100,117-221` | Один glob `./lab/*.tsx` + route map; вынести в dev-only модуль |
| P3-13 | i18n: 144 группы дублей; `Senses`/`Perception`, `Targets`/`Creatures`, `Open`/`Reveal`; 4 неиспользуемых `gridDelivery.*` | `ru.ts:398,464,509,1121`, `en.ts:512,1178` | Глоссарий, `ui.common.*`, удалить мёртвые ключи; не сливать контекстные |
| P3-14 | Остаточный английский в RU и нет плюрализации: `humanoid`, `Pact`, `Empowered Spell`, «2 раунд.» | `BestiaryPanel.tsx:110-117`, `ru.ts:714,875,1761-1774`, `ConditionChips.tsx:22` | `creatureTypeLabel`, перевести термины, использовать `plural()` |
| P3-15 | Lazy-чанки/картинки при сбое оставляют вечную загрузку/пустой стол; `window.alert` | `lib/bestiary.ts:7-15`, `BestiaryPanel.tsx:43-45`, `TableTop.tsx:83-93` | `.catch` + retry, сброс rejected pending, inline-ошибки вместо alert |
| P3-16 | `prefers-reduced-motion` частично: ходьба токена и двери игнорируют настройку | `TokenView.tsx:259-291`, `DoorView.tsx:34-42` | Общий `prefersReducedMotion()`; ставить конечную позицию без RAF/tween |
| P3-17 | Документация устарела: 68 событий vs 70; 428 файлов/184 теста vs 440/203 | `ARCHITECTURE.md:30`, `docs/backlog/architecture.md:5,9` | Обновить или убрать точные числа (DOC-03) |
| P3-18 | i18n-файлы — лидеры churn (127/125 правок), 2200 строк каждый | `client/src/i18n/ru.ts`, `en.ts` | Разложить по feature-файлам и собирать в `index.ts` |
| P3-19 | Тестовые фикстуры `makeToken` идентичны в client/server; 799 вызовов | `server/src/test/fixtures.ts:14-51`, `client/src/test/fixtures.ts:14-51` | Общий test-kit/фабрики сценариев |
| P3-20 | `hydrateRoom` не нормализует `resources`/`chat`; битый лист/код теряет комнату | `roomNormalize.ts:103-137`, `store.ts:107` | Посекционная валидация, quarantine, тесты на null/старые снимки |

## Отложено. Производительность

По решению владельца производительность не входит в текущий срез, но зафиксирована:

| ID | Проблема | Где |
|---|---|---|
| PERF-01 | `TokenView` O(N²): `useCanControl` строит set по всем токенам, `useVisionViewers` и `useMapLight` сканируют карту на каждый токен | `TokenView.tsx:74,80,81`, `lib/control.ts:75-85`, `lib/useVision.ts:25-29`, `lib/light.ts:43-104` |
| PERF-02 | `token:step` на каждую клетку + глобальные `settleAltitudes`/`syncSurrounded`/zone-scan | `socket/token.ts:118-132`, `socket/context.ts:143-167`, `socket/surrounded.ts:10-25` |
| PERF-03 | `emitChanged`/`emitToken` пересчитывают статы на каждого игрока; `playerControlsToken` сканирует карту | `socket/context.ts:233-257` |
| PERF-04 | Офферы реакций квадратичны; `withinFeet` ищет карту/токен полным обходом | `reactions/spellReactions.ts:264-283`, `room/helpers.ts:21-33` |
| PERF-05 | `TableTop` перерисовывается на hover; `ZoneLayer` рендерится дважды и пересчитывает клетки | `TableTop.tsx:134,1018-1081`, `ZoneLayer.tsx:102-412` |
| PERF-06 | Vision пересчитывается на любой патч токена и камеру; `cellBounds` зависит от всей карты | `TableTop.tsx:183-194,459-540` |
| PERF-07 | Туман — до 50 000 Konva `Rect`, пересоздаются на каждый рендер | `TableTop.tsx:447-448`, `ObjectsLayer.tsx:163-173` |
| PERF-08 | `ActionPanel`/`useActionContext` пересчитывают всё на изменение карты; 16 filter/sort без memo | `lib/useActionContext.ts:70-283`, `ActionPanel.tsx:332-407` |
| PERF-09 | Главный чанк 1.35 МБ; статические `TableScreen`/`RoomSettingsModal`/`CharacterSheetModal`/Konva на экране входа; `features.json` в main | `client/dist`, `App.tsx:5-7`, `TableScreen.tsx:5-30`, `RoomSettingsModal.tsx:8`, `ChatPanel.tsx:14` |

## Что не является проблемой

- Границы слоёв и отсутствие `shared → DOM/node`.
- Полнота socket-контракта (70/70, 36/36).
- Strict TypeScript и отсутствие реальных `any`/`@ts-ignore`.
- Покрытие shared/server (88.3%/83%) и зелёные тесты.
- Атомарная запись комнат (tmp + rename), lockfile, systemd `Restart=always`.
- Отсутствие дублей `react`/`konva`/`three`/`socket.io-client` в бандле.
- Уже вынесенные Konva-слои и часть панелей.
- Паритет i18n-ключей/плейсхолдеров и покрытие 105 `ErrorCode`.

## План срезов

1. **«Не терять данные» (1–2 дня):** P1-01…P1-05, P1-11; dirty-поля + `rev`, серверная высота, две вкладки, `endTurn` с `commandId`, офлайн-очередь, fail-closed admin token.
2. **«Правила — один источник истины» (3–5 дней):** P1-06…P1-10, P2-27…P2-35; общие `castSpotIssue`, `placementFree`, `attackContext`, `applySavePayload`, `spendTurnSlot`; invariant/property-тесты.
3. **«Контракт и модули» (постоянно):** P2-01…P2-26, P2-51…P2-53; разрыв SCC, typed socket/ack/error, protocol/schema version, lazy-модалки, разбиение тестов, i18n-коды, Dialog/a11y. God-модули — только opportunistically.
4. **Отложено:** PERF-01…PERF-09.

## Ограничения аудита

- Аудит статический + точечные тесты; динамического fuzz/load-testing не было.
- VPS не инспектировался; ops-выводы по `DEPLOY.md`/`Dockerfile`.
- CVE-достижимость оценена по code-path, без PoC.
- Права на пользовательские портреты/загрузки в `server/data` не проверялись.
- Производительность не профилировалась (по решению владельца).

## Ссылки

- [[2026-12-02-dnd-vtt-audit-top20|20 главных пунктов]]
- `REFACTOR.md` — открытый архитектурный долг R7–R20
- `docs/backlog/architecture.md` — предыдущий аудит 25.11.2026
- `AGENTS.md` — правила сессии и деплоя (локальный)
