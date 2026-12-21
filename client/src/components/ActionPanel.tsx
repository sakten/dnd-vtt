import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  actionTargeting,
  abilityMod,
  type ActionCost,
  type ActionDef,
  type AreaSpec,
  type AttackEntry,
  type Spell,
} from 'shared/domain';
import {
  BAIT_AND_SWITCH_ACTION,
  BASE_ACTIONS,
  automationForAction,
  canFly,
  CELESTIAL_REVELATION_ID,
  druidLevelOf,
  effectiveAbilities,
  featureActionAutomation,
  featureChoiceOptions,
  FLY_STEP_FEET,
  hasMoonCircle,
  invocationActionCast,
  invocationAtWillSpells,
  isHigh,
  isUnarmedAttack,
  findItemDef,
  itemChargeKey,
  itemResourceDefs,
  knownMetamagic,
  LAY_ON_HANDS_ACTION,
  LAY_ON_HANDS_POISON_COST,
  legendaryOnly,
  masteryAccessible,
  parseItemActionKey,
  QUICKENED_SPELL_KEY,
  raceActionAutomation,
  raceActionChoiceOptions,
  restrictionsFor,
  SHARPEN_THE_BLADE_ACTION,
  silencedByZones,
  SMITE_SPELLS,
  slotSpendable,
  SUBTLE_SPELL_KEY,
  weaponByKey,
  weaponHasProperty,
  weaponMastery,
} from 'shared/rules';
import { useGameStore } from '../store/useGameStore';
import { activeGridOf } from '../store/selectors';
import {
  ATTACK_BADGED,
  COL_ACTIONS_MIN,
  COL_DEFAULT,
  COL_MIN,
  choiceLabel,
  featureIconId,
  type ColKind,
} from '../lib/actionPanel';

/** Подпись варианта черты: состояния — из i18n, варианты вида — из ключей откровения. */
import { aimOriginKind } from '../domain/interaction';
import { spellDisplayName } from '../i18n/names';
import {
  canSpendSlot,
  canUseFeature,
  featureSlot,
  featFreeCastKeys,
  longCastInCombat,
  maxCastableForSpell,
  selfCastPlan,
  sortPanelSpells,
  spellPanelFiltered,
  spellSlotOf,
  type TurnContext,
} from '../lib/actionRules';
import { useActionContext } from '../lib/useActionContext';
import { useActiveMap } from '../store/hooks';
import { spellMechanics } from '../lib/spellText';
import { t } from '../i18n';
import { baseActionLabel, masteryLabel } from '../i18n/domain';
import { itemDisplayDescription } from '../i18n/items';
import { featureDisplayName } from '../i18n/names';
import { itemArtUrl, potionLiquidColor } from '../lib/itemVisual';
import { useDragSize } from '../lib/useDragSize';
import { orderByCustom, usePanelOrder } from '../lib/usePanelOrder';
import { useSpellByKey } from '../lib/useSpells';
import ActionIcon from './ActionIcon';
import ActionGlyph, { hasActionIcon } from './actionIcons';
import ConsumableActionBadge from './ConsumableActionBadge';
import GrenadeActionBadge from './GrenadeActionBadge';
import ItemActionBadge from './ItemActionBadge';
import PotionGlyph from './PotionGlyph';
import ConditionChips from './ConditionChips';
import EffectChips from './EffectChips';
import FeatureIcon from './featureIcons';
import LoadoutPanel from './LoadoutPanel';
import Modal from './Modal';
import SpellIcon from './SpellIcon';
import ShapePicker from './ShapePicker';
import SpellPopover from './SpellPopover';
import WeaponIcon from './WeaponIcon';

/** Базовые действия, которые по правилам являются атаками (бейдж-меч). */
interface IconTipState {
  text: string;
  x: number;
  y: number;
  below: boolean;
}

/** Кнопка панели с устойчивым id: по нему хранится пользовательский порядок. */
interface PanelItem {
  id: string;
  node: ReactNode;
}

function IconTip({ tip }: { tip: IconTipState }) {
  return createPortal(
    <div className={`ap-tip${tip.below ? ' below' : ''}`} style={{ left: tip.x, top: tip.y }}>
      {tip.text}
    </div>,
    document.body
  );
}

/** Иконка классовой черты по ключу ресурса (fallback — искра). */

function Dots({ total, remaining, tone }: { total: number; remaining: number; tone: string }) {
  return (
    <span className={`ap-dots ${tone}`}>
      {Array.from({ length: Math.max(0, total) }, (_, i) => (
        <span key={i} className={`ap-dot${i < remaining ? ' on' : ''}`} />
      ))}
    </span>
  );
}

export default function ActionPanel() {
  const resources = useGameStore((s) => s.resources);
  const customItems = useGameStore((s) => s.customItems);
  const sheet = useGameStore((s) => s.sheet);
  const dmActing = useGameStore((s) => s.dmActing);
  const setSheet = useGameStore((s) => s.setSheet);
  const setSheetOpen = useGameStore((s) => s.setSheetOpen);
  const runAction = useGameStore((s) => s.runAction);
  const castSpell = useGameStore((s) => s.castSpell);
  const startTargeting = useGameStore((s) => s.startTargeting);
  const startMultiTarget = useGameStore((s) => s.startMultiTarget);
  const startScatter = useGameStore((s) => s.startScatter);
  const startAim = useGameStore((s) => s.startAim);
  const rollMode = useGameStore((s) => s.rollMode);
  const setRollMode = useGameStore((s) => s.setRollMode);
  const spellByKey = useSpellByKey();
  const info = useActionContext();
  const activeMap = useActiveMap();
  const grid = useGameStore(activeGridOf);
  const [casting, setCasting] = useState<{
    spell: Spell;
    ability?: ActionDef;
    item?: {
      id: string;
      slot: ActionCost;
      baseLevel: number;
      baseCharges: number;
      chargeOptions: number[];
      chargesLeft: number;
      area?: AreaSpec;
    };
  } | null>(null);
  const [tip, setTip] = useState<IconTipState | null>(null);
  const [shapeOpen, setShapeOpen] = useState(false);
  const [sharpen, setSharpen] = useState<ActionDef | null>(null);
  const [itemChargePick, setItemChargePick] = useState<{
    action: ActionDef;
    chargesLeft: number;
    charges: number[];
    slot: ActionCost;
  } | null>(null);
  const [lay, setLay] = useState<ActionDef | null>(null);
  const [layAmount, setLayAmount] = useState(1);
  const [layPoison, setLayPoison] = useState(false);
  /** Черта с выбором варианта при использовании (Обольщающая магия: Очарован/Испуган). */
  const [choicePrompt, setChoicePrompt] = useState<{
    action: ActionDef;
    options: readonly string[];
    feature?: boolean;
  } | null>(null);
  const shapeToken = useGameStore((s) => s.shapeToken);
  const revertShape = useGameStore((s) => s.revertShape);
  const flyToken = useGameStore((s) => s.flyToken);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('vtt-action-panel') === 'collapsed');
  // Фильтр заклинаний панели по уровню (фокус/1–6); в бою долгие и manual скрываются.
  const [spellLevel, setSpellLevel] = useState<'all' | number>('all');
  const { order, move: moveOrder, reset: resetOrder } = usePanelOrder();
  /** Перетаскивание иконок: секция-restriction не даёт переносить между колонками. */
  const [drag, setDrag] = useState<{ id: string; section: string } | null>(null);
  const [dropAt, setDropAt] = useState<{ id: string; after: boolean } | null>(null);
  const dragRef = useRef<{ id: string; section: string } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const clampHeight = useCallback((v: number) => Math.max(140, Math.min(v, window.innerHeight - 80)), []);
  const measureHeight = useCallback(() => panelRef.current?.offsetHeight ?? 320, []);
  const {
    size: panelHeight,
    onPointerDown: onResizeDown,
    onPointerMove: onResizeMove,
  } = useDragSize('vtt-action-height', 'y', clampHeight, null, measureHeight);

  /** Ширины колонок (px); null — дефолт из CSS: бонус и «прочие» по одной полосе, действия — остаток. */
  const [cols, setCols] = useState<{ bonus: number; other: number } | null>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('vtt-action-cols') ?? 'null') as {
        bonus?: unknown;
        other?: unknown;
      } | null;
      if (typeof parsed?.bonus === 'number' && typeof parsed.other === 'number') {
        return { bonus: parsed.bonus, other: parsed.other };
      }
    } catch {
      /* повреждённое значение — дефолт */
    }
    return null;
  });
  const bodyRef = useRef<HTMLDivElement>(null);
  const colDrag = useRef<{ kind: ColKind; x: number; bonus: number; other: number } | null>(null);

  useEffect(() => {
    if (cols) {
      localStorage.setItem('vtt-action-cols', JSON.stringify({ bonus: Math.round(cols.bonus), other: Math.round(cols.other) }));
    }
  }, [cols]);

  const onColDown = (kind: ColKind) => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const current = cols ?? { bonus: COL_DEFAULT, other: COL_DEFAULT };
    colDrag.current = { kind, x: e.clientX, bonus: current.bonus, other: current.other };
    setCols(current);
  };

  const onColMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = colDrag.current;
    if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const bodyW = bodyRef.current?.clientWidth ?? 1200;
    const maxSum = Math.max(COL_MIN * 2, bodyW - 32 - COL_ACTIONS_MIN);
    const dx = e.clientX - drag.x;
    let { bonus, other } = drag;
    if (drag.kind === 'bonus') {
      bonus = Math.max(COL_MIN, Math.min(bonus - dx, maxSum - other));
    } else if (drag.kind === 'other') {
      other = Math.max(COL_MIN, Math.min(other + dx, maxSum - bonus));
    } else {
      const total = bonus + other;
      bonus = Math.max(COL_MIN, Math.min(bonus + dx, total - COL_MIN, maxSum - COL_MIN));
      other = total - bonus;
    }
    setCols({ bonus, other });
  };

  const onColUp = () => {
    colDrag.current = null;
  };

  const resetCols = () => {
    colDrag.current = null;
    localStorage.removeItem('vtt-action-cols');
    setCols(null);
  };

  const toggleCollapsed = () => {
    setCollapsed((v) => {
      localStorage.setItem('vtt-action-panel', v ? 'open' : 'collapsed');
      return !v;
    });
  };

  const showTip = (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
    if (!el) {
      setTip(null);
      return;
    }
    const text = el.dataset.tip ?? '';
    const rect = el.getBoundingClientRect();
    const below = rect.top < 56;
    const next: IconTipState = {
      text,
      x: rect.left + rect.width / 2,
      y: below ? rect.bottom + 8 : rect.top - 8,
      below,
    };
    setTip((prev) =>
      prev && prev.text === next.text && prev.x === next.x && prev.y === next.y && prev.below === next.below
        ? prev
        : next
    );
  };

  if (!info) return null;
  const {
    token,
    turn,
    ownTurn,
    isActive,
    controlled,
    combatActive,
    isCharacter,
    incapacitated: incap,
    weapons,
    features,
    abilities,
    attacksPer,
    panelSpells,
    legendarySlot,
    legendaryRemaining,
    legendaryMax,
  } = info;

  const turnCtx: TurnContext = {
    combatActive,
    isActive,
    turn,
    ownTurn,
    incapacitated: incap,
    controlled,
    restrictions: restrictionsFor(token.conditions, token.effects),
  };

  // Pact of the Chain: Find Familiar кастуется действием (инвокация), а не 1 час.
  const invocationAction = (key: string): boolean => isCharacter && !!sheet && invocationActionCast(sheet, key);

  /** Клик по кнопке: цели не нужны — применяем сразу, иначе входим в режим выбора цели. */
  const fire = (actionId: string, slot: ActionCost, attackIndex?: number, label?: string) => {
    const def = BASE_ACTIONS.find((a) => a.id === actionId);
    // Галка Adv/Dis над ROLL даёт преимущество на чеки в игре (Скрыться, Поиск).
    const isCheck = actionId.startsWith('escape:') || !!def && automationForAction(def)?.utility?.kind === 'check';
    const advantage = isCheck ? rollMode ?? undefined : undefined;
    if (def?.targeting?.kind === 'creature') {
      startTargeting({
        kind: 'action',
        tokenId: token.id,
        actionId,
        slot,
        attackIndex,
        advantage,
        label: label ?? baseActionLabel(actionId, def.name),
      });
      if (advantage) setRollMode(null);
      return;
    }
    runAction(token.id, actionId, { attackIndex, slot, advantage });
    if (advantage) setRollMode(null);
  };

  const actorInventory = isCharacter ? sheet?.inventory : token.inventory;
  const tokenItemResourceMax = (key: string): number =>
    itemResourceDefs(token.inventory, customItems).find((def) => def.key === key)?.max ?? 0;
  const itemChargesLeft = (itemId: string): number => {
    const key = itemChargeKey(itemId);
    return isCharacter
      ? resources?.resources.find((r) => r.key === key)?.current ?? 0
      : token.itemResources?.[key] ?? tokenItemResourceMax(key);
  };
  const resourceLeft = (f: ActionDef): number | null => {
    if (!f.resourceKey) return null;
    const left = isCharacter
      ? resources?.resources.find((r) => r.key === f.resourceKey)?.current ?? 0
      : token.itemResources?.[f.resourceKey] ?? tokenItemResourceMax(f.resourceKey);
    // Запасной ресурс (Знай врага: потраченное использование восстанавливается костью).
    if (left <= 0 && f.fallbackResourceKey) {
      return resources?.resources.find((r) => r.key === f.fallbackResourceKey)?.current ?? 0;
    }
    return left;
  };

  const actionTotal = turn ? 1 + turn.extraActions : 0;
  const actionRemaining = turn ? (turn.actionUsed ? 0 : 1) + turn.extraActions : 0;
  const bonusTotal = turn ? 1 + turn.extraBonusActions : 0;
  const bonusRemaining = turn ? (turn.bonusActionUsed ? 0 : 1) + turn.extraBonusActions : 0;
  const reactionTurn = isActive ? turn : ownTurn;
  const reactionTotal = reactionTurn ? 1 : 0;
  const reactionRemaining = reactionTurn && !reactionTurn.reactionUsed ? 1 : 0;
  const moveLeft = turn ? turn.movementMax - turn.movementUsed : 0;
  const attacksLeft = turn
    ? (turn.attacksRemaining > 0 ? turn.attacksRemaining : turn.actionUsed ? 0 : attacksPer) +
      turn.extraActions * attacksPer
    : attacksPer;
  const attacksTotal = Math.max(attacksPer, attacksLeft);

  const featuresAction = features.filter((f) => f.costs.includes('action'));
  const featuresBonus = features.filter((f) => f.costs.includes('bonus'));
  const featuresOther = features.filter(
    (f) => !f.costs.includes('action') && !f.costs.includes('bonus') && !f.costs.includes('reaction')
  );
  const legendaryAbilities = abilities.filter(legendaryOnly);

  const filteredSpells = panelSpells.filter((s) => spellPanelFiltered(s, { combatActive, level: spellLevel }));
  const spellsAction = sortPanelSpells(filteredSpells.filter((s) => spellSlotOf(s, { actionCast: invocationAction(s.key) }) === 'action'));
  const spellsBonus = sortPanelSpells(filteredSpells.filter((s) => spellSlotOf(s, { actionCast: invocationAction(s.key) }) === 'bonus'));
  const spellsOther = sortPanelSpells(filteredSpells.filter((s) => spellSlotOf(s, { actionCast: invocationAction(s.key) }) === 'other'));
  /** Режим фильтра по уровню: только выбранные заклинания, без атак/черт и раскладки рук. */
  const spellsOfLevel = sortPanelSpells(filteredSpells);
  // Если у выбранного токена заклинаний нет, фильтр не показываем и не застреваем в пустом виде.
  const levelFilterActive = spellLevel !== 'all' && panelSpells.length > 0;

  // Атака второй рукой (Light): бьёт оружие из левой руки; триггер — прошлая атака другим лёгким.
  // Оружие с Nick и доступом к мастерствам — в «Свободных и прочих» (не тратит бонусное действие).
  const leftHandAttack = info.leftHand;
  const lightWeapons = weapons.filter(
    ({ entry }) =>
      !!leftHandAttack && entry.id === leftHandAttack.id && weaponHasProperty(entry, 'L')
  );
  const lastWeapon = turn?.lastWeaponKey ? weaponByKey(turn.lastWeaponKey) : undefined;
  const lastIsLight = !!lastWeapon?.properties.includes('L');
  const hasMastery = masteryAccessible(sheet?.classes);
  const isNickWeapon = (entry: AttackEntry) =>
    hasMastery && !!entry.weaponKey && !!weaponByKey(entry.weaponKey)?.mastery.includes('Nick');
  const nickWeapons = lightWeapons.filter(({ entry }) => isNickWeapon(entry));
  const bonusOffhand = lightWeapons.filter(({ entry }) => !isNickWeapon(entry));
  const canOffhand = controlled && !incap && lightWeapons.length >= 1;
  const offhandReady = (entry: AttackEntry) =>
    !combatActive || (lastIsLight && entry.weaponKey !== turn?.lastWeaponKey);
  // Cleave: после попадания оружием с «Прорубающим» сервер помечает цель (раз в ход).
  const cleaveWeapon = turn?.cleaveWeapon ? weaponByKey(turn.cleaveWeapon) : undefined;
  const cleaveEntry =
    !turn?.cleaveUsed && turn?.cleaveFrom && cleaveWeapon
      ? weapons.find(({ entry }) => entry.weaponKey === turn.cleaveWeapon)
      : undefined;

  const silenced = (spell: Spell): boolean =>
    silencedByZones(spell, token, activeMap?.zones, grid, activeMap?.walls ?? []);

  const spellDisabled = (spell: Spell): boolean => {
    const metamagic = isCharacter && sheet ? knownMetamagic(sheet.choices) : [];
    const sorcery = resources?.resources.find((r) => r.key === 'sorcerer:sorceryPoints')?.current ?? 0;
    // Смайты применяются райдером после попадания оружием — из панели не кастуются.
    if (SMITE_SPELLS.has(spell.key)) return true;
    // Зона молчания (Silence, Jallarzi): вербальный компонент недоступен (кроме Subtle Spell).
    if (silenced(spell) && !(metamagic.includes(SUBTLE_SPELL_KEY) && sorcery >= 1)) return true;
    // Долгое накладывание (1 мин и больше) в бою недоступно.
    const castAsAction = invocationAction(spell.key);
    if (longCastInCombat(spell, combatActive, { actionCast: castAsAction })) return true;
    // Блокируем по экономике действий (действие/бонус/реакция уже потрачены).
    const slot = spellSlotOf(spell, { actionCast: castAsAction });
    if (!canSpendSlot(turnCtx, slot === 'other' ? 'special' : slot, spell.key)) {
      // Quickened Spell: действие можно превратить в бонусное.
      const quickened =
        slot === 'action' &&
        metamagic.includes(QUICKENED_SPELL_KEY) &&
        sorcery >= 2 &&
        canSpendSlot(turnCtx, 'bonus', spell.key);
      if (!quickened) return true;
    }
    if (slot === 'reaction' && spell.level > 0) {
      const maxLevel = maxCastableForSpell(spell, {
        isCharacter,
        resources,
        token,
        freeCastKeys: featFreeCastKeys(sheet, resources),
      atWillKeys: sheet ? new Set(invocationAtWillSpells(sheet)) : undefined,
      });
      if (maxLevel < spell.level) return true;
    }
    return false;
  };

  const spellButton = (spell: Spell) => {
    const level = spell.level === 0 ? t('ui.action.cantrip') : t('ui.action.level', { n: spell.level });
    const smite = SMITE_SPELLS.has(spell.key);
    const tip = [
      `${spellDisplayName(spell)} · ${level}`,
      ...spellMechanics(spell),
      ...(smite ? [t('ui.action.smiteOnHit')] : []),
      ...(longCastInCombat(spell, combatActive, { actionCast: invocationAction(spell.key) })
        ? [t('ui.action.longCastInCombat')]
        : []),
      ...(silenced(spell) ? [t('ui.action.silenced')] : []),
    ].join('\n');
    return (
      <button
        key={`spell:${spell.key}`}
        className="ap-icon-btn ap-spell-btn"
          data-tip={tip}
          aria-label={spellDisplayName(spell)}
        disabled={spellDisabled(spell)}
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey) {
            const plan = selfCastPlan(spell, {
              isCharacter,
              resources,
              token,
              freeCastKeys: featFreeCastKeys(sheet, resources),
              atWillKeys: sheet ? new Set(invocationAtWillSpells(sheet)) : undefined,
              classes: sheet?.classes ?? null,
            });
            if (plan) {
              castSpell({
                tokenId: token.id,
                spellKey: spell.key,
                slotLevel: plan.slotLevel,
                ...(plan.targetSelf ? { targetIds: [token.id] } : {}),
              });
              return;
            }
          }
          setCasting({ spell });
        }}
      >
        <SpellIcon spell={spell} className="ap-icon" />
      </button>
    );
  };

  /** Кнопки с сохранённым порядком и перетаскиванием в пределах одной секции. */
  const sectionItems = (section: string, items: PanelItem[]): ReactNode => {
    const ordered = orderByCustom(items, order);
    if (ordered.length === 0) return <span className="ap-empty">{t('ui.action.none')}</span>;
    return ordered.map((item) => {
      const dropping = dropAt?.id === item.id && drag?.section === section ? (dropAt.after ? ' drop-after' : ' drop-before') : '';
      return (
        <span
          key={item.id}
          className={`ap-slot${drag?.id === item.id ? ' dragging' : ''}${dropping}`}
          draggable
          data-item-id={item.id}
          onDragStart={(e) => {
            dragRef.current = { id: item.id, section };
            setDrag({ id: item.id, section });
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', item.id);
          }}
          onDragOver={(e) => {
            const dragged = dragRef.current;
            if (!dragged || dragged.section !== section || dragged.id === item.id) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const rect = e.currentTarget.getBoundingClientRect();
            const after = e.clientX > rect.left + rect.width / 2;
            setDropAt((prev) => (prev?.id === item.id && prev.after === after ? prev : { id: item.id, after }));
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null);
          }}
          onDrop={(e) => {
            const dragged = dragRef.current;
            if (!dragged || dragged.section !== section || dragged.id === item.id) return;
            e.preventDefault();
            const rect = e.currentTarget.getBoundingClientRect();
            const after = e.clientX > rect.left + rect.width / 2;
            moveOrder(
              ordered.map((x) => x.id),
              dragged.id,
              item.id,
              after
            );
            dragRef.current = null;
            setDrag(null);
            setDropAt(null);
          }}
          onDragEnd={() => {
            dragRef.current = null;
            setDrag(null);
            setDropAt(null);
          }}
        >
          {item.node}
        </span>
      );
    });
  };

  /** Сброс порядка секции — только когда для неё есть сохранённый порядок. */
  const resetOrderButton = (items: PanelItem[]) => {
    if (!items.some((item) => order.includes(item.id))) return null;
    return (
      <button
        type="button"
        className="ap-reset"
        data-tip={t('ui.action.resetOrder')}
        aria-label={t('ui.action.resetOrder')}
        onClick={() => resetOrder(items.map((item) => item.id))}
      >
        ↺
      </button>
    );
  };

  /** Запуск активной черты из панели; `variant` — выбранный эффект (Обольщающая магия). */
  const activateFeature = (f: ActionDef, variant?: string) => {
    // Активный предмет из инвентаря: заклинание через попап (заряды/цели) или встроенное действие.
    if (f.id.startsWith('item:')) {
      const parsed = parseItemActionKey(f.id);
      const invItem = parsed ? actorInventory?.find((entry) => entry.id === parsed.itemId) : undefined;
      const def = invItem ? findItemDef(invItem.key, customItems) : undefined;
      if (invItem && def?.consumable && (parsed?.actionId === 'use' || parsed?.actionId === 'give')) {
        const slot = featureSlot(f, turnCtx);
        if (parsed.actionId === 'use' && def.use?.throw) {
          startAim({
            tokenId: token.id,
            actionId: f.id,
            slot,
            spec: def.use.throw.area,
            originKind: 'point',
            rangeFeet: def.use.throw.rangeFeet,
          });
        } else if (parsed.actionId === 'give') {
          startTargeting({ kind: 'action', tokenId: token.id, actionId: f.id, slot, label: f.name });
        } else {
          runAction(token.id, f.id, { slot });
        }
        return;
      }
      const action = parsed && def?.activeActions?.find((entry) => entry.id === parsed.actionId);
      if (!invItem || !def || !action) return;
      const slot = featureSlot(f, turnCtx);
      if (action.spellKey) {
        if (action.selfOnly) {
          runAction(token.id, f.id, { slot });
          return;
        }
        const spell = spellByKey.get(action.spellKey);
        if (!spell) return;
        const chargesLeft = action.charges?.length ? itemChargesLeft(invItem.id) : 0;
        setCasting({
          spell,
          item: {
            id: f.id,
            slot,
            baseLevel: spell.level,
            baseCharges: action.baseCharges ?? 1,
            chargeOptions: action.charges ?? [],
            chargesLeft,
            ...(action.area ? { area: action.area } : {}),
          },
        });
        return;
      }
      if (action.summon) {
        startAim({
          tokenId: token.id,
          actionId: f.id,
          slot,
          spec: { shape: 'sphere', size: 0 },
          originKind: 'point',
          rangeFeet: action.summon.rangeFeet ?? 10,
        });
        return;
      }
      if (action.automation) {
        const charges = action.charges?.length ? action.charges : [];
        if (charges.length > 1) {
          const chargesLeft = itemChargesLeft(invItem.id);
          setItemChargePick({ action: f, chargesLeft, charges, slot });
          return;
        }
        const targeting = action.automation.targeting;
        if (targeting?.kind === 'area' && targeting.area) {
          startAim({
            tokenId: token.id,
            actionId: f.id,
            slot,
            spec: targeting.area,
            originKind: aimOriginKind(targeting.area.shape),
            rangeFeet: targeting.range ?? null,
          });
          return;
        }
        if (targeting?.kind === 'creature') {
          startTargeting({ kind: 'action', tokenId: token.id, actionId: f.id, slot, label: f.name });
          return;
        }
        runAction(token.id, f.id, { slot });
        return;
      }
      runAction(token.id, f.id, { slot });
      return;
    }
    // Sharpen the Blade: количество ки (1–3) игрок выбирает в мини-окне.
    if (f.id === SHARPEN_THE_BLADE_ACTION) {
      setSharpen(f);
      return;
    }
    // Наложение рук: количество HP и снятие отравления выбираются до цели.
    if (f.id === LAY_ON_HANDS_ACTION) {
      const left = resourceLeft(f) ?? 0;
      setLayAmount(Math.min(left, 5));
      setLayPoison(false);
      setLay(f);
      return;
    }
    // «Дикий облик»: открываем выбор известной формы (принятие — сервер).
    if (f.id === 'class:druid:wildShape') {
      if (isCharacter && sheet && !token.shape) setShapeOpen(true);
      return;
    }
    const slot = featureSlot(f, turnCtx);
    const featureKey = f.id.startsWith('class:') ? f.id.slice('class:'.length) : undefined;
    const base = featureDisplayName(featureKey, f.name);
    // Телекинез: цель + точка назначения (как Scatter), уходит командой action:use.
    if (f.utilityKind === 'telekinesis' && f.targeting?.kind === 'creature') {
      startScatter({
        tokenId: token.id,
        actionId: f.id,
        slot,
        maxTargets: 1,
        kind: 'telekinesis',
        destFeet: f.utilityAmount ?? 30,
      });
      return;
    }
    const auto = sheet
      ? featureActionAutomation(f.id, sheet.classes, variant) ??
        raceActionAutomation(f.id, sheet.race, sheet.classes, variant)
      : undefined;
    const maxTargets = auto?.targetsAbility
      ? Math.max(1, abilityMod(sheet ? effectiveAbilities(sheet)[auto.targetsAbility] ?? 10 : 10))
      : auto?.targets ?? 1;
    // Галка Adv/Dis над ROLL даёт преимущество на чеки-черты (в т.ч. «Выпутаться»).
    const isCheck = f.id.startsWith('escape:') || auto?.utility?.kind === 'check';
    const advantage = isCheck ? rollMode ?? undefined : undefined;
    // Удар силы (Spiritual Weapon): цель в 5 фт от центра зоны; удар заряжает бонусное действие.
    if (f.zoneId && f.targeting?.kind === 'creature' && f.targeting.from === 'origin') {
      const zone = (activeMap?.zones ?? []).find((z) => z.id === f.zoneId);
      if (zone) {
        startTargeting({
          kind: 'action',
          tokenId: token.id,
          actionId: f.id,
          slot,
          advantage,
          label: base,
          origin: zone.origin,
          nearFeet: f.targeting.range ?? 5,
          ...(variant ? { variant } : {}),
        });
        return;
      }
    }
    // Действие зоны (перемещение/удар): прицел с якорем от текущего центра зоны.
    if (f.zoneId && (f.targeting?.kind === 'point' || f.targeting?.kind === 'area')) {
      const zone = (activeMap?.zones ?? []).find((z) => z.id === f.zoneId);
      const targeting = f.targeting;
      if (zone && targeting) {
        startAim({
          tokenId: token.id,
          actionId: f.id,
          slot: featureSlot(f, turnCtx),
          spec: targeting.kind === 'area' ? targeting.area! : zone.area,
          originKind: 'point',
          rangeFeet: targeting.range ?? null,
          anchor: zone.origin,
          ...(variant ? { variant } : {}),
        });
        return;
      }
    }
    // Действие-область из эффекта (Dragon's Breath): прицел от носителя эффекта.
    if (f.targeting?.kind === 'area' && f.targeting.area) {
      startAim({
        tokenId: token.id,
        actionId: f.id,
        slot: featureSlot(f, turnCtx),
        spec: f.targeting.area,
        originKind: 'self',
        rangeFeet: f.targeting.range ?? null,
        ...(variant ? { variant } : {}),
      });
      return;
    }
    // Выданный телепорт (Far Step): прицел точки назначения в пределах дальности.
    if ((f.source === 'spell' || f.source === 'race') && !f.zoneId && f.targeting?.kind === 'point') {
      startAim({
        tokenId: token.id,
        actionId: f.id,
        slot: featureSlot(f, turnCtx),
        spec: { shape: 'sphere', size: 0 },
        originKind: 'point',
        rangeFeet: f.targeting.range ?? null,
        ...(variant ? { variant } : {}),
      });
      return;
    }
    if (f.targeting?.kind === 'creature' && maxTargets > 1) {
      startMultiTarget({ tokenId: token.id, actionId: f.id, slot, count: maxTargets, distinct: true });
    } else if (f.targeting?.kind === 'creature') {
      startTargeting({
        kind: 'action',
        tokenId: token.id,
        actionId: f.id,
        slot,
        advantage,
        label: base,
        ...(variant ? { variant } : {}),
      });
    } else {
      runAction(token.id, f.id, { slot, advantage, ...(variant ? { variant } : {}) });
    }
    if (advantage) setRollMode(null);
  };

  const featureButton = (f: ActionDef) => {
    const left = resourceLeft(f);
    // Имя — конкретной черты (Божественная искра / Изгнание нежити), а не ресурса-пула:
    // у Channel Divinity и подобных пулов одна кнопка-ресурс на несколько способностей.
    const featureKey = f.id.startsWith('class:') ? f.id.slice('class:'.length) : undefined;
    const base = featureDisplayName(featureKey, f.name);
    const label = left !== null ? `${base} (${left})` : base;
    const inactive =
      !!f.requiresEffect && !token.effects.some((e) => e.sourceKey === f.requiresEffect);
    const itemParsed = f.id.startsWith('item:') ? parseItemActionKey(f.id) : undefined;
    const itemInv = itemParsed ? actorInventory?.find((entry) => entry.id === itemParsed.itemId) : undefined;
    const itemDef = itemInv ? findItemDef(itemInv.key, customItems) : undefined;
    const consumableDef = itemDef?.consumable ? itemDef : undefined;
    const consumableArt = consumableDef ? itemArtUrl(consumableDef) : undefined;
    const consumableDesc = consumableDef
      ? itemDisplayDescription(consumableDef, { omitHeaderName: true }).trim()
      : '';
    const tip = consumableDesc ? `${label}\n\n${consumableDesc}` : label;
    return (
      <button
        key={f.id}
        className="ap-icon-btn"
        data-tip={tip}
        aria-label={label}
        disabled={!canUseFeature(f, turnCtx, resourceLeft(f)) || inactive}
        onClick={() => {
          // Выбор эффекта (Обольщающая магия: Очарован/Испуган) — до прицела.
          const options = featureChoiceOptions(f.id) ?? raceActionChoiceOptions(f.id);
          if (options && options.length > 1) {
            setChoicePrompt({ action: f, options, feature: true });
            return;
          }
          activateFeature(f);
        }}
      >
        {consumableDef ? (
          consumableArt ? (
            <img src={consumableArt} className="ap-icon ap-potion-art" alt="" draggable={false} />
          ) : (
            <PotionGlyph className="ap-icon" color={potionLiquidColor(consumableDef)} />
          )
        ) : hasActionIcon(f.iconKey) ? (
          <ActionGlyph iconKey={f.iconKey} className="ap-icon" />
        ) : (
          <FeatureIcon id={f.id} fallback={featureIconId(f)} className="ap-icon" />
        )}
        {consumableDef ? (
          <>
            {consumableDef.consumable === 'grenade' ? <GrenadeActionBadge /> : <ConsumableActionBadge />}
            {itemParsed?.actionId === 'give' && (
              <span className="ap-give-arrow" aria-hidden="true">
                <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M2.5 8h10M9 4.5 12.5 8 9 11.5"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            )}
          </>
        ) : (
          f.id.startsWith('item:') && <ItemActionBadge />
        )}
      </button>
    );
  };

  const abilitySlot = (a: ActionDef): ActionCost => {
    const state = isActive ? turn : ownTurn;
    if (state) {
      const available = a.costs.find((c) => slotSpendable(state, turnCtx.restrictions, c));
      if (available) return available;
    }
    return a.costs[0] ?? 'action';
  };

  const cooldownLeft = (a: ActionDef): number => turn?.abilityCooldowns?.[a.id] ?? 0;

  const abilityDisabled = (a: ActionDef): boolean => {
    if (incap || !controlled) return true;
    if (cooldownLeft(a) > 0) return true;
    const cost = a.legendaryCost ?? 0;
    if (!combatActive) return cost > 0;
    const only = legendaryOnly(a);
    if (legendarySlot) return !only || cost > legendaryRemaining;
    if (only) return true;
    if (cost > legendaryRemaining) return true;
    return !canSpendSlot(turnCtx, abilitySlot(a), a.id);
  };

  const abilityLabel = (a: ActionDef): string => {
    const parts = [a.name];
    if (a.legendaryCost) parts.push(t('ui.action.legendaryCost', { n: a.legendaryCost }));
    if (legendaryOnly(a) && !legendarySlot && combatActive) parts.push(t('ui.action.legendaryHint'));
    const cd = cooldownLeft(a);
    if (cd > 0) parts.push(t('ui.action.recharging', { n: cd }));
    return parts.join(' · ');
  };

  const activateAbility = (a: ActionDef) => {
    // Черта с выбором при использовании (Обольщающая магия): сначала спрашиваем вариант.
    const options = featureChoiceOptions(a.id) ?? raceActionChoiceOptions(a.id);
    if (options && options.length > 1) {
      setChoicePrompt({ action: a, options });
      return;
    }
    beginAbility(a);
  };

  const beginAbility = (a: ActionDef, variant?: string) => {
    const slot = abilitySlot(a);
    if (a.spellKey) {
      // Self-способность-заклинание (Symbiotic Reflexes): каст сразу, без выбора цели.
      if (a.targeting?.kind === 'self') {
        runAction(token.id, a.id, { slot, ...(variant ? { variant } : {}) });
        return;
      }
      const spell = spellByKey.get(a.spellKey);
      if (spell) setCasting({ spell, ability: a });
      return;
    }
    // Таргетинг — единый аксессор (`actionTargeting`): канон — на действии.
    const targeting = actionTargeting(a);
    // Способность-призыв: выбираем клетку в пределах дистанции (по умолчанию 60 фт).
    if (a.ability?.summon) {
      startAim({
        tokenId: token.id,
        actionId: a.id,
        slot,
        spec: { shape: 'sphere', size: 0 },
        originKind: 'point',
        rangeFeet: targeting?.range ?? 60,
        summon: true,
        summonAbility: true,
        ...(variant ? { variant } : {}),
      });
      return;
    }
    if (targeting?.kind === 'area' && targeting.area) {
      startAim({
        tokenId: token.id,
        actionId: a.id,
        slot,
        spec: targeting.area,
        originKind: aimOriginKind(targeting.area.shape),
        rangeFeet: targeting.range ?? 30,
        ...(variant ? { variant } : {}),
      });
      return;
    }
    if (targeting?.kind === 'creature') {
      const count = targeting.targets ?? 1;
      if (a.ability?.attack && count > 1) {
        startMultiTarget({ tokenId: token.id, actionId: a.id, slot, count, distinct: true });
        return;
      }
      startTargeting({
        kind: 'action',
        tokenId: token.id,
        actionId: a.id,
        slot,
        label: a.name,
        ...(variant ? { variant } : {}),
      });
      return;
    }
    runAction(token.id, a.id, { slot, ...(variant ? { variant } : {}) });
  };

  const abilityButton = (a: ActionDef) => (
    <button
      key={`ability:${a.id}`}
      className="ap-icon-btn"
      data-tip={abilityLabel(a)}
      aria-label={a.name}
      disabled={abilityDisabled(a)}
      onClick={() => activateAbility(a)}
    >
      <FeatureIcon id={a.id} fallback={featureIconId(a)} className="ap-icon" />
      {!!a.legendaryCost && <span className="ap-legendary-badge" data-tip={t('ui.action.legendaryCost', { n: a.legendaryCost })}>✦</span>}
    </button>
  );

  /** Атака второй рукой (Light/Nick): урон без модификатора; `nick` — частью «Атаки» без бонусного. */
  const offhandButton = (entry: AttackEntry, index: number, kind: 'light' | 'nick') => {
    const label = entry.name.trim() || t('ui.action.weaponN', { n: index + 1 });
    const tip = t(kind === 'nick' ? 'ui.action.nickLabel' : 'ui.action.offhandLabel', { name: label });
    const disabled =
      !controlled ||
      incap ||
      (combatActive &&
        (!isActive ||
          !turn ||
          !offhandReady(entry) ||
          (kind === 'nick' ? !!turn.nickUsed : !canSpendSlot(turnCtx, 'bonus', `offhand:${index}`))));
    return (
      <button
        key={`${kind}:${index}`}
        className="ap-icon-btn"
        data-tip={tip}
        aria-label={tip}
        disabled={disabled}
        onClick={() =>
          startTargeting({
            kind: 'action',
            tokenId: token.id,
            actionId: 'attack',
            slot: 'bonus',
            attackIndex: index,
            offhand: true,
            label: tip,
          })
        }
      >
        <WeaponIcon name={entry.name} className="ap-icon" />
        <span className="ap-attack-badge">
          <ActionIcon id="sword" className="ap-badge-icon" />
        </span>
      </button>
    );
  };

  /** Прорубить (Cleave): вторая цель после попадания; часть «Атаки», бонус не тратит. */
  const cleaveButton = (entry: AttackEntry, index: number) => {
    const label = entry.name.trim() || t('ui.action.weaponN', { n: index + 1 });
    const tip = t('ui.action.cleaveLabel', { name: label });
    return (
      <button
        key={`cleave:${index}`}
        className="ap-icon-btn"
        data-tip={tip}
        aria-label={tip}
        disabled={!controlled || incap || (combatActive && !isActive)}
        onClick={() =>
          startTargeting({
            kind: 'action',
            tokenId: token.id,
            actionId: 'attack',
            slot: 'action',
            attackIndex: index,
            cleave: true,
            label: tip,
          })
        }
      >
        <WeaponIcon name={entry.name} className="ap-icon" />
        <span className="ap-attack-badge">
          <ActionIcon id="sword" className="ap-badge-icon" />
        </span>
      </button>
    );
  };

  const renderButtons = (slot: ActionCost): PanelItem[] => {
    const buttons: PanelItem[] = [];
    const hasAttack = BASE_ACTIONS.some((a) => a.id === 'attack' && a.costs.includes(slot));
    if (hasAttack) {
      if (weapons.length === 0) {
        buttons.push({
          id: 'attack:none',
          node: (
            <button
              key={`${slot}:attack:none`}
              className="ap-icon-btn"
              data-tip={t('ui.action.attackNoWeapon')}
              aria-label={t('ui.action.attackNoWeapon')}
              disabled
            >
              <WeaponIcon name="" className="ap-icon" />
            </button>
          ),
        });
      } else {
        for (const { entry, index } of weapons) {
          const label = entry.name.trim() || t('ui.action.weaponN', { n: index + 1 });
          const mastery = weaponMastery(entry, sheet?.classes);
          const attackLabel = t('ui.action.attackLabel', { name: label });
          const tip = mastery ? `${attackLabel} · ${masteryLabel(mastery)}` : attackLabel;
          buttons.push({
            id: `attack:${entry.id}`,
            node: (
              <button
                key={`${slot}:attack:${index}`}
                className="ap-icon-btn"
                data-tip={tip}
                aria-label={tip}
                disabled={!canSpendSlot(turnCtx, slot, 'attack', isUnarmedAttack(entry))}
                onClick={() => fire('attack', slot, index, t('ui.action.attackLabel', { name: label }))}
              >
                <WeaponIcon name={entry.name} className="ap-icon" />
                <span className={`ap-attack-badge${entry.rangeType === 'ranged' ? ' ranged' : ''}`}>
                  <ActionIcon id={entry.rangeType === 'ranged' ? 'arrow' : 'sword'} className="ap-badge-icon" />
                </span>
              </button>
            ),
          });
        }
      }
    }
    if (slot === 'bonus' && token.shape?.kind === 'wildShape') {
      // Досрочный выход из Wild Shape — бонусное действие (XPHB).
      buttons.push({
        id: 'shape:revert',
        node: (
          <button
            key="shape:revert"
            className="ap-icon-btn"
            data-tip={t('ui.shape.revertAction')}
            aria-label={t('ui.shape.revertAction')}
            disabled={!controlled || !canSpendSlot(turnCtx, 'bonus', 'shape:revert')}
            onClick={() => revertShape(token.id)}
          >
            <FeatureIcon id="class:druid:wildShape" fallback="beast" className="ap-icon" />
          </button>
        ),
      });
    }
    for (const a of BASE_ACTIONS.filter((x) => x.costs.includes(slot) && x.id !== 'attack')) {
      // В форме зверя нет «безоружного удара»: у формы свои естественные атаки.
      if (token.shape && a.id === 'unarmedStrike') continue;
      // Безоружный удар, захват и толчок — тоже атаки: меч-бейдж и метка «Атака: …».
      const isAttack = ATTACK_BADGED.has(a.id);
      const name = baseActionLabel(a.id, a.name);
      const label = isAttack ? t('ui.action.attackLabel', { name }) : name;
      buttons.push({
        id: `base:${a.id}`,
        node: (
          <button
            key={`${slot}:${a.id}`}
            className="ap-icon-btn"
            data-tip={label}
            aria-label={label}
            disabled={!canSpendSlot(turnCtx, slot, a.id)}
            onClick={() => fire(a.id, slot, undefined, label)}
          >
            <ActionIcon id={a.id} className="ap-icon" />
            {isAttack && (
              <span className="ap-attack-badge">
                <ActionIcon id="sword" className="ap-badge-icon" />
              </span>
            )}
          </button>
        ),
      });
    }
    if (slot === 'action' || slot === 'bonus') {
      const featureList = slot === 'action' ? featuresAction : featuresBonus;
      const spellList = slot === 'action' ? spellsAction : spellsBonus;
      buttons.push(...featureList.map(featureItem));
      buttons.push(...spellList.map(spellItem));
    }
    buttons.push(...abilities.filter((a) => !legendaryOnly(a) && a.costs.includes(slot)).map(abilityItem));
    return buttons;
  };

  const featureItem = (f: ActionDef): PanelItem => ({ id: `feature:${f.id}`, node: featureButton(f) });
  const spellItem = (s: Spell): PanelItem => ({ id: `spell:${s.key}`, node: spellButton(s) });
  const abilityItem = (a: ActionDef): PanelItem => ({ id: `ability:${a.id}`, node: abilityButton(a) });
  const offhandItem = (entry: AttackEntry, index: number, kind: 'light' | 'nick'): PanelItem => ({
    id: `offhand:${kind}:${entry.id}`,
    node: offhandButton(entry, index, kind),
  });
  const cleaveItem = (entry: AttackEntry, index: number): PanelItem => ({
    id: `cleave:${entry.id}`,
    node: cleaveButton(entry, index),
  });

  const actionItems = renderButtons('action');
  const bonusItems = [
    ...renderButtons('bonus'),
    ...(canOffhand ? bonusOffhand.map(({ entry, index }) => offhandItem(entry, index, 'light')) : []),
  ];
  const flyer = canFly(token);
  const high = isHigh(token);
  const flyLocked =
    !controlled ||
    incap ||
    (combatActive && (!turn || moveLeft < FLY_STEP_FEET));
  const flyItem = (direction: 'up' | 'down', disabled: boolean, label: string): PanelItem => ({
    id: `fly:${direction}`,
    node: (
      <button
        type="button"
        className="ap-icon-btn"
        data-tip={label}
        aria-label={label}
        disabled={disabled}
        onClick={() => flyToken(token.id, direction)}
      >
        <span className="ap-icon ap-fly-icon">{direction === 'up' ? '↑' : '↓'}</span>
      </button>
    ),
  });
  const otherItems = [
    ...featuresOther.map(featureItem),
    ...spellsOther.map(spellItem),
    ...(canOffhand ? nickWeapons.map(({ entry, index }) => offhandItem(entry, index, 'nick')) : []),
    ...(cleaveEntry ? [cleaveItem(cleaveEntry.entry, cleaveEntry.index)] : []),
    ...(flyer
      ? [
          flyItem('up', flyLocked || high, t('ui.action.flyUp')),
          flyItem('down', flyLocked || !high, t('ui.action.flyDown')),
        ]
      : []),
  ];
  const legendaryItems = legendaryAbilities.map(abilityItem);
  const levelItems = spellsOfLevel.map(spellItem);

  return (
    <div
      ref={panelRef}
      className={`action-panel${!controlled ? ' ap-locked' : ''}${collapsed ? ' collapsed' : ''}${!collapsed && panelHeight != null ? ' resized' : ''}`}
      style={!collapsed && panelHeight != null ? { height: panelHeight } : undefined}
      onMouseOver={showTip}
      onMouseLeave={() => setTip(null)}
    >
      {!collapsed && (
        <div className="ap-resizer" onPointerDown={onResizeDown} onPointerMove={onResizeMove} />
      )}
      <div className="ap-head">
        <span className="ap-token">{token.name}</span>
        {high && <span className="ap-altitude">{t('ui.action.highAltitude')}</span>}
        {token.conditions.length > 0 && <ConditionChips conditions={token.conditions} spellByKey={spellByKey} />}
        {token.effects.some((e) => !e.hidden) && (
          <EffectChips effects={token.effects} spellByKey={spellByKey} tokenId={token.id} />
        )}
        {incap && <span className="ap-incap">{t('ui.action.incapacitated')}</span>}
        {combatActive && legendarySlot ? (
          <span className="ap-count legendary">
            {t('ui.action.legendaryLeft', { n: legendaryRemaining, max: legendaryMax })}
          </span>
        ) : combatActive && turn ? (
          <span className="ap-counters">
            <span className="ap-counter" title={t('ui.action.reaction')}>
              {t('ui.action.reaction')} <Dots total={reactionTotal} remaining={reactionRemaining} tone="reaction" />
            </span>
            <span className="ap-counter attack-left" title={t('ui.action.attacksTitle')}>
              {Array.from({ length: attacksTotal }, (_, i) => (
                <ActionIcon key={i} id="sword" className={`ap-sword${i < attacksLeft ? '' : ' spent'}`} />
              ))}
            </span>
            <span className={`ap-counter move${moveLeft < 0 ? ' over' : ''}`} title={t('ui.common.movementLeftTitle')}>
              {t('ui.common.feet', { n: moveLeft })}
            </span>
          </span>
        ) : combatActive && reactionTurn ? (
          <span className="ap-count dim">
            {t('ui.action.notYourTurn')}{' '}
            <Dots total={reactionTotal} remaining={reactionRemaining} tone="reaction" />
          </span>
        ) : (
          <span className="ap-count dim">{controlled ? t('ui.action.outOfCombat') : t('ui.action.notYourToken')}</span>
        )}
        <button
          className="icon ap-collapse"
          title={collapsed ? t('ui.action.expandPanel') : t('ui.action.collapsePanel')}
          onClick={toggleCollapsed}
        >
          {collapsed ? '▲' : '▼'}
        </button>
      </div>
      {!collapsed && (
        <>
      {shapeOpen && isCharacter && sheet && (
        <div className="ap-shape-picker">
          <ShapePicker
            known={sheet.wildShape?.known ?? []}
            level={druidLevelOf(sheet.classes)}
            moon={hasMoonCircle(sheet.classes)}
            onPick={(key) => {
              shapeToken(token.id, key);
              setShapeOpen(false);
            }}
            onClose={() => setShapeOpen(false)}
          />
        </div>
      )}
      {sharpen && (
        <div className="ap-shape-picker">
          <div className="sharpen-picker" data-testid="sharpen-picker">
            <strong>{t('ui.action.sharpenTitle')}</strong>
            <span className="sharpen-amounts">
              {[1, 2, 3].map((n) => {
                const left = resourceLeft(sharpen);
                return (
                  <button
                    key={n}
                    type="button"
                    className="sharpen-amount"
                    disabled={left !== null && left < n}
                    onClick={() => {
                      runAction(token.id, sharpen.id, { slot: featureSlot(sharpen, turnCtx), featureAmount: n });
                      setSharpen(null);
                    }}
                  >
                    {n}
                    {t('ui.action.kiShort')}
                  </button>
                );
              })}
            </span>
            <button type="button" className="icon" onClick={() => setSharpen(null)}>
              {t('ui.common.close')}
            </button>
          </div>
        </div>
      )}
      {itemChargePick && (
        <div className="ap-shape-picker">
          <div className="sharpen-picker" data-testid="item-charge-picker">
            <strong>{t('ui.action.ramTitle')}</strong>
            <span className="sharpen-amounts">
              {itemChargePick.charges.map((n) => (
                <button
                  key={n}
                  type="button"
                  className="sharpen-amount"
                  disabled={itemChargePick.chargesLeft < n}
                  onClick={() => {
                    const pick = itemChargePick;
                    setItemChargePick(null);
                    if (pick.action.targeting?.kind === 'creature') {
                      startTargeting({
                        kind: 'action',
                        tokenId: token.id,
                        actionId: pick.action.id,
                        slot: pick.slot,
                        label: pick.action.name,
                        itemCharges: n,
                      });
                    } else {
                      runAction(token.id, pick.action.id, { slot: pick.slot, itemCharges: n });
                    }
                  }}
                >
                  {n === 1
                    ? t('ui.action.ramCharge1')
                    : n === 2
                      ? t('ui.action.ramCharge2')
                      : n === 3
                        ? t('ui.action.ramCharge3')
                        : String(n)}
                </button>
              ))}
            </span>
            <button type="button" className="icon" onClick={() => setItemChargePick(null)}>
              {t('ui.common.close')}
            </button>
          </div>
        </div>
      )}
      {lay &&
        (() => {
          const left = resourceLeft(lay) ?? 0;
          const maxHeal = Math.max(0, left - (layPoison ? LAY_ON_HANDS_POISON_COST : 0));
          const heal = Math.min(Math.max(0, layAmount), maxHeal);
          const total = heal + (layPoison ? LAY_ON_HANDS_POISON_COST : 0);
          // Для маленького пула шаг 5 бессмыслен: быстрые кнопки становятся ±1.
          const step = maxHeal < 5 ? 1 : 5;
          const setHeal = (value: number) =>
            setLayAmount(Math.max(0, Math.min(maxHeal, Math.round(value) || 0)));
          const pick = () => {
            if (total <= 0 || total > left) return;
            startTargeting({
              kind: 'action',
              tokenId: token.id,
              actionId: lay.id,
              slot: featureSlot(lay, turnCtx),
              label: t('ui.action.layOnHandsTitle'),
              featureAmount: total,
              ...(layPoison ? { variant: 'poison' } : {}),
            });
            setLay(null);
          };
          return (
            <div className="ap-shape-picker">
              <div className="lay-picker" data-testid="lay-picker">
                <div className="lay-head">
                  <strong>{t('ui.action.layOnHandsTitle')}</strong>
                  <span>{t('ui.action.layOnHandsPool', { left })}</span>
                  <label className="adv-check">
                    <input
                      type="checkbox"
                      checked={layPoison}
                      disabled={left < LAY_ON_HANDS_POISON_COST}
                      onChange={(e) => setLayPoison(e.target.checked)}
                    />
                    {t('ui.action.layOnHandsPoison')}
                  </label>
                  <button type="button" className="icon lay-close" onClick={() => setLay(null)}>
                    {t('ui.common.close')}
                  </button>
                </div>
                <div className="lay-controls">
                  <button
                    type="button"
                    className="lay-step"
                    disabled={heal <= 0}
                    onClick={() => setHeal(heal - step)}
                  >
                    −{step}
                  </button>
                  <input
                    type="range"
                    className="lay-slider"
                    min={0}
                    max={maxHeal}
                    step={1}
                    value={heal}
                    disabled={maxHeal <= 0}
                    aria-label={t('ui.action.layOnHandsHeal')}
                    onChange={(e) => setHeal(Number(e.target.value))}
                  />
                  <button
                    type="button"
                    className="lay-step"
                    disabled={heal >= maxHeal}
                    onClick={() => setHeal(heal + step)}
                  >
                    +{step}
                  </button>
                  <label className="lay-amount-wrap">
                    <input
                      type="number"
                      className="lay-amount"
                      min={0}
                      max={maxHeal}
                      step={1}
                      value={heal}
                      inputMode="numeric"
                      autoFocus
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => setHeal(Number(e.target.value))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') pick();
                      }}
                      aria-label={t('ui.action.layOnHandsHeal')}
                    />
                    <span>HP</span>
                  </label>
                  <button
                    type="button"
                    className="lay-step lay-max"
                    disabled={heal >= maxHeal}
                    onClick={() => setHeal(maxHeal)}
                  >
                    {t('ui.action.layOnHandsMax')}
                  </button>
                  <span className="lay-total">{t('ui.action.layOnHandsTotal', { total, left })}</span>
                  <button
                    type="button"
                    className="sharpen-amount lay-pick"
                    disabled={total <= 0 || total > left}
                    onClick={pick}
                  >
                    {t('ui.action.layOnHandsPick')}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      {panelSpells.length > 0 && (
        <div className="ap-filters">
          <span className="ap-levels" role="group" aria-label={t('ui.action.spellLevelLabel')}>
            <button className={`ap-chip${spellLevel === 'all' ? ' on' : ''}`} onClick={() => setSpellLevel('all')}>
              {t('ui.action.filterAll')}
            </button>
            <button className={`ap-chip${spellLevel === 0 ? ' on' : ''}`} onClick={() => setSpellLevel(0)}>
              {t('ui.action.cantrip')}
            </button>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <button key={n} className={`ap-chip${spellLevel === n ? ' on' : ''}`} onClick={() => setSpellLevel(n)}>
                {n}
              </button>
            ))}
          </span>
        </div>
      )}
      <div className="ap-body" ref={bodyRef}>
        {levelFilterActive ? (
          <section className="ap-panel spells">
            <div className="ap-panel-head">
              <span className="ap-panel-title">{t('ui.action.spells')}</span>
              <span className="ap-count">{spellsOfLevel.length}</span>
              {resetOrderButton(levelItems)}
            </div>
            <div className="ap-icons">{sectionItems('spells', levelItems)}</div>
          </section>
        ) : (
          <>
        {isCharacter && sheet && (
          <LoadoutPanel
            token={token}
            sheet={sheet}
            resources={resources ?? undefined}
            readOnly={!controlled || !!dmActing}
            onOpenSheet={dmActing ? undefined : () => setSheetOpen(true)}
            onChange={(hands) => {
              const next = { ...sheet };
              if (hands) next.hands = hands;
              else delete next.hands;
              setSheet(next, sheet);
            }}
          />
        )}
        {legendarySlot ? (
          <section className="ap-panel legendary">
            <div className="ap-panel-head">
              <span className="ap-panel-title">{t('ui.action.legendaryActions')}</span>
              <span className="ap-count">
                {legendaryRemaining}/{legendaryMax}
              </span>
              {resetOrderButton(legendaryItems)}
            </div>
            <div className="ap-icons">{sectionItems('legendary', legendaryItems)}</div>
          </section>
        ) : (
          <>
        <section className="ap-panel actions">
          <div className="ap-panel-head">
            <span className="ap-panel-title">{t('ui.action.actions')}</span>
            {combatActive && turn && <Dots total={actionTotal} remaining={actionRemaining} tone="action" />}
            {resetOrderButton(actionItems)}
          </div>
          <div className="ap-icons">{sectionItems('action', actionItems)}</div>
          <div
            className="ap-col-resizer"
            data-tip={t('ui.action.resizeCols')}
            onPointerDown={onColDown('bonus')}
            onPointerMove={onColMove}
            onPointerUp={onColUp}
            onDoubleClick={resetCols}
          />
        </section>
        <section className="ap-panel bonus" style={cols ? { flex: `0 0 ${cols.bonus}px` } : undefined}>
          <div className="ap-panel-head">
            <span className="ap-panel-title">{t('ui.action.bonusActions')}</span>
            {combatActive && turn && <Dots total={bonusTotal} remaining={bonusRemaining} tone="bonus" />}
            {resetOrderButton(bonusItems)}
          </div>
          <div className="ap-icons">{sectionItems('bonus', bonusItems)}</div>
          <div
            className="ap-col-resizer"
            data-tip={t('ui.action.resizeCols')}
            onPointerDown={onColDown('split')}
            onPointerMove={onColMove}
            onPointerUp={onColUp}
            onDoubleClick={resetCols}
          />
        </section>
        {otherItems.length > 0 && (
          <section className="ap-panel other" style={cols ? { flex: `0 0 ${cols.other}px` } : undefined}>
            <div className="ap-panel-head">
              <span className="ap-panel-title">{t('ui.action.other')}</span>
              {resetOrderButton(otherItems)}
            </div>
            <div className="ap-icons">{sectionItems('other', otherItems)}</div>
            <div
              className="ap-col-resizer"
              data-tip={t('ui.action.resizeCols')}
              onPointerDown={onColDown('other')}
              onPointerMove={onColMove}
              onPointerUp={onColUp}
              onDoubleClick={resetCols}
            />
          </section>
        )}
        {legendaryAbilities.length > 0 && (
          <section className="ap-panel legendary">
            <div className="ap-panel-head">
              <span className="ap-panel-title">{t('ui.action.legendaryActions')}</span>
              {combatActive && turn && turn.legendaryMax > 0 && (
                <span className="ap-count legendary">
                  {turn.legendaryRemaining}/{turn.legendaryMax}
                </span>
              )}
              {resetOrderButton(legendaryItems)}
            </div>
            <div className="ap-icons">{sectionItems('legendary', legendaryItems)}</div>
          </section>
        )}
          </>
        )}
          </>
        )}
      </div>
        </>
      )}
      {casting && (
        <SpellPopover
          spell={casting.spell}
          tokenId={token.id}
          abilityAction={casting.ability ? { id: casting.ability.id, slot: abilitySlot(casting.ability) } : undefined}
          itemAction={casting.item}
          onClose={() => setCasting(null)}
        />
      )}
      {choicePrompt && (
        <Modal onClose={() => setChoicePrompt(null)} title={choicePrompt.action.name} testId="feature-choice">
          <div className="sheet-section-title">
            {t(
              choicePrompt.action.id === BAIT_AND_SWITCH_ACTION
                ? 'ui.maneuvers.chooseRecipient'
                : choicePrompt.action.id === CELESTIAL_REVELATION_ID
                  ? 'ui.race.chooseRevelation'
                  : 'ui.action.chooseCondition'
            )}
          </div>
          <div className="ap-icons">
            {choicePrompt.options.map((option) => (
              <button
                key={option}
                type="button"
                className="ap-chip"
                onClick={() => {
                  const { action, feature } = choicePrompt;
                  setChoicePrompt(null);
                  if (feature) activateFeature(action, option);
                  else beginAbility(action, option);
                }}
              >
                {choiceLabel(choicePrompt.action.id, option)}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {tip && <IconTip tip={tip} />}
    </div>
  );
}
