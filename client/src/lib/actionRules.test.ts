import { describe, expect, it } from 'vitest';
import spellsData from 'shared/spellsData';
import {
  emptyTurnState,
  type Spell,
  type SpellDef,
  type Token,
} from 'shared/domain';
import { emptyResources } from 'shared/rules';
import { AUTOMATION_SPECS, materializeSpell } from 'shared/automation';
import {
  canSpendSlot,
  castLevelsForSpell,
  longCastInCombat,
  maxCastableForSpell,
  sortPanelSpells,
  spellHasEffects,
  spellPanelFiltered,
  spellSlotOf,
  spellCastInfo,
  selfCastPlan,
  type TurnContext,
} from './actionRules';

function makeSpell(over: Partial<Spell> & { automation?: string } = {}): SpellDef {
  const { automation: legacy, ...fields } = over;
  const meta: Spell = {
    key: 'XPHB:Fire Bolt',
    name: 'Fire Bolt',
    source: 'XPHB',
    level: 0,
    school: 'Evocation',
    time: [{ number: 1, unit: 'action' }],
    range: { type: 'ranged', distance: { type: 'feet', amount: 120 } },
    components: { v: true, s: true },
    duration: [{ type: 'instant' }],
    classes: ['wizard'],
    description: ['Описание'],
    damage: { dice: ['1d10'], types: ['fire'] },
    spellAttack: 'ranged',
    ...fields,
  };
  // Легаси-флаг `'manual'` — принудительная ручная запись без реестрового спека (красная метка).
  const spec = AUTOMATION_SPECS[meta.key];
  if (legacy === 'manual' && !spec) return { ...meta, automation: { primary: 'manual' as const } };
  if (spec) meta.name = spec.name;
  return materializeSpell(meta);
}

const outOfCombat: TurnContext = {
  combatActive: false,
  isActive: true,
  turn: undefined,
  ownTurn: undefined,
  incapacitated: false,
  controlled: true,
  restrictions: {},
};

describe('spellSlotOf', () => {
  it('раскладывает заклинания по секциям панели', () => {
    expect(spellSlotOf(makeSpell({ time: [{ number: 1, unit: 'action' }] }))).toBe('action');
    expect(spellSlotOf(makeSpell({ time: [{ number: 1, unit: 'bonus' }] }))).toBe('bonus');
    expect(spellSlotOf(makeSpell({ time: [{ number: 1, unit: 'reaction' }] }))).toBe('reaction');
    expect(spellSlotOf(makeSpell({ time: [{ number: 1, unit: 'minute' }] }))).toBe('other');
    // Pact of the Chain: долгий по данным Find Familiar кастуется действием.
    expect(spellSlotOf(makeSpell({ time: [{ number: 1, unit: 'hour' }] }), { actionCast: true })).toBe('action');
  });
});

describe('longCastInCombat', () => {
  it('долгие касты (1 мин и больше) в бою недоступны, вне боя — доступны', () => {
    const prayer = makeSpell({ time: [{ number: 10, unit: 'minute' }] });
    expect(longCastInCombat(prayer, true)).toBe(true);
    expect(longCastInCombat(prayer, false)).toBe(false);
    expect(longCastInCombat(makeSpell(), true)).toBe(false);
    // Pact of the Chain: Find Familiar действием — доступен и в бою.
    expect(longCastInCombat(prayer, true, { actionCast: true })).toBe(false);
  });
});

describe('spellPanelFiltered', () => {
  it('уровень: фокус/1–6 фильтруют, выше 6 — только «Все»', () => {
    expect(spellPanelFiltered(makeSpell({ level: 0 }), { combatActive: false, level: 0 })).toBe(true);
    expect(spellPanelFiltered(makeSpell({ level: 0 }), { combatActive: false, level: 1 })).toBe(false);
    expect(spellPanelFiltered(makeSpell({ level: 7 }), { combatActive: false, level: 6 })).toBe(false);
    expect(spellPanelFiltered(makeSpell({ level: 7 }), { combatActive: false, level: 'all' })).toBe(true);
  });

  it('в бою скрыты долгие касты и manual-метка; вне боя и byDesign — видны', () => {
    const long = makeSpell({ key: 'XPHB:Prayer of Healing', time: [{ number: 10, unit: 'minute' }] });
    expect(spellPanelFiltered(long, { combatActive: true, level: 'all' })).toBe(false);
    expect(spellPanelFiltered(long, { combatActive: false, level: 'all' })).toBe(true);

    const manual = makeSpell({ key: 'XPHB:Phantasmal Force', automation: 'manual' });
    expect(spellPanelFiltered(manual, { combatActive: true, level: 'all' })).toBe(false);
    expect(spellPanelFiltered(manual, { combatActive: false, level: 'all' })).toBe(true);

    const byDesign = makeSpell({ key: 'XPHB:Charm Monster', automation: 'manual' });
    expect(spellPanelFiltered(byDesign, { combatActive: true, level: 'all' })).toBe(true);
  });
});

describe('maxCastableForSpell', () => {
  it('у персонажа — по ячейкам ресурсов, у монстра — по ячейкам статблока', () => {
    const spell = makeSpell({ level: 2 });
    const resources = {
      ...emptyResources(),
      spellSlots: [
        { level: 1, current: 1, max: 1 },
        { level: 3, current: 1, max: 1 },
      ],
    };
    expect(maxCastableForSpell(spell, { isCharacter: true, resources, token: undefined })).toBe(3);

    const token = {
      statblock: { spellcasting: { ability: 'wis', slots: [{ level: 2, current: 0, max: 1 }] } },
    } as unknown as Token;
    expect(maxCastableForSpell(spell, { isCharacter: false, resources: null, token })).toBe(0);
  });
});

describe('spellCastInfo', () => {
  it('фокус: без круга и апкаста', () => {
    const info = spellCastInfo(makeSpell(), 0, {
      isCharacter: true,
      resources: emptyResources(),
      token: undefined,
      classes: [],
    });
    expect(info.isCantrip).toBe(true);
    expect(info.canCast).toBe(true);
    expect(info.slotLevel).toBeUndefined();
    expect(info.levels).toEqual([]);
    expect(info.multi).toBe(false);
  });

  it('Shillelagh: без строки урона — кости данных это кость оружия', () => {
    const shillelagh = spellsData.spells.find((s) => s.key === 'XPHB:Shillelagh') as Spell;
    const info = spellCastInfo(shillelagh, 0, {
      isCharacter: true,
      resources: emptyResources(),
      token: undefined,
      classes: [{ className: 'druid', level: 5 }],
    });
    expect(info.expression).toBeNull();
    expect(info.damageText).toBeNull();
  });

  it('левел-спелл: круг ограничен ячейками, область определяется areaSpec', () => {
    const spell = makeSpell({
      level: 3,
      areaSpec: { shape: 'sphere', size: 20 },
      area: ['S'],
      save: ['dex'],
      spellAttack: undefined,
    });
    const withoutSlots = spellCastInfo(spell, 3, {
      isCharacter: true,
      resources: emptyResources(),
      token: undefined,
      classes: [],
    });
    expect(withoutSlots.canCast).toBe(false);
    expect(withoutSlots.area).toBe(true);

    const resources = {
      ...emptyResources(),
      spellSlots: [{ level: 3, current: 1, max: 1 }],
    };
    const withSlot = spellCastInfo(spell, 3, { isCharacter: true, resources, token: undefined, classes: [] });
    expect(withSlot.canCast).toBe(true);
    expect(withSlot.levels).toEqual([3]);
  });

  it('Chain Lightning: выбирается только первая цель — скачки авто (не multi)', () => {
    const spell = spellsData.spells.find((s) => s.key === 'XPHB:Chain Lightning') as Spell;
    const resources = { ...emptyResources(), spellSlots: [{ level: 6, current: 1, max: 1 }] };
    const info = spellCastInfo(spell, 6, {
      isCharacter: true,
      resources,
      token: undefined,
      classes: [{ className: 'wizard', level: 11 }],
    });
    expect(info.multi).toBe(false);
    expect(info.projectiles).toBe(1);
    expect(info.damageText).toBeTruthy();
  });

  it('Steel Wind Strike: до 5 разных целей (multi targets), потом телепорт', () => {
    const spell = spellsData.spells.find((s) => s.key === 'XPHB:Steel Wind Strike') as Spell;
    const resources = { ...emptyResources(), spellSlots: [{ level: 5, current: 1, max: 1 }] };
    const info = spellCastInfo(spell, 5, {
      isCharacter: true,
      resources,
      token: undefined,
      classes: [{ className: 'wizard', level: 9 }],
    });
    expect(info.multi).toBe(true);
    expect(info.multiKind).toBe('targets');
    expect(info.multiCount).toBe(5);
  });

  it('в меню кругов только ячейки в наличии (без пустых)', () => {
    const spell = makeSpell({ level: 1 });
    const resources = {
      ...emptyResources(),
      spellSlots: [
        { level: 1, current: 0, max: 2 },
        { level: 2, current: 1, max: 1 },
      ],
    };
    const info = spellCastInfo(spell, 1, { isCharacter: true, resources, token: undefined, classes: [] });
    expect(info.levels).toEqual([2]);
    expect(info.canCast).toBe(true);
  });
});

describe('castLevelsForSpell', () => {
  it('ячейки статблока монстра', () => {
    const token = {
      statblock: {
        spellcasting: {
          slots: [
            { level: 1, current: 0, max: 1 },
            { level: 2, current: 1, max: 1 },
          ],
        },
      },
    } as unknown as Token;
    expect(castLevelsForSpell(makeSpell({ level: 1 }), { isCharacter: false, resources: null, token })).toEqual([2]);
  });
});

describe('spellCastInfo: мульти-цели', () => {
  const caster = {
    isCharacter: true,
    resources: { ...emptyResources(), spellSlots: [{ level: 3, current: 1, max: 1 }] },
    token: undefined,
    classes: [],
  };

  it('Mass Healing Word: до 6 существ', () => {
    const spell = makeSpell({
      key: 'XPHB:Mass Healing Word',
      name: 'Mass Healing Word',
      level: 3,
      spellAttack: undefined,
      healing: true,
      damage: { dice: ['2d4'], types: [] },
    });
    const info = spellCastInfo(spell, 3, caster);
    expect(info.multi).toBe(true);
    expect(info.multiCount).toBe(6);
    expect(info.multiKind).toBe('targets');
  });

  it('Scorching Ray: снаряды (повторы допустимы)', () => {
    const spell = makeSpell({
      key: 'XPHB:Scorching Ray',
      name: 'Scorching Ray',
      level: 2,
      description: ['You create three rays of fire.'],
      damage: { dice: ['2d6'], types: ['fire'] },
      attacks: 3,
    });
    const info = spellCastInfo(spell, 2, caster);
    expect(info.multi).toBe(true);
    expect(info.multiCount).toBe(3);
    expect(info.multiKind).toBe('projectiles');
  });

  it('Hold Person: +1 цель за круг выше 2-го', () => {
    const spell = makeSpell({
      key: 'XPHB:Hold Person',
      name: 'Hold Person',
      level: 2,
      spellAttack: undefined,
      upcast: { above: 2, targets: 1 },
    });
    const upcast = spellCastInfo(spell, 3, caster);
    expect(upcast.multi).toBe(true);
    expect(upcast.multiCount).toBe(2);
    expect(upcast.multiKind).toBe('targets');
    expect(spellCastInfo(spell, 2, caster).multi).toBe(false);
  });
});

describe('canSpendSlot', () => {
  it('вне боя — всегда; в чужой ход действие закрыто, реакция — по своему ходу', () => {
    expect(canSpendSlot(outOfCombat, 'action', 'attack')).toBe(true);

    const turn = { ...emptyTurnState(30), actionUsed: true };
    const ctx: TurnContext = {
      combatActive: true,
      isActive: true,
      turn,
      ownTurn: undefined,
      incapacitated: false,
      controlled: true,
      restrictions: {},
    };
    expect(canSpendSlot(ctx, 'action', 'attack')).toBe(false);
    expect(canSpendSlot(ctx, 'reaction', 'attack')).toBe(true);

    const offTurn: TurnContext = { ...ctx, isActive: false, turn: undefined, ownTurn: turn };
    expect(canSpendSlot(offTurn, 'action', 'attack')).toBe(false);
    expect(canSpendSlot(offTurn, 'reaction', 'attack')).toBe(true);
  });

  it('учитывает ограничения эффектов: Slow, noBonus, доп. действия', () => {
    const slow: TurnContext = {
      combatActive: true,
      isActive: true,
      turn: { ...emptyTurnState(30), actionUsed: true, attacksRemaining: 1 },
      ownTurn: undefined,
      incapacitated: false,
      controlled: true,
      restrictions: { oneAttackOnly: true },
    };
    expect(canSpendSlot(slow, 'action', 'attack')).toBe(false);

    const noBonus: TurnContext = {
      ...slow,
      turn: emptyTurnState(30),
      restrictions: { noBonus: true },
    };
    expect(canSpendSlot(noBonus, 'bonus', 'dash')).toBe(false);

    const hasted: TurnContext = {
      ...slow,
      turn: { ...emptyTurnState(30), actionUsed: true, extraActions: 1 },
      restrictions: {},
    };
    expect(canSpendSlot(hasted, 'action', 'attack')).toBe(true);
  });
});

describe('spellHasEffects', () => {
  it('прямые эффекты, аура и триггеры зоны — да; чистый урон — нет', () => {
    expect(spellHasEffects(makeSpell({ key: 'XPHB:Bless', name: 'Bless', level: 1 }))).toBe(true);
    expect(spellHasEffects(makeSpell({ key: 'XPHB:Hunger of Hadar', name: 'Hunger of Hadar', level: 3 }))).toBe(true);
    expect(spellHasEffects(makeSpell({ key: 'XPHB:Spirit Guardians', name: 'Spirit Guardians', level: 3 }))).toBe(true);
    expect(spellHasEffects(makeSpell())).toBe(false);
    expect(spellHasEffects(makeSpell({ key: 'XPHB:Fireball', name: 'Fireball', level: 3 }))).toBe(false);
  });
});

describe('sortPanelSpells', () => {
  it('сначала с эффектами, затем авто-механика, красные — в конце; внутри круг и название', () => {
    const fireBolt = makeSpell();
    const fireball = makeSpell({ key: 'XPHB:Fireball', name: 'Fireball', level: 3 });
    const lightning = makeSpell({ key: 'XPHB:Lightning Bolt', name: 'Lightning Bolt', level: 3 });
    const bless = makeSpell({ key: 'XPHB:Bless', name: 'Bless', level: 1 });
    const hypnotic = makeSpell({ key: 'XPHB:Hypnotic Pattern', name: 'Hypnotic Pattern', level: 3 });
    const manual = makeSpell({ key: 'XPHB:Detect Magic', name: 'Detect Magic', level: 1, automation: 'manual' });

    const sorted = sortPanelSpells([manual, fireball, hypnotic, fireBolt, lightning, bless]);
    expect(sorted.map((s) => s.name)).toEqual([
      'Bless',
      'Hypnotic Pattern',
      'Fire Bolt',
      'Fireball',
      'Lightning Bolt',
      'Detect Magic',
    ]);
    expect(sortPanelSpells([])).toEqual([]);
  });
});

describe('selfCastPlan', () => {
  const resources = {
    ...emptyResources(),
    spellSlots: [1, 2, 3].map((level) => ({ level, current: 1, max: 1 })),
  };
  const caster = { isCharacter: true, resources, token: undefined, classes: [] };
  const spell = (key: string): Spell => spellsData.spells.find((s) => s.key === key) as Spell;

  it('self-спелл кастуется без targetIds', () => {
    expect(selfCastPlan(spell('XPHB:Shield'), caster)).toEqual({ slotLevel: 1, targetSelf: false });
  });

  it('касание/дальность по существу — на себя через targetIds', () => {
    expect(selfCastPlan(spell('XPHB:Cure Wounds'), caster)).toEqual({ slotLevel: 1, targetSelf: true });
    expect(selfCastPlan(spell('XPHB:Healing Word'), caster)).toEqual({ slotLevel: 1, targetSelf: true });
    expect(selfCastPlan(spell('XPHB:Invisibility'), caster)).toEqual({ slotLevel: 2, targetSelf: true });
  });

  it('область, мультицель и телепорт не кастуются на себя', () => {
    expect(selfCastPlan(spell('XPHB:Fireball'), caster)).toBeNull();
    expect(selfCastPlan(spell('XPHB:Mass Healing Word'), caster)).toBeNull();
    expect(selfCastPlan(spell('XPHB:Misty Step'), caster)).toBeNull();
  });
});
