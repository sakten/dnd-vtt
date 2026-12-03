import { describe, expect, it } from 'vitest';
import { registerLibraryHandlers } from '../library';
import { registerTokenHandlers } from '../token';
import { actorStats } from '../../room/actor';
import { makeCombatRoom as makeRoom, makeResources } from '../../test/fixtures';
import { makeConnCtx as makeCtx } from '../../test/ctx';
import { casterSheet } from '../../test/handlers';

describe('библиотека и статблок', () => {
  it('статблок из библиотеки переезжает на выставленный токен', () => {
    const room = makeRoom([], {});
    const f = makeCtx(room, { dm: true });
    registerLibraryHandlers(f.ctx);
    registerTokenHandlers(f.ctx);
    f.invoke('library:add', {
      name: 'Гоблин',
      description: '',
      imageUrl: '',
      cells: 1,
      round: false,
      initiativeBonus: '',
      isPlayerToken: false,
      owner: '',
      attacks: [],
      ac: '12',
      hpMax: '7',
      showStats: false,
      canInteract: false,
      damageDefenses: [],
      statblock: { abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 }, multiattack: 2 },
    });
    const item = room.library[0]!;
    expect(item.statblock?.multiattack).toBe(2);

    f.invoke('token:create', { mapId: 'm1', libraryItemId: item.id, x: 100, y: 100 });
    expect(room.scene.maps[0]!.tokens[0]!.statblock?.multiattack).toBe(2);
    expect(room.scene.maps[0]!.tokens[0]!.hpCurrent).toBe(7); // полное HP при выставлении
  });

  it('выставленный DM монстр враждебен по умолчанию, персонаж — союзник', () => {
    const room = makeRoom([], {});
    const f = makeCtx(room, { dm: true });
    registerLibraryHandlers(f.ctx);
    registerTokenHandlers(f.ctx);
    const base = {
      description: '',
      imageUrl: '',
      cells: 1,
      round: false,
      initiativeBonus: '',
      owner: '',
      attacks: [],
      ac: '12',
      hpMax: '7',
      showStats: false,
      canInteract: false,
      damageDefenses: [],
    };
    f.invoke('library:add', { ...base, name: 'Гоблин', isPlayerToken: false });
    f.invoke('library:add', { ...base, name: 'Герой', isPlayerToken: true });
    const [monster, hero] = room.library;

    f.invoke('token:create', { mapId: 'm1', libraryItemId: monster!.id, x: 100, y: 100 });
    f.invoke('token:create', { mapId: 'm1', libraryItemId: hero!.id, x: 200, y: 100 });

    const [monsterToken, heroToken] = room.scene.maps[0]!.tokens;
    expect(monsterToken!.faction).toBe('enemy');
    expect(heroToken!.faction).toBe('ally');
  });

  it('игрок не патчит DM-поля предмета библиотеки', () => {
    const room = makeRoom([], {});
    const dm = makeCtx(room, { dm: true });
    registerLibraryHandlers(dm.ctx);
    dm.invoke('library:add', {
      name: 'Гоблин',
      description: '',
      imageUrl: '',
      cells: 1,
      round: false,
      initiativeBonus: '',
      isPlayerToken: false,
      owner: '',
      attacks: [],
      ac: '12',
      hpMax: '7',
      showStats: false,
      canInteract: false,
      damageDefenses: [],
    });
    const item = room.library[0]!;

    const player = makeCtx(room, { playerId: 'p1' });
    registerLibraryHandlers(player.ctx);
    player.invoke('library:patch', {
      id: item.id,
      patch: {
        name: 'Новый гоблин',
        owner: 'p1',
        isPlayerToken: true,
        showStats: true,
        canInteract: true,
        statblock: { abilities: { str: 20, dex: 20, con: 20, int: 20, wis: 20, cha: 20 } },
      },
    });

    expect(item.name).toBe('Новый гоблин');
    expect(item.owner).toBe('');
    expect(item.isPlayerToken).toBe(false);
    expect(item.showStats).toBe(false);
    expect(item.canInteract).toBe(false);
    expect(item.statblock).toBeUndefined();
  });

  it('DM патчит DM-поля предмета библиотеки', () => {
    const room = makeRoom([], {});
    const dm = makeCtx(room, { dm: true });
    registerLibraryHandlers(dm.ctx);
    dm.invoke('library:add', {
      name: 'Гоблин',
      description: '',
      imageUrl: '',
      cells: 1,
      round: false,
      initiativeBonus: '',
      isPlayerToken: false,
      owner: '',
      attacks: [],
      ac: '12',
      hpMax: '7',
      showStats: false,
      canInteract: false,
      damageDefenses: [],
    });
    const item = room.library[0]!;

    dm.invoke('library:patch', {
      id: item.id,
      patch: {
        owner: 'p1',
        isPlayerToken: true,
        showStats: true,
        canInteract: true,
        statblock: { abilities: { str: 20, dex: 20, con: 20, int: 20, wis: 20, cha: 20 } },
      },
    });

    expect(item.owner).toBe('p1');
    expect(item.isPlayerToken).toBe(true);
    expect(item.showStats).toBe(true);
    expect(item.canInteract).toBe(true);
    expect(item.statblock?.abilities.str).toBe(20);
  });

  it('игрок сам помечает созданный им предмет токеном игрока', () => {
    const room = makeRoom([], {});
    const player = makeCtx(room, { playerId: 'p1' });
    registerLibraryHandlers(player.ctx);
    player.invoke('library:add', {
      name: 'Мой герой',
      description: '',
      imageUrl: '/uploads/hero.png',
      cells: 1,
      round: false,
      initiativeBonus: '',
      isPlayerToken: false,
      owner: '',
      attacks: [],
      ac: '',
      hpMax: '',
      showStats: false,
      canInteract: false,
      damageDefenses: [],
    });
    const item = room.library[0]!;
    expect(item.createdBy).toBe('p1');

    player.invoke('library:patch', {
      id: item.id,
      patch: { isPlayerToken: true, owner: 'p1', showStats: true },
    });

    expect(item.isPlayerToken).toBe(true);
    expect(item.owner).toBe('');
    expect(item.showStats).toBe(false);
  });

  it('игрок не помечает чужой предмет библиотеки токеном игрока', () => {
    const room = makeRoom([], {});
    const author = makeCtx(room, { playerId: 'p1' });
    const other = makeCtx(room, { playerId: 'p2' });
    registerLibraryHandlers(author.ctx);
    registerLibraryHandlers(other.ctx);
    author.invoke('library:add', {
      name: 'Герой',
      description: '',
      imageUrl: '',
      cells: 1,
      round: false,
      initiativeBonus: '',
      isPlayerToken: false,
      owner: '',
      attacks: [],
      ac: '',
      hpMax: '',
      showStats: false,
      canInteract: false,
      damageDefenses: [],
    });
    const item = room.library[0]!;

    other.invoke('library:patch', { id: item.id, patch: { isPlayerToken: true } });

    expect(item.isPlayerToken).toBe(false);
  });

  it('старый предмет без автора игрок может пометить, если тот свободен', () => {
    const room = makeRoom([], {});
    const dm = makeCtx(room, { dm: true });
    const player = makeCtx(room, { playerId: 'p1' });
    registerLibraryHandlers(dm.ctx);
    registerLibraryHandlers(player.ctx);
    dm.invoke('library:add', {
      name: 'Старый герой',
      description: '',
      imageUrl: '/uploads/hero.png',
      cells: 1,
      round: false,
      initiativeBonus: '',
      isPlayerToken: false,
      owner: '',
      attacks: [],
      ac: '',
      hpMax: '',
      showStats: false,
      canInteract: false,
      damageDefenses: [],
    });
    const item = room.library[0]!;
    delete item.createdBy;

    player.invoke('library:patch', { id: item.id, patch: { isPlayerToken: true } });

    expect(item.isPlayerToken).toBe(true);
    expect(item.createdBy).toBe('p1');
  });

  it('старый предмет без автора, уже выставленный на карту, игрок не помечает', () => {
    const room = makeRoom([], {});
    const dm = makeCtx(room, { dm: true });
    const player = makeCtx(room, { playerId: 'p1' });
    registerLibraryHandlers(dm.ctx);
    registerLibraryHandlers(player.ctx);
    registerTokenHandlers(dm.ctx);
    dm.invoke('library:add', {
      name: 'Старый монстр',
      description: '',
      imageUrl: '',
      cells: 1,
      round: false,
      initiativeBonus: '',
      isPlayerToken: false,
      owner: '',
      attacks: [],
      ac: '',
      hpMax: '',
      showStats: false,
      canInteract: false,
      damageDefenses: [],
    });
    const item = room.library[0]!;
    delete item.createdBy;
    dm.invoke('token:create', { mapId: 'm1', libraryItemId: item.id, x: 100, y: 100 });

    player.invoke('library:patch', { id: item.id, patch: { isPlayerToken: true } });

    expect(item.isPlayerToken).toBe(false);
  });

  it('токен персонажа получает HP из ресурсов игрока', () => {
    const room = makeRoom([], {});
    const f = makeCtx(room, { dm: true });
    registerLibraryHandlers(f.ctx);
    registerTokenHandlers(f.ctx);
    f.invoke('library:add', {
      name: 'Конан',
      description: '',
      imageUrl: '',
      cells: 1,
      round: false,
      initiativeBonus: '',
      isPlayerToken: true,
      owner: '',
      attacks: [],
      ac: '',
      hpMax: '',
      showStats: false,
      canInteract: false,
      damageDefenses: [],
    });
    const item = room.library[0]!;
    room.controllers.p1 = item.id;
    room.resources.p1 = makeResources({ hp: { current: 12, max: 20, temp: 2, deathSuccesses: 0, deathFailures: 0 } });
    room.sheets.p1 = { ...casterSheet(), name: 'Конан', ac: '', hpMax: '' };

    const player = makeCtx(room, { playerId: 'p1' });
    registerTokenHandlers(player.ctx);
    player.invoke('token:create', { mapId: 'm1', libraryItemId: item.id, x: 100, y: 100 });

    const token = room.scene.maps[0]!.tokens[0]!;
    expect(token.hpMax).toBe(''); // у персонажа статы не хранятся в токене
    expect(token.hpCurrent).toBe(0);
    const stats = actorStats(room, token);
    expect(stats.hp).toEqual({ max: 20, current: 12, temp: 2 });
    expect(stats.name).toBe('Конан');
  });
});
