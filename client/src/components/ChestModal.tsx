import { useState } from 'react';
import {
  CHEST_SLOTS,
  MAX_ITEM_STACK,
  type ItemDef,
  type ItemRarity,
} from 'shared/domain';
import { CUSTOM_ITEM_PREFIX, ITEMS, findItemDef, itemQty } from 'shared/rules';
import { t, type MessageKey } from '../i18n';
import { itemDisplayDescription, itemDisplayName } from '../i18n/items';
import { itemArtUrl, potionLiquidColor } from '../lib/itemVisual';
import { useIsDm } from '../lib/control';
import { useGameStore } from '../store/useGameStore';
import ItemGlyph from './ItemGlyph';
import Modal from './Modal';
import PotionGlyph from './PotionGlyph';

const RARITY_LABEL: Record<ItemRarity, MessageKey> = {
  common: 'ui.inventory.rarity.common',
  uncommon: 'ui.inventory.rarity.uncommon',
  rare: 'ui.inventory.rarity.rare',
  'very rare': 'ui.inventory.rarity.very rare',
  legendary: 'ui.inventory.rarity.legendary',
  artifact: 'ui.inventory.rarity.artifact',
};

function ItemVisual({ def, className }: { def: ItemDef; className?: string }) {
  const art = itemArtUrl(def);
  if (art) return <img src={art} className={className} alt="" draggable={false} />;
  if (def.consumable === 'potion') {
    return <PotionGlyph className={className} color={potionLiquidColor(def)} />;
  }
  if (def.slot) return <ItemGlyph def={def} className={className} />;
  return <span className="chest-slot-name">{itemDisplayName(def)}</span>;
}

/** Окно содержимого сундука: сетка 4×4, взятие (игрок) и наполнение (DM). */
export default function ChestModal() {
  const modal = useGameStore((s) => s.chestModal);
  const customItems = useGameStore((s) => s.customItems);
  const sceneMaps = useGameStore((s) => s.scene.maps);
  const closeChestModal = useGameStore((s) => s.closeChestModal);
  const takeChestItem = useGameStore((s) => s.takeChestItem);
  const takeAllChestItems = useGameStore((s) => s.takeAllChestItems);
  const putChestItem = useGameStore((s) => s.putChestItem);
  const removeChestItem = useGameStore((s) => s.removeChestItem);
  const toggleChest = useGameStore((s) => s.toggleChest);
  const isDm = useIsDm();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [qtyDraft, setQtyDraft] = useState('1');

  if (!modal) return null;
  const map = sceneMaps.find((m) => m.id === modal.mapId);
  const chest = map?.chests?.find((c) => c.id === modal.chestId);
  if (!map || !chest) return null;

  const lookup = (key: string) => findItemDef(key, customItems);
  const contents = modal.contents;
  const filled = contents.filter(Boolean).length;
  const busy = modal.busy;
  const normalizedQuery = query.trim().toLowerCase();
  const catalog = [...ITEMS, ...customItems].filter((def) => {
    if (!normalizedQuery) return true;
    const hay = `${itemDisplayName(def)} ${def.name} ${itemDisplayDescription(def)} ${def.key}`.toLowerCase();
    return normalizedQuery.split(/\s+/).every((token) => hay.includes(token));
  });

  const addSelected = (def: ItemDef) => {
    const raw = Number(qtyDraft);
    const qty = def.consumable
      ? Number.isFinite(raw)
        ? Math.min(MAX_ITEM_STACK, Math.max(1, Math.round(raw)))
        : 1
      : 1;
    putChestItem(def.key, qty);
  };

  return (
    <Modal
      onClose={closeChestModal}
      title={chest.open ? t('ui.chest.titleOpen') : t('ui.chest.titleClosed')}
      className="chest-modal"
      testId="chest-modal"
    >
      <div className="chest-grid" data-testid="chest-grid">
        {Array.from({ length: CHEST_SLOTS }, (_, index) => {
          const item = contents[index] ?? null;
          if (!item) {
            return <div key={index} className="chest-slot empty" data-testid="chest-slot-empty" />;
          }
          const def = lookup(item.key);
          if (!def) {
            return (
              <div key={index} className="chest-slot filled" data-testid="chest-slot">
                <span className="chest-slot-name">{item.key}</span>
              </div>
            );
          }
          const consumable = !!def.consumable;
          const hasVisual = !!itemArtUrl(def) || def.consumable === 'potion' || !!def.slot;
          return (
            <div
              key={item.id}
              className={`chest-slot filled rarity-${def.rarity.replace(/\s+/g, '-')}`}
              data-testid="chest-slot"
              data-key={def.key}
              title={
                def.key.startsWith(CUSTOM_ITEM_PREFIX)
                  ? itemDisplayDescription(def)
                  : `${itemDisplayName(def)}${consumable ? ` ×${itemQty(item)}` : ''}\n${itemDisplayDescription(def)}`
              }
            >
              <span className="chest-slot-visual">
                <ItemVisual def={def} className="chest-visual" />
              </span>
              {hasVisual && <span className="chest-slot-name">{itemDisplayName(def)}</span>}
              {consumable && <span className="inv-qty">{itemQty(item)}</span>}
              {isDm ? (
                <button
                  type="button"
                  className="chest-slot-action"
                  data-testid="chest-remove-item"
                  disabled={busy}
                  onClick={() => removeChestItem(item.id)}
                >
                  {t('ui.chest.removeItem')}
                </button>
              ) : (
                <button
                  type="button"
                  className="chest-slot-action"
                  data-testid="chest-take-item"
                  disabled={busy}
                  onClick={() => takeChestItem(item.id)}
                >
                  {t('ui.chest.take')}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {!isDm && (
        <div className="modal-actions">
          <button
            type="button"
            className="primary"
            data-testid="chest-take-all"
            disabled={busy || filled === 0}
            onClick={() => takeAllChestItems()}
          >
            {t('ui.chest.takeAll')}
          </button>
        </div>
      )}

      {isDm && (
        <>
          <div className="chest-dm-actions">
            <button
              type="button"
              data-testid="chest-modal-toggle"
              disabled={busy}
              onClick={() => toggleChest(chest.id)}
            >
              {chest.open ? t('ui.chest.close') : t('ui.chest.open')}
            </button>
            <button
              type="button"
              data-testid="chest-add-item"
              className={pickerOpen ? 'active' : ''}
              onClick={() => setPickerOpen((open) => !open)}
            >
              + {t('ui.chest.addItem')}
            </button>
          </div>
          {pickerOpen && (
            <div className="inventory-picker chest-picker" data-testid="chest-picker">
              <div className="inventory-picker-head">
                <span>{t('ui.chest.catalogTitle')}</span>
                <button type="button" className="inventory-picker-close" onClick={() => setPickerOpen(false)}>
                  {t('ui.common.cancel')}
                </button>
              </div>
              <div className="chest-picker-filters">
                <input
                  type="search"
                  className="inventory-picker-search"
                  data-testid="chest-search"
                  value={query}
                  aria-label={t('ui.chest.search')}
                  placeholder={t('ui.chest.search')}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <label className="chest-qty">
                  {t('ui.chest.qty')}
                  <input
                    type="number"
                    min={1}
                    max={MAX_ITEM_STACK}
                    data-testid="chest-qty-input"
                    value={qtyDraft}
                    onChange={(e) => setQtyDraft(e.target.value)}
                  />
                </label>
              </div>
              {catalog.length === 0 && <p className="hint">{t('ui.inventory.nothingFound')}</p>}
              {catalog.map((def) => (
                <button
                  key={def.key}
                  type="button"
                  className="inv-picker-option"
                  data-testid="chest-catalog-option"
                  data-key={def.key}
                  disabled={busy}
                  onClick={() => addSelected(def)}
                >
                  <span className="inv-picker-name">
                    {itemDisplayName(def)}
                    <em>
                      {def.consumable === 'grenade'
                        ? t('ui.inventory.kind.grenade')
                        : def.consumable
                          ? t('ui.inventory.kind.potion')
                          : t('ui.inventory.kind.equipment')}{' '}
                      · {t(RARITY_LABEL[def.rarity])}
                    </em>
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      <div className="modal-actions">
        <button type="button" onClick={closeChestModal}>
          {t('ui.common.close')}
        </button>
      </div>
    </Modal>
  );
}
