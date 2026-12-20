import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeSheet, type AttackEntry, type CharacterSheet } from 'shared';
import type { ItemDef, ItemHookReactionDef } from 'shared/domain';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom as makeRoom, makeResources, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { pendingOffers, registerReactionHandlers } from './reactions';
import { resolveWeaponAttackWithReactions } from './reactions/attack';
import { applyDamage } from './damage';
import { registerSheetHandlers } from './sheet';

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

const ABILITIES = { str: 16, dex: 10, con: 12, int: 10, wis: 10, cha: 10 };

function customItem(reactions: ItemHookReactionDef[], extra: Partial<ItemDef> = {}): ItemDef {
  return {
    key: 'CUSTOM:Тест',
    name: 'Тест',
    source: 'CUSTOM',
    rarity: 'rare',
    slot: 'ring',
    description: '',
    mechanics: { reactions },
    ...extra,
  };
}

function sheetFor(
  item: ItemDef,
  inventory: unknown[] = [{ id: 'ring', key: item.key, equipped: true }],
  extra: Partial<CharacterSheet> = {}
): CharacterSheet {
  return normalizeSheet(
    {
      name: 'Иван',
      acManual: true,
      ac: '10',
      hpMax: '50',
      abilities: ABILITIES,
      classes: [{ className: 'fighter', level: 5 }],
      ...extra,
      inventory: inventory as never,
    } as Partial<CharacterSheet>,
    { customItems: [item] }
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

function setupSolo(item: ItemDef, sheetExtra: Partial<CharacterSheet> = {}) {
  const attacker = makeToken('t1', {
    attacks: [longsword],
    x: 100,
    y: 100,
    hpMax: '50',
    hpCurrent: 50,
    faction: 'enemy',
  });
  const victim = makeToken('t2', {
    libraryItemId: 'lib1',
    x: 150,
    y: 100,
    hpMax: '50',
    hpCurrent: 50,
    faction: 'ally',
  });
  const room = makeRoom([attacker, victim], { p1: 'lib1' });
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  addCombatEntry(room, 'e2', 't2', 5);
  room.customItems = [item];
  room.sheets.p1 = sheetFor(item, undefined, sheetExtra);
  room.resources.p1 = makeResources({
    hp: { current: 50, max: 50, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const dm = makeConnCtx(room, { dm: true });
  registerReactionHandlers(dm.ctx);
  const p1 = makeConnCtx(room, { playerId: 'p1' });
  registerSheetHandlers(p1.ctx);
  registerReactionHandlers(p1.ctx);
  p1.invoke('sheet:update', room.sheets.p1);
  const attack = () =>
    resolveWeaponAttackWithReactions(dm.ctx, {
      attacker,
      attackerMapId: 'm1',
      target: victim,
      targetMapId: 'm1',
      attack: longsword,
      prefix: 'A',
      author: 'A',
    });
  return { room, attacker, victim, dm, p1, attack };
}

function setupAlly(item: ItemDef) {
  const attacker = makeToken('t1', {
    attacks: [longsword],
    x: 100,
    y: 100,
    hpMax: '50',
    hpCurrent: 50,
    faction: 'enemy',
  });
  const ally = makeToken('t2', { x: 150, y: 100, hpMax: '50', hpCurrent: 50, faction: 'ally' });
  const bearer = makeToken('t3', {
    libraryItemId: 'lib2',
    x: 150,
    y: 150,
    hpMax: '50',
    hpCurrent: 50,
    faction: 'ally',
  });
  const room = makeRoom([attacker, ally, bearer], { p2: 'lib2' });
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  addCombatEntry(room, 'e3', 't3', 4);
  room.customItems = [item];
  room.sheets.p2 = sheetFor(item, [{ id: 'ring', key: item.key, equipped: true }]);
  room.resources.p2 = makeResources({
    hp: { current: 50, max: 50, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const dm = makeConnCtx(room, { dm: true });
  registerReactionHandlers(dm.ctx);
  const p2 = makeConnCtx(room, { playerId: 'p2' });
  registerSheetHandlers(p2.ctx);
  registerReactionHandlers(p2.ctx);
  p2.invoke('sheet:update', room.sheets.p2);
  const attack = () =>
    resolveWeaponAttackWithReactions(dm.ctx, {
      attacker,
      attackerMapId: 'm1',
      target: ally,
      targetMapId: 'm1',
      attack: longsword,
      prefix: 'A',
      author: 'A',
    });
  return { room, attacker, ally, bearer, dm, p2, attack };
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

describe('реакции предметов: хуки попадания (hitByAttack / allyHitByAttack)', () => {
  it('hitByAttack: КЗ +5 превращает попадание в промах; из нескольких реакций игрок выбирает одну', () => {
    const item = customItem(
      [
        {
          id: 'shield',
          name: 'Щит',
          hook: { kind: 'hitByAttack' },
          effect: { kind: 'acBonus', amount: 5 },
          chargeCost: 1,
        },
        {
          id: 'soften',
          name: 'Смягчение',
          hook: { kind: 'hitByAttack' },
          effect: { kind: 'reduceDamage', halve: true },
        },
      ],
      { charges: 2 }
    );
    const { room, victim, attack, p1 } = setupSolo(item);
    const charges = () => room.resources.p1!.resources.find((r) => r.key === 'item:ring')?.current;
    expect(charges()).toBe(2);
    // d20=7 + 5 = 12: попадание по КЗ 10, но +5 к КЗ (15) превращает в промах.
    const rand = seqRandom([0.3]);
    attack();
    const offer = reactionOffer('item:reaction:ring:shield')!;
    expect(offer).toBeDefined();
    expect(offer.options.map((option) => option.id)).toEqual(
      expect.arrayContaining(['item:reaction:ring:shield', 'item:reaction:ring:soften'])
    );
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:shield' });
    rand.mockRestore();

    expect(room.resources.p1!.hp.current).toBe(50);
    expect(victim.hpCurrent).toBe(50);
    expect(charges()).toBe(1);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);
  });

  it('hitByAttack: снижение урона формулой обнуляет урон атаки', () => {
    const item = customItem([
      {
        id: 'soften',
        name: 'Смягчение',
        hook: { kind: 'hitByAttack' },
        effect: { kind: 'reduceDamage', value: 10 },
      },
    ]);
    const { room, attack, p1 } = setupSolo(item);
    // Бросок атаки 11+5=16 (попадание), урон 1d8+3 = 5+3 = 8; снижение 10 → 0.
    const rand = seqRandom([0.5, 0.5]);
    attack();
    const offer = reactionOffer('item:reaction:ring:soften')!;
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:soften' });
    rand.mockRestore();

    expect(room.resources.p1!.hp.current).toBe(50);
  });

  it('hitByAttack: ответ атакующему — урон, состояние/модификатор и спасбросок', () => {
    const item = customItem([
      {
        id: 'curse',
        name: 'Кара',
        hook: { kind: 'hitByAttack' },
        effect: {
          kind: 'attackResponse',
          damage: { dice: '1d6', damageType: 'fire' },
          save: { ability: 'dex', dc: 30 },
          conditions: ['poisoned'],
          modifiers: [{ target: 'ac', mode: 'add', value: -1 }],
          duration: { type: 'rounds', rounds: 1 },
        },
      },
    ]);
    const { room, attacker, attack, p1 } = setupSolo(item);
    // Атака: 11+5=16; спас атакующего: 1 (провал); урон ответа 1d6=6; урон основной атаки 8.
    const rand = seqRandom([0.5, 0, 0.99, 0.5]);
    attack();
    const offer = reactionOffer('item:reaction:ring:curse')!;
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:curse' });
    rand.mockRestore();

    expect(attacker.hpCurrent).toBe(44);
    const effect = attacker.effects.find((e) => e.sourceKey === 'item-reaction:ring:curse:target');
    expect(effect?.conditions).toContain('poisoned');
    expect(effect?.modifiers.some((mod) => mod.target === 'ac' && mod.mode === 'add' && mod.value === -1)).toBe(true);
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 1 });
    expect(room.resources.p1!.hp.current).toBe(42);
  });

  it('hitByAttack: ответ атакующему со спасброском — половина урона, состояние не накладывается', () => {
    const item = customItem([
      {
        id: 'curse',
        name: 'Кара',
        hook: { kind: 'hitByAttack' },
        effect: {
          kind: 'attackResponse',
          damage: { dice: '1d6', damageType: 'fire' },
          save: { ability: 'dex', dc: 1, halfDamage: true },
          conditions: ['poisoned'],
          duration: { type: 'rounds', rounds: 1 },
        },
      },
    ]);
    const { attacker, attack, p1 } = setupSolo(item);
    // Атака 16; спас 20 (успех); урон ответа 1d6=6 → половина 3; урон атаки 8.
    const rand = seqRandom([0.5, 0.99, 0.99, 0.5]);
    attack();
    const offer = reactionOffer('item:reaction:ring:curse')!;
    p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:curse' });
    rand.mockRestore();

    expect(attacker.hpCurrent).toBe(47);
    expect(attacker.effects.some((e) => e.sourceKey === 'item-reaction:ring:curse:target')).toBe(false);
  });

  it('hitByAttack: эффект на себя и контратака по атакующему', () => {
    const item = customItem([
      {
        id: 'invis',
        name: 'Невидимость',
        hook: { kind: 'hitByAttack' },
        effect: {
          kind: 'applyEffect',
          conditions: ['invisible'],
          modifiers: [{ target: 'ac', mode: 'add', value: 2 }],
          duration: { type: 'rounds', rounds: 1 },
        },
      },
    ]);
    const first = setupSolo(item);
    const rand = seqRandom([0.5, 0.5]);
    first.attack();
    const invisOffer = reactionOffer('item:reaction:ring:invis')!;
    first.p1.invoke('reaction:respond', { id: invisOffer.id, optionId: 'item:reaction:ring:invis' });
    rand.mockRestore();
    const effect = first.victim.effects.find((e) => e.sourceKey === 'item-reaction:ring:invis');
    expect(effect?.conditions).toContain('invisible');
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 1 });
    expect(effect?.modifiers.some((mod) => mod.target === 'ac' && mod.value === 2)).toBe(true);

    const counterItem = customItem([
      {
        id: 'riposte',
        name: 'Контратака',
        hook: { kind: 'hitByAttack' },
        effect: { kind: 'counterAttack' },
      },
    ]);
    const second = setupSolo(counterItem, { attacks: [longsword] });
    const rand2 = seqRandom([0.75, 0.75, 0.5, 0.5]);
    second.attack();
    const riposteOffer = reactionOffer('item:reaction:ring:riposte')!;
    second.p1.invoke('reaction:respond', { id: riposteOffer.id, optionId: 'item:reaction:ring:riposte' });
    rand2.mockRestore();

    expect(second.attacker.hpCurrent).toBeLessThan(50);
    expect(combatOf(second.room).turns.e2!.reactionUsed).toBe(true);
  });

  it('damaged: снижение урона формулой и фильтр по типу урона (до нуля)', () => {
    const formula = customItem([
      {
        id: 'soften',
        name: 'Смягчение',
        hook: { kind: 'damaged' },
        effect: { kind: 'reduceDamage', value: 5 },
      },
    ]);
    const first = setupSolo(formula);
    applyDamage(first.dm.ctx, {
      target: first.victim,
      mapId: 'm1',
      amount: 10,
      damageType: 'slashing',
      attacker: first.attacker,
      author: 'A',
      kind: 'damage',
    });
    const offer = reactionOffer('item:reaction:ring:soften')!;
    expect(offer).toBeDefined();
    first.p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:soften' });
    expect(first.room.resources.p1!.hp.current).toBe(45);
    expect(combatOf(first.room).turns.e2!.reactionUsed).toBe(true);

    const zero = customItem([
      {
        id: 'fireward',
        name: 'Защита от огня',
        hook: { kind: 'damaged' },
        effect: { kind: 'reduceDamage', zero: true, damageType: 'fire' },
      },
    ]);
    const second = setupSolo(zero);
    applyDamage(second.dm.ctx, {
      target: second.victim,
      mapId: 'm1',
      amount: 10,
      damageType: 'slashing',
      attacker: second.attacker,
      author: 'A',
      kind: 'damage',
    });
    expect(reactionOffer('item:reaction:ring:fireward')).toBeUndefined();
    expect(second.room.resources.p1!.hp.current).toBe(40);
    applyDamage(second.dm.ctx, {
      target: second.victim,
      mapId: 'm1',
      amount: 10,
      damageType: 'fire',
      attacker: second.attacker,
      author: 'A',
      kind: 'damage',
    });
    const fireOffer = reactionOffer('item:reaction:ring:fireward')!;
    expect(fireOffer).toBeDefined();
    second.p1.invoke('reaction:respond', { id: fireOffer.id, optionId: 'item:reaction:ring:fireward' });
    expect(second.room.resources.p1!.hp.current).toBe(40);
  });

  it('damaged: сопротивление/иммунитет с длительностью, эффект на себя, ответ и контратака', () => {
    const resist = customItem([
      {
        id: 'ward',
        name: 'Защита от огня',
        hook: { kind: 'damaged' },
        effect: { kind: 'resistDamage', mode: 'immunity', damageType: 'fire', duration: { type: 'rounds', rounds: 1 } },
      },
    ]);
    const first = setupSolo(resist);
    const rand = seqRandom([0.5, 0.5]);
    applyDamage(first.dm.ctx, {
      target: first.victim,
      mapId: 'm1',
      amount: 10,
      damageType: 'fire',
      attacker: first.attacker,
      author: 'A',
      kind: 'damage',
    });
    const offer = reactionOffer('item:reaction:ring:ward')!;
    first.p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:ward' });
    rand.mockRestore();
    expect(first.room.resources.p1!.hp.current).toBe(50);
    const effect = first.victim.effects.find((e) => e.sourceKey === 'item-reaction:ring:ward:resist');
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 1 });
    expect(
      effect?.modifiers.some(
        (mod) => mod.target === 'damage' && mod.mode === 'immunity' && mod.filter?.damageType === 'fire'
      )
    ).toBe(true);

    const response = customItem([
      {
        id: 'spite',
        name: 'Возмездие',
        hook: { kind: 'damaged' },
        effect: { kind: 'attackResponse', damage: { dice: '1d6', damageType: 'fire' } },
      },
    ]);
    const second = setupSolo(response, { attacks: [longsword] });
    const rand2 = seqRandom([0.5]);
    applyDamage(second.dm.ctx, {
      target: second.victim,
      mapId: 'm1',
      amount: 10,
      damageType: 'slashing',
      attacker: second.attacker,
      author: 'A',
      kind: 'damage',
    });
    const responseOffer = reactionOffer('item:reaction:ring:spite')!;
    second.p1.invoke('reaction:respond', { id: responseOffer.id, optionId: 'item:reaction:ring:spite' });
    rand2.mockRestore();
    expect(second.attacker.hpCurrent).toBe(46);
    expect(second.room.resources.p1!.hp.current).toBe(40);

    const counter = customItem([
      {
        id: 'riposte',
        name: 'Контратака',
        hook: { kind: 'damaged' },
        effect: { kind: 'counterAttack' },
      },
    ]);
    const third = setupSolo(counter, { attacks: [longsword] });
    const rand3 = seqRandom([0.75, 0.5]);
    applyDamage(third.dm.ctx, {
      target: third.victim,
      mapId: 'm1',
      amount: 10,
      damageType: 'slashing',
      attacker: third.attacker,
      author: 'A',
      kind: 'damage',
    });
    const counterOffer = reactionOffer('item:reaction:ring:riposte')!;
    third.p1.invoke('reaction:respond', { id: counterOffer.id, optionId: 'item:reaction:ring:riposte' });
    rand3.mockRestore();
    expect(third.attacker.hpCurrent).toBeLessThan(50);
  });

  it('allyDamaged: принять урон на себя, временные HP и эффект на союзника', () => {
    const take = customItem([
      {
        id: 'shield',
        name: 'Щит',
        hook: { kind: 'allyDamaged', radiusFeet: 5 },
        effect: { kind: 'takeDamage' },
      },
    ]);
    const first = setupAlly(take);
    applyDamage(first.dm.ctx, {
      target: first.ally,
      mapId: 'm1',
      amount: 10,
      damageType: 'slashing',
      attacker: first.attacker,
      author: 'A',
      kind: 'damage',
    });
    const offer = reactionOffer('item:reaction:ring:shield')!;
    expect(offer).toBeDefined();
    expect(offer.tokenId).toBe(first.bearer.id);
    first.p2.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:shield' });
    expect(first.ally.hpCurrent).toBe(50);
    expect(first.room.resources.p2!.hp.current).toBe(40);
    expect(combatOf(first.room).turns.e3!.reactionUsed).toBe(true);

    const temp = customItem([
      {
        id: 'ward',
        name: 'Оберег',
        hook: { kind: 'allyDamaged', radiusFeet: 5 },
        effect: { kind: 'tempHp', amount: 7 },
      },
    ]);
    const second = setupAlly(temp);
    applyDamage(second.dm.ctx, {
      target: second.ally,
      mapId: 'm1',
      amount: 5,
      damageType: 'slashing',
      attacker: second.attacker,
      author: 'A',
      kind: 'damage',
    });
    const tempOffer = reactionOffer('item:reaction:ring:ward')!;
    second.p2.invoke('reaction:respond', { id: tempOffer.id, optionId: 'item:reaction:ring:ward' });
    expect(second.ally.hpTemp).toBe(2);
    expect(second.ally.hpCurrent).toBe(50);

    const effectItem = customItem([
      {
        id: 'veil',
        name: 'Покров',
        hook: { kind: 'allyDamaged', radiusFeet: 5 },
        effect: { kind: 'applyEffect', conditions: ['invisible'], duration: { type: 'rounds', rounds: 1 } },
      },
    ]);
    const third = setupAlly(effectItem);
    applyDamage(third.dm.ctx, {
      target: third.ally,
      mapId: 'm1',
      amount: 5,
      damageType: 'slashing',
      attacker: third.attacker,
      author: 'A',
      kind: 'damage',
    });
    const veilOffer = reactionOffer('item:reaction:ring:veil')!;
    third.p2.invoke('reaction:respond', { id: veilOffer.id, optionId: 'item:reaction:ring:veil' });
    expect(third.ally.effects.some((e) => e.sourceKey === 'item-reaction:ring:veil')).toBe(true);
    expect(third.ally.effects.find((e) => e.sourceKey === 'item-reaction:ring:veil')?.conditions).toContain('invisible');
  });

  it('critReceived: погасить критический удар и защита от урона крита', () => {
    const negate = customItem([
      {
        id: 'negate',
        name: 'Погасить крит',
        hook: { kind: 'critReceived' },
        effect: { kind: 'negateCrit' },
      },
    ]);
    const first = setupSolo(negate);
    // Нат. 20 — крит; после погашения урон обычный: 1d8+3 = 5+3 = 8.
    const rand = seqRandom([0.99, 0.5, 0.5]);
    first.attack();
    const offer = reactionOffer('item:reaction:ring:negate')!;
    expect(offer).toBeDefined();
    first.p1.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:negate' });
    rand.mockRestore();
    expect(first.room.resources.p1!.hp.current).toBe(42);

    const protection = customItem([
      {
        id: 'protect',
        name: 'Защита от крита',
        hook: { kind: 'critReceived' },
        effect: {
          kind: 'critProtection',
          reduce: { halve: true },
          resist: { mode: 'immunity', damageType: 'slashing', duration: { type: 'rounds', rounds: 1 } },
        },
      },
    ]);
    const second = setupSolo(protection);
    const rand2 = seqRandom([0.99, 0.5, 0.5]);
    second.attack();
    const protectOffer = reactionOffer('item:reaction:ring:protect')!;
    second.p1.invoke('reaction:respond', { id: protectOffer.id, optionId: 'item:reaction:ring:protect' });
    rand2.mockRestore();
    expect(second.room.resources.p1!.hp.current).toBe(50);
    expect(second.victim.effects.some((e) => e.sourceKey === 'item-reaction:ring:protect:resist')).toBe(true);
  });

  it('critReceived: на обычном попадании не предлагается', () => {
    const item = customItem([
      {
        id: 'negate',
        name: 'Погасить крит',
        hook: { kind: 'critReceived' },
        effect: { kind: 'negateCrit' },
      },
    ]);
    const { attack, room } = setupSolo(item);
    const rand = seqRandom([0.5, 0.5]);
    attack();
    rand.mockRestore();
    expect(reactionOffer('item:reaction:ring:negate')).toBeUndefined();
    expect(room.resources.p1!.hp.current).toBe(42);
  });

  it('allyHitByAttack: эффект на союзника за своё использование (uses)', () => {
    const item = customItem(
      [
        {
          id: 'ward',
          name: 'Защита',
          hook: { kind: 'allyHitByAttack', radiusFeet: 5 },
          effect: { kind: 'applyEffect', conditions: ['invisible'], duration: { type: 'endOfTurn', of: 'target' } },
          use: 'ward',
        },
      ],
      { uses: [{ id: 'ward', name: 'Защита', max: 1, reset: 'short' }] }
    );
    const { room, ally, bearer, attack, p2 } = setupAlly(item);
    const useLeft = () => room.resources.p2!.resources.find((r) => r.key === 'item:ring:use:ward')?.current;
    expect(useLeft()).toBe(1);
    const rand = seqRandom([0.5, 0.5]);
    attack();
    const offer = reactionOffer('item:reaction:ring:ward')!;
    expect(offer).toBeDefined();
    expect(offer.tokenId).toBe(bearer.id);
    p2.invoke('reaction:respond', { id: offer.id, optionId: 'item:reaction:ring:ward' });
    rand.mockRestore();

    expect(useLeft()).toBe(0);
    expect(combatOf(room).turns.e3!.reactionUsed).toBe(true);
    const effect = ally.effects.find((e) => e.sourceKey === 'item-reaction:ring:ward');
    expect(effect?.conditions).toContain('invisible');
    expect(effect?.duration).toEqual({ type: 'endOfTurn', of: 'target' });
  });
});
