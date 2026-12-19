import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet, type AttackEntry, type CharacterSheet } from 'shared';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom, makeResources, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { registerActionHandlers } from './actions';
import { registerSheetHandlers } from './sheet';

const longsword: AttackEntry = {
  id: 'gs',
  name: 'Greatsword',
  hit: 'd20+5',
  damage: '2d6+3',
  damageType: 'slashing',
  rangeType: 'melee',
  rangeNormal: 5,
  rangeLong: 0,
  weaponKey: 'XPHB:Greatsword',
};

function setup(
  inventory: unknown[],
  sheetExtra: Partial<CharacterSheet> = {}
) {
  const caster = makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '40', hpCurrent: 40 });
  const target = makeToken('t2', { x: 150, y: 100, hpMax: '100', hpCurrent: 100, faction: 'enemy' });
  const room = makeCombatRoom([caster, target], { p1: 'lib1' });
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  room.sheets.p1 = normalizeSheet({
    name: 'Иван',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    classes: [{ className: 'fighter', level: 5 }],
    ...sheetExtra,
    inventory: inventory as never,
  });
  room.resources.p1 = makeResources({
    hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const f = makeConnCtx(room, { playerId: 'p1' });
  registerSheetHandlers(f.ctx);
  registerActionHandlers(f.ctx);
  f.invoke('sheet:update', room.sheets.p1);
  return { room, map, caster, target, f };
}

const charge = (room: ReturnType<typeof setup>['room'], id: string) =>
  room.resources.p1!.resources.find((r) => r.key === `item:${id}`)?.current;

const lastError = (f: ReturnType<typeof setup>['f']) =>
  (f.selfEvents('chat:error').at(-1)?.payload as { code?: string } | undefined)?.code;

const equip = (id: string, key: string) => [{ id, key, equipped: true }];

describe('активные предметы: action:use', () => {
  it('жезл волшебных стрел: тратит заряд и действие, наносит урон; апкаст тратит больше зарядов', () => {
    const { room, target, f } = setup(equip('w1', 'XDMG:Wand of Magic Missiles'));
    expect(charge(room, 'w1')).toBe(7);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w1:magic-missile',
      targetIds: ['t2', 't2', 't2'],
      itemCharges: 1,
    });
    expect(lastError(f)).toBeUndefined();
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(target.hpCurrent).toBeLessThan(100);
    expect(charge(room, 'w1')).toBe(6);

    const upcast = setup(equip('w2', 'XDMG:Wand of Magic Missiles'));
    upcast.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w2:magic-missile',
      targetIds: ['t2', 't2', 't2', 't2', 't2'],
      itemCharges: 3,
    });
    rand.mockRestore();
    expect(lastError(upcast.f)).toBeUndefined();
    expect(charge(upcast.room, 'w2')).toBe(4);
  });

  it('жезл паутины: область создаёт зону, тратит заряд; без свободной руки — отказ без траты', () => {
    const { room, map, f } = setup(equip('w1', 'XDMG:Wand of Web'));
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w1:web',
      origin: { x: 175, y: 125 },
    });
    expect(lastError(f)).toBeUndefined();
    expect(map.zones.length).toBeGreaterThan(0);
    expect(charge(room, 'w1')).toBe(6);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);

    // Одноручное оружие в правой руке + палочка в левой: обе руки заняты, свободной нет.
    const blocked = setup(equip('w2', 'XDMG:Wand of Web'), {
      attacks: [{ ...longsword, weaponKey: 'XPHB:Longsword' }],
      hands: { right: 'gs' },
    });
    blocked.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w2:web',
      origin: { x: 175, y: 125 },
    });
    expect(lastError(blocked.f)).toBe('noFreeHand');
    expect(charge(blocked.room, 'w2')).toBe(7);
    expect(blocked.map.zones).toHaveLength(0);
    expect(combatOf(blocked.room).turns.e1!.actionUsed).toBe(false);
  });

  it('жезл огненных шаров: спас DC 15 и урон огнём', () => {
    const { room, target, f } = setup(equip('w1', 'XDMG:Wand of Fireballs'));
    const rand = vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValue(0.5);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w1:fireball',
      origin: { x: 150, y: 100 },
      itemCharges: 1,
    });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(target.hpCurrent).toBeLessThan(100);
    expect(charge(room, 'w1')).toBe(6);
  });

  it('кольцо влияния на животных: заклинание за заряд (Разговор с животными)', () => {
    const { room, f } = setup(equip('r1', 'XDMG:Ring of Animal Influence'));
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:r1:speak-with-animals',
    });
    expect(lastError(f)).toBeUndefined();
    expect(charge(room, 'r1')).toBe(2);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
  });

  it('венец обстрела: фиксированная атака +5 и 1 заряд; шляпа маскировки: заклинание без зарядов', () => {
    const circlet = setup(equip('c1', 'XDMG:Circlet of Blasting'));
    expect(charge(circlet.room, 'c1')).toBe(1);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    circlet.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:c1:scorching-ray',
      targetIds: ['t2', 't2', 't2'],
    });
    rand.mockRestore();
    expect(lastError(circlet.f)).toBeUndefined();
    expect(charge(circlet.room, 'c1')).toBe(0);
    expect(circlet.target.hpCurrent).toBeLessThan(100);
    expect(combatOf(circlet.room).turns.e1!.actionUsed).toBe(true);

    const hat = setup(equip('h1', 'XDMG:Hat of Disguise'));
    hat.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:h1:disguise-self',
    });
    expect(lastError(hat.f)).toBeUndefined();
    expect(combatOf(hat.room).turns.e1!.actionUsed).toBe(true);
    expect(hat.room.resources.p1!.resources.some((r) => r.key === 'item:h1')).toBe(false);
  });

  it('кольцо невидимости: действие даёт невидимость, бонусное действие снимает, снятие кольца тоже', () => {
    const { room, caster, f } = setup(equip('r1', 'XDMG:Ring of Invisibility'));
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:r1:invisibility',
      slot: 'action',
    });
    expect(lastError(f)).toBeUndefined();
    expect(caster.conditions.some((c) => c.key === 'invisible')).toBe(true);
    expect(caster.effects.some((e) => e.sourceKey === 'item:r1:invisibility')).toBe(true);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);

    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:r1:end-invisibility',
      slot: 'bonus',
    });
    expect(caster.conditions.some((c) => c.key === 'invisible')).toBe(false);
    expect(caster.effects.some((e) => e.sourceKey === 'item:r1:invisibility')).toBe(false);
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);

    // Повторно надеть невидимость и снять кольцо — эффект исчезает.
    const again = setup(equip('r2', 'XDMG:Ring of Invisibility'));
    again.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:r2:invisibility',
      slot: 'action',
    });
    expect(again.caster.conditions.some((c) => c.key === 'invisible')).toBe(true);
    again.f.invoke('sheet:update', {
      ...again.room.sheets.p1!,
      inventory: [{ id: 'r2', key: 'XDMG:Ring of Invisibility' }],
    });
    expect(again.caster.conditions.some((c) => c.key === 'invisible')).toBe(false);
    expect(again.caster.effects.some((e) => e.sourceKey === 'item:r2:invisibility')).toBe(false);
  });

  it('жезл сковывания: «Удержание личности» тратит 2 заряда, «Удержание монстра» — 5', () => {
    const person = setup(equip('w1', 'XDMG:Wand of Binding'));
    expect(charge(person.room, 'w1')).toBe(7);
    person.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w1:hold-person',
      targetIds: ['t2'],
    });
    expect(lastError(person.f)).toBeUndefined();
    expect(charge(person.room, 'w1')).toBe(5);
    expect(combatOf(person.room).turns.e1!.actionUsed).toBe(true);

    const monster = setup(equip('w2', 'XDMG:Wand of Binding'));
    monster.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w2:hold-monster',
      targetIds: ['t2'],
    });
    expect(lastError(monster.f)).toBeUndefined();
    expect(charge(monster.room, 'w2')).toBe(2);
  });

  it('посох огня: 3 заряда Fireball = 3-й круг (8d6), а не апкаст от числа зарядов', () => {
    const { room, target, f } = setup(equip('s1', 'XDMG:Staff of Fire'));
    expect(charge(room, 's1')).toBe(10);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:s1:fireball',
      origin: { x: 150, y: 100 },
      itemCharges: 3,
    });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(charge(room, 's1')).toBe(7);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    // d20=1 — провал спасброска; d6=1 — 8d6 = 8 урона (апкаст до 5-го круга дал бы 10d6).
    expect(target.hpCurrent).toBe(92);
  });

  it('посох исцеления: «Малое восстановление» с выбором состояния; без выбора — отказ без траты', () => {
    const conditions = () => [
      { key: 'poisoned' as const, name: 'Отравлен', rounds: null },
      { key: 'blinded' as const, name: 'Ослеплён', rounds: null },
    ];
    const noChoice = setup(equip('s1', 'XDMG:Staff of Healing'));
    noChoice.target.conditions = conditions();
    noChoice.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:s1:lesser-restoration',
      targetIds: ['t2'],
      slot: 'bonus',
    });
    expect(lastError(noChoice.f)).toBe('restoreNoChoice');
    expect(charge(noChoice.room, 's1')).toBe(10);
    expect(combatOf(noChoice.room).turns.e1!.bonusActionUsed).toBe(false);

    const chosen = setup(equip('s2', 'XDMG:Staff of Healing'));
    chosen.target.conditions = conditions();
    chosen.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:s2:lesser-restoration',
      targetIds: ['t2'],
      slot: 'bonus',
      condition: 'poisoned',
    });
    expect(lastError(chosen.f)).toBeUndefined();
    expect(charge(chosen.room, 's2')).toBe(8);
    expect(combatOf(chosen.room).turns.e1!.bonusActionUsed).toBe(true);
    expect(chosen.target.conditions.some((c) => c.key === 'poisoned')).toBe(false);
    expect(chosen.target.conditions.some((c) => c.key === 'blinded')).toBe(true);
  });

  it('selfOnly: кольцо прыжков (бонусное действие) и сапоги левитации действуют без выбора цели', () => {
    const jumping = setup(equip('r1', 'XDMG:Ring of Jumping'));
    jumping.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:r1:jump',
      slot: 'bonus',
    });
    expect(lastError(jumping.f)).toBeUndefined();
    expect(combatOf(jumping.room).turns.e1!.bonusActionUsed).toBe(true);
    expect(combatOf(jumping.room).turns.e1!.actionUsed).toBe(false);
    expect(jumping.room.resources.p1!.resources.some((r) => r.key === 'item:r1')).toBe(false);

    const boots = setup(equip('b1', 'XDMG:Boots of Levitation'));
    boots.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:b1:levitate',
    });
    expect(lastError(boots.f)).toBeUndefined();
    expect(combatOf(boots.room).turns.e1!.actionUsed).toBe(true);
  });

  it('кольцо телекинеза: activeAction передаёт placements и перемещает цель', () => {
    const { room, target, f } = setup(equip('r1', 'XDMG:Ring of Telekinesis'));
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:r1:telekinesis',
      targetIds: ['t2'],
      placements: [{ targetId: 't2', x: 200, y: 100 }],
    });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(target.x !== 150 || target.y !== 100).toBe(true);
  });

  it('доспех неуязвимости: металлическая оболочка — иммунитет B/P/S на 100 раундов, снимается с бронёй', () => {
    const { room, caster, f } = setup(equip('a1', 'XDMG:Armor of Invulnerability'));
    expect(charge(room, 'a1')).toBe(1);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:a1:metal-shell' });
    expect(lastError(f)).toBeUndefined();
    const effect = caster.effects.find((e) => e.sourceKey === 'item:a1:metal-shell');
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 100 });
    expect(effect?.modifiers.filter((m) => m.mode === 'immunity').map((m) => m.filter?.damageType)).toEqual([
      'bludgeoning',
      'piercing',
      'slashing',
    ]);
    expect(charge(room, 'a1')).toBe(0);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);

    // Повторно до следующего рассвета (долгого отдыха) нельзя.
    const turn = combatOf(room).turns.e1!;
    turn.actionUsed = false;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:a1:metal-shell' });
    expect(lastError(f)).toBe('itemNoCharges');

    // Снятие брони снимает эффект и Immunity.
    f.invoke('sheet:update', {
      ...room.sheets.p1!,
      inventory: [{ id: 'a1', key: 'XDMG:Armor of Invulnerability' }],
    });
    expect(caster.effects.some((e) => e.sourceKey === 'item:a1:metal-shell')).toBe(false);
  });

  it('кольцо барана: атака +7, 2d10 силового за заряд, толчок 5 фт за заряд', () => {
    const { room, target, f } = setup(equip('r1', 'XDMG:Ring of the Ram'));
    expect(charge(room, 'r1')).toBe(3);
    // d20: 0.55 → 12 (+7 = 19, попадание); d10: 0.55 → 6 (4d10 = 24).
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.55);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:r1:ram',
      targetIds: ['t2'],
      itemCharges: 2,
    });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(charge(room, 'r1')).toBe(1);
    expect(target.hpCurrent).toBe(76);
    expect(target.x).toBe(250); // оттолкнут на 10 фт от кастера (2 клетки по 50 px)

    // Дальше 60 фт — отказ без траты действия и заряда.
    const far = setup(equip('r2', 'XDMG:Ring of the Ram'));
    far.target.x = 1000;
    far.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:r2:ram',
      targetIds: ['t2'],
      itemCharges: 1,
    });
    expect(lastError(far.f)).toBe('outOfRange');
    expect(charge(far.room, 'r2')).toBe(3);
    expect(combatOf(far.room).turns.e1!.actionUsed).toBe(false);
    expect(far.target.hpCurrent).toBe(100);

    // Промах: урон и толчок не применяются, заряд и действие тратятся.
    const miss = setup(equip('r3', 'XDMG:Ring of the Ram'));
    const missRand = vi.spyOn(Math, 'random').mockReturnValue(0.05); // d20 = 2 (+7 = 9 < AC 10)
    miss.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:r3:ram',
      targetIds: ['t2'],
      itemCharges: 1,
    });
    missRand.mockRestore();
    expect(lastError(miss.f)).toBeUndefined();
    expect(charge(miss.room, 'r3')).toBe(2);
    expect(miss.target.hpCurrent).toBe(100);
    expect(miss.target.x).toBe(150);
  });
});
