import { describe, expect, it, vi } from 'vitest';
import { type AttackEntry } from 'shared/domain';
import { registerCombatHandlers } from '../combat';
import { registerActionHandlers } from '../actions';
import { resolveWeaponAttack } from '../attackResolve';
import { applyAttackRiders } from '../attackRiders';
import { registerSpellHandlers } from '../spells';
import { openReactionWindow, pendingOffers, registerReactionHandlers } from '../reactions';
import { makeCombatRoom as makeRoom, makeToken } from '../../test/fixtures';
import { makeConnCtx as makeCtx } from '../../test/ctx';
import { combatOf, casterSheet, casterResources } from '../../test/handlers';

describe('реакции (R1)', () => {
  const melee = (name = 'Меч', hit = 'd20+20'): AttackEntry => ({
    name,
    hit,
    damage: '1d8',
    damageType: 'slashing',
    rangeType: 'melee',
    rangeNormal: 5,
    rangeLong: 0,
  });
  const abilities = { str: 10, dex: 10, con: 10, int: 10, wis: 16, cha: 10 };

  it('окно на попадание: Shield тратит реакцию/ячейку и отменяет урон', () => {
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [melee('Меч', 'd20')] }),
        makeToken('t2', { libraryItemId: 'lib2', ac: '16', hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    room.sheets.p1 = { ...casterSheet(), ac: '16', spells: [{ key: 'XPHB:Shield', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 1, current: 1, max: 1 }] };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 = 17 (не крит)
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    const defender = room.scene.maps[0]!.tokens[1]!;
    expect(defender.hpCurrent).toBe(30);
    const offers = pendingOffers('TEST');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.options.map((o) => o.id)).toContain('spell:XPHB:Shield');

    // Пока окно открыто, даже DM не может действовать (заморозка).
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'dash' });
    expect(
      f.emitted.some((e) => e.event === 'chat:error' && (e.payload as { code?: string }).code === 'reactionPending')
    ).toBe(true);

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offers[0]!.id, optionId: 'spell:XPHB:Shield' });
    rand.mockRestore();

    expect(defender.effects.some((e) => e.sourceKey === 'XPHB:Shield')).toBe(true);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(0);
    expect(defender.hpCurrent).toBe(30);
  });

  it('щит не предлагается при промахе', () => {
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [melee('Меч', 'd20')] }),
        makeToken('t2', { libraryItemId: 'lib2', ac: '25', hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    room.sheets.p1 = { ...casterSheet(), ac: '25', spells: [{ key: 'XPHB:Shield', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 1, current: 1, max: 1 }] };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5); // d20 = 11
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
  });

  it('щит не предлагается, если попадание с запасом больше бонуса', () => {
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [melee('Меч', 'd20')] }),
        makeToken('t2', { libraryItemId: 'lib2', ac: '10', hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    room.sheets.p1 = { ...casterSheet(), ac: '10', spells: [{ key: 'XPHB:Shield', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 1, current: 1, max: 1 }] };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 = 17 ≥ 10+5
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(room.resources.p1!.hp.current).toBeLessThan(30);
  });

  it('игрок со Щитом видит окно при выходе врага из досягаемости (не авто-OA)', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 150, y: 100, hpMax: '30', hpCurrent: 30, faction: 'ally' }),
        makeToken('t2', { attacks: [melee('Клыки')], x: 100, y: 100, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Shield', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 1, current: 1, max: 1 }] };
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    combatOf(room).currentIndex = 1;
    const f = makeCtx(room, { dm: true });
    registerCombatHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('combat:setMovement', {
      mapId: 'm1',
      tokenId: 't2',
      used: 30,
      path: [
        { x: 100, y: 100 },
        { x: 400, y: 100 },
      ],
    });

    const offers = pendingOffers('TEST');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.tokenId).toBe('t1');
    expect(offers[0]!.options.map((o) => o.id)).toEqual(['opportunity']);
    expect(combatOf(room).turns.e1!.reactionUsed).toBe(false);
    expect(room.scene.maps[0]!.tokens[0]!.hpCurrent).toBe(30);
    f.invoke('reaction:forceSkip', { id: offers[0]!.id });
  });

  it('реакционная черта (Рипост) даёт окно вместо авто-OA', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 150, y: 100, hpMax: '30', hpCurrent: 30, faction: 'ally' }),
        makeToken('t2', { attacks: [melee('Клыки')], x: 100, y: 100, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'fighter', level: 5, subclass: 'battleMaster' }],
      choices: [
        { kind: 'maneuver', key: 'XPHB:Parry' },
        { kind: 'maneuver', key: 'XPHB:Riposte' },
      ],
      spells: [],
      attacks: [melee('Рапира')],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'fighter.battleMaster:superiorityDice',
          name: 'Кости превосходства',
          current: 4,
          max: 4,
          reset: 'short',
        },
      ],
    };
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    combatOf(room).currentIndex = 1;
    const f = makeCtx(room, { dm: true });
    registerCombatHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('combat:setMovement', {
      mapId: 'm1',
      tokenId: 't2',
      used: 30,
      path: [
        { x: 100, y: 100 },
        { x: 400, y: 100 },
      ],
    });

    const offers = pendingOffers('TEST');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.options.map((o) => o.id)).toEqual(['opportunity']);
    expect(combatOf(room).turns.e1!.reactionUsed).toBe(false);
    f.invoke('reaction:forceSkip', { id: offers[0]!.id });
  });

  it('черта без ресурса (кости кончились) не открывает окно — авто-OA', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 150, y: 100, hpMax: '30', hpCurrent: 30, faction: 'ally' }),
        makeToken('t2', { attacks: [melee('Клыки')], x: 100, y: 100, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'fighter', level: 5, subclass: 'battleMaster' }],
      choices: [
        { kind: 'maneuver', key: 'XPHB:Parry' },
        { kind: 'maneuver', key: 'XPHB:Riposte' },
      ],
      spells: [],
      attacks: [melee('Рапира')],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'fighter.battleMaster:superiorityDice',
          name: 'Кости превосходства',
          current: 0,
          max: 4,
          reset: 'short',
        },
      ],
    };
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    combatOf(room).currentIndex = 1;
    const f = makeCtx(room, { dm: true });
    registerCombatHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('combat:setMovement', {
      mapId: 'm1',
      tokenId: 't2',
      used: 30,
      path: [
        { x: 100, y: 100 },
        { x: 400, y: 100 },
      ],
    });

    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(combatOf(room).turns.e1!.reactionUsed).toBe(true);
  });
  it('без спец-реакций атака по возможности срабатывает автоматически', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { attacks: [melee('Клыки')], x: 150, y: 100, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.resources.p1 = casterResources();
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    const f = makeCtx(room, { playerId: 'p1' });
    registerCombatHandlers(f.ctx);

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5); // d20 = 11, 1d8 = 5
    f.invoke('combat:setMovement', {
      mapId: 'm1',
      tokenId: 't1',
      used: 30,
      path: [
        { x: 100, y: 100 },
        { x: 300, y: 100 },
      ],
    });
    rand.mockRestore();

    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'attack' && m.author === 't2')).toBe(true);
    expect(room.resources.p1!.hp.current).toBe(25);
  });

  it('действие «Отход» отменяет атаку по возможности при движении', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { attacks: [melee('Клыки')], x: 150, y: 100, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.resources.p1 = casterResources();
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerCombatHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'disengage' });
    f.invoke('combat:setMovement', {
      mapId: 'm1',
      tokenId: 't1',
      used: 30,
      path: [
        { x: 100, y: 100 },
        { x: 300, y: 100 },
      ],
    });

    expect(combatOf(room).turns.e1!.disengaged).toBe(true);
    expect(combatOf(room).turns.e2?.reactionUsed ?? false).toBe(false);
    expect(room.resources.p1!.hp.current).toBe(30);
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'attack' && m.author === 't2')).toBe(false);
  });

  it('Мантия вдохновения: эффект отменяет атаки по возможности при движении', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { attacks: [melee('Клыки')], x: 150, y: 100, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.resources.p1 = casterResources();
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    const f = makeCtx(room, { playerId: 'p1' });
    registerCombatHandlers(f.ctx);

    f.manager.applyEffect(room, room.scene.maps[0]!.tokens[0]!, {
      id: 'mantle1',
      name: 'Мантия вдохновения',
      sourceKey: 'class:bard.glamour:mantleOfInspiration',
      sourceId: 'bard',
      duration: { type: 'endOfTurn', of: 'target' },
      modifiers: [],
      restrictions: { ignoresOpportunityAttacks: true },
    });
    f.invoke('combat:setMovement', {
      mapId: 'm1',
      tokenId: 't1',
      used: 30,
      path: [
        { x: 100, y: 100 },
        { x: 300, y: 100 },
      ],
    });

    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(combatOf(room).turns.e2?.reactionUsed ?? false).toBe(false);
  });

  it('действие «Уклонение» помечает ход и даёт помеху на атаки по токену', () => {
    const room = makeRoom(
      [
        makeToken('t1', { x: 100, y: 100, ac: '20', hpMax: '30', hpCurrent: 30, faction: 'ally' }),
        makeToken('t2', { attacks: [melee('Клыки', 'd20')], x: 150, y: 100, faction: 'enemy' }),
      ],
      {}
    );
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'dodge' });
    expect(room.scene.maps[0]!.tokens[0]!.effects.some((e) => e.name === 'Уклонение')).toBe(true);

    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    combatOf(room).currentIndex = 1;
    const rand = vi.spyOn(Math, 'random').mockReturnValueOnce(0.9).mockReturnValueOnce(0.1); // 19 и 3
    f.invoke('action:use', { mapId: 'm1', tokenId: 't2', actionId: 'attack', attackIndex: 0, targetIds: ['t1'] });
    rand.mockRestore();

    const attack = room.chat.find((m) => m.kind === 'roll' && m.rollKind === 'attack') as
      | { roll?: { total?: number } }
      | undefined;
    expect(attack?.roll?.total).toBe(3); // помеха: взят меньший бросок
    expect(room.scene.maps[0]!.tokens[0]!.hpCurrent).toBe(30);
  });

  it('Терпеливая оборона (фокус): помеха держится и после конца хода монаха', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, ac: '20', hpMax: '30', hpCurrent: 30, faction: 'ally' }),
        makeToken('t2', { attacks: [melee('Клыки', 'd20')], x: 150, y: 100, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = { ...casterSheet(), classes: [{ className: 'monk', level: 2 }], spells: [] };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [{ id: 'r1', key: 'monk:focus', name: 'Фокус', current: 2, max: 2, reset: 'short' }],
    };
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    const f2 = makeCtx(room, { dm: true });
    registerActionHandlers(f2.ctx);
    registerCombatHandlers(f2.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'class:monk:focus/patientDefense' });
    expect(room.scene.maps[0]!.tokens[0]!.effects.some((e) => e.name === 'Уклонение')).toBe(true);
    expect(room.resources.p1!.resources[0]!.current).toBe(1);

    f2.invoke('combat:endTurn', { mapId: 'm1' });
    expect(room.scene.maps[0]!.tokens[0]!.effects.some((e) => e.name === 'Уклонение')).toBe(true);

    const rand = vi.spyOn(Math, 'random').mockReturnValueOnce(0.9).mockReturnValueOnce(0.1); // 19 и 3
    f2.invoke('action:use', { mapId: 'm1', tokenId: 't2', actionId: 'attack', attackIndex: 0, targetIds: ['t1'] });
    rand.mockRestore();

    const attack = room.chat.find((m) => m.kind === 'roll' && m.rollKind === 'attack') as
      | { roll?: { total?: number } }
      | undefined;
    expect(attack?.roll?.total).toBe(3); // помеха
  });

  it('формулы «1d20…»/«D20…» не теряют помеху от Уклонения', () => {
    const room = makeRoom(
      [
        makeToken('t1', { x: 100, y: 100, ac: '20', hpMax: '30', hpCurrent: 30, faction: 'ally' }),
        makeToken('t2', {
          attacks: [
            {
              name: 'Бонк',
              hit: 'D20 + 3 + d4',
              damage: 'd8 + 3',
              damageType: 'bludgeoning',
              rangeType: 'melee',
              rangeNormal: 5,
              rangeLong: 0,
            },
          ],
          x: 150,
          y: 100,
          faction: 'enemy',
        }),
      ],
      {}
    );
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'dodge' });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    combatOf(room).currentIndex = 1;
    const rand = vi.spyOn(Math, 'random').mockReturnValueOnce(0.2).mockReturnValueOnce(0.9).mockReturnValueOnce(0.1);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't2', actionId: 'attack', attackIndex: 0, targetIds: ['t1'] });
    rand.mockRestore();

    const attack = room.chat.find((m) => m.kind === 'roll' && m.rollKind === 'attack') as
      | { roll?: { total?: number; dice?: { advantage?: string | null }[] } }
      | undefined;
    expect(attack?.roll?.dice?.[0]?.advantage).toBe('d');
    expect(attack?.roll?.total).toBe(5 + 3 + 1); // меньший d20 (5) + 3 + d4 (1)
  });

  it('Терпеливая оборона + «Щит» (Magic Initiate): помеха сохраняется в окне реакции', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, ac: '19', hpMax: '30', hpCurrent: 30, faction: 'ally' }),
        makeToken('t2', { attacks: [melee('Клыки', 'd20')], x: 150, y: 100, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, int: 16 },
      ac: '19',
      classes: [{ className: 'monk', level: 2 }],
      spells: [],
      choices: [
        { kind: 'feat', key: 'XPHB:magicInitiate', list: 'wizard', ability: 'int', spell: 'XPHB:Shield' },
      ],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        { id: 'r1', key: 'monk:focus', name: 'Фокус', current: 2, max: 2, reset: 'short' },
        {
          id: 'r2',
          key: 'feat:XPHB:magicInitiate:freeCast',
          name: 'Magic Initiate: каст без ячейки',
          current: 1,
          max: 1,
          reset: 'long',
        },
      ],
    };
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    const f2 = makeCtx(room, { dm: true });
    registerActionHandlers(f2.ctx);
    registerCombatHandlers(f2.ctx);
    registerReactionHandlers(f2.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'class:monk:focus/patientDefense' });
    f2.invoke('combat:endTurn', { mapId: 'm1' });

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.9); // оба d20 = 19 — попадание
    f2.invoke('action:use', { mapId: 'm1', tokenId: 't2', actionId: 'attack', attackIndex: 0, targetIds: ['t1'] });
    rand.mockRestore();

    const attack = room.chat.find((m) => m.kind === 'roll' && m.rollKind === 'attack') as
      | { roll?: { total?: number; dice?: { advantage?: string | null }[] } }
      | undefined;
    expect(attack?.roll?.dice?.[0]?.advantage).toBe('d'); // помеха на броске

    const offer = pendingOffers('TEST').find((o) => o.options.some((op) => op.id === 'spell:XPHB:Shield'));
    expect(offer).toBeDefined();
    const f3 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f3.ctx);
    f3.invoke('reaction:respond', { id: offer!.id, optionId: 'spell:XPHB:Shield' });
    expect(room.scene.maps[0]!.tokens[0]!.effects.some((e) => e.sourceKey === 'XPHB:Shield')).toBe(true);
    expect(room.resources.p1!.resources.find((r) => r.key === 'feat:XPHB:magicInitiate:freeCast')!.current).toBe(0);
    expect(room.scene.maps[0]!.tokens[0]!.hpCurrent).toBe(30); // AC 19 + 5 → урона нет
  });

  it('после урона открывается окно Hellish Rebuke и бьёт по атакующему', () => {
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [melee()], hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
        makeToken('t2', { libraryItemId: 'lib2', ac: '10', hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    room.sheets.p1 = { ...casterSheet(), ac: '10', spells: [{ key: 'XPHB:Hellish Rebuke', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 1, current: 1, max: 1 }] };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5); // без фляков на d20
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    expect(room.resources.p1!.hp.current).toBeLessThan(30);
    const offers = pendingOffers('TEST');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.trigger).toBe('damage');
    expect(offers[0]!.options.map((o) => o.id)).toContain('spell:XPHB:Hellish Rebuke');

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offers[0]!.id, optionId: 'spell:XPHB:Hellish Rebuke' });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[0]!.hpCurrent).toBeLessThan(30);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(0);
  });

  it('Невероятное уклонение уменьшает урон вдвое', () => {
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [melee('Меч', 'd20')] }),
        makeToken('t2', { libraryItemId: 'lib2', ac: '16', hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    room.sheets.p1 = {
      ...casterSheet(),
      ac: '16',
      classes: [{ className: 'rogue', level: 5 }],
      spells: [],
    };
    room.resources.p1 = { ...casterResources(), spellSlots: [] };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 = 17 (попадание), d8 = 7
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    const offers = pendingOffers('TEST');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.options.map((o) => o.id)).toContain('feature:rogue:uncannyDodge');

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offers[0]!.id, optionId: 'feature:rogue:uncannyDodge' });
    rand.mockRestore();

    expect(room.resources.p1!.hp.current).toBe(27); // floor(7 / 2)
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);
  });

  it('Парирование тратит кость превосходства и снижает урон (Сила или Ловкость на выбор)', () => {
    const heavy: AttackEntry = { ...melee('Меч', 'd20'), damage: '3d8' };
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [heavy] }),
        makeToken('t2', { libraryItemId: 'lib2', ac: '16', hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, str: 16, dex: 12 },
      ac: '16',
      classes: [{ className: 'fighter', level: 5, subclass: 'battleMaster' }],
      choices: [
        { kind: 'maneuver', key: 'XPHB:Parry' },
        { kind: 'maneuver', key: 'XPHB:Riposte' },
      ],
      spells: [],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'fighter.battleMaster:superiorityDice',
          name: 'Кости превосходства',
          current: 4,
          max: 4,
          reset: 'short',
        },
      ],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 = 17 (попадание), d8 = 7
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    const offers = pendingOffers('TEST');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.options.map((o) => o.id)).toContain('feature:fighter.battleMaster:parry');

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offers[0]!.id, optionId: 'feature:fighter.battleMaster:parry' });
    rand.mockRestore();

    // Урон 3d8 = 21; Парирование: кость d8 = 7 + мод Силы 3 (лучше Ловкости 1) = 10 → 11 урона.
    expect(room.resources.p1!.hp.current).toBe(19);
    expect(room.resources.p1!.resources[0]!.current).toBe(3);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);
    const parryMsg = room.chat.find((m) => m.kind === 'roll' && m.labelParams?.subject?.startsWith('Парирование'));
    expect(parryMsg?.kind === 'roll' ? parryMsg.labelParams?.subject : undefined).toBe('Парирование (−10 урона)');
  });

  it('Парирование не предлагается против дальнобойной атаки', () => {
    const bow: AttackEntry = { ...melee('Лук', 'd20'), rangeType: 'ranged', rangeNormal: 150 };
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [bow], x: 100, y: 100 }),
        makeToken('t2', { libraryItemId: 'lib2', ac: '16', hpMax: '30', hpCurrent: 30, x: 300, y: 100 }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    room.sheets.p1 = {
      ...casterSheet(),
      ac: '16',
      classes: [{ className: 'fighter', level: 5, subclass: 'battleMaster' }],
      choices: [
        { kind: 'maneuver', key: 'XPHB:Parry' },
        { kind: 'maneuver', key: 'XPHB:Riposte' },
      ],
      spells: [],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'fighter.battleMaster:superiorityDice',
          name: 'Кости превосходства',
          current: 4,
          max: 4,
          reset: 'short',
        },
      ],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 = 17 (попадание), d8 = 7
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    expect(pendingOffers('TEST').some((o) => o.options.some((op) => op.id === 'feature:fighter.battleMaster:parry'))).toBe(
      false
    );
    expect(room.resources.p1!.hp.current).toBe(23); // 30 − 7: урон не снижен
  });

  it('наездники: Божественная ярость (+1d6+полуровень) — один раз за ход', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'barbarian', subclass: 'zealot', level: 4 }],
      spells: [],
    };
    room.resources.p1 = { ...casterResources(), spellSlots: [], resources: [] };
    const tk = room.scene.maps[0]!.tokens[0]!;
    tk.effects = [
      {
        id: 'rage',
        name: 'Rage',
        sourceKey: 'class:barbarian:rage',
        sourceId: tk.id,
        duration: { type: 'rounds', rounds: 10 },
        modifiers: [],
      },
    ];
    const f = makeCtx(room, { playerId: 'p1' });

    const first = applyAttackRiders(f.ctx, room, tk, 'm1');
    expect(first.expr).toBe('1d6radiant+2radiant');
    expect(first.notes).toHaveLength(1);
    expect(applyAttackRiders(f.ctx, room, tk, 'm1').expr).toBe('');
  });

  it('Псионический удар: окно после попадания тратит кость пси-энергии', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1' }), makeToken('t2', { hpMax: '30', hpCurrent: 30, ac: '5' })],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, int: 16 },
      classes: [{ className: 'fighter', subclass: 'psiWarrior', level: 3 }],
      spells: [],
      attacks: [
        {
          name: 'Меч',
          hit: 'd20',
          damage: '1d8',
          damageType: 'slashing',
          rangeType: 'melee',
          rangeNormal: 5,
          rangeLong: 0,
        },
      ],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'fighter.psiWarrior:psionicEnergyDice',
          name: 'Кости пси-энергии',
          current: 4,
          max: 4,
          reset: 'short',
        },
      ],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.9); // d20 19, d8 8, d6 6
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'rider:fighter.psiWarrior:psionicStrike')
    );
    expect(offer).toBeDefined();

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offer!.id, optionId: 'rider:fighter.psiWarrior:psionicStrike' });
    rand.mockRestore();

    expect(room.resources.p1!.resources[0]!.current).toBe(3);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(13); // 30 − (8 + 1d6 6 + Инт 3)
  });

  it('Щит духов союзника снижает урон атаки', () => {
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [melee('Меч', 'd20')], x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
        makeToken('t3', { libraryItemId: 'lib2', x: 200, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p2: 'lib2' }
    );
    room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
    room.sheets.p2 = {
      ...casterSheet(),
      classes: [{ className: 'barbarian', level: 6, subclass: 'ancestralGuardian' }],
      spells: [],
    };
    room.resources.p2 = casterResources();
    combatOf(room).entries.push({ id: 'e3', tokenId: 't3', name: 'T3', imageUrl: '', initiative: 5, bonus: '' });
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 17 (попадение), 1d8 7, 2d6 10
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    const shield = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'feature:barbarian.ancestralGuardian:spiritShield')
    );
    expect(shield).toBeDefined();

    const f2 = makeCtx(room, { playerId: 'p2' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: shield!.id, optionId: 'feature:barbarian.ancestralGuardian:spiritShield' });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30); // 7 − 10 → 0
    expect(combatOf(room).turns.e3!.reactionUsed).toBe(true);
  });

  it('Возмездие: реакция-атака по ударившему в 5 фт', () => {
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [melee('Меч', 'd20')], x: 100, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t2', { libraryItemId: 'lib2', x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'barbarian', level: 10, subclass: 'berserker' }],
      spells: [],
      attacks: [melee('Топор')],
    };
    room.resources.p1 = { ...casterResources(), spellSlots: [], resources: [] };
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'T2', imageUrl: '', initiative: 5, bonus: '' });
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8);
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    const offers = pendingOffers('TEST');
    expect(offers.some((o) => o.options.some((op) => op.id === 'feature:barbarian.berserker:retaliation'))).toBe(true);

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offers[0]!.id, optionId: 'feature:barbarian.berserker:retaliation' });
    rand.mockRestore();

    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'attack' && m.author === 't2')).toBe(true);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);
  });

  it('Направленный удар: +10 к своему промаху без реакции, попадание и урон', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '15' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 3, subclass: 'war' }],
      spells: [],
      attacks: [melee('Молот', 'd20+5')],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'cleric:channelDivinity',
          name: 'Проведение божественности',
          current: 2,
          max: 2,
          reset: 'short',
        },
      ],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.3); // d20 = 7 (промах), d8 = 3
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'feature:cleric.war:guidedStrike:self')
    );
    expect(offer).toBeDefined();

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offer!.id, optionId: 'feature:cleric.war:guidedStrike:self' });
    rand.mockRestore();


    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(27); // 12 + 10 ≥ AC 15 → 1d8 3
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
    expect(combatOf(room).turns.e1!.reactionUsed).toBe(false);
  });

  it('Направленный удар не срабатывает на натуральной 1 (автопромах)', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '15' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 3, subclass: 'war' }],
      spells: [],
      attacks: [melee('Молот', 'd20+5')],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'cleric:channelDivinity',
          name: 'Проведение божественности',
          current: 2,
          max: 2,
          reset: 'short',
        },
      ],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0); // d20 = 1 — автопромах
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
    expect(room.resources.p1!.resources[0]!.current).toBe(2);
  });

  it('Направленный удар не срабатывает на натуральной 1 у заклинательной атаки', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '15' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 3, subclass: 'war' }],
      spells: [{ key: 'XPHB:Fire Bolt', className: 'cleric' }],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'cleric:channelDivinity',
          name: 'Проведение божественности',
          current: 2,
          max: 2,
          reset: 'short',
        },
      ],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0); // d20 = 1 — автопромах
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fire Bolt',
      targetIds: ['t2'],
    });
    rand.mockRestore();

    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
    expect(room.resources.p1!.resources[0]!.current).toBe(2);
  });

  it('Направленный удар после Щита: попадание стало промахом — окно промаха и +10', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t2', {
          x: 150,
          y: 100,
          hpMax: '30',
          hpCurrent: 30,
          ac: '15',
          statblock: {
            abilities,
            spellcasting: { ability: 'int', spells: ['XPHB:Shield'], slots: [{ level: 1, max: 1, current: 1 }] },
          },
        }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 3, subclass: 'war' }],
      spells: [],
      attacks: [melee('Молот', 'd20')],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'cleric:channelDivinity',
          name: 'Проведение божественности',
          current: 2,
          max: 2,
          reset: 'short',
        },
      ],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 = 17 (попадание), d8 = 7
    // DM в комнате нужен для аудитории реакции неуправляемой цели (Щит).
    const dmg = makeCtx(room, { dm: true });
    registerReactionHandlers(dmg.ctx);
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    const shield = pendingOffers('TEST').find((o) => o.trigger === 'attackHit')!;
    expect(shield.options.map((o) => o.id)).toContain('spell:XPHB:Shield');
    dmg.invoke('reaction:respond', { id: shield.id, optionId: 'spell:XPHB:Shield' });

    const miss = pendingOffers('TEST').find((o) => o.trigger === 'attackMiss');
    expect(miss).toBeDefined();
    expect(miss!.options.map((o) => o.id)).toContain('feature:cleric.war:guidedStrike:self');

    dmg.invoke('reaction:respond', { id: miss!.id, optionId: 'feature:cleric.war:guidedStrike:self' });
    rand.mockRestore();

    // 17 + 10 ≥ AC 20 после Щита — попадание и урон 1d8 (7).
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(23);
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
  });

  it('Кость вдохновения и Направленный удар — одна панель с обеими опциями', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '15' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [
        { className: 'bard', level: 3 },
        { className: 'cleric', level: 3, subclass: 'war' },
      ],
      spells: [],
      attacks: [melee('Молот', 'd20+5')],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'cleric:channelDivinity',
          name: 'Проведение божественности',
          current: 2,
          max: 2,
          reset: 'short',
        },
      ],
    };
    room.scene.maps[0]!.tokens[0]!.effects = [
      {
        id: 'bi1',
        name: 'Бардовское вдохновение (d6)',
        sourceKey: 'class:bard:bardicInspiration',
        sourceId: 'bard',
        duration: { type: 'rounds', rounds: 600 },
        modifiers: [],
        bonusDie: '1d6',
      },
    ];
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.3); // d20 = 7 — промах
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    const offers = pendingOffers('TEST');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.options.map((o) => o.id)).toEqual(
      expect.arrayContaining(['feature:cleric.war:guidedStrike:self', 'bonusdie:bi1'])
    );

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offers[0]!.id, optionId: null });
  });

  it('Absorb Elements уменьшает урон и даёт сопротивление типу', () => {
    const room = makeRoom(
      [
        makeToken('t1', {
          hpMax: '40',
          hpCurrent: 40,
          attacks: [
            {
              name: 'Огонь',
              hit: 'd20',
              damage: '1d8',
              damageType: 'fire',
              rangeType: 'melee',
              rangeNormal: 5,
              rangeLong: 0,
            },
          ],
        }),
        makeToken('t2', {
          libraryItemId: 'lib2',
          ac: '10',
          hpMax: '30',
          hpCurrent: 30,
          attacks: [
            {
              name: 'Копьё',
              hit: 'd20',
              damage: '1d6',
              damageType: 'piercing',
              rangeType: 'melee',
              rangeNormal: 5,
              rangeLong: 0,
            },
          ],
        }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    room.sheets.p1 = { ...casterSheet(), ac: '10', spells: [{ key: 'XGE:Absorb Elements', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 1, current: 1, max: 1 }] };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 = 17, 1d8 = 7
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    const offers = pendingOffers('TEST');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.options.map((o) => o.id)).toContain('spell:XGE:Absorb Elements');

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offers[0]!.id, optionId: 'spell:XGE:Absorb Elements' });
    rand.mockRestore();

    const defender = room.scene.maps[0]!.tokens[1]!;
    expect(room.resources.p1!.hp.current).toBe(27); // floor(7 / 2)
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(0);
    expect(
      defender.effects.some(
        (e) => e.sourceKey === 'XGE:Absorb Elements' && e.modifiers.some((m) => m.filter?.damageType === 'fire')
      )
    ).toBe(true);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);

    // Заряд: +1d6 типом огня по оружейным атакам ближнего боя, сгорает на броске.
    const charge = defender.effects.find((e) => e.consumeOnAttackRoll);
    expect(charge?.modifiers.find((m) => m.mode === 'add')?.value).toBe('1d6fire');
    const rand2 = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 = 17, 1d6 = 5, 1d6 = 5
    const f3 = makeCtx(room, { playerId: 'p1' });
    resolveWeaponAttack(f3.ctx, {
      attacker: defender,
      attackerMapId: 'm1',
      target: room.scene.maps[0]!.tokens[0]!,
      targetMapId: 'm1',
      attack: defender.attacks[0]!,
      author: 'A',
      ignoreRange: true,
    });
    rand2.mockRestore();
    expect(room.scene.maps[0]!.tokens[0]!.hpCurrent).toBe(30); // 40 − (5 колющим + 5 огнём)
    expect(defender.effects.some((e) => e.consumeOnAttackRoll)).toBe(false);
  });

  it('Counterspell отменяет каст', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 0, y: 0, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 0, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
        makeToken('t3', { libraryItemId: 'lib3', x: 0, y: 100, faction: 'enemy' }),
      ],
      { p1: 'lib1', p2: 'lib3' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    combatOf(room).entries.push({ id: 'e3', tokenId: 't3', name: 'C', imageUrl: '', initiative: 4, bonus: '' });
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Fireball', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 3, current: 1, max: 1 }] };
    room.sheets.p2 = { ...casterSheet(), spells: [{ key: 'XPHB:Counterspell', className: 'wizard' }] };
    room.resources.p2 = { ...casterResources(), spellSlots: [{ level: 3, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 100, y: 0 },
    });

    // Каст ещё не разрешён: цель невредима, открыто окно Counterspell.
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
    const offers = pendingOffers('TEST');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.options.map((o) => o.id)).toContain('spell:XPHB:Counterspell');

    const f2 = makeCtx(room, { playerId: 'p2' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offers[0]!.id, optionId: 'spell:XPHB:Counterspell' });

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'spells.countered')).toBe(true);
    expect(combatOf(room).turns.e3!.reactionUsed).toBe(true);
    expect(room.resources.p2!.spellSlots[0]!.current).toBe(0);
  });

  it('Counterspell без ячейки 3 круга уходит в апкаст и отменяет каст', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 0, y: 0, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 0, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
        makeToken('t3', { libraryItemId: 'lib3', x: 0, y: 100, faction: 'enemy' }),
      ],
      { p1: 'lib1', p2: 'lib3' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    combatOf(room).entries.push({ id: 'e3', tokenId: 't3', name: 'C', imageUrl: '', initiative: 4, bonus: '' });
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Fireball', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 3, current: 1, max: 1 }] };
    room.sheets.p2 = { ...casterSheet(), spells: [{ key: 'XPHB:Counterspell', className: 'wizard' }] };
    room.resources.p2 = {
      ...casterResources(),
      spellSlots: [
        { level: 3, current: 0, max: 1 },
        { level: 4, current: 1, max: 1 },
      ],
    };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 100, y: 0 },
    });

    const offers = pendingOffers('TEST');
    expect(offers[0]!.options.map((o) => o.id)).toContain('spell:XPHB:Counterspell');

    const f2 = makeCtx(room, { playerId: 'p2' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offers[0]!.id, optionId: 'spell:XPHB:Counterspell' });

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'spells.countered')).toBe(true);
    expect(room.resources.p2!.spellSlots[1]!.current).toBe(0);
    expect(room.resources.p2!.spellSlots[0]!.current).toBe(0);
  });

  it('Counterspell: стена между кастером и реактором — окна нет', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 0, y: 0, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 0, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
        makeToken('t3', { libraryItemId: 'lib3', x: 0, y: 100, faction: 'enemy' }),
      ],
      { p1: 'lib1', p2: 'lib3' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    combatOf(room).entries.push({ id: 'e3', tokenId: 't3', name: 'C', imageUrl: '', initiative: 4, bonus: '' });
    room.scene.maps[0]!.walls = [{ id: 'w1', x1: -20, y1: 50, x2: 20, y2: 50, kind: 'wall', open: false }];
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Fireball', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 3, current: 1, max: 1 }] };
    room.sheets.p2 = { ...casterSheet(), spells: [{ key: 'XPHB:Counterspell', className: 'wizard' }] };
    room.resources.p2 = { ...casterResources(), spellSlots: [{ level: 3, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 100, y: 0 },
    });

    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(combatOf(room).turns.e3?.reactionUsed ?? false).toBe(false);
    expect(room.resources.p2!.spellSlots[0]!.current).toBe(1);
  });

  it('Counterspell: невидимого кастера контрит только видящий (See Invisibility)', () => {
    const build = (sees: boolean) => {
      const room = makeRoom(
        [
          makeToken('t1', { libraryItemId: 'lib1', x: 0, y: 0, faction: 'ally' }),
          makeToken('t2', { x: 100, y: 0, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
          makeToken('t3', { libraryItemId: 'lib3', x: 0, y: 100, faction: 'enemy' }),
        ],
        { p1: 'lib1', p2: 'lib3' }
      );
      room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
      room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
      combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
      combatOf(room).entries.push({ id: 'e3', tokenId: 't3', name: 'C', imageUrl: '', initiative: 4, bonus: '' });
      room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Fireball', className: 'wizard' }] };
      room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 3, current: 1, max: 1 }] };
      room.sheets.p2 = { ...casterSheet(), spells: [{ key: 'XPHB:Counterspell', className: 'wizard' }] };
      room.resources.p2 = { ...casterResources(), spellSlots: [{ level: 3, current: 1, max: 1 }] };
      const tokens = room.scene.maps[0]!.tokens;
      tokens[0]!.conditions = [{ key: 'invisible', name: 'Невидим', rounds: null }];
      if (sees) {
        tokens[2]!.effects = [
          { id: 'see', name: 'See Invisibility', duration: { type: 'permanent' }, modifiers: [], seesInvisible: true },
        ];
      }
      const f = makeCtx(room, { playerId: 'p1' });
      registerSpellHandlers(f.ctx);
      registerReactionHandlers(f.ctx);
      f.invoke('spell:cast', {
        mapId: 'm1',
        tokenId: 't1',
        spellKey: 'XPHB:Fireball',
        slotLevel: 3,
        origin: { x: 100, y: 0 },
      });
      return { room, offers: pendingOffers('TEST') };
    };

    const blind = build(false);
    expect(blind.offers).toHaveLength(0);

    const seeing = build(true);
    expect(seeing.offers).toHaveLength(1);
    expect(seeing.offers[0]!.options.map((o) => o.id)).toContain('spell:XPHB:Counterspell');
    const dm = makeCtx(seeing.room, { dm: true });
    registerReactionHandlers(dm.ctx);
    dm.invoke('reaction:respond', { id: seeing.offers[0]!.id, optionId: null });
    expect(pendingOffers(seeing.room.code)).toHaveLength(0);
  });

  it('Цепочка окон: промах → Guided Strike → Shield → Counterspell, атака проходит', () => {
    const axe: AttackEntry = {
      name: 'Секира',
      hit: 'd20+1',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally', attacks: [axe] }),
        makeToken('t2', { libraryItemId: 'lib2', x: 100, y: 150, faction: 'ally' }),
        makeToken('t3', { libraryItemId: 'lib3', x: 200, y: 100, faction: 'ally' }),
        makeToken('t4', {
          x: 150,
          y: 100,
          faction: 'enemy',
          ac: '20',
          hpMax: '30',
          hpCurrent: 30,
          statblock: {
            abilities,
            spellcasting: { ability: 'int', spells: ['XPHB:Shield'], slots: [{ level: 1, max: 1, current: 1 }] },
          },
        }),
      ],
      { p1: 'lib1', p2: 'lib2', p3: 'lib3' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
    room.players.push({ id: 'p3', name: 'P3', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push(
      { id: 'e1', tokenId: 't1', name: 'A', imageUrl: '', initiative: 20, bonus: '' },
      { id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 15, bonus: '' },
      { id: 'e3', tokenId: 't3', name: 'C', imageUrl: '', initiative: 10, bonus: '' },
      { id: 'e4', tokenId: 't4', name: 'D', imageUrl: '', initiative: 5, bonus: '' }
    );
    room.sheets.p1 = { ...casterSheet(), classes: [{ className: 'barbarian', level: 5 }], spells: [], attacks: [axe] };
    room.resources.p1 = { ...casterResources(), spellSlots: [] };
    room.sheets.p2 = { ...casterSheet(), classes: [{ className: 'cleric', level: 6, subclass: 'war' }], spells: [] };
    room.resources.p2 = {
      ...casterResources(),
      spellSlots: [],
      resources: [{ id: 'cd1', key: 'cleric:channelDivinity', name: 'Проведение', current: 1, max: 1, reset: 'short' }],
    };
    room.sheets.p3 = { ...casterSheet(), spells: [{ key: 'XPHB:Counterspell', className: 'wizard' }] };
    room.resources.p3 = { ...casterResources(), spellSlots: [{ level: 3, current: 1, max: 1 }] };

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.4); // d20 9: промах по 20; после +10 — 20 (попадание); 1d8 = 4
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t4'] });

    // 1. Промах — Направленный удар клирика.
    const guided = pendingOffers('TEST')[0]!;
    expect(guided.trigger).toBe('attackMiss');
    expect(guided.tokenName).toBe('t2');
    f.invoke('reaction:respond', { id: guided.id, optionId: 'feature:cleric.war:guidedStrike' });

    // 2. +10 превратил промах в попадание — щит монстра.
    const shield = pendingOffers('TEST')[0]!;
    expect(shield.trigger).toBe('attackHit');
    expect(shield.tokenName).toBe('t4');
    expect(shield.options.map((o) => o.id)).toContain('spell:XPHB:Shield');
    f.invoke('reaction:respond', { id: shield.id, optionId: 'spell:XPHB:Shield' });

    // 3. Реакционный каст щита отменяют Counterspell'ом визарда.
    const counter = pendingOffers('TEST')[0]!;
    expect(counter.trigger).toBe('spellCast');
    expect(counter.tokenName).toBe('t3');
    expect(counter.options.map((o) => o.id)).toContain('spell:XPHB:Counterspell');
    f.invoke('reaction:respond', { id: counter.id, optionId: 'spell:XPHB:Counterspell' });
    rand.mockRestore();

    // Щит отменён — атака проходит с полным уроном.
    expect(room.scene.maps[0]!.tokens[3]!.hpCurrent).toBe(26);
    expect(room.resources.p3!.spellSlots[0]!.current).toBe(0);
    expect(combatOf(room).turns.e3!.reactionUsed).toBe(true);
    expect(room.resources.p2!.resources[0]!.current).toBe(0);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'spells.countered')).toBe(true);
    expect(pendingOffers('TEST')).toHaveLength(0);
  });

  it('Counterspell: по союзному кастеру не предлагается, по враждебному — да', () => {
    const build = (reactorFaction: 'ally' | 'enemy') => {
      const room = makeRoom(
        [
          makeToken('t1', { libraryItemId: 'lib1', x: 0, y: 0, faction: 'ally', isPlayerToken: false }),
          makeToken('t2', { x: 100, y: 0, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
          makeToken('t3', { libraryItemId: 'lib3', x: 0, y: 100, faction: reactorFaction, isPlayerToken: true }),
        ],
        { p1: 'lib1', p2: 'lib3' }
      );
      room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
      room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
      combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
      combatOf(room).entries.push({ id: 'e3', tokenId: 't3', name: 'C', imageUrl: '', initiative: 4, bonus: '' });
      room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Fireball', className: 'wizard' }] };
      room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 3, current: 1, max: 1 }] };
      room.sheets.p2 = { ...casterSheet(), spells: [{ key: 'XPHB:Counterspell', className: 'wizard' }] };
      room.resources.p2 = { ...casterResources(), spellSlots: [{ level: 3, current: 1, max: 1 }] };
      return room;
    };

    const allied = build('ally');
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const f1 = makeCtx(allied, { playerId: 'p1' });
    registerSpellHandlers(f1.ctx);
    registerReactionHandlers(f1.ctx);
    f1.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 100, y: 0 },
    });

    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(allied.scene.maps[0]!.tokens[1]!.hpCurrent).toBeLessThan(30); // союзный каст разрешён

    const hostile = build('enemy');
    const f2 = makeCtx(hostile, { playerId: 'p1' });
    registerSpellHandlers(f2.ctx);
    registerReactionHandlers(f2.ctx);
    f2.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 100, y: 0 },
    });
    rand.mockRestore();

    const offers = pendingOffers('TEST');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.options.map((o) => o.id)).toContain('spell:XPHB:Counterspell');
    expect(hostile.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30); // каст ждёт ответа

    const f3 = makeCtx(hostile, { playerId: 'p2' });
    registerReactionHandlers(f3.ctx);
    f3.invoke('reaction:respond', { id: offers[0]!.id, optionId: null });
  });

  it('Ослепляющая вспышка даёт помеху до броска и отменяет попадание', () => {
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [melee('Меч', 'd20')] }),
        makeToken('t2', { libraryItemId: 'lib2', ac: '16', hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    room.sheets.p1 = {
      ...casterSheet(),
      ac: '16',
      classes: [{ className: 'cleric', level: 1, subclass: 'light' }],
      spells: [],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'cleric.light:wardingFlare',
          name: 'Ослепляющая вспышка',
          current: 2,
          max: 2,
          reset: 'long',
        },
      ],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValueOnce(0.9).mockReturnValueOnce(0.1); // 19 и 3
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    // Броска ещё не было — открыто окно до атаки.
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'attack')).toBe(false);
    const offers = pendingOffers('TEST');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.trigger).toBe('attackRoll');
    expect(offers[0]!.options.map((o) => o.id)).toContain('feature:cleric.light:wardingFlare');

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offers[0]!.id, optionId: 'feature:cleric.light:wardingFlare' });
    rand.mockRestore();

    const attack = room.chat.find((m) => m.kind === 'roll' && m.rollKind === 'attack') as
      | { roll?: { total?: number } }
      | undefined;
    expect(attack?.roll?.total).toBe(3); // с помехой взят меньший бросок
    expect(room.resources.p1!.hp.current).toBe(30);
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);
  });

  it('Ответный удар после промаха бьёт по атакующему с костью превосходства', () => {
    const room = makeRoom(
      [
        makeToken('t1', { attacks: [melee('Меч', 'd20+1')], hpMax: '30', hpCurrent: 30 }),
        makeToken('t2', { libraryItemId: 'lib2', ac: '16', hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    room.sheets.p1 = {
      ...casterSheet(),
      ac: '16',
      classes: [{ className: 'fighter', level: 5, subclass: 'battleMaster' }],
      choices: [
        { kind: 'maneuver', key: 'XPHB:Parry' },
        { kind: 'maneuver', key: 'XPHB:Riposte' },
      ],
      spells: [],
      attacks: [melee('Рапира')],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'fighter.battleMaster:superiorityDice',
          name: 'Кости превосходства',
          current: 4,
          max: 4,
          reset: 'short',
        },
      ],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.1); // d20 = 3, d8 = 1
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    const offers = pendingOffers('TEST');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.trigger).toBe('attackMiss');
    expect(offers[0]!.options.map((o) => o.id)).toContain('feature:fighter.battleMaster:riposte');

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offers[0]!.id, optionId: 'feature:fighter.battleMaster:riposte' });
    rand.mockRestore();

    // Ответный удар (d20+20) попал: 1d8 + кость 1d8 = 2 при моке.
    expect(room.scene.maps[0]!.tokens[0]!.hpCurrent).toBe(28);
    expect(room.resources.p1!.resources[0]!.current).toBe(3);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'attack' && m.author === 't2')).toBe(true);
  });

  it('Ответный удар — полная атака: Shield цели отыгрывает до завершения окна промаха', () => {
    const room = makeRoom(
      [
        makeToken('t1', {
          attacks: [melee('Меч', 'd20+1')],
          hpMax: '30',
          hpCurrent: 30,
          ac: '20',
          statblock: {
            abilities,
            spellcasting: { ability: 'int', spells: ['XPHB:Shield'], slots: [{ level: 1, max: 1, current: 1 }] },
          },
        }),
        makeToken('t2', { libraryItemId: 'lib2', ac: '16', hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    room.sheets.p1 = {
      ...casterSheet(),
      ac: '16',
      classes: [{ className: 'fighter', level: 5, subclass: 'battleMaster' }],
      choices: [
        { kind: 'maneuver', key: 'XPHB:Parry' },
        { kind: 'maneuver', key: 'XPHB:Riposte' },
      ],
      spells: [],
      attacks: [melee('Рапира')],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'fighter.battleMaster:superiorityDice',
          name: 'Кости превосходства',
          current: 4,
          max: 4,
          reset: 'short',
        },
      ],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.1); // d20 = 3: первый промах, ответный — 23
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    const riposte = pendingOffers('TEST')[0]!;
    expect(riposte.options.map((o) => o.id)).toContain('feature:fighter.battleMaster:riposte');

    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: riposte.id, optionId: 'feature:fighter.battleMaster:riposte' });
    rand.mockRestore();

    // Ответный удар (23) попал бы, но цель отвечает Shield — дочернее окно до конца промаха.
    const shield = pendingOffers('TEST')[0]!;
    expect(shield.trigger).toBe('attackHit');
    expect(shield.tokenName).toBe('t1');
    expect(shield.options.map((o) => o.id)).toContain('spell:XPHB:Shield');

    f.invoke('reaction:respond', { id: shield.id, optionId: 'spell:XPHB:Shield' });

    expect(room.scene.maps[0]!.tokens[0]!.hpCurrent).toBe(30); // Shield: +5 AC, урона нет
    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(combatOf(room).turns.e1!.reactionUsed).toBe(true);
  });

  it('в режиме тестов окно NPC видят все игроки и может ответить любой', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', {
          x: 150,
          y: 100,
          faction: 'enemy',
          attacks: [melee('Клыки')],
          statblock: {
            abilities,
            spellcasting: { ability: 'wis', spells: ['XPHB:Shield'], slots: [{ level: 1, max: 1, current: 1 }] },
          },
        }),
      ],
      { p1: 'lib1' }
    );
    room.testMode = true;
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
    room.resources.p1 = casterResources();
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    const f = makeCtx(room, { playerId: 'p1' });
    registerCombatHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('combat:setMovement', {
      mapId: 'm1',
      tokenId: 't1',
      used: 30,
      path: [
        { x: 100, y: 100 },
        { x: 300, y: 100 },
      ],
    });

    const offers = pendingOffers('TEST');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.options.map((o) => o.id)).toContain('opportunity');

    const f2 = makeCtx(room, { playerId: 'p2' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: offers[0]!.id, optionId: 'opportunity' });

    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'attack' && m.author === 't2')).toBe(true);
  });
});

describe('очередь окон реакций (R6.5)', () => {
  it('второй триггер ждёт в очереди и открывается после первого', () => {
    const room = makeRoom([makeToken('t1'), makeToken('t2')], { p1: 'lib1' });
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    const f = makeCtx(room, { playerId: 'p1', dm: true });
    registerReactionHandlers(f.ctx);

    const t1 = room.scene.maps[0]!.tokens[0]!;
    const t2 = room.scene.maps[0]!.tokens[1]!;
    const resumed: string[] = [];
    const offer = (token: typeof t1, name: string) => ({
      token,
      audience: ['p1'],
      options: [{ id: 'op', name, kind: 'opportunity' as const }],
    });

    const first = openReactionWindow(f.ctx, room, {
      mapId: 'm1',
      trigger: 'leaveReach',
      sourceName: 'A',
      offers: [offer(t1, 'OA1')],
      done: () => resumed.push('first'),
    });
    const second = openReactionWindow(f.ctx, room, {
      mapId: 'm1',
      trigger: 'damage',
      sourceName: 'B',
      offers: [offer(t2, 'OA2')],
      done: () => resumed.push('second'),
    });

    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(pendingOffers('TEST')).toHaveLength(1);
    expect(pendingOffers('TEST')[0]!.options[0]!.name).toBe('OA1');

    f.invoke('reaction:respond', { id: pendingOffers('TEST')[0]!.id, optionId: null });
    expect(resumed).toEqual(['first']);
    expect(pendingOffers('TEST')).toHaveLength(1);
    expect(pendingOffers('TEST')[0]!.options[0]!.name).toBe('OA2');

    f.invoke('reaction:respond', { id: pendingOffers('TEST')[0]!.id, optionId: null });
    expect(resumed).toEqual(['first', 'second']);
    expect(pendingOffers('TEST')).toHaveLength(0);
  });

  it('очередь идёт по инициативе, вне боя — порядок карты', () => {
    const room = makeRoom([makeToken('t1', { name: 'Низ' }), makeToken('t2', { name: 'Верх' })], { p1: 'lib1' });
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    combatOf(room).entries.push(
      { id: 'e1', tokenId: 't1', name: 'Низ', imageUrl: '', initiative: 5, bonus: '' },
      { id: 'e2', tokenId: 't2', name: 'Верх', imageUrl: '', initiative: 20, bonus: '' }
    );
    const f = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f.ctx);
    const tokens = room.scene.maps[0]!.tokens;
    const offer = (token: (typeof tokens)[number], name: string) => ({
      token,
      audience: ['p1'],
      options: [{ id: 'op', name, kind: 'opportunity' as const }],
    });

    openReactionWindow(f.ctx, room, {
      mapId: 'm1',
      trigger: 'leaveReach',
      sourceName: 'A',
      offers: [offer(tokens[0]!, 'OA-низ'), offer(tokens[1]!, 'OA-верх')],
    });

    expect(pendingOffers('TEST')[0]!.tokenName).toBe('Верх');
    f.invoke('reaction:respond', { id: pendingOffers('TEST')[0]!.id, optionId: null });
    expect(pendingOffers('TEST')[0]!.tokenName).toBe('Низ');
    f.invoke('reaction:respond', { id: pendingOffers('TEST')[0]!.id, optionId: null });
    expect(pendingOffers('TEST')).toHaveLength(0);
  });

  it('зрителям окно приходит неактивным без вариантов, отвечать они не могут', () => {
    const room = makeRoom([makeToken('t1')], { p1: 'lib1' });
    room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
    const f = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f.ctx);
    openReactionWindow(f.ctx, room, {
      mapId: 'm1',
      trigger: 'leaveReach',
      sourceName: 'A',
      offers: [
        { token: room.scene.maps[0]!.tokens[0]!, audience: ['p1'], options: [{ id: 'op', name: 'OA', kind: 'opportunity' }] },
      ],
    });

    const offers = f.emitted.filter((e) => e.event === 'reaction:offer');
    const active = offers.find((e) => e.to === 's:self')!.payload as { active: boolean; options: unknown[] };
    const spectate = offers.find((e) => e.to === 's:p2')!.payload as { active: boolean; options: unknown[] };
    expect(active.active).toBe(true);
    expect(active.options).toHaveLength(1);
    expect(spectate.active).toBe(false);
    expect(spectate.options).toHaveLength(0);

    const f2 = makeCtx(room, { playerId: 'p2' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: pendingOffers('TEST')[0]!.id, optionId: 'op' });
    expect(pendingOffers('TEST')).toHaveLength(1);

    f.invoke('reaction:respond', { id: pendingOffers('TEST')[0]!.id, optionId: null });
    expect(pendingOffers('TEST')).toHaveLength(0);
  });

  it('таймаут оффера спрашивает следующего, в конце закрывает окно', () => {
    vi.useFakeTimers();
    try {
      const room = makeRoom([makeToken('t1', { name: 'Первый' }), makeToken('t2', { name: 'Второй' })], { p1: 'lib1' });
      const f = makeCtx(room, { playerId: 'p1' });
      registerReactionHandlers(f.ctx);
      const tokens = room.scene.maps[0]!.tokens;
      const offer = (token: (typeof tokens)[number]) => ({
        token,
        audience: ['p1'],
        options: [{ id: 'op', name: 'OA', kind: 'opportunity' as const }],
      });

      openReactionWindow(f.ctx, room, {
        mapId: 'm1',
        trigger: 'leaveReach',
        sourceName: 'A',
        offers: [offer(tokens[0]!), offer(tokens[1]!)],
      });
      expect(pendingOffers('TEST')[0]!.tokenName).toBe('Первый');

      f.advance(30_000);
      expect(pendingOffers('TEST')[0]!.tokenName).toBe('Второй');

      f.advance(30_000);
      expect(pendingOffers('TEST')).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('apply=false прерывает очередь оставшихся офферов', () => {
    const room = makeRoom([makeToken('t1', { name: 'Первый' }), makeToken('t2', { name: 'Второй' })], { p1: 'lib1' });
    const f = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f.ctx);
    const tokens = room.scene.maps[0]!.tokens;
    const offer = (token: (typeof tokens)[number], apply: () => boolean) => ({
      token,
      audience: ['p1'],
      options: [{ id: 'op', name: 'OA', kind: 'opportunity' as const }],
      apply,
    });
    let done = 0;

    openReactionWindow(f.ctx, room, {
      mapId: 'm1',
      trigger: 'leaveReach',
      sourceName: 'A',
      offers: [offer(tokens[0]!, () => false), offer(tokens[1]!, () => true)],
      done: () => {
        done += 1;
      },
    });

    f.invoke('reaction:respond', { id: pendingOffers('TEST')[0]!.id, optionId: 'op' });
    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(done).toBe(1);
  });

  it('дисконнект реактора пропускает его оффер', () => {
    const room = makeRoom([makeToken('t1', { name: 'Первый' }), makeToken('t2', { name: 'Второй' })], {});
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    const tokens = room.scene.maps[0]!.tokens;
    const f = makeCtx(room, { dm: true });
    registerReactionHandlers(f.ctx);
    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);

    openReactionWindow(f.ctx, room, {
      mapId: 'm1',
      trigger: 'leaveReach',
      sourceName: 'A',
      offers: [
        { token: tokens[0]!, audience: ['p1'], options: [{ id: 'op', name: 'A', kind: 'opportunity' }] },
        { token: tokens[1]!, audience: ['p1'], options: [{ id: 'op', name: 'B', kind: 'opportunity' }] },
      ],
    });
    expect(pendingOffers('TEST')[0]!.tokenName).toBe('Первый');

    f2.disconnect();
    expect(pendingOffers('TEST')).toHaveLength(0);
  });
});
