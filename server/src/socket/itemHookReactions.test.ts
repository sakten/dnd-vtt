import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeSheet, type AttackEntry, type CharacterSheet } from 'shared';
import type { ItemDef, ItemHookReactionDef } from 'shared/domain';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom as makeRoom, makeResources, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { pendingOffers, registerReactionHandlers } from './reactions';
import { resolveWeaponAttackWithReactions } from './reactions/attack';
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
