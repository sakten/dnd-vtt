import {
  CHEST_SLOTS,
  MAX_INVENTORY_ITEMS,
  MAX_ITEM_STACK,
  type Chest,
  type ChestContents,
  type ChestSlotItem,
  type InventoryItem,
  type ItemDef,
  type Token,
} from '../domain';
import { newId } from '../normalize/internal';
import { findItemDef, itemQty } from './items';

/** Пустой инвентарь сундука (4×4 ячейки). */
export function emptyChestContents(): ChestContents {
  return Array.from({ length: CHEST_SLOTS }, () => null);
}

/** Нормализация содержимого сундука: известные ключи (каталог + кастомы), уникальные id, стопки и лимит ячеек. */
export function normalizeChestContents(
  raw: unknown,
  customItems?: readonly ItemDef[] | null
): ChestContents {
  const out = emptyChestContents();
  if (!Array.isArray(raw)) return out;
  const seen = new Set<string>();
  for (let i = 0; i < Math.min(CHEST_SLOTS, raw.length); i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as { id?: unknown; key?: unknown; qty?: unknown };
    const key = typeof rec.key === 'string' ? rec.key.trim() : '';
    const def = findItemDef(key, customItems);
    if (!def) continue;
    let id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 64) : newId();
    while (seen.has(id)) id = newId();
    seen.add(id);
    if (def.consumable) {
      const q = Number(rec.qty);
      const qty = Number.isFinite(q) ? Math.min(MAX_ITEM_STACK, Math.max(1, Math.round(q))) : 1;
      out[i] = { id, key: def.key, qty };
    } else {
      out[i] = { id, key: def.key };
    }
  }
  return out;
}

/**
 * Добавить предмет в сундук: расходники складываются в стопки (до `MAX_ITEM_STACK`),
 * остальные занимают по ячейке. Возвращает новый массив или `null`, если не хватило места.
 */
export function addItemToChestContents(
  contents: ChestContents,
  def: ItemDef,
  qtyRaw = 1
): ChestContents | null {
  const out = contents.map((entry) => (entry ? { ...entry } : null));
  if (def.consumable) {
    const q = Number(qtyRaw);
    let remaining = Number.isFinite(q) ? Math.min(MAX_ITEM_STACK, Math.max(1, Math.round(q))) : 1;
    let stackSpace = 0;
    for (const slot of out) {
      if (slot && slot.key === def.key) stackSpace += MAX_ITEM_STACK - itemQty(slot);
    }
    const empty = out.filter((slot) => !slot).length;
    if (remaining > stackSpace + empty * MAX_ITEM_STACK) return null;
    for (const slot of out) {
      if (remaining <= 0) break;
      if (!slot || slot.key !== def.key) continue;
      const cur = itemQty(slot);
      const add = Math.min(MAX_ITEM_STACK - cur, remaining);
      if (add > 0) {
        slot.qty = cur + add;
        remaining -= add;
      }
    }
    for (let i = 0; i < out.length && remaining > 0; i++) {
      if (out[i]) continue;
      const add = Math.min(MAX_ITEM_STACK, remaining);
      out[i] = { id: newId(), key: def.key, qty: add };
      remaining -= add;
    }
    return out;
  }
  if (out.every((slot) => slot !== null)) return null;
  const index = out.findIndex((slot) => slot === null);
  out[index] = { id: newId(), key: def.key };
  return out;
}

/**
 * Положить стопку из сундука в инвентарь персонажа: расходники сливаются с
 * существующими стопками того же ключа (до `MAX_ITEM_STACK`), при нехватке
 * места возвращается `null` (операция атомарная).
 */
export function addChestStackToInventory(
  inventory: readonly InventoryItem[],
  stack: Pick<ChestSlotItem, 'key' | 'qty'>,
  def?: ItemDef
): InventoryItem[] | null {
  const itemDef = def ?? findItemDef(stack.key);
  if (!itemDef) return null;
  const out = inventory.map((entry) => ({ ...entry }));
  if (itemDef.consumable) {
    let remaining = itemQty(stack);
    for (const item of out) {
      if (remaining <= 0) break;
      if (item.key !== itemDef.key) continue;
      const cur = itemQty(item);
      const add = Math.min(MAX_ITEM_STACK - cur, remaining);
      if (add > 0) {
        item.qty = cur + add;
        remaining -= add;
      }
    }
    while (remaining > 0) {
      if (out.length >= MAX_INVENTORY_ITEMS) return null;
      const add = Math.min(MAX_ITEM_STACK, remaining);
      out.push({ id: newId(), key: itemDef.key, qty: add });
      remaining -= add;
    }
    return out;
  }
  if (out.length >= MAX_INVENTORY_ITEMS) return null;
  out.push({ id: newId(), key: itemDef.key });
  return out;
}

/** Забрать из сундука одну стопку или всё: атомарно переносит в инвентарь при наличии места. */
export function takeFromChestContents(
  contents: ChestContents,
  inventory: readonly InventoryItem[],
  opts: { itemId?: string; all?: boolean; customItems?: readonly ItemDef[] | null }
): { contents: ChestContents; inventory: InventoryItem[] } | null {
  const nextContents = contents.map((entry) => (entry ? { ...entry } : null));
  let nextInventory = inventory.map((entry) => ({ ...entry }));
  const indices: number[] = [];
  if (opts.all) {
    for (let i = 0; i < nextContents.length; i++) if (nextContents[i]) indices.push(i);
  } else {
    const index = nextContents.findIndex((entry) => entry?.id === opts.itemId);
    if (index < 0) return null;
    indices.push(index);
  }
  for (const i of indices) {
    const stack = nextContents[i]!;
    const def = findItemDef(stack.key, opts.customItems);
    const updated = addChestStackToInventory(nextInventory, stack, def);
    if (!updated) return null;
    nextInventory = updated;
    nextContents[i] = null;
  }
  return { contents: nextContents, inventory: nextInventory };
}

/**
 * Игрок дотягивается до сундука с соседней клетки: расстояние от сундука (центр
 * его клетки) до подошвы токена не больше клетки (8 соседних клеток для 1×1).
 */
export function inChestReach(
  token: Pick<Token, 'x' | 'y' | 'w' | 'h'>,
  chest: Pick<Chest, 'x' | 'y'>,
  cellPx: number
): boolean {
  const left = token.x - token.w / 2;
  const right = token.x + token.w / 2;
  const top = token.y - token.h / 2;
  const bottom = token.y + token.h / 2;
  const dx = chest.x < left ? left - chest.x : chest.x > right ? chest.x - right : 0;
  const dy = chest.y < top ? top - chest.y : chest.y > bottom ? chest.y - bottom : 0;
  return Math.hypot(dx, dy) <= cellPx + 1e-6;
}
