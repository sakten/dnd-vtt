# HANDOFF — сессия 03.12.2026

База: `master`, коммит `4d6c9d1` (P2-50a/b/c, P2-19, P2-16, P2-21), запушен в `origin/master`; рабочее дерево чистое, кроме локальных правок `audits/*.md`.
Основная рабочая копия — `E:\MyProjects\DND_VTT`; локальный сервер на `:3001` работает на свежей сборке (`assets/index-DN-1dTBE.js`).
VPS: владелец задеплоил `4d6c9d1`, прод работает по его проверке; с текущей машины TCP до VPS по-прежнему недоступен (22/8443 timeout), поэтому независимо health/игру не проверял.

Итог вечерней сессии: P2-50a/b закрыты, P2-50c — частично (coverage 46.8% lines); P2-19 и P2-21 закрыты; P2-16 разложен на модули, но `registerActionHandlers` ещё ~197 строк. Финальный `npm run verify` зелёный.

## Что сделано по аудиту 02.12.2026

1. **P1-01 — сохранность комнаты** (`1bb2469`).
   - `SAVE_MAX_AGE_MS = 30000` (`VTT_SAVE_MAX_AGE_MS`): max-age не сбрасывается событиями, в отличие от debounce.
   - `flushRoom` после выхода последнего игрока; `/api/health` отдаёт `save` (`pendingRooms`, `oldestPendingMs`, `lastWriteAgoMs`, `stale`).

2. **P1-04 — идемпотентный endTurn** (`142fa1c`).
   - `CombatState.turnSeq`; устаревший `turnSeq` в `combat:endTurn` игнорируется, двойной клик не пропускает ход.
   - Клиент отправляет seq; в `InitiativeBar` 500-мс guard.

3. **P1-02 — устаревшие формы** (`63e07b1`).
   - `TokenMenu`: baseline при открытии, уходят только изменённые поля; HP — дельтами `token:hp`; условия мержатся three-way; `elevation` только DM.
   - `ResourcesPanel`: updater применяется к последнему `resources` из стора.
   - `CharacterSheetModal`: C2S `sheet:patch { sheet, base }`; сервер мержит изменённые ключи. Старый `sheet:update` оставлен для старых вкладок.

4. **P1-05 — офлайн-очередь** (`91f8479`).
   - `client/src/net/outbox.ts`: гейт закрыт до `room:joined`; события копятся в очереди, throttled схлопываются по ключу, после join досылаются по порядку.
   - Офлайн-оптимистичные действия не откатываются по таймауту; очередь чистится при закрытии комнаты/join error/dispose.

5. **P1-12 — prod-зависимости** (`85e87ff`).
   - `express` 4.22.3, `multer` 2.5.0, `sharp` 0.35.6, `socket.io`/`socket.io-client` 4.8.4; `engine.io` 6.6.13, `engine.io-client` 6.6.8, `ws` 8.23.1, `body-parser` 1.20.9, `proxy-addr` 2.0.8, `qs` 6.17.1.
   - Overrides: `body-parser`, `proxy-addr`, `qs`, `engine.io-client.ws`.
   - `npm run audit:prod` = 0 (и локально, и на VPS). Полный `npm audit` теперь тоже 0 после обновления dev-зависимостей.
   - Добавлен скрипт `npm run audit:prod`.

6. **P1-06 — max HP персонажа** (`c152e3e`).
   - `server/src/room/hp.ts`: max HP = лист + уникальные `maxHp`-эффекты со всех токенов персонажа (дедуп по `sourceKey`).
   - `resources:update` не доверяет клиентскому `hp.max`; `sheet:update` синхронизирует max до/после фичевых эффектов.
   - Tough/Aid на двух токенах не удваиваются; Aid поднимает max/current, temp HP не трогает; отдых возвращает базу.

7. **P1-07 — концентрация** (`c152e3e`).
   - Utility-концентрация снимает прошлую (Far Step при Hex).
   - `expireZone` гасит концентрацию при естественном окончании зоны (раунды/maxRounds/заряды/dealtLimit).
   - `clearEffectsForPlayer` делает `pruneConcentration` для снятых эффектов-целей.

8. **P1-08 — экономика действий и range/LOS** (`7d6849f`, master).
   - `attackAvailable` учитывает `actionOrBonusOnly`: Slow после бонусного действия гасит атаку.
   - `spells.ts` проверяет `slotSpendable` и результат `spendSlot` через `spendTurnSlot`; при занятом слоте ячейка/ресурсы не тратятся.
   - `server/src/socket/targeting.ts`: `validateCreatureTargets`/`validateAreaOrigin` — дистанция, стены, высота для melee.
   - Проверка подключена к save-способностям с creature-target и к `useGrantedAction` (Magic Stone, Heat Metal, Eyebite, Holy Weapon burst и т.п.); area-origin считается от кастера.

9. **P1-10 — Distant Spell для зон** (`0c3733c`, master).
   - `collectSpellCast` принимает `metamagic` и считает range через `metamagicRangeFeet` (с инвокациями) до проверки точки.
   - Fireball/Distant на 200 ft проходит; без метамагии та же точка по-прежнему `outOfRange`.

10. **P1-05 residual — resources patch/rev** (`60eb67f` + `c156a81`, master).
    - `PlayerResources.rev` растёт в `emitResources`; `resources:patch { base, resources, baseRev }`.
    - Сервер трёхсторонне мержит с текущим состоянием: неконфликтные правки применяются, конфликтные остаются серверными.
    - `ResourcesPanel` шлёт patch; legacy `resources:update` оставлен для старых вкладок, rev клиента не принимает.
    - Тесты: HP+ячейка, конфликт HP, добавление/удаление ресурсов, legacy rev.

11. **VPS Node 20 → 22** (`03.12.2026`, только ops).
    - NodeSource `node_22.x`: `node v22.23.5`, `npm 10.9.9`; старый Node 20.20.2.
    - Бэкап данных перед апгрейдом: `/root/node-upgrade-2026-12-03/dnd-vtt-data-before-node22.tar.gz` (~134 МБ).
    - `npm ci` + `npm run build` на VPS; `dnd-vtt` active, health OK; `npm run audit:prod` — 0; `sharp` (webp) загружается.

12. **Deploy P1-08/P1-10/P1-05** (`f8d8e4a`, 03.12.2026).
    - `origin/master` `839831a..f8d8e4a`; VPS `git reset --hard origin/master`, `npm ci`, `npm run build`, `systemctl restart dnd-vtt`.
    - Публичный HTTPS 200, bundle `index-DPCThCyK.js`, health `{ok:true,save:...}`, `npm run audit:prod` — 0.
    - x-ui/Caddy/PostgreSQL/fail2ban active; `server/data` не трогался.

13. **VPS apt + dev-зависимости** (`2dd2d5d`, 03.12.2026).
    - `apt-get --with-new-pkgs upgrade`: 94 пакета + ядро `6.1.192-3`, reboot; работает `6.1.0-57-amd64`, `reboot-required` нет.
    - Бэкап данных: `/root/apt-upgrade-2026-12-03/dnd-vtt-data-before-apt.tar.gz`; `packages-before.txt`, `apt-upgrade.log` там же.
    - `npm update`: vitest `4.1.12`, vite `6.4.6`, eslint `10.16`, puppeteer `25.19`, транзитивные фиксы; `npm audit` и `audit:prod` — 0 локально и на VPS.
    - VPS задеплоен на `2dd2d5d`, bundle `index-572HGiyQ.js`, публичный HTTPS 200; x-ui/Caddy/PostgreSQL/fail2ban active.

14. **P2-01a — isDmViewer из context** (`162a653`, master).
    - `server/src/room/roles.ts`: `isDmViewer` вынесен из `socket/context.ts`; обновлены `leaps`, `sorceryPrompt`, `reactions/queue`, `reactions/internal`.
    - Runtime-SCC: было 41 (с `context`), стало 35 (без `context`). Остаточный 35-цикл — отдельный вопрос P2-01b.
    - Тест `isDmViewer`; shared 1024, server 913, client 470, smoke 213/0.

15. **P2-01b B1/B2 — постепенный разрыв цикла** (`19d7ec8`, master).
    - B1: `playerScope` → `socket/scope.ts`, `isReactionPending` → `reactions/state.ts`, `LEAVE_GRACE_MS` → `socket/constants.ts`. Runtime-SCC: 35 → 31.
    - B2: `shapeLifecycle.ts` — shape-операции вынесены из `forms.ts`; `forms.ts` остался регистратором. `effects`, `effectsApply`, `tokenRemove`, `spellResolve`, `automation` больше не тянут `forms`.
    - B2 не уменьшил SCC (осталось 31): это разделение кода, а не разрыв рёбер. Для дальнейшего сокращения нужен B3 — ports/runtime.
    - shared 1024, server 913, client 470; smoke 213/0.

16. **P2-01b B2c1 — vision и attack math** (`93b44d5`, master).
    - `room/vision.ts`: `attackSight`/`attackUnseen`; `room/attackMath.ts`: `attackHitRoll`, `attackDamageRoll`, `mergeDamageMods`, `WeaponDamageMods`.
    - Runtime-SCC: 31 → 26. `leaps`, `reactions/internal`, `reactions/opportunity`, `automation/execute` больше не тянут `attackResolve` за этими функциями.
    - shared 1024, server 913, client 470; smoke 213/0.

17. **P2-01b B2c2 — teleport/dispel/reaction rules** (`bde612e`, master).
    - `teleportIssue` → `room/teleport.ts`; запросы Dispel → `room/dispel.ts`; reaction queries/helpers → `room/reactionRules.ts`.
    - `socket/reactions/internal.ts` удалён; `catSpringIssue` вышел из runtime-SCC.
    - Runtime-SCC: 26 → 25. Оставшийся цикл — боевое ядро вокруг `damage/triggers/automation/reactions`.
    - shared 1024, server 913, client 470; smoke 213/0.

18. **P2-01b B2c3 — hitByAttack и окна атаки** (`46a0e7c`, master).
    - `fireHitByAttack` → `socket/triggerDamage.ts`; урон передаётся apply-callback, `socket/hitByAttack.ts` удалён.
    - `createAttackWindowChain` слит в `socket/reactions/windows.ts`; `acAfterMods`/`totalAfterMissWindow` → `room/attackMath.ts`; `socket/attackWindowFlow.ts` удалён.
    - Runtime-SCC: 25 → 23. `automationMath`, `acAfterMods`-как-отдельный-модуль и reaction kinds не давали сокращения графа; взяты реальные мосты.
    - shared 1024, server 913, client 470; check:quiet, smoke 213/0; точечные attack/automation/triggers/reactions — 153/153.

19. **P2-02 — типы заклинаний в domain** (`5b05d85`, master).
    - `Spell`/`SpellDef`/`SpellAuto`/`MaterializedAutomation`, automation spec, `WallDims`, `DamagePartRole` и `MetamagicCast` → `domain/*`.
    - rules-файлы оставлены type-re-export шимами; `domain/room` больше не импортирует rules.
    - Public root API не менялся; shared 1024, server 913, client 470; check:quiet и lint зелёные.

20. **P2-04a — compiler API в `shared/automation`** (`8b9efea`, master).
    - `compileSpec`/`validateSpec`/`resolveSpec`/`formatSpecIssues`, `materialize*`, `generatedAutomation`, `syncChoiceDamage`, `AUTOMATION_SPECS` и spec-типы вынесены из корневого `shared`.
    - Runtime `automationForSpell`/`automationForAction` остались в rules; `SpellDef`/`SpellAuto`/`MaterializedAutomation` — в domain.
    - Обновлены импорты server/client/scripts/tests; build и check:quiet зелёные.

21. **P2-05a — subpath-импорты сервера** (`170e2fc`, master).
    - Добавлены `shared/domain` (21 модуль) и `shared/rules`; 150 импортов в 149 серверных файлах разложены по domain/rules/root.
    - Файлов с root-импортом `shared`: 152 → 50 (без тестов 102 → 44); 143 файла используют `shared/domain`, 100 — `shared/rules`.
    - check:quiet, build и smoke 213/0 зелёные.

22. **P2-04b — клиент/скрипты и ужатие root** (`e7f497f`, master).
    - 168 клиентских импортов разложены по `shared/domain`/`shared/rules`; 8 импортов в скриптах переведены на subpath.
    - Из `shared/src/index.ts` убран `export * from './rules'`; root теперь domain + contract + labels/dice/normalize/fields. Compiler/spec-типы в root не вернулись.
    - Файлов с root-импортом: 335 → 95; client 175 → 37; server 50; scripts 8.
    - `check:quiet`, build, typecheck скриптов и smoke 213/0 зелёные.

23. **P2-03 — границы слоёв и graph-check** (`7d5cd20`, master).
    - ESLint globals разведены: shared — изоморфные, server — node, client — browser, scripts/e2e — browser+node.
    - Import-границы ловят относительные `**/server/**`/`**/client/**` и `node:*`; `shared/domain` не может импортировать `rules`/`socket`.
    - `server/src/importBoundaries.deploy.test.ts` проверяет направления импортов и что root `shared` не экспортирует rules/compiler.
    - `test:deploy` (25/0), `check:quiet`, build и smoke 213/0 зелёные.

24. **P2-06a — ErrorCode и ack-контракт** (`c4880f7`, master).
    - `ErrorCode`/`ErrorParams`/`ActionIssue` → `shared/domain/errors.ts`; `ErrorPayload.code` типизирован.
    - В контракте появились `Ack`/`AckList`; `ctx.on` теперь отвечает `{ error: { code: 'badRequest' } }` при исключении/async-ошибке, не отвечает дважды.
    - Тест ack-обёртки; server 914, shared 1024, client 470; `test:deploy` 25/0.

25. **P2-06b — имена событий по направлениям** (`9073186`, master).
    - C2S: `room:settings:set`, `map:bring:request`, `library:patch`, `combat:entryUpdate`, `token:create`, `token:patch`; S2C-имена не менялись.
    - Обновлены сервер, клиент, smoke/e2e, тесты; e2e читает `VTT_URL`.
    - `check:quiet`, smoke 213/0 и e2e 132/0 зелёные.

26. **P2-09 — RoomView и явный PersistedRoom** (`1448e7a`, master).
    - `RoomView` добавлен в `shared/domain/room.ts`; контракт `room:joined` использует его.
    - `PersistedRoom` вынесен в `server/src/room/state.ts` как явный интерфейс (без `Omit<Room>`); `roomTypes.ts` — только runtime `Room`/`RoomPlayer`.
    - `toPersistedRoom` рядом с persisted-типом; тест проверяет отсутствие `socketId`/`isConnected` и глубокий снимок.
    - `check:quiet`, full `verify` (test:deploy 25/0, smoke 213/0, e2e 132/0, shots) зелёные.

27. **P2-10 — type-only циклы** (`bb79ef2`, master).
    - `AutomationOptions`/`SpellVariantDef` → `rules/automation/types.ts`; compiler type-цикл `variants ↔ materialize ↔ compile` убран.
    - `ActionCost`/`AreaSpec`/`ActionTargeting`/`ConditionKey`/`EffectDuration`/`AttackRangeType`/`BestiarySummonProfile`/`AutomationUtilityKind` → `domain/base.ts`.
    - Domain type-SCC: 5 → 2; остался type-only цикл `automation ↔ effects` (GrantedAction/LightSource/WeaponOverride vs effect types).

28. **P2-11 — lib/store без components** (`384283a`, master).
    - `DiceRollFace` → `client/src/domain/dice.ts`; `spellIcons.tsx` → `lib/spellIconsData.tsx`, загрузчик больше не импортирует `components`.
    - `rollAnimTiming`, `store/types`, `store/slices/rollAnim` переведены на domain-тип.

29. **P2-12 — leaf-компоненты и hotkeys** (`4332c69`, master).
    - `MapSprite` → `components/table/MapSprite.tsx`.
    - Чистые helpers ActionPanel (`choiceLabel`, `featureIconId`, константы) → `lib/actionPanel.ts`.
    - Delete/Escape-логика `TableScreen` → `lib/useTableHotkeys.ts`.
    - ActionPanel/TableTop остаются крупными: полный split на descriptors/hooks — отдельный остаток P2-12.

**P1-09 не менялся** — по решению владельца текущее поведение intended.

## Сессия 03.12.2026 (вечер)

30. **P2-50a — общий test-kit** (`d58ea74`).
    - `shared/testing` (`makeToken/makeMap/makeScene/makeResources`), реэкспорт в `client/src/test/fixtures.ts` и `server/src/test/fixtures.ts`; дубль `makeToken` убран.

31. **P2-50b — split handlers.test.ts** (`a7f83eb`).
    - 8658 строк/231 тест → 13 файлов `server/src/socket/handlers/*.test.ts`; `action:use` разделён на features/granted/monster/attacks; helpers в `server/src/test/handlers.ts`.

32. **P2-50c — покрытие панелей** (`878c5d7`, `3c7cc05`).
    - Добавлены тесты `ResourcesPanel`, `ChatPanel`, `RollMenu`, `InitiativeBar`, `MapsPanel`, `Toolbar`, `WallsPanel`, `SpellsPanel` — 38 тестов.
    - Client coverage: 38.6% → **46.8% lines** (components 25.3% → 35.4%). Остаток: `SpellPopover`-компонент, формы, крупные `automation.test.ts`/`rooms.test.ts`, mutation/parity.

33. **P2-19 — SpellPopover** (`e671cdf`).
    - `lib/castDelivery.ts`: чистый `pickCastDelivery` + `CastFacts`; 14 table-driven тестов, 100% lines / 79% branches.
    - `SpellPopover` 718 → 557 строк, `submit` 188 → 36; 9 вызовов `automationForSpell` за рендер → 1 `useMemo`.

34. **P2-16 — actions.ts** (`4ea2d84`, `4f1400c`).
    - `server/src/socket/actions.ts` 1247 → 307 строк; вынесены `actions/{common,zone,granted,attack,spell,special}.ts`.
    - `registerActionHandlers` пока ~197 строк: остались auth/lookup/turn/legendary/ability-validation; цель <100 не форсировали.

35. **P2-21 — валидаторы каста** (`4d6c9d1`).
    - `spellResolve.ts` 520 → 110 строк; `spell/validators/*` — 20 упорядоченных шагов, `HANDLED` для раннего успешного завершения.
    - Порядок проверок зафиксирован тестом; публичный `validateSpellCast`/`SpellCastInput` реэкспортируется.

36. **Стабильность тестов** (`553bb2d`).
    - `SpellConstructorModal.test.tsx`: ожидание ленивого бестиария увеличено до 5 с (флейк на coverage/параллельном прогоне).

37. **Деплой**.
    - GitHub: `origin/master` = `4d6c9d1`; все коммиты запушены.
    - Владелец задеплоил `4d6c9d1` и подтвердил, что прод работает. С текущей машины TCP до VPS (22/8443) не проходит, независимая проверка снаружи не выполнена.

## Проверки

- Финальный `npm run verify`: `test:deploy` 25/0, `check:quiet` shared 1024 / server **919** / client **522**, smoke 213/0, build, e2e 132/0, shots OK; typecheck/lint/docs зелёные (старый warning `client/src/lib/light.ts`).
- P2-50c coverage: client **46.8% lines / 45.7% statements**, components **35.4%**; `castDelivery.ts` 100% lines / 79% branches; `SpellPopover.tsx` 0% (исполняемых строк 161 → 123).
- P2-16: split-тесты handlers 231/231; `actions.ts` 307 строк, модули zone/granted/attack/spell/special.
- P2-21: 4 unit-теста порядка/сентинела; полный server 919/919.
- Локально `:3001` работает на `assets/index-DN-1dTBE.js`; `npm run audit:prod` — 0 (по прошлой проверке).
- VPS: `4d6c9d1` по словам владельца; health/bundle снаружи не проверены из-за TCP-блокировки текущего IP.

## Открытые задачи

1. P1-03/11/13 — принятые риски (две вкладки, fail-open admin, uploads) без пересмотра не трогаем.
2. P2-50c — остаток: coverage 46.8% lines / components 35.4%; крупные `automation.test.ts`/`rooms.test.ts` не разделены, mutation/parity не делались.
3. P2-16 — остаток: `registerActionHandlers` ~197 строк; при желании вынести auth/lookup/turn/ability-validation.
4. P2-51 — i18n: `RollMenu` hardcoded EN (`Attack/Save/Check/ROLL/Adv/Dis`), `fall.ts` отправляет `system.movement.fell` (клиент даёт `system.system.movement.fell`), `attackRiders` кладёт русские `subject` в EN-чат.
5. P2-54 — ops: health `ok` не учитывает `save.stale`, фатальные ошибки только логируются, регулярных бэкапов/rollback нет.
6. P2-01b/P2-06c/P2-07/P2-08/P2-10/P2-12 — остатки из `audit_todo.md`.
7. Проверить VPS с доступной сети: health, `systemctl is-active dnd-vtt`, bundle и игру после деплоя `4d6c9d1`.

## Грабли

- **Max-age:** не сбрасывается при `save()`; `remove` обязан отменять `maxAgeTimer`, иначе комната воскресает.
- **turnSeq:** опционален для старых вкладок; при смене активного id (`restoreActive`) seq обязателен.
- **P1-02 baseline:** при синхронизации неотредактированного поля сдвигать и baseline; HP current — только дельтами.
- **sheet:patch:** отсутствие ключа в draft при наличии в base = удаление; merge по union ключей.
- **Outbox:** гейт закрывается в `init`/`onConnected`/`onDisconnected`, открывается в `onRoomJoined`; очередь в памяти, reload её теряет.
- **Max HP:** не возвращать инкрементальный `res.hp.max += bonus` для персонажей с листом — только `characterMaxHp`/`syncCharacterMaxHp`.
- **Зоны:** `expireZone` обязателен для естественного окончания; `removeZone` сам концентрацию не чистит.
- **Экономика заклинаний:** предпроверка — `slotSpendable`, а не `actionSlotAvailable`; результат `spendSlot` обязателен (`spendTurnSlot`).
- **Range/LOS:** save с `targeting.kind='creature'` и `useGrantedAction` проверяются через `validateCreatureTargets`; area-origin — через `validateAreaOrigin` от кастера.
- **Триггерный урон:** `triggerDamage` не импортирует `damage`; `fireHitByAttack`/ответки принимают `applyDamage` колбэком. Не возвращать прямой импорт, иначе снова замыкается SCC.
- **Shared API:** compiler/editor — только `shared/automation`; runtime rules — `shared/rules`; типы/состояние — `shared/domain`. Root `shared` — domain + contract + labels/dice/normalize/fields; rules и compiler из root убраны. `domain/automationSpec` в root не экспортируется (spec-типы — через `shared/automation`/`shared/domain`).
- **Границы слоёв:** `shared/domain` не импортирует `rules`/`socket`; client не импортирует server/node; server — client/browser; e2e-скрипты — легальный browser+node. При добавлении импорта сначала проверить `test:deploy` graph-check.
- **Socket-контракт:** C2S и S2C имена не должны совпадать; конфликтующие C2S — `room:settings:set`, `map:bring:request`, `library:patch`, `combat:entryUpdate`, `token:create`, `token:patch`. Ack-хендлер обязан ответить один раз; обёртка `ctx.on` страхует от исключений. `ErrorCode` — только в shared.
- **Distant Spell:** range area-точки проверяется уже в `collectSpellCast` через `metamagicRangeFeet`; не возвращать туда `spellRangeFeet`, иначе метамагия снова отклонится.
- **Resources patch:** rev двигается только в `emitResources`; `sanitizeResources`/`syncResources`/`applyRest` обязаны его сохранять, иначе ревизия сбрасывается. Конфликты трёхстороннего merge решает сервер.
- **Smoke/e2e в worktree:** сервер запускать из worktree (`PORT=3101`) и передавать `VTT_URL`; иначе проверки persistence/hash смотрят в основную копию и дают ложные провалы.
- **Deps:** `npm audit --omit=dev` — прод; `ws` в engine.io-client зафиксирован override `^8.23.1`; после `npm install` сверять `npm ls`.
- **Dev deps:** полный `npm audit` закрывается `npm update` без мажоров; после смены lock гонять `npm ci` + `check:quiet`/e2e.
- **Apt/kernel:** после `apt upgrade` с новым ядром нужен reboot; проверять `uname -r`, `reboot-required` и все сервисы.
- **VPS:** деплой — только после явного «деплоим?»; детали доступа/деплоя — локальные `DEPLOY.md`/`AGENTS.md`.
- **Валидаторы каста:** `SPELL_VALIDATORS` — контракт порядка; `HANDLED` означает «успешно и дальше не идти», обычный `undefined` — передать следующему. Не переставлять шаги без теста `validators.test.ts`.
- **Cast delivery:** `pickCastDelivery` не трогает store; `SpellPopover` только исполняет возвращённый `type`. Порядок веток и payload — контракт.
- **actions split:** `useAttackAction`/`useSpellAction`/`useSpecialAction` принимают явный input и не регистрируют `ctx.on`; `registerActionHandlers` остаётся точкой входа.
- **Lazy bestiary:** ожидания опций в `SpellConstructorModal.test.tsx` держать с timeout ≥5 с, иначе coverage/параллельный прогон флейкует.
- **Node на VPS:** после смены major нужен `npm ci` (нативные модули, `sharp`) и `npm run build`; сервис поднимается ~7 с, health проверять с retry, а не сразу после `start`.

## Быстрый старт

```powershell
cd E:\MyProjects\DND_VTT
npm run start:status
npm run start:restart
npm run build
npm run test:quiet
npm run audit:prod
```
