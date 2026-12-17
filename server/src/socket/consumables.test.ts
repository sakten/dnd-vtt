import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet, type CharacterSheet, type Token } from 'shared';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom, makeResources, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { registerActionHandlers } from './actions';
import { registerSheetHandlers } from './sheet';

function setup(inventory: unknown[], opts: { combat?: boolean; extra?: Token[] } = {}) {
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

const sheetUpdates = (f: ReturnType<typeof setup>['f']) =>
  f.selfEvents('sheet:update').map((e) => (e.payload as { sheet: CharacterSheet }).sheet);

const ally = (x = 150, extra: Partial<Token> = {}) =>
  makeToken('t2', {
    name: 'Союзник',
    x,
    y: 100,
    hpMax: '40',
    hpCurrent: 10,
    faction: 'ally',
    ...extra,
  });

describe('расходники: зелья', () => {
  it('в бою зелье с пояса: бонусное действие, лечение, стопка уменьшается, лист рассылается', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { room, f } = setup([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 },
    ]);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:use' });
    rand.mockRestore();

    expect(lastError(f)).toBeUndefined();
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
    expect(room.resources.p1!.hp.current).toBeGreaterThan(20);
    expect(room.sheets.p1!.inventory).toEqual([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 1, beltSlot: 1 },
    ]);
    expect(sheetUpdates(f).at(-1)?.inventory).toEqual([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 1, beltSlot: 1 },
    ]);
  });

  it('в бою зелье из рюкзака недоступно: itemNotOnBelt, ничего не тратится', () => {
    const { room, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 3 }]);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:use' });

    expect(lastError(f)).toBe('itemNotOnBelt');
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(false);
    expect(room.resources.p1!.hp.current).toBe(20);
    expect(room.sheets.p1!.inventory).toEqual([{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 3 }]);
  });

  it('вне боя зелье можно выпить из рюкзака; последняя единица исчезает', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { room, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 1 }], { combat: false });
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:use' });
    rand.mockRestore();

    expect(lastError(f)).toBeUndefined();
    expect(room.resources.p1!.hp.current).toBeGreaterThan(20);
    expect(room.sheets.p1!.inventory).toBeUndefined();
    expect(sheetUpdates(f).at(-1)?.inventory).toBeUndefined();
  });

  it('зелье сопротивления огню вешает сопротивление на 600 раундов и тратит стопку', () => {
    const { room, caster, f } = setup([
      { id: 'p2', key: 'XDMG:Potion of Fire Resistance', qty: 1, beltSlot: 2 },
    ]);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p2:use' });

    expect(lastError(f)).toBeUndefined();
    const effect = caster.effects.find((e) => e.sourceKey === 'item-potion:p2');
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 600 });
    expect(effect?.modifiers).toEqual([
      expect.objectContaining({ target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } }),
    ]);
    expect(room.sheets.p1!.inventory).toBeUndefined();
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
  });

  it('бонусное действие уже потрачено — noActions, зелье не тратится', () => {
    const { room, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 1, beltSlot: 1 }]);
    combatOf(room).turns.e1!.bonusActionUsed = true;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:use' });

    expect(lastError(f)).toBe('noActions');
    expect(room.sheets.p1!.inventory).toEqual([{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 1, beltSlot: 1 }]);
  });

  it('повторное питьё из той же стопки обновляет эффект сопротивления, не дублируя его', () => {
    const { room, caster, f } = setup([
      { id: 'p2', key: 'XDMG:Potion of Fire Resistance', qty: 2, beltSlot: 1 },
    ]);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p2:use' });
    combatOf(room).turns.e1!.bonusActionUsed = false;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p2:use' });
    expect(caster.effects.filter((e) => e.sourceKey === 'item-potion:p2')).toHaveLength(1);
    expect(room.sheets.p1!.inventory).toBeUndefined();
  });

  it('дать зелье соседнему союзнику: бонусное действие, лечит союзника, тратит стопку', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { room, caster, f } = setup(
      [{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 }],
      { extra: [ally()] }
    );
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:p1:give',
      targetIds: ['t2'],
    });
    rand.mockRestore();

    expect(lastError(f)).toBeUndefined();
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
    const target = room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!;
    expect(target.hpCurrent).toBeGreaterThan(10);
    expect(room.resources.p1!.hp.current).toBe(20);
    expect(caster.effects.some((e) => e.sourceKey === 'item-potion:p1')).toBe(false);
    expect(room.sheets.p1!.inventory).toEqual([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 1, beltSlot: 1 },
    ]);
    expect(sheetUpdates(f).at(-1)?.inventory).toEqual([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 1, beltSlot: 1 },
    ]);
  });

  it('дать зелье сопротивления союзнику: эффект получает союзник, не кастер', () => {
    const { room, caster, f } = setup(
      [{ id: 'p2', key: 'XDMG:Potion of Fire Resistance', qty: 2, beltSlot: 2 }],
      { extra: [ally()] }
    );
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:p2:give',
      targetIds: ['t2'],
    });

    expect(lastError(f)).toBeUndefined();
    const target = room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!;
    expect(target.effects.find((e) => e.sourceKey === 'item-potion:p2')?.modifiers).toEqual([
      expect.objectContaining({ target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } }),
    ]);
    expect(caster.effects.some((e) => e.sourceKey === 'item-potion:p2')).toBe(false);
    expect(room.sheets.p1!.inventory?.[0]?.qty).toBe(1);
  });

  it('дать зелье не союзнику / себе / мёртвому / далеко — отказ без траты', () => {
    const extra = [
      makeToken('enemy', { x: 150, y: 100, hpMax: '40', hpCurrent: 10, faction: 'enemy' }),
      ally(300),
      ally(150, { id: 'dead', conditions: [{ key: 'dead', name: 'Мёртв', rounds: null }] }),
    ];
    const { room, f } = setup(
      [{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 }],
      { extra }
    );

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:give', targetIds: ['enemy'] });
    expect(lastError(f)).toBe('itemGiveNotAlly');
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:give', targetIds: ['t1'] });
    expect(lastError(f)).toBe('itemGiveNoTarget');
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:give', targetIds: ['dead'] });
    expect(lastError(f)).toBe('itemGiveDead');
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:give', targetIds: ['t2'] });
    expect(lastError(f)).toBe('itemGiveTooFar');

    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(false);
    expect(room.sheets.p1!.inventory).toEqual([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 },
    ]);
  });

  it('в бою дать зелье из рюкзака нельзя — itemNotOnBelt', () => {
    const { room, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 1 }], { extra: [ally()] });
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:p1:give',
      targetIds: ['t2'],
    });
    expect(lastError(f)).toBe('itemNotOnBelt');
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(false);
  });
});
