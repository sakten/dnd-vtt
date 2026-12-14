import { describe, expect, it, vi } from 'vitest';
import { type AutomationDef, type AttackEntry } from 'shared/domain';
import { registerActionHandlers } from '../actions';
import { registerSpellHandlers } from '../spells';
import { registerDiceHandlers } from '../dice';
import { pendingOffers, registerReactionHandlers } from '../reactions';
import { createZoneFromDef, tickZones } from '../zones';
import { checkPartsForToken } from '../../room/effects';
import { makeCombatRoom as makeRoom, makeResources, makeRoom as makePlainRoom, makeToken } from '../../test/fixtures';
import { makeConnCtx as makeCtx } from '../../test/ctx';
import { combatOf, casterSheet, casterResources } from '../../test/handlers';

describe('action:use — granted spells', () => {
  it('Vampiric Touch: атака лечит кастера на половину урона', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 100, y: 150, hpMax: '40', hpCurrent: 40, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Vampiric Touch', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 10, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 3, current: 1, max: 1 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.99);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Vampiric Touch',
      slotLevel: 3,
      targetIds: ['t2'],
    });
    rand.mockRestore();

    const target = room.scene.maps[0]!.tokens[1]!;
    expect(target.hpCurrent).toBeLessThan(40);
    expect(room.resources.p1!.hp.current).toBeGreaterThan(10);
    const effect = room.scene.maps[0]!.tokens[0]!.effects.find((e) => e.sourceKey === 'XPHB:Vampiric Touch');
    expect(effect?.actions?.[0]?.id).toBe('touch');
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'automation.lifesteal')).toBe(true);
  });

  it('Conjure Woodland Beings: аура бьёт только врагов', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 130, y: 120, hpMax: '30', hpCurrent: 30, faction: 'ally' }),
        makeToken('t3', { x: 120, y: 130, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Conjure Woodland Beings', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 4, current: 1, max: 1 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Conjure Woodland Beings',
      slotLevel: 4,
    });
    rand.mockRestore();

    const tokens = room.scene.maps[0]!.tokens;
    expect(tokens[1]!.hpCurrent).toBe(30);
    expect(tokens[2]!.hpCurrent).toBeLessThan(30);
    expect(room.scene.maps[0]!.zones).toHaveLength(1);
  });

  it('Sunbeam: каст бьёт линией, слепит и вешает повтор действием', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 100, y: 200, hpMax: '40', hpCurrent: 40, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Sunbeam', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 6, current: 1, max: 1 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Sunbeam',
      slotLevel: 6,
      origin: { x: 100, y: 100 },
      direction: { x: 100, y: 400 },
    });
    rand.mockRestore();

    const tokens = room.scene.maps[0]!.tokens;
    expect(tokens[1]!.hpCurrent).toBeLessThan(40);
    expect(tokens[1]!.conditions.some((c) => c.key === 'blinded')).toBe(true);
    const effect = tokens[0]!.effects.find((e) => e.sourceKey === 'XPHB:Sunbeam' && e.concentration);
    expect(effect?.actions?.[0]?.id).toBe('beam');
  });

  it('Holy Weapon: бафф оружия и «Разряд», завершающий эффект', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 150, hpMax: '40', hpCurrent: 40, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'cleric', level: 5 }],
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 18, cha: 10 },
      spells: [{ key: 'XGE:Holy Weapon', className: 'cleric' }],
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 5, current: 2, max: 2 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XGE:Holy Weapon',
      slotLevel: 5,
      targetIds: ['t1'],
    });

    const caster = room.scene.maps[0]!.tokens[0]!;
    const effect = caster.effects.find((e) => e.sourceKey === 'XGE:Holy Weapon');
    expect(effect?.modifiers[0]).toMatchObject({
      target: 'damage',
      mode: 'add',
      value: '2d8radiant',
      filter: { weapon: true, unarmed: false },
    });
    expect(effect?.light).toEqual({ bright: 30, dim: 30 });
    expect(effect?.actions?.[0]?.id).toBe('burst');

    // «Разряд» — бонусным действием на следующем ходу (каст уже потратил бонус).
    combatOf(room).turns.e1!.bonusActionUsed = false;
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0); // спас провален
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: `spell:${effect!.id}:burst`,
      origin: { x: 100, y: 100 },
    });
    rand.mockRestore();

    // «Разряд» завершает эффект-носитель (и концентрацию кастера).
    expect(caster.effects.some((e) => e.sourceKey === 'XGE:Holy Weapon')).toBe(false);
    const enemy = room.scene.maps[0]!.tokens[1]!;
    expect(enemy.hpCurrent).toBeLessThan(40);
    expect(enemy.conditions.some((c) => c.key === 'blinded')).toBe(true);
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
  });

  it('Shillelagh: дубинка бьёт костью кантрипа и заклинательной характеристикой', () => {
    const club: AttackEntry = {
      id: 'club',
      name: 'Дубинка',
      hit: 'd20+2',
      damage: '1d4',
      damageType: 'bludgeoning',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
      weaponKey: 'XPHB:Club',
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 150, ac: '10', hpMax: '40', hpCurrent: 40, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'druid', level: 1 }],
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 18, cha: 10 },
      attacks: [club],
      hands: { right: 'club' },
      spells: [{ key: 'XPHB:Shillelagh', className: 'druid' }],
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Shillelagh' });

    const caster = room.scene.maps[0]!.tokens[0]!;
    const effect = caster.effects.find((e) => e.sourceKey === 'XPHB:Shillelagh');
    expect(effect?.weaponOverride).toEqual({
      weapons: ['XPHB:Club', 'XPHB:Quarterstaff'],
      dice: 'd8',
      damageType: 'force',
      abilityMod: 4,
    });
    expect(effect?.maxRounds).toBe(10);

    // Атака дубинкой: попадание d20+6 (ПБ 2 + Мдр 4), урон 1d8+4 силовым → 40 − 9.
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(31);
  });

  it('Shillelagh: мод — выбранная в листе характеристика заклинаний', () => {
    const club: AttackEntry = {
      id: 'club',
      name: 'Дубинка',
      hit: 'd20+2',
      damage: '1d4',
      damageType: 'bludgeoning',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
      weaponKey: 'XPHB:Club',
    };
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 150, ac: '10', hpMax: '40', hpCurrent: 40, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'druid', level: 1 }],
      abilities: { str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 10 },
      spellAbility: 'int',
      attacks: [club],
      hands: { right: 'club' },
      spells: [{ key: 'XPHB:Shillelagh', className: 'druid' }],
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Shillelagh' });

    const caster = room.scene.maps[0]!.tokens[0]!;
    const effect = caster.effects.find((e) => e.sourceKey === 'XPHB:Shillelagh');
    expect(effect?.weaponOverride?.abilityMod).toBe(4);
  });

  it('Shillelagh: без выбора в листе — Мдр, а не характеристика класса', () => {
    const club: AttackEntry = {
      id: 'club',
      name: 'Дубинка',
      hit: 'd20+2',
      damage: '1d4',
      damageType: 'bludgeoning',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
      weaponKey: 'XPHB:Club',
    };
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 })], { p1: 'lib1' });
    room.sheets.p1 = {
      ...casterSheet(),
      attacks: [club],
      hands: { right: 'club' },
      spells: [{ key: 'XPHB:Shillelagh', className: 'wizard' }],
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Shillelagh' });

    const caster = room.scene.maps[0]!.tokens[0]!;
    const effect = caster.effects.find((e) => e.sourceKey === 'XPHB:Shillelagh');
    expect(effect?.weaponOverride?.abilityMod).toBe(0);
  });

  it('Shillelagh: без дубинки/посоха в руке — noClubOrStaff', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 })], { p1: 'lib1' });
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'druid', level: 1 }],
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 18, cha: 10 },
      attacks: [
        {
          id: 'sw',
          name: 'Скимитар',
          hit: 'd20+2',
          damage: '1d6',
          damageType: 'slashing',
          rangeType: 'melee',
          rangeNormal: 5,
          rangeLong: 0,
          weaponKey: 'XPHB:Scimitar',
        },
      ],
      hands: { right: 'sw' },
      spells: [{ key: 'XPHB:Shillelagh', className: 'druid' }],
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Shillelagh' });

    const error = f.emitted.find((e) => e.event === 'chat:error')?.payload as { code?: string } | undefined;
    expect(error?.code).toBe('noClubOrStaff');
    expect(room.scene.maps[0]!.tokens[0]!.effects).toHaveLength(0);
  });

  it('Shadow Blade: синтетический клинок, метание и возврат бонусным действием', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 150, ac: '10', hpMax: '60', hpCurrent: 60, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'wizard', level: 5 }],
      abilities: { str: 10, dex: 18, con: 10, int: 10, wis: 10, cha: 10 },
      attacks: [],
      spells: [{ key: 'XGE:Shadow Blade', className: 'wizard' }],
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 2, current: 2, max: 2 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);
    registerDiceHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XGE:Shadow Blade', slotLevel: 2 });

    const caster = room.scene.maps[0]!.tokens[0]!;
    const effect = caster.effects.find((e) => e.sourceKey === 'XGE:Shadow Blade');
    expect(effect?.shadowBlade).toEqual({ dice: '2d8', inHand: true });
    // Действие возврата объявлено сразу (клиент показывает его только пока клинок брошен).
    expect(effect?.actions?.[0]?.id).toBe('return');

    // Ближний удар клинком (лист пуст — клинок первый в лоадауте): d20+7, 2d8+4 психическим.
    // Карта в «Темноте»: клинок тени даёт преимущество (источник rule:shadowBlade).
    room.scene.maps[0]!.vision = { los: false, darkness: true };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(46);
    const attackMsg = f.emitted
      .filter((e) => e.event === 'chat:message')
      .map((e) => e.payload as { kind?: string; rollKind?: string; labelParams?: { sources?: unknown[] } })
      .find((m) => m.kind === 'roll' && m.rollKind === 'attack');
    expect(attackMsg?.labelParams?.sources).toContainEqual({ side: 'advantage', kind: 'rule', key: 'shadowBlade' });

    // Метание (индекс 1): клинок исчезает, эффект выдаёт «Вернуть клинок».
    // Легаси-эффекты старых кастов могли быть без статичного действия — метание достраивает его.
    (effect as { actions?: unknown }).actions = undefined;
    combatOf(room).turns.e1!.actionUsed = false;
    const rand2 = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 1, targetIds: ['t2'] });
    rand2.mockRestore();
    expect(effect?.shadowBlade).toEqual({ dice: '2d8', inHand: false });
    expect(effect?.actions?.[0]?.id).toBe('return');

    // Пока клинок брошен, синтетических атак в лоадауте нет.
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    const missing = f.emitted.filter((e) => e.event === 'chat:error').pop()?.payload as { code?: string } | undefined;
    expect(missing?.code).toBe('noWeapon');

    // Митигация: подделанная запись листа с префиксом клинка и живым эффектом не проходит.
    room.sheets.p1!.attacks = [
      {
        id: 'shadow:ghost',
        name: 'Фейк',
        hit: 'd20+5',
        damage: '1d8',
        rangeType: 'melee',
        rangeNormal: 5,
        rangeLong: 0,
      },
    ];
    f.invoke('dice:attack', { tokenId: 't1', targetId: 't2', attackIndex: 0 });
    const forged = f.emitted.filter((e) => e.event === 'chat:error').pop()?.payload as { code?: string } | undefined;
    expect(forged?.code).toBe('noWeapon');
    room.sheets.p1!.attacks = [];

    // Возврат бонусным действием.
    combatOf(room).turns.e1!.bonusActionUsed = false;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: `spell:${effect!.id}:return` });
    expect(effect?.shadowBlade?.inHand).toBe(true);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'automation.shadowBladeReturn')).toBe(true);
  });

  it('Magic Stone: три камня — заряд тратится броском, на нуле эффект гаснет', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 150, y: 100, ac: '10', hpMax: '60', hpCurrent: 60, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'druid', level: 5 }],
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 18, cha: 10 },
      attacks: [],
      spells: [{ key: 'XGE:Magic Stone', className: 'druid' }],
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XGE:Magic Stone' });

    const caster = room.scene.maps[0]!.tokens[0]!;
    const effect = caster.effects.find((e) => e.sourceKey === 'XGE:Magic Stone');
    expect(effect?.charges?.remaining).toBe(3);
    expect(effect?.actions?.[0]?.id).toBe('throw');

    // Три броска (действием) по 1d6+4 (Мдр 4) при random 0.5 → 8 каждый, 60 − 24 = 36.
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    for (let i = 0; i < 3; i++) {
      if (i > 0) combatOf(room).turns.e1!.actionUsed = false;
      f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: `spell:${effect!.id}:throw`, targetIds: ['t2'] });
    }
    rand.mockRestore();
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(36);
    expect(caster.effects.some((e) => e.sourceKey === 'XGE:Magic Stone')).toBe(false);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'automation.chargesSpent')).toBe(true);
  });

  it('Heat Metal: авто-урон с помехой и повтор бонусным действием', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 150, hpMax: '40', hpCurrent: 40, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Heat Metal', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 3, current: 2, max: 2 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Heat Metal',
      slotLevel: 3,
      targetIds: ['t2'],
    });
    rand.mockRestore();

    const tokens = room.scene.maps[0]!.tokens;
    const target = tokens[1]!;
    expect(target.hpCurrent).toBeLessThan(40);
    const holding = target.effects.find((e) => e.sourceKey === 'XPHB:Heat Metal' && !e.concentration);
    expect(holding?.modifiers.map((m) => [m.target, m.mode])).toEqual([
      ['attack', 'disadvantage'],
      ['check', 'disadvantage'],
    ]);
    const effect = tokens[0]!.effects.find((e) => e.sourceKey === 'XPHB:Heat Metal' && e.concentration);
    const burn = effect?.actions?.[0];
    expect(burn?.cost).toBe('bonus');

    const before = target.hpCurrent;
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: `spell:${effect!.id}:burn`,
      targetIds: ['t2'],
    });

    expect(target.hpCurrent).toBeLessThan(before);
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
  });

  it('Eldritch Blast: Agonizing добавляет мод. характеристики к урону', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 200, y: 100, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 18 },
      classes: [{ className: 'warlock', level: 1 }],
      invocations: ['XPHB:Agonizing Blast'],
      spells: [{ key: 'XPHB:Eldritch Blast', className: 'warlock' }],
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValueOnce(0.5).mockReturnValueOnce(0);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Eldritch Blast',
      targetIds: ['t2'],
    });
    rand.mockRestore();

    // 1d10(1) + мод. Харизмы 4 = 5.
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(25);
  });

  it('Направленный удар: +10 к промаху заклинательной атаки (Guiding Bolt)', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 200, y: 100, hpMax: '30', hpCurrent: 30, ac: '20', showStats: false, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 6, subclass: 'war' }],
      spells: [{ key: 'XPHB:Guiding Bolt', className: 'cleric' }],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [{ level: 1, current: 1, max: 1 }],
      resources: [{ id: 'cd1', key: 'cleric:channelDivinity', name: 'Проведение', current: 2, max: 2, reset: 'short' }],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.3); // d20 7 (+6) — промах по AC 20
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Guiding Bolt',
      slotLevel: 1,
      targetIds: ['t2'],
    });

    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'feature:cleric.war:guidedStrike:self')
    );
    expect(offer).toBeDefined();
    f.invoke('reaction:respond', { id: offer!.id, optionId: 'feature:cleric.war:guidedStrike:self' });
    rand.mockRestore();

    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(22); // 13 + 10 ≥ 20 → 4d6 по 2
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
  });

  it('Направленный удар: Guiding Bolt в упор в мгле по скрытым статам — окно и +10', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', {
          x: 150,
          y: 100,
          hpMax: '30',
          hpCurrent: 30,
          ac: '20',
          faction: 'enemy',
          showStats: false,
        }),
      ],
      { p1: 'lib1' }
    );
    room.scene.maps[0]!.zones.push({
      id: 'fog',
      name: 'Fog Cloud',
      sourceKey: 'XPHB:Fog Cloud',
      sourceId: 't1',
      origin: { x: 125, y: 100 },
      area: { shape: 'sphere', size: 30 },
      duration: { type: 'rounds', rounds: 10 },
      flags: { obscured: 'heavy' },
    });
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 6, subclass: 'war' }],
      spells: [{ key: 'XPHB:Guiding Bolt', className: 'cleric' }],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [{ level: 1, current: 1, max: 1 }],
      resources: [{ id: 'cd1', key: 'cleric:channelDivinity', name: 'Проведение', current: 2, max: 2, reset: 'short' }],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.3); // d20 7 (+6) — промах по AC 20
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Guiding Bolt',
      slotLevel: 1,
      targetIds: ['t2'],
    });

    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'feature:cleric.war:guidedStrike:self')
    );
    expect(offer).toBeDefined();
    f.invoke('reaction:respond', { id: offer!.id, optionId: 'feature:cleric.war:guidedStrike:self' });
    rand.mockRestore();

    // 13 + 10 ≥ AC 20; 4d6 по 2 — 8 урона.
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(22);
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
  });

  it('Shield отменяет попадание заклинательной атаки', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { libraryItemId: 'lib2', x: 200, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1', p2: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      spells: [{ key: 'XPHB:Fire Bolt', className: 'wizard' }],
    };
    room.resources.p1 = makeResources();
    room.sheets.p2 = { ...casterSheet(), ac: '20', spells: [{ key: 'XPHB:Shield', className: 'wizard' }] };
    room.resources.p2 = { ...casterResources(), spellSlots: [{ level: 1, current: 1, max: 1 }] };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 17 (+7) — попадание по AC 20
    const f1 = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f1.ctx);
    registerReactionHandlers(f1.ctx);

    f1.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Fire Bolt', targetIds: ['t2'] });

    const shield = pendingOffers('TEST').find((o) => o.options.some((op) => op.id === 'spell:XPHB:Shield'));
    expect(shield).toBeDefined();

    const f2 = makeCtx(room, { playerId: 'p2' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: shield!.id, optionId: 'spell:XPHB:Shield' });
    rand.mockRestore();

    expect(room.resources.p2!.hp.current).toBe(30); // +5 AC отменил попадание
    expect(room.resources.p2!.spellSlots[0]!.current).toBe(0);
  });

  it('Направленный удар после Щита: заклинательная атака снова попадает', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { libraryItemId: 'lib2', x: 200, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1', p2: 'lib2' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 6, subclass: 'war' }],
      spells: [{ key: 'XPHB:Guiding Bolt', className: 'cleric' }],
    };
    room.resources.p1 = {
      ...casterResources(),
      spellSlots: [{ level: 1, current: 1, max: 1 }],
      resources: [{ id: 'cd1', key: 'cleric:channelDivinity', name: 'Проведение', current: 2, max: 2, reset: 'short' }],
    };
    room.sheets.p2 = { ...casterSheet(), ac: '20', spells: [{ key: 'XPHB:Shield', className: 'wizard' }] };
    room.resources.p2 = { ...casterResources(), spellSlots: [{ level: 1, current: 1, max: 1 }] };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 17 (+6) = 23 → попадание по AC 20
    const f1 = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f1.ctx);
    registerReactionHandlers(f1.ctx);

    f1.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Guiding Bolt', slotLevel: 1, targetIds: ['t2'] });

    const shield = pendingOffers('TEST').find((o) => o.options.some((op) => op.id === 'spell:XPHB:Shield'));
    expect(shield).toBeDefined();
    const f2 = makeCtx(room, { playerId: 'p2' });
    registerReactionHandlers(f2.ctx);
    f2.invoke('reaction:respond', { id: shield!.id, optionId: 'spell:XPHB:Shield' });

    const miss = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'feature:cleric.war:guidedStrike:self')
    );
    expect(miss).toBeDefined();
    f1.invoke('reaction:respond', { id: miss!.id, optionId: 'feature:cleric.war:guidedStrike:self' });
    rand.mockRestore();

    expect(room.resources.p2!.hp.current).toBeLessThan(30);
    expect(room.resources.p1!.resources[0]!.current).toBe(1);
  });

  it('Eldritch Blast (2 луча): окно реакции на промах, следующий луч — после ответа', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 200, y: 100, hpMax: '30', hpCurrent: 30, ac: '20', showStats: false, faction: 'enemy' }),
        makeToken('t3', { libraryItemId: 'lib3', x: 150, y: 150, hpMax: '30', hpCurrent: 30, faction: 'ally' }),
      ],
      { p1: 'lib1', p3: 'lib3' }
    );
    room.players.push({ id: 'p1', name: 'P1', role: 'player', isConnected: true, socketId: null });
    room.players.push({ id: 'p3', name: 'P3', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      ...casterSheet(),
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 18 },
      classes: [{ className: 'warlock', level: 5 }],
      spells: [{ key: 'XPHB:Eldritch Blast', className: 'warlock' }],
    };
    room.resources.p1 = makeResources({ hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 } });
    room.sheets.p3 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 6, subclass: 'war' }],
      spells: [],
    };
    room.resources.p3 = {
      ...casterResources(),
      spellSlots: [],
      resources: [{ id: 'cd1', key: 'cleric:channelDivinity', name: 'Проведение', current: 2, max: 2, reset: 'short' }],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.3); // d20 7 (+7) — промах по AC 20, 1d10 = 4
    const f1 = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f1.ctx);
    registerReactionHandlers(f1.ctx);

    f1.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Eldritch Blast', targetIds: ['t2'] });

    const offer = () =>
      pendingOffers('TEST').find((o) => o.options.some((op) => op.id === 'feature:cleric.war:guidedStrike'));
    const first = offer();
    expect(first).toBeDefined();
    const f3 = makeCtx(room, { playerId: 'p3' });
    registerReactionHandlers(f3.ctx);
    f3.invoke('reaction:respond', { id: first!.id, optionId: 'feature:cleric.war:guidedStrike' });

    // Второй луч брошен после ответа и тоже промахнулся — снова окно.
    const attacks = room.chat.filter((m) => m.kind === 'roll' && m.rollKind === 'attack');
    expect(attacks).toHaveLength(2);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(26); // 1d10 → 4 от первого луча
    const second = offer();
    expect(second).toBeDefined();
    f3.invoke('reaction:respond', { id: second!.id, optionId: null });
    rand.mockRestore();

    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(room.resources.p3!.resources[0]!.current).toBe(1);
  });

  it('Направленный удар: врагу атакующего +10 не предлагается', () => {
    const room = makeRoom(
      [
        makeToken('t1', {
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
          x: 100,
          y: 100,
          faction: 'enemy',
        }),
        makeToken('t2', {
          libraryItemId: 'lib2',
          isPlayerToken: true,
          faction: 'ally',
          x: 150,
          y: 100,
          hpMax: '30',
          hpCurrent: 30,
          ac: '20',
        }),
        makeToken('t3', {
          libraryItemId: 'lib3',
          isPlayerToken: true,
          faction: 'ally',
          x: 150,
          y: 150,
          hpMax: '30',
          hpCurrent: 30,
        }),
      ],
      { p2: 'lib2', p3: 'lib3' }
    );
    room.players.push({ id: 'p2', name: 'P2', role: 'player', isConnected: true, socketId: null });
    room.players.push({ id: 'p3', name: 'P3', role: 'player', isConnected: true, socketId: null });
    room.sheets.p2 = { ...casterSheet(), ac: '20', spells: [] };
    room.resources.p2 = casterResources();
    room.sheets.p3 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 6, subclass: 'war' }],
      spells: [],
    };
    room.resources.p3 = {
      ...casterResources(),
      spellSlots: [],
      resources: [{ id: 'cd1', key: 'cleric:channelDivinity', name: 'Проведение', current: 2, max: 2, reset: 'short' }],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.3); // d20 = 7 — промах врага по AC 20
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    expect(
      pendingOffers('TEST').some((o) => o.options.some((op) => op.id.startsWith('feature:cleric.war:guidedStrike')))
    ).toBe(false);
    expect(room.resources.p3!.resources[0]!.current).toBe(2);
  });

  it('Направленный удар: союзный питомец (не игрок) +10 получает', () => {
    const room = makeRoom(
      [
        makeToken('t1', {
          attacks: [
            {
              name: 'Клыки',
              hit: 'd20',
              damage: '1d6',
              damageType: 'piercing',
              rangeType: 'melee',
              rangeNormal: 5,
              rangeLong: 0,
            },
          ],
          isPlayerToken: false,
          faction: 'ally',
          x: 100,
          y: 100,
          hpMax: '30',
          hpCurrent: 30,
        }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '20', faction: 'enemy' }),
        makeToken('t3', {
          libraryItemId: 'lib3',
          isPlayerToken: true,
          faction: 'ally',
          x: 150,
          y: 150,
          hpMax: '30',
          hpCurrent: 30,
        }),
      ],
      { p3: 'lib3' }
    );
    room.players.push({ id: 'p3', name: 'P3', role: 'player', isConnected: true, socketId: null });
    room.sheets.p3 = {
      ...casterSheet(),
      abilities: { ...casterSheet().abilities, wis: 16 },
      classes: [{ className: 'cleric', level: 6, subclass: 'war' }],
      spells: [],
    };
    room.resources.p3 = {
      ...casterResources(),
      spellSlots: [],
      resources: [{ id: 'cd1', key: 'cleric:channelDivinity', name: 'Проведение', current: 2, max: 2, reset: 'short' }],
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.3); // d20 = 7 — промах питомца по AC 20
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    rand.mockRestore();

    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'feature:cleric.war:guidedStrike')
    );
    expect(offer).toBeDefined();
    const f3 = makeCtx(room, { playerId: 'p3' });
    registerReactionHandlers(f3.ctx);
    f3.invoke('reaction:respond', { id: offer!.id, optionId: null });
  });

  it("Hex: метка переносится на новую цель после смерти старой", () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 150, hpMax: '10', hpCurrent: 10, faction: 'enemy' }),
        makeToken('t3', { x: 100, y: 300, hpMax: '10', hpCurrent: 10, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Hex', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 1, current: 1, max: 1 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Hex',
      slotLevel: 1,
      targetIds: ['t2'],
      variant: 'int',
    });

    const tokens = room.scene.maps[0]!.tokens;
    const mark = tokens[0]!.effects.find((e) => e.sourceKey === 'XPHB:Hex' && e.modifiers.length)!;
    expect(mark.modifiers[0]?.filter?.targetId).toBe('t2');
    const chip = tokens[1]!.effects.find((e) => e.sourceKey === 'XPHB:Hex' && e.mark);
    expect(chip?.mark).toBe(true);
    expect(chip?.modifiers[0]).toMatchObject({
      target: 'check',
      mode: 'disadvantage',
      filter: { ability: 'int' },
    });
    expect(checkPartsForToken(room, tokens[1]!, { ability: 'int' }).mode).toBe('d');
    expect(checkPartsForToken(room, tokens[1]!, { ability: 'str' }).mode).toBeUndefined();

    // Настоящая смерть цели: чистильщик эффектов не должен снять сам Hex
    // вместе с действием «Перенести метку».
    f.ctx.manager.adjustTokenHp(room, 'm1', tokens[1]!, -100, { damageEvent: true });
    expect(tokens[1]!.conditions.some((c) => c.key === 'dead')).toBe(true);
    expect(tokens[0]!.effects.some((e) => e.id === mark.id)).toBe(true);
    combatOf(room).turns.e1!.bonusActionUsed = false; // перенос — на следующем ходу
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: `spell:${mark.id}:remark`,
      targetIds: ['t3'],
    });

    expect(mark.modifiers[0]?.filter?.targetId).toBe('t3');
    expect(tokens[1]!.effects.some((e) => e.sourceKey === 'XPHB:Hex' && e.mark)).toBe(false);
    const movedChip = tokens[2]!.effects.find((e) => e.sourceKey === 'XPHB:Hex' && e.mark);
    expect(movedChip?.mark).toBe(true);
    expect(movedChip?.modifiers[0]).toMatchObject({
      target: 'check',
      mode: 'disadvantage',
      filter: { ability: 'int' },
    });
    expect(checkPartsForToken(room, tokens[2]!, { ability: 'int' }).mode).toBe('d');
    expect(checkPartsForToken(room, tokens[1]!, { ability: 'int' }).mode).toBeUndefined();
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'automation.markMoved')).toBe(true);
  });

  it("Hex: перенос метки при живой цели отклоняется", () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 150, hpMax: '10', hpCurrent: 10, faction: 'enemy' }),
        makeToken('t3', { x: 100, y: 300, hpMax: '10', hpCurrent: 10, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Hex', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 1, current: 1, max: 1 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Hex', slotLevel: 1, targetIds: ['t2'] });
    const mark = room.scene.maps[0]!.tokens[0]!.effects.find((e) => e.sourceKey === 'XPHB:Hex' && e.modifiers.length)!;
    combatOf(room).turns.e1!.bonusActionUsed = false; // перенос — на следующем ходу

    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: `spell:${mark.id}:remark`,
      targetIds: ['t3'],
    });

    const error = f.selfEvents('chat:error')[0]?.payload as { code?: string } | undefined;
    expect(error?.code).toBe('markTargetAlive');
    expect(mark.modifiers[0]?.filter?.targetId).toBe('t2');
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(false);
  });

  it('Far Step снимает прошлую концентрацию Hex', () => {
    const room = makePlainRoom({ controllers: { p1: 'lib1' } });
    room.scene.maps[0]!.tokens.push(
      makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
      makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, faction: 'enemy' })
    );
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'warlock', level: 9 }],
      spells: [
        { key: 'XPHB:Hex', className: 'warlock' },
        { key: 'XGE:Far Step', className: 'warlock' },
      ],
      hpMax: '30',
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [
        { level: 1, current: 1, max: 1 },
        { level: 5, current: 1, max: 1 },
      ],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    const caster = room.scene.maps[0]!.tokens[0]!;
    const target = room.scene.maps[0]!.tokens[1]!;

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Hex', slotLevel: 1, targetIds: ['t2'] });
    expect(caster.effects.some((e) => e.sourceKey === 'XPHB:Hex' && e.concentration)).toBe(true);
    expect(target.effects.some((e) => e.sourceKey === 'XPHB:Hex')).toBe(true);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XGE:Far Step',
      slotLevel: 5,
      origin: { x: 25, y: 25 },
    });
    expect(caster.effects.some((e) => e.sourceKey === 'XPHB:Hex')).toBe(false);
    expect(target.effects.some((e) => e.sourceKey === 'XPHB:Hex')).toBe(false);
    expect(caster.effects.some((e) => e.sourceKey === 'XGE:Far Step' && e.concentration)).toBe(true);
  });

  it('Light: эффект-источник света вешается на цель', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 150, hpMax: '10', hpCurrent: 10, faction: 'ally' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Light', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Light', targetIds: ['t2'] });

    const effect = room.scene.maps[0]!.tokens[1]!.effects.find((e) => e.sourceKey === 'XPHB:Light');
    expect(effect?.light).toEqual({ bright: 20, dim: 20 });
  });

  it('Darkness гасит Light на токене, но Light внутри Darkness сразу гаснет', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 150, hpMax: '10', hpCurrent: 10, faction: 'ally' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      spells: [
        { key: 'XPHB:Light', className: 'wizard' },
        { key: 'XPHB:Darkness', className: 'wizard' },
      ],
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 2, current: 1, max: 1 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Light', targetIds: ['t2'] });
    expect(room.scene.maps[0]!.tokens[1]!.effects.some((e) => e.sourceKey === 'XPHB:Light')).toBe(true);
    combatOf(room).turns.e1!.actionUsed = false;
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Darkness',
      slotLevel: 2,
      origin: { x: 100, y: 150 },
    });

    expect(room.scene.maps[0]!.tokens[1]!.effects.some((e) => e.sourceKey === 'XPHB:Light')).toBe(false);
    expect(room.scene.maps[0]!.zones.some((z) => z.sourceKey === 'XPHB:Darkness')).toBe(true);

    // Повторный Light в той же тьме гаснет сразу (эффект не остаётся).
    combatOf(room).turns.e1!.actionUsed = false;
    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Light', targetIds: ['t2'] });
    expect(room.scene.maps[0]!.tokens[1]!.effects.some((e) => e.sourceKey === 'XPHB:Light')).toBe(false);
  });

  it('Flame Blade (равный уровень) гасит Darkness, висящую на карте', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 400, y: 100, hpMax: '10', hpCurrent: 10, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      spells: [{ key: 'XPHB:Flame Blade', className: 'druid' }],
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 2, current: 1, max: 1 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    // Тьма чужака (источник t2) уже на карте; t1 стоит внутри неё.
    const darknessDef: AutomationDef = {
      key: 'XPHB:Darkness',
      name: 'Darkness',
      resolution: 'effect',
      concentration: true,
      zone: {
        area: { shape: 'sphere', size: 15 },
        origin: 'point',
        duration: { type: 'concentration' },
        flags: { blocksLight: true },
      },
    };
    createZoneFromDef(f.ctx, {
      caster: room.scene.maps[0]!.tokens[1]!,
      mapId: 'm1',
      def: darknessDef,
      stats: null,
      origin: { x: 100, y: 100 },
    });
    expect(room.scene.maps[0]!.zones).toHaveLength(1);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Flame Blade',
      slotLevel: 2,
      targetIds: ['t1'],
    });

    expect(room.scene.maps[0]!.zones).toHaveLength(0);
    const effect = room.scene.maps[0]!.tokens[0]!.effects.find((e) => e.sourceKey === 'XPHB:Flame Blade');
    expect(effect?.light).toEqual({ bright: 10, dim: 10 });
  });

  it('Daylight: зона-солнечный свет в точке', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' })], {
      p1: 'lib1',
    });
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Daylight', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 3, current: 1, max: 1 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Daylight',
      slotLevel: 3,
      origin: { x: 200, y: 100 },
    });

    expect(room.scene.maps[0]!.zones[0]?.light).toEqual({ bright: 60, dim: 60, sunlight: true });
  });

  it('Moonbeam: перемещение зоны действием и сейв по входу', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 600, hpMax: '40', hpCurrent: 40, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Moonbeam', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 2, current: 1, max: 1 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Moonbeam',
      slotLevel: 2,
      origin: { x: 100, y: 200 },
    });
    const zone = room.scene.maps[0]!.zones[0]!;
    expect(zone).toBeDefined();

    combatOf(room).turns.e1!.actionUsed = false; // перемещение — на следующем ходу
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: `zone:${zone.id}:move`,
      origin: { x: 100, y: 600 },
    });
    rand.mockRestore();

    expect(zone.origin.y).toBe(600);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBeLessThan(40);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'automation.zoneMoved')).toBe(true);
  });

  it('Wall of Light: луч без состоявшейся атаки (фамильяр без Pact) не сокращает стену', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 100, y: 200, hpMax: '40', hpCurrent: 40, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XGE:Wall of Light', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 5, current: 1, max: 1 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XGE:Wall of Light',
      slotLevel: 5,
      origin: { x: 100, y: 300 },
      direction: { x: 200, y: 300 },
    });
    const zone = room.scene.maps[0]!.zones.find((z) => z.sourceKey === 'XGE:Wall of Light')!;
    expect(zone.area.size).toBe(60);
    // Фамильяр без Pact of the Chain атаковать не может — броска нет, стена не меняется.
    room.scene.maps[0]!.tokens[0]!.summon = { casterTokenId: 't1', spellKey: 'XPHB:Find Familiar', pact: false };
    combatOf(room).turns.e1!.actionUsed = false; // каст израсходовал действие — вернём под луч
    f.emitted.length = 0;
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: `zone:${zone.id}:beam`,
      targetIds: ['t2'],
    });
    expect(zone.area.size).toBe(60);
    expect(
      f.emitted.some(
        (e) => e.event === 'chat:error' && (e.payload as { code?: string } | undefined)?.code === 'familiarNoAttack'
      )
    ).toBe(true);
  });

  it('Moonbeam: перемещение дальше лимита и чужим игроком отклоняется', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t3', { libraryItemId: 'lib2', x: 300, y: 300, faction: 'ally' }),
      ],
      { p1: 'lib1', p2: 'lib2' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Moonbeam', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 2, current: 1, max: 1 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Moonbeam',
      slotLevel: 2,
      origin: { x: 100, y: 100 },
    });
    const zone = room.scene.maps[0]!.zones[0]!;
    combatOf(room).turns.e1!.actionUsed = false;

    // 70 фт > 60 фт.
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: `zone:${zone.id}:move`,
      origin: { x: 100, y: 800 },
    });
    expect((f.selfEvents('chat:error')[0]?.payload as { code?: string })?.code).toBe('outOfRange');
    expect(zone.origin.y).toBe(100);

    // Чужой игрок: своим токеном пытается двигать чужую зону.
    const other = makeCtx(room, { playerId: 'p2' });
    registerActionHandlers(other.ctx);
    other.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't3',
      actionId: `zone:${zone.id}:move`,
      origin: { x: 100, y: 150 },
    });
    expect((other.selfEvents('chat:error')[0]?.payload as { code?: string })?.code).toBe('notYourToken');
  });

  it('Moonbeam: DM боссом не двигает чужую зону, а токеном кастера — может', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t3', { x: 300, y: 300, faction: 'enemy' }),
        makeToken('t2', { x: 100, y: 600, hpMax: '40', hpCurrent: 40, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Moonbeam', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 2, current: 1, max: 1 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Moonbeam',
      slotLevel: 2,
      origin: { x: 100, y: 200 },
    });
    const zone = room.scene.maps[0]!.zones[0]!;
    combatOf(room).turns.e1!.actionUsed = false;

    const dm = makeCtx(room, { dm: true });
    registerActionHandlers(dm.ctx);
    dm.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't3',
      actionId: `zone:${zone.id}:move`,
      origin: { x: 300, y: 300 },
    });
    expect((dm.selfEvents('chat:error')[0]?.payload as { code?: string })?.code).toBe('notYourToken');
    expect(zone.origin).toEqual({ x: 100, y: 200 });

    dm.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: `zone:${zone.id}:move`,
      origin: { x: 100, y: 250 },
    });
    expect(zone.origin).toEqual({ x: 100, y: 250 });
  });

  it('Create Bonfire: создаёт зону-костёр, бьёт при касте и в конце хода цели', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 200, y: 100, hpMax: '40', hpCurrent: 40, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XGE:Create Bonfire', className: 'wizard' }] };
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XGE:Create Bonfire',
      origin: { x: 200, y: 100 },
    });
    const zone = room.scene.maps[0]!.zones.find((z) => z.sourceKey === 'XGE:Create Bonfire');
    expect(zone).toBeDefined();
    expect(zone!.area).toEqual({ shape: 'cube', size: 5 });
    const target = room.scene.maps[0]!.tokens[1]!;
    expect(target.hpCurrent).toBeLessThan(40);
    expect(
      room.scene.maps[0]!.tokens[0]!.effects.some((e) => e.concentration && e.sourceKey === 'XGE:Create Bonfire')
    ).toBe(true);

    const afterCast = target.hpCurrent;
    tickZones(f.ctx, room, 'm1', target, 'end');
    rand.mockRestore();
    expect(target.hpCurrent).toBeLessThan(afterCast);
  });

  it('Call Lightning: удар при касте и повтор действием зоны', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 250, y: 100, hpMax: '40', hpCurrent: 40, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Call Lightning', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 3, current: 1, max: 1 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Call Lightning',
      slotLevel: 3,
      origin: { x: 250, y: 100 },
    });
    rand.mockRestore();

    const target = room.scene.maps[0]!.tokens[1]!;
    expect(target.hpCurrent).toBeLessThan(40);
    const zone = room.scene.maps[0]!.zones[0]!;
    expect(zone.actions?.[0]?.id).toBe('strike');

    combatOf(room).turns.e1!.actionUsed = false;
    const before = target.hpCurrent;
    const rand2 = vi.spyOn(Math, 'random').mockReturnValue(0);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: `zone:${zone.id}:strike`,
      origin: { x: 250, y: 100 },
    });
    rand2.mockRestore();

    expect(target.hpCurrent).toBeLessThan(before);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
  });

  it('концентрация не снимает Daylight: каст Call Lightning оставляет обе зоны', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' })], {
      p1: 'lib1',
    });
    room.sheets.p1 = {
      ...casterSheet(),
      spells: [
        { key: 'XPHB:Daylight', className: 'wizard' },
        { key: 'XPHB:Call Lightning', className: 'wizard' },
      ],
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 3, current: 2, max: 2 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Daylight',
      slotLevel: 3,
      origin: { x: 300, y: 100 },
    });
    combatOf(room).turns.e1!.actionUsed = false;
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Call Lightning',
      slotLevel: 3,
      origin: { x: 250, y: 100 },
    });

    const keys = room.scene.maps[0]!.zones.map((z) => z.sourceKey).sort();
    expect(keys).toEqual(['XPHB:Call Lightning', 'XPHB:Daylight']);
  });

  it("Dragon's Breath: без точки области Выдох отклоняется", () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.scene.maps[0]!.tokens[0]!.effects.push({
      id: 'db1',
      name: "Dragon's Breath",
      sourceId: 't1',
      duration: { type: 'concentration' },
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

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'spell:db1:breath' });

    const error = f.selfEvents('chat:error')[0]?.payload as { code?: string } | undefined;
    expect(error?.code).toBe('noAreaPoint');
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
  });
});
