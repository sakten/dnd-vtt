import { useEffect, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  MAX_INVENTORY_ITEMS,
  MAX_ITEM_STACK,
  type AttackEntry,
  type BeltSlot,
  type InventoryItem,
  type ItemDef,
  type ItemRarity,
  type ItemSlot,
  type SheetHands,
} from 'shared/domain';
import {
  CUSTOM_ITEM_PREFIX,
  HANDS_SHIELD,
  ITEMS,
  findItemDef,
  handAttackOf,
  isTwoHandedAttack,
  itemQty,
  itemSlotCapacity,
} from 'shared/rules';
import { t, type MessageKey } from '../i18n';
import { customItemDisplayParts, itemDisplayDescription, itemDisplayName } from '../i18n/items';
import { newId } from '../lib/id';
import { itemArtUrl, potionLiquidColor } from '../lib/itemVisual';
import { useGameStore } from '../store/useGameStore';
import ItemGlyph from './ItemGlyph';
import Modal from './Modal';
import PotionGlyph from './PotionGlyph';

export interface GiveRecipient {
  id: string;
  name: string;
}

interface Props {
  inventory: InventoryItem[];
  onChange: (inventory: InventoryItem[]) => void;
  /** Онлайн-игроки с персонажем (кроме себя и DM) для контекстного меню «Отдать». */
  recipients?: GiveRecipient[];
  /** Отправить предмет на сервер; без колбэка меню передачи не показывается. */
  onGive?: (toPlayerId: string, itemId: string, qty: number) => void;
  /** Оружие в руках (для блокировки слотов рук двуручным/занятым хватом). */
  handContext?: { attacks?: AttackEntry[]; hands?: SheetHands };
  /** Просмотр чужого листа: контекстное меню предмета недоступно. */
  readOnly?: boolean;
}

type UiSlot =
  | 'head'
  | 'eyes'
  | 'neck'
  | 'cloak'
  | 'armor'
  | 'hands'
  | 'feet'
  | 'belt'
  | 'ring1'
  | 'ring2'
  | 'handRight'
  | 'handLeft'
  | 'trinket';

/** Подсказка-иконка пустого слота: приглушённый контур-иконка выбранного набора (`?v=4` — сброс immutable-кэша). */
const slotGhost = (name: string) => `/items/slots/icons/${name}.svg?v=4`;

const UI_SLOTS: { key: UiSlot; itemSlot: ItemSlot; label: MessageKey; ghost: string }[] = [
  { key: 'head', itemSlot: 'head', label: 'ui.inventory.slot.head', ghost: slotGhost('helm') },
  { key: 'eyes', itemSlot: 'eyes', label: 'ui.inventory.slot.eyes', ghost: slotGhost('goggles') },
  { key: 'neck', itemSlot: 'neck', label: 'ui.inventory.slot.neck', ghost: slotGhost('amulet') },
  { key: 'cloak', itemSlot: 'cloak', label: 'ui.inventory.slot.cloak', ghost: slotGhost('cloak') },
  { key: 'armor', itemSlot: 'armor', label: 'ui.inventory.slot.armor', ghost: slotGhost('armor') },
  { key: 'hands', itemSlot: 'hands', label: 'ui.inventory.slot.hands', ghost: slotGhost('gauntlet') },
  { key: 'belt', itemSlot: 'belt', label: 'ui.inventory.slot.belt', ghost: slotGhost('belt') },
  { key: 'trinket', itemSlot: 'trinket', label: 'ui.inventory.slot.trinket', ghost: slotGhost('trinket') },
  { key: 'ring1', itemSlot: 'ring', label: 'ui.inventory.slot.ring1', ghost: slotGhost('ring') },
  { key: 'ring2', itemSlot: 'ring', label: 'ui.inventory.slot.ring2', ghost: slotGhost('ring') },
  { key: 'handRight', itemSlot: 'held', label: 'ui.inventory.slot.handRight', ghost: slotGhost('wand') },
  { key: 'handLeft', itemSlot: 'held', label: 'ui.inventory.slot.handLeft', ghost: slotGhost('shield') },
  { key: 'feet', itemSlot: 'feet', label: 'ui.inventory.slot.feet', ghost: slotGhost('boot') },
];

type CatalogSlotFilter = 'all' | 'consumable' | ItemSlot;

const CATALOG_SLOT_FILTERS: { key: CatalogSlotFilter; labelKey: MessageKey }[] = [
  { key: 'all', labelKey: 'ui.inventory.filter.all' },
  { key: 'head', labelKey: 'ui.inventory.slot.head' },
  { key: 'eyes', labelKey: 'ui.inventory.slot.eyes' },
  { key: 'neck', labelKey: 'ui.inventory.slot.neck' },
  { key: 'cloak', labelKey: 'ui.inventory.slot.cloak' },
  { key: 'armor', labelKey: 'ui.inventory.slot.armor' },
  { key: 'shield', labelKey: 'ui.hands.shield' },
  { key: 'hands', labelKey: 'ui.inventory.slot.hands' },
  { key: 'feet', labelKey: 'ui.inventory.slot.feet' },
  { key: 'belt', labelKey: 'ui.inventory.slot.belt' },
  { key: 'ring', labelKey: 'ui.inventory.filter.ring' },
  { key: 'held', labelKey: 'ui.inventory.slot.held' },
  { key: 'trinket', labelKey: 'ui.inventory.slot.trinket' },
  { key: 'consumable', labelKey: 'ui.inventory.filter.consumable' },
];

const RARITY_LABEL: Record<ItemRarity, MessageKey> = {
  common: 'ui.inventory.rarity.common',
  uncommon: 'ui.inventory.rarity.uncommon',
  rare: 'ui.inventory.rarity.rare',
  'very rare': 'ui.inventory.rarity.very rare',
  legendary: 'ui.inventory.rarity.legendary',
  artifact: 'ui.inventory.rarity.artifact',
};

function stripSlotFlags(item: InventoryItem): InventoryItem {
  const { equipped: _eq, beltSlot: _belt, hand: _hand, ...rest } = item;
  return rest;
}

/** Раскладывает надетые предметы по окнам слотов (кольца — по порядку инвентаря). */
type ItemLookup = (key: string) => ItemDef | undefined;

function equippedBySlot(
  inventory: InventoryItem[],
  lookup: ItemLookup
): Partial<Record<UiSlot, InventoryItem>> {
  const out: Partial<Record<UiSlot, InventoryItem>> = {};
  let rings = 0;
  for (const item of inventory) {
    if (!item.equipped) continue;
    const def = lookup(item.key);
    if (!def || !def.slot || def.consumable) continue;
    if (def.slot === 'ring') {
      if (rings === 0) out.ring1 = item;
      else if (rings === 1) out.ring2 = item;
      rings += 1;
    } else if (def.slot === 'held') {
      out[item.hand === 'left' ? 'handLeft' : 'handRight'] = item;
    } else if (def.slot === 'shield') {
      out.handLeft = item;
    } else {
      out[def.slot as UiSlot] = item;
    }
  }
  return out;
}

function firstFreeBeltSlot(inventory: InventoryItem[]): BeltSlot | undefined {
  for (const slot of [1, 2] as const) {
    if (!inventory.some((item) => item.beltSlot === slot)) return slot;
  }
  return undefined;
}

/** Ставит кольцо в нужное окно (порядок надетых колец = порядок в инвентаре). */
function orderRing(
  items: InventoryItem[],
  chosenId: string,
  target: 0 | 1,
  lookup: ItemLookup
): InventoryItem[] {
  const chosen = items.find((item) => item.id === chosenId);
  if (!chosen) return items;
  const other = items.find(
    (item) => item.id !== chosenId && item.equipped && lookup(item.key)?.slot === 'ring'
  );
  if (!other) return items;
  const rest = items.filter((item) => item.id !== chosenId);
  const otherPos = rest.findIndex((item) => item.id === other.id);
  const out = [...rest];
  out.splice(target === 0 ? otherPos : otherPos + 1, 0, chosen);
  return out;
}

function ItemVisual({ def, className }: { def: ItemDef; className?: string }) {
  const art = itemArtUrl(def);
  if (art) return <img src={art} className={className} alt="" draggable={false} />;
  if (def.consumable === 'potion') {
    return <PotionGlyph className={className} color={potionLiquidColor(def)} />;
  }
  if (def.slot) return <ItemGlyph def={def} className={className} />;
  return null;
}

/** Инвентарь персонажа: слоты экипировки, 2 слота пояса под расходники и рюкзак. */
export default function InventoryPanel({
  inventory,
  onChange,
  recipients = [],
  onGive,
  handContext,
  readOnly = false,
}: Props) {
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogSlot, setCatalogSlot] = useState<CatalogSlotFilter>('all');
  const [dragId, setDragId] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ itemId: string; x: number; y: number } | null>(null);
  const [giveDialog, setGiveDialog] = useState<{
    itemId: string;
    toId: string;
    toName: string;
    max: number;
    amount: number;
  } | null>(null);
  const customItems = useGameStore((s) => s.customItems);
  const lookup: ItemLookup = (key) => findItemDef(key, customItems);
  const equipped = equippedBySlot(inventory, lookup);
  const backpack = inventory.filter((item) => !item.equipped && !item.beltSlot);
  // Рука занята оружием (или двуручное в правой занимает обе) — предметы в неё не кладутся.
  const rightTwoHanded = isTwoHandedAttack(handAttackOf(handContext?.attacks, handContext?.hands, 'right'));
  const rightWeapon = !!handContext?.hands?.right && handContext.hands.right !== HANDS_SHIELD;
  const leftWeapon = !!handContext?.hands?.left && handContext.hands.left !== HANDS_SHIELD;
  const handBlocked = {
    right: rightWeapon || rightTwoHanded,
    left: leftWeapon || rightTwoHanded,
  };
  const menuItem = menu ? inventory.find((item) => item.id === menu.itemId) : undefined;
  const menuDef = menuItem ? lookup(menuItem.key) : undefined;
  const menuInBackpack = !!menuItem && !menuItem.equipped && !menuItem.beltSlot;
  const menuEquippable = !!menuDef && (!!menuDef.consumable || !!menuDef.slot);
  const giveItemEntry = giveDialog ? inventory.find((item) => item.id === giveDialog.itemId) : undefined;
  const giveDef = giveItemEntry ? lookup(giveItemEntry.key) : undefined;

  useEffect(() => {
    if (!menu) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target;
      if (target instanceof Element && target.closest('.inventory-context-menu')) return;
      setMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.stopImmediatePropagation();
      setMenu(null);
    };
    const onMouseMove = (e: MouseEvent) => {
      const target = e.target;
      if (target instanceof Element && target.closest('.inventory-context-menu')) return;
      setMenu(null);
    };
    const close = () => setMenu(null);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mousemove', onMouseMove);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [menu]);

  const openContextMenu = (e: ReactMouseEvent<HTMLElement>, itemId: string) => {
    if (readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    const x = Math.max(4, Math.min(e.clientX, window.innerWidth - 240));
    const y = Math.max(4, Math.min(e.clientY, window.innerHeight - 220));
    setMenu({ itemId, x, y });
  };

  const removeItem = (itemId: string) => {
    onChange(inventory.filter((entry) => entry.id !== itemId));
  };

  const chooseRecipient = (item: InventoryItem, target: GiveRecipient) => {
    if (!onGive) return;
    setMenu(null);
    const def = lookup(item.key);
    const max = def?.consumable ? itemQty(item) : 1;
    if (max <= 1) {
      onGive(target.id, item.id, 1);
      return;
    }
    setGiveDialog({ itemId: item.id, toId: target.id, toName: target.name, max, amount: 1 });
  };

  const toggleCatalog = () => {
    setCatalogOpen((open) => !open);
    setCatalogQuery('');
    setCatalogSlot('all');
  };

  const catalogQueryNorm = catalogQuery.trim().toLowerCase();
  const catalogItems = [...ITEMS, ...customItems].filter((def) => {
    if (catalogSlot === 'consumable') {
      if (!def.consumable) return false;
    } else if (catalogSlot !== 'all') {
      if (def.slot !== catalogSlot) return false;
    }
    if (!catalogQueryNorm) return true;
    const hay = `${itemDisplayName(def)} ${def.name} ${itemDisplayDescription(def)} ${def.key}`.toLowerCase();
    return catalogQueryNorm.split(/\s+/).every((token) => hay.includes(token));
  });

  const updateItem = (id: string, patch: Partial<InventoryItem>) => {
    onChange(inventory.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const sendToBackpack = (id: string) => {
    const item = inventory.find((entry) => entry.id === id);
    if (!item) return;
    onChange(inventory.map((entry) => (entry.id === id ? stripSlotFlags(entry) : entry)));
  };

  const assignBelt = (itemId: string, targetSlot?: BeltSlot) => {
    const item = inventory.find((entry) => entry.id === itemId);
    const def = item ? lookup(item.key) : undefined;
    if (!item || !def?.consumable) return;
    const slot = targetSlot ?? (item.beltSlot || firstFreeBeltSlot(inventory));
    if (!slot) return;
    onChange(
      inventory.map((entry) => {
        if (entry.id === itemId) return { ...stripSlotFlags(entry), beltSlot: slot };
        if (entry.beltSlot === slot) return stripSlotFlags(entry);
        return entry;
      })
    );
  };

  const equipItem = (itemId: string, targetSlot?: UiSlot) => {
    const item = inventory.find((entry) => entry.id === itemId);
    const def = item ? lookup(item.key) : undefined;
    if (!item || !def) return;
    if (def.consumable) {
      if (targetSlot) return;
      assignBelt(itemId);
      return;
    }
    if (!def.slot) return;
    const handOfSlot = (slot: UiSlot): 'right' | 'left' | undefined =>
      slot === 'handLeft' ? 'left' : slot === 'handRight' ? 'right' : undefined;
    const canUseHand = (hand: 'right' | 'left') => {
      if (def.slot !== 'held' && def.slot !== 'shield') return false;
      if (def.slot === 'shield' && hand !== 'left') return false;
      return !handBlocked[hand];
    };
    if (!targetSlot) {
      if (def.slot === 'ring') {
        const rings = inventory.filter(
          (entry) => entry.equipped && lookup(entry.key)?.slot === 'ring'
        );
        if (rings.length < itemSlotCapacity('ring')) {
          let next = inventory.map((entry) =>
            entry.id === itemId ? { ...stripSlotFlags(entry), equipped: true } : entry
          );
          if (rings.length > 0) next = orderRing(next, itemId, 1, lookup);
          onChange(next);
        } else {
          equipItem(itemId, 'ring1');
        }
        return;
      }
      if (def.slot === 'held' || def.slot === 'shield') {
        const order: ('right' | 'left')[] = def.slot === 'shield' ? ['left'] : ['right', 'left'];
        const current = equippedBySlot(inventory, lookup);
        const free = order.find(
          (hand) =>
            canUseHand(hand) && !current[hand === 'left' ? 'handLeft' : 'handRight']
        );
        // Обе руки заняты предметами — заменяем предмет в первой доступной руке.
        const hand = free ?? order.find((candidate) => canUseHand(candidate));
        if (hand) equipItem(itemId, hand === 'left' ? 'handLeft' : 'handRight');
        return;
      }
      equipItem(itemId, def.slot as UiSlot);
      return;
    }
    const targetHand = handOfSlot(targetSlot);
    if (targetHand) {
      if (!canUseHand(targetHand)) return;
      const occupant = equippedBySlot(inventory, lookup)[targetSlot];
      const stripped = inventory.map((entry) => {
        if (entry.id === itemId) return stripSlotFlags(entry);
        if (occupant && entry.id === occupant.id) return stripSlotFlags(entry);
        return entry;
      });
      onChange(
        stripped.map((entry) =>
          entry.id === itemId ? { ...entry, equipped: true, hand: targetHand } : entry
        )
      );
      return;
    }
    const targetDefSlot = UI_SLOTS.find((slot) => slot.key === targetSlot)?.itemSlot;
    if (targetDefSlot !== def.slot) return;

    const stripped = inventory.map((entry) => {
      if (entry.id === itemId) return stripSlotFlags(entry);
      if (!entry.equipped) return entry;
      const entryDef = lookup(entry.key);
      if (!entryDef?.slot || entryDef.slot !== def.slot) return entry;
      if (def.slot === 'ring') {
        const current = equippedBySlot(inventory, lookup);
        const occupant = targetSlot === 'ring1' ? current.ring1 : current.ring2;
        return occupant?.id === entry.id ? stripSlotFlags(entry) : entry;
      }
      return stripSlotFlags(entry);
    });
    let next = stripped.map((entry) =>
      entry.id === itemId ? { ...entry, equipped: true } : entry
    );
    if (def.slot === 'ring') {
      next = orderRing(next, itemId, targetSlot === 'ring2' ? 1 : 0, lookup);
    }
    onChange(next);
  };

  /** Можно ли бросить перетаскиваемый предмет в цель (подсветка и приём drop только для валидных). */
  const canDropTo = (itemId: string, target: string): boolean => {
    const item = inventory.find((entry) => entry.id === itemId);
    const def = item ? lookup(item.key) : undefined;
    if (!item || !def) return false;
    if (target === 'backpack') return !!item.equipped || !!item.beltSlot;
    if (target === 'belt1' || target === 'belt2') {
      if (!def.consumable) return false;
      return item.beltSlot !== (target === 'belt1' ? 1 : 2);
    }
    if (target === 'handRight' || target === 'handLeft') {
      const hand = target === 'handRight' ? 'right' : 'left';
      if (def.slot !== 'held' && def.slot !== 'shield') return false;
      if (def.slot === 'shield' && hand !== 'left') return false;
      if (handBlocked[hand]) return false;
      if (item.equipped) return equippedBySlot(inventory, lookup)[target as UiSlot]?.id !== item.id;
      return true;
    }
    const slotDef = UI_SLOTS.find((slot) => slot.key === target)?.itemSlot;
    if (!slotDef || slotDef !== def.slot || def.consumable) return false;
    if (item.equipped) return equippedBySlot(inventory, lookup)[target as UiSlot]?.id !== item.id;
    return true;
  };

  const moveItemTo = (itemId: string, target: string) => {
    setOverKey(null);
    setDragId(null);
    if (target === 'backpack') {
      sendToBackpack(itemId);
      return;
    }
    if (target === 'belt1' || target === 'belt2') {
      assignBelt(itemId, target === 'belt1' ? 1 : 2);
      return;
    }
    equipItem(itemId, target as UiSlot);
  };

  const handleDragStart = (e: DragEvent, itemId: string) => {
    setDragId(itemId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', itemId);
  };

  const handleDragEnd = () => {
    setDragId(null);
    setOverKey(null);
  };

  const dropProps = (target: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!dragId || !canDropTo(dragId, target)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (overKey !== target) setOverKey(target);
    },
    onDragLeave: () => {
      if (overKey === target) setOverKey(null);
    },
    onDrop: (e: DragEvent) => {
      const itemId = dragId || e.dataTransfer.getData('text/plain');
      if (!itemId || !canDropTo(itemId, target)) return;
      e.preventDefault();
      moveItemTo(itemId, target);
    },
  });

  const addFromCatalog = (def: ItemDef) => {
    if (def.consumable) {
      const existing = inventory.find((item) => item.key === def.key);
      if (existing) {
        updateItem(existing.id, { qty: Math.min(MAX_ITEM_STACK, itemQty(existing) + 1) });
      } else if (inventory.length < MAX_INVENTORY_ITEMS) {
        onChange([...inventory, { id: newId(), key: def.key, qty: 1 }]);
      }
    } else if (inventory.length < MAX_INVENTORY_ITEMS) {
      onChange([...inventory, { id: newId(), key: def.key }]);
    }
    setCatalogOpen(false);
  };

  const changeQty = (item: InventoryItem, delta: number) => {
    const next = itemQty(item) + delta;
    if (next <= 0) {
      removeItem(item.id);
      return;
    }
    updateItem(item.id, { qty: Math.min(MAX_ITEM_STACK, next) });
  };

  return (
    <div className="inventory-panel" data-testid="inventory-panel">
      <div className="inventory-doll">
        {UI_SLOTS.map((slot) => {
          const item = equipped[slot.key];
          const def = item ? lookup(item.key) : undefined;
          const label = t(slot.label);
          const hasVisual = !!def?.consumable || !!def?.slot || (def ? itemArtUrl(def) !== undefined : false);
          const canDrop = !!dragId && canDropTo(dragId, slot.key);
          return (
            <button
              key={slot.key}
              type="button"
              className={`inv-slot inv-slot-${slot.key}${item ? ' filled' : ''}${
                canDrop ? ' drop-valid' : ''
              }${overKey === slot.key ? ' drop-target' : ''}`}
              data-testid={`inventory-slot-${slot.key}`}
              data-slot={slot.key}
              aria-label={def ? `${label}: ${itemDisplayName(def)}` : label}
              title={
                def
                  ? def.key.startsWith(CUSTOM_ITEM_PREFIX)
                    ? itemDisplayDescription(def)
                    : `${itemDisplayName(def)}\n${itemDisplayDescription(def)}`
                  : label
              }
              draggable={!!item}
              onDragStart={(e) => item && handleDragStart(e, item.id)}
              onDragEnd={handleDragEnd}
              onClick={() => {
                if (item) sendToBackpack(item.id);
              }}
              onContextMenu={(e) => {
                if (item) openContextMenu(e, item.id);
              }}
              {...dropProps(slot.key)}
            >
              <span className="inv-slot-box">
                {def && item ? (
                  hasVisual ? (
                    <ItemVisual def={def} className="inv-visual" />
                  ) : (
                    itemDisplayName(def)
                  )
                ) : (
                  <img
                    src={slot.ghost}
                    className="inv-slot-ghost"
                    alt=""
                    draggable={false}
                    data-testid={`inventory-slot-ghost-${slot.key}`}
                  />
                )}
              </span>
              <span className="inv-slot-label">{label}</span>
            </button>
          );
        })}
      </div>

      <div className="inventory-belt" data-testid="inventory-belt">
        <span className="inventory-section-title">{t('ui.inventory.beltQuick')}</span>
        <div className="inventory-belt-slots">
          {([1, 2] as const).map((slot) => {
            const item = inventory.find((entry) => entry.beltSlot === slot);
            const def = item ? lookup(item.key) : undefined;
            const target = `belt${slot}`;
            const label = t('ui.inventory.beltSlot', { n: slot });
            const canDrop = !!dragId && canDropTo(dragId, target);
            return (
              <button
                key={slot}
                type="button"
                className={`inv-slot inv-belt-slot${item ? ' filled' : ''}${
                  canDrop ? ' drop-valid' : ''
                }${overKey === target ? ' drop-target' : ''}`}
                data-testid={`inventory-belt-${slot}`}
                aria-label={def ? `${label}: ${itemDisplayName(def)}` : label}
                title={
                  def
                    ? `${itemDisplayName(def)} ×${itemQty(item!)}`
                    : t('ui.inventory.beltEmptyHint')
                }
                draggable={!!item}
                onDragStart={(e) => item && handleDragStart(e, item.id)}
                onDragEnd={handleDragEnd}
                onClick={() => {
                  if (item) sendToBackpack(item.id);
                }}
                onContextMenu={(e) => {
                  if (item) openContextMenu(e, item.id);
                }}
                {...dropProps(target)}
              >
                <span className="inv-slot-box inv-belt-box">
                  {def && item ? (
                    <ItemVisual def={def} className="inv-visual" />
                  ) : (
                    '+'
                  )}
                  {def && item && <span className="inv-qty">{itemQty(item)}</span>}
                </span>
                <span className="inv-slot-label">{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <section
        className={`inventory-backpack${
          dragId && canDropTo(dragId, 'backpack') ? ' drop-valid' : ''
        }${overKey === 'backpack' ? ' drop-target' : ''}`}
        data-testid="inventory-backpack"
        {...dropProps('backpack')}
      >
        <div className="inventory-section-head">
          <span className="inventory-section-title">{t('ui.inventory.backpack')}</span>
          <button
            type="button"
            className="inventory-add"
            data-testid="inventory-add"
            onClick={toggleCatalog}
          >
            + {t('ui.inventory.addItem')}
          </button>
        </div>
        {backpack.length === 0 ? (
          <p className="hint" data-testid="inventory-backpack-empty">
            {t('ui.inventory.empty')}
          </p>
        ) : (
          <div className="inventory-backpack-grid">
            {backpack.map((item) => {
              const def = lookup(item.key);
              if (!def) return null;
              const art = itemArtUrl(def);
              const consumable = !!def.consumable;
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  draggable
                  className={`inv-cell${consumable ? ' consumable' : ''} rarity-${def.rarity.replace(/\s+/g, '-')}`}
                  data-testid="inventory-item"
                  data-id={item.id}
                  data-key={def.key}
                  aria-label={`${itemDisplayName(def)}${consumable ? ` ×${itemQty(item)}` : ''}`}
                  title={
                    def.key.startsWith(CUSTOM_ITEM_PREFIX)
                      ? itemDisplayDescription(def)
                      : `${itemDisplayName(def)}${consumable ? ` ×${itemQty(item)}` : ''}\n${itemDisplayDescription(def)}`
                  }
                  onDragStart={(e) => handleDragStart(e, item.id)}
                  onDragEnd={handleDragEnd}
                  onContextMenu={(e) => openContextMenu(e, item.id)}
                  onClick={() => (consumable ? assignBelt(item.id) : equipItem(item.id))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (consumable) assignBelt(item.id);
                      else equipItem(item.id);
                    }
                  }}
                >
                  <span className="inv-cell-visual">
                    {art ? (
                      <img src={art} className="inv-visual" alt="" draggable={false} />
                    ) : def.consumable === 'potion' ? (
                      <PotionGlyph className="inv-visual" color={potionLiquidColor(def)} />
                    ) : def.slot ? (
                      <ItemGlyph def={def} className="inv-visual" />
                    ) : (
                      <span className="inv-cell-name">{itemDisplayName(def)}</span>
                    )}
                  </span>
                  {consumable && <span className="inv-qty">{itemQty(item)}</span>}
                  {consumable && (
                    <span className="inv-cell-controls">
                      <button
                        type="button"
                        data-testid="inventory-dec"
                        aria-label={t('ui.inventory.dec')}
                        onClick={(e) => {
                          e.stopPropagation();
                          changeQty(item, -1);
                        }}
                      >
                        −
                      </button>
                      <button
                        type="button"
                        data-testid="inventory-inc"
                        aria-label={t('ui.inventory.inc')}
                        onClick={(e) => {
                          e.stopPropagation();
                          changeQty(item, 1);
                        }}
                      >
                        +
                      </button>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {catalogOpen && (
          <div className="inventory-picker" data-testid="inventory-picker">
            <div className="inventory-picker-head">
              <span>{t('ui.inventory.catalogTitle')}</span>
              <button type="button" className="inventory-picker-close" onClick={() => setCatalogOpen(false)}>
                {t('ui.common.cancel')}
              </button>
            </div>
            <div className="inventory-picker-filters">
              <input
                type="search"
                className="inventory-picker-search"
                data-testid="inventory-search"
                value={catalogQuery}
                aria-label={t('ui.inventory.searchPlaceholder')}
                placeholder={t('ui.inventory.searchPlaceholder')}
                onChange={(e) => setCatalogQuery(e.target.value)}
              />
              <select
                className="inventory-picker-filter"
                data-testid="inventory-slot-filter"
                aria-label={t('ui.inventory.filterLabel')}
                value={catalogSlot}
                onChange={(e) => setCatalogSlot(e.target.value as CatalogSlotFilter)}
              >
                {CATALOG_SLOT_FILTERS.map((slot) => (
                  <option key={slot.key} value={slot.key}>
                    {t(slot.labelKey)}
                  </option>
                ))}
              </select>
            </div>
            {catalogItems.length === 0 && (
              <p className="hint" data-testid="inventory-catalog-empty">
                {t('ui.inventory.nothingFound')}
              </p>
            )}
            {catalogItems.map((def) => {
              const itemParts = customItemDisplayParts(def, {
                omitHeaderName: def.key.startsWith(CUSTOM_ITEM_PREFIX),
              });
              return (
                <button
                  key={def.key}
                  type="button"
                  className="inv-picker-option"
                  data-testid="inventory-catalog-option"
                  data-key={def.key}
                  onClick={() => addFromCatalog(def)}
                >
                  <span className="inv-picker-name">
                    {itemDisplayName(def)}
                    <em>
                      {def.consumable === 'grenade'
                        ? t('ui.inventory.kind.grenade')
                        : def.consumable
                          ? t('ui.inventory.kind.potion')
                          : t('ui.inventory.kind.equipment')}{' '}
                      · {def.standard ? t('ui.inventory.kind.standard') : t(RARITY_LABEL[def.rarity])}
                    </em>
                  </span>
                  {itemParts ? (
                    <span className="inv-picker-desc potion-desc">
                      {itemParts.dm && <span className="potion-desc-dm">{itemParts.dm}</span>}
                      <span className="potion-desc-header">
                        {itemParts.header.map((line) => (
                          <span key={line}>{line}</span>
                        ))}
                      </span>
                      <span className="potion-desc-body">
                        {itemParts.body.map((line, index) => (
                          <span key={index}>{line}</span>
                        ))}
                      </span>
                    </span>
                  ) : (
                    <span className="inv-picker-desc">
                      {itemDisplayDescription(def, { omitHeaderName: def.key.startsWith(CUSTOM_ITEM_PREFIX) })}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {menu &&
        menuItem &&
        createPortal(
          <div
            className="inventory-context-menu"
            role="menu"
            data-testid="inventory-context-menu"
            style={{ left: menu.x, top: menu.y }}
            onMouseDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          >
            {menuInBackpack && menuEquippable && (
              <button
                type="button"
                role="menuitem"
                className="inventory-context-option"
                data-testid="inventory-equip-option"
                onClick={() => {
                  setMenu(null);
                  equipItem(menuItem.id);
                }}
              >
                {t('ui.inventory.equip')}
              </button>
            )}
            {!menuInBackpack && (
              <button
                type="button"
                role="menuitem"
                className="inventory-context-option"
                data-testid="inventory-unequip-option"
                onClick={() => {
                  setMenu(null);
                  sendToBackpack(menuItem.id);
                }}
              >
                {t('ui.inventory.unequip')}
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className="inventory-context-option danger"
              data-testid="inventory-delete-option"
              onClick={() => {
                setMenu(null);
                removeItem(menuItem.id);
              }}
            >
              {t('ui.common.delete')}
            </button>
            {onGive && menuInBackpack && (
              <>
                <div className="inventory-context-sep" />
                {recipients.length === 0 ? (
                  <div className="inventory-context-empty">{t('ui.inventory.giveNoRecipients')}</div>
                ) : (
                  recipients.map((target) => (
                    <button
                      key={target.id}
                      type="button"
                      role="menuitem"
                      className="inventory-context-option"
                      data-testid="inventory-give-option"
                      data-player-id={target.id}
                      onClick={() => chooseRecipient(menuItem, target)}
                    >
                      {t('ui.inventory.giveTo', { name: target.name })}
                    </button>
                  ))
                )}
              </>
            )}
          </div>,
          document.body
        )}

      {giveDialog && giveItemEntry && giveDef && (
        <Modal
          onClose={() => setGiveDialog(null)}
          title={t('ui.inventory.giveTitle')}
          testId="inventory-give-modal"
        >
          <p className="confirm-text">
            {t('ui.inventory.giveDialog', {
              item: itemDisplayName(giveDef),
              to: giveDialog.toName,
            })}
          </p>
          <label className="inventory-give-qty">
            <span>{t('ui.inventory.giveQty', { amount: giveDialog.amount, max: giveDialog.max })}</span>
            <input
              type="range"
              min={1}
              max={giveDialog.max}
              step={1}
              value={giveDialog.amount}
              data-testid="inventory-give-slider"
              aria-label={t('ui.inventory.giveQty', { amount: giveDialog.amount, max: giveDialog.max })}
              onChange={(e) =>
                setGiveDialog((current) =>
                  current ? { ...current, amount: Math.max(1, Math.min(current.max, Number(e.target.value))) } : current
                )
              }
            />
          </label>
          <div className="modal-actions spread">
            <button type="button" onClick={() => setGiveDialog(null)}>
              {t('ui.common.cancel')}
            </button>
            <button
              type="button"
              className="primary"
              data-testid="inventory-give-confirm"
              onClick={() => {
                onGive?.(giveDialog.toId, giveDialog.itemId, giveDialog.amount);
                setGiveDialog(null);
              }}
            >
              {t('ui.inventory.giveConfirm')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
