import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyDamage } from './damage';
import { executeAutomation } from './automation';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom, makeRoom, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { pendingOffers, registerReactionHandlers } from './reactions';
import { registerActionHandlers } from './actions';
import { registerCustomHandlers } from './custom';
import { registerTokenHandlers } from './token';

afterEach(() => {
  vi.restoreAllMocks();
});

const lastError = (f: ReturnType<typeof makeConnCtx>) =>
  (f.selfEvents('chat:error').at(-1)?.payload as { code?: string } | undefined)?.code;

const reactionOffer = (optionId: string) =>
  pendingOffers('TEST').find((offer) => offer.options.some((option) => option.id === optionId));

function importItem(f: ReturnType<typeof makeConnCtx>, item: Record<string, unknown>): void {
  f.invoke('customItem:import', { json: JSON.stringify(item) });
}

describe('предметы монстра: оружейные атаки, on-hit и реакции', () => {
  it('DM бьёт монстром предметом-оружием (синтетическая атака) и применяет on-hit райдер за заряды', () => {
    const monster = makeToken('t1', {
      name: 'Огр',
      libraryItemId: 'lib1',
      x: 100,
      y: 100,
      hpMax: '50',
      hpCurrent: 50,
      faction: 'enemy',
      statblock: { abilities: { str: 16, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } },
    });
    const target = makeToken('t2', {
      x: 150,
      y: 100,
      ac: '5',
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
    registerReactionHandlers(f.ctx);
    f.invoke('token:inventory', {
      mapId: 'm1',
      id: 't1',
      inventory: [{ id: 'st', key: 'XDMG:Staff of Striking', equipped: true, hand: 'right' }],
    });
    expect(monster.itemResources).toEqual({ 'item:st': 10 });

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'attack',
      attackIndex: 0,
      targetIds: ['t2'],
    });
    const offer = pendingOffers('TEST').find((entry) =>
      entry.options.some((option) => option.id.startsWith('rider:irider:st:strike@'))
    );
    expect(offer).toBeDefined();
    const rider = offer!.options.find((option) => option.id === 'rider:irider:st:strike@1');
    expect(rider).toBeDefined();
    f.invoke('reaction:respond', { id: offer!.id, optionId: rider!.id });
    rand.mockRestore();

    expect(lastError(f)).toBeUndefined();
    expect(monster.itemResources?.['item:st']).toBe(9);
    expect(target.hpCurrent).toBeLessThan(100);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
  });

  it('реакция монстра на получение урона срабатывает у DM и тратит Token.itemResources', () => {
    const monster = makeToken('t1', {
      name: 'Огр',
      x: 100,
      y: 100,
      hpMax: '50',
      hpCurrent: 50,
      faction: 'enemy',
    });
    const attacker = makeToken('t2', { x: 150, y: 100, hpMax: '50', hpCurrent: 50, faction: 'ally' });
    const room = makeRoom();
    const map = room.scene.maps[0]!;
    map.width = 1000;
    map.height = 1000;
    map.tokens = [monster, attacker];
    const f = makeConnCtx(room, { dm: true });
    registerTokenHandlers(f.ctx);
    registerCustomHandlers(f.ctx);
    registerReactionHandlers(f.ctx);
    importItem(f, {
      key: 'CUSTOM:Кольцо стража',
      name: 'Кольцо стража',
      source: 'CUSTOM',
      rarity: 'rare',
      slot: 'ring',
      description: '',
      charges: 2,
      mechanics: {
        reactions: [
          {
            id: 'ward',
            name: 'Щит',
            hook: { kind: 'damaged' },
            effect: { kind: 'reduceDamage', value: 5 },
            chargeCost: 1,
          },
        ],
      },
    });
    f.invoke('token:inventory', {
      mapId: 'm1',
      id: 't1',
      inventory: [{ id: 'r1', key: 'CUSTOM:Кольцо стража', equipped: true }],
    });
    expect(monster.itemResources).toEqual({ 'item:r1': 2 });

    applyDamage(f.ctx, {
      target: monster,
      mapId: 'm1',
      amount: 10,
      damageType: 'slashing',
      attacker,
    });
    const offer = reactionOffer('item:reaction:r1:ward');
    expect(offer).toBeDefined();
    f.invoke('reaction:respond', { id: offer!.id, optionId: 'item:reaction:r1:ward' });

    expect(monster.hpCurrent).toBe(45);
    expect(monster.itemResources?.['item:r1']).toBe(1);
  });

  it('реакция монстра на провал спасброска срабатывает у DM и тратит Token.itemResources', () => {
    const caster = makeToken('t2', { x: 100, y: 100, faction: 'enemy' });
    const monster = makeToken('t1', {
      name: 'Огр',
      libraryItemId: 'lib1',
      x: 150,
      y: 100,
      hpMax: '50',
      hpCurrent: 50,
      faction: 'enemy',
      statblock: { abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } },
    });
    const room = makeRoom();
    const map = room.scene.maps[0]!;
    map.width = 1000;
    map.height = 1000;
    map.tokens = [caster, monster];
    const f = makeConnCtx(room, { dm: true });
    registerTokenHandlers(f.ctx);
    registerCustomHandlers(f.ctx);
    registerReactionHandlers(f.ctx);
    importItem(f, {
      key: 'CUSTOM:Кольцо удачи',
      name: 'Кольцо удачи',
      source: 'CUSTOM',
      rarity: 'rare',
      slot: 'ring',
      description: '',
      charges: 1,
      mechanics: {
        reactions: [
          {
            id: 'luck',
            name: 'Удача',
            hook: { kind: 'saveFailed' },
            effect: { kind: 'saveBonus', value: 5 },
            chargeCost: 1,
          },
        ],
      },
    });
    f.invoke('token:inventory', {
      mapId: 'm1',
      id: 't1',
      inventory: [{ id: 'r1', key: 'CUSTOM:Кольцо удачи', equipped: true }],
    });
    expect(monster.itemResources).toEqual({ 'item:r1': 1 });

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: {
        key: 'test:save',
        name: 'Огонь',
        resolution: 'save',
        save: { ability: 'dex', half: true },
        damage: { dice: '1d8', types: ['fire'] },
      },
      targets: [monster],
      stats: { ability: 'dex', mod: 0, dc: 15, attack: 5 },
      author: 'A',
    });
    const offer = reactionOffer('item:reaction:r1:luck');
    expect(offer).toBeDefined();
    f.invoke('reaction:respond', { id: offer!.id, optionId: 'item:reaction:r1:luck' });
    rand.mockRestore();

    expect(monster.itemResources?.['item:r1']).toBe(0);
  });
});
