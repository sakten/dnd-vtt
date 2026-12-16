import { useState } from 'react';
import type { InventoryItem, ItemDef, ItemRarity, ItemSlot } from 'shared/domain';
import { ITEMS, itemByKey } from 'shared/rules';
import { t, type MessageKey } from '../i18n';
import { itemDisplayDescription, itemDisplayName } from '../i18n/items';
import { newId } from '../lib/id';

interface Props {
  inventory: InventoryItem[];
  onChange: (inventory: InventoryItem[]) => void;
}

type UiSlot =
  | 'head'
  | 'eyes'
  | 'neck'
  | 'cloak'
  | 'hands'
  | 'feet'
  | 'belt'
  | 'ring1'
  | 'ring2'
  | 'held'
  | 'trinket';

const UI_SLOTS: { key: UiSlot; itemSlot: ItemSlot; label: MessageKey }[] = [
  { key: 'head', itemSlot: 'head', label: 'ui.inventory.slot.head' },
  { key: 'eyes', itemSlot: 'eyes', label: 'ui.inventory.slot.eyes' },
  { key: 'neck', itemSlot: 'neck', label: 'ui.inventory.slot.neck' },
  { key: 'cloak', itemSlot: 'cloak', label: 'ui.inventory.slot.cloak' },
  { key: 'hands', itemSlot: 'hands', label: 'ui.inventory.slot.hands' },
  { key: 'belt', itemSlot: 'belt', label: 'ui.inventory.slot.belt' },
  { key: 'trinket', itemSlot: 'trinket', label: 'ui.inventory.slot.trinket' },
  { key: 'ring1', itemSlot: 'ring', label: 'ui.inventory.slot.ring1' },
  { key: 'ring2', itemSlot: 'ring', label: 'ui.inventory.slot.ring2' },
  { key: 'held', itemSlot: 'held', label: 'ui.inventory.slot.held' },
  { key: 'feet', itemSlot: 'feet', label: 'ui.inventory.slot.feet' },
];

const RARITY_LABEL: Record<ItemRarity, MessageKey> = {
  common: 'ui.inventory.rarity.common',
  uncommon: 'ui.inventory.rarity.uncommon',
  rare: 'ui.inventory.rarity.rare',
  'very rare': 'ui.inventory.rarity.very rare',
  legendary: 'ui.inventory.rarity.legendary',
  artifact: 'ui.inventory.rarity.artifact',
};

function unequip(item: InventoryItem): InventoryItem {
  if (!item.equipped) return item;
  const { equipped: _drop, ...rest } = item;
  return rest;
}

/** Раскладывает надетые предметы по окнам слотов (кольца — по порядку инвентаря). */
function equippedBySlot(inventory: InventoryItem[]): Partial<Record<UiSlot, InventoryItem>> {
  const out: Partial<Record<UiSlot, InventoryItem>> = {};
  let rings = 0;
  for (const item of inventory) {
    if (!item.equipped) continue;
    const def = itemByKey(item.key);
    if (!def) continue;
    if (def.slot === 'ring') {
      if (rings === 0) out.ring1 = item;
      else if (rings === 1) out.ring2 = item;
      rings += 1;
    } else {
      out[def.slot] = item;
    }
  }
  return out;
}

/** Ставит выбранное кольцо в нужное окно (порядок надетых колец = порядок в инвентаре). */
function placeRing(items: InventoryItem[], chosenId: string, target: 0 | 1): InventoryItem[] {
  const equipped = items.filter((item) => item.equipped && itemByKey(item.key)?.slot === 'ring');
  const current = equipped.findIndex((item) => item.id === chosenId);
  if (current < 0 || current === target || !equipped[target]) return items;
  const a = items.findIndex((item) => item.id === chosenId);
  const b = items.findIndex((item) => item.id === equipped[target]!.id);
  const copy = [...items];
  [copy[a], copy[b]] = [copy[b]!, copy[a]!];
  return copy;
}

/** Инвентарь персонажа: окна слотов с подписями, по клику — выбор предмета для слота. */
export default function InventoryPanel({ inventory, onChange }: Props) {
  const [picked, setPicked] = useState<UiSlot | null>(null);
  const equipped = equippedBySlot(inventory);
  const active = picked ? UI_SLOTS.find((slot) => slot.key === picked) : undefined;
  const occupied = picked ? equipped[picked] : undefined;
  const candidates = active ? ITEMS.filter((def) => def.slot === active.itemSlot) : [];

  const pickItem = (def: ItemDef) => {
    if (!active) return;
    if (occupied?.key === def.key) {
      setPicked(null);
      return;
    }
    const isRing = active.itemSlot === 'ring';
    const targetIndex: 0 | 1 = active.key === 'ring2' ? 1 : 0;
    // Кольцо уже надето во втором окне — меняем кольца местами.
    const otherRing = isRing
      ? inventory.find((item) => item.key === def.key && item.equipped && item.id !== occupied?.id)
      : undefined;
    if (otherRing) {
      onChange(placeRing(inventory, otherRing.id, targetIndex));
      setPicked(null);
      return;
    }
    let next = inventory.map((item) => (item.id === occupied?.id ? unequip(item) : item));
    const existing = next.find((item) => item.key === def.key && !item.equipped);
    let chosenId: string;
    if (existing) {
      chosenId = existing.id;
      next = next.map((item) => (item.id === existing.id ? { ...item, equipped: true } : item));
    } else {
      chosenId = newId();
      next = [...next, { id: chosenId, key: def.key, equipped: true }];
    }
    if (isRing) next = placeRing(next, chosenId, targetIndex);
    onChange(next);
    setPicked(null);
  };

  const clearSlot = () => {
    if (!occupied) return;
    onChange(inventory.map((item) => (item.id === occupied.id ? unequip(item) : item)));
    setPicked(null);
  };

  return (
    <div className="inventory-panel" data-testid="inventory-panel">
      <div className="inventory-doll">
        {UI_SLOTS.map((slot) => {
          const item = equipped[slot.key];
          const def = item ? itemByKey(item.key) : undefined;
          const label = t(slot.label);
          return (
            <button
              key={slot.key}
              type="button"
              className={`inv-slot inv-slot-${slot.key}${item ? ' filled' : ''}${picked === slot.key ? ' active' : ''}`}
              data-testid={`inventory-slot-${slot.key}`}
              aria-label={def ? `${label}: ${itemDisplayName(def)}` : label}
              title={def ? `${itemDisplayName(def)}\n${itemDisplayDescription(def)}` : label}
              onClick={() => setPicked((current) => (current === slot.key ? null : slot.key))}
            >
              <span className="inv-slot-box">{def ? itemDisplayName(def) : '+'}</span>
              <span className="inv-slot-label">{label}</span>
            </button>
          );
        })}
      </div>

      {active && (
        <div className="inventory-picker" data-testid="inventory-picker">
          <div className="inventory-picker-head">
            <span>{t('ui.inventory.pickFor', { slot: t(active.label) })}</span>
            <button type="button" className="inventory-picker-close" onClick={() => setPicked(null)}>
              {t('ui.common.cancel')}
            </button>
          </div>
          {occupied && (
            <button
              type="button"
              className="inv-picker-option dim"
              data-testid="inventory-option-unequip"
              onClick={clearSlot}
            >
              ✕ {t('ui.inventory.unequip')}
            </button>
          )}
          {candidates.length === 0 && <p className="hint">{t('ui.inventory.noItems')}</p>}
          {candidates.map((def) => (
            <button
              key={def.key}
              type="button"
              className={`inv-picker-option${occupied?.key === def.key ? ' selected' : ''}`}
              data-testid="inventory-option"
              data-key={def.key}
              onClick={() => pickItem(def)}
            >
              <span className="inv-picker-name">
                {itemDisplayName(def)}
                <em>{t(RARITY_LABEL[def.rarity])}</em>
              </span>
              <span className="inv-picker-desc">{itemDisplayDescription(def)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
