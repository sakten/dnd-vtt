import { describe, expect, it } from 'vitest';
import { emptyCombatState } from './domain/combat';
import { DEFAULT_SPEED } from './domain/core';
import { DEFAULT_GRID, defaultFog } from './domain/scene';
import type { ItemDef } from './domain/items';
import { isRecord, normalizeLibraryItem, normalizeMapInfo, normalizeMapLights, normalizeScene, normalizeToken, normalizeWalls } from './normalize';

describe('isRecord', () => {
  it('отсекает null, массивы и примитивы', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord('x')).toBe(false);
  });
});

describe('normalizeWalls: дверные настройки', () => {
  it('у дверей сохраняет dmOnly/pickDc, у стен и окон — вырезает', () => {
    const [door, wall, window] = normalizeWalls([
      { id: 'd1', kind: 'door', x1: 0, y1: 0, x2: 50, y2: 0, dmOnly: true, pickDc: 17, open: true },
      { id: 'w1', kind: 'wall', x1: 0, y1: 0, x2: 50, y2: 0, dmOnly: true, pickDc: 15 },
      { id: 'o1', kind: 'window', x1: 0, y1: 0, x2: 50, y2: 0, pickDc: 15 },
    ]);

    expect(door).toMatchObject({ kind: 'door', open: true, dmOnly: true, pickDc: 17 });
    expect(wall!.dmOnly).toBeUndefined();
    expect(wall!.pickDc).toBeUndefined();
    expect(window!.pickDc).toBeUndefined();
  });

  it('pickDc: нет/0/мусор не сохраняются, вырезаются границы', () => {
    const walls = normalizeWalls([
      { id: 'd1', kind: 'door', x1: 0, y1: 0, x2: 50, y2: 0, pickDc: 0 },
      { id: 'd2', kind: 'door', x1: 0, y1: 0, x2: 50, y2: 0, pickDc: 99 },
      { id: 'd3', kind: 'door', x1: 0, y1: 0, x2: 50, y2: 0, pickDc: Number.NaN },
    ]);
    expect(walls[0]!.pickDc).toBeUndefined();
    expect(walls[1]!.pickDc).toBe(40);
    expect(walls[2]!.pickDc).toBeUndefined();
  });
});

describe('normalizeMapLights: источники света карты', () => {
  it('оставляет валидные, чистит мусор и нормализует цвет/радиусы', () => {
    const lights = normalizeMapLights([
      { id: 'l1', x: 25, y: 75, bright: 20, dim: 20, color: '#FFAA00' },
      { id: 'l2', x: 0, y: 0, bright: -5, dim: 0 },
      { id: '', x: 0, y: 0, bright: 10, dim: 10 },
      { id: 'l3', x: 'x', y: 0, bright: 10, dim: 10 },
      { id: 'l4', x: 0, y: 0, bright: 999, dim: 999, color: 'red' },
    ]);
    expect(lights).toEqual([
      { id: 'l1', x: 25, y: 75, bright: 20, dim: 20, color: '#ffaa00' },
      { id: 'l4', x: 0, y: 0, bright: 120, dim: 120 },
    ]);
  });
});

describe('normalizeToken', () => {
  it('добирает дефолты и выводит hpCurrent из hpMax', () => {
    const token = normalizeToken({ id: 't1', ac: '10', hpMax: '17' });
    expect(token.id).toBe('t1');
    expect(token.hpCurrent).toBe(17);
    expect(token.speed).toBe(DEFAULT_SPEED);
    expect(token.faction).toBe('neutral');
    expect(token.conditions).toEqual([]);
  });

  it('сохраняет неизвестные поля (совместимость формата)', () => {
    const token = normalizeToken({ id: 't1', futureField: 'x' });
    expect((token as unknown as { futureField?: string }).futureField).toBe('x');
  });

  it('инвентарь токена нормализуется с кастомными предметами комнаты', () => {
    const custom: ItemDef = {
      key: 'CUSTOM:Кольцо',
      name: 'Кольцо',
      source: 'CUSTOM',
      rarity: 'rare',
      slot: 'ring',
      description: '',
      mechanics: {},
    };
    const token = normalizeToken(
      {
        id: 't1',
        inventory: [
          { id: 'a', key: 'XDMG:Cloak of Protection', equipped: true },
          { id: 'b', key: 'CUSTOM:Кольцо', equipped: true },
          { id: 'c', key: 'NOPE' },
        ],
      },
      { customItems: [custom] }
    );
    expect(token.inventory).toEqual([
      { id: 'a', key: 'XDMG:Cloak of Protection', equipped: true },
      { id: 'b', key: 'CUSTOM:Кольцо', equipped: true },
    ]);
    expect(normalizeToken({ id: 't2', inventory: [] }).inventory).toBeUndefined();
  });
});

describe('normalizeLibraryItem', () => {
  it('imageUrl и имя до 60 символов', () => {
    const item = normalizeLibraryItem({ id: 'l1', name: 'x'.repeat(80), imageUrl: '/uploads/g.png' });
    expect(item.imageUrl).toBe('/uploads/g.png');
    expect(item.name).toHaveLength(60);
  });

  it('createdBy сохраняется, не-строка — пусто', () => {
    expect(normalizeLibraryItem({ id: 'l1', createdBy: 'p1' }).createdBy).toBe('p1');
    expect(normalizeLibraryItem({ id: 'l2', createdBy: 42 }).createdBy).toBe('');
  });

  it('состояния шаблона нормализуются; пустой список не хранится', () => {
    const item = normalizeLibraryItem({
      id: 'l1',
      conditions: [
        { key: 'hidden', name: 'Скрытый', rounds: null },
        { key: 'stunned', name: 'Ошеломлён', rounds: 3 },
      ],
    });
    expect(item.conditions).toEqual([
      { key: 'hidden', name: 'Скрытый', rounds: null },
      { key: 'stunned', name: 'Ошеломлён', rounds: 3 },
    ]);
    expect(normalizeLibraryItem({ id: 'l2', conditions: [] }).conditions).toBeUndefined();
  });
});

describe('normalizeMapInfo', () => {
  it('добирает туман/бой/токены из грида', () => {
    const map = normalizeMapInfo({ id: 'm1' }, DEFAULT_GRID);
    expect(map.fog).toEqual(defaultFog(DEFAULT_GRID));
    expect(map.combat).toEqual(emptyCombatState());
    expect(map.tokens).toEqual([]);
    expect(map.deployment).toEqual({ enabled: false, areas: [] });
  });
});

describe('normalizeScene', () => {
  it('не-массив maps становится пустой сценой с дефолтным гридом', () => {
    const scene = normalizeScene({ activeMapId: null });
    expect(scene.maps).toEqual([]);
    expect(scene.grid).toEqual(DEFAULT_GRID);
  });

  it('нормализует карты и токены', () => {
    const scene = normalizeScene({
      maps: [{ id: 'm1', tokens: [{ id: 't1', ac: '10', hpMax: '5' }] }],
      activeMapId: 'm1',
      grid: DEFAULT_GRID,
    });
    expect(scene.maps[0]!.tokens[0]!.hpCurrent).toBe(5);
    expect(scene.maps[0]!.fog).toEqual(defaultFog(DEFAULT_GRID));
  });
});
