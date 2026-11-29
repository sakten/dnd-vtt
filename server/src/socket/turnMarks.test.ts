import { describe, expect, it } from 'vitest';
import { makeCombatRoom, makeRoom, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { markUsedThisTurn, usedThisTurn } from './turnMarks';

describe('turnMarks: «раз в ход»', () => {
  it('вне боя метка живёт до начала боя', () => {
    const room = makeRoom();
    const f = makeConnCtx(room, { dm: true });
    expect(usedThisTurn(room, 'm1', 'feat:x')).toBe(false);

    markUsedThisTurn(f.ctx, room, 'm1', 'feat:x');
    expect(usedThisTurn(room, 'm1', 'feat:x')).toBe(true);
    expect(room.scene.maps[0]!.combat.turnMarks).toEqual(['out:feat:x']);
  });

  it('в бою метки прошлых ходов не блокируют и чистятся', () => {
    const token = makeToken('t1');
    const room = makeCombatRoom([token]);
    const f = makeConnCtx(room, { dm: true });
    markUsedThisTurn(f.ctx, room, 'm1', 'rider:a');
    expect(usedThisTurn(room, 'm1', 'rider:a')).toBe(true);

    const combat = room.scene.maps[0]!.combat;
    combat.round = 2;
    expect(usedThisTurn(room, 'm1', 'rider:a')).toBe(false);

    markUsedThisTurn(f.ctx, room, 'm1', 'rider:b');
    expect(combat.turnMarks).toEqual(['2:e1:rider:b']);
  });
});
