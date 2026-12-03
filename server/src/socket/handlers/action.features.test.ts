import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_ABILITIES, type CharacterSheet, type AttackEntry } from 'shared/domain';
import { registerActionHandlers } from '../actions';
import { resolveWeaponAttack } from '../attackResolve';
import { registerSpellHandlers } from '../spells';
import { registerSheetHandlers } from '../sheet';
import { makeCombatRoom as makeRoom, makeResources, makeToken } from '../../test/fixtures';
import { makeConnCtx as makeCtx } from '../../test/ctx';
import { combatOf, casterSheet, casterResources } from '../../test/handlers';

describe('action:use — features', () => {
  it('фит Tough из выборов даёт скрытый эффект +2 HP за уровень', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    const sheet: CharacterSheet = {
      ...casterSheet(),
      classes: [{ className: 'fighter', level: 6 }],
      spells: [],
      choices: [{ kind: 'feat', key: 'XPHB:tough' }],
    };
    room.sheets.p1 = sheet;
    const f = makeCtx(room, { playerId: 'p1' });
    registerSheetHandlers(f.ctx);

    f.invoke('sheet:update', sheet);

    const effect = room.scene.maps[0]!.tokens[0]!.effects.find((e) => e.sourceKey === 'feature:XPHB:tough#0');
    expect(effect?.modifiers[0]).toMatchObject({ target: 'maxHp', mode: 'add', value: 12 });
    expect(effect?.hidden).toBe(true);
  });

  it('Tough на двух токенах персонажа не удваивает максимум', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1' }), makeToken('t2', { libraryItemId: 'lib1' })],
      { p1: 'lib1' }
    );
    const sheet: CharacterSheet = {
      ...casterSheet(),
      hpMax: '20',
      classes: [{ className: 'fighter', level: 6 }],
      spells: [],
      choices: [{ kind: 'feat', key: 'XPHB:tough' }],
    };
    room.sheets.p1 = sheet;
    room.resources.p1 = makeResources({
      hp: { current: 20, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSheetHandlers(f.ctx);

    f.invoke('sheet:update', sheet);

    expect(room.resources.p1!.hp.max).toBe(32);
    expect(room.resources.p1!.hp.current).toBe(32);
    expect(
      room.scene.maps[0]!.tokens.every((token) =>
        token.effects.some((effect) => effect.sourceKey === 'feature:XPHB:tough#0')
      )
    ).toBe(true);
  });

  it('Рывок тратит действие и добавляет передвижение', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1', speed: 30 })], { p1: 'lib1' });
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'dash', slot: 'action' });

    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(combatOf(room).turns.e1!.movementMax).toBe(60);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'automation.extraMovement')).toBe(true);
  });

  it('Expeditious Retreat: Рывок из эффекта тратит бонусное действие', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1', speed: 30 })], { p1: 'lib1' });
    room.scene.maps[0]!.tokens[0]!.effects.push({
      id: 'er1',
      name: 'Expeditious Retreat',
      duration: { type: 'concentration' },
      concentration: true,
      modifiers: [],
      actions: [{ id: 'dash', name: 'Рывок', cost: 'bonus', baseActionId: 'dash' }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'spell:er1:dash' });

    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
    expect(combatOf(room).turns.e1!.movementMax).toBe(60);
  });

  it('выданное действие без эффекта не тратит слот', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1', speed: 30 })], { p1: 'lib1' });
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'spell:missing:dash' });

    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(false);
  });

  it("Dragon's Breath: Выдох из эффекта — конус, спас DEX и урон", () => {
    const caster = makeToken('t1', {
      libraryItemId: 'lib1',
      x: 100,
      y: 100,
      statblock: {
        abilities: { ...DEFAULT_ABILITIES },
        spellcasting: { ability: 'int', dc: 13, spells: [] },
        actions: [],
      },
    });
    const target = makeToken('t2', { x: 100, y: 200, hpMax: '30', hpCurrent: 30 });
    const room = makeRoom([caster, target], { p1: 'lib1' });
    caster.effects.push({
      id: 'db1',
      name: "Dragon's Breath",
      sourceId: 't1',
      duration: { type: 'concentration' },
      concentration: true,
      modifiers: [],
      actions: [
        {
          id: 'breath',
          name: 'Выдох',
          cost: 'action',
          def: {
            key: "XPHB:Dragon's Breath",
            name: 'Выдох',
            resolution: 'save',
            save: { ability: 'dex', half: true },
            damage: { dice: '3d6', types: ['cold'] },
            area: { shape: 'cone', size: 15 },
            targeting: { kind: 'area', area: { shape: 'cone', size: 15 }, range: 15 },
          },
        },
      ],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);

    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'spell:db1:breath',
      origin: { x: 100, y: 100 },
      direction: { x: 100, y: 400 },
    });
    rand.mockRestore();

    expect(target.hpCurrent).toBeLessThan(30);
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'save')).toBe(true);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
  });

  it("Dragon's Breath: боковая клетка конуса 1-2-3 тоже попадает", () => {
    const caster = makeToken('t1', {
      libraryItemId: 'lib1',
      x: 125,
      y: 125,
      statblock: {
        abilities: { ...DEFAULT_ABILITIES },
        spellcasting: { ability: 'int', dc: 13, spells: [] },
        actions: [],
      },
    });
    // Относительно клетки кастера (2,2) цель стоит в (-1,2) — боковой ряд шаблона.
    const target = makeToken('t2', { x: 75, y: 225, hpMax: '30', hpCurrent: 30 });
    const room = makeRoom([caster, target], { p1: 'lib1' });
    caster.effects.push({
      id: 'db1',
      name: "Dragon's Breath",
      sourceId: 't1',
      duration: { type: 'concentration' },
      concentration: true,
      modifiers: [],
      actions: [
        {
          id: 'breath',
          name: 'Выдох',
          cost: 'action',
          def: {
            key: "XPHB:Dragon's Breath",
            name: 'Выдох',
            resolution: 'save',
            save: { ability: 'dex', half: true },
            damage: { dice: '3d6', types: ['cold'] },
            area: { shape: 'cone', size: 15 },
            targeting: { kind: 'area', area: { shape: 'cone', size: 15 }, range: 15 },
          },
        },
      ],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'spell:db1:breath',
      origin: { x: 125, y: 125 },
      direction: { x: 125, y: 500 },
    });
    rand.mockRestore();
    expect(target.hpCurrent).toBeLessThan(30);
  });

  it("Dragon's Breath: каст вешает действие, Выдох кидает спас по врагу", () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '20', hpCurrent: 20 }),
        makeToken('t2', { x: 100, y: 200, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: "XPHB:Dragon's Breath", className: 'wizard' }] };
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: "XPHB:Dragon's Breath",
      slotLevel: 3,
      targetIds: ['t1'],
      variant: 'cold',
    });

    const breath = room.scene.maps[0]!.tokens[0]!.effects.find((e) => e.sourceKey === "XPHB:Dragon's Breath");
    expect(breath?.variant).toBe('cold');
    expect(breath?.actions?.[0]?.def?.damage).toMatchObject({ types: ['cold'] });

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: `spell:${breath!.id}:breath`,
      origin: { x: 100, y: 100 },
      direction: { x: 100, y: 400 },
    });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBeLessThan(30);
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'save')).toBe(true);
  });
});

describe('action:use — features (классы)', () => {
  it('Второе дыхание лечит 1d10 + уровень воина и тратит ресурс', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'fighter', level: 3 }],
      spells: [],
    };
    room.resources.p1 = {
      ...casterResources(),
      hp: { current: 10, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [],
      resources: [
        { id: 'r1', key: 'fighter:secondWind', name: 'Второе дыхание', current: 2, max: 2, reset: 'short' },
      ],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d10 = 9
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'class:fighter:secondWind' });
    rand.mockRestore();

    expect(room.resources.p1!.hp.current).toBe(22); // 10 + 9 + 3
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
  });

  it('Боевой дух самурая: 5 временных HP и преимущество на атаки оружием', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'fighter', level: 3, subclass: 'samurai' }],
      spells: [],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        { id: 'r1', key: 'fighter.samurai:fightingSpirit', name: 'Боевой дух', current: 3, max: 3, reset: 'long' },
      ],
    };
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'class:fighter.samurai:fightingSpirit' });

    const tk = room.scene.maps[0]!.tokens[0]!;
    expect(room.resources.p1!.hp.temp).toBe(5);
    const effect = tk.effects.find((e) => e.name === 'Боевой дух');
    expect(effect?.modifiers[0]?.filter).toEqual({ direction: 'self', weapon: true });
    expect(room.resources.p1!.resources[0]!.current).toBe(2);
  });

  it('временные HP поглощаются до основных', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.resources.p1 = {
      ...casterResources(),
      hp: { current: 10, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [],
      resources: [],
    };
    const tk = room.scene.maps[0]!.tokens[0]!;
    const f = makeCtx(room, { playerId: 'p1' });

    f.manager.grantTempHp(room, tk, 5);
    expect(room.resources.p1!.hp.temp).toBe(5);

    f.manager.adjustTokenHp(room, 'm1', tk, -7);
    expect(room.resources.p1!.hp.temp).toBe(0);
    expect(room.resources.p1!.hp.current).toBe(8); // 10 − 2
  });

  it('Чемпион критует на 19, прочие — нет', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', attacks: [sword] }),
        makeToken('t2', { hpMax: '30', hpCurrent: 30, ac: '5' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'fighter', level: 3, subclass: 'champion' }],
      spells: [],
    };
    room.resources.p1 = casterResources();
    const [attacker, target] = room.scene.maps[0]!.tokens;
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.9); // d20 = 19
    const f = makeCtx(room, { playerId: 'p1' });
    const casterInput = {
      attacker: attacker!,
      attackerMapId: 'm1',
      target: target!,
      targetMapId: 'm1',
      attack: sword,
      prefix: 't1',
      author: 't1',
    };
    const crit = resolveWeaponAttack(f.ctx, casterInput);
    room.sheets.p1 = { ...casterSheet(), classes: [{ className: 'fighter', level: 3 }], spells: [] };
    const plain = resolveWeaponAttack(f.ctx, casterInput);
    rand.mockRestore();

    expect(crit.crit).toBe(true);
    expect(plain.crit).toBe(false);
  });

  it('Фанатичное присутствие: преимущество союзникам в 30 фт без выбора целей', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { faction: 'ally', x: 150, y: 100 }),
        makeToken('t3', { faction: 'enemy', x: 150, y: 150 }),
        makeToken('t4', { faction: 'ally', x: 100, y: 600 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'barbarian', level: 10, subclass: 'zealot' }],
      spells: [],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [],
      resources: [
        {
          id: 'r1',
          key: 'barbarian.zealot:zealousPresence',
          name: 'Фанатичное присутствие',
          current: 1,
          max: 1,
          reset: 'long',
        },
      ],
    };
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'class:barbarian.zealot:zealousPresence' });

    const [, ally, enemy, far] = room.scene.maps[0]!.tokens;
    const hasBuff = (t: (typeof room.scene.maps)[0]['tokens'][number]) =>
      t.effects.some((e) => e.name === 'Фанатичное присутствие');
    expect(hasBuff(ally!)).toBe(true);
    expect(hasBuff(enemy!)).toBe(false);
    expect(hasBuff(far!)).toBe(false);
    expect(room.resources.p1!.resources[0]!.current).toBe(0);
  });

  it('Божественная искра: лечит союзника на 1d8 + Мдр и тратит Проведение', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { faction: 'ally', x: 150, y: 100, hpMax: '30', hpCurrent: 20 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 2 }],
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
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.6); // d8 = 5
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'class:cleric:divineSpark',
      targetIds: ['t2'],
    });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(28); // 20 + 5 + Мдр 3
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
  });

  it('Божественная искра: врагу CON-спас, при провале урон 1d8 + Мдр', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { faction: 'enemy', x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 2 }],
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
    const rand = vi.spyOn(Math, 'random').mockReturnValueOnce(0.6).mockReturnValue(0.1); // d8 = 5, d20 = 3
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'class:cleric:divineSpark',
      targetIds: ['t2'],
    });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(22); // 30 − (5 + Мдр 3)
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
  });

  it('Изгнание нежити: автоцели-враги в 30 фт, испуг+недееспособность и Карающая', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { faction: 'enemy', x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
        makeToken('t3', { faction: 'ally', x: 150, y: 150 }),
        makeToken('t4', { faction: 'enemy', x: 100, y: 600, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 5 }],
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
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0); // d20 = 1, 3d8 = 3
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'class:cleric:turnUndead' });
    rand.mockRestore();

    const [, enemy, ally, far] = room.scene.maps[0]!.tokens;
    expect(enemy!.hpCurrent).toBe(27); // 3d8 (по Мдр) радиантом
    const turn = enemy!.effects.find((e) => e.name === 'Изгнание нежити');
    expect(turn?.conditions).toEqual(['frightened', 'incapacitated']);
    expect(turn?.duration).toMatchObject({ type: 'untilSave', ability: 'wis', dc: 14 });
    expect(ally!.effects.length).toBe(0);
    expect(far!.effects.length).toBe(0);
    expect(far!.hpCurrent).toBe(30);
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
  });

  it('Сияние рассвета: автоцели-враги в 30 фт, CON-спас пополам, 2d10 + уровень', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { faction: 'enemy', x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
        makeToken('t3', { faction: 'ally', x: 150, y: 150 }),
      ],
      { p1: 'lib1' }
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
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0); // 2d10 = 2, d20 = 1 (провал)
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'class:cleric.light:radianceOfTheDawn' });
    rand.mockRestore();

    const [, enemy, ally] = room.scene.maps[0]!.tokens;
    expect(enemy!.hpCurrent).toBe(25); // 30 − (2 + уровень 3)
    expect(ally!.hpCurrent).toBe(0);
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
  });

  it('Поддержание жизни: пул 5×уровня лечит раненых союзников до половины максимума', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { faction: 'ally', x: 150, y: 100, hpMax: '30', hpCurrent: 5 }),
        makeToken('t3', { faction: 'ally', x: 150, y: 150, hpMax: '30', hpCurrent: 25 }),
        makeToken('t4', { faction: 'enemy', x: 200, y: 100, hpMax: '30', hpCurrent: 5 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 6, subclass: 'life' }],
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
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'class:cleric.life:preserveLife' });

    const [, wounded, healthy, enemy] = room.scene.maps[0]!.tokens;
    expect(wounded!.hpCurrent).toBe(15); // до половины максимума
    expect(healthy!.hpCurrent).toBe(25); // не Bloodied — не тронут
    expect(enemy!.hpCurrent).toBe(5);
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
  });

  it('Военный жрец: бонусное действие даёт одну атаку оружием и тратит ресурс', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 3, subclass: 'war' }],
      spells: [],
      attacks: [
        {
          name: 'Молот',
          hit: 'd20',
          damage: '1d8',
          damageType: 'bludgeoning',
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
        { id: 'r1', key: 'cleric.war:warPriest', name: 'Военный жрец', current: 3, max: 3, reset: 'short' },
      ],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.9); // d20 = 19 — попадание
    const f = makeCtx(room, { playerId: 'p1' });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'class:cleric.war:warPriest' });

    const turn = combatOf(room).turns.e1!;
    expect(turn.attacksRemaining).toBeGreaterThanOrEqual(1);
    expect(turn.bonusActionUsed).toBe(true);
    expect(room.resources.p1!.resources[0]!.current).toBe(2);

    // Дополнительная атака тратит запас, а не действие.
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();
    expect(turn.attacksRemaining).toBe(0);
    expect(turn.actionUsed).toBe(false);
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'attack')).toBe(true);
  });
});
