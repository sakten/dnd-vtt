import { describe, expect, it, vi } from 'vitest';
import type { Token } from 'shared/domain';
import { hydrateRoom } from '../roomNormalize';
import { toPersistedRoom } from '../room/state';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { registerActionHandlers } from './actions';
import { registerCustomHandlers } from './custom';
import { registerTokenHandlers } from './token';

function setup(inventory?: unknown[]) {
  const monster = makeToken('t1', {
    name: 'Гоблин',
    libraryItemId: 'lib1',
    x: 100,
    y: 100,
    hpMax: '40',
    hpCurrent: 20,
    faction: 'enemy',
    statblock: { abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } },
  });
  const target = makeToken('t2', {
    x: 150,
    y: 100,
    hpMax: '100',
    hpCurrent: 100,
    faction: 'ally',
  });
  const room = makeCombatRoom([monster, target], {});
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  const f = makeConnCtx(room, { dm: true });
  registerTokenHandlers(f.ctx);
  registerActionHandlers(f.ctx);
  registerCustomHandlers(f.ctx);
  if (inventory) f.invoke('token:inventory', { mapId: 'm1', id: 't1', inventory: inventory as never });
  return { room, map, monster, target, f };
}

const lastError = (f: ReturnType<typeof setup>['f']) =>
  (f.selfEvents('chat:error').at(-1)?.payload as { code?: string } | undefined)?.code;

describe('предметы монстра: активные действия, заряды и использования', () => {
  it('DM тратит заряды активного предмета монстра; itemResources обновляется и уходит в token:update', () => {
    const { room, monster, target, f } = setup([
      { id: 'w1', key: 'XDMG:Wand of Magic Missiles', equipped: true },
    ]);
    expect(monster.itemResources).toEqual({ 'item:w1': 7 });
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w1:magic-missile',
      targetIds: ['t2', 't2', 't2'],
      itemCharges: 1,
    });
    rand.mockRestore();

    expect(lastError(f)).toBeUndefined();
    expect(monster.itemResources?.['item:w1']).toBe(6);
    expect(target.hpCurrent).toBeLessThan(100);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    const updates = f.emitted
      .filter((event) => event.event === 'token:update')
      .map((event) => (event.payload as { token: Token }).token)
      .filter((token) => token.itemResources?.['item:w1'] === 6);
    expect(updates.length).toBeGreaterThan(0);
    const restored = hydrateRoom(toPersistedRoom(room));
    expect(restored.scene.maps[0]!.tokens.find((token) => token.id === 't1')?.itemResources?.['item:w1']).toBe(6);
  });

  it('без зарядов действие отклоняется до траты хода', () => {
    const { room, monster, f } = setup([
      { id: 'w1', key: 'XDMG:Wand of Magic Missiles', equipped: true },
    ]);
    monster.itemResources!['item:w1'] = 0;
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w1:magic-missile',
      targetIds: ['t2'],
    });
    expect(lastError(f)).toBe('itemNoCharges');
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
  });

  it('именованное использование (uses) расходуется отдельно от пула зарядов', () => {
    const { room, monster, target, f } = setup();
    f.invoke('customItem:import', {
      json: JSON.stringify({
        key: 'CUSTOM:Жезл новы',
        name: 'Жезл новы',
        source: 'CUSTOM',
        rarity: 'rare',
        slot: 'held',
        description: '',
        uses: [{ id: 'nova', name: 'Нова', max: 2, reset: 'long' }],
        mechanics: {},
        activeActions: [
          { id: 'nova', name: 'Нова', cost: 'action', use: 'nova', spellKey: 'XPHB:Magic Missile' },
        ],
      }),
    });
    f.invoke('token:inventory', {
      mapId: 'm1',
      id: 't1',
      inventory: [{ id: 'u1', key: 'CUSTOM:Жезл новы', equipped: true }],
    });
    expect(monster.itemResources).toEqual({ 'item:u1:use:nova': 2 });

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:u1:nova',
      targetIds: ['t2'],
    });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(monster.itemResources?.['item:u1:use:nova']).toBe(1);
    expect(target.hpCurrent).toBeLessThan(100);

    combatOf(room).turns.e1!.actionUsed = false;
    monster.itemResources!['item:u1:use:nova'] = 0;
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:u1:nova',
      targetIds: ['t2'],
    });
    expect(lastError(f)).toBe('itemNoCharges');
  });

  it('расходник из инвентаря монстра тратится, лечит и расходует бонусное действие', () => {
    const { room, monster, f } = setup([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 },
    ]);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:use' });
    rand.mockRestore();

    expect(lastError(f)).toBeUndefined();
    expect(monster.hpCurrent).toBeGreaterThan(20);
    expect(monster.inventory).toEqual([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 1, beltSlot: 1 },
    ]);
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
  });

  it('снятие/надевание предмета монстра сбрасывает и восстанавливает заряды', () => {
    const { monster, f } = setup([
      { id: 'w1', key: 'XDMG:Wand of Magic Missiles', equipped: true },
    ]);
    monster.itemResources!['item:w1'] = 2;
    f.invoke('token:inventory', {
      mapId: 'm1',
      id: 't1',
      inventory: [{ id: 'w1', key: 'XDMG:Wand of Magic Missiles' }],
    });
    expect(monster.itemResources).toBeUndefined();
    f.invoke('token:inventory', {
      mapId: 'm1',
      id: 't1',
      inventory: [{ id: 'w1', key: 'XDMG:Wand of Magic Missiles', equipped: true }],
    });
    expect(monster.itemResources).toEqual({ 'item:w1': 7 });
  });
});
