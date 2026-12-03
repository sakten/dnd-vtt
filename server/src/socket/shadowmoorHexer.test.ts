import { describe, expect, it } from 'vitest';
import { type AttackEntry, type CharacterSheet, type PlayerResources } from 'shared/domain';
import { SHADOWMOOR_HEXER_KEY } from 'shared/rules';
import { makeCombatRoom, makeResources, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { registerSpellHandlers } from './spells';
import { resolveWeaponAttack } from './attackResolve';
import { syncFeatureEffects } from './features';

const FREE_CAST = `feat:${SHADOWMOOR_HEXER_KEY}:freeCast`;

const ranged = (): AttackEntry => ({
  name: 'Лук',
  hit: 'd20+20',
  damage: '1d8',
  damageType: 'piercing',
  rangeType: 'ranged',
  rangeNormal: 150,
  rangeLong: 0,
});

function withRandom<T>(value: number, fn: () => T): T {
  const original = Math.random;
  Math.random = () => value;
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

function setup(slotOverrides?: Partial<PlayerResources>) {
  const caster = makeToken('t1', {
    libraryItemId: 'lib1',
    isPlayerToken: true,
    faction: 'ally',
    x: 100,
    y: 100,
    ac: '12',
    hpMax: '100',
    hpCurrent: 100,
  });
  const target = makeToken('t2', {
    faction: 'enemy',
    x: 150,
    y: 100,
    ac: '10',
    hpMax: '100',
    hpCurrent: 100,
    attacks: [ranged()],
  });
  const room = makeCombatRoom([caster, target], { p1: 'lib1' });
  room.sheets.p1 = {
    name: 'Проклинатель',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 12, cha: 18 },
    proficiencyBonus: '3',
    classes: [{ className: 'fighter', level: 5 }],
    choices: [{ kind: 'feat', key: SHADOWMOOR_HEXER_KEY }],
    spells: [],
    saves: {},
    skills: {},
    damageDefenses: [],
    senses: [],
    hpMax: '100',
    ac: '12',
    speed: 30,
  } as unknown as CharacterSheet;
  room.resources.p1 = makeResources({
    hp: { current: 100, max: 100, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    spellSlots: [
      { level: 1, current: 1, max: 1 },
      { level: 2, current: 1, max: 1 },
    ],
    resources: [{ id: 'free', key: FREE_CAST, name: 'Проклинатель: каст без ячейки', current: 1, max: 1, reset: 'long' }],
    ...slotOverrides,
  });
  const f = makeConnCtx(room, { playerId: 'p1' });
  registerSpellHandlers(f.ctx);
  syncFeatureEffects(f.ctx, room, 'm1', caster, room.sheets.p1.classes, room.sheets.p1.choices);
  return { room, f, caster, target };
}

const freeLeft = (room: ReturnType<typeof setup>['room']): number =>
  room.resources.p1!.resources.find((r) => r.key === FREE_CAST)!.current;

const slot = (room: ReturnType<typeof setup>['room'], level: number): number =>
  room.resources.p1!.spellSlots.find((s) => s.level === level)!.current;

const hexMark = (room: ReturnType<typeof setup>['room']) =>
  room.scene.maps[0]!.tokens[1]!.effects.find((e) => e.mark === true && e.sourceKey === 'XPHB:Hex');

describe('Проклинатель Шэдоумура', () => {
  it('Hex кастуется бесплатно 1/долгий отдых и не тратит ячейку', () => {
    const { room, f } = setup();
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Hex',
      slotLevel: 1,
      targetIds: ['t2'],
    });
    expect(freeLeft(room)).toBe(0);
    expect(slot(room, 1)).toBe(1);
    expect(hexMark(room)?.sourceId).toBe('t1');
  });

  it('при выбранном круге выше базового бесплатный заряд не тратится', () => {
    const { room, f } = setup();
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Hex',
      slotLevel: 2,
      targetIds: ['t2'],
    });
    expect(freeLeft(room)).toBe(1);
    expect(slot(room, 1)).toBe(1);
    expect(slot(room, 2)).toBe(0);
  });

  it('Магия проклятия: проклятый получает PB психическим при попадании', () => {
    const { f, caster, target } = setup();
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Hex',
      slotLevel: 1,
      targetIds: ['t2'],
    });
    withRandom(0.99, () =>
      resolveWeaponAttack(f.ctx, {
        attacker: target,
        attackerMapId: 'm1',
        target: caster,
        targetMapId: 'm1',
        attack: ranged(),
        author: 'DM',
      })
    );
    expect(target.hpCurrent).toBe(97);
  });

  it('Магия проклятия срабатывает раз в ход', () => {
    const { f, caster, target } = setup();
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Hex',
      slotLevel: 1,
      targetIds: ['t2'],
    });
    const attack = () =>
      withRandom(0.99, () =>
        resolveWeaponAttack(f.ctx, {
          attacker: target,
          attackerMapId: 'm1',
          target: caster,
          targetMapId: 'm1',
          attack: ranged(),
          author: 'DM',
        })
      );
    attack();
    expect(target.hpCurrent).toBe(97);
    attack();
    expect(target.hpCurrent).toBe(97);
  });

  it('без метки Hex урон проклятия не срабатывает', () => {
    const { f, caster, target } = setup();
    withRandom(0.99, () =>
      resolveWeaponAttack(f.ctx, {
        attacker: target,
        attackerMapId: 'm1',
        target: caster,
        targetMapId: 'm1',
        attack: ranged(),
        author: 'DM',
      })
    );
    expect(target.hpCurrent).toBe(100);
  });
});
