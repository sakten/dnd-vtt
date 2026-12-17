import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet, type CharacterSheet, type Token } from 'shared';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom, makeResources, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { registerActionHandlers } from './actions';
import { registerSheetHandlers } from './sheet';

function setup(inventory: unknown[], opts: { extra?: Token[]; combat?: boolean } = {}) {
  const caster = makeToken('t1', {
    libraryItemId: 'lib1',
    x: 100,
    y: 100,
    hpMax: '40',
    hpCurrent: 20,
    faction: 'ally',
  });
  const room = makeCombatRoom([caster, ...(opts.extra ?? [])], { p1: 'lib1' });
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  if (opts.combat === false) map.combat.active = false;
  room.sheets.p1 = normalizeSheet({
    name: 'Иван',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    classes: [{ className: 'fighter', level: 5 }],
    hpMax: '40',
    ac: '12',
    speed: 30,
    inventory: inventory as never,
  } as Partial<CharacterSheet>);
  room.resources.p1 = makeResources({
    hp: { current: 20, max: 40, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const f = makeConnCtx(room, { playerId: 'p1' });
  registerSheetHandlers(f.ctx);
  registerActionHandlers(f.ctx);
  f.invoke('sheet:update', room.sheets.p1);
  f.emitted.length = 0;
  return { room, map, caster, f };
}

const lastError = (f: ReturnType<typeof setup>['f']) =>
  (f.selfEvents('chat:error').at(-1)?.payload as { code?: string } | undefined)?.code;

const enemy = (x = 450) =>
  makeToken('t2', { name: 'Враг', x, y: 100, hpMax: '50', hpCurrent: 50, faction: 'enemy' });

const ORIGIN = { x: 400, y: 100 };

describe('расходники: гранаты', () => {
  it('осколочная: спасбросок Dex СЛ 15, при провале 5d6 колющего, действие и стопка тратятся', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { room, f } = setup(
      [{ id: 'g1', key: 'XDMG:Fragmentation Grenade', qty: 2, beltSlot: 1 }],
      { extra: [enemy()] }
    );
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:g1:use', origin: ORIGIN });
    rand.mockRestore();

    expect(lastError(f)).toBeUndefined();
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(false);
    // d20 = 11 (провал), 5d6 = 4×5 = 20.
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBe(30);
    expect(room.sheets.p1!.inventory).toEqual([
      { id: 'g1', key: 'XDMG:Fragmentation Grenade', qty: 1, beltSlot: 1 },
    ]);
  });

  it('осколочная: при успешном спасброске половина урона', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const { room, f } = setup(
      [{ id: 'g1', key: 'XDMG:Fragmentation Grenade', qty: 1, beltSlot: 1 }],
      { extra: [enemy()] }
    );
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:g1:use', origin: ORIGIN });
    rand.mockRestore();

    expect(lastError(f)).toBeUndefined();
    // d20 = 20 (успех), 5d6 = 5×6 = 30 -> половина 15.
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBe(35);
    expect(room.sheets.p1!.inventory).toBeUndefined();
  });

  it('дымовая: создаёт зону сильно заслонённого дыма 20 фт на 10 раундов', () => {
    const { room, f } = setup(
      [{ id: 'g2', key: 'XDMG:Smoke Grenade', qty: 1, beltSlot: 2 }],
      { extra: [enemy()] }
    );
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:g2:use', origin: ORIGIN });

    expect(lastError(f)).toBeUndefined();
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    const map = room.scene.maps[0]!;
    expect(map.zones).toHaveLength(1);
    expect(map.zones[0]).toMatchObject({
      name: 'Smoke Grenade',
      origin: ORIGIN,
      area: { shape: 'sphere', size: 20 },
      duration: { type: 'rounds', rounds: 10 },
      flags: { obscured: 'heavy' },
    });
    expect(map.tokens.find((t) => t.id === 't2')!.hpCurrent).toBe(50);
    expect(room.sheets.p1!.inventory).toBeUndefined();
  });

  it('точка дальше 60 фт — outOfRange, действие и стопка не тратятся', () => {
    const { room, map, f } = setup(
      [{ id: 'g1', key: 'XDMG:Fragmentation Grenade', qty: 1, beltSlot: 1 }],
      { extra: [enemy()] }
    );
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:g1:use',
      origin: { x: 800, y: 100 },
    });

    expect(lastError(f)).toBe('outOfRange');
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
    expect(room.sheets.p1!.inventory).toEqual([
      { id: 'g1', key: 'XDMG:Fragmentation Grenade', qty: 1, beltSlot: 1 },
    ]);
    expect(map.zones).toHaveLength(0);
    expect(map.tokens.find((t) => t.id === 't2')!.hpCurrent).toBe(50);
  });

  it('в бою граната из рюкзака недоступна — itemNotOnBelt', () => {
    const { room, f } = setup(
      [{ id: 'g1', key: 'XDMG:Fragmentation Grenade', qty: 1 }],
      { extra: [enemy()] }
    );
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:g1:use', origin: ORIGIN });
    expect(lastError(f)).toBe('itemNotOnBelt');
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
  });

  it('гранату нельзя «дать» как зелье — itemUnavailable', () => {
    const { room, f } = setup(
      [{ id: 'g1', key: 'XDMG:Fragmentation Grenade', qty: 1, beltSlot: 1 }],
      { extra: [enemy()] }
    );
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:g1:give',
      targetIds: ['t2'],
    });
    expect(lastError(f)).toBe('itemUnavailable');
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
  });

  it('вне боя гранату можно бросить из рюкзака', () => {
    const { room, f } = setup(
      [{ id: 'g1', key: 'XDMG:Fragmentation Grenade', qty: 1 }],
      { extra: [enemy()], combat: false }
    );
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:g1:use', origin: ORIGIN });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBe(30);
    expect(room.sheets.p1!.inventory).toBeUndefined();
  });
});
