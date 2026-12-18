import {
  MAX_INVENTORY_ITEMS,
  MAX_ITEM_STACK,
  type BeltSlot,
  type InventoryItem,
  type ItemDef,
  type ItemSlot,
} from '../domain/items';
import { findItemDef, itemSlotCapacity } from '../rules/items';
import { newId } from './internal';

/** Опции нормализации листа/инвентаря: кастомные предметы комнаты (`CUSTOM:`). */
export interface InventoryNormalizeOptions {
  customItems?: readonly ItemDef[];
}

/** Нормализация инвентаря: известные ключи каталога (и кастомы комнаты), уникальные id, лимит, слоты, стопки и пояс. */
export function normalizeInventory(raw: unknown, opts: InventoryNormalizeOptions = {}): InventoryItem[] {
  if (!Array.isArray(raw)) return [];
  const out: InventoryItem[] = [];
  const seenIds = new Set<string>();
  const slotCounts: Partial<Record<ItemSlot, number>> = {};
  const usedBelt = new Set<BeltSlot>();
  const usedHands = new Set<'right' | 'left'>();
  for (const entry of raw) {
    if (out.length >= MAX_INVENTORY_ITEMS) break;
    if (!entry || typeof entry !== 'object') continue;
    const source = entry as {
      id?: unknown;
      key?: unknown;
      equipped?: unknown;
      qty?: unknown;
      beltSlot?: unknown;
      hand?: unknown;
    };
    const key = typeof source.key === 'string' ? source.key.trim() : '';
    const def = findItemDef(key, opts.customItems);
    if (!def) continue;
    const rawId = typeof source.id === 'string' && source.id.trim() ? source.id.trim().slice(0, 64) : newId();
    if (seenIds.has(rawId)) continue;
    seenIds.add(rawId);
    if (def.consumable) {
      const qtyRaw = Number(source.qty);
      const qty = Number.isFinite(qtyRaw)
        ? Math.min(MAX_ITEM_STACK, Math.max(1, Math.round(qtyRaw)))
        : 1;
      const beltRaw = source.beltSlot === 1 || source.beltSlot === 2 ? (source.beltSlot as BeltSlot) : undefined;
      const beltSlot = beltRaw && !usedBelt.has(beltRaw) ? beltRaw : undefined;
      if (beltSlot) usedBelt.add(beltSlot);
      out.push({ id: rawId, key: def.key, qty, ...(beltSlot ? { beltSlot } : {}) });
      continue;
    }
    const slot = def.slot;
    if (slot === 'held' || slot === 'shield') {
      if (source.equipped !== true) {
        out.push({ id: rawId, key: def.key });
        continue;
      }
      // Щит — только в левую руку; `held` — в указанную или первую свободную (правая, затем левая).
      const desired =
        slot === 'shield'
          ? 'left'
          : source.hand === 'left'
            ? 'left'
            : source.hand === 'right'
              ? 'right'
              : undefined;
      const order: ('right' | 'left')[] =
        slot === 'shield'
          ? ['left']
          : desired
            ? [desired, desired === 'right' ? 'left' : 'right']
            : ['right', 'left'];
      const hand = order.find((h) => !usedHands.has(h));
      if (!hand) {
        out.push({ id: rawId, key: def.key });
        continue;
      }
      usedHands.add(hand);
      out.push({ id: rawId, key: def.key, equipped: true, hand });
      continue;
    }
    const used = slot ? (slotCounts[slot] ?? 0) : 0;
    const equipped = !!slot && source.equipped === true && used < itemSlotCapacity(slot);
    if (equipped && slot) slotCounts[slot] = used + 1;
    out.push({ id: rawId, key: def.key, ...(equipped ? { equipped: true } : {}) });
  }
  return out;
}
