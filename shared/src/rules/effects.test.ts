import { describe, expect, it } from 'vitest';
import {
  attackRollParts,
  checkRollParts,
  combineRollMode,
  combineRollParts,
  concentrationDc,
  critDamageRollParts,
  critThresholdFor,
  concentratingEffects,
  conditionImmunities,
  damageLinks,
  damageReduceTriggers,
  damageRollParts,
  deathSaveAdvantage,
  effectDefenses,
  effectDurationParts,
  effectSummaryParts,
  effectTriggersOn,
  elementalBaneTriggers,
  elementalBaneTypes,
  endsOn,
  endsOnAny,
  evalModifierValue,
  hasConcentration,
  healBlocked,
  ignoresDifficultTerrain,
  immuneToSpeedReduction,
  isBanished,
  isDiceValue,
  linksDamage,
  magicalDamageType,
  magicWeaponAttacks,
  maximizeHealing,
  maximizesHitDice,
  modifiedValue,
  repeatSaveOf,
  restrictionsFor,
  retaliationTriggers,
  rollParts,
  savedAgainst,
  saveConditionReactionOf,
  saveRollParts,
  takesExtraDamageTriggers,
  triggerOn,
  wardReactionOf,
  withRollParts,
} from './effects';
import { automationForSpell, spellAutomated } from './automation';
import { materializeSpell } from '../automation';
import type { SpellDef } from './automation';
import spellsRaw from '../data/spells.json';
import { normalizeEffects } from '../normalize/effects';
import type { Spell } from './spells';
import { effectFieldsFromDef, type AutomationEffect } from '../domain/automation';
import type { EffectInstance, Modifier } from '../domain/effects';

let seq = 0;
const mod = (partial: Omit<Modifier, 'id'>): Modifier => ({ id: `m${++seq}`, ...partial });

const effect = (partial: Partial<EffectInstance>): EffectInstance => ({
  id: `e${++seq}`,
  name: 'Effect',
  duration: { type: 'concentration' },
  modifiers: [],
  ...partial,
});

describe('значения модификаторов', () => {
  it('числа и формулы с характеристиками', () => {
    expect(evalModifierValue(5)).toBe(5);
    expect(evalModifierValue('13+dex', { dex: 16 })).toBe(16);
    expect(evalModifierValue('dex+2', { dex: 8 })).toBe(1);
    expect(evalModifierValue('-2')).toBe(-2);
    expect(evalModifierValue('1d4', { dex: 10 })).toBe(0);
  });

  it('кости распознаются отдельно', () => {
    expect(isDiceValue('1d4')).toBe(true);
    expect(isDiceValue('-2d6')).toBe(true);
    expect(isDiceValue('13+dex')).toBe(false);
    expect(isDiceValue(3)).toBe(false);
  });
});

describe('части броска', () => {
  it('собирает слагаемые, кости и преимущество', () => {
    const parts = rollParts([
      mod({ target: 'attack', mode: 'add', value: 2 }),
      mod({ target: 'attack', mode: 'add', value: '1d4' }),
      mod({ target: 'attack', mode: 'advantage' }),
    ]);
    expect(parts).toEqual({ flat: 2, dice: ['1d4'], mode: 'a' });
  });

  it('преимущество и помеха взаимно гасятся при объединении', () => {
    const combined = combineRollParts([
      { flat: 1, dice: [], mode: 'a' },
      { flat: 0, dice: ['1d4'], mode: 'd' },
    ]);
    expect(combined.flat).toBe(1);
    expect(combined.dice).toEqual(['1d4']);
    expect(combined.mode).toBeUndefined();
  });

  it('5e: два преимущества и одна помеха — обычный бросок', () => {
    const parts = rollParts([
      mod({ target: 'attack', mode: 'advantage' }),
      mod({ target: 'attack', mode: 'advantage' }),
      mod({ target: 'attack', mode: 'disadvantage' }),
    ]);
    expect(parts.mode).toBeUndefined();
  });

  it('дописывает части к выражению броска', () => {
    expect(withRollParts('d20+5', { flat: 2, dice: ['1d4'], mode: 'a' })).toBe('d20+5+2+1d4');
    expect(withRollParts('d6', { flat: -1, dice: ['-1d4'] })).toBe('d6-1-1d4');
    expect(withRollParts('d20', { flat: 0, dice: [] })).toBe('d20');
  });
});

describe('атака: эффекты атакующего и защитника', () => {
  it('Blur на защитнике даёт помеху атакующему', () => {
    const blur = effect({ modifiers: [mod({ target: 'attack', mode: 'disadvantage' })] });
    expect(attackRollParts(undefined, [blur], { rangeType: 'melee' }).mode).toBe('d');
  });

  it('Faerie Fire на защитнике даёт преимущество атакующему', () => {
    const faerie = effect({ modifiers: [mod({ target: 'attack', mode: 'advantage' })] });
    expect(attackRollParts([], [faerie], {}).mode).toBe('a');
  });

  it('direction разделяет свои атаки и атаки по носителю (Reckless Attack)', () => {
    const own = effect({ modifiers: [mod({ target: 'attack', mode: 'advantage', filter: { direction: 'self' } })] });
    const against = effect({ modifiers: [mod({ target: 'attack', mode: 'advantage', filter: { direction: 'against' } })] });
    expect(attackRollParts([own], undefined, {}).mode).toBe('a');
    expect(attackRollParts([against], undefined, {}).mode).toBeUndefined();
    expect(attackRollParts(undefined, [against], {}).mode).toBe('a');
    expect(attackRollParts(undefined, [own], {}).mode).toBeUndefined();
  });

  it('Bless добавляет 1d4 к попаданию', () => {
    const bless = effect({ modifiers: [mod({ target: 'attack', mode: 'add', value: '1d4' })] });
    const parts = attackRollParts([bless], undefined, {});
    expect(parts.dice).toEqual(['1d4']);
  });

  it('targetId-фильтр (Hex) действует только по метке', () => {
    const hex = effect({
      modifiers: [mod({ target: 'damage', mode: 'add', value: '1d6', filter: { targetId: 't2' } })],
    });
    expect(damageRollParts([hex], { targetId: 't2' }).dice).toEqual(['1d6']);
    expect(damageRollParts([hex], { targetId: 't3' }).dice).toEqual([]);
    expect(damageRollParts([hex], {}).dice).toEqual([]);
  });

  it('фильтр по типу атакующего (Protection from Evil and Good)', () => {
    const prot = effect({
      modifiers: [
        mod({
          target: 'attack',
          mode: 'disadvantage',
          filter: { direction: 'against', creatureTypes: ['fiend', 'undead'] },
        }),
      ],
    });
    expect(attackRollParts(undefined, [prot], { attackerType: 'fiend' }).mode).toBe('d');
    expect(attackRollParts(undefined, [prot], { attackerType: 'dragon' }).mode).toBeUndefined();
    expect(attackRollParts(undefined, [prot], {}).mode).toBeUndefined();
  });

  it('targetTypes / excludeTargetTypes: бонус против типа цели', () => {
    const giantSlayer = effect({
      modifiers: [
        mod({ target: 'damage', mode: 'add', value: '2d8force', filter: { targetTypes: ['giant'] } }),
        mod({ target: 'damage', mode: 'add', value: '1d8force', filter: { excludeTargetTypes: ['giant'] } }),
      ],
    });
    expect(damageRollParts([giantSlayer], { targetType: 'giant' }).dice).toEqual(['2d8force']);
    expect(damageRollParts([giantSlayer], { targetType: 'humanoid' }).dice).toEqual(['1d8force']);
    expect(damageRollParts([giantSlayer], {}).dice).toEqual(['1d8force']);
  });

  it('crit / nat20: крит-бонус только на крите или только на натуральной 20', () => {
    const mace = effect({
      modifiers: [mod({ target: 'damage', mode: 'add', value: '14bludgeoning', filter: { crit: true, nat20: true } })],
    });
    expect(damageRollParts([mace], { crit: false, nat20: false }).dice).toEqual([]);
    expect(damageRollParts([mace], { crit: true, nat20: false }).dice).toEqual([]);
    expect(damageRollParts([mace], { crit: true, nat20: true }).dice).toEqual(['14bludgeoning']);
  });

  it('critDamageRollParts: только крит-бонусы, обычные модификаторы не дублируются', () => {
    const weapon = effect({
      modifiers: [
        mod({ target: 'damage', mode: 'add', value: 2, filter: { weapon: true } }),
        mod({ target: 'damage', mode: 'add', value: '1d6cold', filter: { weapon: true } }),
        mod({ target: 'damage', mode: 'add', value: '7bludgeoning', filter: { weapon: true, crit: true } }),
      ],
    });
    const crit = critDamageRollParts([weapon], { weapon: true, crit: true, nat20: true });
    expect(crit.flat).toBe(0);
    expect(crit.dice).toEqual(['7bludgeoning']);
    expect(critDamageRollParts(undefined, { weapon: true, crit: true })).toEqual({ flat: 0, dice: [] });
  });
});

describe('critThresholdFor', () => {
  it('берёт минимальный порог крита для своего оружия', () => {
    const kas = effect({ critThreshold: 19, critThresholdWeapons: ['XPHB:Longsword'] });
    expect(critThresholdFor([kas], 'XPHB:Longsword')).toBe(19);
    expect(critThresholdFor([kas], 'XPHB:Greatsword')).toBe(20);
    expect(critThresholdFor([kas], undefined)).toBe(20);
    expect(critThresholdFor([effect({ critThreshold: 18 }), kas], 'XPHB:Longsword')).toBe(18);
    expect(critThresholdFor(undefined)).toBe(20);
  });
});

describe('спасброски', () => {
  it('модификатор действует только на свою характеристику', () => {
    const bless = effect({ modifiers: [mod({ target: 'save', mode: 'add', value: '1d4' })] });
    expect(saveRollParts([bless], 'con').dice).toEqual(['1d4']);
    const dexOnly = effect({ modifiers: [mod({ target: 'save', mode: 'add', value: 2, filter: { ability: 'dex' } })] });
    expect(saveRollParts([dexOnly], 'dex').flat).toBe(2);
    expect(saveRollParts([dexOnly], 'con').flat).toBe(0);
  });

  it('фильтр по списку состояний (Aura of Purity): совпадение с любым', () => {
    const aura = effect({
      modifiers: [mod({ target: 'save', mode: 'advantage', filter: { conditions: ['blinded', 'stunned'] } })],
    });
    expect(saveRollParts([aura], 'wis', undefined, 'stunned').mode).toBe('a');
    expect(saveRollParts([aura], 'wis', undefined, 'blinded').mode).toBe('a');
    expect(saveRollParts([aura], 'wis', undefined, 'poisoned').mode).toBeUndefined();
    expect(saveRollParts([aura], 'wis').mode).toBeUndefined();
  });

  it('флаги Beacon of Hope: максимум лечения и death-сейвы', () => {
    const beacon = effect({
      triggers: [
        { on: 'healReceived', maximizeHeal: true },
        { on: 'deathSave', rollMode: 'advantage' },
      ],
    });
    expect(maximizeHealing([beacon])).toBe(true);
    expect(deathSaveAdvantage([beacon])).toBe(true);
    expect(maximizeHealing([])).toBe(false);
    expect(deathSaveAdvantage(undefined)).toBe(false);
  });

  it('Potion of Vitality: максимум лечения только для потраченных костей хитов', () => {
    const vitality = effect({ maximizeHitDice: true });
    expect(maximizesHitDice([vitality])).toBe(true);
    expect(maximizesHitDice([])).toBe(false);
    expect(maximizesHitDice(undefined)).toBe(false);
    expect(maximizeHealing([vitality])).toBe(false);
  });

  it('Chill Touch: запрет восстановления HP и его сводка', () => {
    const chill = effect({ triggers: [{ on: 'healReceived', preventHeal: true }] });
    expect(healBlocked([chill])).toBe(true);
    expect(healBlocked([])).toBe(false);
    expect(healBlocked(undefined)).toBe(false);
    expect(effectSummaryParts(chill).some((p) => p.key === 'domain.effect.noHeal')).toBe(true);
  });
});

describe('производные значения', () => {
  it('set — нижняя граница, add и multiply складываются', () => {
    const mageArmor = effect({ modifiers: [mod({ target: 'ac', mode: 'set', value: '13+dex' })] });
    expect(modifiedValue(12, [mageArmor], 'ac', {}, { dex: 16 })).toBe(16);
    expect(modifiedValue(15, [mageArmor], 'ac', {}, { dex: 12 })).toBe(15);
    const haste = effect({
      modifiers: [
        mod({ target: 'ac', mode: 'add', value: 2 }),
        mod({ target: 'speed', mode: 'multiply', value: 2 }),
      ],
    });
    const longstrider = effect({ modifiers: [mod({ target: 'speed', mode: 'add', value: 10 })] });
    expect(modifiedValue(10, [haste], 'ac')).toBe(12);
    expect(modifiedValue(30, [haste, longstrider], 'speed')).toBe(80);

    // Нижняя граница add (Пение клинка: +1 к AC даже при Инт ≤ 10).
    const song = effect({ modifiers: [mod({ target: 'ac', mode: 'add', value: 'int', min: 1 })] });
    expect(modifiedValue(10, [song], 'ac', {}, { int: 10 })).toBe(11);
    expect(modifiedValue(10, [song], 'ac', {}, { int: 8 })).toBe(11);
    expect(modifiedValue(10, [song], 'ac', {}, { int: 18 })).toBe(14);

    // Дробный множитель (Slow/Spirit Guardians): 0.5 не округляется до 1.
    const slow = effect({ modifiers: [mod({ target: 'speed', mode: 'multiply', value: 0.5 })] });
    expect(modifiedValue(30, [slow], 'speed')).toBe(15);
  });

  it('защиты из эффектов', () => {
    const stoneskin = effect({
      modifiers: [
        mod({ target: 'damage', mode: 'resistance', value: 0, filter: { damageType: 'slashing' } }),
        mod({ target: 'damage', mode: 'resistance', value: 0, filter: { damageType: 'piercing' } }),
      ],
    });
    const defenses = effectDefenses([stoneskin]);
    expect(defenses.map((d) => `${d.type}:${d.damageType}`)).toEqual(['resistance:slashing', 'resistance:piercing']);
  });

  it('условный AC и условные защиты по контексту атаки', () => {
    const shield = effect({
      modifiers: [mod({ target: 'ac', mode: 'add', value: 2, filter: { attackType: 'ranged' } })],
    });
    expect(modifiedValue(15, [shield], 'ac', { attackType: 'ranged', rangeType: 'ranged', weapon: true })).toBe(17);
    expect(modifiedValue(15, [shield], 'ac', { attackType: 'melee', rangeType: 'melee', weapon: true })).toBe(15);
    expect(modifiedValue(15, [shield], 'ac')).toBe(15);

    const missile = effect({
      modifiers: [mod({ target: 'damage', mode: 'resistance', value: 0, filter: { attackType: 'ranged', weapon: true } })],
    });
    const keys = (ctx?: Parameters<typeof effectDefenses>[1]) =>
      effectDefenses([missile], ctx).map((d) => `${d.type}:${d.damageType}`);
    // Без контекста условная защита не действует; с контекстом — только ranged-оружие.
    expect(keys()).toEqual([]);
    expect(keys({ attackType: 'ranged', weapon: true })).toEqual(['resistance:*']);
    expect(keys({ attackType: 'melee', weapon: true })).toEqual([]);
    expect(keys({ attackType: 'ranged', weapon: false })).toEqual([]);
  });
});

describe('концентрация', () => {
  it('СЛ спасброска — 10 или половина урона', () => {
    expect(concentrationDc(0)).toBe(10);
    expect(concentrationDc(18)).toBe(10);
    expect(concentrationDc(21)).toBe(10);
    expect(concentrationDc(22)).toBe(11);
    expect(concentrationDc(100)).toBe(50);
  });

  it('концентрация ищется по источнику', () => {
    const a = effect({ concentration: true, sourceId: 'token-a' });
    const b = effect({ concentration: true, sourceId: 'token-b' });
    expect(concentratingEffects([a, b], 'token-a').map((e) => e.id)).toEqual([a.id]);
    expect(hasConcentration([a, b], 'token-b')).toBe(true);
    expect(hasConcentration([a], 'token-c')).toBe(false);
  });

  it('структурные части длительности', () => {
    expect(effectDurationParts({ type: 'rounds', rounds: 3 })).toEqual({
      key: 'domain.effect.duration.rounds',
      params: { n: 3 },
    });
    expect(effectDurationParts({ type: 'untilSave', ability: 'wis', dc: 13, timing: 'start' }).key).toBe(
      'domain.effect.duration.untilSaveStart'
    );
    expect(effectDurationParts({ type: 'untilSave', ability: 'wis', dc: 13, timing: 'end' }).key).toBe(
      'domain.effect.duration.untilSaveEnd'
    );
    expect(effectDurationParts({ type: 'endOfTurn', of: 'target' }).key).toBe('domain.effect.duration.endOfTurnTarget');
    expect(effectDurationParts({ type: 'endOfTurn', of: 'source' }).key).toBe(
      'domain.effect.duration.endOfTurnSourceStart'
    );
    expect(effectDurationParts({ type: 'concentration' })).toEqual({ key: 'domain.effect.duration.concentration' });
    expect(effectDurationParts({ type: 'permanent' }).key).toBe('domain.effect.duration.permanent');
  });
});

describe('проверки с эффектами (checkRollParts)', () => {
  it('преимущество по характеристике и флэт по навыку — только при совпадении фильтра', () => {
    const enhance = effect({ modifiers: [mod({ target: 'check', mode: 'advantage', filter: { ability: 'str' } })] });
    expect(checkRollParts([enhance], { ability: 'str' }).mode).toBe('a');
    expect(checkRollParts([enhance], { ability: 'dex' }).mode).toBeUndefined();

    const passTrace = effect({
      modifiers: [mod({ target: 'check', mode: 'add', value: 10, filter: { skill: 'stealth' } })],
    });
    expect(checkRollParts([passTrace], { ability: 'dex', skill: 'stealth' })).toMatchObject({ flat: 10 });
    expect(checkRollParts([passTrace], { ability: 'dex', skill: 'athletics' })).toMatchObject({ flat: 0 });
  });

  it('фильтр спасброска по состоянию (Protection from Poison) и связи урона (Warding Bond)', () => {
    const pp = effect({ modifiers: [mod({ target: 'save', mode: 'advantage', filter: { conditions: ['poisoned'] } })] });
    expect(saveRollParts([pp], 'con', undefined, 'poisoned').mode).toBe('a');
    expect(saveRollParts([pp], 'con', undefined, 'frightened').mode).toBeUndefined();
    const bladesong = effect({
      modifiers: [
        mod({ target: 'save', mode: 'add', value: 'int', filter: { ability: 'con', concentration: true } }),
      ],
    });
    expect(saveRollParts([bladesong], 'con', { int: 16 }, undefined, false, true).flat).toBe(3);
    expect(saveRollParts([bladesong], 'con', { int: 16 }, undefined, false, false).flat).toBe(0);
    expect(saveRollParts([bladesong], 'con', { int: 16 }).flat).toBe(0);
    const wb = effect({ sourceId: 't2', triggers: [{ on: 'damaged', redirect: 'linked' }] });
    expect(damageLinks([wb])).toEqual(['t2']);
    expect(effectSummaryParts(wb)).toEqual([{ key: 'domain.effect.damageLink' }]);

    const marker = effect({ saveMarker: true, sourceId: 'c1', sourceKey: 'XPHB:Eyebite', hidden: true });
    expect(savedAgainst([marker], 'c1', 'XPHB:Eyebite')).toBe(true);
    expect(savedAgainst([marker], 'c2', 'XPHB:Eyebite')).toBe(false);
    expect(savedAgainst([], 'c1', 'XPHB:Eyebite')).toBe(false);
  });

  it('Magic Weapon: флаг магического оружия и подмена физтипа', () => {
    const mw = effect({ magicWeapon: true });
    expect(magicWeaponAttacks([mw])).toBe(true);
    expect(magicWeaponAttacks([])).toBe(false);
    expect(effectSummaryParts(mw)).toEqual([{ key: 'domain.effect.magicWeapon' }]);
    expect(magicalDamageType('slashing')).toBe('magicalSlashing');
    expect(magicalDamageType('piercing')).toBe('magicalPiercing');
    expect(magicalDamageType('bludgeoning')).toBe('magicalBludgeoning');
    expect(magicalDamageType('fire')).toBe('fire');
    expect(magicalDamageType(undefined)).toBeUndefined();
  });

  it('combineRollMode: преимущество эффекта гасится помехой игрока', () => {
    expect(combineRollMode({ flat: 0, dice: [], mode: 'a' }, 'd')).toBeUndefined();
    expect(combineRollMode({ flat: 0, dice: [], mode: 'a' }, 'a')).toBe('a');
    expect(combineRollMode({ flat: 0, dice: [] }, 'd')).toBe('d');
    expect(combineRollMode({ flat: 0, dice: [] }, null)).toBeUndefined();
  });
});

describe('effectSummaryParts (тултипы)', () => {
  it('преимущество по цели и метка Hex', () => {
    const faerie = effect({ modifiers: [mod({ target: 'attack', mode: 'advantage' })] });
    expect(effectSummaryParts(faerie)).toEqual([{ key: 'domain.effect.advAttackAgainst' }]);

    const hex = effect({
      modifiers: [mod({ target: 'damage', mode: 'add', value: '1d6', filter: { targetId: 't2' } })],
    });
    expect(effectSummaryParts(hex)).toEqual([{ key: 'domain.effect.addDamageMark', params: { value: '+1d6' } }]);
  });

  it('иммунитеты, скорость и триггеры (Freedom of Movement, Heroism)', () => {
    const fom = effect({
      conditionImmunities: ['paralyzed', 'restrained'],
      immuneToSpeedReduction: true,
      ignoresDifficultTerrain: true,
    });
    expect(effectSummaryParts(fom)).toEqual([
      { key: 'domain.effect.immuneTo', params: { condition: 'paralyzed' } },
      { key: 'domain.effect.immuneTo', params: { condition: 'restrained' } },
      { key: 'domain.effect.noSpeedReduction' },
      { key: 'domain.effect.ignoreDifficult' },
    ]);
    expect([...conditionImmunities([fom])].sort()).toEqual(['paralyzed', 'restrained']);
    expect(immuneToSpeedReduction([fom])).toBe(true);
    expect(ignoresDifficultTerrain([fom])).toBe(true);
    expect(immuneToSpeedReduction([])).toBe(false);

    const heroism = effect({ triggers: [{ on: 'startOfTurn', turn: { tempHp: 3 } }] });
    expect(effectSummaryParts(heroism)).toEqual([{ key: 'domain.effect.startOfTurnTempHp', params: { amount: 3 } }]);
  });

  it('Bless, состояния и сопротивления', () => {
    const bless = effect({
      modifiers: [
        mod({ target: 'attack', mode: 'add', value: '1d4' }),
        mod({ target: 'save', mode: 'add', value: '1d4' }),
      ],
    });
    expect(effectSummaryParts(bless)).toEqual([
      { key: 'domain.effect.addAttack', params: { value: '+1d4' } },
      { key: 'domain.effect.addSave', params: { value: '+1d4' } },
    ]);

    const hold = effect({ conditions: ['paralyzed'], modifiers: [] });
    expect(effectSummaryParts(hold)).toEqual([{ key: 'domain.condition.paralyzed' }]);

    const stoneskin = effect({
      modifiers: [mod({ target: 'damage', mode: 'resistance', value: 0, filter: { damageType: 'slashing' } })],
    });
    expect(effectSummaryParts(stoneskin)).toEqual([
      { key: 'domain.effect.resistance', params: { type: 'slashing' } },
    ]);

    const images = effect({ modifiers: [], misdirect: { charges: 3, die: 'd6', threshold: 3 } });
    expect(effectSummaryParts(images)).toEqual([{ key: 'domain.effect.mirrorImages', params: { charges: 3 } }]);

    const bane = effect({
      modifiers: [],
      triggers: [{ on: 'damaged', extraDamage: { dice: '2d6', damageType: 'fire', oncePerTurn: true } }],
    });
    expect(effectSummaryParts(bane)).toEqual([
      { key: 'domain.effect.elementalBane', params: { damage: '2d6', type: 'fire' } },
    ]);

    const hidden = effect({ hidden: true, conditions: ['prone'] });
    expect(effectSummaryParts(hidden)).toEqual([]);

    expect(effectSummaryParts(effect({ modifiers: [] }))).toEqual([]);
  });
});

describe('normalizeEffects: Elemental Bane', () => {
  const raw = (extraDamage: Record<string, unknown> = {}, trigger: Record<string, unknown> = {}): unknown => ({
    id: 'eb',
    name: 'Elemental Bane',
    duration: { type: 'concentration' },
    modifiers: [],
    triggers: [
      { on: 'damaged', extraDamage: { dice: '2d6', damageType: 'fire', oncePerTurn: true, ...extraDamage }, ...trigger },
    ],
  });
  const damaged = (input: unknown) => triggerOn(normalizeEffects([input])[0]!, 'damaged');

  it('сохраняет тип и кости, не тащит старую метку хода', () => {
    expect(damaged(raw())?.extraDamage).toEqual({ dice: '2d6', damageType: 'fire', oncePerTurn: true });
    expect('usedTurn' in (damaged(raw({}, { usedTurn: '2:e1' })) ?? {})).toBe(false);
    expect('usedTurn' in (damaged(raw({}, { usedTurn: null })) ?? {})).toBe(false);
  });

  it('отбрасывает неизвестный тип урона', () => {
    expect(normalizeEffects([raw({ damageType: 'nope' })])[0]?.triggers).toBeUndefined();
  });
});

describe('normalizeEffects: Bestow Curse (Уклонение)', () => {
  it('сохраняет характеристику спаса и СЛ', () => {
    const [out] = normalizeEffects([
      {
        id: 'bc',
        name: 'Bestow Curse',
        duration: { type: 'concentration' },
        modifiers: [],
        turnDodge: { ability: 'wis', dc: 15 },
      },
    ]);
    expect(out?.turnDodge).toEqual({ ability: 'wis', dc: 15 });
  });
});

describe('normalizeEffects: Immolation', () => {
  it('сохраняет урон повторного спаса и свет', () => {
    const [out] = normalizeEffects([
      {
        id: 'im',
        name: 'Immolation',
        duration: {
          type: 'untilSave',
          ability: 'dex',
          dc: 15,
          timing: 'end',
          damage: { dice: '4d6fire', types: ['fire'] },
        },
        modifiers: [],
        light: { bright: 30, dim: 30 },
      },
    ]);
    expect(out?.duration).toEqual({
      type: 'untilSave',
      ability: 'dex',
      dc: 15,
      timing: 'end',
      damage: { dice: '4d6fire', types: ['fire'] },
    });
    expect(out?.light).toEqual({ bright: 30, dim: 30 });
  });
});

describe('каталог эффектов заклинаний', () => {
  const spellByKey = (key: string): SpellDef => {
    const spell = (spellsRaw as unknown as { spells: Spell[] }).spells.find((s) => s.key === key)!;
    return materializeSpell(spell);
  };

  it('Shield даёт +5 AC до конца хода', () => {
    const defs = automationForSpell(spellByKey('XPHB:Shield')).effects;
    expect(defs).toHaveLength(1);
    expect(defs?.[0]!.to).toBe('self');
    expect(defs![0]!.modifiers[0]!).toMatchObject({ target: 'ac', mode: 'add', value: 5 });
  });

  it('Bless — концентрация, +1d4 к атакам и спасброскам', () => {
    const spell = spellByKey('XPHB:Bless');
    const defs = automationForSpell(spell).effects;
    expect(defs?.[0]!.concentration).toBe(true);
    expect(defs?.[0]!.modifiers.map((m) => m.target)).toEqual(['attack', 'save']);
  });

  it('Haste ускоряет, даёт доп. действие и преимущество на спас Ловкости', () => {
    const haste = automationForSpell(spellByKey('XPHB:Haste')).effects?.[0];
    expect(haste?.modifiers.map((m) => m.target)).toEqual(['ac', 'speed', 'extraActions', 'save']);
    expect(haste?.modifiers[3]).toMatchObject({ mode: 'advantage', filter: { ability: 'dex' } });
    expect(haste?.onEnd?.name).toBe('Вялость');
  });

  it('без эффектов — undefined', () => {
    expect(automationForSpell(spellByKey('XPHB:Fireball')).effects).toBeUndefined();
  });

  it('Hex привязывает бонус урона к метке и помеху к проверкам выбранной характеристики', () => {
    const spell = spellByKey('XPHB:Hex');
    expect(spell.automation.choices?.[0]).toMatchObject({
      param: 'ability',
      options: ['str', 'dex', 'con', 'int', 'wis', 'cha'],
    });
    const def = automationForSpell(spell, { variant: 'wis' });
    const defs = def.effects;
    expect(defs?.[0]!.markTarget).toBe(true);
    expect(defs?.[0]!.to).toBe('self');
    expect(defs?.[0]!.variant).toBe('wis');
    expect(defs![0]!.modifiers[0]!).toMatchObject({ target: 'damage', mode: 'add', value: '1d6necrotic' });
    expect(defs?.[1]!.to).toBe('targets');
    expect(defs?.[1]!.variant).toBe('wis');
    expect(defs?.[1]!.modifiers[0]).toMatchObject({
      target: 'check',
      mode: 'disadvantage',
      filter: { ability: 'wis' },
    });
  });

  it('Hold Person — паралич до успешного спасброска', () => {
    const def = automationForSpell(spellByKey('XPHB:Hold Person')).effects?.[0];
    expect(def?.conditions).toEqual(['paralyzed']);
    expect(def?.duration.type).toBe('untilSave');
  });

  it('isBanished: изгнанный — только по флагу banish', () => {
    expect(isBanished({ effects: [effect({ banish: { x: 25, y: 25 } })] })).toBe(true);
    expect(isBanished({ effects: [effect({})] })).toBe(false);
    expect(isBanished({ effects: [] })).toBe(false);
    expect(isBanished(undefined)).toBe(false);
  });

  it('spellAutomated: primary записи не manual', () => {
    expect(spellAutomated(spellByKey('XPHB:Fireball'))).toBe(true);
    expect(spellAutomated(spellByKey('XPHB:Shield'))).toBe(true);
    expect(spellAutomated(spellByKey('XPHB:Light'))).toBe(true);
    expect(spellAutomated(spellByKey('XPHB:Comprehend Languages'))).toBe(false);
  });
});

describe('restrictionsFor', () => {
  it('недееспособность запрещает действия/бонусы/реакции', () => {
    const r = restrictionsFor([{ key: 'stunned', name: 'Ошеломлён', rounds: null }], []);
    expect(r.noActions).toBe(true);
    expect(r.noBonus).toBe(true);
    expect(r.noReactions).toBe(true);
    expect(r.noOpportunityAttacks).toBeUndefined();
  });

  it('эффекты добавляют ограничения и максимальный шанс провала', () => {
    const r = restrictionsFor(undefined, [
      effect({ restrictions: { noReactions: true, spellFailureChance: 25 } }),
      effect({ restrictions: { oneAttackOnly: true, spellFailureChance: 10 } }),
    ]);
    expect(r.noReactions).toBe(true);
    expect(r.oneAttackOnly).toBe(true);
    expect(r.spellFailureChance).toBe(25);
    expect(r.noActions).toBeUndefined();
  });

  it('эффект может запрещать заклинания (Ярость)', () => {
    const r = restrictionsFor(undefined, [effect({ restrictions: { noSpells: true } })]);
    expect(r.noSpells).toBe(true);
  });

  it('noActions от эффекта помечается — его не обходит даже DM (Command/Slow)', () => {
    const fromEffect = restrictionsFor(undefined, [effect({ restrictions: { noActions: true } })]);
    expect(fromEffect.noActions).toBe(true);
    expect(fromEffect.noActionsFromEffect).toBe(true);

    const fromCondition = restrictionsFor([{ key: 'stunned', name: 'Ошеломлён', rounds: null }], []);
    expect(fromCondition.noActions).toBe(true);
    expect(fromCondition.noActionsFromEffect).toBeUndefined();
  });
});

describe('effectFieldsFromDef ↔ normalizeEffects (замок от потери полей)', () => {
  it('все поля, переносимые в инстанс, переживают нормализацию', () => {
    const def: AutomationEffect = {
      name: 'Тест',
      duration: { type: 'permanent' },
      concentration: true,
      modifiers: [],
      conditions: ['blinded'],
      endsOnConditions: ['incapacitated', 'dead'],
      escalate: { condition: 'unconscious' },
      restrictions: { noActions: true, spellFailureChance: 25 },
      misdirect: { charges: 3, die: 'd6', threshold: 3 },
      bonusDie: '1d6',
      bonusDieUses: ['damage', 'ac'],
      hidden: true,
      senses: [{ type: 'darkvision', range: 60 }],
      senseBonus: [{ type: 'darkvision', range: 60 }],
      actions: [{ id: 'dash', name: 'Рывок', cost: 'bonus', baseActionId: 'dash' }],
      variant: 'fire',
      mark: true,
      consumeOnAttackRoll: true,
      consumeOnIncomingAttack: true,
      consumeOnSourceAttack: true,
      consumeOnSave: true,
      light: { bright: 30, dim: 30 },
      conditionImmunities: ['charmed'],
      conditionImmunitiesFrom: { conditions: ['charmed'], types: ['fiend'] },
      breakRange: { feet: 60 },
      triggers: [
        { on: 'damaged', endEffect: true },
        { on: 'damaged', repeatSave: { advantage: true } },
        { on: 'damaged', redirect: 'linked' },
        { on: 'damaged', reduce: { dice: '1d4', types: ['fire'] } },
        { on: 'damaged', extraDamage: { dice: '2d6', damageType: 'fire', oncePerTurn: true } },
        { on: 'damaged', extraDamage: { dice: '1d8', damageType: 'radiant', from: 'source' } },
        { on: 'damaged', reaction: { kind: 'ward', types: ['fire', 'cold'] } },
        { on: 'damaged', reaction: { kind: 'saveCondition', ability: 'con', feet: 60, condition: 'blinded' } },
        { on: 'damaged', damage: { to: 'source', damageType: 'cold', dice: '2d8' } },
        { on: 'hpReachedZero', survive: { hp: 1 } },
        { on: 'healReceived', preventHeal: true },
        { on: 'healReceived', maximizeHeal: true },
        { on: 'deathSave', rollMode: 'advantage' },
        { on: 'saveSucceeded', noDamageOnSuccess: true },
        { on: 'ownAttackRoll', endEffect: true },
        { on: 'willingMove', damage: { to: 'self', dice: '1d8', damageType: 'thunder', feet: 5 } },
        { on: 'startOfTurn', turn: { tempHp: 5, damage: { dice: '1d4', types: ['fire'] } } },
        { on: 'endOfTurn', turn: { damage: { dice: '5d4', types: ['acid'] } } },
      ],
      magicWeapon: true,
      magicWeaponKeys: ['XPHB:Quarterstaff'],
      attackAbility: 'int',
      attackAbilityWeapons: ['XPHB:Rapier'],
      weaponOverride: { weapons: ['XPHB:Club'], dice: '1d10', damageType: 'force', abilityMod: 4 },
      critThreshold: 19,
      critThresholdWeapons: ['XPHB:Longsword'],
      shadowBlade: { dice: '3d8', inHand: false },
      immuneToSpeedReduction: true,
      ignoresDifficultTerrain: true,
      maximizeHitDice: true,
      freesHand: true,
      ignoreResistances: ['radiant'],
      extraDamageDealt: { amount: 3, damageType: 'radiant', oncePerTurn: true },
      seesInvisible: true,
      dominates: true,
      abilitySet: { str: 21 },
      fixedDc: 13,
      charges: { count: 12, on: 'rangedWeaponAttack' },
      zephyrStrike: { dice: '1d8', damageType: 'force', speedFeet: 30 },
      onEnd: {
        name: 'Вялость',
        duration: { type: 'rounds', rounds: 2 },
        modifiers: [{ target: 'speed', mode: 'multiply', value: 0 }],
        restrictions: { noActions: true },
      },
    };
    const fields = effectFieldsFromDef(def) as Record<string, unknown>;
    const instance: EffectInstance = {
      id: 'e1',
      name: 'Тест',
      duration: { type: 'permanent' },
      modifiers: [],
      ...(fields as Partial<EffectInstance>),
    };
    const [out] = normalizeEffects(JSON.parse(JSON.stringify([instance])));
    expect(out).toBeTruthy();
    for (const key of Object.keys(fields)) {
      expect(out![key as keyof EffectInstance], key).toEqual(JSON.parse(JSON.stringify(fields[key])));
    }
  });

  it('флаг якоря концентрации переживает нормализацию, отсутствие — не появляется', () => {
    const raw = (extra: Partial<EffectInstance>): EffectInstance => ({
      id: 'e1',
      name: 'Якорь',
      concentration: true,
      duration: { type: 'concentration' },
      modifiers: [],
      ...extra,
    });
    const [anchor] = normalizeEffects(JSON.parse(JSON.stringify([raw({ anchor: true })])));
    const [target] = normalizeEffects(JSON.parse(JSON.stringify([raw({ conditions: ['blinded'] })])));
    expect(anchor!.anchor).toBe(true);
    expect(target!.anchor).toBeUndefined();
  });

  it('zoneId зоны-ауры переживает нормализацию (Spirit Shroud и подобные)', () => {
    const aura: EffectInstance = {
      id: 'e1',
      name: 'Spirit Shroud',
      sourceKey: 'TCE:Spirit Shroud',
      sourceId: 't1',
      zoneId: 'z1',
      duration: { type: 'permanent' },
      modifiers: [],
    };
    const [out] = normalizeEffects(JSON.parse(JSON.stringify([aura])));
    expect(out!.zoneId).toBe('z1');
  });
});

describe('accessors триггеров', () => {
  it('находят триггеры с эффектом и индексом', () => {
    const e = effect({
      triggers: [
        { on: 'damaged', damage: { to: 'source', damageType: 'cold', dice: '1d6', meleeOnly: true } },
        { on: 'hitByAttack', damage: { to: 'source', damageType: 'psychic', proficiency: true } },
      ],
    });
    const [retaliate] = retaliationTriggers([e]);
    expect(retaliate).toMatchObject({ effect: e, index: 0 });
    expect(retaliate?.trigger.damage?.damageType).toBe('cold');
    expect(effectTriggersOn([e], 'hitByAttack')[0]).toMatchObject({ effect: e, index: 1 });
    expect(effectTriggersOn([e], 'damaged')).toHaveLength(1);
  });

  it('Elemental Bane: триггеры и типы, отдельно — урон от атак источника', () => {
    const e = effect({
      triggers: [
        { on: 'damaged', extraDamage: { dice: '2d6', damageType: 'fire', oncePerTurn: true } },
        { on: 'damaged', extraDamage: { dice: '1d4', damageType: 'cold', from: 'source' } },
      ],
    });
    expect(elementalBaneTriggers([e])).toHaveLength(1);
    expect(elementalBaneTypes([e])).toEqual(['fire']);
    expect(takesExtraDamageTriggers([e])[0]?.trigger.extraDamage?.damageType).toBe('cold');
  });

  it('reduce/repeat/end/reaction/redirect', () => {
    const reduce = effect({ triggers: [{ on: 'damaged', reduce: { dice: '1d4', types: ['fire'] } }] });
    expect(damageReduceTriggers([reduce])).toHaveLength(1);

    const repeat = effect({ triggers: [{ on: 'damaged', repeatSave: { advantage: true } }] });
    expect(repeatSaveOf(repeat)).toEqual({ advantage: true });

    const end = effect({ triggers: [{ on: 'damaged', endEffect: true }] });
    expect(endsOn(end, 'damaged')).toBe(true);
    expect(endsOnAny([reduce, end], 'damaged')).toBe(true);

    const ward = effect({ triggers: [{ on: 'damaged', reaction: { kind: 'ward', types: ['fire'] } }] });
    expect(wardReactionOf(ward)).toEqual({ kind: 'ward', types: ['fire'] });

    const fount = effect({
      triggers: [
        { on: 'damaged', reaction: { kind: 'saveCondition', ability: 'con', feet: 60, condition: 'blinded' } },
      ],
    });
    expect(saveConditionReactionOf(fount)).toMatchObject({ kind: 'saveCondition', feet: 60 });

    const link = effect({ triggers: [{ on: 'damaged', redirect: 'linked' }] });
    expect(linksDamage(link)).toBe(true);
    expect(wardReactionOf(reduce)).toBeUndefined();
  });
});
