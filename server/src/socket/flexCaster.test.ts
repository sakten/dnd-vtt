import { describe, expect, it } from 'vitest';
import { type CharacterSheet, type PlayerResources } from 'shared/domain';
import { FLEX_CASTER_KEY, TWINNED_SPELL_KEY } from 'shared/rules';
import { makeCombatRoom, makeResources, makeToken } from '../test/fixtures';
import { makeConnCtx, takeHandlerErrors } from '../test/ctx';
import { registerSpellHandlers } from './spells';

function withRandom<T>(value: number, fn: () => T): T {
  const original = Math.random;
  Math.random = () => value;
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

function setup(spells = ['XPHB:Magic Missile'], slotOverrides?: Partial<PlayerResources>) {
  const caster = makeToken('t1', { libraryItemId: 'lib1', isPlayerToken: true, faction: 'ally', x: 100, y: 100 });
  const target = makeToken('t2', { faction: 'enemy', x: 150, y: 100, ac: '10', hpMax: '100', hpCurrent: 100 });
  const room = makeCombatRoom([caster, target], { p1: 'lib1' });
  room.sheets.p1 = {
    name: 'Сорк',
    abilities: { str: 10, dex: 14, con: 14, int: 10, wis: 10, cha: 18 },
    proficiencyBonus: '3',
    classes: [{ className: 'sorcerer', level: 4 }],
    choices: [
      { kind: 'feat', key: FLEX_CASTER_KEY },
      { kind: 'metamagic', key: TWINNED_SPELL_KEY },
    ],
    spells: spells.map((key) => ({ key, className: 'sorcerer' })),
    saves: {},
    skills: {},
    damageDefenses: [],
    senses: [],
    hpMax: '20',
    ac: '12',
    speed: 30,
  } as unknown as CharacterSheet;
  room.resources.p1 = makeResources({
    hp: { current: 20, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    spellSlots: [
      { level: 1, current: 2, max: 2 },
      { level: 2, current: 1, max: 1 },
    ],
    resources: [
      { id: 'sp', key: 'sorcerer:sorceryPoints', name: 'Очки чародейства', current: 10, max: 10, reset: 'long' },
    ],
    ...slotOverrides,
  });
  const f = makeConnCtx(room, { playerId: 'p1' });
  registerSpellHandlers(f.ctx);
  return { room, f, caster, target };
}

const slotCurrent = (room: ReturnType<typeof setup>['room'], level: number): number =>
  room.resources.p1!.spellSlots.find((s) => s.level === level)?.current ?? 0;

const errorCode = (f: ReturnType<typeof setup>['f']): string | undefined =>
  (f.selfEvents('chat:error')[0]?.payload as { code?: string } | undefined)?.code;

describe('Flex Caster', () => {
  it('Upcast: доп. ячейка минимального уровня, эффективный круг +1', () => {
    const { room, f, target } = setup();
    withRandom(0.5, () =>
      f.invoke('spell:cast', {
        mapId: 'm1',
        tokenId: 't1',
        spellKey: 'XPHB:Magic Missile',
        slotLevel: 1,
        targetIds: ['t2'],
        flex: 'upcast',
      })
    );
    expect(takeHandlerErrors()).toEqual([]);
    expect(slotCurrent(room, 1)).toBe(0);
    expect(slotCurrent(room, 2)).toBe(1);
    // 4 снаряда по (1d4+1) при random 0.5 → 4×4 = 16.
    expect(target.hpCurrent).toBe(84);
  });

  it('Upcast: если 1-й круг кончился, берётся следующая доступная', () => {
    const { room, f, target } = setup(undefined, {
      spellSlots: [
        { level: 1, current: 1, max: 1 },
        { level: 3, current: 1, max: 1 },
      ],
    });
    withRandom(0.5, () =>
      f.invoke('spell:cast', {
        mapId: 'm1',
        tokenId: 't1',
        spellKey: 'XPHB:Magic Missile',
        slotLevel: 1,
        targetIds: ['t2'],
        flex: 'upcast',
      })
    );
    expect(takeHandlerErrors()).toEqual([]);
    expect(slotCurrent(room, 1)).toBe(0);
    expect(slotCurrent(room, 3)).toBe(0);
    expect(target.hpCurrent).toBe(84);
  });

  it('Downcast: базовый круг и возврат ячейки 1 круга', () => {
    const { room, f, target } = setup(undefined, {
      spellSlots: [
        { level: 1, current: 0, max: 1 },
        { level: 2, current: 1, max: 1 },
      ],
    });
    withRandom(0.5, () =>
      f.invoke('spell:cast', {
        mapId: 'm1',
        tokenId: 't1',
        spellKey: 'XPHB:Magic Missile',
        slotLevel: 2,
        targetIds: ['t2'],
        flex: 'downcast',
      })
    );
    expect(takeHandlerErrors()).toEqual([]);
    expect(slotCurrent(room, 1)).toBe(1);
    expect(slotCurrent(room, 2)).toBe(0);
    // Три снаряда, а не четыре.
    expect(target.hpCurrent).toBe(88);
  });

  it('без фита вариант отклоняется и ячейки не тратятся', () => {
    const { room, f } = setup();
    room.sheets.p1!.choices = [];
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Magic Missile',
      slotLevel: 1,
      targetIds: ['t2'],
      flex: 'upcast',
    });
    expect(errorCode(f)).toBe('flexNotApplicable');
    expect(slotCurrent(room, 1)).toBe(2);
  });

  it('Upcast не предлагается заклинанию без апкаста', () => {
    const { room, f } = setup(['XPHB:Mage Armor']);
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Mage Armor',
      slotLevel: 1,
      flex: 'upcast',
    });
    expect(errorCode(f)).toBe('flexNotApplicable');
    expect(slotCurrent(room, 1)).toBe(2);
  });

  it('Downcast без потраченной ячейки 1 круга отклоняется', () => {
    const { room, f } = setup(undefined, {
      spellSlots: [
        { level: 1, current: 1, max: 1 },
        { level: 2, current: 1, max: 1 },
      ],
    });
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Magic Missile',
      slotLevel: 2,
      targetIds: ['t2'],
      flex: 'downcast',
    });
    expect(errorCode(f)).toBe('flexNoRegain');
    expect(slotCurrent(room, 1)).toBe(1);
    expect(slotCurrent(room, 2)).toBe(1);
  });

  it('Upcast складывается с Twinned и упирается в 9 круг', () => {
    const { room, f } = setup(['XPHB:Charm Person'], {
      spellSlots: [
        { level: 1, current: 1, max: 1 },
        { level: 8, current: 1, max: 1 },
      ],
    });
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Charm Person',
      slotLevel: 8,
      targetIds: ['t2'],
      flex: 'upcast',
      metamagic: { key: TWINNED_SPELL_KEY },
    });
    expect(takeHandlerErrors()).toEqual([]);
    expect(errorCode(f)).toBeUndefined();
    expect(slotCurrent(room, 1)).toBe(0);
    expect(slotCurrent(room, 8)).toBe(0);
  });

  it('Downcast складывается с Twinned: потолок считается от базового круга', () => {
    const { room, f } = setup(['XPHB:Charm Person'], {
      spellSlots: [
        { level: 1, current: 0, max: 1 },
        { level: 9, current: 1, max: 1 },
      ],
    });
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Charm Person',
      slotLevel: 9,
      targetIds: ['t2'],
      flex: 'downcast',
      metamagic: { key: TWINNED_SPELL_KEY },
    });
    expect(takeHandlerErrors()).toEqual([]);
    expect(errorCode(f)).toBeUndefined();
    expect(slotCurrent(room, 1)).toBe(1);
    expect(slotCurrent(room, 9)).toBe(0);
  });
});
