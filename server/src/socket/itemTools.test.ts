import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet, type CharacterSheet } from 'shared';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom, makeResources, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { registerActionHandlers } from './actions';
import { applyDamage } from './damage';
import { registerSheetHandlers } from './sheet';

function setup(inventory: unknown[], sheetExtra: Partial<CharacterSheet> = {}) {
  const caster = makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '40', hpCurrent: 40 });
  const target = makeToken('t2', { x: 150, y: 100, hpMax: '100', hpCurrent: 100, faction: 'enemy' });
  const room = makeCombatRoom([caster, target], { p1: 'lib1' });
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  room.sheets.p1 = normalizeSheet({
    name: 'Иван',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 16 },
    classes: [{ className: 'fighter', level: 5 }],
    ...sheetExtra,
    inventory: inventory as never,
  });
  room.resources.p1 = makeResources();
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

describe('Rod of the Pact Keeper', () => {
  it('пассивные бонусы к атакам/СЛ заклинаний и возврат одной ячейки 1/долгий отдых', () => {
    const { room, caster, f } = setup(equip('r1', 'XDMG:+2 Rod of the Pact Keeper'));
    const effect = caster.effects.find((e) => e.sourceKey === 'item:r1#0');
    expect(effect?.modifiers).toEqual([
      { id: expect.any(String), target: 'spellAttack', mode: 'add', value: 2 },
      { id: expect.any(String), target: 'spellDc', mode: 'add', value: 2 },
    ]);
    expect(charge(room, 'r1')).toBe(1);
    // Потрачена 1 из 2 ячеек Колдуна.
    room.resources.p1!.pact = { current: 1, max: 2, level: 1 };
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:r1:regain-slot' });
    expect(lastError(f)).toBeUndefined();
    expect(room.resources.p1!.pact.current).toBe(2);
    expect(charge(room, 'r1')).toBe(0);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);

    // Повторно до долгого отдыха нельзя.
    combatOf(room).turns.e1!.actionUsed = false;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:r1:regain-slot' });
    expect(lastError(f)).toBe('itemNoCharges');
    expect(room.resources.p1!.pact.current).toBe(2);
  });

  it('возвращает старшую потраченную обычную ячейку, если ячеек Колдуна нет; без потраченных — отказ', () => {
    const regular = setup(equip('r1', 'XDMG:+1 Rod of the Pact Keeper'));
    regular.room.resources.p1!.pact = { current: 0, max: 0, level: 0 };
    regular.room.resources.p1!.spellSlots = [
      { level: 1, current: 1, max: 1 },
      { level: 2, current: 0, max: 1 },
    ];
    regular.f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:r1:regain-slot' });
    expect(lastError(regular.f)).toBeUndefined();
    expect(regular.room.resources.p1!.spellSlots).toEqual([
      { level: 1, current: 1, max: 1 },
      { level: 2, current: 1, max: 1 },
    ]);

    const none = setup(equip('r2', 'XDMG:+3 Rod of the Pact Keeper'));
    none.room.resources.p1!.pact = { current: 1, max: 1, level: 1 };
    none.room.resources.p1!.spellSlots = [{ level: 1, current: 1, max: 1 }];
    none.f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:r2:regain-slot' });
    expect(lastError(none.f)).toBe('noExpendedSlots');
    expect(charge(none.room, 'r2')).toBe(1);
    expect(combatOf(none.room).turns.e1!.actionUsed).toBe(false);
  });
});

describe('Staff of the Python', () => {
  it('бросок призывает гигантского удава-констриктора; возврат бонус-действием и кулдаун 1 час', () => {
    const { room, caster, f } = setup(equip('py', 'XDMG:Staff of the Python'));
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:py:summon',
      origin: { x: 100, y: 150 },
    });
    expect(lastError(f)).toBeUndefined();
    const snake = room.scene.maps[0]!.tokens.find((t) => t.summon?.itemId === 'py');
    expect(snake).toBeDefined();
    expect(snake?.summon).toMatchObject({
      casterTokenId: 't1',
      itemId: 'py',
      itemKey: 'XDMG:Staff of the Python',
    });
    expect(Number(snake?.hpMax)).toBeGreaterThan(0);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(caster.effects.some((e) => e.sourceKey === 'item:py:summoned' && e.freesHand)).toBe(true);
    // Змея получает запись в бою после кастера.
    expect(combatOf(room).entries.some((e) => e.tokenId === snake!.id)).toBe(true);

    combatOf(room).turns.e1!.bonusActionUsed = false;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:py:revert' });
    expect(lastError(f)).toBeUndefined();
    expect(room.scene.maps[0]!.tokens.some((t) => t.summon?.itemId === 'py')).toBe(false);
    expect(caster.effects.some((e) => e.sourceKey === 'item:py:summoned')).toBe(false);
    const cooldown = caster.effects.find((e) => e.sourceKey === 'item:py:summon');
    expect(cooldown?.duration).toEqual({ type: 'rounds', rounds: 600 });
    expect(cooldown?.hidden).toBe(true);
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
    expect(room.sheets.p1!.inventory?.some((it) => it.id === 'py')).toBe(true);

    // До истечения кулдауна посох снова бросить нельзя.
    combatOf(room).turns.e1!.actionUsed = false;
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:py:summon',
      origin: { x: 100, y: 150 },
    });
    expect(lastError(f)).toBe('itemUnavailable');
  });

  it('гибель змеи уничтожает посох (исчезает из инвентаря), токен призыва убирается', () => {
    const { room, caster, f } = setup(equip('py', 'XDMG:Staff of the Python'));
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:py:summon',
      origin: { x: 100, y: 150 },
    });
    const snake = room.scene.maps[0]!.tokens.find((t) => t.summon?.itemId === 'py')!;
    applyDamage(f.ctx, { target: snake, mapId: 'm1', amount: 999, damageType: 'slashing' });
    expect(room.scene.maps[0]!.tokens.some((t) => t.summon?.itemId === 'py')).toBe(false);
    expect((room.sheets.p1!.inventory ?? []).some((it) => it.id === 'py')).toBe(false);
    expect(caster.effects.some((e) => e.sourceKey === 'item:py:summoned')).toBe(false);
  });
});

describe('Wand of Paralysis', () => {
  it('тратит заряд и действие; провал спасброска Con 15 — паралич с повтором в конце ходов', () => {
    const { room, target, f } = setup(equip('w1', 'XDMG:Wand of Paralysis'));
    expect(charge(room, 'w1')).toBe(7);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:w1:paralyze', targetIds: ['t2'] });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(charge(room, 'w1')).toBe(6);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(target.conditions.some((c) => c.key === 'paralyzed')).toBe(true);
    const effect = target.effects.find((e) => e.sourceKey === 'XDMG:Wand of Paralysis:paralyze');
    expect(effect?.duration).toEqual({ type: 'untilSave', ability: 'con', dc: 15, timing: 'end' });
  });

  it('успешный спасбросок не парализует; вне дальности 60 фт — отказ без траты', () => {
    const save = setup(equip('w1', 'XDMG:Wand of Paralysis'));
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.95);
    save.f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:w1:paralyze', targetIds: ['t2'] });
    rand.mockRestore();
    expect(lastError(save.f)).toBeUndefined();
    expect(save.target.conditions.some((c) => c.key === 'paralyzed')).toBe(false);
    expect(charge(save.room, 'w1')).toBe(6);

    const far = setup(equip('w2', 'XDMG:Wand of Paralysis'));
    far.target.x = 1000;
    far.f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:w2:paralyze', targetIds: ['t2'] });
    expect(lastError(far.f)).toBe('outOfRange');
    expect(charge(far.room, 'w2')).toBe(7);
    expect(combatOf(far.room).turns.e1!.actionUsed).toBe(false);
  });
});
