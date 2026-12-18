import { describe, expect, it, vi } from 'vitest';
import { makeCombatRoom, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { addTokenToCombat, startCombat } from './combat';

describe('бой: состояние ходов участников', () => {
  it('startCombat создаёт состояние хода каждому участнику очереди', () => {
    const room = makeCombatRoom([makeToken('t1'), makeToken('t2', { name: 'B' })]);
    const { manager } = makeConnCtx(room);

    startCombat(manager, room, 'm1');

    const combat = room.scene.maps[0]!.combat;
    expect(combat.entries).toHaveLength(2);
    for (const entry of combat.entries) {
      expect(combat.turns[entry.id], entry.name).toMatchObject({ actionUsed: false, bonusActionUsed: false });
    }
  });

  it('бросок инициативы учитывает advantage и плоские модификаторы эффектов', () => {
    const token = makeToken('t1', {
      initiativeBonus: '+1',
      effects: [
        {
          id: 'eff1',
          name: 'Часовой щит',
          duration: { type: 'permanent' },
          modifiers: [
            { id: 'm1', target: 'initiative', mode: 'advantage' },
            { id: 'm2', target: 'initiative', mode: 'add', value: 2 },
          ],
        },
      ],
    });
    const room = makeCombatRoom([token]);
    const { manager } = makeConnCtx(room);
    const rand = vi.spyOn(Math, 'random').mockReturnValueOnce(0.1).mockReturnValueOnce(0.8);
    startCombat(manager, room, 'm1');
    rand.mockRestore();

    const entry = room.scene.maps[0]!.combat.entries[0]!;
    // d20a: 3 и 17 → берётся 17; +1 (база) +2 (эффект) = 20.
    expect(entry.initiative).toBe(20);
    expect(entry.roll?.total).toBe(20);
  });

  it('токен, добавленный в активный бой, сразу получает состояние хода', () => {
    const room = makeCombatRoom([makeToken('t1')]);
    const { manager } = makeConnCtx(room);
    const extra = makeToken('t2', { name: 'B' });
    room.scene.maps[0]!.tokens.push(extra);

    addTokenToCombat(manager, room, 'm1', extra);

    const combat = room.scene.maps[0]!.combat;
    const entry = combat.entries.find((e) => e.tokenId === 't2');
    expect(entry).toBeTruthy();
    expect(combat.turns[entry!.id]).toBeTruthy();
  });
});
