import { describe, expect, it } from 'vitest';
import { normalizeSheet } from 'shared';
import { modifiedValue } from 'shared/rules';
import { actorStats } from '../room/actor';
import { hydrateRoom } from '../roomNormalize';
import { toPersistedRoom } from '../room/state';
import { makeConnCtx } from '../test/ctx';
import { makeRoom, makeToken } from '../test/fixtures';
import { registerCustomHandlers } from './custom';
import { spellStatsFor } from './spellStats';
import { registerTokenHandlers } from './token';

const monster = (extra: Record<string, unknown> = {}) =>
  makeToken('t1', {
    libraryItemId: 'lib1',
    ac: '15',
    hpMax: '30',
    hpCurrent: 30,
    statblock: {
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      spellcasting: { ability: 'int' },
    },
    ...extra,
  });

function setup(token = monster()) {
  const room = makeRoom();
  room.scene.maps[0]!.tokens.push(token);
  const f = makeConnCtx(room, { dm: true });
  registerTokenHandlers(f.ctx);
  return { room, token, f };
}

describe('инвентарь монстра: выдача предметов DM', () => {
  it('DM выдаёт предметы: инвентарь нормализуется, надетые эффекты и +AC применяются к токену', () => {
    const { token, f } = setup();
    f.invoke('token:inventory', {
      mapId: 'm1',
      id: 't1',
      inventory: [
        { id: 'cloak', key: 'XDMG:Cloak of Protection', equipped: true },
        { id: 'ring', key: 'XDMG:Cloak of Protection' },
        { id: 'bad', key: 'XDMG:No Such Item' },
      ],
    });

    expect(token.inventory).toEqual([
      { id: 'cloak', key: 'XDMG:Cloak of Protection', equipped: true },
      { id: 'ring', key: 'XDMG:Cloak of Protection' },
    ]);
    const itemEffects = token.effects.filter((effect) => effect.sourceKey?.startsWith('item:'));
    expect(itemEffects).toHaveLength(1);
    expect(itemEffects[0]?.hidden).toBe(true);
    expect(modifiedValue(15, token.effects, 'ac')).toBe(16);
    expect(f.emitted.some((event) => event.event === 'token:update')).toBe(true);
  });

  it('abilitySet/abilityBonus надетых предметов применяется к статблоку монстра и заклинательным статам', () => {
    const { room, token, f } = setup();
    f.invoke('token:inventory', {
      mapId: 'm1',
      id: 't1',
      inventory: [
        { id: 'stone', key: 'XDMG:Ioun Stone, Strength', equipped: true },
        { id: 'head', key: 'XDMG:Headband of Intellect', equipped: true },
        { id: 'belt', key: 'XDMG:Belt of Hill Giant Strength' },
      ],
    });
    expect(actorStats(room, token).abilities).toMatchObject({ str: 12, int: 19 });
    expect(spellStatsFor(room, token)).toMatchObject({ ability: 'int', mod: 4, dc: 12, attack: 4 });
  });

  it('паспорт armor монстру AC не пересчитывает — работает только модификатор +AC; кастомы переживают загрузку', () => {
    const { room, token, f } = setup();
    const dm = makeConnCtx(room, { dm: true });
    registerCustomHandlers(dm.ctx);
    dm.invoke('customItem:import', {
      json: JSON.stringify({
        key: 'CUSTOM:Панцирь',
        name: 'Панцирь',
        source: 'CUSTOM',
        rarity: 'rare',
        slot: 'armor',
        description: '',
        armor: { category: 'heavy', baseAc: 18 },
        mechanics: {},
      }),
    });
    dm.invoke('customItem:import', {
      json: JSON.stringify({
        key: 'CUSTOM:Плащ',
        name: 'Плащ',
        source: 'CUSTOM',
        rarity: 'rare',
        slot: 'cloak',
        description: '',
        mechanics: { effects: [{ modifiers: [{ target: 'ac', mode: 'add', value: 1 }] }] },
      }),
    });
    f.invoke('token:inventory', {
      mapId: 'm1',
      id: 't1',
      inventory: [
        { id: 'armor', key: 'CUSTOM:Панцирь', equipped: true },
        { id: 'cloak', key: 'CUSTOM:Плащ', equipped: true },
      ],
    });
    expect(token.inventory).toHaveLength(2);
    expect(modifiedValue(actorStats(room, token).ac, token.effects, 'ac')).toBe(16); // 15 + 1, baseAc 18 не применяется

    const restored = hydrateRoom(toPersistedRoom(room));
    expect(restored.customItems.map((item) => item.key)).toEqual(['CUSTOM:Панцирь', 'CUSTOM:Плащ']);
    expect(restored.scene.maps[0]!.tokens[0]!.inventory).toEqual(token.inventory);
  });

  it('снятие/удаление предмета убирает скрытые эффекты, пустой инвентарь очищается', () => {
    const { token, f } = setup();
    f.invoke('token:inventory', {
      mapId: 'm1',
      id: 't1',
      inventory: [{ id: 'cloak', key: 'XDMG:Cloak of Protection', equipped: true }],
    });
    expect(token.effects.some((effect) => effect.sourceKey?.startsWith('item:'))).toBe(true);

    f.invoke('token:inventory', {
      mapId: 'm1',
      id: 't1',
      inventory: [{ id: 'cloak', key: 'XDMG:Cloak of Protection' }],
    });
    expect(token.effects.some((effect) => effect.sourceKey?.startsWith('item:'))).toBe(false);
    expect(modifiedValue(15, token.effects, 'ac')).toBe(15);

    f.invoke('token:inventory', { mapId: 'm1', id: 't1', inventory: [] });
    expect(token.inventory).toBeUndefined();
  });

  it('только DM и только не-персонаж: игрок и токен персонажа отклоняются', () => {
    const { room, token, f } = setup();
    const player = makeConnCtx(room, { playerId: 'p1' });
    registerTokenHandlers(player.ctx);
    player.invoke('token:inventory', {
      mapId: 'm1',
      id: 't1',
      inventory: [{ id: 'cloak', key: 'XDMG:Cloak of Protection', equipped: true }],
    });
    expect(token.inventory).toBeUndefined();

    const character = makeToken('t2', { libraryItemId: 'lib1', ac: '16', hpMax: '20', hpCurrent: 20 });
    room.scene.maps[0]!.tokens.push(character);
    room.controllers.p1 = 'lib1';
    room.sheets.p1 = normalizeSheet({ name: 'Иван', classes: [], abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } });
    f.invoke('token:inventory', {
      mapId: 'm1',
      id: 't2',
      inventory: [{ id: 'cloak', key: 'XDMG:Cloak of Protection', equipped: true }],
    });
    expect(character.inventory).toBeUndefined();
    const error = f.selfEvents('chat:error').at(-1)?.payload as { code?: string } | undefined;
    expect(error?.code).toBe('badRequest');
  });
});
