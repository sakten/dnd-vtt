import { describe, expect, it } from 'vitest';
import type { ZoneInstance } from '../domain/automation';
import type { LightArea, Wall } from '../domain/scene';
import type { Sense } from '../domain/sense';
import type { Token } from '../domain/token';
import { cellCenter } from './areas';
import { canSee, enterableCell, visionRadiiCells, visionViewers, visibleCells } from './vision';

const VISION_BASE = {
  width: 250,
  height: 150,
  cellSize: 50,
  offsetX: 0,
  offsetY: 0,
  walls: [] as Wall[],
  darkness: false,
  areas: [] as LightArea[],
  zones: [] as ZoneInstance[],
};

const viewer = (x: number, y: number, senses: Sense[] = []) => ({ x, y, senses });

function wall(x1: number, y1: number, x2: number, y2: number, kind: Wall['kind'] = 'wall', open = false): Wall {
  return { id: `w-${x1}-${y1}-${x2}-${y2}`, kind, x1, y1, x2, y2, ...(open ? { open: true } : {}) };
}

const area = (kind: LightArea['kind'], x: number, y: number, w: number, h: number): LightArea[] => [
  { id: `a-${kind}`, kind, x, y, w, h },
];

describe('parity: visibleCells и canSee', () => {
  it('клетки вуали совпадают с точечной проверкой canSee', () => {
    const senses: Sense[] = [{ type: 'darkvision', range: 60 }];
    const walls = [wall(100, 0, 100, 100), wall(0, 50, 50, 50, 'door')];
    const areas = area('darkness', 100, 50, 100, 100);
    const viewers = [viewer(75, 25, senses)];
    const cells = visibleCells({ ...VISION_BASE, walls, darkness: true, areas, viewers })!;
    const ctx = { walls, darkness: true, cellSize: 50, offsetX: 0, offsetY: 0, areas };
    const grid = { size: 50, offsetX: 0, offsetY: 0 };
    for (let cx = 0; cx < 5; cx++) {
      for (let cy = 0; cy < 3; cy++) {
        const expected = canSee({ x: 75, y: 25 }, cellCenter(cx, cy, grid), senses, ctx);
        expect(cells.has(`${cx},${cy}`), `клетка ${cx},${cy}`).toBe(expected);
      }
    }
  });

  it('опция «Видимость в мгле»: ромб вуали совпадает с canSee(... { fogSight })', () => {
    const areas = area('obscured', 0, 0, 250, 150);
    const viewers = [viewer(125, 75)];
    const cells = visibleCells({ ...VISION_BASE, areas, viewers, fogSight: 1 })!;
    const ctx = { walls: [], darkness: false, cellSize: 50, offsetX: 0, offsetY: 0, areas };
    const grid = { size: 50, offsetX: 0, offsetY: 0 };
    for (let cx = 0; cx < 5; cx++) {
      for (let cy = 0; cy < 3; cy++) {
        const expected = canSee({ x: 125, y: 75 }, cellCenter(cx, cy, grid), undefined, ctx, { fogSight: 1 });
        expect(cells.has(`${cx},${cy}`), `клетка ${cx},${cy}`).toBe(expected);
      }
    }
  });

  it('Wall of Light: вуаль совпадает с canSee (стена видна целиком, сквозь — нет)', () => {
    const zone: ZoneInstance = {
      id: 'z1',
      name: 'Wall of Light',
      sourceKey: 'XGE:Wall of Light',
      sourceId: 'c1',
      origin: { x: 75, y: 75 },
      direction: { x: 175, y: 75 },
      area: { shape: 'line', size: 60, width: 5 },
      duration: { type: 'concentration' },
      flags: { blocksLineOfSight: true },
      light: { bright: 120, dim: 120 },
    };
    const viewers = [viewer(75, 125)];
    const cells = visibleCells({ ...VISION_BASE, zones: [zone], viewers })!;
    const ctx = { walls: [], darkness: false, cellSize: 50, offsetX: 0, offsetY: 0, zones: [zone] };
    const grid = { size: 50, offsetX: 0, offsetY: 0 };
    for (let cx = 0; cx < 5; cx++) {
      for (let cy = 0; cy < 3; cy++) {
        const expected = canSee({ x: 75, y: 125 }, cellCenter(cx, cy, grid), undefined, ctx);
        expect(cells.has(`${cx},${cy}`), `клетка ${cx},${cy}`).toBe(expected);
      }
    }
  });
});

describe('visionRadiiCells', () => {
  it('вне темноты — без ограничения', () => {
    expect(visionRadiiCells(false, [])).toEqual([null]);
    expect(visionRadiiCells(false, [{ type: 'darkvision', range: 60 }])).toEqual([null]);
  });

  it('в темноте — по типам восприятия, без них 1 клетка', () => {
    expect(visionRadiiCells(true, [])).toEqual([1]);
    expect(visionRadiiCells(true, [{ type: 'darkvision', range: 60 }])).toEqual([12]);
    const multi: Sense[] = [
      { type: 'darkvision', range: 60 },
      { type: 'blindsight', range: 10 },
    ];
    expect(visionRadiiCells(true, multi)).toEqual([12, 2]);
  });

  it('магическая тьма не пропускает тёмное зрение, мгла — только слепое', () => {
    const senses: Sense[] = [
      { type: 'darkvision', range: 60 },
      { type: 'devilsight', range: 60 },
      { type: 'blindsight', range: 60 },
    ];
    expect(visionRadiiCells(false, senses, 'magical')).toEqual([12, 12]);
    expect(visionRadiiCells(false, senses, 'obscured')).toEqual([12]);
    expect(visionRadiiCells(false, senses, 'darkness')).toEqual([12, 12, 12]);
    expect(visionRadiiCells(false, [], 'magical')).toEqual([0]);
    expect(visionRadiiCells(false, [{ type: 'darkvision', range: 60 }], 'obscured')).toEqual([0]);
    expect(visionRadiiCells(true, [], null)).toEqual([1]);
  });
});

describe('visionViewers', () => {
  const ownOne = (t: Token) => t.name === 'Свой';
  const tokens = [
    { x: 25, y: 25, name: 'Свой', isPlayerToken: true, senses: [{ type: 'darkvision', range: 60 }] },
    { x: 225, y: 25, name: 'Чужой', isPlayerToken: true, senses: [{ type: 'blindsight', range: 30 }] },
  ] as Token[];

  it('объединение — все токены игроков, свои — только контролируемые', () => {
    expect(visionViewers(tokens, true, ownOne)).toEqual([
      { x: 25, y: 25, senses: [{ type: 'darkvision', range: 60 }] },
      { x: 225, y: 25, senses: [{ type: 'blindsight', range: 30 }] },
    ]);
    expect(visionViewers(tokens, false, ownOne)).toEqual([
      { x: 25, y: 25, senses: [{ type: 'darkvision', range: 60 }] },
    ]);
  });

  it('без своих токенов — откат к объединению', () => {
    expect(visionViewers(tokens, false, () => false)).toHaveLength(2);
  });

  it('крупный токен передаёт размер для зрения от края', () => {
    const big = { ...tokens[0]!, cells: 2 } as Token;
    expect(visionViewers([big], true, ownOne)[0]).toMatchObject({ sizeCells: 2 });
  });

  it('Find Familiar: обзор через фамильяра добавляется к своему', () => {
    const familiar = {
      id: 'fam',
      x: 425,
      y: 425,
      name: 'Owl',
      isPlayerToken: false,
      senses: [{ type: 'darkvision', range: 120 }],
      effects: [],
    } as unknown as Token;
    const caster = {
      ...tokens[0]!,
      effects: [
        {
          id: 'e1',
          name: 'Чувства фамильяра',
          duration: { type: 'endOfTurn', of: 'source' },
          modifiers: [],
          viewFrom: 'fam',
        },
      ],
    } as Token;
    expect(visionViewers([caster, tokens[1]!, familiar], false, ownOne)).toEqual([
      { x: 25, y: 25, senses: [{ type: 'darkvision', range: 60 }] },
      { x: 425, y: 425, senses: [{ type: 'darkvision', range: 120 }] },
    ]);
  });
});

describe('visibleCells', () => {
  it('без зрителей — null (затемнения нет)', () => {
    expect(visibleCells({ ...VISION_BASE, viewers: [] })).toBeNull();
  });

  it('открытая карта без ограничения видна целиком', () => {
    const cells = visibleCells({ ...VISION_BASE, viewers: [viewer(25, 75)] });
    expect(cells?.size).toBe(15);
  });

  it('стена блокирует клетки за собой', () => {
    const cells = visibleCells({
      ...VISION_BASE,
      walls: [wall(100, 0, 100, 150)],
      viewers: [viewer(25, 75)],
    });
    expect(cells?.has('0,1')).toBe(true);
    expect(cells?.has('1,1')).toBe(true);
    expect(cells?.has('2,1')).toBe(false);
  });

  it('закрытая дверь блокирует обзор, открытая — нет; окно не блокирует', () => {
    const closed = visibleCells({
      ...VISION_BASE,
      walls: [wall(100, 0, 100, 150, 'door')],
      viewers: [viewer(25, 75)],
    });
    expect(closed?.has('4,1')).toBe(false);
    const open = visibleCells({
      ...VISION_BASE,
      walls: [wall(100, 0, 100, 150, 'door', true)],
      viewers: [viewer(25, 75)],
    });
    expect(open?.has('4,1')).toBe(true);
    const asWindow = visibleCells({
      ...VISION_BASE,
      walls: [wall(100, 0, 100, 150, 'window')],
      viewers: [viewer(25, 75)],
    });
    expect(asWindow?.has('4,1')).toBe(true);
  });

  it('в темноте без сенсов — 1 клетка вокруг (3×3)', () => {
    const cells = visibleCells({ ...VISION_BASE, darkness: true, viewers: [viewer(125, 75)] });
    expect(cells?.size).toBe(9);
    expect(cells?.has('2,1')).toBe(true);
    expect(cells?.has('3,2')).toBe(true);
    expect(cells?.has('3,3')).toBe(false);
  });

  it('blindsight считается от края крупной модели', () => {
    const senses: Sense[] = [{ type: 'blindsight', range: 10 }];
    const small = visibleCells({ ...VISION_BASE, darkness: true, viewers: [viewer(25, 75, senses)] })!;
    const large = visibleCells({
      ...VISION_BASE,
      darkness: true,
      viewers: [{ ...viewer(25, 75, senses), sizeCells: 2 }],
    })!;
    // Третья клетка по прямой: Medium (радиус 2.5) не видит, Large (2 + 1) видит.
    expect(small.has('3,1')).toBe(false);
    expect(large.has('3,1')).toBe(true);
  });

  it('свет заклинаний делает клетку видимой в темноте', () => {
    const light = new Map<string, 'bright' | 'dim'>([['2,1', 'bright']]);
    const cells = visibleCells({ ...VISION_BASE, darkness: true, viewers: [viewer(25, 75)], light })!;
    expect(cells.has('2,1')).toBe(true);
  });

  it('тёмное зрение расширяет, но в магической тьме не работает', () => {
    const senses: Sense[] = [{ type: 'darkvision', range: 60 }];
    const bright = visibleCells({ ...VISION_BASE, darkness: true, viewers: [viewer(25, 75, senses)] });
    expect(bright?.has('2,1')).toBe(true);
    const magical = visibleCells({
      ...VISION_BASE,
      darkness: true,
      areas: area('magical', 100, 0, 150, 150),
      viewers: [viewer(25, 75, senses)],
    });
    expect(magical?.has('2,1')).toBe(false);
    const blindsight = visibleCells({
      ...VISION_BASE,
      darkness: true,
      areas: area('magical', 100, 0, 150, 150),
      viewers: [viewer(25, 75, [{ type: 'blindsight', range: 60 }])],
    });
    expect(blindsight?.has('2,1')).toBe(true);
  });

  it('мгла: без слепого зрения клетки закрыты, со слепым — видны', () => {
    const noSense = visibleCells({
      ...VISION_BASE,
      areas: area('obscured', 100, 0, 150, 150),
      viewers: [viewer(25, 75, [{ type: 'darkvision', range: 120 }])],
    });
    expect(noSense?.has('2,1')).toBe(false);
    const blinded = visibleCells({
      ...VISION_BASE,
      areas: area('obscured', 100, 0, 150, 150),
      viewers: [viewer(25, 75, [{ type: 'blindsight', range: 60 }])],
    });
    expect(blinded?.has('2,1')).toBe(true);
  });

  it('внутри магической тьмы/мглы без зрения видна только своя клетка', () => {
    const magical = visibleCells({
      ...VISION_BASE,
      areas: area('magical', 100, 0, 150, 150),
      viewers: [viewer(125, 75, [{ type: 'darkvision', range: 120 }])],
    });
    expect(magical?.has('2,1')).toBe(true);
    expect(magical?.has('3,1')).toBe(false);
    expect(magical?.has('0,1')).toBe(false);
    const obscured = visibleCells({
      ...VISION_BASE,
      areas: area('obscured', 100, 0, 150, 150),
      viewers: [viewer(125, 75)],
    });
    expect(obscured?.has('2,1')).toBe(true);
    expect(obscured?.has('3,1')).toBe(false);
    const devilsight = visibleCells({
      ...VISION_BASE,
      areas: area('magical', 100, 0, 150, 150),
      viewers: [viewer(125, 75, [{ type: 'devilsight', range: 60 }])],
    });
    expect(devilsight?.has('0,1')).toBe(true);
    expect(devilsight?.has('3,1')).toBe(true);
  });

  it('опциональная видимость в мгле: ромб по прямой, без диагоналей', () => {
    const base = {
      ...VISION_BASE,
      areas: area('obscured', 100, 0, 150, 150),
      viewers: [viewer(125, 75)],
    };
    const none = visibleCells(base);
    expect(none?.has('2,1')).toBe(true);
    expect(none?.has('1,1')).toBe(false);

    const one = visibleCells({ ...base, fogSight: 1 });
    for (const key of ['1,1', '3,1', '2,0', '2,2']) expect(one?.has(key), key).toBe(true);
    for (const key of ['1,0', '3,0', '1,2', '3,2']) expect(one?.has(key), key).toBe(false);

    const two = visibleCells({ ...base, fogSight: 2 });
    expect(two?.has('1,0')).toBe(true);
  });

  it('вижн-зона заклинания: магическая тьма (Darkness)', () => {
    const darkness: ZoneInstance = {
      id: 'z1',
      name: 'Darkness',
      sourceKey: 'XPHB:Darkness',
      sourceId: 's1',
      origin: { x: 125, y: 75 },
      area: { shape: 'sphere', size: 15 },
      duration: { type: 'concentration' },
      flags: { blocksLight: true },
    };
    const devilsight = visibleCells({
      ...VISION_BASE,
      zones: [darkness],
      viewers: [viewer(25, 75, [{ type: 'devilsight', range: 60 }])],
    });
    expect(devilsight?.has('2,1')).toBe(true);
    const darkvision = visibleCells({
      ...VISION_BASE,
      zones: [darkness],
      viewers: [viewer(25, 75, [{ type: 'darkvision', range: 60 }])],
    });
    expect(darkvision?.has('2,1')).toBe(false);
  });

  it('обзор зрителей объединяется', () => {
    const cells = visibleCells({
      ...VISION_BASE,
      darkness: true,
      viewers: [viewer(25, 25), viewer(225, 125)],
    });
    expect(cells?.has('0,0')).toBe(true);
    expect(cells?.has('4,2')).toBe(true);
    expect(cells?.has('2,1')).toBe(false);
  });

  it('стена шипов: мгла блокирует обзор сквозь — середина кольца скрыта', () => {
    const ring: ZoneInstance = {
      id: 'z1',
      name: 'Wall of Thorns',
      sourceKey: 'XPHB:Wall of Thorns',
      sourceId: 's1',
      origin: { x: 125, y: 75 },
      area: { shape: 'ring', size: 15, inner: 10 },
      duration: { type: 'concentration' },
      flags: { obscured: 'heavy' },
    };
    const cells = visibleCells({
      ...VISION_BASE,
      width: 400,
      zones: [ring],
      viewers: [viewer(325, 75)],
    });
    expect(cells?.has('6,1')).toBe(true); // сам зритель
    expect(cells?.has('2,1')).toBe(false); // середина за стеной
  });
});

describe('enterableCell', () => {
  const grid = { size: 50, offsetX: 0, offsetY: 0 };
  const senses: Sense[] = [{ type: 'darkvision', range: 60 }];
  const viewers = [viewer(25, 75, senses)];
  const inside = cellCenter(3, 1, grid);

  it('во тьму/магическую тьму/мглу можно войти даже без зрения', () => {
    const magical = { ...VISION_BASE, areas: area('magical', 100, 0, 150, 150) };
    expect(canSee({ x: 25, y: 75 }, inside, senses, magical)).toBe(false);
    expect(enterableCell(magical, viewers, inside)).toBe(true);
    const obscured = { ...VISION_BASE, areas: area('obscured', 100, 0, 150, 150) };
    expect(canSee({ x: 25, y: 75 }, inside, senses, obscured)).toBe(false);
    expect(enterableCell(obscured, viewers, inside)).toBe(true);
  });

  it('вижн-зона заклинания тоже входима вслепую', () => {
    const darkness: ZoneInstance = {
      id: 'z1',
      name: 'Darkness',
      sourceKey: 'XPHB:Darkness',
      sourceId: 's1',
      origin: { x: 125, y: 75 },
      area: { shape: 'sphere', size: 15 },
      duration: { type: 'concentration' },
      flags: { blocksLight: true },
    };
    const sight = { ...VISION_BASE, zones: [darkness] };
    expect(canSee({ x: 25, y: 75 }, inside, senses, sight)).toBe(false);
    expect(enterableCell(sight, viewers, inside)).toBe(true);
  });

  it('вне областей невидимая клетка (за стеной) недоступна', () => {
    const walled = { ...VISION_BASE, walls: [wall(100, 0, 100, 150)] };
    expect(enterableCell(walled, viewers, inside)).toBe(false);
  });

  it('за мглой клетка входима вслепую: обзор сквозь не блокирует маршрут', () => {
    const fog: ZoneInstance = {
      id: 'z1',
      name: 'Fog Cloud',
      sourceKey: 'XPHB:Fog Cloud',
      sourceId: 's1',
      origin: { x: 125, y: 75 },
      area: { shape: 'sphere', size: 15 },
      duration: { type: 'concentration' },
      flags: { obscured: 'heavy' },
    };
    const sight = { ...VISION_BASE, zones: [fog] };
    const beyond = cellCenter(5, 1, grid);
    expect(canSee({ x: 25, y: 75 }, beyond, senses, sight)).toBe(false);
    expect(enterableCell(sight, viewers, beyond)).toBe(true);
  });
});
