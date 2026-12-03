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
| **P2-50c** | Client coverage 46.8% lines / components 35.4% | Панели Resources/Chat/RollMenu/Initiative/Maps/Toolbar/Walls/Spells покрыты; остались `SpellPopover`, формы, крупные `automation.test.ts`/`rooms.test.ts`; mutation/parity не делались | Добить до 50%+ по панелям/формам, затем решить по mutation/parity |
| **P2-16** | `registerActionHandlers` ~197 строк | `actions.ts` разложен на common/zone/granted/attack/spell/special; остались auth/lookup/turn/legendary/ability-validation | Вынести orchestration в `actions/use.ts`/`prepare.ts`, если нужно <100 строк |

## Сделано (не требует возврата)

P2-02, P2-03, P2-04a, P2-04b, P2-05a, P2-06a, P2-06b, P2-09, P2-11, P2-19, P2-21, P2-50a/b; P2-10, P2-12, P2-16, P2-50c — частично (остатки в таблице выше). Детали и коммиты — в `HANDOFF.md`.

## Деплой

- **Выполнен владельцем 03.12.2026.** VPS `/opt/dnd-vtt` на `4d6c9d1`; прод работает по проверке владельца. GitHub `origin/master` = `4d6c9d1`.
- С текущей машины TCP до VPS (22/8443 и остальные проверенные порты) — timeout, ICMP OK; независимо health/bundle/игру не проверял. Похоже на firewall/fail2ban или сеть провайдера.
- Когда доступ с этой машины восстановится: `curl -k https://94.177.201.53.sslip.io:8443/api/health`, `systemctl is-active dnd-vtt`, сверить bundle и открыть игру.

## После деплоя

- P2-06b уже на проде: открытым старым вкладкам нужен полный reload. P2-07 (protocol version) отложен, автоматического отказа/перезагрузки старых клиентов пока нет.
