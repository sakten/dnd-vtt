import { useState } from 'react';
import {
  statNumber,
  type AttackEntry,
  type CharacterSheet,
  type PlayerResources,
  type SheetHands,
  type Token,
} from 'shared/domain';
import {
  HANDS_SHIELD,
  effectiveAbilities,
  effectiveTokenAbilities,
  findItemDef,
  handOf,
  isTwoHandedAttack,
  loadoutOf,
  sheetBaseAc,
  weaponByKey,
  weaponContextOf,
} from 'shared/rules';
import { attackIsActive } from 'shared';
import { t } from '../i18n';
import { itemDisplayName } from '../i18n/items';
import { acBreakdownOf, acTipOf } from '../lib/ac';
import { itemArtUrl } from '../lib/itemVisual';
import { thumbUrl } from '../lib/imageVariants';
import { useGameStore } from '../store/useGameStore';
import ActionIcon from './ActionIcon';
import ItemGlyph from './ItemGlyph';
import WeaponIcon from './WeaponIcon';

/**
 * Колонка «в руках»: портрет, хиты/КЗ и два слота (правая — основная).
 * Двуручное занимает обе руки, щит не влияет на КЗ (AC вводит игрок).
 */
interface Props {
  token: Token;
  sheet: CharacterSheet;
  resources?: PlayerResources;
  readOnly?: boolean;
  onOpenSheet?: () => void;
  onChange: (hands: SheetHands | undefined) => void;
}

type HandKey = 'right' | 'left';

export default function LoadoutPanel({ token, sheet, resources, readOnly, onOpenSheet, onChange }: Props) {
  const [picker, setPicker] = useState<HandKey | null>(null);
  const customItems = useGameStore((s) => s.customItems);
  const loadout = loadoutOf({
    attacks: sheet.attacks,
    hands: sheet.hands,
    inventory: sheet.inventory,
    customItems,
    effects: token.effects,
    ...weaponContextOf(sheet),
  });
  const right = handOf(loadout, 'right');
  const left = handOf(loadout, 'left');
  const twoHanded = isTwoHandedAttack(right);
  // Предметы в руках из инвентаря (щит — только левая; held — правая/левая).
  const handItem = (hand: HandKey) => {
    const entry = (sheet.inventory ?? []).find((item) => item.equipped && item.hand === hand);
    const def = entry ? findItemDef(entry.key, customItems) : undefined;
    return entry && def ? { entry, def } : undefined;
  };
  const rightItem = handItem('right');
  const leftItem = handItem('left');
  const leftShield = leftItem?.def.slot === 'shield' || sheet.hands?.left === HANDS_SHIELD;
  const abilities = effectiveAbilities(sheet, token.effects, customItems) ?? effectiveTokenAbilities(token, customItems);
  const hp =
    resources && resources.hp.max > 0
      ? resources.hp
      : { current: token.hpCurrent, max: statNumber(token.hpMax), temp: token.hpTemp ?? 0 };
  const ac = acBreakdownOf(sheetBaseAc(sheet, abilities, customItems), token.effects, abilities);
  const pickerValue = picker ? loadout.hands?.[picker] : undefined;

  const setHand = (hand: HandKey, value: string | undefined) => {
    const next: SheetHands = { ...sheet.hands };
    if (value) next[hand] = value;
    else delete next[hand];
    const attackOf = (id: string | undefined) =>
      id && id !== HANDS_SHIELD ? sheet.attacks.find((a) => a.id === id) : undefined;
    // Двуручное всегда в правой и блокирует левую.
    if (hand === 'left' && isTwoHandedAttack(attackOf(value))) {
      if (value) next.right = value;
      delete next.left;
    }
    if (hand === 'right' && isTwoHandedAttack(attackOf(value))) delete next.left;
    // Одно оружие в двух руках нельзя, два щита — тоже.
    if (next.right && next.left && next.right === next.left) delete next[hand === 'right' ? 'left' : 'right'];
    if (next.right === HANDS_SHIELD && next.left === HANDS_SHIELD) delete next.left;
    onChange(next.right || next.left ? next : undefined);
    setPicker(null);
  };

  const weaponTip = (entry: AttackEntry | undefined) => {
    if (!entry) return t('ui.hands.unarmed');
    const weapon = entry.weaponKey ? weaponByKey(entry.weaponKey) : undefined;
    const damage = entry.damage.trim();
    const base = entry.name || weapon?.name || '';
    if (!weapon) return base;
    return [`${base} · ${entry.hit}`, damage ? `${t('ui.attacks.damage')}: ${damage}` : '']
      .filter(Boolean)
      .join('\n');
  };

  const slot = (hand: HandKey) => {
    const entry = hand === 'left' ? left : right;
    const item = hand === 'left' ? leftItem : rightItem;
    const locked = hand === 'left' && twoHanded;
    const itemArt = item ? itemArtUrl(item.def) : undefined;
    const icon = entry ? (
      <WeaponIcon name={entry.name} className="ap-icon" />
    ) : item ? (
      itemArt ? (
        <img src={itemArt} className="ap-icon" alt="" draggable={false} />
      ) : item.def.slot ? (
        <ItemGlyph def={item.def} className="ap-icon" />
      ) : hand === 'left' && leftShield ? (
        <ActionIcon id="shield" className="ap-icon" />
      ) : (
        <span className="ap-hand-empty">✧</span>
      )
    ) : hand === 'right' ? (
      <WeaponIcon name="fist" className="ap-icon" />
    ) : (
      <span className="ap-hand-empty">+</span>
    );
    const tip = [
      hand === 'right' ? t('ui.hands.right') : t('ui.hands.left'),
      twoHanded && hand === 'left'
        ? t('ui.hands.twoHanded', { name: right?.name ?? '' })
        : item
          ? itemDisplayName(item.def)
          : entry
            ? weaponTip(entry)
            : weaponTip(undefined),
    ].join('\n');
    return (
      <button
        type="button"
        className={`ap-hand${locked ? ' locked' : ''}`}
        data-tip={tip}
        disabled={readOnly || locked}
        onClick={() => setPicker(picker === hand ? null : hand)}
      >
        {locked && right ? <WeaponIcon name={right.name} className="ap-icon" /> : icon}
        {hand === 'right' && !entry && !item && (
          <span className="ap-hand-mark">{t('ui.hands.primary')}</span>
        )}
      </button>
    );
  };

  return (
    <section className="ap-panel loadout">
      <button
        type="button"
        className="ap-loadout-portrait"
        onClick={onOpenSheet}
        disabled={!onOpenSheet}
        title={t('ui.chat.sheetTitle')}
      >
        {token.imageUrl ? (
          <img className="ap-portrait" src={thumbUrl(token.imageUrl)} alt="" />
        ) : (
          <div className="ap-portrait fallback">{(token.name || '?').slice(0, 1).toUpperCase()}</div>
        )}
        <div className="ap-vitals">
          <span className="ap-vital ac" data-tip={acTipOf(ac)}>
            <ActionIcon id="shield" className="ap-vital-icon" />
            {ac.effective || '—'}
            {ac.bonus !== 0 && (
              <em className={`ap-ac-buff${ac.bonus < 0 ? ' negative' : ''}`}>
                {ac.bonus > 0 ? `+${ac.bonus}` : ac.bonus}
              </em>
            )}
          </span>
        </div>
      </button>
      <div className="ap-hp" data-tip={t('ui.hands.hp')}>
        {hp.current}/{hp.max}
        {hp.temp > 0 ? ` (+${hp.temp})` : ''}
      </div>
      <div className="ap-hands">
        {slot('right')}
        {slot('left')}
      </div>
      {picker && !readOnly && (
        <div className="ap-hand-picker">
          <div className="ap-hand-picker-title">{t('ui.hands.pick')}</div>
          {sheet.attacks
            .filter((attack) => attackIsActive(attack) && attack.kind !== 'unarmed')
            .map((attack) => {
              const selected = !!attack.id && pickerValue === attack.id;
              return (
                <button
                  key={attack.id ?? attack.name}
                  type="button"
                  className={`ap-hand-option${selected ? ' selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => setHand(picker, attack.id)}
                >
                  <WeaponIcon name={attack.name} className="ap-icon" />
                  <span>{attack.name || attack.hit}</span>
                </button>
              );
            })}
          <button
            type="button"
            className={`ap-hand-option dim${!pickerValue ? ' selected' : ''}`}
            aria-pressed={!pickerValue}
            onClick={() => setHand(picker, undefined)}
          >
            <span className="ap-hand-empty">—</span>
            <span>{t('ui.hands.clear')}</span>
          </button>
        </div>
      )}
    </section>
  );
}
