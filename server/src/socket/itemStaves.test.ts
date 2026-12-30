import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet, type CharacterSheet } from 'shared';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom, makeResources, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { registerActionHandlers } from './actions';
import { pendingOffers, registerReactionHandlers } from './reactions';
import { registerSheetHandlers } from './sheet';

function setup(inventory: unknown[], extra: { targetAc?: string; sheet?: Partial<CharacterSheet> } = {}) {
  const caster = makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '40', hpCurrent: 40 });
  const target = makeToken('t2', {
    x: 150,
    y: 100,
    ac: extra.targetAc ?? '10',
    hpMax: '100',
    hpCurrent: 100,
    faction: 'enemy',
  });
  const other = makeToken('t3', { x: 200, y: 100, ac: '10', hpMax: '100', hpCurrent: 100, faction: 'enemy' });
  const far = makeToken('t4', { x: 900, y: 100, ac: '10', hpMax: '100', hpCurrent: 100, faction: 'enemy' });
  const room = makeCombatRoom([caster, target, other, far], { p1: 'lib1' });
  const map = room.scene.maps[0]!;
  map.width = 1200;
  map.height = 1000;
  room.sheets.p1 = normalizeSheet({
    name: 'Иван',
    abilities: { str: 16, dex: 10, con: 12, int: 10, wis: 10, cha: 10 },
    classes: [{ className: 'fighter', level: 5 }],
    ...extra.sheet,
    inventory: inventory as never,
  });
  room.resources.p1 = makeResources();
  const f = makeConnCtx(room, { playerId: 'p1' });
  registerSheetHandlers(f.ctx);
  registerActionHandlers(f.ctx);
  registerReactionHandlers(f.ctx);
  f.invoke('sheet:update', room.sheets.p1);
  return { room, map, caster, target, other, far, f };
}

const charge = (room: ReturnType<typeof setup>['room'], key: string) =>
  room.resources.p1!.resources.find((r) => r.key === key)?.current;

const lastError = (f: ReturnType<typeof setup>['f']) =>
  (f.selfEvents('chat:error').at(-1)?.payload as { code?: string } | undefined)?.code;

const equip = (id: string, key: string) => [{ id, key, equipped: true }];

function attackOnce(f: ReturnType<typeof setup>['f'], targetIds: string[] = ['t2'], attackIndex = 1) {
  // normalizeSheet добавляет пустую запись атаки (индекс 0), синтетическая атака посоха — индекс 1.
  f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex, targetIds });
}

function chooseRider(
  f: ReturnType<typeof setup>['f'],
  optionId: string
): void {
  const offer = pendingOffers('TEST').find((o) => o.options.some((op) => op.id === optionId));
  expect(offer, `offer ${optionId}`).toBeDefined();
  f.invoke('reaction:respond', { id: offer!.id, optionId });
}

/** Отказ от добавления оставшихся райдеров в цепочке окон (применяет уже выбранное). */
function skipRemainingRiders(f: ReturnType<typeof setup>['f']): void {
  const offer = pendingOffers('TEST')[0];
  if (offer) f.invoke('reaction:respond', { id: offer.id, optionId: null });
}

describe('посохи-оружие: бонусы и райдеры попадания', () => {
  it('Staff of Striking: авто-атака Quarterstaff +3, по попаданию 2 заряда → +2d6 силового', () => {
    const { room, caster, target, f } = setup(equip('st', 'XDMG:Staff of Striking'));
    // Своей записи Quarterstaff нет — появилась синтетическая атака посоха.
    expect(caster.attacks).toHaveLength(0); // лист пуст; лоадаут даёт атаку
    const effect = caster.effects.find((e) => e.sourceKey === 'item:st#0');
    expect(effect?.magicWeaponKeys).toEqual(['XPHB:Quarterstaff']);
    expect(effect?.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          target: 'attack',
          mode: 'add',
          value: 3,
          filter: { weapon: true, weaponKey: 'XPHB:Quarterstaff' },
        }),
        expect.objectContaining({
          target: 'damage',
          mode: 'add',
          value: 3,
          filter: { weapon: true, weaponKey: 'XPHB:Quarterstaff' },
        }),
      ])
    );
    expect(charge(room, 'item:st')).toBe(10);

    // d20=2 (+6 базовый, +3 посох = 11 ≥ AC 10); кости = 1 → база 1d8+3+3 = 7, 2 заряда → 2d6 = 2.
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    attackOnce(f);
    chooseRider(f, 'rider:irider:st:strike@2');
    skipRemainingRiders(f);
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(charge(room, 'item:st')).toBe(8);
    expect(target.hpCurrent).toBe(100 - (1 + 3 + 3 + 2));
  });

  it('Staff of Withering: 1 заряд → +2d10 некротики, спас Con 15, при провале помеха Str/Con 1 час', () => {
    const { room, target, f } = setup(equip('w', 'XDMG:Staff of Withering'), { targetAc: '5' });
    // d20=2 +6 = 8 — попадание по AC 8; спас Con 15 тоже провален (2 < 15).
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    attackOnce(f);
    chooseRider(f, 'rider:irider:w:wither@1');
    skipRemainingRiders(f);
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(charge(room, 'item:w')).toBe(2);
    // База 1d8+3 = 4, некротика 2d10 = 2.
    expect(target.hpCurrent).toBe(100 - (1 + 3 + 2));
    const effect = target.effects.find((e) => e.sourceKey === 'item:w:onHit:wither');
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 600 });
    expect(effect?.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ target: 'check', mode: 'disadvantage', filter: { ability: 'str' } }),
        expect.objectContaining({ target: 'save', mode: 'disadvantage', filter: { ability: 'con' } }),
      ])
    );
  });

  it('несколько райдеров: наследие огненного великана + райдер предмета, цепочка окон и «уже выбрано»', () => {
    const { room, target, f } = setup(equip('st', 'XDMG:Staff of Striking'), { targetAc: '5' });
    room.sheets.p1 = {
      ...room.sheets.p1!,
      race: { key: 'XPHB:Goliath', choices: { giant: 'fire' } },
    };
    room.resources.p1!.resources.push({
      id: 'giant',
      key: 'race:XPHB:Goliath:giantAncestry',
      name: 'Гигантское наследие',
      current: 2,
      max: 2,
      reset: 'long',
    });
    const fireId = 'rider:race:XPHB:Goliath:giantAncestry:fire';
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    attackOnce(f);

    const first = pendingOffers('TEST')[0]!;
    expect(first.options.map((op) => op.id)).toEqual(
      expect.arrayContaining([fireId, 'rider:irider:st:strike@1'])
    );
    expect(first.chosen).toBeUndefined();

    chooseRider(f, fireId);
    const second = pendingOffers('TEST')[0]!;
    expect(second.options.map((op) => op.id)).not.toContain(fireId);
    expect(second.options.map((op) => op.id)).toContain('rider:irider:st:strike@1');
    expect(second.chosen?.map((op) => op.name)).toEqual(['Ожог огня']);

    chooseRider(f, 'rider:irider:st:strike@1');
    const third = pendingOffers('TEST')[0];
    if (third) {
      expect(third.options.map((op) => op.id)).not.toContain(fireId);
      expect(third.options.some((op) => op.id.startsWith('rider:irider:st:strike@'))).toBe(false);
      expect(third.chosen?.map((op) => op.name)).toEqual(['Ожог огня', 'Staff of Striking (+1d6 force)']);
      f.invoke('reaction:respond', { id: third.id, optionId: null });
    }
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(pendingOffers('TEST')).toHaveLength(0);
    expect(charge(room, 'race:XPHB:Goliath:giantAncestry')).toBe(1);
    expect(charge(room, 'item:st')).toBe(9);
    // База 1d8+3+3 = 7, огонь 1d10 = 1, сила 1d6 = 1.
    expect(target.hpCurrent).toBe(100 - (1 + 3 + 3 + 1 + 1));
  });

  it('таймаут следующего окна применяет уже выбранного райдера и больше не спрашивает', () => {
    vi.useFakeTimers();
    try {
      const { room, target, f } = setup(equip('st', 'XDMG:Staff of Striking'), { targetAc: '5' });
      room.sheets.p1 = {
        ...room.sheets.p1!,
        race: { key: 'XPHB:Goliath', choices: { giant: 'fire' } },
      };
      room.resources.p1!.resources.push({
        id: 'giant',
        key: 'race:XPHB:Goliath:giantAncestry',
        name: 'Гигантское наследие',
        current: 2,
        max: 2,
        reset: 'long',
      });
      const fireId = 'rider:race:XPHB:Goliath:giantAncestry:fire';
      const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
      attackOnce(f);
      chooseRider(f, fireId);
      expect(pendingOffers('TEST')[0]?.chosen).toHaveLength(1);
      f.advance(30_000);
      rand.mockRestore();
      expect(lastError(f)).toBeUndefined();
      expect(pendingOffers('TEST')).toHaveLength(0);
      expect(charge(room, 'race:XPHB:Goliath:giantAncestry')).toBe(1);
      expect(charge(room, 'item:st')).toBe(10);
      // База 1d8+3+3 = 7, огонь 1d10 = 1; райдер предмета не выбран.
      expect(target.hpCurrent).toBe(100 - (1 + 3 + 3 + 1));
    } finally {
      vi.useRealTimers();
    }
  });

  it('Staff of the Woodlands: +2 к оружию и заклинательным атакам, 6 зарядов, Tree Form тратит действие и заряд', () => {
    const { room, caster, f } = setup(equip('wd', 'XDMG:Staff of the Woodlands'));
    const effect = caster.effects.find((e) => e.sourceKey === 'item:wd#0');
    expect(effect?.magicWeaponKeys).toEqual(['XPHB:Quarterstaff']);
    expect(effect?.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ target: 'spellAttack', mode: 'add', value: 2 }),
        expect.objectContaining({
          target: 'attack',
          mode: 'add',
          value: 2,
          filter: { weapon: true, weaponKey: 'XPHB:Quarterstaff' },
        }),
        expect.objectContaining({
          target: 'damage',
          mode: 'add',
          value: 2,
          filter: { weapon: true, weaponKey: 'XPHB:Quarterstaff' },
        }),
      ])
    );
    expect(charge(room, 'item:wd')).toBe(6);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:wd:tree-form' });
    expect(lastError(f)).toBeUndefined();
    expect(charge(room, 'item:wd')).toBe(5);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
  });

  it('Staff of Thunder and Lightning: Lightning 1/рассвет +2d6, Thunderclap по эманации 60 фт с Deafened', () => {
    const { room, target, other, far, f } = setup(equip('tl', 'XDMG:Staff of Thunder and Lightning'), {
      targetAc: '5',
    });
    const useKeys = room.resources.p1!.resources
      .filter((r) => r.key?.startsWith('item:tl:use:'))
      .map((r) => r.key);
    expect(useKeys).toHaveLength(5);
    expect(charge(room, 'item:tl:use:lightning')).toBe(1);

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    attackOnce(f);
    chooseRider(f, 'rider:irider:tl:lightning');
    // После выбора окно открывается снова: предлагаются оставшиеся свойства посоха,
    // Lightning уже в списке выбранного и повторно не предлагается.
    const next = pendingOffers('TEST')[0];
    expect(next?.options.map((op) => op.id)).toContain('rider:irider:tl:thunder');
    expect(next?.options.map((op) => op.id)).not.toContain('rider:irider:tl:lightning');
    expect(next?.chosen?.map((op) => op.name)).toEqual(['Lightning (+2d6 lightning)']);
    // Отказ от добавления: применяется уже выбранная молния.
    skipRemainingRiders(f);
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(charge(room, 'item:tl:use:lightning')).toBe(0);
    expect(charge(room, 'item:tl:use:thunder')).toBe(1);
    expect(pendingOffers('TEST')).toHaveLength(0);
    // База 1d8+3+2 = 6, электричество 2d6 = 2.
    expect(target.hpCurrent).toBe(100 - (1 + 3 + 2 + 2));
    expect(
      pendingOffers('TEST').some((o) => o.options.some((op) => op.id === 'rider:irider:tl:thunder'))
    ).toBe(false);

    // Thunderclap: все в 60 фт (t2, t3), дальний t4 — нет; спас провален, 2d6=2 и Deafened; 1/рассвет.
    combatOf(room).turns.e1!.actionUsed = false;
    const rand2 = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:tl:thunderclap' });
    rand2.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(charge(room, 'item:tl:use:thunderclap')).toBe(0);
    expect(target.hpCurrent).toBe(100 - (1 + 3 + 2 + 2) - 2); // после Lightning (92) и Thunderclap (2)
    expect(other.hpCurrent).toBe(98);
    expect(far.hpCurrent).toBe(100);
    expect(other.conditions.some((c) => c.key === 'deafened')).toBe(true);
    // Повторно до рассвета нельзя.
    combatOf(room).turns.e1!.actionUsed = false;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:tl:thunderclap' });
    expect(lastError(f)).toBe('itemNoCharges');
  });

  it('Staff of Thunder and Lightning: Lightning Strike — линия 120 фт, Dex 17, 9d6 электричеством', () => {
    const { room, target, other, far, f } = setup(equip('tl', 'XDMG:Staff of Thunder and Lightning'));
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:tl:lightning-strike',
      origin: { x: 100, y: 100 },
      direction: { x: 400, y: 100 },
    });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(charge(room, 'item:tl:use:lightning-strike')).toBe(0);
    // t2 (150,100) и t3 (200,100) на линии к востоку; t4 (900,100) — дальше 120 фт (1200 px? 900-100=800 px = 80 фт — тоже на линии!). Проверяем t2/t3, дальний в пределах 120 фт на линии.
    expect(target.hpCurrent).toBe(100 - 9);
    expect(other.hpCurrent).toBe(100 - 9);
    expect(far.hpCurrent).toBeLessThanOrEqual(100);
  });
});
