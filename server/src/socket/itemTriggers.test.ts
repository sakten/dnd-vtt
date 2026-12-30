import { describe, expect, it } from 'vitest';
import type { ItemDef, ItemTriggerDef, Token } from 'shared/domain';
import { makeCombatRoom, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { applyDamage } from './damage';
import { resolveSaveWithReactions } from './saveReactions';

function withRandom(value: number, fn: () => void): void {
  const original = Math.random;
  Math.random = () => value;
  try {
    fn();
  } finally {
    Math.random = original;
  }
}

const itemDef = (triggers: ItemTriggerDef[], charges?: number): ItemDef => ({
  key: 'CUSTOM:Кольцо триггеров',
  name: 'Кольцо триггеров',
  source: 'CUSTOM',
  rarity: 'rare',
  slot: 'ring',
  description: '',
  ...(charges ? { charges } : {}),
  mechanics: { triggers },
});

function setup(triggers: ItemTriggerDef[], opts: { charges?: number; itemResources?: Record<string, number> } = {}) {
  const hero = makeToken('t1', {
    x: 100,
    y: 100,
    hpMax: '30',
    hpCurrent: 30,
    faction: 'ally',
    inventory: [{ id: 'r', key: 'CUSTOM:Кольцо триггеров', equipped: true }],
    ...(opts.itemResources ? { itemResources: opts.itemResources } : {}),
  });
  const near = makeToken('t2', { x: 150, y: 100, hpMax: '50', hpCurrent: 50, faction: 'enemy' });
  const far = makeToken('t3', { x: 400, y: 100, hpMax: '50', hpCurrent: 50, faction: 'enemy' });
  const room = makeCombatRoom([hero, near, far]);
  const map = room.scene.maps[0]!;
  map.width = 1200;
  map.height = 1000;
  room.customItems = [itemDef(triggers, opts.charges)];
  const f = makeConnCtx(room, { dm: true, all: true });
  return { room, hero, near, far, f };
}

const hit = (f: ReturnType<typeof setup>['f'], target: Token, amount: number, extra: Record<string, unknown> = {}) =>
  applyDamage(f.ctx, { target, mapId: 'm1', amount, damageType: 'slashing', author: 'A', ...extra });

describe('триггеры предметов: урон, смерть, удар, сейв', () => {
  it('при получении урона: урон по врагам в радиусе; вне радиуса — нет', () => {
    const { hero, near, far, f } = setup([
      {
        id: 'ret',
        trigger: 'takeDamage',
        radiusFeet: 10,
        side: 'hostile',
        damage: { dice: '1d6', types: ['fire'] },
      },
    ]);
    withRandom(0, () => hit(f, hero, 3));
    expect(hero.hpCurrent).toBe(27);
    expect(near.hpCurrent).toBe(49); // 1d6 → 1
    expect(far.hpCurrent).toBe(50);
  });

  it('стоимость в зарядах: тратится при срабатывании, без зарядов не срабатывает', () => {
    const { room, hero, near, f } = setup(
      [
        {
          id: 'ret',
          trigger: 'takeDamage',
          radiusFeet: 10,
          side: 'hostile',
          chargeCost: 1,
          damage: { dice: '1d4', types: ['fire'] },
        },
      ],
      { charges: 2, itemResources: { 'item:r': 1 } }
    );
    withRandom(0, () => hit(f, hero, 1));
    expect(hero.itemResources?.['item:r']).toBe(0);
    expect(near.hpCurrent).toBe(49);
    withRandom(0, () => hit(f, hero, 1));
    expect(near.hpCurrent).toBe(49);
    expect(room.customItems[0]?.mechanics.triggers?.[0]?.chargeCost).toBe(1);
  });

  it('не чаще раза за ход: второй урон в том же ходу не срабатывает', () => {
    const { hero, near, f } = setup([
      {
        id: 'ret',
        trigger: 'takeDamage',
        radiusFeet: 10,
        side: 'hostile',
        oncePerTurn: true,
        damage: { dice: '1d4', types: ['fire'] },
      },
    ]);
    withRandom(0, () => hit(f, hero, 1));
    expect(near.hpCurrent).toBe(49);
    withRandom(0, () => hit(f, hero, 1));
    expect(near.hpCurrent).toBe(49);
  });

  it('при смерти: срабатывает при переходе HP к 0', () => {
    const { hero, near, f } = setup([
      {
        id: 'boom',
        trigger: 'death',
        radiusFeet: 10,
        side: 'any',
        save: { ability: 'dex' },
        dc: 20,
        damage: { dice: '2d6', types: ['necrotic'] },
      },
    ]);
    withRandom(0, () => hit(f, hero, 40));
    expect(hero.hpCurrent).toBeLessThanOrEqual(0);
    expect(near.hpCurrent).toBeLessThan(50);
  });

  it('при получении удара: срабатывает после урона только на попадании атакой', () => {
    const { hero, near, f } = setup([
      {
        id: 'hit',
        trigger: 'hitByAttack',
        radiusFeet: 10,
        side: 'hostile',
        damage: { dice: '1d4', types: ['force'] },
      },
    ]);
    withRandom(0, () => hit(f, hero, 1, { hitByAttack: false }));
    expect(near.hpCurrent).toBe(50);
    withRandom(0, () => hit(f, hero, 1, { hitByAttack: true, attacker: near }));
    expect(near.hpCurrent).toBe(49);
    expect(hero.hpCurrent).toBe(28);
  });

  it('при провале сейва: фильтр по характеристике и только провал', () => {
    const { room, hero, near, f } = setup([
      {
        id: 'save',
        trigger: 'saveFailed',
        triggerAbility: 'dex',
        radiusFeet: 10,
        side: 'hostile',
        damage: { dice: '1d4', types: ['fire'] },
      },
    ]);
    const save = (ability: 'dex' | 'con', value: number) =>
      withRandom(value, () =>
        resolveSaveWithReactions(f.ctx, room, 'm1', { target: hero, ability, dc: 10 }, () => {})
      );
    save('con', 0); // провал CON — фильтр не тот
    expect(near.hpCurrent).toBe(50);
    save('dex', 0.99); // успех DEX
    expect(near.hpCurrent).toBe(50);
    save('dex', 0); // провал DEX
    expect(near.hpCurrent).toBe(49);
  });

  it('эффект на себя и временные HP применяются к носителю', () => {
    const { hero, f } = setup([
      {
        id: 'self',
        trigger: 'takeDamage',
        radiusFeet: 5,
        side: 'hostile',
        selfEffects: [{ condition: 'invisible', duration: { type: 'rounds', rounds: 2 } }],
        tempHp: '1d6',
      },
    ]);
    withRandom(0, () => hit(f, hero, 2));
    expect(hero.hpCurrent).toBe(28);
    expect(hero.effects.some((e) => e.conditions?.includes('invisible'))).toBe(true);
    expect(hero.hpTemp).toBe(1);
  });
});
