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

    const blocked = setup(equip('w2', 'XDMG:Wand of Web'), {
      attacks: [longsword],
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
    expect(caster.effects.some((e) => e.sourceKey === 'item-invis:r1')).toBe(true);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);

    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:r1:end-invisibility',
      slot: 'bonus',
    });
    expect(caster.conditions.some((c) => c.key === 'invisible')).toBe(false);
    expect(caster.effects.some((e) => e.sourceKey === 'item-invis:r1')).toBe(false);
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
    expect(again.caster.effects.some((e) => e.sourceKey === 'item-invis:r2')).toBe(false);
  });
});
