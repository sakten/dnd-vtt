import { describe, expect, it, vi } from 'vitest';
import { emptyCombatState, type CharacterSheet, type ConditionInstance } from 'shared/domain';
import { conditionName, FLY_HEIGHT_FEET } from 'shared/rules';
import { combatOf } from '../room/combat';
import { makeCombatRoom, makeResources, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { settleAltitudes } from './fall';
import { registerFlightHandlers } from './flight';
import { registerSpellHandlers } from './spells';

const flying: ConditionInstance = { key: 'flying', name: 'Полёт', rounds: null };

function makeFlyer(overrides = {}) {
  return makeToken('t1', {
    libraryItemId: 'lib1',
    name: 'Летун',
    faction: 'ally',
    isPlayerToken: true,
    hpMax: '20',
    hpCurrent: 20,
    altitude: 0,
    conditions: [flying],
    ...overrides,
  });
}

function ctxFor(room: ReturnType<typeof makeCombatRoom>, playerId = 'p1', dm = false) {
  const f = makeConnCtx(room, dm ? { dm: true } : { playerId });
  registerFlightHandlers(f.ctx);
  return f;
}

describe('token:fly', () => {
  it('взлёт и спуск тратят по 15 фт движения', () => {
    const token = makeFlyer();
    const room = makeCombatRoom([token], { p1: 'lib1' });
    const f = ctxFor(room);

    f.invoke('token:fly', { mapId: 'm1', id: 't1', direction: 'up' });
    expect(token.altitude).toBe(FLY_HEIGHT_FEET);
    expect(token.elevation).toBe(FLY_HEIGHT_FEET);
    expect(combatOf(room, 'm1')!.turns.e1!.movementUsed).toBe(15);

    f.invoke('token:fly', { mapId: 'm1', id: 't1', direction: 'down' });
    expect(token.altitude).toBe(0);
    expect(token.elevation).toBe(0);
    expect(combatOf(room, 'm1')!.turns.e1!.movementUsed).toBe(30);
  });

  it('ручная высота 30 фт: спуск разрешён и обнуляет обе высоты', () => {
    const token = makeFlyer({ altitude: 0, elevation: 30 });
    const room = makeCombatRoom([token], { p1: 'lib1' });
    const f = ctxFor(room);
    f.invoke('token:fly', { mapId: 'm1', id: 't1', direction: 'down' });
    expect(token.altitude).toBe(0);
    expect(token.elevation).toBe(0);
    expect(combatOf(room, 'm1')!.turns.e1!.movementUsed).toBe(15);
  });

  it('вне боя высота меняется бесплатно', () => {
    const token = makeFlyer();
    const room = makeCombatRoom([token], { p1: 'lib1' });
    room.scene.maps[0]!.combat = emptyCombatState();
    const f = ctxFor(room);
    f.invoke('token:fly', { mapId: 'm1', id: 't1', direction: 'up' });
    expect(token.altitude).toBe(FLY_HEIGHT_FEET);
  });

  it('без движения взлететь нельзя', () => {
    const token = makeFlyer();
    const room = makeCombatRoom([token], { p1: 'lib1' });
    combatOf(room, 'm1')!.turns.e1!.movementUsed = 20;
    const f = ctxFor(room);
    f.invoke('token:fly', { mapId: 'm1', id: 't1', direction: 'up' });
    expect(token.altitude).toBe(0);
    expect((f.emitted.find((e) => e.event === 'chat:error')?.payload as { code?: string })?.code).toBe('noMovement');
  });

  it('без condition flying/statblock.fly — отказ', () => {
    const token = makeFlyer({ conditions: [] });
    const room = makeCombatRoom([token], { p1: 'lib1' });
    const f = ctxFor(room);
    f.invoke('token:fly', { mapId: 'm1', id: 't1', direction: 'up' });
    expect(token.altitude).toBe(0);
  });
});

describe('падение с высоты', () => {
  it('потеря flying: 1d6 дробящего, prone, высота 0', () => {
    const token = makeFlyer({ altitude: FLY_HEIGHT_FEET, elevation: FLY_HEIGHT_FEET });
    const room = makeCombatRoom([token], { p1: 'lib1' });
    const f = makeConnCtx(room, { dm: true });
    token.conditions = [];
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    settleAltitudes(f.ctx, room);
    rand.mockRestore();
    expect(token.altitude).toBe(0);
    expect(token.elevation).toBe(0);
    expect(token.hpCurrent).toBe(16); // 20 − 1d6(4)
    expect(token.conditions.some((c) => c.key === 'prone')).toBe(true);
    expect(token.conditions.some((c) => c.key === 'prone' && c.name === conditionName('prone'))).toBe(true);
  });

  it('incapacitated на высоте тоже падает', () => {
    const token = makeFlyer({
      altitude: FLY_HEIGHT_FEET,
      conditions: [flying, { key: 'unconscious', name: 'Без сознания', rounds: null }],
    });
    const room = makeCombatRoom([token], { p1: 'lib1' });
    const f = makeConnCtx(room, { dm: true });
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    settleAltitudes(f.ctx, room);
    rand.mockRestore();
    expect(token.altitude).toBe(0);
    expect(token.hpCurrent).toBe(19); // 1d6(1)
    expect(token.conditions.some((c) => c.key === 'prone')).toBe(true);
  });

  it('prone на высоте тоже вызывает падение', () => {
    const token = makeFlyer({
      altitude: FLY_HEIGHT_FEET,
      conditions: [flying, { key: 'prone', name: conditionName('prone'), rounds: null }],
    });
    const room = makeCombatRoom([token], { p1: 'lib1' });
    const f = makeConnCtx(room, { dm: true });
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    settleAltitudes(f.ctx, room);
    rand.mockRestore();
    expect(token.altitude).toBe(0);
    expect(token.hpCurrent).toBe(19); // 1d6(1)
  });

  it('управляемый спуск не наносит урон', () => {
    const token = makeFlyer({ altitude: FLY_HEIGHT_FEET });
    const room = makeCombatRoom([token], { p1: 'lib1' });
    const f = ctxFor(room);
    f.invoke('token:fly', { mapId: 'm1', id: 't1', direction: 'down' });
    expect(token.altitude).toBe(0);
    expect(token.hpCurrent).toBe(20);
    expect(token.conditions.some((c) => c.key === 'prone')).toBe(false);
  });

  it('снятие концентрации Fly роняет цель и убирает высоту', () => {
    const caster = makeToken('t1', {
      libraryItemId: 'lib1',
      name: 'Кастер',
      faction: 'ally',
      isPlayerToken: true,
    });
    const target = makeToken('t2', {
      name: 'Цель',
      faction: 'ally',
      altitude: FLY_HEIGHT_FEET,
      elevation: FLY_HEIGHT_FEET,
    });
    const room = makeCombatRoom([caster, target], { p1: 'lib1' });
    const f = makeConnCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);

    f.manager.applyEffect(room, target, {
      id: 'fly',
      name: 'Fly',
      duration: { type: 'concentration' },
      concentration: true,
      sourceId: caster.id,
      sourceKey: 'XPHB:Fly',
      conditions: ['flying'],
      modifiers: [],
    });
    expect(target.conditions.some((c) => c.key === 'flying')).toBe(true);

    f.invoke('spell:endConcentration', { mapId: 'm1', tokenId: caster.id });

    expect(target.conditions.some((c) => c.key === 'flying')).toBe(false);
    expect(target.altitude).toBe(0);
    expect(target.elevation).toBe(0);
  });

  it('осиротевшее состояние flying снимается и не держит в воздухе', () => {
    const token = makeFlyer({
      altitude: FLY_HEIGHT_FEET,
      elevation: FLY_HEIGHT_FEET,
      conditions: [{ key: 'flying', name: 'Полёт', rounds: null, effectId: 'missing' }],
    });
    const room = makeCombatRoom([token], { p1: 'lib1' });
    const f = makeConnCtx(room, { dm: true });
    settleAltitudes(f.ctx, room);
    expect(token.conditions.some((c) => c.key === 'flying')).toBe(false);
    expect(token.altitude).toBe(0);
    expect(token.elevation).toBe(0);
  });

  it('реальный каст Fly на себя: снятие концентрации убирает полёт', () => {
    const caster = makeToken('t1', {
      libraryItemId: 'lib1',
      name: 'Летун',
      faction: 'ally',
      isPlayerToken: true,
      hpMax: '30',
      hpCurrent: 30,
    });
    const room = makeCombatRoom([caster], { p1: 'lib1' });
    const sheet: CharacterSheet = {
      name: 'Летун',
      senses: [],
      abilities: { str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 10 },
      proficiencyBonus: '3',
      saves: {},
      skills: {},
      attacks: [],
      classes: [{ className: 'wizard', level: 5 }],
      spells: [{ key: 'XPHB:Fly', className: 'wizard' }],
      hpMax: '30',
      ac: '12',
      speed: 30,
      damageDefenses: [],
    };
    room.sheets.p1 = sheet;
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 3, current: 1, max: 1 }],
    });
    const f = makeConnCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerFlightHandlers(f.ctx);

    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fly',
      slotLevel: 3,
      targetIds: ['t1'],
    });
    expect(caster.conditions.filter((c) => c.key === 'flying')).toHaveLength(1);

    f.invoke('token:fly', { mapId: 'm1', id: 't1', direction: 'up' });
    expect(caster.altitude).toBe(FLY_HEIGHT_FEET);

    f.invoke('spell:endConcentration', { mapId: 'm1', tokenId: 't1' });
    expect(caster.conditions.filter((c) => c.key === 'flying')).toHaveLength(0);
    expect(caster.altitude).toBe(0);
    expect(caster.elevation).toBe(0);
  });
});
