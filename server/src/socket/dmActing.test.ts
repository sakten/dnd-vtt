import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet } from 'shared';
import { makeResources, makeRoom, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { registerResourceHandlers } from './resources';
import { registerSheetHandlers } from './sheet';
import { registerSpellHandlers } from './spells';

function setup() {
  const room = makeRoom({
    controllers: { p1: 'lib1' },
    players: [{ id: 'p1', name: 'Иван', role: 'player', isConnected: false, socketId: null }],
  });
  room.scene.maps[0]!.tokens.push(
    makeToken('t1', { libraryItemId: 'lib1', isPlayerToken: true, faction: 'ally', x: 100, y: 100 }),
    makeToken('t2', { isPlayerToken: false, faction: 'enemy', x: 200, y: 100, hpMax: '100', hpCurrent: 100 })
  );
  room.sheets.p1 = normalizeSheet({
    name: 'Иван',
    abilities: { str: 10, dex: 14, con: 14, int: 10, wis: 10, cha: 18 },
    classes: [{ className: 'sorcerer', level: 2 }],
    spells: [{ key: 'XPHB:Magic Missile', className: 'sorcerer' }],
    hpMax: '20',
    ac: '12',
  });
  room.resources.p1 = makeResources({
    spellSlots: [{ level: 1, current: 1, max: 1 }],
  });
  const f = makeConnCtx(room, { dm: true });
  room.players.find((p) => p.id === 'p1')!.socketId = null;
  registerSheetHandlers(f.ctx);
  registerSpellHandlers(f.ctx);
  registerResourceHandlers(f.ctx);
  return { room, f };
}

describe('DM действует за офлайн-игрока', () => {
  it('каст тратит ячейку и лист игрока, а не DM', () => {
    const { room, f } = setup();
    let acted = false;
    f.invoke('player:actAs', { mapId: 'm1', tokenId: 't1' }, (res) => {
      acted = 'ok' in res;
    });
    expect(acted).toBe(true);

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Magic Missile',
      slotLevel: 1,
      targetIds: ['t2'],
    });
    rand.mockRestore();

    expect(room.resources.p1!.spellSlots.find((s) => s.level === 1)?.current).toBe(0);
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBeLessThan(100);
    expect(f.selfEvents('chat:error')).toHaveLength(0);
  });

  it('долгий отдых за игрока восстанавливает ресурсы и снижает истощение', () => {
    const { room, f } = setup();
    f.invoke('player:actAs', { mapId: 'm1', tokenId: 't1' }, () => void 0);
    const resource = room.resources.p1!;
    resource.hp = { current: 5, max: 20, temp: 3, deathSuccesses: 0, deathFailures: 0 };
    resource.spellSlots[0]!.current = 0;
    room.scene.maps[0]!.tokens
      .find((t) => t.id === 't1')!
      .conditions.push({ key: 'exhaustion', name: 'Истощение', level: 2, rounds: null });

    f.invoke('resources:rest', { type: 'long' });

    expect(room.resources.p1!.hp.current).toBe(20);
    expect(room.resources.p1!.hp.temp).toBe(0);
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(1);
    const exhaustion = room.scene.maps[0]!.tokens.find((t) => t.id === 't1')!.conditions.find(
      (c) => c.key === 'exhaustion'
    );
    expect(exhaustion?.level).toBe(1);
    expect(f.ctx.actingPlayerId).toBe('p1');
  });

  it('после реконнекта игрока действие за него отклоняется', () => {
    const { room, f } = setup();
    f.invoke('player:actAs', { mapId: 'm1', tokenId: 't1' }, () => void 0);
    room.players.find((p) => p.id === 'p1')!.socketId = 's:p1';

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Magic Missile',
      slotLevel: 1,
      targetIds: ['t2'],
    });

    const errors = f.selfEvents('chat:error').map((e) => (e.payload as { code?: string })?.code);
    expect(errors).toContain('playerOnline');
    expect(f.ctx.actingPlayerId).toBeNull();
    expect(room.resources.p1!.spellSlots.find((s) => s.level === 1)?.current).toBe(1);
  });
});
