import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeSheet } from 'shared';
import type { AutomationDef, CharacterSheet, EffectInstance, ItemDef, ItemHookReactionDef } from 'shared/domain';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom as makeRoom, makeResources, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { pendingOffers, registerReactionHandlers } from './reactions';
import { registerSheetHandlers } from './sheet';
import { executeAutomation } from './automation';
import { checkAttackGate } from './triggers';
import { rollConcentrationOnDamage } from './effects';

const ABILITIES = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };

function customItem(reactions: ItemHookReactionDef[], extra: Partial<ItemDef> = {}): ItemDef {
  return {
    key: 'CUSTOM:Тест спасбросков',
    name: 'Тест спасбросков',
    source: 'CUSTOM',
    rarity: 'rare',
    slot: 'ring',
    description: '',
    mechanics: { reactions },
    ...extra,
  };
}

function makeSheet(name: string, item: ItemDef | null, extra: Partial<CharacterSheet> = {}): CharacterSheet {
  return normalizeSheet(
    {
      name,
      acManual: true,
      ac: '10',
      hpMax: '50',
      abilities: ABILITIES,
      classes: [{ className: 'fighter', level: 5 }],
      ...extra,
      inventory: item ? [{ id: 'ring', key: item.key, equipped: true }] : [],
    } as Partial<CharacterSheet>,
    { customItems: item ? [item] : [] }
  );
}

function addCombatEntry(room: ReturnType<typeof makeRoom>, id: string, tokenId: string, initiative: number): void {
  room.scene.maps[0]!.combat.entries.push({
    id,
    tokenId,
    name: tokenId,
    imageUrl: '',
    initiative,
    bonus: '',
  });
}

function seqRandom(values: number[], fallback = 0.5) {
  let index = 0;
  return vi.spyOn(Math, 'random').mockImplementation(() => values[index++] ?? fallback);
}

const reactionOffer = (id: string) =>
  pendingOffers('TEST').find((offer) => offer.options.some((option) => option.id === id));

afterEach(() => {
  vi.restoreAllMocks();
});

function setupTargetSave(item: ItemDef) {
  const caster = makeToken('t1', { x: 100, y: 100, faction: 'enemy' });
  const target = makeToken('t2', {
    libraryItemId: 'lib2',
    x: 150,
    y: 100,
    hpMax: '50',
    hpCurrent: 50,
    faction: 'ally',
  });
  const room = makeRoom([caster, target], { p2: 'lib2' });
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  addCombatEntry(room, 'e2', 't2', 5);
  room.customItems = [item];
  room.sheets.p2 = makeSheet('Цель', item);
  room.resources.p2 = makeResources({
    hp: { current: 50, max: 50, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const dm = makeConnCtx(room, { dm: true });
  registerReactionHandlers(dm.ctx);
  const p2 = makeConnCtx(room, { playerId: 'p2' });
  registerSheetHandlers(p2.ctx);
  registerReactionHandlers(p2.ctx);
  p2.invoke('sheet:update', room.sheets.p2);
  const castSave = (ability: 'dex' | 'con' = 'dex') => {
    const def: AutomationDef = {
      key: 'test:save',
      name: 'Тест',
      resolution: 'save',
      save: { ability, half: true },
      damage: { dice: '1d8', types: ['fire'] },
    };
    executeAutomation(dm.ctx, {
      caster,
      mapId: 'm1',
      def,
      targets: [target],
      stats: { ability: 'dex', mod: 0, dc: 15, attack: 5 },
      author: 'A',
    });
  };
  return { room, dm, p2, target, castSave };
}

function setupAllySave(item: ItemDef, opts: { allyX?: number } = {}) {
  const caster = makeToken('t1', { x: 100, y: 100, faction: 'enemy' });
  const target = makeToken('t2', {
    libraryItemId: 'lib2',
    x: 150,
    y: 100,
    hpMax: '50',
    hpCurrent: 50,
    faction: 'ally',
  });
  const bearer = makeToken('t3', {
    libraryItemId: 'lib3',
    x: opts.allyX ?? 200,
    y: 100,
    hpMax: '50',
    hpCurrent: 50,
    faction: 'ally',
  });
  const room = makeRoom([caster, target, bearer], { p2: 'lib2', p3: 'lib3' });
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  addCombatEntry(room, 'e2', 't2', 5);
  addCombatEntry(room, 'e3', 't3', 4);
  room.customItems = [item];
  room.sheets.p2 = makeSheet('Цель', null);
  room.sheets.p3 = makeSheet('Защитник', item);
  room.resources.p2 = makeResources({
    hp: { current: 50, max: 50, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  room.resources.p3 = makeResources({
    hp: { current: 50, max: 50, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const dm = makeConnCtx(room, { dm: true });
  registerReactionHandlers(dm.ctx);
  const p2 = makeConnCtx(room, { playerId: 'p2' });
  registerSheetHandlers(p2.ctx);
  registerReactionHandlers(p2.ctx);
  p2.invoke('sheet:update', room.sheets.p2);
  const p3 = makeConnCtx(room, { playerId: 'p3' });
  registerSheetHandlers(p3.ctx);
  registerReactionHandlers(p3.ctx);
  p3.invoke('sheet:update', room.sheets.p3);
  const castSave = () => {
    const def: AutomationDef = {
      key: 'test:save',
      name: 'Тест',
      resolution: 'save',
      save: { ability: 'dex', half: true },
      damage: { dice: '1d8', types: ['fire'] },
    };
    executeAutomation(dm.ctx, {
      caster,
      mapId: 'm1',
      def,
      targets: [target],
      stats: { ability: 'dex', mod: 0, dc: 15, attack: 5 },
      author: 'A',
    });
  };
  return { room, dm, p2, p3, target, bearer, castSave };
}

function setupEnemySavePassed(item: ItemDef, opts: { bearerX?: number } = {}) {
  const bearer = makeToken('t1', {
    libraryItemId: 'lib1',
    x: opts.bearerX ?? 100,
    y: 100,
    hpMax: '50',
    hpCurrent: 50,
    faction: 'ally',
  });
  const caster = makeToken('t0', { x: 50, y: 100, faction: 'ally' });
  const target = makeToken('t2', { x: 150, y: 100, hpMax: '50', hpCurrent: 50, faction: 'enemy' });
  const room = makeRoom([bearer, caster, target], { p1: 'lib1' });
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  room.customItems = [item];
  room.sheets.p1 = makeSheet('Носитель', item);
  room.resources.p1 = makeResources({
    hp: { current: 50, max: 50, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const dm = makeConnCtx(room, { dm: true });
  registerReactionHandlers(dm.ctx);
  const p1 = makeConnCtx(room, { playerId: 'p1' });
  registerSheetHandlers(p1.ctx);
  registerReactionHandlers(p1.ctx);
  p1.invoke('sheet:update', room.sheets.p1);
  const castSave = () => {
    const def: AutomationDef = {
      key: 'test:save',
      name: 'Тест',
      resolution: 'save',
      save: { ability: 'dex', half: true },
      damage: { dice: '1d8', types: ['fire'] },
    };
    executeAutomation(dm.ctx, {
      caster,
      mapId: 'm1',
      def,
      targets: [target],
      stats: { ability: 'dex', mod: 0, dc: 15, attack: 5 },
      author: 'A',
    });
  };
  return { room, dm, p1, target, castSave };
}

describe('реакции предметов на спасброски (хуки 10–12)', () => {
  it('saveFailed: переброс, бонус и успех вместо провала', () => {
    const rerollItem = customItem([
      { id: 'reroll', name: 'Второй шанс', hook: { kind: 'saveFailed', ability: 'dex' }, effect: { kind: 'rerollSave' } },
    ]);
    const first = setupTargetSave(rerollItem);
    // d8=5; d20=2 — провал; переброс d20=20 — успех (половина урона 2).
    const rand = seqRandom([0.5, 0.05, 0.99]);
    first.castSave();
    const rerollOffer = reactionOffer('item:reaction:ring:reroll')!;
    expect(rerollOffer).toBeDefined();
    first.p2.invoke('reaction:respond', { id: rerollOffer.id, optionId: 'item:reaction:ring:reroll' });
    rand.mockRestore();
    expect(first.room.resources.p2!.hp.current).toBe(48);
    expect(combatOf(first.room).turns.e2!.reactionUsed).toBe(true);

    const bonusItem = customItem([
      { id: 'bonus', name: 'Поддержка', hook: { kind: 'saveFailed' }, effect: { kind: 'saveBonus', value: 1 } },
    ]);
    const second = setupTargetSave(bonusItem);
    // d20=14 — провал, +1 = 15 — успех.
    const rand2 = seqRandom([0.5, 0.65]);
    second.castSave();
    const bonusOffer = reactionOffer('item:reaction:ring:bonus')!;
    expect(bonusOffer).toBeDefined();
    second.p2.invoke('reaction:respond', { id: bonusOffer.id, optionId: 'item:reaction:ring:bonus' });
    rand2.mockRestore();
    expect(second.room.resources.p2!.hp.current).toBe(48);
    const saveCards = second.room.chat.filter((m) => m.kind === 'roll' && m.rollKind === 'save');
    expect(saveCards).toHaveLength(2);
    expect(saveCards[0]!.kind === 'roll' && saveCards[0]!.labelParams?.saveOutcome).toBe('fail');
    expect(saveCards[1]!.kind === 'roll' && saveCards[1]!.labelParams?.saveOutcome).toBe('success');
    expect(saveCards[1]!.kind === 'roll' && saveCards[1]!.roll.total).toBe(15);
    expect(saveCards[1]!.kind === 'roll' && saveCards[1]!.labelParams?.subject).toContain('Поддержка');

    const successItem = customItem(
      [
        {
          id: 'success',
          name: 'Уклонение',
          hook: { kind: 'saveFailed' },
          effect: { kind: 'saveSuccess' },
          chargeCost: 1,
        },
      ],
      { charges: 2 }
    );
    const third = setupTargetSave(successItem);
    const rand3 = seqRandom([0.5, 0.05]);
    third.castSave();
    const successOffer = reactionOffer('item:reaction:ring:success')!;
    expect(successOffer).toBeDefined();
    third.p2.invoke('reaction:respond', { id: successOffer.id, optionId: 'item:reaction:ring:success' });
    rand3.mockRestore();
    expect(third.room.resources.p2!.hp.current).toBe(48);
    expect(third.room.resources.p2!.resources.find((r) => r.key === 'item:ring')?.current).toBe(1);

    const conOnly = customItem([
      { id: 'con', name: 'Стойкость', hook: { kind: 'saveFailed', ability: 'con' }, effect: { kind: 'saveSuccess' } },
    ]);
    const filtered = setupTargetSave(conOnly);
    const rand4 = seqRandom([0.5, 0.05]);
    filtered.castSave('dex');
    expect(reactionOffer('item:reaction:ring:con')).toBeUndefined();
    rand4.mockRestore();
    expect(filtered.room.resources.p2!.hp.current).toBe(45);
  });

  it('allySaveFailed: бонус, принятие урона на себя и проверка радиуса', () => {
    const bonusItem = customItem([
      {
        id: 'bonus',
        name: 'Поддержка',
        hook: { kind: 'allySaveFailed', radiusFeet: 10, ability: 'dex' },
        effect: { kind: 'saveBonus', value: 1 },
      },
    ]);
    const first = setupAllySave(bonusItem);
    // d8=5; d20=14 — провал; +1 = 15 — успех (половина урона 2 цели).
    const rand = seqRandom([0.5, 0.65]);
    first.castSave();
    const bonusOffer = reactionOffer('item:reaction:ring:bonus')!;
    expect(bonusOffer).toBeDefined();
    expect(bonusOffer.tokenId).toBe('t3');
    first.p3.invoke('reaction:respond', { id: bonusOffer.id, optionId: 'item:reaction:ring:bonus' });
    rand.mockRestore();
    expect(first.room.resources.p2!.hp.current).toBe(48);
    expect(combatOf(first.room).turns.e3!.reactionUsed).toBe(true);

    const takeItem = customItem([
      {
        id: 'take',
        name: 'Щит',
        hook: { kind: 'allySaveFailed', radiusFeet: 10 },
        effect: { kind: 'takeDamage' },
      },
    ]);
    const second = setupAllySave(takeItem);
    const rand2 = seqRandom([0.5, 0.05]);
    second.castSave();
    const takeOffer = reactionOffer('item:reaction:ring:take')!;
    expect(takeOffer).toBeDefined();
    second.p3.invoke('reaction:respond', { id: takeOffer.id, optionId: 'item:reaction:ring:take' });
    rand2.mockRestore();
    expect(second.room.resources.p2!.hp.current).toBe(50);
    expect(second.room.resources.p3!.hp.current).toBe(45);

    const far = setupAllySave(takeItem, { allyX: 400 });
    const rand3 = seqRandom([0.5, 0.05]);
    far.castSave();
    expect(reactionOffer('item:reaction:ring:take')).toBeUndefined();
    rand3.mockRestore();
    expect(far.room.resources.p2!.hp.current).toBe(45);
    expect(far.room.resources.p3!.hp.current).toBe(50);
  });

  it('enemySavePassed: переброс, штраф, провал вместо успеха и радиус', () => {
    const rerollItem = customItem([
      {
        id: 'reroll',
        name: 'Осечка',
        hook: { kind: 'enemySavePassed', radiusFeet: 10, ability: 'dex' },
        effect: { kind: 'rerollSave' },
      },
    ]);
    const first = setupEnemySavePassed(rerollItem);
    // d8=5; d20=20 — успех врага; переброс d20=2 — провал (полный урон 5).
    const rand = seqRandom([0.5, 0.99, 0.05]);
    first.castSave();
    const rerollOffer = reactionOffer('item:reaction:ring:reroll')!;
    expect(rerollOffer).toBeDefined();
    first.p1.invoke('reaction:respond', { id: rerollOffer.id, optionId: 'item:reaction:ring:reroll' });
    rand.mockRestore();
    expect(first.target.hpCurrent).toBe(45);
    expect(combatOf(first.room).turns.e1!.reactionUsed).toBe(true);

    const penaltyItem = customItem([
      {
        id: 'penalty',
        name: 'Помеха',
        hook: { kind: 'enemySavePassed', radiusFeet: 10 },
        effect: { kind: 'savePenalty', value: 4 },
      },
    ]);
    const second = setupEnemySavePassed(penaltyItem);
    // d20=18 — успех; −4 = 14 — провал.
    const rand2 = seqRandom([0.5, 0.85]);
    second.castSave();
    const penaltyOffer = reactionOffer('item:reaction:ring:penalty')!;
    expect(penaltyOffer).toBeDefined();
    second.p1.invoke('reaction:respond', { id: penaltyOffer.id, optionId: 'item:reaction:ring:penalty' });
    rand2.mockRestore();
    expect(second.target.hpCurrent).toBe(45);

    const failureItem = customItem([
      {
        id: 'failure',
        name: 'Провал',
        hook: { kind: 'enemySavePassed', radiusFeet: 10 },
        effect: { kind: 'saveFailure' },
      },
    ]);
    const third = setupEnemySavePassed(failureItem);
    const rand3 = seqRandom([0.5, 0.99]);
    third.castSave();
    const failureOffer = reactionOffer('item:reaction:ring:failure')!;
    expect(failureOffer).toBeDefined();
    third.p1.invoke('reaction:respond', { id: failureOffer.id, optionId: 'item:reaction:ring:failure' });
    rand3.mockRestore();
    expect(third.target.hpCurrent).toBe(45);

    const far = setupEnemySavePassed(failureItem, { bearerX: 400 });
    const rand4 = seqRandom([0.5, 0.99]);
    far.castSave();
    expect(reactionOffer('item:reaction:ring:failure')).toBeUndefined();
    rand4.mockRestore();
    expect(far.target.hpCurrent).toBe(48);
  });

  it('Sanctuary и спас концентрации тоже проходят через окно реакций', () => {
    const item = customItem([
      {
        id: 'failure',
        name: 'Провал',
        hook: { kind: 'enemySavePassed', radiusFeet: 10, ability: 'wis' },
        effect: { kind: 'saveFailure' },
      },
      {
        id: 'save',
        name: 'Стойкость',
        hook: { kind: 'saveFailed', ability: 'con' },
        effect: { kind: 'saveSuccess' },
      },
    ]);
    const attacker = makeToken('t1', { x: 100, y: 100, faction: 'enemy', statblock: { abilities: { wis: 10 } } as never });
    const protectedToken = makeToken('t2', { x: 150, y: 100, hpMax: '50', hpCurrent: 50, faction: 'ally' });
    const bearer = makeToken('t3', {
      libraryItemId: 'lib3',
      x: 100,
      y: 150,
      hpMax: '50',
      hpCurrent: 50,
      faction: 'ally',
    });
    const room = makeRoom([attacker, protectedToken, bearer], { p3: 'lib3' });
    const map = room.scene.maps[0]!;
    map.width = 1000;
    map.height = 1000;
    addCombatEntry(room, 'e3', 't3', 4);
    room.customItems = [item];
    room.sheets.p3 = makeSheet('Носитель', item);
    room.resources.p3 = makeResources({
      hp: { current: 50, max: 50, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    const dm = makeConnCtx(room, { dm: true });
    registerReactionHandlers(dm.ctx);
    const p3 = makeConnCtx(room, { playerId: 'p3' });
    registerSheetHandlers(p3.ctx);
    registerReactionHandlers(p3.ctx);
    p3.invoke('sheet:update', room.sheets.p3);

    const sanctuary: EffectInstance = {
      id: 'sanct',
      name: 'Sanctuary',
      sourceKey: 'XPHB:Sanctuary',
      sourceId: bearer.id,
      duration: { type: 'rounds', rounds: 10 },
      modifiers: [],
      triggers: [{ on: 'targetedByAttack', save: { ability: 'wis', dc: 15 } }],
    };
    protectedToken.effects = [sanctuary];
    let allowed = false;
    const rand = seqRandom([0.99]);
    const gate = checkAttackGate(dm.ctx, room, 'm1', attacker, protectedToken, () => {
      allowed = true;
    });
    expect(gate).toBe('pending');
    const sanctuaryOffer = reactionOffer('item:reaction:ring:failure')!;
    expect(sanctuaryOffer).toBeDefined();
    p3.invoke('reaction:respond', { id: sanctuaryOffer.id, optionId: 'item:reaction:ring:failure' });
    rand.mockRestore();
    expect(allowed).toBe(false);
    expect(dm.emitted.some((e) => e.event === 'chat:message' && JSON.stringify(e.payload).includes('automation.sanctuary'))).toBe(true);

    const concentrate: EffectInstance = {
      id: 'conc',
      name: 'Haste',
      sourceKey: 'XPHB:Haste',
      sourceId: bearer.id,
      concentration: true,
      duration: { type: 'concentration' },
      modifiers: [],
    };
    bearer.effects = [concentrate];
    // Урон по носителю запускает проверку концентрации (СЛ 10 или половина урона; 20 → СЛ 10).
    // Спас CON d20=2 — провал; реакция saveSuccess оставляет концентрацию.
    combatOf(room).turns.e3!.reactionUsed = false;
    const rand2 = seqRandom([0.05]);
    rollConcentrationOnDamage(dm.ctx, room, bearer, 20, 'm1');
    const concOffer = reactionOffer('item:reaction:ring:save')!;
    expect(concOffer).toBeDefined();
    p3.invoke('reaction:respond', { id: concOffer.id, optionId: 'item:reaction:ring:save' });
    rand2.mockRestore();
    expect(bearer.effects.some((e) => e.id === 'conc')).toBe(true);
  });
});
