# Classes, subclasses, feats and maneuvers

Назад: [ARCHITECTURE.md](../../ARCHITECTURE.md).

Механики классов и подклассов. Данные — в `shared/src/data`, исполнение — в `featureAutomation`/`classActions`.

## Способности классов/подклассов

каталог `shared/src/data/features.json` (`npm run features`, 838 черт ≤20 ур., ключи как у ресурсов), `rules/features.ts` (уровни/поиск), ручные механики `rules/featureAutomation.ts` (`passive`/`active`/`choice`;
`featureChoiceOptions` — выбор варианта при использовании, Обольщающая магия через `action:use.variant`), кнопки `rules/classActions.ts` (в т.ч. `FeatureMechanics.spellKey` — каст заклинания без ячейки за ресурс),
наездники при попадании `rules/attackRiders.ts` + `server/src/socket/attackRiders.ts`, скрытые эффекты-пассивки `server/src/socket/features.ts`, `CharacterSheet.choices`; **боевой мастер** — `data/maneuvers.json` (`npm
run maneuvers`), `rules/maneuvers.ts` (лимит 3/5/7/9, RU-имена, кнопки), пикер `components/ManeuversForm.tsx`, автоматизированы Precision Attack (декларативный `rollBonus` с `selfOnly`), Parry/Riposte (реакции),
Distracting Strike (наездник попадания; `filter.otherThanSource`/`consumeOnIncomingAttack`), Bait and Switch/Знай врага — реестр спецдействий `server/src/socket/specialActions.ts` (обмен — `maneuvers*.ts`; Знай врага — ресурс с `fallbackResourceKey`, кость превосходства), кэнсэй — `server/src/socket/kensei.ts` (проверки, Sharpen the Blade, Agile Parry),
остальные — ручные кнопки с броском кости; фиты PHB'24 — `data/feats.json` (`npm
run feats`), `rules/feats.ts` (`featChoiceEffects`), выборы заклинаний черт — `rules/spellChoices.ts` (Магические находки), клиент `components/FeatsForm.tsx`

- Flex Caster (VSS:PP2): Upcast — доп. ячейка минимального доступного уровня и эффективный круг +1 (только при `spell.upcast`); Downcast — базовый круг и возврат ячейки 1 круга; Twinned складывается, потолок 9 — `server/src/socket/spells.ts`, `client/src/components/SpellPopover.tsx`.
- Shadowmoor Hexer (VSS:PP2): Hex всегда подготовлен (основная заклинательная, иначе высшая), бесплатный каст 1/долгий отдых или ячейкой; Магия проклятия — психический урон PB при попадании проклятого по носителю, раз в ход — `server/src/socket/triggerDamage.ts`, событие `hitByAttack`.

## Воззвания варлока (XPHB)

Каталог `npm run invocations` → `shared/src/data/invocations.json` (28 XPHB: уровень, предпосылки `pact`/`requires`/`cantrip`, лимиты 1–20), домен `domain/invocation.ts`, правила `rules/invocations.ts`
(`invocationIssue`/`invocationLimit`/`invocationAtWillSpells`/`invocationSenses`/`invocationPatches`/`effectiveSpellRangeFeet`), `CharacterSheet.invocations` (`normalize/sheet.ts`); клиент — секция «Воззвания» на вкладке
«Таланты» (`components/InvocationsForm.tsx`); механики: at-will каст без ячейки (`socket/spells.ts` + `CasterInfo.atWillKeys`), Devil's Sight в сенсах (`room/actor.ts`), Eldritch Mind — преимущество на концентрацию
(`room/effects.ts`), Pact of the Chain — гейт особых форм/атак фамильяра (`socket/summons.ts`), Agonizing/Repelling/Eldritch Spear — патчи инвокаций по именованным путям (`INVOCATION_MECHANICS[].patches` →
`automationForSpell({ invocations })`/`effectiveSpellRangeFeet`); остальные 54 инвокации (XGE/TCE/PHB) и RU-локализация — TODO

## Circle of the Symbiote (CBT)

- Данные: `shared/src/data/cbt/features.json`, `shared/src/data/cbt/spells.json`, RU-тексты в `shared/src/data/text.ru`.
- Класс/ресурсы: `shared/src/rules/classes.ts` (`druid.symbiote`), круговые заклинания — `rules/subclassSpells.ts`.
- Активные механики: `rules/featureAutomation.ts`; `FeatureMechanics.spellKey` кастует заклинание через общий `action:use` без ячейки.
- Symbiotic Reflexes: `spellKey: 'XPHB:Haste'` + ресурс PB/long rest + требование активной Symbiotic Transformation; отдельной копии Haste нет.
- Cat's Spring: `CBT:Cat's Spring`; прыжок/OA/телепорт — `server/src/socket/catSpring*.ts`; UI — scatter `catSpring` в `client/src/domain/interaction.ts`.

## Draconic Sorcery (XPHB)

- Данные: `shared/src/data/features.json`, круговые заклинания — `rules/subclassSpells.ts` (Chromatic Orb … Summon Dragon), механики — `rules/featureAutomation.ts`.
- Draconic Resilience: пассивный `ac`-модификатор `10+dex+cha`; HP — `draconicResilienceHpBonus` в `rules/draconic.ts`, учитывается `effectiveCharacterMaxHp`.
- Elemental Affinity: выбор стихии в «Талантах» (`FeatureChoice` kind `featureOption`, ключ `sorcerer.draconic:elementalAffinity`), сопротивление — пассивный эффект `passiveFeatures(classes, choices)`; +мод. Харизмы к одному броску урона заклинания — `spellResolve` (`elementalAffinityBonus`), раз за каст.
- Dragon Wings: активная черта (бонусное действие, ресурс 1/долгий отдых), эффект `flying` + скорость 60 на 600 раундов; возврат за 3 очка чародейства — вручную.
- Dragon Companion: действие кастует Summon Dragon без ячейки (`spellKey`), ресурс 1/долгий отдых; вариант без концентрации (1 минута) — вручную.
- Проверки: `shared/src/rules/features.test.ts`, `server/src/socket/draconic.test.ts`.

## Друид — ядро (XPHB)

- Природный орден: выбор в «Талантах» (`FeatureChoice` kind `featureOption`, ключ `druid:primalOrder`, компонент `PrimalOrderForm.tsx`). Маг — +1 заговор друида (`primalOrderCantripBonus` в `SpellsPanel`) и пассивный бонус модификатора Мудрости (минимум +1) к проверкам Арканы/Природы (`passiveFeatures`); Хранитель — владение воинским оружием и средними доспехами (справочно: системы владений пока нет). Проверки: `rules/primalOrder.test.ts`, `server/src/socket/features.test.ts`.

## Паладин — ядро (XPHB)

- Наложение рук: бонусное действие, пул 5×уровень; мини-окно «лечение + снять отравление (−5)», касание 5 фт или себя; константы `rules/paladin.ts`, спецдействие `server/src/socket/paladin.ts` (`class:paladin:layOnHands`), проверки `server/src/socket/paladin.test.ts`.

## Чародей — ядро (XPHB)

- Врождённое чародейство: ресурс `sorcerer:innateSorcery` (2/долгий отдых), кнопка на бонусное действие; эффект `class:sorcerer:innateSorcery` на 10 раундов — `spellDc +1` и преимущество на заклинательные атаки; ограничение «только заклинания чародея» — `server/src/socket/spellStats.ts` и `automation/execute.ts`.
- Очки чародейства — пул `sorcerer:sorceryPoints`; метамагия — выбор 2/4/6 опций в «Талантах» (`components/MetamagicForm.tsx`, `rules/metamagic.ts`), при касте — селектор в `SpellPopover` и оплата ОЧ (`socket/spells.ts`).
- Автоматизированы: Subtle, Distant, Quickened, Transmuted, Seeking (окно переброса после промаха за 1 ОЧ, `SeekingRerollPrompt.tsx`), Heightened (помеха спасброскам первой цели), Careful (защита союзников), Extended (длительность ×2 и преимущество на концентрацию), Twinned 2024 (эффективный уровень +1 и доп. цель) и Empowered (окно переброса кубов урона за 1 ОЧ, раз за каст; кубы заклинания, Chromatic Orb проверяет отскок после переброса — `socket/empowered.ts`, `DamageRerollPrompt.tsx`).
- Проверки: `server/src/socket/innateSorcery.test.ts`, `server/src/socket/metamagic.test.ts`.

## Воин — Rune Knight (TCE)

- Giant's Might: бонусное действие и ресурс `fighter.runeKnight:giantsMight`; размер токена растёт до Large (2 клетки), на 18 уровне — до Huge (3 клетки), эффект на 10 раундов. При снятии эффекта размер возвращается (`EffectInstance.size`), эффект и сообщение — `server/src/socket/runeKnight.ts`; проверки `server/src/socket/runeKnight.test.ts`.

## Голиаф (XPHB)

- Large Form (5 ур.): эффект `race:XPHB:Goliath:largeForm` даёт `sizeCells: 2` и увеличивает токен до Large; пока эффект активен, в панели есть свободное действие «Вернуться к обычному размеру» (`race:XPHB:Goliath:largeFormEnd`), снятие эффекта возвращает размер.
- Fire's Burn / Frost / Hill — наездники при попадании с ресурсом `race:XPHB:Goliath:giantAncestry`; лимита «раз за ход» нет (`noTurnLimit`), ограничение — только запас ресурса (PB/long rest).

## Покрытие классов

Полный каталог — `features.json` (838 черт, 13 классов, включая артифишера EFA 2024). Здесь описаны только механики, требующие отдельных правил/ручного выбора; остальные черты идут через `classActions`, `featureAutomation` и данные `features.json`.
