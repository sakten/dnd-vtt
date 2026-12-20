import { describe, expect, it, vi } from 'vitest';
import { type EffectInstance, type TokenStatblock } from 'shared/domain';
import { registerActionHandlers } from '../actions';
import { registerResourceHandlers } from '../resources';
import { registerSpellHandlers } from '../spells';
import { registerDiceHandlers } from '../dice';
import { registerRollAnimHandlers } from '../rollAnim';
import { makeCombatRoom as makeRoom, makeResources, makeRoom as makePlainRoom, makeToken } from '../../test/fixtures';
import { makeConnCtx as makeCtx } from '../../test/ctx';
import { combatOf, casterSheet, casterResources } from '../../test/handlers';

describe('spell:cast', () => {
  it('тратит ячейку/действие, кидает спасбросок и урон', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1' }), makeToken('t2', { hpMax: '30', hpCurrent: 30 })],
      { p1: 'lib1' }
    );
    room.sheets.p1 = casterSheet();
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 0, y: 0 },
    });

    expect(room.resources.p1!.spellSlots[0]!.current).toBe(0);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'save')).toBe(true);
  });

  it('Invisibility: каст другого заклинания досрочно обрывает невидимость', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.sheets.p1 = {
      ...casterSheet(),
      spells: [
        { key: 'XPHB:Invisibility', className: 'wizard' },
        { key: 'XPHB:See Invisibility', className: 'wizard' },
      ],
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 2, current: 2, max: 2 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    const token = room.scene.maps[0]!.tokens[0]!;

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Invisibility',
      slotLevel: 2,
      targetIds: ['t1'],
    });
    expect(token.conditions.some((c) => c.key === 'invisible')).toBe(true);

    combatOf(room).turns.e1!.actionUsed = false;
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:See Invisibility',
      slotLevel: 2,
      targetIds: ['t1'],
    });
    expect(token.conditions.some((c) => c.key === 'invisible')).toBe(false);
    expect(token.effects.some((e) => e.seesInvisible === true)).toBe(true);
  });

  it('Greater Invisibility: каст не обрывает невидимость', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.sheets.p1 = {
      ...casterSheet(),
      spells: [
        { key: 'XPHB:Greater Invisibility', className: 'wizard' },
        { key: 'XPHB:See Invisibility', className: 'wizard' },
      ],
    };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [
        { level: 2, current: 1, max: 1 },
        { level: 4, current: 1, max: 1 },
      ],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    const token = room.scene.maps[0]!.tokens[0]!;

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Greater Invisibility',
      slotLevel: 4,
      targetIds: ['t1'],
    });
    expect(token.conditions.some((c) => c.key === 'invisible')).toBe(true);

    combatOf(room).turns.e1!.actionUsed = false;
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:See Invisibility',
      slotLevel: 2,
      targetIds: ['t1'],
    });
    expect(token.conditions.some((c) => c.key === 'invisible')).toBe(true);
  });

  it('Invisibility: ручное снятие концентрации снимает невидимость и рассылает token:update цели', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }), makeToken('t2', { x: 150, y: 100 })],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Invisibility', className: 'wizard' }] };
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 2, current: 2, max: 2 }],
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    const target = room.scene.maps[0]!.tokens[1]!;

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Invisibility',
      slotLevel: 2,
      targetIds: ['t2'],
    });
    expect(target.conditions.some((c) => c.key === 'invisible')).toBe(true);

    f.invoke('spell:endConcentration', { mapId: 'm1', tokenId: 't1' });

    expect(target.conditions.some((c) => c.key === 'invisible')).toBe(false);
    const updates = f.emitted
      .filter((e) => e.event === 'token:update')
      .map((e) => (e.payload as { token: { id: string } }).token.id);
    expect(updates).toContain('t2');
  });

  it('Ярость запрещает каст заклинаний', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    const tk = room.scene.maps[0]!.tokens[0]!;
    tk.effects = [
      {
        id: 'rage1',
        name: 'Ярость',
        duration: { type: 'rounds', rounds: 10 },
        modifiers: [],
        restrictions: { noSpells: true },
      },
    ];
    room.sheets.p1 = casterSheet();
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 0, y: 0 },
    });

    expect(room.resources.p1!.spellSlots[0]!.current).toBe(casterResources().spellSlots[0]!.current);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
  });

  it('Shocking Grasp на попадании запрещает OA цели', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Shocking Grasp', className: 'wizard' }] };
    room.resources.p1 = casterResources();
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8);
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Shocking Grasp', targetIds: ['t2'] });
    rand.mockRestore();

    const target = room.scene.maps[0]!.tokens[1]!;
    expect(target.effects.some((e) => e.restrictions?.noOpportunityAttacks)).toBe(true);
    expect(target.hpCurrent).toBeLessThan(30);
  });

  it('замедление: шанс провала заклинания с соматическим компонентом', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1' }), makeToken('t2', { hpMax: '30', hpCurrent: 30 })],
      { p1: 'lib1' }
    );
    room.sheets.p1 = casterSheet();
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    f.ctx.manager.applyEffect(room, room.scene.maps[0]!.tokens[0]!, {
      id: 'slow1',
      name: 'Slow',
      sourceId: 't2',
      duration: { type: 'untilSave', ability: 'wis', dc: 20, timing: 'end' },
      modifiers: [],
      restrictions: { spellFailureChance: 25 },
    });
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.1); // d100 = 11 → провал
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 0, y: 0 },
    });
    rand.mockRestore();

    expect(room.resources.p1!.spellSlots[0]!.current).toBe(0);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
    expect(room.chat.some((m) => m.kind === 'roll' && m.labelParams?.subject?.includes('провал'))).toBe(true);
  });

  it('Slow: после бонусного действия каст действием не тратит ячейку', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1' }), makeToken('t2', { hpMax: '30', hpCurrent: 30 })],
      { p1: 'lib1' }
    );
    room.sheets.p1 = casterSheet();
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    f.ctx.manager.applyEffect(room, room.scene.maps[0]!.tokens[0]!, {
      id: 'slow1',
      name: 'Slow',
      sourceId: 't2',
      duration: { type: 'untilSave', ability: 'wis', dc: 20, timing: 'end' },
      modifiers: [],
      restrictions: { noReactions: true, actionOrBonusOnly: true, oneAttackOnly: true },
    });
    combatOf(room).turns.e1!.bonusActionUsed = true;

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 0, y: 0 },
    });

    expect((f.selfEvents('chat:error')[0]?.payload as { code?: string } | undefined)?.code).toBe('noActions');
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(1);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
  });

  it('Долгое накладывание: в бою отклоняется, вне боя — работает', () => {
    const tokens = () => [
      makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
      makeToken('t2', { faction: 'ally', x: 125, y: 100, hpMax: '30', hpCurrent: 30 }),
    ];
    const sheet = () => ({ ...casterSheet(), spells: [{ key: 'XPHB:Prayer of Healing', className: 'wizard' }] });
    const resources = () => ({ ...casterResources(), spellSlots: [{ level: 2, current: 1, max: 1 }] });

    const room = makeRoom(tokens(), { p1: 'lib1' });
    room.sheets.p1 = sheet();
    room.resources.p1 = resources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Prayer of Healing',
      slotLevel: 2,
      targetIds: ['t2'],
    });
    expect((f.selfEvents('chat:error')[0]?.payload as { code?: string } | undefined)?.code).toBe('spellLongCast');
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(1);

    // Вне боя каст проходит.
    const rest = makeRoom(tokens(), { p1: 'lib1' });
    rest.sheets.p1 = sheet();
    rest.resources.p1 = resources();
    combatOf(rest).active = false;
    const fr = makeCtx(rest, { playerId: 'p1' });
    registerSpellHandlers(fr.ctx);

    fr.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Prayer of Healing',
      slotLevel: 2,
      targetIds: ['t2'],
    });
    expect(fr.emitted.filter((e) => e.event === 'chat:error')).toEqual([]);
    expect(rest.resources.p1!.spellSlots[0]!.current).toBe(0);
  });

  it('Chain Lightning: игрок выбирает первую цель, скачки — авто по врагам в 30 фт', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { faction: 'enemy', x: 200, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t3', { faction: 'enemy', x: 225, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t4', { faction: 'ally', x: 200, y: 150, hpMax: '30', hpCurrent: 30 }),
        makeToken('t5', { faction: 'enemy', x: 600, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Chain Lightning', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 6, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0); // 10d8 = 10, спас d20 = 1 (провал)
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Chain Lightning',
      slotLevel: 6,
      targetIds: ['t2'],
    });
    rand.mockRestore();

    expect(f.emitted.filter((e) => e.event === 'chat:error')).toEqual([]);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(20); // первая цель
    expect(room.scene.maps[0]!.tokens[2]!.hpCurrent).toBe(20); // скачок: враг в 5 фт
    expect(room.scene.maps[0]!.tokens[3]!.hpCurrent).toBe(30); // союзник рядом — не задет
    expect(room.scene.maps[0]!.tokens[4]!.hpCurrent).toBe(30); // враг в 40 фт — не задет
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(0);
  });

  it('Steel Wind Strike: до 5 целей, затем телепорт рядом с целью', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { faction: 'enemy', x: 225, y: 225, ac: '12', hpMax: '30', hpCurrent: 30 }),
        makeToken('t3', { faction: 'enemy', x: 325, y: 225, ac: '12', hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Steel Wind Strike', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 5, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.6); // d20=13 (попадание), 6d10 по 7
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Steel Wind Strike',
      slotLevel: 5,
      targetIds: ['t2', 't3'],
      origin: { x: 275, y: 225 }, // в ровно 5 фт от t2, клетка свободна
    });
    rand.mockRestore();

    expect(f.emitted.filter((e) => e.event === 'chat:error')).toEqual([]);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBeLessThan(30);
    expect(room.scene.maps[0]!.tokens[2]!.hpCurrent).toBeLessThan(30);
    // Телепорт — в выбранную точку (центр клетки).
    const caster = room.scene.maps[0]!.tokens[0]!;
    expect([caster.x, caster.y]).toEqual([275, 225]);
  });

  it('Steel Wind Strike: точка вдали от целей — отказ, атаки не идут', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { faction: 'enemy', x: 225, y: 225, ac: '12', hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Steel Wind Strike', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 5, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Steel Wind Strike',
      slotLevel: 5,
      targetIds: ['t2'],
      origin: { x: 600, y: 100 },
    });

    expect((f.selfEvents('chat:error')[0]?.payload as { code?: string } | undefined)?.code).toBe('outOfRange');
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(1);
    expect([room.scene.maps[0]!.tokens[0]!.x, room.scene.maps[0]!.tokens[0]!.y]).toEqual([100, 100]);
  });

  it('Steel Wind Strike: телепорт рядом с крупным врагом (по клеткам, не по центру)', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { faction: 'enemy', x: 200, y: 200, w: 100, h: 100, ac: '12', hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Steel Wind Strike', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 5, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.6); // попадание по AC 12
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Steel Wind Strike',
      slotLevel: 5,
      targetIds: ['t2'],
      origin: { x: 275, y: 275 }, // соседняя с подошвой 2×2 клетка (по центрам было бы 10+ фт)
    });
    rand.mockRestore();

    expect(f.emitted.filter((e) => e.event === 'chat:error')).toEqual([]);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBeLessThan(30);
    const caster = room.scene.maps[0]!.tokens[0]!;
    expect([caster.x, caster.y]).toEqual([275, 275]);
  });

  it('Spiritual Weapon: каст заряжает бесплатный удар, «Перенос» двигает и заряжает снова', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', faction: 'ally', x: 100, y: 100 }),
        makeToken('t2', { faction: 'enemy', x: 175, y: 100, ac: '12', hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Spiritual Weapon', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 2, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);

    // Каст (бонус): сила появилась, удар заряжен, урона нет — он отдельным бесплатным действием.
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Spiritual Weapon',
      slotLevel: 2,
      origin: { x: 150, y: 100 },
    });
    expect(f.emitted.filter((e) => e.event === 'chat:error')).toEqual([]);
    const map = room.scene.maps[0]!;
    const zone = (map.zones ?? []).find((z) => z.sourceKey === 'XPHB:Spiritual Weapon');
    expect(zone).toBeDefined();
    expect(zone!.readyStrike).toBe(true);
    expect(map.tokens[1]!.hpCurrent).toBe(30);
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);

    // Бесплатный удар из центра силы (цель в 5 фт): бонус не тратится ещё раз.
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.6); // попадание, 1d8=5 (+мод Инт 4)
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: `zone:${zone!.id}:strike`, targetIds: ['t2'] });
    rand.mockRestore();
    expect(f.emitted.filter((e) => e.event === 'chat:error')).toEqual([]);
    expect(map.tokens[1]!.hpCurrent).toBe(21);
    expect(zone!.readyStrike).toBe(false);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);

    // Без заряда удар отклоняется.
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: `zone:${zone!.id}:strike`, targetIds: ['t2'] });
    expect((f.selfEvents('chat:error').pop()?.payload as { code?: string } | undefined)?.code).toBe('strikeNotCharged');
    expect(map.tokens[1]!.hpCurrent).toBe(21);

    // Новый ход: «Перенос» (бонус) двигает силу ≤20 фт и снова заряжает удар.
    const errorsBefore = f.selfEvents('chat:error').length;
    combatOf(room).turns.e1!.bonusActionUsed = false;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: `zone:${zone!.id}:move`, origin: { x: 200, y: 100 } });
    expect(f.selfEvents('chat:error').length).toBe(errorsBefore);
    expect([zone!.origin.x, zone!.origin.y]).toEqual([200, 100]);
    expect(zone!.readyStrike).toBe(true);

    const rand2 = vi.spyOn(Math, 'random').mockReturnValue(0.6);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: `zone:${zone!.id}:strike`, targetIds: ['t2'] });
    rand2.mockRestore();
    expect(map.tokens[1]!.hpCurrent).toBe(12);
    expect(zone!.readyStrike).toBe(false);
  });

  it('без выбранного заклинания не кастует', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.sheets.p1 = casterSheet();
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Cure Wounds', slotLevel: 1 });

    expect(room.resources.p1!.spellSlots[0]!.current).toBe(1);
    expect(f.emitted.some((e) => e.event === 'chat:error')).toBe(true);
  });

  it('область: Fireball с origin поражает существ в радиусе', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 300, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t3', { x: 350, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t5', { x: 300, y: 600, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = casterSheet();
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 300, y: 100 },
    });

    const t2 = room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!;
    const t3 = room.scene.maps[0]!.tokens.find((t) => t.id === 't3')!;
    const t5 = room.scene.maps[0]!.tokens.find((t) => t.id === 't5')!;
    const saves = room.chat.filter((m) => m.kind === 'roll' && m.rollKind === 'save');
    expect(saves).toHaveLength(2);
    expect(t2.hpCurrent).toBeLessThan(30);
    expect(t3.hpCurrent).toBeLessThan(30);
    expect(t5.hpCurrent).toBe(30);

    // Косметический эффект: сфера к точке, типы урона и только задетые цели.
    const fx = f.emitted.find((e) => e.event === 'fx:play')?.payload as
      | {
          key: string;
          mode: string;
          types: string[];
          targets: string[];
          area?: { shape: string; size: number };
          origin: { x: number; y: number } | null;
        }
      | undefined;
    expect(fx?.key).toBe('XPHB:Fireball');
    expect(fx?.mode).toBe('damage');
    expect(fx?.types).toEqual(['fire']);
    expect(fx?.area).toEqual({ shape: 'sphere', size: 20 });
    expect(fx?.origin).toEqual({ x: 300, y: 100 });
    expect([...(fx?.targets ?? [])].sort()).toEqual(['t2', 't3']);
  });

  it('файрболл за стену не кастуется: нет чистого пути', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 300, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = casterSheet();
    room.resources.p1 = casterResources();
    room.scene.maps[0]!.walls = [{ id: 'w1', x1: 200, y1: 50, x2: 200, y2: 150, kind: 'wall' }];
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 300, y: 100 },
    });

    expect(
      f.selfEvents('chat:error').some((e) => (e.payload as { code?: string } | undefined)?.code === 'noClearPath')
    ).toBe(true);
    // Ячейка не списана, цели не задеты.
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(1);
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBe(30);
  });

  it('заклинание-атака по большой цели: видна крайняя клетка — каст проходит', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 175, y: 125, w: 100, h: 100, hpMax: '30', hpCurrent: 30, ac: '5' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      spells: [{ key: 'XPHB:Scorching Ray', className: 'wizard' }],
    };
    room.resources.p1 = casterResources();
    // Стена закрывает линию до центра цели, но верхняя левая клетка подошвы видна.
    room.scene.maps[0]!.walls = [{ id: 'w1', x1: 125, y1: 100, x2: 125, y2: 150, kind: 'wall' }];
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Scorching Ray',
      slotLevel: 3,
      targetIds: ['t2'],
    });

    expect(f.selfEvents('chat:error')).toHaveLength(0);
    const fx = f.emitted.find((e) => e.event === 'fx:play')?.payload as { targets?: string[] } | undefined;
    expect(fx?.targets).toEqual(['t2']);
  });

  it('конус от себя: эффект помечен selfArea (Burning Hands)', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      spells: [
        { key: 'XPHB:Fireball', className: 'wizard' },
        { key: 'XPHB:Burning Hands', className: 'wizard' },
      ],
    };
    room.resources.p1 = casterResources();
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Burning Hands',
      slotLevel: 3,
      direction: { x: 300, y: 100 },
    });

    const fx = f.emitted.find((e) => e.event === 'fx:play')?.payload as
      | { area?: { shape: string; size: number }; selfArea?: boolean; direction?: { x: number } | null }
      | undefined;
    expect(fx?.area).toEqual({ shape: 'cone', size: 15 });
    expect(fx?.selfArea).toBe(true);
    expect(fx?.direction).toEqual({ x: 300, y: 100 });
  });

  it('взрыв области: сплошная стена не пропускает эффект', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 400, y: 100, hpMax: '30', hpCurrent: 30 }),
        makeToken('t3', { x: 250, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = casterSheet();
    room.resources.p1 = casterResources();
    room.scene.maps[0]!.walls = [{ id: 'w1', x1: 350, y1: -100, x2: 350, y2: 300, kind: 'wall' }];
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 300, y: 100 },
    });

    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBe(30);
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't3')!.hpCurrent).toBeLessThan(30);
    const fx = f.emitted.find((e) => e.event === 'fx:play')?.payload as { targets?: string[] } | undefined;
    expect(fx?.targets).toEqual(['t3']);
  });

  it('взрыв области огибает угол: укрытие за краем стены не спасает', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 375, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = casterSheet();
    room.resources.p1 = casterResources();
    room.scene.maps[0]!.walls = [{ id: 'w1', x1: 350, y1: 50, x2: 350, y2: 100, kind: 'wall' }];
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 300, y: 100 },
    });

    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBeLessThan(30);
  });

  it('Scorching Ray: каждый луч бьёт свою цель (3 броска)', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1' }),
        makeToken('t2', { hpMax: '40', hpCurrent: 40 }),
        makeToken('t3', { hpMax: '40', hpCurrent: 40 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = {
      ...casterSheet(),
      spells: [{ key: 'XPHB:Scorching Ray', className: 'wizard' }],
    };
    room.resources.p1 = {
      rev: 0,
      hp: { current: 20, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      hitDice: [],
      spellSlots: [{ level: 2, current: 1, max: 1 }],
      pact: { current: 0, max: 0, level: 0 },
      resources: [],
      notes: '',
    };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerRollAnimHandlers(f.ctx);
    f.invoke('player:rollAnimChance', { value: 100 });

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Scorching Ray',
      slotLevel: 2,
      targetIds: ['t2', 't3', 't2'],
    });

    const attacks = room.chat.filter((m) => m.kind === 'roll' && m.rollKind === 'attack');
    expect(attacks).toHaveLength(3);
    const subject = (m: (typeof attacks)[number]) =>
      (m as { labelParams?: { subject?: string } }).labelParams?.subject ?? '';
    expect(subject(attacks[0]!)).toContain('(1/3)');
    expect(subject(attacks[2]!)).toContain('(3/3)');
    // Лучи: анимация d20 только для первого броска, иначе анимации перебивают друг друга.
    expect(f.selfEvents('roll:anim')).toHaveLength(1);
  });

  it('иммунитет к типу урона обнуляет урон атаки', () => {
    const room = makeRoom(
      [
        makeToken('t1'),
        makeToken('t2', {
          hpMax: '30',
          hpCurrent: 30,
          damageDefenses: [{ id: 'd1', type: 'immunity', damageType: 'fire' }],
        }),
      ],
      {}
    );
    room.scene.maps[0]!.tokens[0]!.attacks = [
      { name: 'Огонь', hit: 'd20+20', damage: '2d6', damageType: 'fire', rangeType: 'none', rangeNormal: 0, rangeLong: 0 },
    ];
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });

    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')?.hpCurrent).toBe(30);
  });

  it('Shield накладывает +5 AC и тратит реакцию', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1', ac: '12' })], { p1: 'lib1' });
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Shield', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 1, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Shield' });

    const tk = room.scene.maps[0]!.tokens[0]!;
    expect(tk.effects).toHaveLength(1);
    expect(tk.effects[0]!.modifiers[0]).toMatchObject({ target: 'ac', mode: 'add', value: 5 });
    expect(combatOf(room).turns.e1!.reactionUsed).toBe(true);
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(0);
    expect(f.manager.acForToken(room, tk)).toBe(17);
  });

  it('реакционное заклинание кастуется не в свой ход и тратит реакцию', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1', ac: '12' })], { p1: 'lib1' });
    room.scene.maps[0]!.tokens.push(makeToken('t2'));
    combatOf(room).entries.push({ id: 'e2', tokenId: 't2', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    combatOf(room).currentIndex = 1;
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Shield', className: 'wizard' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 1, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Shield' });

    expect(combatOf(room).turns.e1!.reactionUsed).toBe(true);
    expect(room.scene.maps[0]!.tokens[0]!.effects).toHaveLength(1);
    expect(room.resources.p1!.spellSlots[0]!.current).toBe(0);
    expect(f.emitted.some((e) => e.event === 'chat:error')).toBe(false);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Shield' });
    expect(f.emitted.some((e) => e.event === 'chat:error')).toBe(true);
  });

  it('Bless — концентрация на цели; endConcentration снимает эффекты', () => {    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1' }), makeToken('t2')],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Bless', className: 'cleric' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 1, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Bless',
      slotLevel: 1,
      targetIds: ['t2'],
    });

    const target = room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!;
    expect(target.effects).toHaveLength(1);
    expect(target.effects[0]!.concentration).toBe(true);
    expect(target.effects[0]!.sourceId).toBe('t1');
    expect(combatOf(room).turns.e1!.concentrationId).toBe(target.effects[0]!.id);

    const caster = room.scene.maps[0]!.tokens[0]!;
    expect(caster.effects.some((e) => e.sourceKey === 'XPHB:Bless' && e.concentration)).toBe(true);

    f.invoke('spell:endConcentration', { mapId: 'm1', tokenId: 't1' });
    expect(target.effects).toHaveLength(0);
    expect(caster.effects.some((e) => e.sourceKey === 'XPHB:Bless')).toBe(false);
    expect(combatOf(room).turns.e1!.concentrationId).toBeNull();
  });

  it('Aid поднимает максимум и текущие HP цели', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1' }), makeToken('t2', { hpMax: '20', hpCurrent: 20 })],
      { p1: 'lib1' }
    );
    room.sheets.p1 = { ...casterSheet(), spells: [{ key: 'XPHB:Aid', className: 'cleric' }] };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 2, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Aid', slotLevel: 2, targetIds: ['t2'] });

    const target = room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!;
    expect(target.hpMax).toBe('25');
    expect(target.hpCurrent).toBe(25);
    expect(target.effects).toHaveLength(1);
  });

  it('resources:patch не затирает max HP от Aid', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.sheets.p1 = { ...casterSheet(), hpMax: '20', classes: [{ className: 'cleric', level: 5 }], spells: [] };
    room.resources.p1 = makeResources({
      hp: { current: 20, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    const token = room.scene.maps[0]!.tokens[0]!;
    const aid: EffectInstance = {
      id: 'aid',
      name: 'Aid',
      sourceKey: 'XPHB:Aid',
      sourceId: 'caster',
      duration: { type: 'permanent' },
      modifiers: [{ id: 'm1', target: 'maxHp', mode: 'add', value: 5 }],
    };
    const f = makeCtx(room, { playerId: 'p1' });
    registerResourceHandlers(f.ctx);
    f.ctx.manager.applyEffect(room, token, aid);
    expect(room.resources.p1!.hp.max).toBe(25);

    const base = structuredClone(room.resources.p1!);
    const stale = { ...structuredClone(base), hp: { ...base.hp, max: 20, current: 25 } };
    f.invoke('resources:patch', { base, resources: stale, baseRev: base.rev ?? 0 });

    expect(room.resources.p1!.hp.max).toBe(25);
    expect(room.resources.p1!.hp.current).toBe(25);
  });

  it('Aid поднимает max/current, не трогая temp; долгий отдых возвращает базу', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.sheets.p1 = { ...casterSheet(), hpMax: '20', classes: [{ className: 'cleric', level: 5 }], spells: [] };
    room.resources.p1 = makeResources({
      hp: { current: 15, max: 20, temp: 5, deathSuccesses: 0, deathFailures: 0 },
    });
    const token = room.scene.maps[0]!.tokens[0]!;
    const f = makeCtx(room, { playerId: 'p1' });
    registerResourceHandlers(f.ctx);

    f.ctx.manager.applyEffect(room, token, {
      id: 'aid',
      name: 'Aid',
      sourceKey: 'XPHB:Aid',
      sourceId: 'caster',
      duration: { type: 'permanent' },
      modifiers: [{ id: 'm1', target: 'maxHp', mode: 'add', value: 5 }],
    });
    expect(room.resources.p1!.hp).toMatchObject({ max: 25, current: 20, temp: 5 });

    f.invoke('resources:rest', { type: 'long' });

    expect(room.resources.p1!.hp).toMatchObject({ max: 20, current: 20, temp: 0 });
    expect(token.effects).toHaveLength(0);
  });

  it("Heroes' Feast: сопротивление яду, иммунитеты и 2к10 к максимуму HP", () => {
    const room = makePlainRoom({ controllers: { p1: 'lib1', p2: 'lib2' } });
    room.scene.maps[0]!.tokens.push(
      makeToken('t1', { libraryItemId: 'lib1' }),
      makeToken('t2', { libraryItemId: 'lib2' })
    );
    room.resources.p2 = makeResources({
      hp: { current: 20, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    room.sheets.p2 = { ...casterSheet(), hpMax: '20' };
    room.sheets.p1 = {
      ...casterSheet(),
      classes: [{ className: 'cleric', level: 11 }],
      spells: [{ key: "XPHB:Heroes' Feast", className: 'cleric' }],
    };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 6, current: 1, max: 1 }] };
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5); // d10 = 6 → 2d10 = 12
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: "XPHB:Heroes' Feast",
      slotLevel: 6,
      targetIds: ['t2'],
    });
    rand.mockRestore();

    const target = room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!;
    expect(room.resources.p2!.hp.max).toBe(32);
    expect(room.resources.p2!.hp.current).toBe(32);
    expect(f.emitted.some((e) => e.event === 'resources:update')).toBe(true);
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'heal')).toBe(true);
    const effect = target.effects.find((e) => e.sourceKey === "XPHB:Heroes' Feast");
    expect(effect?.conditionImmunities).toEqual(['frightened', 'poisoned']);
    expect(effect?.modifiers.some((m) => m.target === 'maxHp' && m.value === 12)).toBe(true);
    expect(effect?.modifiers.some((m) => m.target === 'damage' && m.mode === 'resistance')).toBe(true);
  });

  it('Hex помечает цель, даёт +1d6 урона и метку на цели', () => {
    const room = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1' }), makeToken('t2', { hpMax: '40', hpCurrent: 40 })],
      { p1: 'lib1' }
    );
    room.scene.maps[0]!.tokens[0]!.attacks = [
      { name: 'Меч', hit: 'd20+20', damage: '1d8', damageType: 'slashing', rangeType: 'melee', rangeNormal: 5, rangeLong: 0 },
    ];
    room.sheets.p1 = {
      ...casterSheet(),
      attacks: [
        { name: 'Меч', hit: 'd20+20', damage: '1d8', damageType: 'slashing', rangeType: 'melee', rangeNormal: 5, rangeLong: 0 },
      ],
      spells: [{ key: 'XPHB:Hex', className: 'warlock' }],
    };
    room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 1, current: 1, max: 1 }] };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5); // d20 = 11 → попадание
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerDiceHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Hex', slotLevel: 1, targetIds: ['t2'] });

    const caster = room.scene.maps[0]!.tokens[0]!;
    const target = room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!;
    const hex = caster.effects.find((e) => e.sourceKey === 'XPHB:Hex');
    expect(hex!.modifiers[0]!.filter?.targetId).toBe('t2');
    expect(target.effects.some((e) => e.sourceKey === 'XPHB:Hex')).toBe(true);

    f.invoke('dice:attack', { tokenId: 't1', targetId: 't2', attackIndex: 0 });
    rand.mockRestore();

    const damage = room.chat.find((m) => m.kind === 'roll' && m.rollKind === 'damage') as
      | { roll?: { expression?: string } }
      | undefined;
    expect(damage?.roll?.expression).toContain('1d6');
  });
});

describe('spell:cast монстра (статблок)', () => {
  const monsterStatblock = (spellcasting: NonNullable<TokenStatblock['spellcasting']>): TokenStatblock => ({
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 16, cha: 10 },
    spellcasting,
  });

  it('кастует из списка и тратит ячейку статблока', () => {
    const room = makeRoom(
      [
        makeToken('t1', {
          statblock: monsterStatblock({
            ability: 'wis',
            dc: 14,
            spells: ['XPHB:Shield'],
            slots: [{ level: 1, max: 2, current: 2 }],
          }),
        }),
      ],
      {}
    );
    const f = makeCtx(room, { dm: true });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Shield' });

    const token = room.scene.maps[0]!.tokens[0]!;
    expect(token.statblock?.spellcasting?.slots?.[0]?.current).toBe(1);
    expect(token.effects).toHaveLength(1);
    expect(f.emitted.some((e) => e.event === 'chat:error')).toBe(false);
  });

  it('заклинание вне списка статблока не кастуется', () => {
    const room = makeRoom(
      [
        makeToken('t1', {
          statblock: monsterStatblock({ ability: 'wis', spells: [], slots: [{ level: 1, max: 1, current: 1 }] }),
        }),
      ],
      {}
    );
    const f = makeCtx(room, { dm: true });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Shield' });

    const token = room.scene.maps[0]!.tokens[0]!;
    expect(token.statblock?.spellcasting?.slots?.[0]?.current).toBe(1);
    expect(token.effects).toHaveLength(0);
    expect(
      f.emitted.some((e) => e.event === 'chat:error' && (e.payload as { code?: string }).code === 'spellNotInStatblock')
    ).toBe(true);
  });

  it('без свободной ячейки нужного круга не кастует', () => {
    const room = makeRoom(
      [
        makeToken('t1', {
          statblock: monsterStatblock({
            ability: 'wis',
            spells: ['XPHB:Shield'],
            slots: [{ level: 1, max: 1, current: 0 }],
          }),
        }),
      ],
      {}
    );
    const f = makeCtx(room, { dm: true });
    registerSpellHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XPHB:Shield' });

    expect(room.scene.maps[0]!.tokens[0]!.effects).toHaveLength(0);
    expect(
      f.emitted.some((e) => e.event === 'chat:error' && (e.payload as { code?: string }).code === 'noSlot')
    ).toBe(true);
  });
});
