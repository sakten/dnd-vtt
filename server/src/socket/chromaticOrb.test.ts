import { describe, expect, it } from 'vitest';
import { type CharacterSheet, type PromptOffer } from 'shared/domain';
import {
  automationForSpell,
  EMPOWERED_SPELL_KEY,
  SEEKING_SPELL_KEY,
  type SpellStats,
} from 'shared/rules';
import { makeCombatRoom, makeResources, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { findSpell } from '../spells';
import { executeAutomation } from './automation';
import { leapCandidates } from './leaps';
import { pendingPrompts } from './prompts';

const leapOffers = (roomCode: string) =>
  pendingPrompts(roomCode).filter((offer): offer is Extract<PromptOffer, { kind: 'leap' }> => offer.kind === 'leap');
const damageOffers = (roomCode: string) =>
  pendingPrompts(roomCode).filter(
    (offer): offer is Extract<PromptOffer, { kind: 'damageReroll' }> => offer.kind === 'damageReroll'
  );
const seekingOffers = (roomCode: string) =>
  pendingPrompts(roomCode).filter(
    (offer): offer is Extract<PromptOffer, { kind: 'seekingReroll' }> => offer.kind === 'seekingReroll'
  );

const stats: SpellStats = { ability: 'cha', mod: 3, dc: 14, attack: 5 };

function setup() {
  const room = makeCombatRoom(
    [
      makeToken('caster', { libraryItemId: 'lib1', x: 100, y: 100 }),
      makeToken('first', { x: 150, y: 100, hpMax: '50', hpCurrent: 50 }),
      makeToken('second', { x: 200, y: 100, hpMax: '50', hpCurrent: 50 }),
      makeToken('far', { x: 500, y: 100, hpMax: '50', hpCurrent: 50 }),
    ],
    { p1: 'lib1' }
  );
  const f = makeConnCtx(room, { dm: true, all: true });
  const map = room.scene.maps[0]!;
  return { room, f, map, caster: map.tokens[0]!, first: map.tokens[1]!, second: map.tokens[2]! };
}

function withEmpowered(room: ReturnType<typeof setup>['room']) {
  room.sheets.p1 = {
    name: 'Сорк',
    abilities: { str: 10, dex: 14, con: 14, int: 10, wis: 10, cha: 18 },
    proficiencyBonus: '3',
    classes: [{ className: 'sorcerer', level: 2 }],
    choices: [{ kind: 'metamagic', key: EMPOWERED_SPELL_KEY }],
    spells: [{ key: 'XPHB:Chromatic Orb', className: 'sorcerer' }],
    saves: {},
    skills: {},
    damageDefenses: [],
    senses: [],
    hpMax: '20',
    ac: '12',
    speed: 30,
  } as unknown as CharacterSheet;
  room.resources.p1 = makeResources({
    resources: [{ id: 'sp', key: 'sorcerer:sorceryPoints', name: 'SP', current: 2, max: 2, reset: 'long' }],
  });
}

function withSeeking(room: ReturnType<typeof setup>['room']) {
  withEmpowered(room);
  room.sheets.p1 = {
    ...room.sheets.p1!,
    choices: [{ kind: 'metamagic', key: SEEKING_SPELL_KEY }],
  };
}

function cast(
  room: ReturnType<typeof setup>['room'],
  f: ReturnType<typeof setup>['f'],
  caster: ReturnType<typeof setup>['caster'],
  target: ReturnType<typeof setup>['first'],
  faces: number[],
  castLevel = 1,
  seeking = false
) {
  const spell = findSpell('XPHB:Chromatic Orb')!;
  const seq = [...faces];
  const original = Math.random;
  Math.random = () => seq.shift() ?? 0.5;
  try {
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(spell, { castLevel }),
      targets: [target],
      stats,
      author: 'DM',
      manual: { castLevel },
      ...(seeking ? { seeking: true } : {}),
    });
  } finally {
    Math.random = original;
  }
}

function withSeq<T>(values: number[], fn: () => T): T {
  const seq = [...values];
  const original = Math.random;
  Math.random = () => seq.shift() ?? 0.5;
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

describe('Chromatic Orb: фильтр отскока', () => {
  const candidates = (room: ReturnType<typeof setup>['room'], caster: ReturnType<typeof setup>['caster'], first: ReturnType<typeof setup>['first']) =>
    leapCandidates(room, 'm1', caster, first, new Set([caster.id, first.id]), 30).map((token) => token.id);

  it('исключает мёртвых, но не недееспособных', () => {
    const { room, caster, first, second } = setup();
    second.conditions = [{ key: 'dead', name: 'Мёртв' }];
    expect(candidates(room, caster, first)).toEqual([]);

    second.conditions = [{ key: 'incapacitated', name: 'Недееспособен' }];
    expect(candidates(room, caster, first)).toEqual(['second']);
  });

  it('в темноте без зрения цели нет, с тёмным зрением — есть', () => {
    const { room, caster, first, second } = setup();
    second.x = 250;
    room.scene.maps[0]!.vision = { los: false, darkness: true };
    expect(candidates(room, caster, first)).toEqual([]);

    caster.senses = [{ type: 'darkvision', range: 60 }];
    expect(candidates(room, caster, first)).toEqual([second.id]);
  });

  it('в тяжёлой мгле учитывает опцию «Видимость в мгле»', () => {
    const { room, caster, first, second } = setup();
    room.scene.maps[0]!.lightAreas = [{ id: 'fog', kind: 'obscured', x: 0, y: 0, w: 500, h: 300 }];
    room.optionalRules.fogSight = 0;
    expect(candidates(room, caster, first)).toEqual([]);

    room.optionalRules.fogSight = 2;
    expect(candidates(room, caster, first)).toEqual([second.id]);
  });

  it('невидимую цель пропускает, пока кастер её не видит', () => {
    const { room, caster, first, second } = setup();
    second.conditions = [{ key: 'invisible', name: 'Невидим' }];
    expect(candidates(room, caster, first)).toEqual([]);

    caster.effects = [
      { id: 'see', name: 'See Invisibility', duration: { type: 'permanent' }, modifiers: [], seesInvisible: true },
    ];
    expect(candidates(room, caster, first)).toEqual([second.id]);
  });
});

describe('Chromatic Orb: реальный spell:cast', () => {
  it('открывает отскок после попадания с дублями d8', () => {
    const caster = makeToken('t1', {
      libraryItemId: 'lib1',
      isPlayerToken: true,
      faction: 'ally',
      x: 100,
      y: 100,
      ac: '12',
      hpMax: '20',
      hpCurrent: 20,
    });
    const target = makeToken('t2', { faction: 'enemy', x: 150, y: 100, ac: '10', hpMax: '50', hpCurrent: 50 });
    const second = makeToken('t3', { faction: 'enemy', x: 200, y: 100, ac: '10', hpMax: '50', hpCurrent: 50 });
    const room = makeCombatRoom([caster, target, second], { p1: 'lib1' });
    room.sheets.p1 = {
      name: 'Сорк',
      abilities: { str: 10, dex: 14, con: 14, int: 10, wis: 10, cha: 18 },
      proficiencyBonus: '3',
      classes: [{ className: 'sorcerer', level: 5 }],
      choices: [],
      spells: [{ key: 'XPHB:Chromatic Orb', className: 'sorcerer' }],
      saves: {},
      skills: {},
      damageDefenses: [],
      senses: [],
      hpMax: '20',
      ac: '12',
      speed: 30,
    } as unknown as CharacterSheet;
    room.resources.p1 = makeResources({
      spellSlots: [{ level: 1, current: 3, max: 3 }],
      resources: [],
    });
    const f = makeConnCtx(room, { playerId: 'p1', all: true });
    withSeq([0.5, 0.5, 0.5, 0.5], () =>
      f.invoke('spell:cast', {
        mapId: 'm1',
        tokenId: 't1',
        spellKey: 'XPHB:Chromatic Orb',
        targetIds: ['t2'],
        slotLevel: 1,
      })
    );
    const leap = leapOffers(room.code);
    expect(leap).toHaveLength(1);
    expect(leap[0]!.candidates.map((c) => c.id)).toEqual(['t3']);
    f.invoke('prompt:respond', { id: leap[0]!.id, response: { kind: 'leap', targetId: null } });
  });
});

describe('Chromatic Orb: Seeking через spell:cast', () => {
  it('промах отскока предлагает Seeking Spell', () => {
    const caster = makeToken('t1', { libraryItemId: 'lib1', isPlayerToken: true, faction: 'ally', x: 100, y: 100 });
    const target = makeToken('t2', { faction: 'enemy', x: 150, y: 100, ac: '10', hpMax: '50', hpCurrent: 50 });
    const second = makeToken('t3', { faction: 'enemy', x: 200, y: 100, ac: '10', hpMax: '50', hpCurrent: 50 });
    const room = makeCombatRoom([caster, target, second], { p1: 'lib1' });
    room.sheets.p1 = {
      name: 'Сорк',
      abilities: { str: 10, dex: 14, con: 14, int: 10, wis: 10, cha: 18 },
      proficiencyBonus: '3',
      classes: [{ className: 'sorcerer', level: 5 }],
      choices: [{ kind: 'metamagic', key: SEEKING_SPELL_KEY }],
      spells: [{ key: 'XPHB:Chromatic Orb', className: 'sorcerer' }],
      saves: {},
      skills: {},
      damageDefenses: [],
      senses: [],
      hpMax: '20',
      ac: '12',
      speed: 30,
    } as unknown as CharacterSheet;
    room.resources.p1 = makeResources({
      spellSlots: [{ level: 1, current: 1, max: 1 }],
      resources: [{ id: 'sp', key: 'sorcerer:sorceryPoints', name: 'SP', current: 2, max: 2, reset: 'long' }],
    });
    const f = makeConnCtx(room, { playerId: 'p1', all: true });

    withSeq([0.5, 0.5, 0.5, 0.5], () =>
      f.invoke('spell:cast', {
        mapId: 'm1',
        tokenId: 't1',
        spellKey: 'XPHB:Chromatic Orb',
        targetIds: ['t2'],
        slotLevel: 1,
        metamagic: { key: SEEKING_SPELL_KEY },
      })
    );
    const leap = leapOffers(room.code)[0]!;
    expect(leap).toBeDefined();
    withSeq([0], () =>
      f.invoke('prompt:respond', { id: leap.id, response: { kind: 'leap', targetId: second.id } })
    );
    expect(seekingOffers(room.code)).toHaveLength(1);
    f.invoke('prompt:respond', {
      id: seekingOffers(room.code)[0]!.id,
      response: { kind: 'seekingReroll', use: false },
    });
  });
});

describe('Chromatic Orb: отскок', () => {
  it('совпадение d8 предлагает другую цель в 30 фт и бьёт её заново', () => {
    const { room, f, caster, first, second } = setup();
    // d20=11 — попадание; 3d8 = 5,5,5 — дубли.
    cast(room, f, caster, first, [0.5, 0.5, 0.5, 0.5]);
    const offers = leapOffers(room.code);
    expect(offers).toHaveLength(1);
    expect(offers[0]!.candidates.map((c) => c.id)).toEqual(['second']);
    expect(offers[0]!.leapsLeft).toBe(1);

    const original = Math.random;
    Math.random = () => 0.5; // попадание и новый дубль, но бюджет уже исчерпан
    try {
      f.invoke('prompt:respond', {
        id: offers[0]!.id,
        response: { kind: 'leap', targetId: 'second' },
      });
    } finally {
      Math.random = original;
    }
    expect(second.hpCurrent).toBe(35);
    expect(leapOffers(room.code)).toHaveLength(0);
  });

  it('видит совпадения на всех d8 апкаста, а не только на базовых', () => {
    const { room, f, caster, first } = setup();
    // 1-й круг: 5,1,3; апкаст-термы: 5,2,2 — совпадения вне первого терма.
    cast(room, f, caster, first, [0.5, 0.5, 0.1, 0.3, 0.5, 0.2, 0.2], 4);
    const offers = leapOffers(room.code);
    expect(offers).toHaveLength(1);
    expect(offers[0]!.leapsLeft).toBe(4);
    f.invoke('prompt:respond', { id: offers[0]!.id, response: { kind: 'leap', targetId: null } });
  });

  it('без совпадения d8 отскока нет', () => {
    const { room, f, caster, first } = setup();
    // d20=11; 3d8 = 1,3,5 — дублей нет.
    cast(room, f, caster, first, [0.5, 0.1, 0.3, 0.5]);
    expect(leapOffers(room.code)).toHaveLength(0);
  });

  it('Empowered перебрасывает кубы до проверки отскока: дубли можно убрать', () => {
    const { room, f, caster, first } = setup();
    withEmpowered(room);
    cast(room, f, caster, first, [0.5, 0.5, 0.5, 0.5]);
    expect(first.hpCurrent).toBe(50);
    expect(leapOffers(room.code)).toHaveLength(0);
    const offer = damageOffers(room.code)[0]!;
    expect(offer.dice).toHaveLength(3);
    // Новые d8: 1,2,3 — дублей нет, отскока не будет.
    withSeq([0, 0.2, 0.4], () =>
      f.invoke('prompt:respond', {
        id: offer.id,
        response: {
          kind: 'damageReroll',
          dice: offer.dice.map((die) => ({ term: die.term, index: die.index })),
        },
      })
    );
    expect(first.hpCurrent).toBe(43);
    expect(leapOffers(room.code)).toHaveLength(0);
  });

  it('отказ от Empowered на первом уроне — на отскоке он предлагается снова', () => {
    const { room, f, caster, first, second } = setup();
    withEmpowered(room);
    cast(room, f, caster, first, [0.5, 0.5, 0.5, 0.5]);
    const firstOffer = damageOffers(room.code)[0]!;
    f.invoke('prompt:respond', {
      id: firstOffer.id,
      response: { kind: 'damageReroll', dice: null },
    });
    const leap = leapOffers(room.code)[0]!;
    expect(leap).toBeDefined();

    withSeq([0.5, 0.5, 0.5, 0.5], () =>
      f.invoke('prompt:respond', { id: leap.id, response: { kind: 'leap', targetId: second.id } })
    );
    // Empowered не был использован — на отскоке окно появляется снова.
    expect(damageOffers(room.code)).toHaveLength(1);
    f.invoke('prompt:respond', { id: damageOffers(room.code)[0]!.id, response: { kind: 'damageReroll', dice: null } });
  });

  it('Seeking Spell не использован — предлагается после промаха отскока', () => {
    const { room, f, caster, first, second } = setup();
    withSeeking(room);
    cast(room, f, caster, first, [0.5, 0.5, 0.5, 0.5], 1, true);
    const leap = leapOffers(room.code)[0]!;
    expect(leap).toBeDefined();

    // Отскок промахивается: d20=3, +5 < AC 10 — должно появиться Seeking.
    withSeq([0.1], () =>
      f.invoke('prompt:respond', { id: leap.id, response: { kind: 'leap', targetId: second.id } })
    );
    const seeking = seekingOffers(room.code);
    expect(seeking).toHaveLength(1);
    f.invoke('prompt:respond', { id: seeking[0]!.id, response: { kind: 'seekingReroll', use: false } });
  });

  it('Empowered может создать дубли — отскок открывается после переброса', () => {
    const { room, f, caster, first, second } = setup();
    withEmpowered(room);
    // 1,3,5 — без дублей; затем 7,7,5 — дубли.
    cast(room, f, caster, first, [0.5, 0, 0.25, 0.5]);
    const offer = damageOffers(room.code)[0]!;
    withSeq([0.75, 0.75], () =>
      f.invoke('prompt:respond', {
        id: offer.id,
        response: {
          kind: 'damageReroll',
          dice: offer.dice.slice(0, 2).map((die) => ({ term: die.term, index: die.index })),
        },
      })
    );
    expect(first.hpCurrent).toBe(31);
    const leap = leapOffers(room.code);
    expect(leap).toHaveLength(1);
    expect(leap[0]!.candidates.map((c) => c.id)).toEqual(['second']);
    // Отскок бьёт вторую цель; Empowered уже потрачен и больше не предлагается.
    withSeq([0.5, 0.5, 0.5, 0.5], () =>
      f.invoke('prompt:respond', { id: leap[0]!.id, response: { kind: 'leap', targetId: 'second' } })
    );
    expect(second.hpCurrent).toBe(35);
    expect(damageOffers(room.code)).toHaveLength(0);
  });
});
