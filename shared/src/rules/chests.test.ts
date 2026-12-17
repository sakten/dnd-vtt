import { describe, expect, it } from 'vitest';
import { MAX_INVENTORY_ITEMS, MAX_ITEM_STACK, type InventoryItem } from '../domain';
import { normalizeChests } from '../normalize/scene';
import {
  addChestStackToInventory,
  addItemToChestContents,
  emptyChestContents,
  inChestReach,
  normalizeChestContents,
  takeFromChestContents,
} from './chests';
import { ITEMS } from './items';

const potion = ITEMS.find((item) => item.consumable === 'potion')!;
const gear = ITEMS.find((item) => !item.consumable)!;

describe('chest contents', () => {
  it('normalizeChestContents оставляет 4×4 ячеек, известные ключи, стопки и уникальные id', () => {
    const raw = [
      { id: 'a', key: potion.key, qty: 5000 },
      { id: 'a', key: potion.key, qty: 2 }, // дубль id → новый id
      { id: 'b', key: gear.key, qty: 7 },
      { id: 'c', key: 'UNKNOWN:Item', qty: 1 },
      null,
      ...Array.from({ length: 20 }, (_, i) => ({ id: `x${i}`, key: gear.key })),
    ];
    const contents = normalizeChestContents(raw);
    expect(contents).toHaveLength(16);
    expect(contents[0]).toMatchObject({ key: potion.key, qty: MAX_ITEM_STACK });
    expect(contents[1]).toMatchObject({ key: potion.key, qty: 2 });
    expect(contents[1]!.id).not.toBe(contents[0]!.id);
    expect(contents[2]).toEqual({ id: 'b', key: gear.key });
    expect(contents[3]).toBeNull();
    expect(contents[4]).toBeNull();
    expect(contents.slice(5).every((slot) => slot && slot.key === gear.key)).toBe(true);
  });

  it('расходники складываются в стопки, остальные занимают ячейки; за 16 не-расходников — null', () => {
    let contents = emptyChestContents();
    contents = addItemToChestContents(contents, potion, 2)!;
    contents = addItemToChestContents(contents, potion, 3)!;
    expect(contents[0]).toMatchObject({ key: potion.key, qty: 5 });
    contents = addItemToChestContents(contents, gear, 1)!;
    expect(contents[1]).toMatchObject({ key: gear.key });
    for (let i = 2; i < 16; i++) contents = addItemToChestContents(contents, gear, 1)!;
    expect(contents.every((slot) => slot !== null)).toBe(true);
    expect(addItemToChestContents(contents, gear, 1)).toBeNull();
    // В стопку расходника место ещё есть, даже когда все ячейки заняты.
    if (potion.key !== gear.key) {
      contents = addItemToChestContents(contents, potion, 1)!;
      expect(contents[0]).toMatchObject({ qty: 6 });
    }
  });

  it('addChestStackToInventory сливает стопки, не ставя экипировку, и упирается в лимит 100', () => {
    const inventory: InventoryItem[] = [{ id: 'p1', key: potion.key, qty: 2, beltSlot: 1 }];
    const merged = addChestStackToInventory(inventory, { key: potion.key, qty: 3 }, potion)!;
    expect(merged[0]).toMatchObject({ id: 'p1', qty: 5, beltSlot: 1 });
    const added = addChestStackToInventory(merged, { key: gear.key }, gear)!;
    expect(added.at(-1)).toMatchObject({ key: gear.key });
    expect(added.at(-1)).not.toHaveProperty('equipped');

    const full: InventoryItem[] = Array.from({ length: MAX_INVENTORY_ITEMS }, (_, i) => ({
      id: `i${i}`,
      key: gear.key,
    }));
    expect(addChestStackToInventory(full, { key: gear.key }, gear)).toBeNull();
  });

  it('takeFromChestContents атомарно переносит стопку/всё и не портит сундук при нехватке места', () => {
    let contents = emptyChestContents();
    contents = addItemToChestContents(contents, potion, 4)!;
    contents = addItemToChestContents(contents, gear, 1)!;
    const taken = takeFromChestContents(contents, [], { all: true })!;
    expect(taken.contents.every((slot) => slot === null)).toBe(true);
    expect(taken.inventory).toHaveLength(2);

    const full: InventoryItem[] = Array.from({ length: MAX_INVENTORY_ITEMS }, (_, i) => ({
      id: `i${i}`,
      key: gear.key,
    }));
    expect(takeFromChestContents(contents, full, { all: true })).toBeNull();
    expect(contents[0]).toMatchObject({ qty: 4 });
    expect(contents[1]).toMatchObject({ key: gear.key });
  });

  it('inChestReach: соседние клетки (включая диагональ) доступны, две клетки — нет', () => {
    const chest = { x: 75, y: 75 };
    const tokenAt = (x: number, y: number) => ({ x, y, w: 50, h: 50 });
    expect(inChestReach(tokenAt(25, 75), chest, 50)).toBe(true);
    expect(inChestReach(tokenAt(125, 75), chest, 50)).toBe(true);
    expect(inChestReach(tokenAt(25, 25), chest, 50)).toBe(true);
    expect(inChestReach(tokenAt(175, 75), chest, 50)).toBe(false);
    expect(inChestReach(tokenAt(175, 175), chest, 50)).toBe(false);
  });

  it('normalizeChests отбрасывает битые записи и чистит настройки', () => {
    const chests = normalizeChests([
      { id: 'c1', x: 10, y: 20, open: true, dmOnly: true, pickDc: 99 },
      { id: 'c1', x: 30, y: 40 },
      { id: 'c2', x: 'bad', y: 0 },
      { id: 'c3', x: 1, y: 2, pickDc: 0 },
    ]);
    expect(chests).toEqual([
      { id: 'c1', x: 10, y: 20, open: true, dmOnly: true, pickDc: 40 },
      { id: 'c3', x: 1, y: 2 },
    ]);
  });
});
