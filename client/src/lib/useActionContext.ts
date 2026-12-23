import { useMemo } from 'react';
import {
  type ActionCost,
  type ActionDef,
  type AttackEntry,
  type Spell,
  type Token,
  type TurnState,
} from 'shared/domain';
import {
  attacksPerAction,
  casterClasses,
  choiceSpellGrants,
  classFeatures,
  consumableUseActionId,
  druidLevelOf,
  effectiveTokenAbilities,
  featSpellGrants,
  grantedSpells,
  handOf,
  invocationAtWillSpells,
  isBanished,
  isIncapacitated,
  isTriggeredAbility,
  itemActionEffectKey,
  itemActionKey,
  findItemDef,
  itemChargeKey,
  itemQty,
  itemUseKey,
  LARGE_FORM_ACTION,
  LARGE_FORM_END_ACTION,
  loadoutOf,
  raceActions,
  raceSpellGrants,
  weaponContextOf,
} from 'shared/rules';
import { attackIsActive } from 'shared';
import { useGameStore } from '../store/useGameStore';
import { t, type MessageKey } from '../i18n';
import { itemDisplayName } from '../i18n/items';
import { spellDisplayName } from '../i18n/names';
import { useActiveMap } from '../store/hooks';
import { characterTokenOf, tokenById } from '../store/selectors';
import { canControlTokenWith, characterNameOf, isCharacterTokenWith, useIsDm } from './control';
import { useSpells } from './useSpells';

/** Модель панели действий: активный/выбранный токен, экономика, оружие, черты, заклинания. */
export interface ActionContext {
  token: Token;
  turn: TurnState | undefined;
  ownTurn: TurnState | undefined;
  isActive: boolean;
  controlled: boolean;
  combatActive: boolean;
  isCharacter: boolean;
  incapacitated: boolean;
  weapons: { entry: AttackEntry; index: number }[];
  /** Оружие левой руки из производного лоадаута (атака второй рукой). */
  leftHand?: AttackEntry;
  features: ActionDef[];
  abilities: ActionDef[];
  attacksPer: number;
  panelSpells: Spell[];
  legendarySlot: boolean;
  legendaryRemaining: number;
  legendaryMax: number;
}

export function useActionContext(): ActionContext | null {
  const map = useActiveMap();
  const selectedTokenId = useGameStore((s) => s.selectedTokenId);
  const currentCharacterId = useGameStore((s) => s.currentCharacterId);
  const selfId = useGameStore((s) => s.selfId);
  const role = useGameStore((s) => s.role);
  const testMode = useGameStore((s) => s.testMode);
  const charName = useGameStore((s) => characterNameOf(s, s.currentCharacterId));
  const isDm = useIsDm();
  const sheet = useGameStore((s) => s.sheet);
  const customItems = useGameStore((s) => s.customItems);
  const spells = useSpells();

  const info = useMemo(() => {
    if (!map) return null;
    const combat = map.combat;
    let tokenId: string | null;
    let turn: TurnState | undefined;
    if (combat.active && combat.currentIndex >= 0) {
      const entry = combat.entries[combat.currentIndex];
      tokenId = entry?.tokenId ?? null;
      turn = entry ? combat.turns[entry.legendaryOwnerId ?? entry.id] : undefined;
    } else {
      tokenId = selectedTokenId ?? characterTokenOf(map, currentCharacterId)?.id ?? null;
    }
    const control = { role, testMode, selfId, currentCharacterId };
    // Прямо контролируемые токены: их подконтрольные (Dominate) тоже слушаются игрока.
    const controlledIds = new Set<string>();
    for (const t of map.tokens) {
      if (canControlTokenWith(control, t, charName)) controlledIds.add(t.id);
    }
    // В чужой ход игрок видит свой токен: доступны реакции, действия — нет.
    // Но контролируемый призыв (фамильяр/сумммон по владельцу) остаётся со своим ходом.
    if (combat.active && currentCharacterId !== null && !isDm) {
      const shown = tokenById(map, tokenId);
      const shownMine =
        !!shown &&
        (shown.libraryItemId === currentCharacterId || canControlTokenWith(control, shown, charName, controlledIds));
      if (!shownMine) {
        const mine = characterTokenOf(map, currentCharacterId);
        if (mine) {
          tokenId = mine.id;
          turn = undefined;
        }
      }
    } else if (combat.active && isDm && selectedTokenId) {
      // DM смотрит выбранный токен (например, реакция монстра в чужой ход).
      const activeId = combat.entries[combat.currentIndex]?.tokenId ?? null;
      const selected = tokenById(map, selectedTokenId);
      if (selected && selected.id !== activeId) {
        tokenId = selected.id;
        turn = undefined;
      }
    }
    const token = tokenById(map, tokenId);
    if (!token) return null;
    // Контроль — как у серверного `controlsToken` (контроллер или владелец по имени);
    // лист игрока доступен только при привязке через контроллера (`isCharacter`).
    const controlled = canControlTokenWith(control, token, charName, controlledIds);
    const isCharacter = isCharacterTokenWith(control, token);
    const ownEntry = combat.entries.find((e) => e.tokenId === token.id);
    const ownTurn = ownEntry ? combat.turns[ownEntry.id] : undefined;
    const isActive = !combat.active || combat.entries[combat.currentIndex]?.tokenId === token.id;
    const activeEntry =
      combat.active && combat.currentIndex >= 0 ? combat.entries[combat.currentIndex] : undefined;
    const legendarySlot = !!activeEntry?.legendaryOwnerId && activeEntry.tokenId === token.id;
    // В форме зверя (Wild Shape/Polymorph) оружие и атаки — из статблока формы.
    const inShape = !!token.shape;
    const fromSheet = isCharacter && !inShape && sheet ? sheet : undefined;
    const loadout = loadoutOf({
      attacks: fromSheet ? fromSheet.attacks : token.attacks,
      hands: fromSheet?.hands,
      inventory: fromSheet ? fromSheet.inventory : !isCharacter ? token.inventory : undefined,
      customItems,
      effects: token.effects,
      ...(fromSheet
        ? weaponContextOf(fromSheet, token.effects)
        : { abilities: effectiveTokenAbilities(token, customItems) ?? {}, classes: [] }),
    });
    const weapons: { entry: AttackEntry; index: number }[] = loadout.attacks
      .map((entry, index) => ({ entry, index }))
      .filter((x) => attackIsActive(x.entry));
    const leftHand = fromSheet ? handOf(loadout, 'left') : undefined;
    // «Выпутаться» (Web и подобные): динамические действия из эффектов токена.
    const escapeActions: ActionDef[] = token.effects
      .filter((e) => e.escape)
      .map((e) => ({
        id: `escape:${e.id}`,
        name: e.escape?.label ?? t('ui.action.escape'),
        source: 'basic' as const,
        costs: ['action' as const],
        ...(e.escape?.iconKey ? { iconKey: e.escape.iconKey } : {}),
        description: e.name,
      }));
    // Действия, выданные эффектами (Expeditious Retreat: Рывок бонусным действием).
    // «Вернуть клинок» показываем только пока клинок тени брошен.
    const grantedActions: ActionDef[] = token.effects.flatMap((e) =>
      (e.actions ?? [])
        .filter((a) => a.def?.utility?.kind !== 'recallWeapon' || !e.shadowBlade?.inHand)
        .map((a) => ({
          id: `spell:${e.id}:${a.id}`,
          name: a.name,
          source: 'spell' as const,
          costs: [a.cost],
          targeting: a.def?.targeting,
          utilityKind: a.def?.utility?.kind,
          utilityAmount: a.def?.utility?.amount,
          description: e.name,
          iconKey: e.sourceKey ? `${e.sourceKey}:${a.id}` : undefined,
        }))
    );
    // Действия зон (перемещение Moonbeam/Flaming Sphere/Faithful Hound) — только у самого кастера-источника:
    // DM, выбравший другого токена (босса), не должен получать чужие заклинания.
    const zoneActions: ActionDef[] = [];
    for (const zone of map.zones ?? []) {
      if (!zone.actions?.length || !zone.sourceId || zone.sourceId !== token.id) continue;
      for (const action of zone.actions) {
        // Незаряженный «Удар силы» (Spiritual Weapon) не показываем: сначала бонусное действие.
        // Бонусные атаки зон (молния Storm Sphere) ограничены слотом и заряда не требуют.
        if (action.def?.attack && action.cost === 'free' && !zone.readyStrike) continue;
        zoneActions.push({
          id: `zone:${zone.id}:${action.id}`,
          name: action.name,
          source: 'spell' as const,
          costs: [action.cost],
          targeting: action.def?.targeting,
          zoneId: zone.id,
          moveFeet: action.def?.utility?.kind === 'moveZone' ? action.def.utility.amount : undefined,
          description: zone.name,
          iconKey: `${zone.sourceKey}:${action.id}`,
        });
      }
    }
    // Find Familiar: бонусное действие «смотреть глазами фамильяра» (своё зрение сохраняется).
    const casterIds = new Set(
      map.tokens
        .filter((t) => t.id === token.id || (!!token.libraryItemId && t.libraryItemId === token.libraryItemId))
        .map((t) => t.id)
    );
    const familiar = map.tokens.find(
      (t) =>
        !isBanished(t) &&
        t.summon?.spellKey === 'XPHB:Find Familiar' &&
        casterIds.has(t.summon.casterTokenId)
    );
    const familiarActive = !!familiar && token.effects.some((e) => e.viewFrom === familiar.id);
    const familiarActions: ActionDef[] = familiar
      ? [
          {
            id: 'familiar:senses',
            name: familiarActive ? t('ui.action.familiarSensesEnd') : t('ui.action.familiarSenses'),
            source: 'basic' as const,
            costs: familiarActive ? (['free', 'bonus'] as ActionCost[]) : (['bonus'] as ActionCost[]),
            iconKey: 'familiar:senses',
            description: t('ui.action.familiarSensesHint'),
          },
        ]
      : [];
    // Активные предметы (жезлы/кольца) и расходники (зелья): встают в секции по стоимости.
    // В бою расходники доступны только с двух слотов пояса; вне боя — из рюкзака и с пояса.
    // У монстра — инвентарь токена (выдаёт и использует только DM).
    const itemActions: ActionDef[] = [];
    const itemInventory = fromSheet?.inventory ?? (!isCharacter && isDm ? token.inventory : undefined);
    if (itemInventory) {
      for (const item of itemInventory) {
        const def = findItemDef(item.key, customItems);
        if (!def) continue;
        if (def.consumable && def.use) {
          if (combat.active && !item.beltSlot) continue;
          const qty = itemQty(item);
          itemActions.push({
            id: consumableUseActionId(item),
            name: `${itemDisplayName(def)} (${qty})`,
            source: 'basic',
            costs: [def.use.cost],
            iconKey: def.consumable === 'grenade' ? 'grenade' : 'potion',
          });
          if (def.consumable === 'potion') {
            itemActions.push({
              id: itemActionKey(item.id, 'give'),
              name: `${t('ui.item.action.give', { name: itemDisplayName(def) })} (${qty})`,
              source: 'basic',
              costs: [def.use.cost],
              iconKey: 'potion',
            });
          }
          continue;
        }
        if (!item.equipped || !def.activeActions?.length) continue;
        const effectActive = (actionId: string) =>
          token.effects.some((effect) => effect.sourceKey === itemActionEffectKey(item.id, actionId));
        const summonAlive = (map.tokens ?? []).some(
          (t) => !isBanished(t) && t.summon?.itemId === item.id && t.summon?.casterTokenId === token.id
        );
        for (const action of def.activeActions) {
          if (action.applyEffect && effectActive(action.id)) continue;
          if (action.endAction && !effectActive(action.endAction)) continue;
          if (action.summon && (summonAlive || effectActive(action.id))) continue;
          if (action.revertSummon && !summonAlive) continue;
          const spell = action.spellKey ? spells?.find((entry) => entry.key === action.spellKey) : undefined;
          const label = action.labelKey ? t(`ui.item.action.${action.labelKey}` as MessageKey) : undefined;
          const name = action.spellKey
            ? `${spell ? spellDisplayName(spell) : action.spellKey} — ${itemDisplayName(def)}`
            : action.name
              ? `${action.name} — ${itemDisplayName(def)}`
              : label
                ? action.applyEffect || action.endAction
                  ? label
                  : `${label} — ${itemDisplayName(def)}`
                : itemDisplayName(def);
          itemActions.push({
            id: itemActionKey(item.id, action.id),
            name,
            source: 'basic',
            costs: [action.cost],
            ...(action.automation?.targeting ? { targeting: action.automation.targeting } : {}),
            ...(action.use
              ? { resourceKey: itemUseKey(item.id, action.use), resourceAmount: 1 }
              : action.charges?.length
                ? { resourceKey: itemChargeKey(item.id), resourceAmount: Math.min(...action.charges) }
                : {}),
          });
        }
      }
    }
    const features = [
      ...(isCharacter && sheet ? classFeatures(sheet.classes, sheet.choices) : []),
      ...(isCharacter && sheet ? raceActions(sheet.race, sheet.classes) : []),
      ...itemActions,
      ...escapeActions,
      ...grantedActions,
      ...(token.effects.some((e) => e.sourceKey === LARGE_FORM_ACTION)
        ? [
            {
              id: LARGE_FORM_END_ACTION,
              name: t('ui.race.largeFormEnd'),
              source: 'race' as const,
              costs: ['free'] as ActionCost[],
            },
          ]
        : []),
      ...zoneActions,
      ...familiarActions,
    ];
    const attacksPer = isCharacter && !inShape
      ? attacksPerAction(sheet?.classes ?? [])
      : Math.max(1, token.statblock?.multiattack ?? 1);

    const byKey = new Map((spells ?? []).map((s) => [s.key, s]));
    let panelSpells: Spell[] = [];
    // Beast Spells (друид 18+): каст в форме разрешён.
    const sheetSpells = isCharacter && (!inShape || druidLevelOf(sheet?.classes) >= 18);
    if (sheetSpells) {
      if (sheet) {
        const keys = new Set<string>();
        // Выбранные заклинания старых классов после смены класса не показываем.
        const spellClasses = new Set([
          ...casterClasses(sheet.classes).map((c) => c.className),
          ...raceSpellGrants(sheet.race).map((g) => g.className),
        ]);
        for (const s of sheet.spells ?? []) {
          if (spellClasses.has(s.className)) keys.add(s.key);
        }
        for (const g of grantedSpells(sheet.classes)) keys.add(g.key);
        for (const g of featSpellGrants(sheet.choices)) keys.add(g.key);
        for (const g of choiceSpellGrants(sheet.choices)) keys.add(g.key);
        for (const g of raceSpellGrants(sheet.race)) keys.add(g.key);
        for (const key of invocationAtWillSpells(sheet)) keys.add(key);
        panelSpells = [...keys].map((k) => byKey.get(k)).filter((s): s is Spell => !!s);
      }
    } else {
      panelSpells = (token.statblock?.spellcasting?.spells ?? [])
        .map((k) => byKey.get(k))
        .filter((s): s is Spell => !!s);
    }

    return {
      token,
      turn,
      ownTurn,
      isActive,
      controlled,
      combatActive: combat.active,
      isCharacter,
      incapacitated: !isDm && isIncapacitated(token.conditions),
      weapons,
      leftHand,
      features,
      // Триггерные способности («при уроне»/«при смерти») — только авто, в панели не показываем.
      abilities: (token.statblock?.actions ?? []).filter((a) => !isTriggeredAbility(a)),
      attacksPer,
      panelSpells,
      legendarySlot,
      legendaryRemaining: turn?.legendaryRemaining ?? 0,
      legendaryMax: turn?.legendaryMax ?? 0,
    };
  }, [map, selectedTokenId, currentCharacterId, selfId, role, testMode, charName, isDm, sheet, customItems, spells]);

  return info;
}
