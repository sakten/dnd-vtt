import { describe, expect, it } from 'vitest';
import { emptyTurnState, type CharacterSheet, type Token } from 'shared/domain';
import { makeCombatRoom, makeResources, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { casterSheet, combatOf } from '../test/handlers';
import { registerSpellHandlers } from './spells';

interface SetupOptions {
  familiarAt?: { x: number; y: number } | null;
  targetAt?: { x: number; y: number };
  targetHp?: number;
  familiarHp?: number;
  familiarReactionUsed?: boolean;
  walls?: { id: string; x1: number; y1: number; x2: number; y2: number; kind: 'wall' }[];
}

function setup(opts: SetupOptions = {}) {
  const caster = makeToken('t1', { libraryItemId: 'lib1', name: 'Жрец', x: 100, y: 100, faction: 'ally' });
  const targetPos = opts.targetAt ?? { x: 400, y: 100 };
  const target = makeToken('t2', {
    name: 'Союзник',
    x: targetPos.x,
    y: targetPos.y,
    hpMax: '20',
    hpCurrent: opts.targetHp ?? 5,
    faction: 'ally',
  });
  const familiarPos = opts.familiarAt === null ? null : (opts.familiarAt ?? { x: 350, y: 100 });
  const familiar = familiarPos
    ? makeToken('f1', {
        name: 'Owl',
        x: familiarPos.x,
        y: familiarPos.y,
        hpMax: '5',
        hpCurrent: opts.familiarHp ?? 5,
        faction: 'ally',
        summon: { casterTokenId: 't1', spellKey: 'XPHB:Find Familiar', formKey: 'XMM:Owl' },
      })
    : null;
  const tokens: Token[] = [caster, target, ...(familiar ? [familiar] : [])];
  const room = makeCombatRoom(tokens, { p1: 'lib1' });
  const map = room.scene.maps[0]!;
  map.width = 2000;
  map.height = 1000;
  map.walls = opts.walls ?? [];
  if (familiar) {
    map.combat.entries.push({
      id: 'e2',
      tokenId: 'f1',
      name: 'Owl',
      imageUrl: '',
      initiative: 9,
      bonus: '',
    });
    map.combat.turns.e2 = emptyTurnState(10);
    if (opts.familiarReactionUsed) map.combat.turns.e2.reactionUsed = true;
  }
  room.sheets.p1 = {
    ...casterSheet(),
    classes: [{ className: 'cleric', level: 3 }],
    spells: [{ key: 'XPHB:Cure Wounds', className: 'cleric' }],
  } as CharacterSheet;
  room.resources.p1 = makeResources({
    hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    spellSlots: [{ level: 1, current: 2, max: 2 }],
  });
  const f = makeConnCtx(room, { playerId: 'p1' });
  registerSpellHandlers(f.ctx);
  return { room, map, f, caster, target, familiar };
}

function castCureWounds(f: ReturnType<typeof setup>['f'], targetIds: string[]) {
  f.invoke('spell:cast', {
    mapId: 'm1',
    tokenId: 't1',
    spellKey: 'XPHB:Cure Wounds',
    slotLevel: 1,
    targetIds,
  });
}

function errorCodes(f: ReturnType<typeof setup>['f']): string[] {
  return f
    .selfEvents('chat:error')
    .map((e) => (e.payload as { code?: string } | undefined)?.code ?? '')
    .filter(Boolean);
}

const slotCurrent = (room: ReturnType<typeof setup>['room']) =>
  room.resources.p1!.spellSlots.find((s) => s.level === 1)!.current;

describe('касание через фамильяра', () => {
  it('лечит цель в 5 фт от фамильяра, тратит действие кастера и реакцию фамильяра', () => {
    const { room, f } = setup();
    castCureWounds(f, ['t2']);

    expect(errorCodes(f)).toEqual([]);
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBeGreaterThan(5);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);
    expect(slotCurrent(room)).toBe(1);
  });

  it('целью может быть сам фамильяр вдали от кастера', () => {
    const { room, f } = setup({ familiarHp: 1 });
    castCureWounds(f, ['f1']);

    expect(errorCodes(f)).toEqual([]);
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 'f1')!.hpCurrent).toBeGreaterThan(1);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);
  });

  it('фамильяр дальше 100 фт — familiarTooFar, ячейка и реакция не тратятся', () => {
    const { room, f } = setup({ familiarAt: { x: 1200, y: 100 }, targetAt: { x: 1250, y: 100 } });
    castCureWounds(f, ['t2']);

    expect(errorCodes(f)).toContain('familiarTooFar');
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBe(5);
    expect(slotCurrent(room)).toBe(2);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(false);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
  });

  it('реакция фамильяра уже потрачена — reactionSpent, каст не проходит', () => {
    const { room, f } = setup({ familiarReactionUsed: true });
    castCureWounds(f, ['t2']);

    expect(errorCodes(f)).toContain('reactionSpent');
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBe(5);
    expect(slotCurrent(room)).toBe(2);
  });

  it('цель дальше 5 фт от фамильяра — обычный outOfRange', () => {
    const { room, f } = setup({ targetAt: { x: 450, y: 100 } });
    castCureWounds(f, ['t2']);

    expect(errorCodes(f)).toContain('outOfRange');
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBe(5);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(false);
  });

  it('если цель и так в 5 фт от кастера, реакция фамильяра не тратится', () => {
    const { room, f } = setup({ targetAt: { x: 150, y: 100 } });
    castCureWounds(f, ['t2']);

    expect(errorCodes(f)).toEqual([]);
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBeGreaterThan(5);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(false);
  });

  it('стена между кастером и целью не мешает, если фамильяр видит цель', () => {
    const { room, f } = setup({
      walls: [{ id: 'w1', x1: 225, y1: 50, x2: 225, y2: 150, kind: 'wall' }],
    });
    castCureWounds(f, ['t2']);

    expect(errorCodes(f)).toEqual([]);
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBeGreaterThan(5);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(true);
  });

  it('стена между фамильяром и целью — noClearPath', () => {
    const { room, f } = setup({
      walls: [{ id: 'w2', x1: 375, y1: 50, x2: 375, y2: 150, kind: 'wall' }],
    });
    castCureWounds(f, ['t2']);

    expect(errorCodes(f)).toContain('noClearPath');
    expect(room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!.hpCurrent).toBe(5);
    expect(combatOf(room).turns.e2!.reactionUsed).toBe(false);
  });
});
