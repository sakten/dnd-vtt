---
title: "DND VTT — аудит 2026-12-02: 20 главных пунктов"
aliases:
  - DND VTT audit top 20
  - Аудит DND VTT 2026-12-02
tags:
  - audit
  - dnd-vtt
  - architecture
  - p1
created: 2026-12-02
updated: 2026-12-02
status: active
---

# 20 главных пунктов

> [!info] Контекст
> Аудит текущего рабочего дерева `E:\MyProjects\DND_VTT` (включая незакоммиченные правки полёта/высоты). Девять срезов: границы/циклы, дублирование, крупные модули, типы/производительность, синхронизация состояния, инварианты правил, протокол/совместимость, i18n/a11y, зависимости/ops.
>
> **440** продовых файлов, ~**93k** строк; **203** тестовых файла, ~**47k** строк. Тесты: shared **1009**, server **884**, client **454** — зелёные. Покрытие: shared **88.3%**, server **83%**, client **37.9%**.

> [!success] Что в порядке
> - Границы слоёв чистые: 0 cross-layer relative-импортов, `shared` не тянет DOM/node.
> - Все **70/70** client→server и **36/36** server→client событий обработаны.
> - Strict TypeScript, реальных `any` и `@ts-ignore` нет.
> - Сильное покрытие shared/server, атомарная запись комнат, lockfile, deploy-инварианты.
> - Konva-слои уже вынесены в `components/table/*`, многие панели разделены.

> [!danger] Главный вывод
> Риск не в слоях, а в **потере/порче состояния**, **дублировании правил с реальными расхождениями**, **размазанном жизненном цикле концентрации** и **отсутствии версии протокола/схемы**.

## Таблица

|   # | Приоритет | Проблема                                                                                                                                                       | Где                                                                                                | Действие                                                                                                  |
| --: | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
|   1 | **P1**    | Комната может не сохраняться: debounce 120 с сбрасывается каждым событием, бэкапов нет                                                                         | `server/src/config.ts:15`, `store.ts:125-135`, `socket/context.ts:143-167`                         | Max-age flush 30–60 с, flush при уходе последнего игрока, бэкап `server/data`, health с возрастом записи  |
|   2 | **P1**    | `TokenMenu`/`ResourcesPanel`/`CharacterSheetModal` пишут целый устаревший снапшот: откат HP/условий, stale `elevation` → второе падение                        | `TokenMenu.tsx:75-104,139-151`, `socket/resources.ts:26-41`, `CharacterSheetModal.tsx:61-72`       | Dirty-поля + `rev`/`ifMatch`; высоту и max HP считать на сервере                                          |
|   3 | **P1**    | Две вкладки на один `clientId`: вторая забирает `socketId`, первая копит фантомы и откатывает чужие изменения                                                  | `socket/room.ts:54-72`, `socket/context.ts:224-261`                                                | Набор сокетов игрока или явное вытеснение старой вкладки                                                  |
|   4 | **P1**    | `combat:endTurn` не идемпотентен: двойной клик пропускает ход и дважды тикает эффекты                                                                          | `socket/combat.ts:87-112`, `InitiativeBar.tsx:108-115`                                             | `expectedEntryId`/`turnSeq`, блокировка кнопки, ack                                                       |
|   5 | **P1**    | Офлайн-очередь socket.io уходит до `room:join` и молча теряется                                                                                                | `net/bridge.ts:65-73`, `store/helpers.ts:67-82`                                                    | Своя очередь после `room:joined`, `commandId`/ack для критичных команд                                    |
|   6 | **P1**    | Max HP от Tough/Aid затирается `resources:update` и умножается на число токенов персонажа                                                                      | `socket/resources.ts:35-36`, `room/effects.ts:448-452`, `socket/features.ts:46-70`                 | Max HP = лист + агрегированные эффекты; не доверять клиентскому `hp.max`                                  |
|   7 | **P1**    | Три дыры концентрации: utility-ветка не снимает старую, истечение зоны оставляет якорь, удаление цели не чистит кастера                                        | `automation/execute.ts:974-1006`, `socket/zones.ts:460-481`, `room/effects.ts:754-771`             | Одна точка `endConcentration`/`endZone`                                                                   |
|   8 | **P1**    | Экономика действий и дистанции: игнорируется результат `spendSlot`, Slow не учитывается в атаке, save/granted-способности не проверяют range/LOS               | `socket/spells.ts:303-308,353`, `shared/rules/actions.ts:32-41`, `socket/actions.ts:758-798`       | `spendTurnSlot`, единый `validateCreatureTargets`                                                         |
|   9 | **P1**    | Death/HP/формы: натуральная 20 даёт 2 успеха вместо 1 HP, massive damage нет, Wild Shape не кончается при 0 HP                                                 | `socket/resources.ts:196-198`, `room/effects.ts:927-951,805-812`                                   | Исправить правила + тесты на 20/1, massive, Wild Shape 0 HP                                               |
|  10 | **P1**    | Distant Spell для зон: клиент наводит по расширенной дистанции, сервер отклоняет по базовой                                                                    | `spellTargeting.ts:126-138`, `spells.ts:271-292`, `spellResolve.ts:130-137`                        | Передавать метамагию до `collectSpellCast` или валидировать точку один раз                                |
|  11 | **P1**    | Админ-токен fail-open: без `VTT_ADMIN_TOKEN` админка открыта всем                                                                                              | `socket/admin.ts:5-12`                                                                             | Fail-closed, проверка конфигурации при старте, исправить `DEPLOY.md`                                      |
|  12 | **P1**    | 11 prod-уязвимостей (1 critical, 8 high): достижимы `multer`, `ws`/`engine.io`, `sharp`                                                                        | `npm audit --omit=dev` на 02.12.2026                                                               | Обновить patch/minor, добавить `npm audit` в проверки                                                     |
|  13 | **P1**    | Квота загрузок обходится, `/uploads` раздаётся без авторизации                                                                                                 | `server/src/index.ts:145,190`                                                                      | Резервировать место до записи, глобальный лимит, авторизованная раздача                                   |
|  14 | **P2**    | 41-модульный runtime-цикл вокруг `socket/context.ts` (`context → effects → forms → guards → queue → context`)                                                  | `socket/context.ts:23`, `effects.ts:3`, `forms.ts:8`, `guards.ts:5`, `reactions/queue.ts:4`        | Вынести `isDmViewer` в `room/roles.ts`, сузить зависимости до `socket/ports.ts`                           |
|  15 | **P2**    | Семантика socket-контракта: 18 имён в обе стороны, 6 с разным payload, `ErrorCode` вне shared, 9 ack могут не ответить, runtime-валидации нет                  | `shared/socket/contract.ts`, `server/socket/errors.ts:4`, `server/socket/context.ts:156-168`       | Развести имена, typed ack/error, runtime-схемы, `protocolVersion`/capabilities                            |
|  16 | **P2**    | Нет `schemaVersion` у комнаты; `hydrateRoom` «всё или ничего»; `customSpecs` валидируются поверхностно                                                         | `server/roomTypes.ts:26-31`, `roomNormalize.ts:69-137`, `customSpells.ts:155-162`                  | Версия схемы + миграции/quarantine, посекционная гидратация, полная проверка спеков                       |
|  17 | **P2**    | God-модули: `SpellConstructorModal` 3198, `ActionPanel` 1395, `TableTop` 1100, `actions.ts` 1242, `execute.ts` 1220, `RoomManager` 589/96 методов              | см. полный отчёт                                                                                   | Не переписывать big-bang: извлекать чистые patch/model/click-intent/sequence-хелперы при следующей правке |
|  18 | **P2**    | Тесты: client coverage 37.9%, `handlers.test.ts` 8441 строка/223 `it`/105 правок, `makeToken` продублирован                                                    | `server/src/socket/handlers.test.ts`, `server/src/test/fixtures.ts`, `client/src/test/fixtures.ts` | Разбить по доменам, общий test-kit, покрывать `client/src/lib` и панели                                   |
|  19 | **P2**    | i18n/a11y: английский `RollMenu`, русские серверные `subject` в EN-чате, сырой `system.movement.fell`, модалки без focus trap, карта/инициатива/чат mouse-only | `RollMenu.tsx`, `socket/attackRiders.ts`, `Modal.tsx`, `TableTop.tsx`                              | Коды вместо строк, общий `Dialog`, keyboard-альтернативы                                                  |
|  20 | **P2**    | Производительность (отложено): `TokenView` O(N²) control/vision/light, `TableTop`/`ZoneLayer`/туман пересчитываются на hover/патчи, главный чанк 1.35 МБ       | `TokenView.tsx:74,80,81`, `TableTop.tsx:447-448`, `client/dist`                                    | Вынести control/vision/light наверх, мемоизировать зоны/туман, lazy `TableScreen`/модалки                 |

## Как читать

- **P1** — чинить до новых фич: потеря/порча состояния, неверные правила, security.
- **P2** — высокая цена изменений и реальные расхождения; планировать срезами.
- **P3** — хвост, не блокирует игру.

## План срезов

1. **«Не терять данные» (1–2 дня):** save max-age/flush/backup, dirty-поля + `rev`, серверная высота, две вкладки, `endTurn` с `commandId`, офлайн-очередь, fail-closed admin token.
2. **«Правила — один источник истины» (3–5 дней):** max HP, концентрация, экономика/range, death/HP/формы, Distant Spell, `formKey`, `shapeSpotFree`, лечение; общие `castSpotIssue`, `placementFree`, `attackContext`, `applySavePayload`, `spendTurnSlot` + invariant/property-тесты.
3. **«Контракт и модули» (постоянно):** разрыв SCC, typed socket/ack/error, protocol/schema version, lazy-модалки, разбиение тестов, i18n-коды, Dialog/a11y. God-модули — только opportunistically.

## Ссылки

- Полный список: [[2026-12-02-dnd-vtt-audit-full|Полный аудит DND VTT]]
- Архитектурный долг проекта: [[REFACTOR]] (если файл добавлен в vault)
- Правила сессии: `AGENTS.md` (локальный, в git не входит)

## Статус

Дерево готово к коммиту: **52 modified + 5 untracked**, `verify:server` и smoke зелёные. Деплой — после отдельного подтверждения; аудит нашёл P1, которые могут привести к потере данных.
