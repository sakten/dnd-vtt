import { MAX_INVENTORY_ITEMS, type InventoryItem, type ItemSlot } from '../domain/items';
import { itemByKey, itemSlotCapacity } from '../rules/items';
import { newId } from './internal';

/** Нормализация инвентаря: известные ключи каталога, уникальные id, лимит и вместимость слотов. */
export function normalizeInventory(raw: unknown): InventoryItem[] {
  if (!Array.isArray(raw)) return [];
  const out: InventoryItem[] = [];
  const seenIds = new Set<string>();
  const slotCounts: Partial<Record<ItemSlot, number>> = {};
  for (const entry of raw) {
    if (out.length >= MAX_INVENTORY_ITEMS) break;
    if (!entry || typeof entry !== 'object') continue;
    const source = entry as { id?: unknown; key?: unknown; equipped?: unknown };
    const key = typeof source.key === 'string' ? source.key.trim() : '';
    const def = itemByKey(key);
    if (!def) continue;
    const rawId = typeof source.id === 'string' && source.id.trim() ? source.id.trim().slice(0, 64) : newId();
    if (seenIds.has(rawId)) continue;
    seenIds.add(rawId);
    const used = slotCounts[def.slot] ?? 0;
    const equipped = source.equipped === true && used < itemSlotCapacity(def.slot);
    if (equipped) slotCounts[def.slot] = used + 1;
    out.push({ id: rawId, key: def.key, ...(equipped ? { equipped: true } : {}) });
  }
  return out;
}
