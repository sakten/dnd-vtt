import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeSheet, type AttackEntry, type CharacterSheet, type LibraryItem } from 'shared';
import type { ItemDef, ItemHookReactionDef } from 'shared/domain';
import { makeConnCtx as makeCtx } from '../test/ctx';
import { makeCombatRoom as makeRoom, makeResources, makeToken } from '../test/fixtures';
import { combatOf, casterResources, casterSheet } from '../test/handlers';
import { pendingOffers, registerReactionHandlers } from './reactions';
import { registerSheetHandlers } from './sheet';
import { registerSpellHandlers } from './spells';
import { registerCombatHandlers } from './combat';
import { applyDamage } from './damage';
import { resolveWeaponAttackWithReactions } from './reactions/attack';
import { registerTokenHandlers } from './token';

const ABILITIES = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
const longsword: AttackEntry = {
  id: 'ls',
  name: 'Longsword',
  hit: 'd20+5',
  damage: '1d8+3',
  damageType: 'slashing',
  rangeType: 'melee',
  rangeNormal: 5,
  rangeLong: 0,
  weaponKey: 'XPHB:Longsword',
};

function customItem(reactions: ItemHookReactionDef[], extra: Partial<ItemDef> = {}): ItemDef {
  return {
    key: 'CUSTOM:Тест 13-16',
    name: 'Тест 13-16',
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

function setupSpellCast(item: ItemDef, casterInt = 18) {
  const caster = makeToken('t1', { libraryItemId: 'lib1', x: 0, y: 0, faction: 'ally' });
  const victim = makeToken('t2', { x: 100, y: 0, hpMax: '30', hpCurrent: 30, faction: 'enemy' });
  const bearer = makeToken('t3', { libraryItemId: 'lib3', x: 0, y: 100, faction: 'enemy' });
  const room = makeRoom([caster, victim, bearer], { p1: 'lib1', p2: 'lib3' });
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  addCombatEntry(room, 'e2', 't2', 5);
  addCombatEntry(room, 'e3', 't3', 4);
  room.customItems = [item];
  room.sheets.p1 = {
    ...casterSheet(),
    abilities: { ...casterSheet().abilities, int: casterInt },
    spells: [{ key: 'XPHB:Fireball', className: 'wizard' }],
  };
  room.resources.p1 = { ...casterResources(), spellSlots: [{ level: 3, current: 1, max: 1 }] };
  room.sheets.p2 = makeSheet('Носитель', item);
  room.resources.p2 = makeResources({
    hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const f = makeCtx(room, { playerId: 'p1' });
  registerSpellHandlers(f.ctx);
  registerReactionHandlers(f.ctx);
  const p2 = makeCtx(room, { playerId: 'p2' });
  registerSheetHandlers(p2.ctx);
  registerReactionHandlers(p2.ctx);
  p2.invoke('sheet:update', room.sheets.p2);
  const cast = () =>
    f.invoke('spell:cast', {
      mapId: 'm1',
      tokenId: 't1',
      spellKey: 'XPHB:Fireball',
      slotLevel: 3,
      origin: { x: 100, y: 0 },
    });
  return { room, caster, victim, bearer, f, p2, cast };
}

describe('хук 13: противник использовал заклинание в радиусе', () => {
  it('прерывание: провал проверки кастера отменяет заклинание', () => {
    const item = customItem([
      {
        id: 'break',
        name: 'Разрыв',
        hook: { kind: 'enemySpellCast', radiusFeet: 60 },
        effect: { kind: 'interruptSpell', dc: 25 },
      },
    ]);
    const { room, victim, p2, cast } = setupSpellCast(item);
    const rand = seqRandom([0]); // d20 = 1 + 4 = 5 < 25
    cast();
    const offer = reactionOffer('item:reaction:ring:break')!;
    expect(offer).toBeDefined();
    expect(victim.hpCurrent).toBe(30);
    p2.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:break' });
    rand.mockRestore();

    expect(victim.hpCurrent).toBe(30);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'reactions.itemSpellInterrupted')).toBe(true);
    expect(combatOf(room).turns.e3!.reactionUsed).toBe(true);
  });

  it('прерывание: успешная проверка кастера пропускает заклинание', () => {
    const item = customItem([
      {
        id: 'break',
        name: 'Разрыв',
        hook: { kind: 'enemySpellCast', radiusFeet: 60 },
        effect: { kind: 'interruptSpell', dc: 10 },
      },
    ]);
    const { victim, p2, cast } = setupSpellCast(item);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.9); // d20 = 19 + 4 = 23 >= 10
    cast();
    const offer = reactionOffer('item:reaction:ring:break')!;
    p2.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:break' });
    rand.mockRestore();

    expect(victim.hpCurrent).toBeLessThan(30);
  });

  it('поглощение: отменяет заклинание и даёт временные HP', () => {
    const item = customItem([
      {
        id: 'absorb',
        name: 'Поглощение',
        hook: { kind: 'enemySpellCast', radiusFeet: 60 },
        effect: { kind: 'absorbSpell', tempHp: 12 },
      },
    ]);
    const { room, victim, p2, cast } = setupSpellCast(item);
    cast();
    const offer = reactionOffer('item:reaction:ring:absorb')!;
    p2.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:absorb' });

    expect(victim.hpCurrent).toBe(30);
    expect(room.resources.p2!.hp.temp).toBe(12);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'reactions.itemSpellAbsorbed')).toBe(true);
  });

  it('поглощение: восстанавливает заряд пула', () => {
    const item = customItem(
      [
        {
          id: 'absorb',
          name: 'Поглощение',
          hook: { kind: 'enemySpellCast', radiusFeet: 60 },
          effect: { kind: 'absorbSpell', restore: 'charges' },
        },
      ],
      { charges: 2 }
    );
    const { room, victim, p2, cast } = setupSpellCast(item);
    const entry = room.resources.p2!.resources.find((r) => r.key === 'item:ring')!;
    entry.current = 1;
    cast();
    const offer = reactionOffer('item:reaction:ring:absorb')!;
    p2.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:absorb' });

    expect(victim.hpCurrent).toBe(30);
    expect(entry.current).toBe(2);
  });

  it('ответ кастеру применяется после заклинания', () => {
    const item = customItem([
      {
        id: 'answer',
        name: 'Ответ',
        hook: { kind: 'enemySpellCast', radiusFeet: 60 },
        effect: { kind: 'attackResponse', damage: { dice: '1d6', damageType: 'force' } },
      },
    ]);
    const { room, victim, p2, cast } = setupSpellCast(item);
    const rand = seqRandom([0.9, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
    cast();
    const offer = reactionOffer('item:reaction:ring:answer')!;
    p2.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:answer' });
    rand.mockRestore();

    // Заклинание разрешилось (урон по цели), затем ответил носитель (урон кастеру).
    expect(victim.hpCurrent).toBeLessThan(30);
    expect(room.resources.p1!.hp.current).toBeLessThan(30);
  });
});

function setupLeaveReach(item: ItemDef, moverStartX = 300) {
  const bearer = makeToken('t1', {
    libraryItemId: 'lib1',
    x: 150,
    y: 100,
    hpMax: '50',
    hpCurrent: 50,
    faction: 'ally',
  });
  const mover = makeToken('t2', {
    attacks: [longsword],
    x: moverStartX,
    y: 100,
    hpMax: '50',
    hpCurrent: 50,
    faction: 'enemy',
  });
  const room = makeRoom([bearer, mover], { p1: 'lib1' });
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  addCombatEntry(room, 'e2', 't2', 5);
  combatOf(room).currentIndex = 1;
  room.customItems = [item];
  room.sheets.p1 = makeSheet('Носитель', item);
  room.resources.p1 = makeResources({
    hp: { current: 50, max: 50, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const dm = makeCtx(room, { dm: true });
  registerCombatHandlers(dm.ctx);
  registerReactionHandlers(dm.ctx);
  const p1 = makeCtx(room, { playerId: 'p1' });
  registerSheetHandlers(p1.ctx);
  registerReactionHandlers(p1.ctx);
  p1.invoke('sheet:update', room.sheets.p1);
  const walk = () =>
    dm.invoke('combat:setMovement', {
      mapId: 'm1',
      tokenId: 't2',
      used: 30,
      path: [
        { x: 100, y: 100 },
        { x: 400, y: 100 },
      ],
    });
  return { room, bearer, mover, dm, p1, walk };
}

describe('хук 14: противник вышел из зоны контроля', () => {
  it('остановить перемещение: возвращает к границе и даёт скорость 0', () => {
    const item = customItem([
      {
        id: 'root',
        name: 'Корни',
        hook: { kind: 'enemyLeavesReach' },
        effect: { kind: 'stopMovement' },
      },
    ]);
    const { room, mover, p1, walk } = setupLeaveReach(item);
    walk();
    const offer = reactionOffer('item:reaction:ring:root')!;
    expect(offer).toBeDefined();
    expect(mover.x).toBe(300);
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:root' });

    expect(mover.x).toBe(100);
    const effect = mover.effects.find((e) => e.sourceKey === 'item-reaction:ring:root:stop');
    expect(effect?.modifiers.some((m) => m.target === 'speed' && m.mode === 'multiply' && m.value === 0)).toBe(true);
    expect(effect?.duration).toEqual({ type: 'endOfTurn', of: 'target' });
    expect(combatOf(room).turns.e1!.reactionUsed).toBe(true);
  });

  it('притянуть к носителю без спасброска', () => {
    const item = customItem([
      {
        id: 'yank',
        name: 'Рывок',
        hook: { kind: 'enemyLeavesReach' },
        effect: { kind: 'moveTarget', move: 'pull' },
      },
    ]);
    const { mover, p1, walk } = setupLeaveReach(item);
    walk();
    const offer = reactionOffer('item:reaction:ring:yank')!;
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:yank' });

    // Носитель в 150: цель (после ухода была в 300) притянута вплотную — в 200.
    expect(mover.x).toBe(200);
    expect(mover.y).toBe(100);
  });

  it('остановить перемещение со спасброском: при успехе движение не остановлено', () => {
    const item = customItem([
      {
        id: 'root',
        name: 'Корни',
        hook: { kind: 'enemyLeavesReach' },
        effect: { kind: 'stopMovement', save: { ability: 'str', dc: 10 } },
      },
    ]);
    const { mover, p1, walk } = setupLeaveReach(item);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    walk();
    const offer = reactionOffer('item:reaction:ring:root')!;
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:root' });
    rand.mockRestore();

    expect(mover.x).toBe(300);
    expect(mover.effects.some((e) => e.sourceKey === 'item-reaction:ring:root:stop')).toBe(false);
  });
});

function setupEnemyDied(item: ItemDef, extraTokens: ReturnType<typeof makeToken>[] = [], bearerHp = 20) {
  const bearer = makeToken('t1', {
    libraryItemId: 'lib1',
    x: 150,
    y: 100,
    hpMax: '50',
    hpCurrent: 50,
    faction: 'ally',
  });
  const enemy = makeToken('t2', {
    x: 150,
    y: 100,
    hpMax: '10',
    hpCurrent: 10,
    faction: 'enemy',
  });
  const room = makeRoom([bearer, enemy, ...extraTokens], { p1: 'lib1' });
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  addCombatEntry(room, 'e2', 't2', 5);
  room.customItems = [item];
  room.sheets.p1 = makeSheet('Носитель', item);
  room.resources.p1 = makeResources({
    hp: { current: bearerHp, max: 50, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const dm = makeCtx(room, { dm: true });
  registerReactionHandlers(dm.ctx);
  const p1 = makeCtx(room, { playerId: 'p1' });
  registerSheetHandlers(p1.ctx);
  registerReactionHandlers(p1.ctx);
  p1.invoke('sheet:update', room.sheets.p1);
  const kill = () =>
    applyDamage(dm.ctx, { target: enemy, mapId: 'm1', amount: 20, damageType: 'slashing' });
  return { room, bearer, enemy, dm, p1, kill };
}

describe('хук 15: противник умер в радиусе', () => {
  it('лечение себе', () => {
    const item = customItem([
      {
        id: 'feast',
        name: 'Пир',
        hook: { kind: 'enemyDied', radiusFeet: 30 },
        effect: { kind: 'heal', amount: 5 },
      },
    ]);
    const { room, p1, kill } = setupEnemyDied(item);
    kill();
    const offer = reactionOffer('item:reaction:ring:feast')!;
    expect(offer).toBeDefined();
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:feast' });
    expect(room.resources.p1!.hp.current).toBe(25);
  });

  it('волна по другим противникам: урон, спас и состояние при провале', () => {
    const near = makeToken('t3', { x: 200, y: 100, hpMax: '30', hpCurrent: 30, faction: 'enemy' });
    const far = makeToken('t4', { x: 500, y: 100, hpMax: '30', hpCurrent: 30, faction: 'enemy' });
    const item = customItem([
      {
        id: 'blast',
        name: 'Взрыв',
        hook: { kind: 'enemyDied', radiusFeet: 30 },
        effect: {
          kind: 'burst',
          radiusFeet: 10,
          damage: { dice: '1d6', damageType: 'fire' },
          save: { ability: 'dex', dc: 30, halfDamage: true },
          conditions: ['prone'],
          duration: { type: 'rounds', rounds: 1 },
        },
      },
    ]);
    const { p1, kill } = setupEnemyDied(item, [near, far]);
    const rand = seqRandom([0.05, 0.5]);
    kill();
    const offer = reactionOffer('item:reaction:ring:blast')!;
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:blast' });
    rand.mockRestore();

    expect(near.hpCurrent).toBeLessThan(30);
    expect(near.conditions.some((c) => c.key === 'prone')).toBe(true);
    expect(far.hpCurrent).toBe(30);
  });

  it('призыв существа из библиотеки рядом с телом', () => {
    const item = customItem([
      {
        id: 'raise',
        name: 'Поднять',
        hook: { kind: 'enemyDied', radiusFeet: 30 },
        effect: { kind: 'summon', libraryItemId: 'lib-wolf' },
      },
    ]);
    const { room, enemy, p1, kill } = setupEnemyDied(item);
    room.library = [{ ...makeToken('lib-wolf', { name: 'Волк' }) } as unknown as LibraryItem];
    kill();
    const offer = reactionOffer('item:reaction:ring:raise')!;
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:raise' });

    const map = room.scene.maps[0]!;
    const summoned = map.tokens.find((t) => t.name === 'Волк');
    expect(summoned).toBeDefined();
    expect(summoned!.x).not.toBeNaN();
    expect(Math.abs(summoned!.x - enemy.x)).toBeLessThanOrEqual(150);
  });

  it('усиление следующей атаки сгорает при броске атаки', () => {
    const target = makeToken('t5', { x: 200, y: 100, hpMax: '50', hpCurrent: 50, faction: 'enemy' });
    const item = customItem([
      {
        id: 'edge',
        name: 'Грань',
        hook: { kind: 'enemyDied', radiusFeet: 30 },
        effect: {
          kind: 'empowerNextAttack',
          damage: { dice: '1d6', damageType: 'fire' },
          attackBonus: 2,
          advantage: true,
        },
      },
    ]);
    const { room, bearer, dm, p1, kill } = setupEnemyDied(item, [target]);
    kill();
    const offer = reactionOffer('item:reaction:ring:edge')!;
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:edge' });

    const buff = bearer.effects.find((e) => e.sourceKey === 'item-reaction:ring:edge');
    expect(buff?.consumeOnAttackRoll).toBe(true);
    expect(
      buff?.modifiers.some((m) => m.target === 'attack' && m.mode === 'advantage')
    ).toBe(true);
    expect(buff?.modifiers.some((m) => m.target === 'attack' && m.mode === 'add' && m.value === 2)).toBe(true);
    expect(
      buff?.modifiers.some((m) => m.target === 'damage' && m.mode === 'add' && m.value === '1d6fire')
    ).toBe(true);

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const bearerBot = room.scene.maps[0]!.tokens[0]!;
    bearerBot.attacks = [longsword];
    resolveWeaponAttackWithReactions(dm.ctx, {
      attacker: bearerBot,
      attackerMapId: 'm1',
      target,
      targetMapId: 'm1',
      attack: longsword,
      author: 'A',
      ignoreRange: true,
    });
    rand.mockRestore();
    expect(bearerBot.effects.some((e) => e.sourceKey === 'item-reaction:ring:edge')).toBe(false);
    expect(target.hpCurrent).toBeLessThan(50);
  });
});

function setupAllyDown(item: ItemDef, opts: { allyX?: number; allyHp?: number; bearerX?: number } = {}) {
  const bearer = makeToken('t1', {
    libraryItemId: 'lib1',
    x: opts.bearerX ?? 150,
    y: 100,
    hpMax: '50',
    hpCurrent: 50,
    faction: 'ally',
  });
  const ally = makeToken('t2', {
    x: opts.allyX ?? 100,
    y: 100,
    hpMax: '20',
    hpCurrent: opts.allyHp ?? 5,
    faction: 'ally',
  });
  const room = makeRoom([bearer, ally], { p1: 'lib1' });
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  room.customItems = [item];
  room.sheets.p1 = makeSheet('Носитель', item);
  room.resources.p1 = makeResources({
    hp: { current: 50, max: 50, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const dm = makeCtx(room, { dm: true });
  registerReactionHandlers(dm.ctx);
  const p1 = makeCtx(room, { playerId: 'p1' });
  registerSheetHandlers(p1.ctx);
  registerReactionHandlers(p1.ctx);
  p1.invoke('sheet:update', room.sheets.p1);
  const hit = (amount = 10) => applyDamage(dm.ctx, { target: ally, mapId: 'm1', amount, damageType: 'slashing' });
  return { room, bearer, ally, dm, p1, hit };
}

function setupAllyDownMonster(item: ItemDef, opts: { allyHp?: number } = {}) {
  const bearer = makeToken('t1', {
    name: 'Гоблин-жрец',
    x: 150,
    y: 100,
    hpMax: '30',
    hpCurrent: 30,
    faction: 'enemy',
  });
  const ally = makeToken('t2', {
    name: 'Гоблин',
    x: 100,
    y: 100,
    hpMax: '20',
    hpCurrent: opts.allyHp ?? 5,
    faction: 'enemy',
  });
  const room = makeRoom([bearer, ally], {});
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  room.customItems = [item];
  const dm = makeCtx(room, { dm: true });
  registerTokenHandlers(dm.ctx);
  registerReactionHandlers(dm.ctx);
  dm.invoke('token:inventory', {
    mapId: 'm1',
    id: 't1',
    inventory: [{ id: 'ring', key: item.key, equipped: true }],
  });
  const hit = (amount = 10) => applyDamage(dm.ctx, { target: ally, mapId: 'm1', amount, damageType: 'slashing' });
  return { room, bearer, ally, dm, hit };
}

describe('хук 16: союзник падает до 0 HP в радиусе', () => {
  it('монстр-носитель предмета спасает другого монстра', () => {
    const item = customItem([
      {
        id: 'last',
        name: 'Последний шанс',
        hook: { kind: 'allyDowned', radiusFeet: 30 },
        effect: { kind: 'stayAtOneHp' },
      },
    ]);
    const { ally, dm, hit } = setupAllyDownMonster(item);
    hit(10);
    const offer = reactionOffer('item:reaction:ring:last')!;
    expect(offer).toBeDefined();
    expect(ally.hpCurrent).toBe(5);
    dm.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:last' });

    expect(ally.hpCurrent).toBe(1);
    expect(ally.conditions.some((c) => c.key === 'unconscious' || c.key === 'dead')).toBe(false);
  });

  it('срабатывает при уроне ровно в текущие HP союзника', () => {
    const item = customItem([
      {
        id: 'last',
        name: 'Последний шанс',
        hook: { kind: 'allyDowned', radiusFeet: 30 },
        effect: { kind: 'stayAtOneHp' },
      },
    ]);
    const { ally, dm, hit } = setupAllyDownMonster(item);
    hit(5);
    const offer = reactionOffer('item:reaction:ring:last')!;
    expect(offer).toBeDefined();
    dm.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:last' });

    expect(ally.hpCurrent).toBe(1);
  });

  it('остаться на 1 HP в сознании', () => {
    const item = customItem([
      {
        id: 'last',
        name: 'Последний шанс',
        hook: { kind: 'allyDowned', radiusFeet: 30 },
        effect: { kind: 'stayAtOneHp' },
      },
    ]);
    const { ally, p1, hit } = setupAllyDown(item);
    hit(10);
    const offer = reactionOffer('item:reaction:ring:last')!;
    expect(offer).toBeDefined();
    expect(ally.hpCurrent).toBe(5);
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:last' });

    expect(ally.hpCurrent).toBe(1);
    expect(ally.conditions.some((c) => c.key === 'unconscious' || c.key === 'dead')).toBe(false);
  });

  it('не срабатывает, если урон не роняет союзника до 0', () => {
    const item = customItem([
      {
        id: 'last',
        name: 'Последний шанс',
        hook: { kind: 'allyDowned', radiusFeet: 30 },
        effect: { kind: 'stayAtOneHp' },
      },
    ]);
    const { ally, hit } = setupAllyDown(item, { allyHp: 20 });
    hit(5);
    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(ally.hpCurrent).toBe(15);
  });

  it('экстренное лечение до применения урона', () => {
    const item = customItem([
      {
        id: 'heal',
        name: 'Спасение',
        hook: { kind: 'allyDowned', radiusFeet: 30 },
        effect: { kind: 'heal', amount: 10 },
      },
    ]);
    const { ally, p1, hit } = setupAllyDown(item);
    hit(10);
    const offer = reactionOffer('item:reaction:ring:heal')!;
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:heal' });
    expect(ally.hpCurrent).toBe(5); // 5 + 10 − 10
  });

  it('перемещение союзника: притягивает к носителю', () => {
    const item = customItem([
      {
        id: 'pull',
        name: 'Рывок',
        hook: { kind: 'allyDowned', radiusFeet: 30 },
        effect: { kind: 'moveAlly' },
      },
    ]);
    const { ally, p1, hit } = setupAllyDown(item, { allyX: 50, bearerX: 150 });
    hit(10);
    const offer = reactionOffer('item:reaction:ring:pull')!;
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:pull' });
    expect(ally.x).toBe(100);
  });
});
