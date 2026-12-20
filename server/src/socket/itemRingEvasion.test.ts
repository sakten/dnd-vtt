import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet } from 'shared';
import { pendingOffers, registerReactionHandlers } from './reactions';
import { registerSpellHandlers } from './spells';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom as makeRoom, makeToken } from '../test/fixtures';
import { casterResources, casterSheet } from '../test/handlers';

function setup(charges = 3) {
  const room = makeRoom(
    [
      makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '30' }),
      makeToken('t2', { libraryItemId: 'lib2', faction: 'ally', x: 600, y: 100, hpMax: '30' }),
    ],
    { p1: 'lib1', p2: 'lib2' }
  );
  room.players.push(
    { id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null },
    { id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null }
  );
  room.sheets.p1 = casterSheet();
  room.resources.p1 = casterResources();
  room.sheets.p2 = normalizeSheet({
    ...casterSheet(),
    name: 'Цель',
    spells: [],
    inventory: [{ id: 'ring', key: 'XDMG:Ring of Evasion', equipped: true }],
  });
  room.resources.p2 = {
    ...casterResources(),
    spellSlots: [],
    resources: [
      {
        id: 'r1',
        key: 'item:ring',
        name: 'Ring of Evasion',
        current: charges,
        max: 3,
        reset: 'long',
        auto: true,
      },
    ],
  };
  const caster = makeConnCtx(room, { playerId: 'p1' });
  registerSpellHandlers(caster.ctx);
  registerReactionHandlers(caster.ctx);
  const target = makeConnCtx(room, { playerId: 'p2' });
  registerReactionHandlers(target.ctx);
  return { room, caster, target };
}

describe('Кольцо уклонения: реакция на провал DEX-спасброска', () => {
  it('предлагает реакцию, тратит заряд и превращает провал в успех (половина урона)', () => {
    const { room, caster, target } = setup();
    // 8d6: 0.05 → 1 (итого 8 урона); d20: 2 — провал спасброска Ловкости (СЛ 15).
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    caster.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 625, y: 125 },
    });
    const offer = pendingOffers('TEST').find((o) => o.options.some((op) => op.id === 'item:reaction:ring:evasion'));
    expect(offer).toBeDefined();
    const option = offer!.options.find((op) => op.id === 'item:reaction:ring:evasion')!;
    expect(option).toMatchObject({
      kind: 'feature',
      itemKey: 'XDMG:Ring of Evasion',
      chargesLeft: 3,
      resourceKey: 'item:ring',
      resourceAmount: 1,
    });

    target.invoke('reaction:respond', { id: offer!.id, optionId: option.id });
    rand.mockRestore();

    expect(room.resources.p2!.hp.current).toBe(26); // 8 урона → успех → 4
    expect(room.resources.p2!.resources.find((r) => r.key === 'item:ring')?.current).toBe(2);
  });

  it('без зарядов реакция не предлагается — спасбросок остаётся проваленным', () => {
    const { room, caster } = setup(0);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    caster.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 625, y: 125 },
    });
    rand.mockRestore();

    expect(
      pendingOffers('TEST').some((o) => o.options.some((op) => op.id === 'item:reaction:ring:evasion'))
    ).toBe(false);
    expect(room.resources.p2!.hp.current).toBe(22); // 8 урона целиком
    expect(room.resources.p2!.resources.find((r) => r.key === 'item:ring')?.current).toBe(0);
  });
});
