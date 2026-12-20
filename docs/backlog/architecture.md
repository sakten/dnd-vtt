# Архитектурный аудит (25.11.2026)

Назад: [docs/README.md](../README.md) · [ARCHITECTURE.md](../../ARCHITECTURE.md) · [REFACTOR.md](../../REFACTOR.md).

Срез: 761 файл в git, 428 продовых `.ts`/`.tsx` (client 194, server 100, shared 120, scripts 9), 184 теста. Метод: скан относительных импортов между слоями, дублей экспортов, размеров модулей, покрытия и сверка доков с кодом. По итогам закрыты A1 (единый расчёт видимости), A2/A3 (ARCH-01) и A6 (переименования); остальное — этот отчёт и [карта файлов](../architecture/files.md).

## Итог

Границы слоёв соблюдаются: нет relative-импортов `client ↔ server ↔ shared`, `shared` не тянет DOM/node, серверные зависимости идут через `shared/*`. Контракт сокетов полный: 68 client→server событий, 67 литеральных `ctx.on` + `ping` напрямую в `server/src/socket.ts`. Данные каталога — генерируемые и ленивые. Главные риски — не границы, а **две реализации видимости**, **отсутствие дешёвых инвариантов** (границы импортов, паритет i18n) и **крупные модули**, которые дорого трогать.

## A1. Видимость: две реализации — закрыто (B + переезд)

- Было: `shared/src/rules/vision.ts` (`canSee`) и удалённый клиентский `los.ts` (`visibleCells`, `enterableCell`, `visionViewers`) — два независимых расчёта. Свежий баг: опция `fogSight` была только в `visibleCells`, поэтому токен в тумане был виден, а его чипы — нет.
- Сделано: `visibleCells`/`enterableCell`/`visionViewers` перенесены в `shared/src/rules/vision.ts`; общее решение «видна ли клетка» — один `pointVisible`, `canSee` — тонкая обёртка. Клиентский `los.ts` удалён, тесты переехали в `shared/src/rules/visibleCells.test.ts` (включая parity-матрицу).
- Правило: новые правила/опции видимости добавлять только в `shared/src/rules/vision.ts`; клиентский слой (`useVision.ts`, `TableTop`) — только зрители и рендер.

## A2. Границы импортов (P2, S) — закрыто ARCH-01

- Сейчас чисто, но `eslint.config.mjs` не содержал `no-restricted-imports`: `client` мог импортировать `server`, `shared` — `client`, и это ловило бы только ревью.
- Сделано: ESLint-правило — `client/**` не импортирует `server/*`, `server/**` — `client/*`, `shared/**` — оба; разрешённые пакеты — `shared` и `shared/*`. Проверка входит в `check:quiet` бесплатно.

## A3. Паритет i18n и точные числа в доках (P2, S) — закрыто ARCH-01

- `client/src/i18n/en.ts` типизирован как `Partial<Record<MessageKey, string>>`, поэтому пропуск ключа не ломал typecheck, а `t()` молча падал в RU. Ключи совпадали, но это не было закреплено тестом.
- Сделано: тест `Object.keys(en)` = `Object.keys(ru)` в `client/src/i18n/i18n.test.ts`; из `docs/architecture/client.md` убраны точные счётчики (паритет ключей и покрытие иконок — «проверяется тестом»). Это подтверждает DOC-03: числа — в данные/тесты, не в прозу.

## A4. Крупные модули (P3, без big-bang)

Порог просмотра — 1000 строк; больше — только если модуль уже трогали в задаче.

| Файл | Строк | Что внутри | Когда делить |
|---|---:|---|---|
| `client/src/components/SpellConstructorModal.tsx` | 3198 | конструктор заклинаний | R16 закрыт (e2e/доки); кандидат на сплит |
| `client/src/components/ActionPanel.tsx` | 1200 | панель + пикеры (форма/точилка/наложение рук/выбор) | при следующей правке: вынести пикеры в `components/actionPanel/*` |
| `server/src/socket/actions.ts` | 1191 | базовые действия, зоны-действия, выданные действия | при добавлении действия: вынести зоны/выданные в helpers |
| `client/src/components/TableTop.tsx` | 1064 | композиция 5 слоёв, ввод, камера | камера/кисти уже в `lib/`; дальше — только при боли |
| `server/src/room/effects.ts` | 1006 | эффекты, спасброски, изгнание, иммунитеты | ядро движка; делить по секциям при росте |

Тесты-монолиты (`handlers.test.ts`) не считаем долгом сами по себе: они стабильны и дешёвы в запуске; хвосты — R9.2/R9.4.

## A5. Покрытие клиента — самый низкий слой (P2/P3)

- По `npm run test:coverage` (25.11.2026) shared и server выше 80% statements, client — около трети; точные числа не фиксируем (DOC-03).
- Архитектура разумно выносит правила в `shared` и `client/src/lib`, поэтому покрывать нужно **логику**, а не Konva-рендер: `lib/actionRules`, `lib/visibility`, `lib/spellConstructor`, панели с фильтрами (`ActionPanel`, `ConditionsOverlay`) и сторы. Видимость теперь в `shared` и покрыта `visibleCells.test.ts`. Это продолжение R9.1, не новая карточка.

## A6. Одинаковые имена в разных слоях мешают grep (P3, S) — закрыто

- `server/src/room/tokens.ts` экспортировал `controlsToken`, который **оборачивал** одноимённое правило из `shared/src/rules/control.ts`; поиск по имени давал два разных контракта.
- `client/src/store/selectors.ts` имел `gridOfMap(s, mapId)` (сырая сетка), а `shared/src/domain/scene.ts` — `gridOfMap(map, sceneGrid)` (резолвер с дефолтами); семантика разная.
- `client/src/lib/damageColors.ts` дублировал имя `damageTypeColor` тонкой обёрткой над shared.
- Сделано: серверный wrapper и метод `RoomManager` → `playerControlsToken`; неиспользуемый клиентский `gridOfMap` удалён; `damageColors` — re-export из shared.

## A7. Карта файлов (закрыто)

Не было file-level индекса: `ARCHITECTURE.md` даёт маршруты и темы, но не отвечает «в каком файле кнопка/фильтр». Добавлена [карта файлов](../architecture/files.md): «симптом → файл», разбивка по слоям и правила поиска.

## Порядок действий

1. **ARCH-01 — сделано:** ESLint-границы слоёв + тест паритета `ru`/`en` (A2/A3).
2. **A5:** покрывать `client/src/lib` и панели по мере задач, не гнаться за Konva.
3. **A4:** только opportunistically, при реальной правке модуля.
