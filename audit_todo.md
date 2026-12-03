# AUDIT_TODO — отложенные пункты аудита 02.12.2026

Обновлено 03.12.2026. Здесь только явно отложенные/незакрытые пункты P2; сделанное — в `HANDOFF.md` и git.

## Явно отложено

| ID | Что осталось | Почему отложено | Следующий шаг |
|---|---|---|---|
| **P2-06c** | Runtime-схемы/валидация входящих socket-payload | P2-06a/b закрыли `ErrorCode`, typed ack, ack-обёртку и конфликтующие имена событий; ack-обёртка ловит исключения, но не проверяет форму каждого payload | Ввести слой `validateEvent`/схемы для C2S, начать с ack-событий и `action:use`/`spell:cast` |
| **P2-07** | `protocolVersion`/capabilities | Отложено владельцем. После P2-06b C2S-имена изменились (`token:patch`, `room:settings:set`, …), старые вкладки без reload несовместимы | Handshake с версией/capabilities, отказ несовместимому join, принудительный reload |
| **P2-08** | `schemaVersion`, миграции/quarantine, посекционная гидратация | Отложено владельцем; риск потери комнаты при битом `PersistedRoom` остаётся | Версия схемы + миграции + quarantine; затем P2-09 |
| **P2-01b** | Остаточный runtime-SCC 23 (боевое ядро) | Отложено в пользу контракта/деплоя; тесты, smoke и e2e зелёные, текущего бага нет | `handlers → dispel`, `zones → damage`, затем решить по полному B3 (ports/runtime) |
| **P2-10** | Остаток type-only цикла `automation ↔ effects` | Compiler type-цикл закрыт, domain SCC 5 → 2; остались `GrantedAction`/`LightSource`/`WeaponOverride` vs типы effects | Вынести базовые части в `domain/base.ts` или разделить `AutomationDef` |
| **P2-12** | Полный split ActionPanel/TableTop | Сделаны leaf MapSprite, helpers ActionPanel и `useTableHotkeys`; hub-компоненты всё ещё крупные | `lib/actionPanelItems.ts`, `useFeatureActivation`, `lib/table/clickIntent.ts` и т.п. |

## Сделано (не требует возврата)

P2-02, P2-03, P2-04a, P2-04b, P2-05a, P2-06a, P2-06b, P2-09, P2-11; P2-10 и P2-12 — частично (остатки в таблице выше). Детали и коммиты — в `HANDOFF.md`.

## Деплой

- **Отложен 03.12.2026.** `ping 94.177.201.53` — OK, но TCP-порты 22/80/443/3001/8443 — timeout; SSH не доходит до ключа. Похоже на firewall/fail2ban или сеть провайдера.
- `master` = `40a1e54`, запушен в `origin/master`; P2-10/11/12 (`bb79ef2`, `384283a`, `4332c69`) влиты.
- VPS остаётся на `2dd2d5d`.
- После восстановления доступа: `git fetch origin && git reset --hard origin/master && npm ci && npm run build && systemctl restart dnd-vtt`, проверить health/public HTTPS.

## Перед деплоем

- P2-06b меняет C2S-имена событий: после выкладки всем открытым вкладкам нужен полный reload. P2-07 (protocol version) отложен, поэтому автоматического отказа/перезагрузки старых клиентов пока нет.
