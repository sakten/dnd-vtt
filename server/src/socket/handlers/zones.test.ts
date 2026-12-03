import { describe, expect, it, vi } from 'vitest';
import { type AttackEntry } from 'shared/domain';
import { registerCombatHandlers } from '../combat';
import { registerTokenHandlers } from '../token';
import { registerActionHandlers } from '../actions';
import { registerSpellHandlers } from '../spells';
import { pendingOffers, registerReactionHandlers } from '../reactions';
import { createZoneFromDef } from '../zones';
import { actorStats } from '../../room/actor';
import { makeCombatRoom as makeRoom, makeToken } from '../../test/fixtures';
import { makeConnCtx as makeCtx } from '../../test/ctx';
import { combatOf, enterZoneDef, casterSheet, casterResources } from '../../test/handlers';

describe('зоны и концентрация', () => {
  it('зонный каст держит якорь концентрации; ручное снятие эффекта гасит зону', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 200, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Hunger of Hadar', className: 'wizard' }] };
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerTokenHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Hunger of Hadar',
      slotLevel: 3,
      origin: { x: 200, y: 100 },
    });

    const caster = room.scene.maps[0]!.tokens[0]!;
    expect(room.scene.maps[0]!.zones).toHaveLength(1);
    expect(
      caster.effects.some((e) => e.concentration && e.sourceId === 't1' && e.sourceKey === 'XPHB:Hunger of Hadar')
    ).toBe(true);

    // Сняли якорь вручную (меню токена) — зона и её аура гаснут.
    f.invoke('token:patch', { mapId: 'm1', id: 't1', patch: { effects: [] } });
    expect(room.scene.maps[0]!.zones).toHaveLength(0);
  });

  it('нет концентрации, если все цели прошли спас (Hypnotic Pattern)', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 300, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t3', { x: 350, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Hypnotic Pattern', className: 'wizard' }] };
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.99); // d20 = 20 → все спаслись

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Hypnotic Pattern',
      slotLevel: 3,
      origin: { x: 300, y: 100 },
    });
    rand.mockRestore();

    const caster = room.scene.maps[0]!.tokens[0]!;
    expect(caster.effects.some((e) => e.concentration)).toBe(false);
    expect(combatOf(room).turns.e1!.concentrationId).toBeNull();
  });

  it('Mass Healing Word лечит всех выбранных существ (можно меньше шести)', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 10 }),
        makeToken('t3', { x: 200, y: 100, hpMax: '30', hpCurrent: 5 }),
        makeToken('t4', { x: 250, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Mass Healing Word', className: 'wizard' }] };
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Mass Healing Word',
      slotLevel: 3,
      targetIds: ['t2', 't3'],
    });

    const tokens = room.scene.maps[0]!.tokens;
    expect(tokens[1]!.hpCurrent).toBeGreaterThan(10);
    expect(tokens[2]!.hpCurrent).toBeGreaterThan(5);
    expect(tokens[3]!.hpCurrent).toBe(30);
  });

  it('Ученик жизни и Целитель-благословенный добавляют 2 + круг к лечению', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { faction: 'ally', x: 125, y: 100, hpMax: '30', hpCurrent: 5 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 6, subclass: 'life' }],
      spells: [{ key: 'XPHB:Cure Wounds', className: 'cleric' }],
    };
    room.resources.p1 = {
      ...casterResources(),
      hp: { current: 20, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 1, current: 1, max: 1 }],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0); // 2d8 = 2
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Cure Wounds',
      slotLevel: 1,
      targetIds: ['t2'],
    });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(13); // 5 + 2d8 2 + мод Мдр 3 + (2 + круг 1)
    expect(room.resources.p1!.hp.current).toBe(23); // Целитель-благословенный: +3
  });

  it('Magic Initiate: заклинание 1 круга кастуется без ячейки раз в долгий отдых', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, int: 16 },
      classes: [],
      spells: [],
      choices: [
        { kind: 'feat', key: 'XPHB:magicInitiate', list: 'wizard', ability: 'int', spell: 'XPHB:Shield' },
      ],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'feat:XPHB:magicInitiate:freeCast',
          name: 'Magic Initiate: каст без ячейки',
          current: 1,
          max: 1,
          reset: 'long',
        },
      ],
    };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Shield', slotLevel: 1 });

    expect(room.resources.p1!.resources[0]!.current).toBe(0);
    expect(room.scene.maps[0]!.tokens[0]!.effects.some((e) => e.sourceKey === 'XPHB:Shield')).toBe(true);
  });

  it('Свирепый атакующий: перебрасывает урон и берёт лучший бросок раз в ход', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20+20',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', attacks: [sword], x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'fighter', level: 4 }],
      spells: [],
      attacks: [sword],
      choices: [{ kind: 'feat', key: 'XPHB:savageAttacker' }],
    };
    room.resources.p1 = casterResources();
    const rand = vi
      .spyOn(Math, 'random')
      .mockReturnValueOnce(0.9) // попадание (d20 19)
      .mockReturnValueOnce(0) // первый бросок урона: 1
      .mockReturnValueOnce(0.9); // второй бросок: 8
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(22); // 30 − 8 (лучший из 1 и 8)
    expect(room.scene.maps[0]!.combat.turnMarks?.some((m) => m.endsWith(':feat:XPHB:savageAttacker'))).toBe(true);
  });

  it('Бардовское вдохновение: кость на союзнике и трата на промахе', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20+2',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', attacks: [sword], x: 100, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '15' }),
        makeToken('t3', { libraryItemId: 'lib3', x: 150, y: 150 }),
      ],
      { p1: 'lib1', p2: 'lib3' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'fighter', level: 1 }],
      spells: [],
      attacks: [sword],
    };
    room.sheets.p2 = {
      ...casterSheet(),
      name: 'Бард',
      classes: [{ className: 'bard', level: 5 }],
      spells: [],
    };
    room.resources.p1 = casterResources();
    room.resources.p2 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'bard:bardicInspiration',
          name: 'Бардовское вдохновение',
          current: 3,
          max: 3,
          reset: 'long',
        },
      ],
    };
    combatOf(room).active = false;
    const f = makeCtx(room, { playerId: 'p2' });
    registerActionHandlers(f.ctx);

    // Бард даёт кость бойцу.
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't3',
      actionId: 'class:bard:bardicInspiration',
      targetIds: ['t1'],
    });
    const dice = room.scene.maps[0]!.tokens[0]!.effects.filter((e) => e.bonusDie);
    expect(dice).toHaveLength(1);
    expect(dice[0]!.bonusDie).toBe('1d8');
    expect(room.resources.p2!.resources[0]!.current).toBe(2);

    // Промах бойца: окно вдохновения превращает его в попадание.
    const rand = vi
      .spyOn(Math, 'random')
      .mockReturnValueOnce(0.2) // d20 = 5 → промах
      .mockReturnValueOnce(0.9) // кость вдохновения: 8
      .mockReturnValueOnce(0.9); // урон: 8
    const f2 = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f2.ctx);
    registerReactionHandlers(f2.ctx);
    f2.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id.startsWith('bonusdie:'))
    );
    expect(offer).toBeDefined();
    const f3 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f3.ctx);
    f3.invoke('reaction:respond', {
      id: offer!.id,
      optionId: offer!.options.find((op) => op.id.startsWith('bonusdie:'))!.id,
    });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(22); // 5+2+8=15 → попадание, 1d8 8
    expect(room.scene.maps[0]!.tokens[0]!.effects.filter((e) => e.bonusDie)).toHaveLength(0);
  });

  it('Бардовское вдохновение на проваленном спасброске превращает его в успех', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { libraryItemId: 'lib2', faction: 'enemy', x: 150, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1', p2: 'lib2' }
    );
    room.players.push(
      { id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null },
      { id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 3, subclass: 'light' }],
      spells: [],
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
    const target = room.scene.maps[0]!.tokens[1]!;
    target.effects = [
      {
        id: 'bi1',
        name: 'Бардовское вдохновение (d12)',
        sourceKey: 'class:bard:bardicInspiration',
        sourceId: 'bard',
        duration: { type: 'rounds', rounds: 600 },
        modifiers: [],
        bonusDie: '1d12',
      },
    ];
    const rand = vi
      .spyOn(Math, 'random')
      .mockReturnValueOnce(0) // 2d10 = 2
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.1) // спас DEX: d20 3 → провал
      .mockReturnValueOnce(0.9); // кость вдохновения: 12 → 15 ≥ DC 13
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'class:cleric.light:radianceOfTheDawn' });
    const offer = pendingOffers('TEST').find((o) => o.options.some((op) => op.id.startsWith('bonusdie:')));
    expect(offer).toBeDefined();

    const f2 = makeCtx(room, { playerId: 'p2' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', {
      id: offer!.id,
      optionId: offer!.options.find((op) => op.id.startsWith('bonusdie:'))!.id,
    });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(28); // 5 урона, спас успешен → половина (2)
    expect(room.scene.maps[0]!.tokens[1]!.effects.filter((e) => e.bonusDie)).toHaveLength(0);
  });

  it('Мантия вдохновения: 2×кость временных HP и ходы движения по инициативе', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { libraryItemId: 'lib1', x: 150, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t3', { libraryItemId: 'lib1', x: 150, y: 150, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, cha: 16 },
      classes: [{ className: 'bard', level: 6, subclass: 'glamour' }],
      spells: [],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'bard:bardicInspiration',
          name: 'Бардовское вдохновение',
          current: 3,
          max: 3,
          reset: 'short',
        },
      ],
    };
    combatOf(room).entries.push(
      { id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' },
      { id: 'e3', tokenId: 't3', name: 'C', imageUrl: '', initiative: 1, bonus: '' }
    );
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.9); // кость d8: 8 → 16 врем. HP
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    registerCombatHandlers(f.ctx);

    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'class:bard.glamour:mantleOfInspiration',
      targetIds: ['t2', 't3'],
    });
    rand.mockRestore();

    expect(room.resources.p1!.hp.temp).toBe(16);
    expect(actorStats(room, room.scene.maps[0]!.tokens[1]!).hp.temp).toBe(16);
    expect(actorStats(room, room.scene.maps[0]!.tokens[2]!).hp.temp).toBe(16);
    expect(
      room.scene.maps[0]!.tokens[1]!.effects.some((e) => e.restrictions?.ignoresOpportunityAttacks)
    ).toBe(true);
    expect(room.resources.p1!.resources[0]!.current).toBe(2);
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
    // Ход прерван: первым двигается t2 (только движение, без действий/реакции).
    expect(combatOf(room).currentIndex).toBe(1);
    expect(combatOf(room).turns.e2).toMatchObject({
      movementOnly: true,
      actionUsed: true,
      bonusActionUsed: true,
      reactionUsed: true,
      movementMax: 30,
    });
    // Завершение: следом t3, затем возврат к прерванному ходу барда.
    f.invoke('combat:endTurn', { mapId: 'm1' });
    expect(combatOf(room).currentIndex).toBe(2);
    expect(combatOf(room).turns.e3!.movementOnly).toBe(true);
    expect(room.scene.maps[0]!.tokens[1]!.effects.some((e) => e.sourceKey?.includes('mantleOfInspiration'))).toBe(false);
    f.invoke('combat:endTurn', { mapId: 'm1' });
    expect(combatOf(room).currentIndex).toBe(0);
    expect(combatOf(room).moveQueue).toBeUndefined();
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
    expect(combatOf(room).turns.e1!.movementOnly).toBe(false);
  });

  it('Режущие слова: кость барда-знания превращает попадание врага в промах', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20+8',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { libraryItemId: 'lib2', faction: 'enemy', x: 150, y: 100, attacks: [sword] }),
        makeToken('t3', { faction: 'ally', x: 200, y: 100, hpMax: '30', hpCurrent: 30, ac: '15' }),
      ],
      { p1: 'lib1', p2: 'lib2' }
    );
    room.sheets.p1 = { ...casterSheet(), classes: [{ className: 'bard', level: 3, subclass: 'lore' }], spells: [] };
    room.sheets.p2 = { ...casterSheet(), classes: [{ className: 'fighter', level: 1 }], spells: [], attacks: [sword] };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'bard:bardicInspiration',
          name: 'Бардовское вдохновение',
          current: 3,
          max: 3,
          reset: 'long',
        },
      ],
    };
    room.resources.p2 = casterResources();
    combatOf(room).active = false;
    const rand = vi
      .spyOn(Math, 'random')
      .mockReturnValueOnce(0.5) // d20 11 + 8 = 19 → попадание по AC 15
      .mockReturnValueOnce(0.9); // кость d8: 8
    const f = makeCtx(room, { playerId: 'p2' });
    registerActionHandlers(f.ctx);
    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't2', actionId: 'attack', attackIndex: 0, targetIds: ['t3'] });
    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'feature:bard.lore:cuttingWords')
    );
    expect(offer).toBeDefined();

    f2.invoke('reaction:respond', { id: offer!.id, optionId: 'feature:bard.lore:cuttingWords' });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[2]!.hpCurrent).toBe(30); // 19 − 8 = 11 < AC 15 → промах
    expect(room.resources.p1!.resources[0]!.current).toBe(2);
  });

  it('Режущие слова: кость снижает урон оружия', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20+8',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { libraryItemId: 'lib2', faction: 'enemy', x: 150, y: 100, attacks: [sword] }),
        makeToken('t3', { faction: 'ally', x: 200, y: 100, hpMax: '30', hpCurrent: 30, ac: '15' }),
      ],
      { p1: 'lib1', p2: 'lib2' }
    );
    room.sheets.p1 = { ...casterSheet(), classes: [{ className: 'bard', level: 3, subclass: 'lore' }], spells: [] };
    room.sheets.p2 = { ...casterSheet(), classes: [{ className: 'fighter', level: 1 }], spells: [], attacks: [sword] };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'bard:bardicInspiration',
          name: 'Бардовское вдохновение',
          current: 3,
          max: 3,
          reset: 'long',
        },
      ],
    };
    room.resources.p2 = casterResources();
    combatOf(room).active = false;
    const rand = vi
      .spyOn(Math, 'random')
      .mockReturnValueOnce(0.9) // d20 19 + 8 = 27 → попадание (кость не перебить)
      .mockReturnValueOnce(0.5) // кость d6 (бард 3): 4
      .mockReturnValueOnce(0.9); // урон d8: 8
    const f = makeCtx(room, { playerId: 'p2' });
    registerActionHandlers(f.ctx);
    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't2', actionId: 'attack', attackIndex: 0, targetIds: ['t3'] });
    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'feature:bard.lore:cuttingWords:damage')
    );
    expect(offer).toBeDefined();
    expect(offer!.options.some((op) => op.id === 'feature:bard.lore:cuttingWords')).toBe(false);

    f2.invoke('reaction:respond', { id: offer!.id, optionId: 'feature:bard.lore:cuttingWords:damage' });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[2]!.hpCurrent).toBe(26); // 8 − 4 = 4 урона
    expect(room.resources.p1!.resources[0]!.current).toBe(2);
  });

  it('Боевое вдохновение: кость доблести добавляется к урону без реакции', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'bard', level: 6, subclass: 'valor' }],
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
    room.resources.p1 = casterResources();
    room.scene.maps[0]!.tokens[0]!.effects = [
      {
        id: 'bi1',
        name: 'Бардовское вдохновение (d8)',
        sourceKey: 'class:bard:bardicInspiration',
        sourceId: 'bard',
        duration: { type: 'rounds', rounds: 600 },
        modifiers: [],
        bonusDie: '1d8',
        bonusDieUses: ['damage', 'ac'],
      },
    ];
    combatOf(room).active = false;
    const rand = vi
      .spyOn(Math, 'random')
      .mockReturnValueOnce(0.5) // d20 11 → попадание
      .mockReturnValueOnce(0.3) // кость d8: 3
      .mockReturnValueOnce(0.9); // урон d8: 8
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    const f2 = makeCtx(room, { playerId: 'p1' });
    registerReactionHandlers(f2.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'bonusdie:bi1:damage')
    );
    expect(offer).toBeDefined();

    f2.invoke('reaction:respond', { id: offer!.id, optionId: 'bonusdie:bi1:damage' });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(19); // 8 + 3 = 11 урона
    expect(room.scene.maps[0]!.tokens[0]!.effects.filter((e) => e.bonusDie)).toHaveLength(0);
  });

  it('Боевое вдохновение: кость доблести поднимает AC и отменяет попадание', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20+5',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, attacks: [sword] }),
        makeToken('t2', { libraryItemId: 'lib2', x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '15' }),
      ],
      { p1: 'lib1', p2: 'lib2' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'fighter', level: 1 }],
      spells: [],
      attacks: [sword],
    };
    room.resources.p1 = casterResources();
    room.scene.maps[0]!.tokens[1]!.effects = [
      {
        id: 'bi2',
        name: 'Бардовское вдохновение (d8)',
        sourceKey: 'class:bard:bardicInspiration',
        sourceId: 'bard',
        duration: { type: 'rounds', rounds: 600 },
        modifiers: [],
        bonusDie: '1d8',
        bonusDieUses: ['damage', 'ac'],
      },
    ];
    combatOf(room).active = false;
    const rand = vi
      .spyOn(Math, 'random')
      .mockReturnValueOnce(0.5) // d20 11 + 5 = 16 → попадание по AC 15
      .mockReturnValueOnce(0.9); // кость d8: 8 → 16 < 23 → промах
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    const f2 = makeCtx(room, { playerId: 'p2' });
    registerReactionHandlers(f2.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'bonusdie:bi2:ac')
    );
    expect(offer).toBeDefined();

    f2.invoke('reaction:respond', { id: offer!.id, optionId: 'bonusdie:bi2:ac' });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30); // кость подняла AC → промах
    expect(room.scene.maps[0]!.tokens[1]!.effects.filter((e) => e.bonusDie)).toHaveLength(0);
  });

  it('Hold Person с апкастом накрывает две цели', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t3', { x: 200, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Hold Person', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 3, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0); // d20 = 1 → спас провален

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Hold Person',
      slotLevel: 3,
      targetIds: ['t2', 't3'],
    });
    rand.mockRestore();

    const tokens = room.scene.maps[0]!.tokens;
    expect(tokens[1]!.effects.some((e) => e.sourceKey === 'XPHB:Hold Person')).toBe(true);
    expect(tokens[2]!.effects.some((e) => e.sourceKey === 'XPHB:Hold Person')).toBe(true);
  });

  it('Banishment: провал спаса прячет цель, возврат — по окончании концентрации', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 125, y: 125 }),
        makeToken('t2', { x: 175, y: 125, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
        makeToken('t3', { x: 275, y: 125, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.scene.maps[0]!.width = 400;
    room.scene.maps[0]!.height = 400;
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Banishment', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 4, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0); // d20 = 1 → спас провален

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Banishment',
      slotLevel: 4,
      targetIds: ['t2'],
    });
    rand.mockRestore();

    const tokens = room.scene.maps[0]!.tokens;
    const target = tokens[1]!;
    const effect = target.effects.find((e) => e.sourceKey === 'XPHB:Banishment')!;
    expect(effect.banish).toEqual({ x: 175, y: 125 });
    expect(effect.duration).toEqual({ type: 'rounds', rounds: 10 });
    expect(target.conditions.some((c) => c.key === 'incapacitated')).toBe(true);

    // Изгнанный — не цель: повторный каст по нему отклоняется.
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Banishment',
      slotLevel: 4,
      targetIds: ['t2'],
    });
    expect((f.selfEvents('chat:error')[0]?.payload as { code?: string } | undefined)?.code).toBe(
      'spellNoTarget'
    );

    // Клетку возврата заняли: возврат — в ближайшую свободную.
    tokens[2]!.x = 175;
    tokens[2]!.y = 125;
    f.invoke('spell:endConcentration', { mapId: 'm1', tokenId: 't1' });

    expect(target.effects.some((e) => e.sourceKey === 'XPHB:Banishment')).toBe(false);
    expect(target.conditions.some((c) => c.key === 'incapacitated')).toBe(false);
    expect({ x: target.x, y: target.y }).toEqual({ x: 125, y: 75 });
  });

  it('перетаскивание токена в зону срабатывает вне его хода (enter)', () => {
    const room = makeRoom([makeToken('t1'), makeToken('t2', { x: 500, y: 500, hpMax: '30', hpCurrent: 30 })], {});
    const f = makeCtx(room, { dm: true });
    registerTokenHandlers(f.ctx);
    const caster = room.scene.maps[0]!.tokens[0]!;
    createZoneFromDef(f.ctx, { caster, mapId: 'm1', def: enterZoneDef, stats: null, origin: { x: 125, y: 125 } });

    f.invoke('token:move', { mapId: 'm1', id: 't2', x: 125, y: 125 });

    expect(room.scene.maps[0]!.tokens[1]!.effects.some((e) => e.sourceKey === 'TEST:Enter')).toBe(true);
  });
});
