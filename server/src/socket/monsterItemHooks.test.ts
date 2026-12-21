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
import { createZoneFromDef, tickZones } from './zones';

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
            effect: { kind: 'saveBonus', value: 15 },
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

    // d8=5 (урон), d20=2 — провал; бонус +15 превращает в успех (половина урона 2).
    const rand = vi.spyOn(Math, 'random').mockReturnValueOnce(0.5).mockReturnValue(0.05);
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
    expect(monster.hpCurrent).toBe(48);
    const saveCards = room.chat.filter((m) => m.kind === 'roll' && m.rollKind === 'save');
    expect(saveCards).toHaveLength(2);
    expect(saveCards[1]!.kind === 'roll' && saveCards[1]!.labelParams?.saveOutcome).toBe('success');
    expect(saveCards[1]!.kind === 'roll' && saveCards[1]!.roll.total).toBe(17);
  });

  it('зона startOfTurn: бонус к сейву монстра превращает провал в успех и режет урон вдвое', () => {
    const caster = makeToken('t1', { x: 100, y: 100, faction: 'ally' });
    const monster = makeToken('t2', {
      name: 'Огр',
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
      key: 'CUSTOM:Плащ',
      name: 'Плащ',
      source: 'CUSTOM',
      rarity: 'rare',
      slot: 'cloak',
      description: '',
      mechanics: {
        reactions: [
          { id: 'save', name: 'Спас', hook: { kind: 'saveFailed' }, effect: { kind: 'saveBonus', value: 15 } },
        ],
      },
    });
    f.invoke('token:inventory', {
      mapId: 'm1',
      id: 't2',
      inventory: [{ id: 'cloak', key: 'CUSTOM:Плащ', equipped: true }],
    });
    createZoneFromDef(f.ctx, {
      caster,
      mapId: 'm1',
      def: {
        key: 'TEST:ZoneSave',
        name: 'Духи',
        resolution: 'save',
        zone: {
          area: { shape: 'sphere', size: 20 },
          origin: 'point',
          duration: { type: 'rounds', rounds: 10 },
          side: 'hostile',
          triggers: {
            startOfTurn: {
              save: { ability: 'wis', half: true },
              damage: { dice: '3d8', types: ['radiant'] },
            },
          },
        },
      },
      stats: { ability: 'wis', mod: 3, dc: 16, attack: 5 },
      origin: { x: 150, y: 100 },
    });

    // d20=13 — провал против СЛ 16; бонус +15 → 28 — успех; 3d8=15 → половина 7.
    const rand = vi.spyOn(Math, 'random').mockReturnValueOnce(0.6).mockReturnValue(0.5);
    tickZones(f.ctx, room, 'm1', monster, 'start');
    const offer = reactionOffer('item:reaction:cloak:save');
    expect(offer).toBeDefined();
    f.invoke('reaction:respond', { id: offer!.id, optionId: 'item:reaction:cloak:save' });
    rand.mockRestore();

    expect(monster.hpCurrent).toBe(43);
    const saveCards = room.chat.filter((m) => m.kind === 'roll' && m.rollKind === 'save');
    expect(saveCards).toHaveLength(2);
    expect(saveCards[1]!.kind === 'roll' && saveCards[1]!.labelParams?.saveOutcome).toBe('success');
    expect(saveCards[1]!.kind === 'roll' && saveCards[1]!.roll.total).toBe(28);
  });
});
