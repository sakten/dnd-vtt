import { describe, expect, it } from 'vitest';
import { snapToGrid } from 'shared/domain';
import { tokenCells } from 'shared/rules';
import { makeCombatRoom, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { applyForcedMovement } from './force';
import { syncSurrounded } from './surrounded';

function setup() {
  // Клетки сетки 50 px, offset 0: центры 1×1 — 25, 75, 125, …
  const source = makeToken('a', { x: 25, y: 25 });
  const target = makeToken('b', { x: 125, y: 25 });
  const room = makeCombatRoom([source, target]);
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  const f = makeConnCtx(room, { dm: true });
  return { room, map, source, target, f };
}

describe('вынужденное перемещение (push/pull)', () => {
  it('толчок на 10 фт сдвигает на две клетки от источника по сетке', () => {
    const { room, map, source, target, f } = setup();
    applyForcedMovement(f.ctx, room, 'm1', source, target, { kind: 'push', feet: 10 });
    expect(target.x).toBe(225);
    expect(target.y).toBe(25);
    expect(tokenCells(target, map.grid)).toEqual(['4,0']);
    expect(f.emitted.some((e) => e.event === 'token:update')).toBe(true);
    expect(map.tokens).toHaveLength(2);
  });

  it('диагональный толчок идёт по диагонали клеток и остаётся на сетке', () => {
    const { room, map, source, target, f } = setup();
    target.x = 75;
    target.y = 75;
    applyForcedMovement(f.ctx, room, 'm1', source, target, { kind: 'push', feet: 10 });
    expect(target.x).toBe(175);
    expect(target.y).toBe(175);
    expect(tokenCells(target, map.grid)).toEqual(['3,3']);
    expect(snapToGrid(target.x, map.grid.offsetX, map.grid.size, target.cells)).toBe(target.x);
    expect(snapToGrid(target.y, map.grid.offsetY, map.grid.size, target.cells)).toBe(target.y);
  });

  it('диагональный толчок учитывает смещение сетки', () => {
    const { room, map, source, target, f } = setup();
    map.grid.offsetX = 10;
    map.grid.offsetY = 20;
    source.x = 35;
    source.y = 45;
    target.x = 135;
    target.y = 145;
    applyForcedMovement(f.ctx, room, 'm1', source, target, { kind: 'push', feet: 5 });
    expect(target.x).toBe(185);
    expect(target.y).toBe(195);
  });

  it('сплошная стена на границе клеток останавливает перемещение', () => {
    const { room, source, target, f } = setup();
    room.scene.maps[0]!.walls = [{ id: 'w', x1: 150, y1: 0, x2: 150, y2: 100, kind: 'wall' }];
    applyForcedMovement(f.ctx, room, 'm1', source, target, { kind: 'push', feet: 10 });
    expect(target.x).toBe(125);
    expect(target.y).toBe(25);
  });

  it('pull тянет к источнику, чужой токен на пути стопорит', () => {
    const { room, source, target, f } = setup();
    target.x = 225;
    const blocker = makeToken('c', { x: 175, y: 25 });
    room.scene.maps[0]!.tokens.push(blocker);
    applyForcedMovement(f.ctx, room, 'm1', source, target, { kind: 'pull', feet: 10 });
    expect(target.x).toBe(225);
    expect(target.y).toBe(25);
  });

  it('большой 2×2: толчок по оси сохраняет пересечение клеток и не сдвигает на пол-клетки', () => {
    const { room, map, source, f } = setup();
    const large = makeToken('l', { x: 100, y: 100, cells: 2, w: 100, h: 100 });
    source.x = 25;
    source.y = 75;
    map.tokens.push(large);
    applyForcedMovement(f.ctx, room, 'm1', source, large, { kind: 'push', feet: 10 });
    expect(large.x).toBe(200);
    expect(large.y).toBe(100);
    expect(new Set(tokenCells(large, map.grid))).toEqual(new Set(['3,1', '4,1', '3,2', '4,2']));
  });

  it('большой 2×2: диагональный толчок остаётся на узлах сетки', () => {
    const { room, map, source, f } = setup();
    const large = makeToken('l', { x: 100, y: 100, cells: 2, w: 100, h: 100 });
    map.tokens.push(large);
    applyForcedMovement(f.ctx, room, 'm1', source, large, { kind: 'push', feet: 10 });
    expect(large.x).toBe(200);
    expect(large.y).toBe(200);
    expect(new Set(tokenCells(large, map.grid))).toEqual(new Set(['3,3', '4,3', '3,4', '4,4']));
  });

  it('большой 2×2 не впечатывается в стену, даже если она не пересекает линию центра', () => {
    const { room, map, source, f } = setup();
    const large = makeToken('l', { x: 100, y: 100, cells: 2, w: 100, h: 100 });
    source.x = 25;
    source.y = 75;
    map.tokens.push(large);
    map.walls = [{ id: 'w', x1: 180, y1: 60, x2: 180, y2: 140, kind: 'wall' }];
    applyForcedMovement(f.ctx, room, 'm1', source, large, { kind: 'push', feet: 10 });
    expect(large.x).toBe(100);
    expect(large.y).toBe(100);
  });

  it('большой 2×2 останавливается чужим токеном в угловой клетке новой подошвы', () => {
    const { room, map, source, f } = setup();
    const large = makeToken('l', { x: 100, y: 100, cells: 2, w: 100, h: 100 });
    const blocker = makeToken('c', { x: 175, y: 175 });
    map.tokens.push(large, blocker);
    applyForcedMovement(f.ctx, room, 'm1', source, large, { kind: 'push', feet: 10 });
    expect(large.x).toBe(100);
    expect(large.y).toBe(100);
  });

  it('Repelling: Large двигается, Huge — нет (maxSize)', () => {
    const { room, map, source, f } = setup();
    const large = makeToken('l', { x: 100, y: 100, cells: 2, w: 100, h: 100 });
    const huge = makeToken('h', { x: 250, y: 400, cells: 3, w: 150, h: 150 });
    map.tokens.push(large, huge);
    applyForcedMovement(f.ctx, room, 'm1', source, large, { kind: 'push', feet: 10, maxSize: 'large' });
    applyForcedMovement(f.ctx, room, 'm1', source, huge, { kind: 'push', feet: 10, maxSize: 'large' });

    expect(large.x).toBe(200);
    expect(large.y).toBe(200);
    expect(huge.x).toBe(250);
    expect(huge.y).toBe(400);
  });

  it('толчок разрывает окружение: авто-состояние снимается', () => {
    const victim = makeToken('v', { x: 125, y: 125, faction: 'ally' });
    const west = makeToken('e1', { x: 75, y: 125, faction: 'enemy' });
    const east = makeToken('e2', { x: 175, y: 125, faction: 'enemy' });
    const room = makeCombatRoom([victim, west, east]);
    room.scene.maps[0]!.width = 1000;
    room.scene.maps[0]!.height = 1000;
    room.optionalRules.surrounded = true;
    const f = makeConnCtx(room, { dm: true });

    syncSurrounded(f.ctx, room, 'm1');
    expect(victim.conditions.some((c) => c.key === 'surrounded')).toBe(true);

    applyForcedMovement(f.ctx, room, 'm1', victim, west, { kind: 'push', feet: 10 });
    expect(west.x).toBe(25);
    expect(victim.conditions.some((c) => c.key === 'surrounded')).toBe(false);
    expect(east.conditions.some((c) => c.key === 'surrounded')).toBe(false);
  });
});
