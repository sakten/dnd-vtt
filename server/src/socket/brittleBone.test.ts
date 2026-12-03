import { describe, expect, it } from 'vitest';
import { type PromptOffer } from 'shared/domain';
import { automationForSpell, type SpellStats } from 'shared/rules';
import { makeCombatRoom, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { findSpell } from '../spells';
import { executeAutomation } from './automation';
import { pendingPrompts } from './prompts';

const KEY = 'SGEHPP:Brittle Bone Throw';
const stats: SpellStats = { ability: 'cha', mod: 3, dc: 14, attack: 5 };

const leapOffers = (roomCode: string) =>
  pendingPrompts(roomCode).filter((offer): offer is Extract<PromptOffer, { kind: 'leap' }> => offer.kind === 'leap');

function setup(secondFaction: 'enemy' | 'ally' = 'enemy') {
  const room = makeCombatRoom(
    [
      makeToken('caster', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
      makeToken('first', { x: 200, y: 100, hpMax: '50', hpCurrent: 50, ac: '15', faction: 'enemy' }),
      makeToken('second', { x: 250, y: 100, hpMax: '50', hpCurrent: 50, ac: '15', faction: secondFaction }),
      makeToken('far', { x: 800, y: 100, hpMax: '50', hpCurrent: 50, ac: '15', faction: 'enemy' }),
    ],
    { p1: 'lib1' }
  );
  const f = makeConnCtx(room, { dm: true, all: true });
  const map = room.scene.maps[0]!;
  return { room, f, caster: map.tokens[0]!, first: map.tokens[1]!, second: map.tokens[2]! };
}

/** Бросок каста с заданной последовательностью Math.random (d20 и кости урона). */
function cast(
  room: ReturnType<typeof setup>['room'],
  f: ReturnType<typeof setup>['f'],
  caster: ReturnType<typeof setup>['caster'],
  target: ReturnType<typeof setup>['first'],
  faces: number[]
) {
  const spell = findSpell(KEY)!;
  const def = automationForSpell(spell, { characterLevel: 5 });
  const seq = [...faces];
  const original = Math.random;
  Math.random = () => seq.shift() ?? 0.5;
  try {
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def,
      targets: [target],
      stats,
      author: 'DM',
    });
  } finally {
    Math.random = original;
  }
}

function respond(
  f: ReturnType<typeof setup>['f'],
  offer: Extract<PromptOffer, { kind: 'leap' }>,
  targetId: string | null,
  faces: number[] = []
) {
  const seq = [...faces];
  const original = Math.random;
  Math.random = () => seq.shift() ?? 0.5;
  try {
    f.invoke('prompt:respond', { id: offer.id, response: { kind: 'leap', targetId } });
  } finally {
    Math.random = original;
  }
}

describe('Brittle Bone Throw: рикошет при промахе', () => {
  it('на промахе предлагает враждебную цель в 15 фт и бьёт 2d4 на 5 уровне', () => {
    const { room, f, caster, first, second } = setup();
    // d20 7 — промах.
    cast(room, f, caster, first, [0.3]);

    const offer = leapOffers(room.code)[0]!;
    expect(offer.reason).toBe('miss');
    expect(offer.candidates.map((c) => c.id)).toEqual(['second']);

    // d20 19 — попадание рикошета; 2d4 = 3 + 3.
    respond(f, offer, 'second', [0.9, 0.5, 0.5]);
    expect(first.hpCurrent).toBe(50);
    expect(second.hpCurrent).toBe(44);
  });

  it('отказ от рикошета не наносит урона', () => {
    const { room, f, caster, first, second } = setup();
    cast(room, f, caster, first, [0.3]);

    const offer = leapOffers(room.code)[0]!;
    respond(f, offer, null);
    expect(first.hpCurrent).toBe(50);
    expect(second.hpCurrent).toBe(50);
    expect(leapOffers(room.code)).toHaveLength(0);
  });

  it('в союзников не рикошетит — окна нет', () => {
    const { room, f, caster, first } = setup('ally');
    cast(room, f, caster, first, [0.3]);
    expect(leapOffers(room.code)).toHaveLength(0);
    expect(first.hpCurrent).toBe(50);
  });

  it('промах второго броска — без урона и без третьего окна', () => {
    const { room, f, caster, first, second } = setup();
    // Первый промах (7), второй промах (7).
    cast(room, f, caster, first, [0.3]);
    const offer = leapOffers(room.code)[0]!;
    respond(f, offer, 'second', [0.3]);
    expect(second.hpCurrent).toBe(50);
    expect(leapOffers(room.code)).toHaveLength(0);
  });
});
