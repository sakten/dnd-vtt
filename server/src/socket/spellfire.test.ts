import { describe, expect, it, vi } from 'vitest';
import { automationForSpell } from 'shared/rules';
import { normalizeSheet } from 'shared';
import { makeCombatRoom, makeResources, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { findSpell } from '../spells';
import { pendingOffers, registerReactionHandlers } from './reactions';
import { registerSpellHandlers } from './spells';
import { spellfireOptions, takeSpellfireDice } from './spellfire';

function setup() {
  const caster = makeToken('t1', { libraryItemId: 'lib1', name: 'Kobold', faction: 'ally' });
  const room = makeCombatRoom([caster], { p1: 'lib1' });
  room.sheets.p1 = normalizeSheet({ choices: [{ kind: 'feat', key: 'FRHoF:spellfireAdept' }] });
  room.resources.p1 = makeResources({
    hitDice: [{ die: 8, current: 2, max: 2 }],
  });
  const f = makeConnCtx(room, { playerId: 'p1', all: true });
  const def = automationForSpell(findSpell('XPHB:Sacred Flame')!);
  return { room, caster, f, def };
}

describe('Fueled Spellfire', () => {
  it('предлагает 1–2 кости хитов на урон излучением и тратит их раз в ход', () => {
    const { room, caster, f, def } = setup();
    expect(spellfireOptions(room, 'm1', caster, def)).toEqual([1, 2]);

    expect(takeSpellfireDice(f.ctx, room, 'm1', caster, 2)).toBe('2d8radiant');
    expect(room.resources.p1!.hitDice[0]!.current).toBe(0);
    expect(spellfireOptions(room, 'm1', caster, def)).toBeNull();
  });

  it('не предлагает без фита или на урон другого типа', () => {
    const { room, caster } = setup();
    const fireball = automationForSpell(findSpell('XPHB:Fireball')!);
    expect(spellfireOptions(room, 'm1', caster, fireball)).toBeNull();

    const plain = setup();
    plain.room.sheets.p1 = normalizeSheet({});
    expect(spellfireOptions(plain.room, 'm1', plain.caster, plain.def)).toBeNull();
  });

  it('окно выбора костей открывается после броска атаки и до броска урона', () => {
    const caster = makeToken('t1', { libraryItemId: 'lib1', name: 'Kobold', faction: 'ally' });
    const target = makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '10', faction: 'enemy' });
    const room = makeCombatRoom([caster, target], { p1: 'lib1' });
    room.sheets.p1 = normalizeSheet({
      classes: [{ className: 'cleric', level: 1 }],
      spells: [{ key: 'XPHB:Guiding Bolt', className: 'cleric' }],
      choices: [{ kind: 'feat', key: 'FRHoF:spellfireAdept' }],
    });
    room.resources.p1 = makeResources({
      spellSlots: [{ level: 1, current: 1, max: 1 }],
      hitDice: [{ die: 8, current: 2, max: 2 }],
    });
    const f = makeConnCtx(room, { playerId: 'p1', all: true });
    registerSpellHandlers(f.ctx);
    registerReactionHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8); // d20 17 — попадание

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Guiding Bolt',
      slotLevel: 1,
      targetIds: ['t2'],
    });

    // Атака уже брошена (17), но урон ещё не нанесён: ждём выбор костей хитов.
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'attack')).toBe(true);
    expect(target.hpCurrent).toBe(30);
    const offer = pendingOffers('TEST').find((o) => o.options.some((op) => op.id === 'spellfire:2'));
    expect(offer).toBeDefined();

    const responder = makeConnCtx(room, { playerId: 'p1' });
    registerReactionHandlers(responder.ctx);
    responder.invoke('reaction:respond', { id: offer!.id, optionId: 'spellfire:2' });
    rand.mockRestore();

    expect(target.hpCurrent).toBeLessThan(30);
    expect(room.resources.p1!.hitDice[0]!.current).toBe(0);
    const damage = [...room.chat].reverse().find((m) => m.kind === 'roll' && m.rollKind === 'damage');
    expect(damage && damage.kind === 'roll' ? damage.roll.expression : '').toContain('2d8radiant');
  });

  it('после отказа цели от Щита окно Fueled Spellfire всё равно открывается', () => {
    const caster = makeToken('t1', { libraryItemId: 'lib1', name: 'Kobold', faction: 'ally' });
    const target = makeToken('t2', {
      x: 150,
      y: 100,
      hpMax: '30',
      hpCurrent: 30,
      ac: '18',
      faction: 'enemy',
      statblock: {
        abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        spellcasting: {
          ability: 'int',
          spells: ['XPHB:Shield'],
          slots: [{ level: 1, current: 1, max: 1 }],
        },
      },
    });
    const room = makeCombatRoom([caster, target], { p1: 'lib1' });
    room.sheets.p1 = normalizeSheet({
      classes: [{ className: 'cleric', level: 1 }],
      spells: [{ key: 'XPHB:Guiding Bolt', className: 'cleric' }],
      choices: [{ kind: 'feat', key: 'FRHoF:spellfireAdept' }],
    });
    room.resources.p1 = makeResources({
      spellSlots: [{ level: 1, current: 1, max: 1 }],
      hitDice: [{ die: 8, current: 2, max: 2 }],
    });
    const f = makeConnCtx(room, { playerId: 'p1', all: true });
    const dm = makeConnCtx(room, { dm: true });
    registerReactionHandlers(dm.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Guiding Bolt',
      slotLevel: 1,
      targetIds: ['t2'],
    });

    const shield = pendingOffers('TEST').find((o) => o.options.some((op) => op.id === 'spell:XPHB:Shield'));
    expect(shield).toBeDefined();
    dm.invoke('reaction:respond', { id: shield!.id, optionId: null });

    const spellfire = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id.startsWith('spellfire:'))
    );
    expect(spellfire).toBeDefined();
    // Окно приходит именно кастеру (активное), а не остаётся только в очереди сервера.
    const clientOffer = f
      .selfEvents('reaction:offer')
      .map((e) => e.payload as { active?: boolean; options?: { id: string }[] })
      .find((o) => o.options?.some((op) => op.id.startsWith('spellfire:')));
    expect(clientOffer?.active).toBe(true);
    dm.invoke('reaction:respond', { id: spellfire!.id, optionId: null });
    rand.mockRestore();
  });

  it('при промахе кости хитов не тратятся и окно не открывается', () => {
    const caster = makeToken('t1', { libraryItemId: 'lib1', name: 'Kobold', faction: 'ally' });
    const target = makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, ac: '20', faction: 'enemy' });
    const room = makeCombatRoom([caster, target], { p1: 'lib1' });
    room.sheets.p1 = normalizeSheet({
      classes: [{ className: 'cleric', level: 1 }],
      spells: [{ key: 'XPHB:Guiding Bolt', className: 'cleric' }],
      choices: [{ kind: 'feat', key: 'FRHoF:spellfireAdept' }],
    });
    room.resources.p1 = makeResources({
      spellSlots: [{ level: 1, current: 1, max: 1 }],
      hitDice: [{ die: 8, current: 2, max: 2 }],
    });
    const f = makeConnCtx(room, { playerId: 'p1', all: true });
    registerSpellHandlers(f.ctx);
    registerReactionHandlers(f.ctx);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.2); // d20 5 — промах

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Guiding Bolt',
      slotLevel: 1,
      targetIds: ['t2'],
    });
    rand.mockRestore();

    expect(target.hpCurrent).toBe(30);
    expect(pendingOffers('TEST').some((o) => o.options.some((op) => op.id.startsWith('spellfire:')))).toBe(false);
    expect(room.resources.p1!.hitDice[0]!.current).toBe(2);
  });

  it('True Strike и доп. урон Celestial Revelation считаются излучением', () => {
    const { room, caster } = setup();
    const trueStrike = automationForSpell(findSpell('XPHB:True Strike')!, { characterLevel: 5 });
    expect(spellfireOptions(room, 'm1', caster, trueStrike)).toEqual([1, 2]);

    caster.effects.push({
      id: 'rev',
      name: 'Небесные крылья',
      duration: { type: 'rounds', rounds: 10 },
      modifiers: [],
      extraDamageDealt: { amount: 3, damageType: 'radiant', oncePerTurn: true },
    });
    const fireball = automationForSpell(findSpell('XPHB:Fireball')!);
    expect(spellfireOptions(room, 'm1', caster, fireball)).toEqual([1, 2]);
  });

  it('многолучевой урон тоже предлагает Fueled (бонус — в первый луч)', () => {
    const { room, caster } = setup();
    const base = automationForSpell(findSpell('XPHB:Sacred Flame')!);
    const multi = { ...base, count: 2 };
    expect(spellfireOptions(room, 'm1', caster, multi)).toEqual([1, 2]);
  });
});
