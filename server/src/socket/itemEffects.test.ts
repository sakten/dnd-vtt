import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet } from 'shared';
import {
  checkRollParts,
  conditionImmunities,
  ignoresDifficultTerrain,
  immuneToSpeedReduction,
  modifiedValue,
  saveRollParts,
  tokenSenses,
} from 'shared/rules';
import { actorStats } from '../room/actor';
import { makeConnCtx } from '../test/ctx';
import { makeResources, makeRoom, makeToken } from '../test/fixtures';
import { applyDamage } from './damage';
import { syncItemEffectsForItem } from './itemEffects';
import { registerSheetHandlers } from './sheet';

function setup() {
  const room = makeRoom({ controllers: { p1: 'lib1' } });
  const token = makeToken('t1', { libraryItemId: 'lib1', ac: '15' });
  room.scene.maps[0]!.tokens.push(token);
  room.sheets.p1 = normalizeSheet({ name: 'Иван', ac: '15', classes: [{ className: 'fighter', level: 5 }] });
  room.resources.p1 = makeResources();
  const f = makeConnCtx(room, { playerId: 'p1' });
  registerSheetHandlers(f.ctx);
  return { room, token, f };
}

const sheetWith = (inventory: unknown, extra: Record<string, unknown> = {}) =>
  normalizeSheet({
    name: 'Иван',
    ac: '15',
    classes: [{ className: 'fighter', level: 5 }],
    ...extra,
    inventory: inventory as never,
  });

describe('инвентарь: эффекты надетых предметов', () => {
  it('надевание даёт скрытые эффекты на токен: AC, спасброски, сопротивление, иммунитет', () => {
    const { token, f } = setup();
    f.invoke(
      'sheet:update',
      sheetWith([
        { id: 'cloak', key: 'XDMG:Cloak of Protection', equipped: true },
        { id: 'pers', key: 'XDMG:Periapt of Proof against Poison', equipped: true },
        { id: 'ring', key: 'XDMG:Ring of Fire Resistance' },
      ])
    );

    const itemEffects = token.effects.filter((effect) => effect.sourceKey?.startsWith('item:'));
    expect(itemEffects).toHaveLength(2);
    expect(itemEffects.every((effect) => effect.hidden === true)).toBe(true);
    expect(modifiedValue(15, token.effects, 'ac')).toBe(16);
    expect(saveRollParts(token.effects, 'str')).toMatchObject({ flat: 1 });
    expect(conditionImmunities(token.effects).has('poisoned')).toBe(true);
    expect(
      itemEffects.some((effect) =>
        effect.modifiers.some(
          (mod) => mod.mode === 'immunity' && mod.filter?.damageType === 'poison'
        )
      )
    ).toBe(true);
    expect(
      itemEffects.some((effect) =>
        effect.modifiers.some(
          (mod) => mod.mode === 'resistance' && mod.filter?.damageType === 'fire'
        )
      )
    ).toBe(false);
  });

  it('преимущества навыков и спасбросков от предметов', () => {
    const { token, f } = setup();
    f.invoke(
      'sheet:update',
      sheetWith([
        { id: 'boots', key: 'XDMG:Boots of Elvenkind', equipped: true },
        { id: 'eyes', key: 'XDMG:Eyes of the Eagle', equipped: true },
        { id: 'mantle', key: 'XDMG:Mantle of Spell Resistance', equipped: true },
      ])
    );

    expect(checkRollParts(token.effects, { ability: 'dex', skill: 'stealth' }).mode).toBe('a');
    expect(checkRollParts(token.effects, { ability: 'dex', skill: 'athletics' }).mode).toBeUndefined();
    expect(checkRollParts(token.effects, { ability: 'wis', skill: 'perception' }).mode).toBe('a');
    expect(saveRollParts(token.effects, 'wis', undefined, undefined, true).mode).toBe('a');
    expect(saveRollParts(token.effects, 'wis', undefined, undefined, false).mode).toBeUndefined();
  });

  it('повторное сохранение не дублирует эффекты, снятие/удаление убирает их', () => {
    const { token, f } = setup();
    const equipped = sheetWith([{ id: 'cloak', key: 'XDMG:Cloak of Protection', equipped: true }]);
    f.invoke('sheet:update', equipped);
    f.invoke('sheet:update', equipped);
    expect(token.effects.filter((effect) => effect.sourceKey?.startsWith('item:'))).toHaveLength(1);

    const before = f.emitted.length;
    f.invoke('sheet:update', sheetWith([{ id: 'cloak', key: 'XDMG:Cloak of Protection' }]));
    expect(token.effects.some((effect) => effect.sourceKey?.startsWith('item:'))).toBe(false);
    expect(f.emitted.length).toBeGreaterThan(before);
  });

  it('предметы меняют эффективные характеристики, спасброски, HP max (текущие HP не трогаем) и чувства', () => {
    const { room, token, f } = setup();
    room.resources.p1 = makeResources({
      hp: { current: 12, max: 12, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    f.invoke(
      'sheet:update',
      sheetWith(
        [
          { id: 'g', key: 'XDMG:Gauntlets of Ogre Power', equipped: true },
          { id: 'b', key: 'XDMG:Belt of Hill Giant Strength', equipped: true },
          { id: 'h', key: 'XDMG:Headband of Intellect', equipped: true },
          { id: 'a', key: 'XDMG:Amulet of Health', equipped: true },
          { id: 'n', key: 'XDMG:Goggles of Night', equipped: true },
        ],
        {
          abilities: { str: 8, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
          proficiencyBonus: '3',
          saves: { con: true },
          senses: [{ type: 'darkvision', range: 60 }],
        }
      )
    );

    const stats = actorStats(room, token);
    expect(stats.abilities).toMatchObject({ str: 21, con: 19, int: 19, dex: 10 });
    expect(stats.saves?.con).toBe(7); // +4 (Тел 19) + 3 (владение)
    expect(room.resources.p1!.hp.max).toBeGreaterThan(12);
    expect(room.resources.p1!.hp.current).toBe(12);
    expect(tokenSenses({ senses: stats.senses, effects: token.effects })).toEqual([
      { type: 'darkvision', range: 120 },
    ]);

    f.invoke(
      'sheet:update',
      sheetWith([], { abilities: { str: 8, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } })
    );
    expect(actorStats(room, token).abilities?.str).toBe(8);
  });

  it('привязка/отвязка токена персонажа синхронизирует и снимает эффекты предметов', () => {
    const room = makeRoom();
    const t1 = makeToken('t1', { libraryItemId: 'lib1' });
    const t2 = makeToken('t2', { libraryItemId: 'lib1' });
    room.scene.maps[0]!.tokens = [t1, t2];
    const f = makeConnCtx(room, { dm: true });
    const inventory = [{ id: 'ring', key: 'XDMG:Ring of Protection', equipped: true }];

    syncItemEffectsForItem(f.ctx, room, 'lib1', inventory);
    for (const token of [t1, t2]) {
      expect(token.effects.filter((effect) => effect.sourceKey?.startsWith('item:'))).toHaveLength(1);
    }

    syncItemEffectsForItem(f.ctx, room, 'lib1', undefined);
    for (const token of [t1, t2]) {
      expect(token.effects.some((effect) => effect.sourceKey?.startsWith('item:'))).toBe(false);
    }
  });

  it('Кольцо тепла снижает урон холодом на 2d8 без зарядов, пока надето', () => {
    const { room, token, f } = setup();
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    f.invoke('sheet:update', sheetWith([{ id: 'warm', key: 'XDMG:Ring of Warmth', equipped: true }]));
    const warm = token.effects.find((effect) => effect.sourceKey === 'item:warm#0');
    expect(warm?.triggers?.[0]).toEqual({
      on: 'damaged',
      reduce: { dice: '2d8', types: ['cold'] },
    });
    expect(warm?.charges).toBeUndefined();

    vi.spyOn(Math, 'random').mockReturnValue(0.5); // 2d8 = 5 + 5 = 10
    applyDamage(f.ctx, { target: token, mapId: 'm1', amount: 20, damageType: 'cold' });
    expect(room.resources.p1!.hp.current).toBe(20); // 20 − 10
    // Урон другого типа не снижается.
    applyDamage(f.ctx, { target: token, mapId: 'm1', amount: 20, damageType: 'fire' });
    expect(room.resources.p1!.hp.current).toBe(0);
    vi.restoreAllMocks();
  });

  it('Кольцо свободы действий даёт иммунитет к Paralyzed/Restrained и защиту от замедления', () => {
    const { token, f } = setup();
    f.invoke('sheet:update', sheetWith([{ id: 'free', key: 'XDMG:Ring of Free Action', equipped: true }]));
    expect(conditionImmunities(token.effects).has('paralyzed')).toBe(true);
    expect(conditionImmunities(token.effects).has('restrained')).toBe(true);
    expect(immuneToSpeedReduction(token.effects)).toBe(true);
    expect(ignoresDifficultTerrain(token.effects)).toBe(true);
  });
});
