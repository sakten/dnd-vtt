import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet, type CharacterSheet } from 'shared';
import type { ItemDef } from 'shared/domain';
import { hydrateRoom } from '../roomNormalize';
import type { Room } from '../roomTypes';
import { toPersistedRoom } from '../room/state';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom, makeResources, makeRoom, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { registerActionHandlers } from './actions';
import { registerCustomHandlers } from './custom';

const POTION: ItemDef = {
  key: 'CUSTOM:Огненный спринт',
  name: 'Огненный спринт',
  source: 'CUSTOM',
  rarity: 'rare',
  consumable: 'potion',
  description: 'Зелье из конструктора.',
  color: '#ff7a3c',
  mechanics: {},
  use: {
    cost: 'bonus',
    heal: '1d4',
    effects: [
      {
        durationRounds: 600,
        modifiers: [{ target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } }],
      },
      { durationRounds: 600, abilitySet: { str: 21 } },
      { durationRounds: 600, tempHp: 5 },
      {
        durationRounds: 600,
        charges: { count: 2 },
        fixedDc: 13,
        actions: [
          {
            id: 'action',
            name: 'Выдох',
            cost: 'bonus',
            def: {
              key: 'CUSTOM:Огненный спринт:action',
              name: 'Выдох',
              resolution: 'save',
              save: { ability: 'dex', half: true },
              damage: { dice: '2d6', types: ['fire'] },
              targeting: { kind: 'creature', range: 30 },
            },
          },
        ],
      },
    ],
    spellEffects: [{ spellKey: 'XPHB:Haste', durationRounds: 10, stripOnEnd: true }],
  },
};

function dmSetup() {
  const room = makeRoom();
  const f = makeConnCtx(room, { dm: true });
  registerCustomHandlers(f.ctx);
  return { room, f };
}

function useSetup(item: ItemDef) {
  const caster = makeToken('t1', {
    libraryItemId: 'lib1',
    x: 100,
    y: 100,
    hpMax: '40',
    hpCurrent: 20,
    faction: 'ally',
  });
  const target = makeToken('t2', { x: 150, y: 100, hpMax: '100', hpCurrent: 100, faction: 'enemy' });
  const room = makeCombatRoom([caster, target], { p1: 'lib1' });
  room.customItems = [item];
  room.sheets.p1 = normalizeSheet(
    {
      name: 'Иван',
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      classes: [{ className: 'fighter', level: 5 }],
      inventory: [{ id: 'p1', key: item.key, qty: 2, beltSlot: 1 }],
    } as Partial<CharacterSheet>,
    { customItems: [item] }
  );
  room.resources.p1 = makeResources({
    hp: { current: 20, max: 40, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const f = makeConnCtx(room, { playerId: 'p1' });
  registerActionHandlers(f.ctx);
  return { room, caster, target, f };
}

const lastError = (f: ReturnType<typeof dmSetup>['f']) =>
  (f.selfEvents('chat:error').at(-1)?.payload as { code?: string } | undefined)?.code;

describe('кастомные зелья комнаты (конструктор)', () => {
  it('DM импортирует составное зелье: запись сохраняется и рассылается всем', () => {
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(POTION) });
    expect(room.customItems).toHaveLength(1);
    expect(room.customItems[0]).toMatchObject({ key: POTION.key, name: 'Огненный спринт', rarity: 'rare' });
    expect(room.customItems[0]!.use?.effects).toHaveLength(4);
    expect(room.customItems[0]!.use?.spellEffects).toEqual([
      { spellKey: 'XPHB:Haste', durationRounds: 10, stripOnEnd: true },
    ]);
    expect(f.emitted.some((e) => e.event === 'room:customItems')).toBe(true);
  });

  it('игрок импортировать/удалять не может; битые записи — customInvalid', () => {
    const room = makeRoom();
    const player = makeConnCtx(room, { playerId: 'p1' });
    registerCustomHandlers(player.ctx);
    player.invoke('customItem:import', { json: JSON.stringify(POTION) });
    expect(room.customItems).toHaveLength(0);

    const { f } = dmSetup();
    f.invoke('customItem:import', { json: '{не json' });
    f.invoke('customItem:import', { json: JSON.stringify({ ...POTION, use: { cost: 'bonus' } }) });
    f.invoke('customItem:import', {
      json: JSON.stringify({
        ...POTION,
        use: { cost: 'bonus', spellEffects: [{ spellKey: 'XPHB:Fireball', durationRounds: 10 }] },
      }),
    });
    f.invoke('customItem:import', {
      json: JSON.stringify({
        ...POTION,
        use: { cost: 'bonus', effects: [{ durationRounds: 600, tempHp: 5, modifiers: [{ target: 'ac', mode: 'add' }] }] },
      }),
    });
    expect(f.selfEvents('chat:error').map((e) => (e.payload as { code: string }).code)).toEqual([
      'customInvalid',
      'customInvalid',
      'customInvalid',
      'customInvalid',
    ]);
  });

  it('повторный импорт заменяет запись, remove удаляет, сохранение/загрузка сохраняют зелье', () => {
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(POTION) });
    f.invoke('customItem:import', { json: JSON.stringify({ ...POTION, name: 'Огненный спринт v2' }) });
    expect(room.customItems).toHaveLength(1);
    expect(room.customItems[0]!.name).toBe('Огненный спринт v2');

    const restored: Room = hydrateRoom(toPersistedRoom(room));
    expect(restored.customItems.map((item) => item.key)).toEqual([POTION.key]);
    expect(restored.customItems[0]!.use?.spellEffects?.[0]?.spellKey).toBe('XPHB:Haste');

    f.invoke('customItem:remove', POTION.key);
    expect(room.customItems).toHaveLength(0);
  });

  it('зелье применяет несколько эффектов, лечение и Haste; стопка списывается', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { room, caster, f } = useSetup(POTION);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:use' });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(caster.effects).toHaveLength(5);
    expect(caster.effects.map((effect) => effect.sourceKey).sort()).toEqual([
      'item-potion:p1:0',
      'item-potion:p1:1',
      'item-potion:p1:2',
      'item-potion:p1:3',
      'item-potion:p1:4',
    ]);
    expect(caster.effects.find((e) => e.abilitySet?.str === 21)).toBeTruthy();
    expect(caster.effects.find((e) => e.tempHpGranted === 5)).toBeTruthy();
    expect(caster.effects.some((e) => e.modifiers.some((m) => m.mode === 'resistance'))).toBe(true);
    expect(caster.effects.some((e) => e.modifiers.some((m) => m.target === 'extraActions'))).toBe(true);
    expect(room.resources.p1!.hp.current).toBeGreaterThan(20);
    expect(room.resources.p1!.hp.temp).toBe(5);
    expect(f.manager.abilitiesForToken(room, caster)?.str).toBe(21);
    expect(room.sheets.p1!.inventory).toEqual([{ id: 'p1', key: POTION.key, qty: 1, beltSlot: 1 }]);
  });

  it('выданное действие кастомного зелья: фиксированная СЛ, заряды и снятие эффекта', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    const { room, caster, target, f } = useSetup(POTION);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:use' });
    const actionEffect = caster.effects.find((e) => e.actions?.length)!;
    expect(actionEffect.fixedDc).toBe(13);
    expect(actionEffect.charges?.remaining).toBe(2);
    combatOf(room).turns.e1!.bonusActionUsed = false;
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: `spell:${actionEffect.id}:action`,
      targetIds: ['t2'],
    });
    expect(lastError(f)).toBeUndefined();
    expect(target.hpCurrent).toBeLessThan(100);
    expect(caster.effects.find((e) => e.id === actionEffect.id)?.charges?.remaining).toBe(1);
    rand.mockRestore();
  });

  it('инвентарь с кастомным зельем переживает нормализацию листа и загрузку комнаты', () => {
    const room = makeCombatRoom([], { p1: 'lib1' });
    room.customItems = [POTION];
    const sheet = normalizeSheet(
      {
        name: 'Иван',
        inventory: [{ id: 'p1', key: POTION.key, qty: 1 }],
      } as Partial<CharacterSheet>,
      { customItems: room.customItems }
    );
    room.sheets.p1 = sheet;
    expect(sheet.inventory?.[0]?.key).toBe(POTION.key);
    const restored = hydrateRoom(toPersistedRoom(room));
    expect(restored.sheets.p1?.inventory?.[0]?.key).toBe(POTION.key);
    expect(restored.customItems.map((item) => item.key)).toEqual([POTION.key]);
  });
});
