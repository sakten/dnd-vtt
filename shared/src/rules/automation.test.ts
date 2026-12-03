import { describe, expect, it } from 'vitest';
import type { ActionDef } from '../domain/actions';
import type { AutomationEffect } from '../domain/automation';
import type { TriggerEvent } from '../domain/effects';
import {
  automationForAction,
  automationForSpell,
  automationOk,
  spellAutomated as spellAutomatedRecord,
  spellByDesign as spellByDesignRecord,
  spellDamageParts,
  spellTempHp,
  spellVariantDef as spellVariantRecord,
} from './automation';
import { AUTOMATION_SPECS, materializeSpell } from '../automation';
import type { SpellDef } from './automation';
import { SPELL_BASES } from './automation/bases';
import { findBaseAction } from './actions';
import { spellExtraTargets, isThinWallSpell, wallMaxPanels } from './spellCast';
import { deriveAttackCount, deriveCantripTiers, deriveUpcast, type Spell } from './spells';

function makeAction(partial: Partial<ActionDef>): ActionDef {
  return { id: 'test', name: 'Test', source: 'basic', costs: ['action'], ...partial };
}

function makeSpell(partial: Partial<Spell> & { automation?: unknown }): SpellDef {
  // `automation` в фикстурах — легаси data-флаг (снят): запись собирает `materializeSpell`
  // (реестровый спек по ключу либо `generatedAutomation` из данных).
  const { automation: _legacy, ...fields } = partial;
  const spell: Spell = {
    key: 'XPHB:Test',
    name: 'Test',
    source: 'XPHB',
    level: 1,
    school: 'Evocation',
    time: [{ number: 1, unit: 'action' }],
    range: { type: 'point', distance: { type: 'feet', amount: 60 } },
    components: {},
    duration: [{ type: 'instant' }],
    classes: ['wizard'],
    description: [],
    ...fields,
  };
  // Фикстуры: числа скейла выводим так же, как сборщик данных (npm run spells).
  const hi = spell.higherLevel;
  if (!spell.upcast && hi?.length) spell.upcast = deriveUpcast(hi);
  if (!spell.cantrip && spell.level === 0 && hi?.length) {
    spell.cantrip = deriveCantripTiers(hi, spell.description ?? []);
  }
  if (!spell.attacks) spell.attacks = deriveAttackCount(spell.description ?? []);
  // Реестровый спек главнее фикстуры: старое поведение `automationForSpell` (спек по ключу)
  // использовало имя спека — сохраняем (materialize проверяет совпадение имён).
  const spec = AUTOMATION_SPECS[spell.key];
  if (spec) spell.name = spec.name;
  return materializeSpell(spell);
}

/**
 * Обёртки под легаси-форму вызовов тестов: `{ key, automation: 'full' | 'manual' }`
 * (data-флаг снят в R16 4.4) и ключи вместо записи. Запись дособирает `materializeSpell`.
 */
const spellAutomated = (spell: { key: string; automation?: unknown }): boolean =>
  spellAutomatedRecord(
    spell.automation && typeof spell.automation === 'object' ? (spell as SpellDef) : makeSpell({ key: spell.key })
  );

const spellByDesign = (spell: { key: string; automation?: unknown }): boolean =>
  spellByDesignRecord(
    spell.automation && typeof spell.automation === 'object' ? (spell as SpellDef) : makeSpell({ key: spell.key })
  );

const spellVariantDef = (
  source: string | { key: string; automation?: unknown }
): ReturnType<typeof spellVariantRecord> =>
  spellVariantRecord(
    typeof source === 'string'
      ? makeSpell({ key: source })
      : source.automation && typeof source.automation === 'object'
        ? (source as SpellDef)
        : makeSpell({ key: source.key })
  );

const trigger = (e: AutomationEffect | undefined, on: TriggerEvent) => (e?.triggers ?? []).find((t) => t.on === on);

describe('automationForSpell', () => {
  it('спасбросок + урон: спас, половина и выражение', () => {
    const spell = makeSpell({
      level: 3,
      damage: { dice: ['8d6'], types: ['fire'] },
      save: ['dex'],
      saveHalf: true,
      higherLevel: ['The damage increases by 1d6 for each slot level above 3.'],
    });
    const def = automationForSpell(spell, { castLevel: 4 });
    expect(def.resolution).toBe('save');
    expect(def.save).toEqual({ ability: 'dex', half: true });
    expect(def.damage).toEqual({ dice: '8d6 + 1d6', types: ['fire'] });
    expect(def.heal).toBeUndefined();
  });

  it('automationOk: битая пара цель×режим не компилируется', () => {
    const good = makeSpell({ level: 1, damage: { dice: ['1d6'], types: ['fire'] }, save: ['dex'] });
    expect(automationOk(good)).toBe(true);

    const bad = {
      ...good,
      key: 'CUSTOM:AcidBall',
      name: 'AcidBall',
      automation: {
        ...good.automation,
        effects: [
          {
            id: 'bad',
            name: 'Bad',
            duration: { type: 'permanent' },
            to: 'targets',
            modifiers: [{ target: 'ac', mode: 'immunity', value: -2 }],
            conditions: [],
          },
        ],
      },
    } as unknown as SpellDef;
    expect(automationOk(bad)).toBe(false);
  });

  it('spell-атака: тип и число атак из текста/апкаста', () => {
    const spell = makeSpell({
      level: 2,
      spellAttack: 'ranged',
      damage: { dice: ['2d6'], types: ['fire'] },
      description: ['You create three rays of fire.'],
      higherLevel: ['The spell creates one additional ray for each slot level above 2.'],
    });
    const base = automationForSpell(spell);
    expect(base.resolution).toBe('attack');
    expect(base.attack).toEqual({ rangeType: 'ranged' });
    expect(base.count).toBe(3);
    const upcast = automationForSpell(spell, { castLevel: 3 });
    expect(upcast.count).toBe(4);
  });

  it('авто-урон без бросков', () => {
    const spell = makeSpell({ level: 1, damage: { dice: ['3d4+3'], types: ['force'] } });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('auto');
    expect(def.damage?.dice).toBe('3d4+3');
  });

  it('лечение — heal, не урон', () => {
    const spell = makeSpell({ level: 1, damage: { dice: ['2d8'], types: [] }, healing: true });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('auto');
    expect(def.heal?.dice).toBe('2d8');
    expect(def.damage).toBeUndefined();
  });

  it('лечение с +модом заклинательной характеристики: Cure Wounds/Healing Word/Mass', () => {
    const cases: [string, string][] = [
      ['XPHB:Cure Wounds', '2d8'],
      ['XPHB:Healing Word', '2d4'],
      ['XPHB:Mass Healing Word', '2d4'],
      ['XPHB:Mass Cure Wounds', '5d8'],
    ];
    for (const [key, dice] of cases) {
      const spell = makeSpell({ key, name: key, damage: { dice: [dice], types: [] }, healing: true });
      expect(automationForSpell(spell).heal).toEqual({ dice, types: [], abilityMod: true });
    }
    // Prayer of Healing — без мода (SRD 2024: «also regain 2d8»).
    const prayer = makeSpell({
      key: 'XPHB:Prayer of Healing',
      name: 'Prayer of Healing',
      level: 2,
      damage: { dice: ['2d8'], types: [] },
      healing: true,
    });
    expect(automationForSpell(prayer).heal).toEqual({ dice: '2d8', types: [] });
  });

  it('массовое лечение: до 6/5 целей из добавлений', () => {
    const mhwSpell = makeSpell({
      key: 'XPHB:Mass Healing Word',
      name: 'Mass Healing Word',
      level: 3,
      damage: { dice: ['2d4'], types: [] },
      healing: true,
    });
    const mhw = automationForSpell(mhwSpell);
    expect(mhw.targets).toBe(6);
    expect(mhw.heal?.dice).toBe('2d4');
    const prayer = makeSpell({
      key: 'XPHB:Prayer of Healing',
      name: 'Prayer of Healing',
      level: 2,
      damage: { dice: ['2d8'], types: [] },
      healing: true,
    });
    expect(automationForSpell(prayer).targets).toBe(5);
    const massCure = makeSpell({
      key: 'XPHB:Mass Cure Wounds',
      name: 'Mass Cure Wounds',
      level: 5,
      damage: { dice: ['5d8'], types: [] },
      healing: true,
    });
    expect(automationForSpell(massCure).targets).toBe(6);
  });

  it('Revivify/Spare the Dying/Death Ward — каталог, маркер «не автоматизировано» снят', () => {
    const revivify = makeSpell({ key: 'XPHB:Revivify', name: 'Revivify', level: 3, automation: 'manual' });
    const reviveDef = automationForSpell(revivify);
    expect(reviveDef.resolution).toBe('utility');
    expect(reviveDef.utility).toEqual({ kind: 'revive' });
    expect(spellAutomated(revivify)).toBe(true);

    const spare = makeSpell({ key: 'XPHB:Spare the Dying', name: 'Spare the Dying', level: 0, automation: 'manual' });
    expect(automationForSpell(spare).utility).toEqual({ kind: 'stabilize' });
    expect(spellAutomated(spare)).toBe(true);

    const ward = makeSpell({ key: 'XPHB:Death Ward', name: 'Death Ward', level: 4, automation: 'manual' });
    const wardDef = automationForSpell(ward);
    expect(wardDef.resolution).toBe('effect');
    expect(trigger(wardDef.effects?.[0], 'hpReachedZero')?.survive).toEqual({ hp: 1 });
    expect(wardDef.effects?.[0]?.duration).toEqual({ type: 'rounds', rounds: 4800 });
    expect(spellAutomated(ward)).toBe(true);
  });

  it('Heal — плоское лечение 70 (+10/круг выше 6) и снятие состояний', () => {
    const heal = makeSpell({ key: 'XPHB:Heal', name: 'Heal', level: 6, automation: 'manual' });
    const base = automationForSpell(heal);
    expect(base.resolution).toBe('auto');
    expect(base.heal?.dice).toBe('70');
    expect(base.endConditions).toEqual(['blinded', 'deafened', 'poisoned']);
    expect(spellAutomated(heal)).toBe(true);
    expect(automationForSpell(heal, { castLevel: 8 }).heal?.dice).toBe('90');
  });

  it('Chain Lightning: первая цель выбирается, скачки авто (3, +1 за круг выше 6)', () => {
    const spell = makeSpell({
      key: 'XPHB:Chain Lightning',
      name: 'Chain Lightning',
      level: 6,
      save: ['dex'],
      saveHalf: true,
      damage: { dice: ['10d8'], types: ['lightning'] },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('save');
    expect(def.save).toEqual({ ability: 'dex', half: true });
    expect(def.damage).toEqual({ dice: '10d8', types: ['lightning'] });
    expect(def.chain).toEqual({ jumps: 3, feet: 30 });
    expect(automationForSpell(spell, { castLevel: 8 }).chain?.jumps).toBe(5);
    expect(spellAutomated(spell)).toBe(true);
  });

  it('Steel Wind Strike: до 5 целей-атак, апкаста нет (XPHB), телепорт после', () => {
    const spell = makeSpell({
      key: 'XPHB:Steel Wind Strike',
      name: 'Steel Wind Strike',
      level: 5,
      spellAttack: 'melee',
      damage: { dice: ['6d10'], types: ['force'] },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('attack');
    expect(def.attack).toEqual({ rangeType: 'melee' });
    expect(def.targets).toBe(5);
    expect(def.damage).toEqual({ dice: '6d10', types: ['force'] });
    expect(def.teleportAfter).toEqual({ feet: 5 });
    // В XPHB у заклинания нет higher-level абзаца: урон не растёт с кругом.
    expect(automationForSpell(spell, { castLevel: 7 }).damage?.dice).toBe('6d10');
    expect(spellAutomated(spell)).toBe(true);
  });

  it('Spiritual Weapon: зона-сила, каст заряжает бесплатный удар, «Перенос» двигает и заряжает', () => {
    const spell = makeSpell({
      key: 'XPHB:Spiritual Weapon',
      name: 'Spiritual Weapon',
      level: 2,
      time: [{ number: 1, unit: 'bonus' }],
      spellAttack: 'melee',
      damage: { dice: ['1d8'], types: ['force'] },
      upcast: { above: 2, dice: '1d8' },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('effect');
    expect(def.zone?.origin).toBe('point');
    expect(def.zone?.flags).toEqual({ subtle: true, sprite: 'hammer' });
    const [move, strike] = def.zone?.actions ?? [];
    expect(move).toMatchObject({ id: 'move', cost: 'bonus', def: { utility: { kind: 'moveZone', amount: 20 } } });
    expect(strike).toMatchObject({
      id: 'strike',
      cost: 'free',
      def: { targeting: { kind: 'creature', range: 5, from: 'origin' } },
    });
    expect(strike?.def?.damage).toEqual({ dice: '1d8', types: ['force'], abilityMod: true });
    expect(automationForSpell(spell, { castLevel: 4 }).zone?.actions?.[1]?.def?.damage?.dice).toBe('3d8');
    expect(spellAutomated(spell)).toBe(true);
  });

  it('Conjure Fey: дух-зона как Spiritual Weapon, удар с испугом, бонусный шаг 30', () => {
    const spell = makeSpell({
      key: 'XPHB:Conjure Fey',
      name: 'Conjure Fey',
      level: 6,
      duration: [{ type: 'timed', concentration: true, duration: { type: 'minute', amount: 1 } }],
      spellAttack: 'melee',
      damage: { dice: ['3d12'], types: ['psychic'] },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    expect(def.zone?.origin).toBe('point');
    expect(def.zone?.flags).toEqual({ subtle: true, sprite: 'fey' });
    const [move, strike] = def.zone?.actions ?? [];
    expect(move).toMatchObject({ id: 'move', cost: 'bonus', def: { utility: { kind: 'moveZone', amount: 30 } } });
    expect(strike).toMatchObject({
      id: 'strike',
      cost: 'free',
      def: { targeting: { kind: 'creature', range: 5, from: 'origin' } },
    });
    expect(strike?.def?.damage).toEqual({ dice: '3d12', types: ['psychic'], abilityMod: true });
    expect(strike?.def?.effects?.[0]).toMatchObject({
      duration: { type: 'endOfTurn', of: 'source' },
      conditions: ['frightened'],
    });
    expect(spellAutomated(spell)).toBe(true);
  });

  it('Guardian of Faith: аура 10 фт по врагам, счётчик 60 урона', () => {
    const spell = makeSpell({
      key: 'XPHB:Guardian of Faith',
      name: 'Guardian of Faith',
      level: 4,
      automation: 'manual',
      range: { type: 'point', distance: { type: 'feet', amount: 30 } },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('effect');
    const zone = def.zone;
    expect(zone?.area).toEqual({ shape: 'sphere', size: 15 });
    expect(zone?.origin).toBe('point');
    expect(zone?.side).toBe('hostile');
    expect(zone?.excludeSource).toBe(true);
    expect(zone?.enterOncePerTurn).toBe(true);
    expect(zone?.dealtLimit).toBe(60);
    expect(zone?.flags).toEqual({ sprite: 'guardian' });
    expect(zone?.triggers?.enter).toEqual({
      save: { ability: 'dex', half: true },
      damage: { dice: '20', types: ['radiant'] },
    });
    expect(zone?.triggers?.startOfTurn).toEqual(zone?.triggers?.enter);
    expect(spellAutomated(spell)).toBe(true);
  });

  it('Dispel Evil and Good: каст выдаёт «Изгнание» — спас CHA по типам, без возврата', () => {
    const spell = makeSpell({
      key: 'XPHB:Dispel Evil and Good',
      name: 'Dispel Evil and Good',
      level: 5,
      automation: 'manual',
      range: { type: 'point', distance: { type: 'self' } },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    const action = def.effects?.[0]?.actions?.[0];
    expect(action).toMatchObject({ id: 'banish', name: 'Изгнание', cost: 'action' });
    expect(action?.def).toMatchObject({
      resolution: 'save',
      save: { ability: 'cha' },
      banishOnFail: true,
      requiresCreatureTypes: ['celestial', 'elemental', 'fey', 'fiend', 'undead'],
      targeting: { kind: 'creature', range: 5 },
    });
    expect(spellAutomated(spell)).toBe(true);
  });

  it('Telekinesis: каст сразу применяется, носитель даёт повтор действием', () => {
    const spell = makeSpell({
      key: 'XPHB:Telekinesis',
      name: 'Telekinesis',
      level: 5,
      automation: 'manual',
      duration: [{ type: 'timed', concentration: true, duration: { type: 'minute', amount: 10 } }],
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('utility');
    expect(def.utility).toMatchObject({ kind: 'telekinesis', amount: 30, maxSize: 'huge' });
    expect(def.save).toEqual({ ability: 'str' });
    expect(def.concentration).toBe(true);
    expect(def.targeting).toEqual({ kind: 'creature', range: 60 });
    const action = def.effects?.[0]?.actions?.[0];
    expect(action).toMatchObject({ id: 'grip', name: 'Телекинез', cost: 'action' });
    expect(action?.def).toMatchObject({
      resolution: 'utility',
      save: { ability: 'str' },
      utility: { kind: 'telekinesis', amount: 30, maxSize: 'huge' },
      targeting: { kind: 'creature', range: 60 },
    });
    expect(action?.def?.effects).toBeUndefined();
    expect(spellAutomated(spell)).toBe(true);
  });

  it('Dispel Magic: utility-механика, цель-существо или зона', () => {
    const spell = makeSpell({
      key: 'XPHB:Dispel Magic',
      name: 'Dispel Magic',
      level: 3,
      automation: 'manual',
      range: { type: 'point', distance: { type: 'feet', amount: 120 } },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('utility');
    expect(def.utility).toEqual({ kind: 'dispel' });
    expect(def.targeting).toEqual({ kind: 'creature', range: 120 });
    expect(spellAutomated(spell)).toBe(true);
  });

  it('Crown of Madness / Enemies Abound — плашки «ведёт мастер» (вторая без глифа)', () => {
    const crown = makeSpell({ key: 'XPHB:Crown of Madness', name: 'Crown of Madness', level: 2, automation: 'manual' });
    const crownDef = automationForSpell(crown);
    expect(crownDef).toMatchObject({
      resolution: 'manual',
      byDesign: true,
      chip: 'charmed',
      concentration: true,
      targeting: { kind: 'creature', range: 120 },
    });
    expect(spellByDesign(crown)).toBe(true);
    const enemies = makeSpell({ key: 'XGE:Enemies Abound', name: 'Enemies Abound', level: 3, automation: 'manual' });
    const enemiesDef = automationForSpell(enemies);
    expect(enemiesDef).toMatchObject({ resolution: 'manual', byDesign: true, concentration: true, targeting: { kind: 'creature', range: 120 } });
    expect(enemiesDef.chip).toBeUndefined();
    expect(spellByDesign(enemies)).toBe(true);
  });

  it('Lesser Restoration — каталог: endCondition и допустимые состояния', () => {
    const lesser = makeSpell({
      key: 'XPHB:Lesser Restoration',
      name: 'Lesser Restoration',
      level: 2,
      automation: 'manual',
    });
    const def = automationForSpell(lesser);
    expect(def.resolution).toBe('utility');
    expect(def.utility).toEqual({ kind: 'endCondition' });
    expect(def.endConditions).toEqual(['blinded', 'deafened', 'paralyzed', 'poisoned']);
    expect(spellAutomated(lesser)).toBe(true);
  });

  it('Heroism — иммунитет к испугу и temp HP за ход от мода кастера', () => {
    const heroism = makeSpell({ key: 'XPHB:Heroism', name: 'Heroism', level: 1, automation: 'manual' });
    const def = automationForSpell(heroism, { castLevel: 1, spellMod: 3 });
    expect(def.resolution).toBe('effect');
    expect(def.effects?.[0]?.conditionImmunities).toEqual(['frightened']);
    expect(trigger(def.effects?.[0], 'startOfTurn')?.turn?.tempHp).toBe(3);
    expect(spellAutomated(heroism)).toBe(true);
    expect(
      automationForSpell(heroism, { castLevel: 1, spellMod: 0 }).effects?.[0]?.triggers
    ).toBeUndefined();
  });

  it('Enhance Ability — преимущество на проверки выбранной характеристики (вариант каста)', () => {
    const enhance = makeSpell({ key: 'XPHB:Enhance Ability', name: 'Enhance Ability', level: 2, automation: 'manual' });
    const def = automationForSpell(enhance, { variant: 'dex' });
    expect(def.resolution).toBe('effect');
    expect(def.effects?.[0]?.modifiers[0]).toMatchObject({
      target: 'check',
      mode: 'advantage',
      filter: { ability: 'dex' },
    });
    expect(def.effects?.[0]?.variant).toBe('dex');
    expect(def.effects?.[0]?.targets).toBe(1);
    expect(automationForSpell(enhance, { castLevel: 4, variant: 'dex' }).effects?.[0]?.targets).toBe(3);
    // Без варианта/с чужим значением — первая характеристика списка.
    expect(automationForSpell(enhance).effects?.[0]?.modifiers[0]?.filter?.ability).toBe('str');
    expect(automationForSpell(enhance, { variant: 'bogus' }).effects?.[0]?.modifiers[0]?.filter?.ability).toBe('str');
    expect(spellAutomated(enhance)).toBe(true);
    expect(spellVariantDef(enhance)).toEqual({ param: 'ability', options: ['str', 'dex', 'int', 'wis', 'cha'] });
  });

  it('Invisibility — невидимость до конца концентрации, обрыв атака/каст, апкаст целей', () => {
    const inv = makeSpell({ key: 'XPHB:Invisibility', name: 'Invisibility', level: 2, automation: 'manual' });
    const def = automationForSpell(inv, { castLevel: 2 });
    expect(def.resolution).toBe('effect');
    expect(def.effects?.[0]?.conditions).toEqual(['invisible']);
    expect(trigger(def.effects?.[0], 'ownAttackRoll')?.endEffect).toBe(true);
    expect(trigger(def.effects?.[0], 'ownSpellCast')?.endEffect).toBe(true);
    expect(def.effects?.[0]?.concentration).toBe(true);
    expect(def.effects?.[0]?.targets).toBe(1);
    expect(automationForSpell(inv, { castLevel: 4 }).effects?.[0]?.targets).toBe(3);
    expect(spellAutomated(inv)).toBe(true);
  });

  it('Greater Invisibility — невидимость без обрыва', () => {
    const greater = makeSpell({
      key: 'XPHB:Greater Invisibility',
      name: 'Greater Invisibility',
      level: 4,
      automation: 'manual',
    });
    const effect = automationForSpell(greater, { castLevel: 4 }).effects?.[0];
    expect(effect?.conditions).toEqual(['invisible']);
    expect(effect?.triggers).toBeUndefined();
    expect(effect?.targets).toBe(1);
    expect(spellAutomated(greater)).toBe(true);
  });

  it('See Invisibility — носитель видит невидимых (флаг эффекта)', () => {
    const see = makeSpell({
      key: 'XPHB:See Invisibility',
      name: 'See Invisibility',
      level: 2,
      automation: 'manual',
    });
    const def = automationForSpell(see);
    expect(def.resolution).toBe('effect');
    expect(def.effects?.[0]?.seesInvisible).toBe(true);
    expect(def.effects?.[0]?.to).toBe('self');
    expect(spellAutomated(see)).toBe(true);
  });

  it('Primordial Ward — сопротивление 5 типам и ward-типы для реакции', () => {
    const ward = makeSpell({ key: 'XGE:Primordial Ward', name: 'Primordial Ward', level: 6, automation: 'manual' });
    const def = automationForSpell(ward, { castLevel: 6 });
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    const effect = def.effects?.[0];
    expect(effect?.to).toBe('self');
    expect(trigger(effect, 'damaged')?.reaction).toEqual({ kind: 'ward', types: ['acid', 'cold', 'fire', 'lightning', 'thunder'] });
    expect(effect?.modifiers.filter((m) => m.mode === 'resistance')).toHaveLength(5);
    expect(spellAutomated(ward)).toBe(true);
  });

  it('Protection from Poison — снятие яда, преимущество на сейв от него, сопротивление', () => {
    const pp = makeSpell({
      key: 'XPHB:Protection from Poison',
      name: 'Protection from Poison',
      level: 2,
      automation: 'manual',
    });
    const def = automationForSpell(pp);
    expect(def.resolution).toBe('effect');
    expect(def.endConditions).toEqual(['poisoned']);
    expect(def.effects?.[0]?.modifiers).toEqual([
      { target: 'save', mode: 'advantage', filter: { conditions: ['poisoned'] } },
      { target: 'damage', mode: 'resistance', value: 0, filter: { damageType: 'poison' } },
    ]);
    expect(spellAutomated(pp)).toBe(true);
  });

  it('Warding Bond — +1 AC/спас, сопротивление всем типам, перенос урона', () => {
    const wb = makeSpell({ key: 'XPHB:Warding Bond', name: 'Warding Bond', level: 2, automation: 'manual' });
    const def = automationForSpell(wb);
    expect(def.resolution).toBe('effect');
    const effect = def.effects?.[0];
    expect(trigger(effect, 'damaged')?.redirect).toBe('linked');
    expect(effect?.modifiers.filter((m) => m.mode === 'resistance')).toHaveLength(16);
    expect(effect?.modifiers.filter((m) => m.target === 'ac' || m.target === 'save')).toHaveLength(2);
    expect(effect?.modifiers.some((m) => m.filter?.damageType === 'magicalSlashing')).toBe(true);
    expect(spellAutomated(wb)).toBe(true);
  });

  it('Magic Weapon — +1/+2/+3 к попаданию и урону, атаки магические', () => {
    const mw = makeSpell({ key: 'XPHB:Magic Weapon', name: 'Magic Weapon', level: 2, automation: 'manual' });
    const base = automationForSpell(mw, { castLevel: 2 });
    expect(base.resolution).toBe('effect');
    expect(base.effects?.[0]?.magicWeapon).toBe(true);
    expect(base.effects?.[0]?.modifiers).toEqual([
      { target: 'attack', mode: 'add', value: 1, filter: { weapon: true, unarmed: false } },
      { target: 'damage', mode: 'add', value: 1, filter: { weapon: true, unarmed: false } },
    ]);
    expect(automationForSpell(mw, { castLevel: 4 }).effects?.[0]?.modifiers[0]?.value).toBe(2);
    expect(automationForSpell(mw, { castLevel: 6 }).effects?.[0]?.modifiers[0]?.value).toBe(3);
    expect(spellAutomated(mw)).toBe(true);
  });

  it('B1: Divine Favor — +1d4 излучением оружейным атакам, без концентрации', () => {
    const spell = makeSpell({
      key: 'XPHB:Divine Favor',
      name: 'Divine Favor',
      level: 1,
      automation: 'manual',
      duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 } }],
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBeUndefined();
    expect(def.maxRounds).toBe(10);
    const effect = def.effects?.[0];
    expect(effect?.to).toBe('self');
    expect(effect?.modifiers[0]).toMatchObject({
      target: 'damage',
      mode: 'add',
      value: '1d4radiant',
      filter: { weapon: true, unarmed: false },
    });
    expect(spellAutomated(spell)).toBe(true);
  });

  it("B1: Crusader's Mantle — аура 30 фт союзникам, +1d4 излучением оружием", () => {
    const spell = makeSpell({
      key: "XPHB:Crusader's Mantle",
      name: "Crusader's Mantle",
      level: 3,
      automation: 'manual',
      concentration: true,
      duration: [{ type: 'timed', concentration: true, duration: { type: 'minute', amount: 1 } }],
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    expect(def.maxRounds).toBe(10);
    expect(def.zone?.area).toEqual({ shape: 'sphere', size: 30 });
    expect(def.zone?.anchor).toBe('source');
    expect(def.zone?.side).toBe('ally');
    // RAW 2024: безоружный удар входит, поэтому фильтр без `unarmed: false`.
    expect(def.zone?.aura?.effects?.[0]?.modifiers[0]).toMatchObject({
      target: 'damage',
      mode: 'add',
      value: '1d4radiant',
      filter: { weapon: true },
    });
    expect(def.zone?.aura?.effects?.[0]?.modifiers[0]?.filter?.unarmed).toBeUndefined();
    expect(spellAutomated(spell)).toBe(true);
  });

  it('B1: Holy Weapon — +2d8 излучением, свет 30/30 и «Разряд»', () => {
    const spell = makeSpell({
      key: 'XGE:Holy Weapon',
      name: 'Holy Weapon',
      level: 5,
      automation: 'manual',
      concentration: true,
      duration: [{ type: 'timed', concentration: true, duration: { type: 'hour', amount: 1 } }],
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('effect');
    expect(def.maxRounds).toBeUndefined();
    expect(def.targeting).toEqual({ kind: 'creature', range: 5 });
    const effect = def.effects?.[0];
    expect(effect?.modifiers[0]).toMatchObject({
      target: 'damage',
      mode: 'add',
      value: '2d8radiant',
      filter: { weapon: true, unarmed: false },
    });
    expect(effect?.light).toEqual({ bright: 30, dim: 30 });
    const burst = effect?.actions?.[0];
    expect(burst?.id).toBe('burst');
    expect(burst?.cost).toBe('bonus');
    expect(burst?.endsEffect).toBe(true);
    expect(burst?.def?.save).toEqual({ ability: 'con', half: true });
    expect(burst?.def?.damage).toEqual({ dice: '4d8', types: ['radiant'] });
    expect(burst?.def?.effects?.[0]?.conditions).toEqual(['blinded']);
    expect(spellAutomated(spell)).toBe(true);
  });

  it('B2: Elemental Weapon — ступени +1/2/3 и кости 1d4/2d4/3d4, тип вариантом', () => {
    const spell = makeSpell({
      key: 'XPHB:Elemental Weapon',
      name: 'Elemental Weapon',
      level: 3,
      automation: 'manual',
      concentration: true,
      damage: { dice: ['1d4'], types: ['acid', 'cold', 'fire', 'lightning', 'thunder'] },
      duration: [{ type: 'timed', concentration: true, duration: { type: 'hour', amount: 1 } }],
      upcast: { tiers: [
        { level: 5, attack: 2, dice: '2d4' },
        { level: 7, attack: 3, dice: '3d4' },
      ] },
    });
    const base = automationForSpell(spell, { variant: 'cold' });
    expect(base.resolution).toBe('effect');
    expect(base.targeting).toEqual({ kind: 'creature', range: 5 });
    expect(base.effects?.[0]?.magicWeapon).toBe(true);
    expect(base.effects?.[0]?.modifiers[0]).toMatchObject({
      target: 'attack',
      mode: 'add',
      value: 1,
      filter: { weapon: true, unarmed: false },
    });
    expect(base.effects?.[0]?.modifiers[1]).toMatchObject({ target: 'damage', mode: 'add', value: '1d4cold' });
    const fifth = automationForSpell(spell, { castLevel: 5 });
    expect(fifth.effects?.[0]?.modifiers[0]?.value).toBe(2);
    expect(fifth.effects?.[0]?.modifiers[1]?.value).toBe('2d4acid');
    const seventh = automationForSpell(spell, { castLevel: 7 });
    expect(seventh.effects?.[0]?.modifiers[0]?.value).toBe(3);
    expect(seventh.effects?.[0]?.modifiers[1]?.value).toBe('3d4acid');
    expect(spellAutomated(spell)).toBe(true);
  });

  it('B3: Shillelagh — кость кантрипа, заклинательная характеристика и силовой тип', () => {
    const spell = makeSpell({
      key: 'XPHB:Shillelagh',
      name: 'Shillelagh',
      level: 0,
      automation: 'manual',
      damage: { dice: ['d8', 'd10', 'd12', '2d6'], types: ['force'] },
      duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 } }],
      cantrip: [
        { level: 5, dice: 'd10' },
        { level: 11, dice: 'd12' },
        { level: 17, dice: '2d6' },
      ],
    });
    const base = automationForSpell(spell, { spellMod: 3 });
    expect(base.resolution).toBe('effect');
    expect(base.effects?.[0]?.to).toBe('self');
    expect(base.effects?.[0]?.weaponOverride).toEqual({
      weapons: ['XPHB:Club', 'XPHB:Quarterstaff'],
      dice: 'd8',
      damageType: 'force',
      abilityMod: 3,
    });
    expect(base.maxRounds).toBe(10);
    expect(automationForSpell(spell, { characterLevel: 5, spellMod: 3 }).effects?.[0]?.weaponOverride?.dice).toBe('d10');
    expect(automationForSpell(spell, { characterLevel: 11 }).effects?.[0]?.weaponOverride?.dice).toBe('d12');
    expect(automationForSpell(spell, { characterLevel: 17 }).effects?.[0]?.weaponOverride?.dice).toBe('2d6');
    expect(spellAutomated(spell)).toBe(true);
  });

  it('B3: Fount of Moonlight — сияние, сопротивление, +2d6 ближним и реакция-вспышка', () => {
    const spell = makeSpell({
      key: 'XPHB:Fount of Moonlight',
      name: 'Fount of Moonlight',
      level: 4,
      automation: 'manual',
      concentration: true,
      duration: [{ type: 'timed', concentration: true, duration: { type: 'minute', amount: 10 } }],
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    expect(def.maxRounds).toBeUndefined();
    const effect = def.effects?.[0];
    expect(effect?.to).toBe('self');
    expect(effect?.light).toEqual({ bright: 20, dim: 20 });
    expect(effect?.modifiers[0]).toMatchObject({
      target: 'damage',
      mode: 'add',
      value: '2d6radiant',
      filter: { attackType: 'melee' },
    });
    expect(effect?.modifiers[1]).toMatchObject({
      target: 'damage',
      mode: 'resistance',
      value: 0,
      filter: { damageType: 'radiant' },
    });
    expect(trigger(effect, 'damaged')?.reaction).toEqual({ kind: 'saveCondition', ability: 'con', feet: 60, condition: 'blinded' });
    expect(spellAutomated(spell)).toBe(true);
  });

  it('B3: Shadow Blade — клинок по кругу (2d8…5d8), метание и возврат', () => {
    const spell = makeSpell({
      key: 'XGE:Shadow Blade',
      name: 'Shadow Blade',
      level: 2,
      automation: 'manual',
      concentration: true,
      damage: { dice: ['2d8', '3d8', '4d8', '5d8'], types: ['psychic'] },
      duration: [{ type: 'timed', concentration: true, duration: { type: 'minute', amount: 1 } }],
      upcast: {
        tiers: [
          { level: 3, dice: '3d8' },
          { level: 5, dice: '4d8' },
          { level: 7, dice: '5d8' },
        ],
      },
    });
    const base = automationForSpell(spell, { castLevel: 2 });
    expect(base.resolution).toBe('effect');
    expect(base.concentration).toBe(true);
    expect(base.effects?.[0]?.shadowBlade).toEqual({ dice: '2d8', inHand: true });
    expect(automationForSpell(spell, { castLevel: 3 }).effects?.[0]?.shadowBlade?.dice).toBe('3d8');
    expect(automationForSpell(spell, { castLevel: 5 }).effects?.[0]?.shadowBlade?.dice).toBe('4d8');
    expect(automationForSpell(spell, { castLevel: 9 }).effects?.[0]?.shadowBlade?.dice).toBe('5d8');
    expect(spellAutomated(spell)).toBe(true);
  });

  it('B5: Magic Stone — действие «Бросок камня» (дальняя заклинательная атака) и 3 заряда', () => {
    const spell = makeSpell({
      key: 'XGE:Magic Stone',
      name: 'Magic Stone',
      level: 0,
      automation: 'manual',
      time: [{ number: 1, unit: 'bonus' }],
      damage: { dice: ['1d6'], types: ['bludgeoning'] },
      duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 } }],
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('effect');
    expect(def.maxRounds).toBe(10);
    const effect = def.effects?.[0];
    expect(effect?.to).toBe('self');
    expect(effect?.charges).toEqual({ count: 3 });
    const throwAction = effect?.actions?.[0];
    expect(throwAction?.id).toBe('throw');
    expect(throwAction?.cost).toBe('action');
    expect(throwAction?.def?.resolution).toBe('attack');
    expect(throwAction?.def?.attack).toEqual({ rangeType: 'ranged' });
    expect(throwAction?.def?.targeting).toEqual({ kind: 'creature', range: 60 });
    expect(throwAction?.def?.damage).toEqual({ dice: '1d6', types: ['bludgeoning'], abilityMod: true });
    expect(spellAutomated(spell)).toBe(true);
  });

  it('B5: Conjure Minor Elementals — эманация 15 фт, +2d8 типом варианта, сложная местность', () => {
    const spell = makeSpell({
      key: 'XPHB:Conjure Minor Elementals',
      name: 'Conjure Minor Elementals',
      level: 4,
      automation: 'manual',
      concentration: true,
      damage: { dice: ['2d8'], types: ['acid', 'cold', 'fire', 'lightning'] },
      duration: [{ type: 'timed', concentration: true, duration: { type: 'minute', amount: 10 } }],
      upcast: { above: 4, dice: '1d8' },
    });
    const def = automationForSpell(spell, { castLevel: 4, variant: 'cold' });
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    expect(def.maxRounds).toBeUndefined();
    expect(def.zone?.area).toEqual({ shape: 'sphere', size: 15 });
    expect(def.zone?.anchor).toBe('source');
    expect(def.zone?.side).toBe('hostile');
    expect(def.zone?.flags).toEqual({ difficultTerrain: true });
    const aura = def.zone?.aura?.effects?.[0];
    expect(trigger(aura, 'damaged')?.extraDamage).toEqual({ dice: '2d8', damageType: 'cold', from: 'source' });
    expect(aura?.variant).toBe('cold');
    expect(trigger(automationForSpell(spell, { castLevel: 6 }).zone?.aura?.effects?.[0], 'damaged')?.extraDamage?.dice).toBe('4d8');
    expect(spellAutomated(spell)).toBe(true);
  });

  it('B2: Spirit Shroud — аура 10 фт: −10 футов и доп. урон от атак кастера', () => {
    const spell = makeSpell({
      key: 'TCE:Spirit Shroud',
      name: 'Spirit Shroud',
      level: 3,
      automation: 'manual',
      concentration: true,
      damage: { dice: ['1d8'], types: ['radiant', 'necrotic', 'cold'] },
      duration: [{ type: 'timed', concentration: true, duration: { type: 'minute', amount: 1 } }],
      upcast: { above: 3, every: 2, dice: '1d8' },
    });
    const def = automationForSpell(spell, { variant: 'radiant' });
    expect(def.concentration).toBe(true);
    expect(def.maxRounds).toBe(10);
    expect(def.zone?.area).toEqual({ shape: 'sphere', size: 10 });
    expect(def.zone?.side).toBe('hostile');
    const aura = def.zone?.aura?.effects?.[0];
    expect(aura?.modifiers[0]).toMatchObject({ target: 'speed', mode: 'add', value: -10 });
    expect(trigger(aura, 'damaged')?.extraDamage).toEqual({ dice: '1d8', damageType: 'radiant', from: 'source' });
    expect(trigger(automationForSpell(spell, { castLevel: 5 }).zone?.aura?.effects?.[0], 'damaged')?.extraDamage?.dice).toBe('2d8');
    expect(trigger(automationForSpell(spell, { castLevel: 7 }).zone?.aura?.effects?.[0], 'damaged')?.extraDamage?.dice).toBe('3d8');
    expect(spellAutomated(spell)).toBe(true);
  });

  it('B2: Flame Arrows — 12 боеприпасов, дальние оружейные атаки +1d6 огнём', () => {
    const spell = makeSpell({
      key: 'XGE:Flame Arrows',
      name: 'Flame Arrows',
      level: 3,
      automation: 'manual',
      concentration: true,
      duration: [{ type: 'timed', concentration: true, duration: { type: 'hour', amount: 1 } }],
    });
    const def = automationForSpell(spell);
    const effect = def.effects?.[0];
    expect(def.targeting).toEqual({ kind: 'creature', range: 5 });
    expect(effect?.charges).toEqual({ count: 12, on: 'rangedWeaponAttack' });
    expect(effect?.modifiers[0]).toMatchObject({
      target: 'damage',
      mode: 'add',
      value: '1d6fire',
      filter: { weapon: true, unarmed: false, attackType: 'ranged' },
    });
    expect(spellAutomated(spell)).toBe(true);
  });

  it('B2: Fire Shield — warm/chill: сопротивление и ответные 2d8', () => {
    const spell = makeSpell({ key: 'XPHB:Fire Shield', name: 'Fire Shield', level: 4, automation: 'manual' });
    const warm = automationForSpell(spell, { variant: 'warm' }).effects?.[0];
    expect(warm?.modifiers[0]?.filter?.damageType).toBe('cold');
    expect(trigger(warm, 'damaged')?.damage).toEqual({
      to: 'source',
      damageType: 'fire',
      dice: '2d8',
      meleeOnly: true,
    });
    const chill = automationForSpell(spell, { variant: 'chill' }).effects?.[0];
    expect(chill?.modifiers[0]?.filter?.damageType).toBe('fire');
    expect(trigger(chill, 'damaged')?.damage).toEqual({
      to: 'source',
      damageType: 'cold',
      dice: '2d8',
      meleeOnly: true,
    });
    expect(spellAutomated(spell)).toBe(true);
  });

  it('B2: Shadow of Moil — помеха атакам, сопротивление излучению, ответные 2d8 некротикой', () => {
    const spell = makeSpell({
      key: 'XGE:Shadow of Moil',
      name: 'Shadow of Moil',
      level: 4,
      automation: 'manual',
      concentration: true,
    });
    const effect = automationForSpell(spell).effects?.[0];
    expect(effect?.modifiers[0]).toMatchObject({
      target: 'attack',
      mode: 'disadvantage',
      filter: { direction: 'against' },
    });
    expect(effect?.modifiers[1]).toMatchObject({
      target: 'damage',
      mode: 'resistance',
      filter: { damageType: 'radiant' },
    });
    expect(trigger(effect, 'hitByAttack')?.damage).toEqual({ to: 'source', damageType: 'necrotic', dice: '2d8' });
    expect(spellAutomated(spell)).toBe(true);
  });

  it('Помощь: разбудить цель в 5 фт (utility wake)', () => {
    const def = automationForAction(findBaseAction('help')!);
    expect(def?.utility).toMatchObject({ kind: 'wake' });
    expect(def?.targeting).toEqual({ kind: 'creature', range: 5 });
  });

  it('Eyebite — первичный вариант и три действия на ход', () => {
    const eyebite = makeSpell({
      key: 'XPHB:Eyebite',
      name: 'Eyebite',
      level: 6,
      automation: 'manual',
      concentration: true,
      save: ['wis'],
    });
    const def = automationForSpell(eyebite, { variant: 'panicked' });
    expect(def.resolution).toBe('effect');
    expect(def.save).toEqual({ ability: 'wis' });
    expect(def.targeting).toEqual({ kind: 'creature', range: 60 });
    const carrier = def.effects?.[0];
    expect(carrier?.to).toBe('self');
    expect(carrier?.actions?.map((a) => a.id)).toEqual(['eyebite:asleep', 'eyebite:panicked', 'eyebite:sickened']);
    expect(carrier?.actions?.every((a) => a.cost === 'action' && a.def?.targeting?.kind === 'creature')).toBe(true);
    const initial = def.effects?.[1];
    expect(initial?.conditions).toEqual(['frightened']);
    expect(initial?.markSaved).toBe(true);
    const defaultDef = automationForSpell(eyebite);
    expect(defaultDef.effects?.[1]?.conditions).toEqual(['unconscious']);
    expect(trigger(defaultDef.effects?.[1], 'damaged')?.endEffect).toBe(true);
    expect(spellAutomated(eyebite)).toBe(true);
  });

  it('Irresistible Dance — Charmed, танец и повторный спас «Собраться»', () => {
    const dance = makeSpell({
      key: "XPHB:Otto's Irresistible Dance",
      name: 'Irresistible Dance',
      level: 6,
      automation: 'manual',
      concentration: true,
      save: ['wis'],
    });
    const def = automationForSpell(dance);
    expect(def.resolution).toBe('effect');
    expect(def.save).toEqual({ ability: 'wis' });
    expect(def.targeting).toEqual({ kind: 'creature', range: 30 });
    const effect = def.effects?.[0];
    expect(effect?.conditions).toBeUndefined();
    expect(effect?.modifiers.some((m) => m.target === 'speed' && m.mode === 'multiply' && m.value === 0)).toBe(true);
    expect(effect?.modifiers.some((m) => m.target === 'save' && m.mode === 'disadvantage' && m.filter?.ability === 'dex')).toBe(
      true
    );
    expect(effect?.modifiers.some((m) => m.target === 'attack' && m.mode === 'advantage' && m.filter?.direction === 'against')).toBe(
      true
    );
    expect(effect?.escape).toMatchObject({ kind: 'save', ability: 'wis', label: 'Собраться' });
    expect(def.saveSuccess?.[0]?.duration).toEqual({ type: 'endOfTurn', of: 'target' });
    expect(spellAutomated(dance)).toBe(true);
  });

  it('Scatter — до пяти целей, точки в 120 фт от кастера', () => {
    const scatter = makeSpell({ key: 'XGE:Scatter', name: 'Scatter', level: 6, automation: 'manual' });
    const def = automationForSpell(scatter);
    expect(def.resolution).toBe('utility');
    expect(def.utility).toMatchObject({ kind: 'scatter', targets: 5, destinationFeet: 120 });
    expect(spellAutomated(scatter)).toBe(true);
  });

  it("Pass without Trace — аура +10 к Скрытности, привязана к кастеру", () => {
    const passTrace = makeSpell({
      key: 'XPHB:Pass without Trace',
      name: 'Pass without Trace',
      level: 2,
      automation: 'manual',
      concentration: true,
    });
    const def = automationForSpell(passTrace);
    expect(def.resolution).toBe('effect');
    expect(def.zone?.anchor).toBe('source');
    expect(def.zone?.area).toEqual({ shape: 'sphere', size: 30 });
    expect(def.zone?.aura?.effects?.[0]?.modifiers[0]).toMatchObject({
      target: 'check',
      mode: 'add',
      value: 10,
      filter: { skill: 'stealth' },
    });
    expect(spellAutomated(passTrace)).toBe(true);
  });

  it('Searing Smite — урон при попадании и в начале хода, спас CON до успеха', () => {
    const searing = makeSpell({
      key: 'XPHB:Searing Smite',
      name: 'Searing Smite',
      level: 1,
      automation: 'manual',
      damage: { dice: ['1d6'], types: ['fire'] },
      save: ['con'],
      higherLevel: ['All the damage increases by 1d6 for each spell slot level above 1.'],
    });
    const def = automationForSpell(searing, { castLevel: 2 });
    expect(def.resolution).toBe('auto');
    expect(def.damage?.dice).toBe('1d6 + 1d6');
    const effect = def.effects?.[0];
    expect(effect?.duration).toEqual({ type: 'untilSave', ability: 'con', dc: 0, timing: 'start' });
    expect(trigger(effect, 'startOfTurn')?.turn?.damage?.dice).toBe('1d6 + 1d6');
    expect(spellAutomated(searing)).toBe(true);
  });

  it('Ensnaring Strike — спас STR, опутан и урон в начале хода, выпутывание', () => {
    const ensnaring = makeSpell({
      key: 'XPHB:Ensnaring Strike',
      name: 'Ensnaring Strike',
      level: 1,
      automation: 'manual',
      damage: { dice: ['1d6'], types: ['piercing'] },
      save: ['str'],
      concentration: true,
      higherLevel: ['The damage increases by 1d6 for each spell slot level above 1.'],
    });
    const def = automationForSpell(ensnaring, { castLevel: 1 });
    expect(def.resolution).toBe('save');
    expect(def.concentration).toBe(true);
    expect(def.save).toEqual({ ability: 'str' });
    const effect = def.effects?.[0];
    expect(effect?.conditions).toEqual(['restrained']);
    expect(effect?.escape).toEqual({ ability: 'str', skill: 'athletics' });
    expect(trigger(effect, 'startOfTurn')?.turn?.damage?.dice).toBe('1d6');
    expect(spellAutomated(ensnaring)).toBe(true);
  });

  it('XPHB-смайты — доп. кости с апкастом, спас и эффекты при провале', () => {
    const divine = makeSpell({
      key: 'XPHB:Divine Smite',
      name: 'Divine Smite',
      level: 1,
      damage: { dice: ['2d8'], types: ['radiant'] },
      upcast: { above: 1, dice: '1d8' },
    });
    expect(automationForSpell(divine, { castLevel: 3 }).damage).toEqual({ dice: '2d8 + 1d8 + 1d8', types: ['radiant'] });
    expect(spellAutomated(divine)).toBe(true);

    const thunderous = makeSpell({
      key: 'XPHB:Thunderous Smite',
      name: 'Thunderous Smite',
      level: 1,
      damage: { dice: ['2d6'], types: ['thunder'] },
      upcast: { above: 1, dice: '1d6' },
    });
    const thunder = automationForSpell(thunderous, { castLevel: 2 });
    expect(thunder.damage?.dice).toBe('2d6 + 1d6');
    expect(thunder.save).toEqual({ ability: 'str' });
    expect(thunder.force).toEqual({ kind: 'push', feet: 10 });
    expect(thunder.effects?.[0]?.conditions).toEqual(['prone']);

    const wrathful = makeSpell({
      key: 'XPHB:Wrathful Smite',
      name: 'Wrathful Smite',
      level: 1,
      damage: { dice: ['1d6'], types: ['necrotic'] },
      upcast: { above: 1, dice: '1d6' },
    });
    const wrath = automationForSpell(wrathful, { castLevel: 2 });
    expect(wrath.damage?.dice).toBe('1d6 + 1d6');
    expect(wrath.concentration).toBe(true);
    expect(wrath.effects?.[0]?.conditions).toEqual(['frightened']);
    expect(wrath.effects?.[0]?.duration).toEqual({ type: 'untilSave', ability: 'wis', dc: 0, timing: 'start' });

    const blinding = makeSpell({
      key: 'XPHB:Blinding Smite',
      name: 'Blinding Smite',
      level: 3,
      damage: { dice: ['3d8'], types: ['radiant'] },
      upcast: { above: 3, dice: '1d8' },
    });
    const blind = automationForSpell(blinding, { castLevel: 4 });
    expect(blind.damage?.dice).toBe('3d8 + 1d8');
    expect(blind.effects?.[0]?.conditions).toEqual(['blinded']);
    expect(blind.effects?.[0]?.duration).toEqual({ type: 'untilSave', ability: 'con', dc: 0, timing: 'start' });

    const shining = makeSpell({
      key: 'XPHB:Shining Smite',
      name: 'Shining Smite',
      level: 2,
      damage: { dice: ['2d6'], types: ['radiant'] },
      upcast: { above: 2, dice: '1d6' },
    });
    const shine = automationForSpell(shining, { castLevel: 3 });
    expect(shine.damage?.dice).toBe('2d6 + 1d6');
    expect(shine.effects?.[0]?.light).toEqual({ bright: 0, dim: 5 });
    expect(shine.effects?.[0]?.conditionImmunities).toEqual(['invisible']);
    expect(shine.effects?.[0]?.modifiers[0]).toMatchObject({
      target: 'attack',
      mode: 'advantage',
      filter: { direction: 'against' },
    });

    const staggering = makeSpell({
      key: 'XPHB:Staggering Smite',
      name: 'Staggering Smite',
      level: 4,
      damage: { dice: ['4d6'], types: ['psychic'] },
    });
    const stagger = automationForSpell(staggering);
    expect(stagger.damage?.dice).toBe('4d6');
    expect(stagger.effects?.[0]?.duration).toEqual({ type: 'endOfTurn', of: 'source' });
    expect(stagger.effects?.[0]?.conditions).toEqual(['stunned']);

    const banishing = makeSpell({
      key: 'XPHB:Banishing Smite',
      name: 'Banishing Smite',
      level: 5,
      damage: { dice: ['5d10'], types: ['force'] },
    });
    const banish = automationForSpell(banishing, { castLevel: 7 });
    expect(banish.damage?.dice).toBe('5d10');
    expect(banish.save).toEqual({ ability: 'cha' });
    expect(banish.concentration).toBe(true);
    expect(banish.effects?.[0]?.banish).toBe(true);
    expect(banish.effects?.[0]?.duration).toEqual({ type: 'rounds', rounds: 10 });
    expect(banish.effects?.[0]?.conditions).toEqual(['incapacitated']);
  });

  it('Hail of Thorns и Lightning Arrow — ranged-смайты со спасом вокруг цели', () => {
    const hail = makeSpell({
      key: 'XPHB:Hail of Thorns',
      name: 'Hail of Thorns',
      level: 1,
      damage: { dice: ['1d10'], types: ['piercing'] },
      upcast: { above: 1, dice: '1d10' },
    });
    const h = automationForSpell(hail, { castLevel: 2 });
    expect(h.damage).toEqual({ dice: '1d10 + 1d10', types: ['piercing'] });
    expect(h.weaponAttack?.replace).toBeUndefined();
    expect(h.weaponAttack?.secondary).toMatchObject({
      rangeFeet: 5,
      dice: '1d10 + 1d10',
      damageType: 'piercing',
      save: { ability: 'dex', half: true },
      includePrimary: true,
    });
    expect(spellAutomated(hail)).toBe(true);

    const arrow = makeSpell({
      key: 'XPHB:Lightning Arrow',
      name: 'Lightning Arrow',
      level: 3,
      damage: { dice: ['4d8', '2d8'], types: ['lightning'] },
      upcast: { above: 3, dice: '1d8' },
    });
    const a = automationForSpell(arrow, { castLevel: 4 });
    expect(a.damage).toEqual({ dice: '4d8 + 1d8', types: ['lightning'] });
    expect(a.weaponAttack?.replace).toBe(true);
    expect(a.weaponAttack?.secondary).toMatchObject({
      rangeFeet: 10,
      dice: '2d8 + 1d8',
      damageType: 'lightning',
      save: { ability: 'dex', half: true },
    });
    expect(a.weaponAttack?.secondary?.includePrimary).toBeUndefined();
    expect(spellAutomated(arrow)).toBe(true);
  });

  it('Booming Blade, True Strike и Zephyr Strike — наездники и эффекты', () => {
    const bladeTiers = [
      { level: 5, dice: '1d8' },
      { level: 11, dice: '2d8' },
      { level: 17, dice: '3d8' },
    ];
    const booming = makeSpell({ key: 'TCE:Booming Blade', name: 'Booming Blade', level: 0, cantrip: bladeTiers });
    const l1 = automationForSpell(booming, { characterLevel: 1 });
    expect(l1.weaponAttack?.riderDice).toBeUndefined();
    expect(trigger(l1.weaponAttack?.hitEffect, 'willingMove')?.damage).toEqual({
      to: 'self',
      dice: '1d8',
      damageType: 'thunder',
      feet: 5,
    });
    expect(l1.weaponAttack?.hitEffect?.duration).toEqual({ type: 'endOfTurn', of: 'source' });
    const l5 = automationForSpell(booming, { characterLevel: 5 });
    expect(l5.weaponAttack?.riderDice).toBe('1d8thunder');
    expect(trigger(l5.weaponAttack?.hitEffect, 'willingMove')?.damage?.dice).toBe('2d8');
    const l17 = automationForSpell(booming, { characterLevel: 17 });
    expect(l17.weaponAttack?.riderDice).toBe('3d8thunder');
    expect(trigger(l17.weaponAttack?.hitEffect, 'willingMove')?.damage?.dice).toBe('4d8');
    expect(spellAutomated(booming)).toBe(true);

    const trueStrike = makeSpell({
      key: 'XPHB:True Strike',
      name: 'True Strike',
      level: 0,
      cantrip: [
        { level: 5, dice: '1d6' },
        { level: 11, dice: '2d6' },
        { level: 17, dice: '3d6' },
      ],
    });
    expect(automationForSpell(trueStrike, { characterLevel: 1 }).weaponAttack?.riderDice).toBeUndefined();
    expect(automationForSpell(trueStrike, { characterLevel: 5 }).weaponAttack).toMatchObject({
      anyWeapon: true,
      spellAbility: true,
      riderDice: '1d6radiant',
    });
    expect(spellVariantDef('XPHB:True Strike')?.options).toEqual(['weapon', 'radiant']);
    expect(spellAutomated(trueStrike)).toBe(true);

    const zephyr = makeSpell({ key: 'XGE:Zephyr Strike', name: 'Zephyr Strike', level: 1 });
    const z = automationForSpell(zephyr);
    expect(z.resolution).toBe('effect');
    expect(z.concentration).toBe(true);
    const zEffect = z.effects?.[0];
    expect(zEffect?.restrictions?.ignoresOpportunityAttacks).toBe(true);
    expect(zEffect?.consumeOnAttackRoll).toBe(true);
    expect(zEffect?.zephyrStrike).toEqual({ dice: '1d8', damageType: 'force', speedFeet: 30 });
    expect(zEffect?.modifiers[0]).toMatchObject({ target: 'attack', mode: 'advantage', filter: { weapon: true } });
    expect(spellAutomated(zephyr)).toBe(true);
  });

  it('лимит «1 минута» = 10 раундов; больше минуты и instant — без лимита', () => {
    const bless = makeSpell({
      key: 'XPHB:Bless',
      name: 'Bless',
      level: 1,
      duration: [{ type: 'timed', concentration: true, duration: { type: 'minute', amount: 1 } }],
    });
    expect(automationForSpell(bless).maxRounds).toBe(10);

    const hex = makeSpell({
      key: 'XPHB:Hex',
      name: 'Hex',
      level: 1,
      duration: [{ type: 'timed', concentration: true, duration: { type: 'hour', amount: 1 } }],
    });
    expect(automationForSpell(hex).maxRounds).toBeUndefined();

    const guardians = makeSpell({
      key: 'XPHB:Spirit Guardians',
      name: 'Spirit Guardians',
      level: 3,
      duration: [{ type: 'timed', concentration: true, duration: { type: 'minute', amount: 10 } }],
    });
    expect(automationForSpell(guardians).maxRounds).toBeUndefined();

    const thunderous = makeSpell({ key: 'XPHB:Thunderous Smite', name: 'Thunderous Smite', level: 1 });
    expect(automationForSpell(thunderous).maxRounds).toBeUndefined();
  });

  it('Freedom of Movement — каталог: иммунитеты, скорость и местность', () => {
    const fom = makeSpell({ key: 'XPHB:Freedom of Movement', name: 'Freedom of Movement', level: 4, automation: 'manual' });
    const def = automationForSpell(fom);
    const effect = def.effects?.[0];
    expect(def.resolution).toBe('effect');
    expect(effect?.conditionImmunities).toEqual(['paralyzed', 'restrained']);
    expect(effect?.immuneToSpeedReduction).toBe(true);
    expect(effect?.ignoresDifficultTerrain).toBe(true);
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 600 });
    expect(spellAutomated(fom)).toBe(true);
  });

  it('без механики — manual', () => {
    const def = automationForSpell(makeSpell({ level: 0, automation: 'manual' }));
    expect(def.resolution).toBe('manual');
  });

  it('каталог важнее деривации (Bless с «фантомными» костями)', () => {
    const spell = makeSpell({
      key: 'XPHB:Bless',
      name: 'Bless',
      damage: { dice: ['1d4'], types: ['radiant'] },
      save: ['cha'],
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('effect');
    expect(def.damage).toBeUndefined();
    expect(def.effects?.[0]?.targets).toBe(3);
  });

  it('Shield из каталога: +5 AC до конца хода', () => {
    const def = automationForSpell(makeSpell({ key: 'XPHB:Shield', name: 'Shield', automation: 'manual' }));
    expect(def.resolution).toBe('effect');
    expect(def.effects?.[0]?.modifiers[0]).toMatchObject({ target: 'ac', mode: 'add', value: 5 });
  });

  it('Expeditious Retreat: эффект выдаёт Рывок бонусным действием', () => {
    const def = automationForSpell(
      makeSpell({ key: 'XPHB:Expeditious Retreat', name: 'Expeditious Retreat', automation: 'manual' })
    );
    const effect = def.effects?.[0];
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    expect(effect?.to).toBe('self');
    expect(effect?.actions).toEqual([{ id: 'dash', name: 'Рывок', cost: 'bonus', baseActionId: 'dash' }]);
  });

  it("Dragon's Breath: эффект выдаёт Выдох с типом урона и скейлом от круга", () => {
    const spell = makeSpell({
      key: "XPHB:Dragon's Breath",
      name: "Dragon's Breath",
      level: 2,
      save: ['dex'],
      saveHalf: true,
      areaSpec: { shape: 'cone', size: 15 },
      damage: { dice: ['3d6'], types: ['acid', 'cold', 'fire', 'lightning', 'poison'] },
      higherLevel: ['The damage increases by 1d6 for each spell slot level above 2.'],
    });
    const def = automationForSpell(spell, { castLevel: 3, variant: 'cold' });
    const action = def.effects?.[0]?.actions?.[0];
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    expect(def.effects?.[0]?.variant).toBe('cold');
    expect(action?.cost).toBe('action');
    expect(action?.def?.resolution).toBe('save');
    expect(action?.def?.save).toEqual({ ability: 'dex', half: true });
    expect(action?.def?.damage).toEqual({ dice: '3d6 + 1d6', types: ['cold'] });
    expect(action?.def?.area).toEqual({ shape: 'cone', size: 15 });
    expect(action?.def?.targeting).toEqual({ kind: 'area', area: { shape: 'cone', size: 15 }, range: 15 });
  });

  it('Vampiric Touch: атака при касте, повтор действием, вытягивание жизни', () => {
    const spell = makeSpell({
      key: 'XPHB:Vampiric Touch',
      name: 'Vampiric Touch',
      level: 3,
      spellAttack: 'melee',
      damage: { dice: ['3d6'], types: ['necrotic'] },
      higherLevel: ['The damage increases by 1d6 for each spell slot level above 3.'],
    });
    const def = automationForSpell(spell, { castLevel: 4 });
    expect(def.resolution).toBe('attack');
    expect(def.attack?.rangeType).toBe('melee');
    expect(def.damage).toEqual({ dice: '3d6 + 1d6', types: ['necrotic'] });
    expect(def.lifesteal).toBe(true);
    expect(def.concentration).toBe(true);
    const action = def.effects?.[0]?.actions?.[0];
    expect(action?.cost).toBe('action');
    expect(action?.def?.resolution).toBe('attack');
    expect(action?.def?.damage).toEqual({ dice: '3d6 + 1d6', types: ['necrotic'] });
    expect(action?.def?.targeting).toEqual({ kind: 'creature', range: 5 });
  });

  it('Flame Blade: клинок даёт атаку с мод. характеристики', () => {
    const spell = makeSpell({ key: 'XPHB:Flame Blade', name: 'Flame Blade', level: 2 });
    const def = automationForSpell(spell, { castLevel: 2 });
    const action = def.effects?.[0]?.actions?.[0];
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    expect(action?.cost).toBe('action');
    expect(action?.def?.damage).toEqual({ dice: '3d6', types: ['fire'], abilityMod: true });
  });

  it('Sunbeam: луч при касте (слепота) и повтор действием', () => {
    const spell = makeSpell({
      key: 'XPHB:Sunbeam',
      name: 'Sunbeam',
      level: 6,
      save: ['con'],
      saveHalf: true,
      damage: { dice: ['6d8'], types: ['radiant'] },
      areaSpec: { shape: 'line', size: 60, width: 5 },
    });
    const def = automationForSpell(spell, { castLevel: 6 });
    expect(def.resolution).toBe('save');
    expect(def.save).toEqual({ ability: 'con', half: true });
    expect(def.damage?.types).toEqual(['radiant']);
    expect(def.effects?.[0]?.conditions).toEqual(['blinded']);
    const action = def.effects?.[1]?.actions?.[0];
    expect(action?.cost).toBe('action');
    expect(action?.def?.resolution).toBe('save');
    expect(action?.def?.effects?.[0]?.conditions).toEqual(['blinded']);
  });

  it('Conjure Woodland Beings: аура по врагам, кости от круга, Отход бонусом', () => {
    const spell = makeSpell({
      key: 'XPHB:Conjure Woodland Beings',
      name: 'Conjure Woodland Beings',
      level: 4,
      save: ['wis'],
      saveHalf: true,
      damage: { dice: ['5d8'], types: ['force'] },
      higherLevel: ['The damage increases by 1d8 for each spell slot level above 4.'],
    });
    const def = automationForSpell(spell, { castLevel: 5 });
    expect(def.side).toBe('hostile');
    expect(def.damage).toEqual({ dice: '5d8 + 1d8', types: ['force'] });
    expect(def.zone?.side).toBe('hostile');
    expect(def.zone?.triggers?.endOfTurn?.damage?.dice).toBe('5d8 + 1d8');
    expect(def.effects?.[0]?.actions?.[0]).toEqual({
      id: 'disengage',
      name: 'Отход',
      cost: 'bonus',
      baseActionId: 'disengage',
    });
  });

  it("spellAutomated: билдеры (Dragon's Breath, Sunbeam, Vampiric Touch) автоматизированы", () => {
    expect(spellAutomated({ key: "XPHB:Dragon's Breath", automation: 'manual' })).toBe(true);
    expect(spellAutomated({ key: 'XPHB:Sunbeam', automation: 'manual' })).toBe(true);
    expect(spellAutomated({ key: 'XPHB:Vampiric Touch', automation: 'manual' })).toBe(true);
  });

  it('Heat Metal: авто-урон, помеха на атаки/проверки, повтор бонусом', () => {
    const spell = makeSpell({
      key: 'XPHB:Heat Metal',
      name: 'Heat Metal',
      level: 2,
      damage: { dice: ['2d8'], types: ['fire'] },
      higherLevel: ['The damage increases by 1d8 for each spell slot level above 2.'],
    });
    const def = automationForSpell(spell, { castLevel: 3 });
    expect(def.resolution).toBe('auto');
    expect(def.concentration).toBe(true);
    expect(def.damage).toEqual({ dice: '2d8 + 1d8', types: ['fire'] });
    expect(def.effects?.[0]?.modifiers?.map((m) => [m.target, m.mode])).toEqual([
      ['attack', 'disadvantage'],
      ['check', 'disadvantage'],
    ]);
    expect(def.effects?.[0]?.duration).toEqual({ type: 'endOfTurn', of: 'source' });
    const action = def.effects?.[1]?.actions?.[0];
    expect(action?.cost).toBe('bonus');
    expect(action?.def?.resolution).toBe('auto');
    expect(action?.def?.damage).toEqual({ dice: '2d8 + 1d8', types: ['fire'] });
    expect(action?.def?.targeting).toEqual({ kind: 'creature', range: 60 });
  });

  it('Witch Bolt: атака 2d12 (+1d12/круг) и повтор 1d12 бонусом', () => {
    const spell = makeSpell({
      key: 'XPHB:Witch Bolt',
      name: 'Witch Bolt',
      level: 1,
      automation: 'manual',
      spellAttack: 'ranged',
      damage: { dice: ['2d12'], types: ['lightning'] },
      upcast: { above: 1, dice: '1d12' },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('attack');
    expect(def.concentration).toBe(true);
    expect(def.damage?.dice).toBe('2d12lightning');
    const carrier = def.effects?.[0];
    expect(carrier?.to).toBe('self');
    const action = carrier?.actions?.[0];
    expect(action?.cost).toBe('bonus');
    expect(action?.def?.resolution).toBe('auto');
    expect(action?.def?.damage).toEqual({ dice: '1d12', types: ['lightning'] });
    expect(action?.def?.targeting).toEqual({ kind: 'creature', range: 60 });
    expect(automationForSpell(spell, { castLevel: 3 }).damage?.dice).toBe('4d12lightning');
    expect(spellAutomated({ key: 'XPHB:Witch Bolt', automation: 'manual' })).toBe(true);
  });

  it("Melf's Acid Arrow: промах — половина, попадание — 2d4 в конце следующего хода", () => {
    const spell = makeSpell({
      key: "XPHB:Melf's Acid Arrow",
      name: "Melf's Acid Arrow",
      level: 2,
      automation: 'manual',
      spellAttack: 'ranged',
      damage: { dice: ['4d4'], types: ['acid'] },
      upcast: { above: 2, dice: '1d4' },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('attack');
    expect(def.halfOnMiss).toBe(true);
    expect(def.damage?.dice).toBe('4d4acid');
    expect(trigger(def.effects?.[0], 'endOfTurn')?.turn?.damage).toEqual({ dice: '2d4acid', types: ['acid'] });
    const up = automationForSpell(spell, { castLevel: 4 });
    expect(up.damage?.dice).toBe('6d4acid');
    expect(trigger(up.effects?.[0], 'endOfTurn')?.turn?.damage?.dice).toBe('4d4acid');
    expect(spellAutomated({ key: "XPHB:Melf's Acid Arrow", automation: 'manual' })).toBe(true);
  });

  it('Enervation: повтор действием только при провале; успех — отдельный бросок 2d8', () => {
    const spell = makeSpell({
      key: 'XGE:Enervation',
      name: 'Enervation',
      level: 5,
      automation: 'manual',
      save: ['dex'],
      saveHalf: true,
      damage: {
        dice: ['2d8', '4d8', '4d8;2d8'],
        types: ['necrotic'],
        parts: [
          { dice: '2d8', types: ['necrotic'], role: 'success' },
          { dice: '4d8', types: ['necrotic'], role: 'main' },
          { dice: '4d8', types: ['necrotic'], role: 'repeat' },
        ],
      },
      upcast: { above: 5, dice: '1d8' },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('save');
    expect(def.save).toEqual({ ability: 'dex' });
    expect(def.damage?.dice).toBe('4d8necrotic');
    expect(def.successDamage?.dice).toBe('2d8necrotic');
    const carrier = def.effects?.[0];
    expect(carrier?.to).toBe('self');
    expect(carrier?.selfOnFail).toBe(true);
    const action = carrier?.actions?.[0];
    expect(action?.cost).toBe('action');
    expect(action?.def?.lifesteal).toBe(true);
    expect(action?.def?.damage?.dice).toBe('4d8necrotic');
    const up = automationForSpell(spell, { castLevel: 7 });
    expect(up.damage?.dice).toBe('6d8necrotic');
    expect(up.successDamage?.dice).toBe('4d8necrotic');
    expect(spellAutomated({ key: 'XGE:Enervation', automation: 'manual' })).toBe(true);
  });

  it("Melf's Minute Meteors: 6 зарядов (+2/круг), метеор бонусом — бурст 5 фт", () => {
    const spell = makeSpell({ key: "XGE:Melf's Minute Meteors", name: 'Minute Meteors', level: 3, automation: 'manual' });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    const effect = def.effects?.[0];
    expect(effect?.charges).toEqual({ count: 6 });
    const action = effect?.actions?.[0];
    expect(action?.cost).toBe('bonus');
    expect(action?.def?.resolution).toBe('save');
    expect(action?.def?.save).toEqual({ ability: 'dex', half: true });
    expect(action?.def?.damage).toEqual({ dice: '2d6', types: ['fire'] });
    expect(action?.def?.targeting).toEqual({
      kind: 'area',
      area: { shape: 'sphere', size: 5 },
      range: 120,
    });
    expect(automationForSpell(spell, { castLevel: 5 }).effects?.[0]?.charges?.count).toBe(10);
    expect(spellAutomated({ key: "XGE:Melf's Minute Meteors", automation: 'manual' })).toBe(true);
  });

  it('Immolation: спас DEX, горение со светом и уроном при провале повторного спаса', () => {
    const spell = makeSpell({
      key: 'XGE:Immolation',
      name: 'Immolation',
      level: 5,
      automation: 'manual',
      save: ['dex'],
      saveHalf: true,
      damage: { dice: ['8d6', '4d6'], types: ['fire'] },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('save');
    expect(def.concentration).toBe(true);
    expect(def.save).toEqual({ ability: 'dex', half: true });
    expect(def.damage).toEqual({ dice: '8d6fire', types: ['fire'] });
    const burn = def.effects?.[0];
    expect(burn?.light).toEqual({ bright: 30, dim: 30 });
    expect(burn?.duration).toMatchObject({
      type: 'untilSave',
      ability: 'dex',
      timing: 'end',
      damage: { dice: '4d6fire', types: ['fire'] },
    });
    expect(spellAutomated({ key: 'XGE:Immolation', automation: 'manual' })).toBe(true);
  });

  it('Hex/Hunter\'s Mark: метку можно перенести бонусным действием', () => {
    for (const key of ['XPHB:Hex', "XPHB:Hunter's Mark"]) {
      const def = automationForSpell(makeSpell({ key, name: key, automation: 'manual' }));
      const action = def.effects?.[0]?.actions?.[0];
      expect(action?.cost).toBe('bonus');
      expect(action?.def?.retarget).toBe(true);
      expect(action?.def?.targeting).toEqual({ kind: 'creature', range: 90 });
      expect(def.effects?.[1]?.mark).toBe(true);
    }
  });

  it('Hex: выбор характеристики даёт помеху на проверки цели', () => {
    const spell = makeSpell({ key: 'XPHB:Hex', name: 'Hex', automation: 'manual' });
    expect(spell.automation.choices?.[0]?.options).toEqual(['str', 'dex', 'con', 'int', 'wis', 'cha']);
    const def = automationForSpell(spell, { variant: 'int' });
    expect(def.effects?.[1]?.modifiers).toEqual([
      { target: 'check', mode: 'disadvantage', filter: { ability: 'int' } },
    ]);
  });

  it('свет: Faerie Fire dim, Sunbeam sunlight, Light/Daylight — источники света', () => {
    const faerie = automationForSpell(makeSpell({ key: 'XPHB:Faerie Fire', name: 'Faerie Fire', automation: 'manual' }));
    expect(faerie.effects?.[0]?.light).toEqual({ bright: 0, dim: 10 });

    const sun = automationForSpell(makeSpell({ key: 'XPHB:Sunbeam', name: 'Sunbeam', level: 6 }));
    expect(sun.effects?.[1]?.light).toEqual({ bright: 30, dim: 30, sunlight: true });

    const light = automationForSpell(makeSpell({ key: 'XPHB:Light', name: 'Light', level: 0 }));
    expect(light.resolution).toBe('effect');
    expect(light.effects?.[0]?.light).toEqual({ bright: 20, dim: 20 });
    expect(spellAutomated({ key: 'XPHB:Light', automation: 'manual' })).toBe(true);

    const daylight = automationForSpell(makeSpell({ key: 'XPHB:Daylight', name: 'Daylight', level: 3 }));
    expect(daylight.zone?.light).toEqual({ bright: 60, dim: 60, sunlight: true });
  });

  it('Silence: сфера молчания — запрет вербальных, оглохший и иммунитет к звуку', () => {
    const def = automationForSpell(makeSpell({ key: 'XPHB:Silence', name: 'Silence', level: 2, automation: 'manual' }));
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    const zone = def.zone;
    expect(zone?.area).toEqual({ shape: 'sphere', size: 20 });
    expect(zone?.containment).toBe('fullyWithin');
    expect(zone?.flags?.silence).toBe(true);
    const aura = zone?.aura?.effects?.[0];
    expect(aura?.conditions).toEqual(['deafened']);
    expect(aura?.modifiers[0]).toMatchObject({ target: 'damage', mode: 'immunity', filter: { damageType: 'thunder' } });
    expect(spellAutomated({ key: 'XPHB:Silence', automation: 'manual' })).toBe(true);
  });

  it("Jallarzi's Storm of Radiance: зона с составным спасом, сайленсом и триггерами", () => {
    const spell = makeSpell({
      key: "XPHB:Jallarzi's Storm of Radiance",
      name: 'Storm of Radiance',
      level: 5,
      automation: 'manual',
      upcast: { above: 5, dice: '1d10' },
    });
    const base = automationForSpell(spell);
    expect(base.resolution).toBe('save');
    expect(base.concentration).toBe(true);
    expect(base.save).toMatchObject({ ability: 'con', half: true });
    expect(base.damage).toEqual({ dice: '2d10radiant + 2d10thunder', types: ['radiant', 'thunder'] });
    const zone = base.zone;
    expect(zone?.area).toEqual({ shape: 'cylinder', size: 10 });
    expect(zone?.flags?.silence).toBe(true);
    expect(zone?.enterOncePerTurn).toBe(true);
    expect(zone?.aura?.effects?.[0]?.conditions).toEqual(['blinded', 'deafened']);
    expect(zone?.triggers?.enter?.damage?.dice).toBe('2d10radiant + 2d10thunder');
    expect(zone?.triggers?.endOfTurn?.save).toMatchObject({ ability: 'con', half: true });
    const up = automationForSpell(spell, { castLevel: 6 });
    expect(up.damage?.dice).toBe('3d10radiant + 3d10thunder');
    expect(up.zone?.triggers?.enter?.damage?.dice).toBe('3d10radiant + 3d10thunder');
    expect(spellAutomated({ key: "XPHB:Jallarzi's Storm of Radiance", automation: 'manual' })).toBe(true);
  });

  it('зоны с перемещением: Moonbeam, Flaming Sphere, Faithful Hound', () => {
    const moonbeam = automationForSpell(
      makeSpell({
        key: 'XPHB:Moonbeam',
        name: 'Moonbeam',
        level: 2,
        save: ['con'],
        saveHalf: true,
        damage: { dice: ['2d10'], types: ['radiant'] },
        higherLevel: ['The damage increases by 1d10 for each spell slot level above 2.'],
      }),
      { castLevel: 3 }
    );
    expect(moonbeam.damage).toEqual({ dice: '2d10 + 1d10', types: ['radiant'] });
    expect(moonbeam.zone?.light).toEqual({ bright: 0, dim: 5 });
    expect(moonbeam.zone?.triggers?.enter?.damage?.dice).toBe('2d10 + 1d10');
    expect(moonbeam.zone?.actions?.[0]).toMatchObject({ cost: 'action', def: { utility: { kind: 'moveZone', amount: 60 } } });

    const sphere = automationForSpell(
      makeSpell({
        key: 'XPHB:Flaming Sphere',
        name: 'Flaming Sphere',
        level: 2,
        save: ['dex'],
        saveHalf: true,
        damage: { dice: ['2d6'], types: ['fire'] },
      })
    );
    expect(sphere.resolution).toBe('effect');
    expect(sphere.damage).toBeUndefined();
    expect(sphere.zone?.triggers?.endOfTurn?.damage?.dice).toBe('2d6');
    expect(sphere.zone?.light).toEqual({ bright: 20, dim: 20 });
    expect(sphere.zone?.actions?.[0]).toMatchObject({ cost: 'bonus', def: { utility: { kind: 'moveZone', amount: 30 } } });

    const hound = automationForSpell(
      makeSpell({ key: "XPHB:Mordenkainen's Faithful Hound", name: 'Faithful Hound', level: 4, save: ['dex'] })
    );
    expect(hound.side).toBe('hostile');
    expect(hound.zone?.triggers?.endOfTurn).toMatchObject({
      save: { ability: 'dex' },
      damage: { dice: '4d8', types: ['force'] },
    });
    expect(hound.zone?.actions?.[0]).toMatchObject({ cost: 'action', def: { utility: { kind: 'moveZone', amount: 30 } } });
  });

  it('Call Lightning: туча-цилиндр 60, удар 5 фт при касте и повтор действием', () => {
    const spell = makeSpell({
      key: 'XPHB:Call Lightning',
      name: 'Call Lightning',
      level: 3,
      save: ['dex'],
      saveHalf: true,
      damage: { dice: ['3d10'], types: ['lightning'] },
      higherLevel: ['The damage increases by 1d10 for each spell slot level above 3.'],
    });
    const def = automationForSpell(spell, { castLevel: 4 });
    expect(def.resolution).toBe('save');
    expect(def.concentration).toBe(true);
    expect(def.damage).toEqual({ dice: '3d10 + 1d10', types: ['lightning'] });
    expect(def.area).toEqual({ shape: 'sphere', size: 5 });
    expect(def.zone?.area).toEqual({ shape: 'cylinder', size: 60 });
    const strike = def.zone?.actions?.[0];
    expect(strike?.cost).toBe('action');
    expect(strike?.def?.save).toEqual({ ability: 'dex', half: true });
    expect(strike?.def?.damage).toEqual({ dice: '3d10 + 1d10', types: ['lightning'] });
    expect(strike?.def?.targeting).toEqual({ kind: 'area', area: { shape: 'sphere', size: 5 }, range: 60 });
    expect(spellAutomated({ key: 'XPHB:Call Lightning', automation: 'manual' })).toBe(true);
  });

  it('эффектные дебаффы несут спас и концентрацию (Hold Person)', () => {
    const def = automationForSpell(makeSpell({ key: 'XPHB:Hold Person', name: 'Hold Person', automation: 'manual' }));
    expect(def.save).toEqual({ ability: 'wis', half: undefined });
    expect(def.concentration).toBe(true);
  });

  it('Banishment: спас CHA, 10 раундов концентрации и флаг изгнания', () => {
    const def = automationForSpell(makeSpell({ key: 'XPHB:Banishment', name: 'Banishment', automation: 'manual' }));
    expect(def.resolution).toBe('effect');
    expect(def.save).toEqual({ ability: 'cha', half: undefined });
    expect(def.concentration).toBe(true);
    const effect = def.effects?.[0];
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 10 });
    expect(effect?.concentration).toBe(true);
    expect(effect?.conditions).toEqual(['incapacitated']);
    expect(effect?.banish).toBe(true);
    expect(spellAutomated({ key: 'XPHB:Banishment', automation: 'manual' })).toBe(true);
  });

  it('Sleep: спас, эскалация в без сознания и пробуждение от урона', () => {
    const def = automationForSpell(makeSpell({ key: 'XPHB:Sleep', name: 'Sleep', automation: 'manual' }));
    const effect = def.effects?.[0];
    expect(def.save?.ability).toBe('wis');
    expect(effect?.conditions).toEqual(['incapacitated']);
    expect(effect?.escalate?.condition).toBe('unconscious');
    expect(trigger(effect, 'damaged')?.endEffect).toBe(true);
  });

  it('Hideous Laughter: спас WIS, prone+incapacitated, повтор от урона с преимуществом', () => {
    const def = automationForSpell(
      makeSpell({ key: "XPHB:Tasha's Hideous Laughter", name: 'Hideous Laughter', automation: 'manual' })
    );
    const effect = def.effects?.[0];
    expect(def.resolution).toBe('effect');
    expect(def.save?.ability).toBe('wis');
    expect(def.concentration).toBe(true);
    expect(effect?.conditions).toEqual(['incapacitated', 'prone']);
    expect(effect?.duration).toEqual({ type: 'untilSave', ability: 'wis', dc: 0, timing: 'end' });
    expect(trigger(effect, 'damaged')?.repeatSave).toEqual({ advantage: true });
  });

  it('Shocking Grasp: деривация атаки + добавка с запретом OA', () => {
    const spell = makeSpell({
      key: 'XPHB:Shocking Grasp',
      name: 'Shocking Grasp',
      level: 0,
      spellAttack: 'melee',
      damage: { dice: ['1d8'], types: ['lightning'] },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('attack');
    expect(def.damage?.dice).toBe('1d8');
    expect(def.effects?.[0]?.restrictions?.noOpportunityAttacks).toBe(true);
    expect(def.effects?.[0]?.duration).toEqual({ type: 'endOfTurn', of: 'target' });
  });

  it('Chill Touch: деривация атаки + запрет лечения до конца хода кастера', () => {
    const spell = makeSpell({
      key: 'XPHB:Chill Touch',
      name: 'Chill Touch',
      level: 0,
      spellAttack: 'melee',
      damage: { dice: ['1d10'], types: ['necrotic'] },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('attack');
    expect(def.damage?.dice).toBe('1d10');
    const effect = def.effects?.[0];
    expect(trigger(effect, 'healReceived')?.preventHeal).toBe(true);
    expect(effect?.to).toBe('targets');
    expect(effect?.duration).toEqual({ type: 'endOfTurn', of: 'source' });
  });

  it('Harm: спас CON с половиной + снижение максимума HP на полученный урон', () => {
    const spell = makeSpell({
      key: 'XPHB:Harm',
      name: 'Harm',
      level: 6,
      save: ['con'],
      saveHalf: true,
      damage: { dice: ['14d6'], types: ['necrotic'] },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('save');
    expect(def.save).toEqual({ ability: 'con', half: true });
    expect(def.damage?.dice).toBe('14d6');
    expect(def.maxHpFromDamage).toBe(true);
  });

  it('Spirit Guardians: деривация урона + зона с подстановкой костей', () => {
    const spell = makeSpell({
      key: 'XPHB:Spirit Guardians',
      name: 'Spirit Guardians',
      level: 3,
      save: ['wis'],
      saveHalf: true,
      damage: { dice: ['3d8'], types: ['necrotic', 'radiant'] },
      higherLevel: ['The damage increases by 1d8 for each spell slot level above 3.'],
    });
    const def = automationForSpell(spell, { castLevel: 4 });
    expect(def.resolution).toBe('save');
    expect(def.damage).toEqual({ dice: '3d8 + 1d8', types: ['radiant'] });
    expect(def.side).toBe('hostile');
    expect(def.zone?.anchor).toBe('source');
    expect(def.zone?.side).toBe('hostile');
    expect(def.zone?.enterOncePerTurn).toBe(true);
    expect(def.zone?.triggers?.startOfTurn?.damage?.dice).toBe('3d8 + 1d8');
    expect(def.zone?.aura?.effects?.[0]?.modifiers[0]).toMatchObject({ target: 'speed', mode: 'multiply', value: 0.5 });
    expect(def.zone?.excludeSource).toBe(true);
  });

  it('Hunger of Hadar: слепота и урон по любому пересечению клеток', () => {
    const def = automationForSpell(
      makeSpell({ key: 'XPHB:Hunger of Hadar', name: 'Hunger of Hadar', automation: 'manual' })
    );
    expect(def.zone?.containment).toBeUndefined();
    expect(def.zone?.aura?.effects?.[0]?.conditions).toEqual(['blinded']);
    expect(def.zone?.triggers?.startOfTurn?.containment).toBe('anyCell');
    expect(def.zone?.triggers?.endOfTurn?.containment).toBe('anyCell');
    expect(def.zone?.triggers?.startOfTurn?.damage?.types).toEqual(['cold']);
    expect(def.zone?.triggers?.endOfTurn?.save?.ability).toBe('dex');
    expect(def.zone?.flags).toMatchObject({ difficultTerrain: true, blocksLight: true });
  });

  it('Web: зона с выпутыванием (STR/Athletics)', () => {
    const def = automationForSpell(makeSpell({ key: 'XPHB:Web', name: 'Web', automation: 'manual' }));
    expect(def.save?.ability).toBe('dex');
    expect(def.effects?.[0]?.conditions).toEqual(['restrained']);
    expect(def.effects?.[0]?.escape).toEqual({ ability: 'str', skill: 'athletics' });
    expect(def.zone?.triggers?.startOfTurn?.effects?.[0]?.escape?.ability).toBe('str');
  });

  it('Grease и Stinking Cloud: зоны с триггерами', () => {
    const grease = automationForSpell(makeSpell({ key: 'XPHB:Grease', name: 'Grease', automation: 'manual' }));
    expect(grease.zone?.duration).toEqual({ type: 'rounds', rounds: 10 });
    expect(grease.zone?.triggers?.endOfTurn?.effects?.[0]?.conditions).toEqual(['prone']);

    const cloud = automationForSpell(
      makeSpell({ key: 'XPHB:Stinking Cloud', name: 'Stinking Cloud', automation: 'manual' })
    );
    const trigger = cloud.zone?.triggers?.startOfTurn;
    expect(trigger?.save?.ability).toBe('con');
    expect(trigger?.effects?.[0]?.conditions).toEqual(['poisoned']);
    expect(trigger?.effects?.[0]?.restrictions).toMatchObject({ noActions: true, noBonus: true });
    expect(cloud.zone?.flags?.obscured).toBe('heavy');
  });

  it('Darkness и Fog Cloud: зоны с вижн-флагами', () => {
    const darkness = automationForSpell(makeSpell({ key: 'XPHB:Darkness', name: 'Darkness', automation: 'manual' }));
    expect(darkness.zone?.area).toEqual({ shape: 'sphere', size: 15 });
    expect(darkness.zone?.flags?.blocksLight).toBe(true);

    const fog = automationForSpell(makeSpell({ key: 'XPHB:Fog Cloud', name: 'Fog Cloud', automation: 'manual' }));
    expect(fog.zone?.area).toEqual({ shape: 'sphere', size: 20 });
    expect(fog.zone?.flags?.obscured).toBe('heavy');
  });

  it('Darkvision: эффект с сенсом 150 фт', () => {
    const def = automationForSpell(makeSpell({ key: 'XPHB:Darkvision', name: 'Darkvision', automation: 'manual' }));
    expect(def.effects?.[0]?.senses).toEqual([{ type: 'darkvision', range: 150 }]);
  });

  it('Cloudkill и Sleet Storm: зоны мглы с триггерами', () => {
    const cloudkill = makeSpell({
      key: 'XPHB:Cloudkill',
      name: 'Cloudkill',
      level: 5,
      automation: 'manual',
      damage: { dice: ['5d8'], types: ['poison'] },
      upcast: { above: 5, dice: '1d8' },
    });
    const base = automationForSpell(cloudkill);
    expect(base.zone?.area).toEqual({ shape: 'sphere', size: 20 });
    expect(base.zone?.flags?.obscured).toBe('heavy');
    expect(base.zone?.triggers?.startOfTurn?.save).toMatchObject({ ability: 'con', half: true });
    expect(base.zone?.triggers?.startOfTurn?.damage?.dice).toBe('5d8');
    const upcast = automationForSpell(cloudkill, { castLevel: 6 });
    expect(upcast.zone?.triggers?.startOfTurn?.damage?.dice).toBe('5d8 + 1d8');

    const sleet = automationForSpell(
      makeSpell({ key: 'XPHB:Sleet Storm', name: 'Sleet Storm', automation: 'manual' })
    );
    expect(sleet.zone?.area).toEqual({ shape: 'cylinder', size: 20 });
    expect(sleet.zone?.flags).toMatchObject({ difficultTerrain: true, obscured: 'heavy' });
    expect(sleet.zone?.triggers?.enter?.effects?.[0]?.conditions).toEqual(['prone']);
  });

  it('Mirror Image: каталог даёт образы с зарядами', () => {
    const def = automationForSpell(
      makeSpell({ key: 'XPHB:Mirror Image', name: 'Mirror Image', automation: 'manual' })
    );
    expect(def.resolution).toBe('effect');
    expect(def.effects?.[0]?.misdirect).toEqual({ charges: 3, die: 'd6', threshold: 3 });
  });

  it('Slow: спас и ограничения экономики', () => {
    const def = automationForSpell(makeSpell({ key: 'XPHB:Slow', name: 'Slow', automation: 'manual' }));
    const effect = def.effects?.[0];
    expect(def.save?.ability).toBe('wis');
    expect(effect?.restrictions).toMatchObject({
      noReactions: true,
      actionOrBonusOnly: true,
      oneAttackOnly: true,
      spellFailureChance: 25,
    });
    expect(effect?.modifiers.map((m) => m.target)).toEqual(['speed', 'ac', 'save']);
  });

  it('Protection from Energy: выбранный тип — сопротивление, вариант в подписи', () => {
    const spell = makeSpell({
      key: 'XPHB:Protection from Energy',
      name: 'Protection from Energy',
      level: 3,
      automation: 'manual',
    });
    const fire = automationForSpell(spell, { variant: 'fire' });
    expect(fire.resolution).toBe('effect');
    expect(fire.concentration).toBe(true);
    const effect = fire.effects?.[0];
    expect(effect?.modifiers).toEqual([
      { target: 'damage', mode: 'resistance', value: 0, filter: { damageType: 'fire' } },
    ]);
    expect(effect?.variant).toBe('fire');
    expect(automationForSpell(spell).effects?.[0]?.variant).toBe('acid');
    expect(spellAutomated({ key: 'XPHB:Protection from Energy', automation: 'manual' })).toBe(true);
    // Вариант damageType не должен уходить в билдер Dragon's Breath (конус).
    expect(fire.area).toBeUndefined();
  });

  it('Resistance: выбранный тип урона, −1d4 зарядом, вариант в подписи', () => {
    const spell = makeSpell({
      key: 'XPHB:Resistance',
      name: 'Resistance',
      automation: 'manual',
    });
    const fire = automationForSpell(spell, { variant: 'fire' });
    expect(fire.resolution).toBe('effect');
    expect(fire.concentration).toBe(true);
    const effect = fire.effects?.[0];
    expect(trigger(effect, 'damaged')?.reduce).toEqual({ dice: '1d4', types: ['fire'] });
    expect(effect?.charges).toEqual({ count: 1 });
    expect(effect?.variant).toBe('fire');
    expect(automationForSpell(spell).effects?.[0]?.variant).toBe('acid');
    expect(spellAutomated({ key: 'XPHB:Resistance', automation: 'manual' })).toBe(true);
  });

  it('Elemental Bane: спас CON, выбранный тип без сопротивления, +2d6 за первый урон за ход', () => {
    const spell = makeSpell({
      key: 'XGE:Elemental Bane',
      name: 'Elemental Bane',
      level: 4,
      automation: 'manual',
      save: ['con'],
      upcast: { above: 4, targets: 1 },
    });
    const cold = automationForSpell(spell, { variant: 'cold' });
    expect(cold.resolution).toBe('effect');
    expect(cold.concentration).toBe(true);
    expect(cold.save).toMatchObject({ ability: 'con' });
    const effect = cold.effects?.[0];
    expect(trigger(effect, 'damaged')?.extraDamage).toEqual({ damageType: 'cold', dice: '2d6', oncePerTurn: true });
    expect(effect?.variant).toBe('cold');
    expect(trigger(automationForSpell(spell).effects?.[0], 'damaged')?.extraDamage?.damageType).toBe('acid');
    // Апкаст: +1 цель за круг выше 4-го (кости не растут).
    expect(spellExtraTargets(spell, 6)).toBe(2);
    expect(spellAutomated({ key: 'XGE:Elemental Bane', automation: 'manual' })).toBe(true);
  });

  it('класс H: «нет типа» выключены явным manual без ложной деривации', () => {
    const keys = [
      'XPHB:Phantasmal Force',
      'XPHB:Control Water',
      'XGE:Transmute Rock',
      'XPHB:Ray of Enfeeblement',
      'XPHB:Meld into Stone',
      'XPHB:Forbiddance',
      'XGE:Create Homunculus',
      'XPHB:Dream',
      'XPHB:Contact Other Plane',
      'XPHB:Geas',
      'XGE:Soul Cage',
    ];
    for (const key of keys) {
      const spell = makeSpell({ key, automation: 'full', save: ['con'], damage: { dice: ['2d6'], types: ['fire'] } });
      expect(automationForSpell(spell).resolution, key).toBe('manual');
      expect(automationForSpell(spell).damage, key).toBeUndefined();
      expect(spellAutomated(spell), key).toBe(false);
    }
  });

  it('G: Dimension Door/Thunder Step — телепорт с пассажиром и громом', () => {
    const dd = automationForSpell(makeSpell({ key: 'XPHB:Dimension Door', name: 'Dimension Door', level: 4 }));
    expect(dd.resolution).toBe('utility');
    expect(dd.utility).toEqual({
      kind: 'teleport',
      amount: 500,
      passenger: { feet: 5, destFeet: 5 },
      ignoreSight: true,
      blockedDamage: { dice: '4d6', types: ['force'] },
    });
    expect(dd.targeting).toEqual({ kind: 'point', range: 500 });
    expect(dd.damage).toBeUndefined();
    expect(spellAutomated(makeSpell({ key: 'XPHB:Dimension Door' }))).toBe(true);

    const ts = makeSpell({
      key: 'XGE:Thunder Step',
      name: 'Thunder Step',
      level: 3,
      damage: { dice: ['3d10'], types: ['thunder'] },
      save: ['con'],
      saveHalf: true,
      upcast: { above: 3, dice: '1d10' },
    });
    const base = automationForSpell(ts);
    expect(base.utility?.passenger).toEqual({ feet: 5, destFeet: 5, maxSize: true });
    expect(base.utility?.fromBurst).toEqual({
      feet: 10,
      save: { ability: 'con', half: true },
      damage: { dice: '3d10', types: ['thunder'] },
    });
    expect(base.targeting).toEqual({ kind: 'point', range: 90 });
    expect(automationForSpell(ts, { castLevel: 5 }).utility?.fromBurst?.damage?.dice).toBe('5d10');
  });

  it('C: Healing Spirit/Cordon/Storm Sphere — зоны с зарядами и триггерами', () => {
    const spirit = automationForSpell(
      makeSpell({
        key: 'XGE:Healing Spirit',
        name: 'Healing Spirit',
        level: 2,
        damage: { dice: ['1d6'], types: [] },
        upcast: { above: 2, dice: '1d6' },
      }),
      { castLevel: 3, spellMod: 3 }
    );
    expect(spirit.resolution).toBe('effect');
    expect(spirit.zone).toMatchObject({
      area: { shape: 'cube', size: 5 },
      origin: 'point',
      enterOncePerTurn: true,
      movable: true,
      side: 'ally',
      charges: 4,
      excludeCreatureTypes: ['construct', 'undead'],
    });
    expect(spirit.zone?.triggers?.enter?.heal).toEqual({ dice: '2d6' });
    expect(spirit.zone?.triggers?.startOfTurn?.heal).toEqual({ dice: '2d6' });
    expect(spirit.zone?.actions?.[0]?.cost).toBe('bonus');

    const cordon = automationForSpell(
      makeSpell({
        key: 'XPHB:Cordon of Arrows',
        name: 'Cordon of Arrows',
        level: 2,
        damage: { dice: ['2d4'], types: ['piercing'] },
      })
    );
    expect(cordon.zone).toMatchObject({
      area: { shape: 'sphere', size: 30 },
      origin: 'self',
      enterOncePerTurn: true,
      excludeSource: true,
      side: 'hostile',
      charges: 4,
    });
    expect(cordon.zone?.triggers?.enter?.save).toEqual({ ability: 'dex' });
    expect(cordon.zone?.triggers?.endOfTurn?.damage).toEqual({ dice: '2d4', types: ['piercing'] });
    expect(
      automationForSpell(
        makeSpell({ key: 'XPHB:Cordon of Arrows', name: 'Cordon of Arrows', level: 2 }),
        { castLevel: 4 }
      ).zone?.charges
    ).toBe(8);

    const storm = automationForSpell(
      makeSpell({
        key: 'XGE:Storm Sphere',
        name: 'Storm Sphere',
        level: 4,
        save: ['str'],
        damage: {
          dice: ['2d6', '4d6'],
          types: ['bludgeoning', 'lightning'],
          parts: [
            { dice: '2d6', types: ['bludgeoning'], role: 'trigger' as const },
            { dice: '4d6', types: ['lightning'], role: 'repeat' as const },
          ],
        },
        upcast: { above: 4, dice: '1d6' },
      }),
      { castLevel: 5 }
    );
    expect(storm.zone?.onCreate?.save).toEqual({ ability: 'str' });
    expect(storm.zone?.onCreate?.damage?.dice).toBe('3d6');
    expect(storm.zone?.triggers?.endOfTurn?.damage?.dice).toBe('3d6');
    expect(storm.zone?.flags).toEqual({ difficultTerrain: true });
    expect(storm.zone?.actions?.[0]?.def?.attack).toEqual({ rangeType: 'ranged', advantageInZone: true });
    expect(storm.zone?.actions?.[0]?.def?.damage?.dice).toBe('5d6');
  });

  it('B4/C/F/G: ложная деривация выключена manual-замком (сессия 14)', () => {
    const keys = [
      "XGE:Tenser's Transformation",
      'XGE:Investiture of Flame',
      'XGE:Investiture of Ice',
      'XGE:Investiture of Wind',
      'XGE:Guardian of Nature',
      'XPHB:Alter Self',
      'XPHB:Enlarge/Reduce',
      'XPHB:Conjure Elemental',
      'XPHB:Wind Wall',
      'XPHB:Glyph of Warding',
    ];
    for (const key of keys) {
      const spell = makeSpell({ key, automation: 'full', save: ['dex'], damage: { dice: ['4d6'], types: ['fire'] } });
      expect(automationForSpell(spell).resolution, key).toBe('manual');
      expect(automationForSpell(spell).damage, key).toBeUndefined();
      expect(spellAutomated(spell), key).toBe(false);
    }
  });

  it('Charm Monster/Compulsion: ручная механика с плашкой, без красной точки', () => {
    for (const [key, concentration] of [
      ['XPHB:Charm Monster', false],
      ['XPHB:Compulsion', true],
    ] as const) {
      const spell = makeSpell({ key, automation: 'manual' });
      const def = automationForSpell(spell);
      expect(def.resolution, key).toBe('manual');
      expect(def.byDesign, key).toBe(true);
      expect(def.chip, key).toBe('charmed');
      expect(def.concentration ?? false, key).toBe(concentration);
      expect(def.targeting, key).toEqual({ kind: 'creature', range: 30 });
      expect(spellAutomated(spell), key).toBe(false);
      expect(spellByDesign(spell), key).toBe(true);
    }
    // Compulsion: 4 бонусных действия-направления, механика — за мастером.
    const compulsion = automationForSpell(makeSpell({ key: 'XPHB:Compulsion', automation: 'manual' }));
    expect(compulsion.chipActions?.map((a) => [a.id, a.name, a.cost, a.def?.utility?.direction])).toEqual([
      ['direction-up', 'Вверх', 'bonus', 'up'],
      ['direction-down', 'Вниз', 'bonus', 'down'],
      ['direction-left', 'Влево', 'bonus', 'left'],
      ['direction-right', 'Вправо', 'bonus', 'right'],
    ]);
    // Класс H — не «ведёт мастер»: маркер остаётся красным.
    expect(spellByDesign({ key: 'XPHB:Geas' })).toBe(false);
  });

  it('Dominate Beast/Person: очарование, контроль и спас от урона', () => {
    const minute = [{ type: 'timed' as const, duration: { type: 'minute' as const, amount: 1 }, concentration: true }];
    const beast = makeSpell({
      key: 'XPHB:Dominate Beast',
      name: 'Dominate Beast',
      level: 4,
      automation: 'manual',
      duration: minute,
    });
    const base = automationForSpell(beast);
    expect(base.resolution).toBe('effect');
    expect(base.save).toMatchObject({ ability: 'wis' });
    expect(base.saveAdvantageInCombat).toBe(true);
    expect(base.requiresCreatureTypes).toEqual(['beast']);
    expect(base.maxRounds).toBe(10);
    const effect = base.effects?.[0];
    expect(effect?.conditions).toEqual(['charmed']);
    expect(effect?.dominates).toBe(true);
    expect(trigger(effect, 'damaged')?.repeatSave).toEqual({});
    expect(effect?.duration).toEqual({ type: 'untilSave', ability: 'wis', dc: 0, timing: 'damage' });
    // Апкаст — длительность: лимит «1 минута» (10 раундов) снимается.
    expect(automationForSpell(beast, { castLevel: 5 }).maxRounds).toBeNull();

    const person = makeSpell({
      key: 'XPHB:Dominate Person',
      name: 'Dominate Person',
      level: 5,
      automation: 'manual',
      duration: minute,
    });
    expect(automationForSpell(person).requiresCreatureTypes).toEqual(['humanoid']);
    expect(automationForSpell(person).maxRounds).toBe(10);
    expect(automationForSpell(person, { castLevel: 6 }).maxRounds).toBeNull();
    expect(spellAutomated({ key: 'XPHB:Dominate Beast', automation: 'manual' })).toBe(true);
    expect(spellAutomated({ key: 'XPHB:Dominate Person', automation: 'manual' })).toBe(true);
  });

  it('Blindness/Deafness: спас CON, выбранное состояние, повтор в конце хода', () => {
    const spell = makeSpell({
      key: 'XPHB:Blindness/Deafness',
      name: 'Blindness/Deafness',
      level: 2,
      automation: 'manual',
      save: ['con'],
      higherLevel: ['You can target one additional creature for each spell slot level above 2.'],
    });
    const base = automationForSpell(spell);
    expect(base.resolution).toBe('effect');
    expect(base.save).toMatchObject({ ability: 'con' });
    expect(base.concentration).toBeUndefined();
    const effect = base.effects?.[0];
    expect(effect?.targets).toBe(1);
    expect(effect?.conditions).toEqual(['blinded']);
    expect(effect?.variant).toBe('blinded');
    expect(effect?.duration).toEqual({ type: 'untilSave', ability: 'con', dc: 0, timing: 'end' });
    const deaf = automationForSpell(spell, { variant: 'deafened' });
    expect(deaf.effects?.[0]?.conditions).toEqual(['deafened']);
    expect(deaf.effects?.[0]?.variant).toBe('deafened');
    // Апкаст: доп. цель из данных («one additional creature for each slot above 2»).
    expect(spellExtraTargets(spell, 3)).toBe(1);
    expect(spellAutomated({ key: 'XPHB:Blindness/Deafness', automation: 'manual' })).toBe(true);
  });

    it('Life Transference: неуменьшаемый урон себе и лечение ×2 у цели', () => {
    const spell = makeSpell({
      key: 'XGE:Life Transference',
      name: 'Life Transference',
      level: 3,
      automation: 'full',
      damage: { dice: ['4d8'], types: ['necrotic'] },
      higherLevel: ['The damage increases by 1d8 for each slot level above 3.'],
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('auto');
    expect(def.damage).toEqual({ dice: '4d8', types: ['necrotic'] });
    expect(def.lifeTransfer).toEqual({ factor: 2 });
    expect(automationForSpell(spell, { castLevel: 4 }).damage?.dice).toBe('4d8 + 1d8');
    expect(spellAutomated({ key: 'XGE:Life Transference', automation: 'full' })).toBe(true);
  });

  it('Beacon of Hope: авто-цели союзников, преимущество WIS/death-сейвов, максимум лечения', () => {    const def = automationForSpell(
      makeSpell({ key: 'XPHB:Beacon of Hope', name: 'Beacon of Hope', level: 3, automation: 'manual' })
    );
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    expect(def.autoTargets).toEqual({ feet: 30, side: 'ally', includeSelf: true });
    const effect = def.effects?.[0];
    expect(effect?.modifiers).toEqual([{ target: 'save', mode: 'advantage', filter: { ability: 'wis' } }]);
    expect(trigger(effect, 'healReceived')?.maximizeHeal).toBe(true);
    expect(trigger(effect, 'deathSave')?.rollMode).toBe('advantage');
    expect(spellAutomated({ key: 'XPHB:Beacon of Hope', automation: 'manual' })).toBe(true);
  });

  it('Aura of Life: аура союзников — сопротивление некротике и подъём до 1 HP в начале хода', () => {
    const def = automationForSpell(
      makeSpell({ key: 'XPHB:Aura of Life', name: 'Aura of Life', level: 4, automation: 'manual' })
    );
    expect(def.zone?.side).toBe('ally');
    expect(def.zone?.anchor).toBe('source');
    expect(def.zone?.aura?.effects?.[0]?.modifiers).toEqual([
      { target: 'damage', mode: 'resistance', value: 0, filter: { damageType: 'necrotic' } },
    ]);
    expect(def.zone?.triggers?.startOfTurn?.healTo).toBe(1);
    expect(spellAutomated({ key: 'XPHB:Aura of Life', automation: 'manual' })).toBe(true);
  });

  it('Aura of Purity: сопротивление яду, иммунитет к отравлению, преимущество сейвов против состояний', () => {    const def = automationForSpell(
      makeSpell({ key: 'XPHB:Aura of Purity', name: 'Aura of Purity', level: 4, automation: 'manual' })
    );
    const effect = def.zone?.aura?.effects?.[0];
    expect(def.zone?.side).toBe('ally');
    expect(effect?.conditionImmunities).toEqual(['poisoned']);
    expect(effect?.modifiers[0]).toEqual({
      target: 'damage',
      mode: 'resistance',
      value: 0,
      filter: { damageType: 'poison' },
    });
    expect(effect?.modifiers[1]?.filter?.conditions).toEqual([
      'blinded',
      'charmed',
      'deafened',
      'frightened',
      'poisoned',
      'stunned',
    ]);
    expect(spellAutomated({ key: 'XPHB:Aura of Purity', automation: 'manual' })).toBe(true);
  });

  it('Skill Empowerment: выбранный навык — модификатор $proficiency (экспертиза)', () => {
    const spell = makeSpell({
      key: 'XGE:Skill Empowerment',
      name: 'Skill Empowerment',
      level: 5,
      automation: 'manual',
    });
    const def = automationForSpell(spell, { variant: 'stealth' });
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    const effect = def.effects?.[0];
    expect(effect?.modifiers).toEqual([
      { target: 'check', mode: 'add', value: '$proficiency', filter: { skill: 'stealth' } },
    ]);
    expect(effect?.variant).toBe('stealth');
    // Без варианта — первый навык списка.
    expect(automationForSpell(spell).effects?.[0]?.variant).toBeDefined();
    expect(spellAutomated({ key: 'XGE:Skill Empowerment', automation: 'manual' })).toBe(true);
  });

  it('Circle of Power: аура союзников — преимущество сейвов против магии, успех без урона', () => {
    const def = automationForSpell(
      makeSpell({ key: 'XPHB:Circle of Power', name: 'Circle of Power', level: 5, automation: 'manual' })
    );
    expect(def.zone?.side).toBe('ally');
    expect(def.zone?.anchor).toBe('source');
    const aura = def.zone?.aura?.effects?.[0];
    expect(aura?.modifiers).toEqual([{ target: 'save', mode: 'advantage', filter: { magical: true } }]);
    expect(trigger(aura, 'saveSucceeded')?.noDamageOnSuccess).toBe(true);
    expect(spellAutomated({ key: 'XPHB:Circle of Power', automation: 'manual' })).toBe(true);
  });

  it('Far Step: телепорт 60 фт при касте + бонусный повтор действием', () => {
    const spell = makeSpell({ key: 'XGE:Far Step', name: 'Far Step', level: 5, automation: 'manual' });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('utility');
    expect(def.concentration).toBe(true);
    expect(def.utility).toEqual({ kind: 'teleport', amount: 60 });
    const action = def.effects?.[0]?.actions?.[0];
    expect(action?.cost).toBe('bonus');
    expect(action?.def?.utility).toEqual({ kind: 'teleport', amount: 60 });
    expect(action?.def?.targeting).toEqual({ kind: 'point', range: 60 });
    expect(spellAutomated({ key: 'XGE:Far Step', automation: 'manual' })).toBe(true);
  });

  it('Armor of Agathys: врем. HP и ответный холод растут с кругом', () => {
    const spell = makeSpell({
      key: 'XPHB:Armor of Agathys',
      name: 'Armor of Agathys',
      level: 1,
      automation: 'manual',
      upcast: { above: 1, flat: 5 },
    });
    const base = automationForSpell(spell);
    expect(base.resolution).toBe('effect');
    const effect = base.effects?.[0];
    expect(effect?.tempHp).toBe(5);
    expect(trigger(effect, 'damaged')?.damage).toEqual({
      to: 'source',
      damageType: 'cold',
      amount: 5,
      meleeOnly: true,
      requiresTempHp: true,
    });
    const upcast = automationForSpell(spell, { castLevel: 3 });
    expect(upcast.effects?.[0]?.tempHp).toBe(15);
    expect(trigger(upcast.effects?.[0], 'damaged')?.damage).toEqual({
      to: 'source',
      damageType: 'cold',
      amount: 15,
      meleeOnly: true,
      requiresTempHp: true,
    });
    expect(spellAutomated({ key: 'XPHB:Armor of Agathys', automation: 'manual' })).toBe(true);
  });

  it('Aid: +5 к максимуму HP, ещё +5 за круг выше 2', () => {
    const spell = makeSpell({
      key: 'XPHB:Aid',
      name: 'Aid',
      level: 2,
      automation: 'manual',
      upcast: { above: 2, flat: 5 },
    });
    const base = automationForSpell(spell);
    expect(base.resolution).toBe('effect');
    expect(base.effects?.[0]?.targets).toBe(3);
    expect(base.effects?.[0]?.modifiers[0]).toMatchObject({ target: 'maxHp', mode: 'add', value: 5 });
    const upcast = automationForSpell(spell, { castLevel: 4 });
    expect(upcast.effects?.[0]?.modifiers[0]).toMatchObject({ target: 'maxHp', mode: 'add', value: 15 });
  });

  it("Heroes' Feast: 12 целей, сопротивление яду, иммунитеты и 2к10 к максимуму HP", () => {
    const spell = makeSpell({
      key: "XPHB:Heroes' Feast",
      name: "Heroes' Feast",
      level: 6,
      automation: 'manual',
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('effect');
    const effect = def.effects?.[0];
    expect(effect?.targets).toBe(12);
    expect(effect?.conditionImmunities).toEqual(['frightened', 'poisoned']);
    expect(effect?.maxHpBonus).toEqual({ dice: '2d10' });
    expect(effect?.modifiers[0]).toMatchObject({
      target: 'damage',
      mode: 'resistance',
      filter: { damageType: 'poison' },
    });
    expect(spellAutomated({ key: "XPHB:Heroes' Feast", automation: 'manual' })).toBe(true);
  });

  it('Bestow Curse: 4 режима проклятия и апкаст длительности', () => {
    const minute = [{ type: 'timed' as const, duration: { type: 'minute' as const, amount: 1 }, concentration: true }];
    const spell = makeSpell({
      key: 'XPHB:Bestow Curse',
      name: 'Bestow Curse',
      level: 3,
      automation: 'manual',
      save: ['wis'],
      duration: minute,
    });
    const str = automationForSpell(spell, { variant: 'checks-str' });
    expect(str.resolution).toBe('effect');
    expect(str.save).toMatchObject({ ability: 'wis' });
    expect(str.concentration).toBe(true);
    expect(str.maxRounds).toBe(10);
    expect(str.effects?.[0]?.modifiers).toEqual([
      expect.objectContaining({ target: 'check', mode: 'disadvantage', filter: { ability: 'str' } }),
      expect.objectContaining({ target: 'save', mode: 'disadvantage', filter: { ability: 'str' } }),
    ]);

    const attacks = automationForSpell(spell, { variant: 'attacks' });
    expect(attacks.effects?.[0]?.modifiers[0]).toMatchObject({
      target: 'attack',
      mode: 'disadvantage',
      filter: { direction: 'against' },
    });

    const dodge = automationForSpell(spell, { variant: 'dodge' });
    expect(dodge.effects?.[0]?.turnDodge).toEqual({ ability: 'wis' });

    const necrotic = automationForSpell(spell, { variant: 'necrotic' });
    expect(trigger(necrotic.effects?.[0], 'damaged')?.extraDamage).toEqual({ dice: '1d8', damageType: 'necrotic', from: 'source' });

    // Апкаст: 4-й круг — 10 минут концентрации, 5-й+ — без концентрации и лимита.
    expect(automationForSpell(spell, { castLevel: 4 }).maxRounds).toBe(100);
    const upcast = automationForSpell(spell, { castLevel: 5 });
    expect(upcast.concentration).toBeUndefined();
    expect(upcast.maxRounds).toBeNull();
    expect(upcast.effects?.[0]?.duration).toEqual({ type: 'permanent' });
    expect(upcast.effects?.[0]?.concentration).toBeUndefined();
    expect(spellAutomated({ key: 'XPHB:Bestow Curse', automation: 'manual' })).toBe(true);
  });

  it('Protection from Evil and Good: помеха шести типам и scoped-иммунитет', () => {
    const spell = makeSpell({
      key: 'XPHB:Protection from Evil and Good',
      name: 'Protection from Evil and Good',
      level: 1,
      automation: 'manual',
    });
    const def = automationForSpell(spell);
    expect(def.concentration).toBe(true);
    const effect = def.effects?.[0];
    const types = ['aberration', 'celestial', 'elemental', 'fey', 'fiend', 'undead'];
    expect(effect?.modifiers[0]).toEqual({
      target: 'attack',
      mode: 'disadvantage',
      filter: { direction: 'against', creatureTypes: types },
    });
    expect(effect?.modifiers[1]).toEqual({
      target: 'save',
      mode: 'advantage',
      filter: { conditions: ['charmed', 'frightened'] },
    });
    expect(effect?.conditionImmunitiesFrom).toEqual({ conditions: ['charmed', 'frightened'], types });
    expect(spellAutomated({ key: 'XPHB:Protection from Evil and Good', automation: 'manual' })).toBe(true);
  });

  it('Sanctuary: спас Мдр атакующего или потеря атаки; обрыв на attack/spell/damage', () => {
    const spell = makeSpell({ key: 'XPHB:Sanctuary', name: 'Sanctuary', level: 1, automation: 'manual' });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('effect');
    const effect = def.effects?.[0];
    expect(trigger(effect, 'targetedByAttack')?.save).toEqual({ ability: 'wis' });
    expect(trigger(effect, 'ownAttackRoll')?.endEffect).toBe(true);
    expect(trigger(effect, 'ownSpellCast')?.endEffect).toBe(true);
    expect(trigger(effect, 'ownDamageDealt')?.endEffect).toBe(true);
    expect(spellAutomated({ key: 'XPHB:Sanctuary', automation: 'manual' })).toBe(true);
  });

  it('Command: вариант-приказ (halt/grovel/flee), апкаст и исключение нежити', () => {
    const spell = makeSpell({ key: 'XPHB:Command', name: 'Command', level: 1, automation: 'manual' });
    const halt = automationForSpell(spell, { variant: 'halt' });
    expect(halt.resolution).toBe('effect');
    expect(halt.save).toEqual({ ability: 'wis' });
    expect(halt.excludeCreatureTypes).toEqual(['undead']);
    const effect = halt.effects?.[0];
    expect(effect?.modifiers).toEqual([{ target: 'speed', mode: 'multiply', value: 0 }]);
    expect(effect?.restrictions).toEqual({ noActions: true, noBonus: true });
    expect(effect?.variant).toBe('halt');
    expect(effect?.duration).toEqual({ type: 'endOfTurn', of: 'target' });

    const grovel = automationForSpell(spell, { variant: 'grovel' });
    expect(grovel.effects?.[0]?.conditions).toEqual(['prone']);
    expect(grovel.effects?.[0]?.modifiers).toEqual([{ target: 'speed', mode: 'multiply', value: 0 }]);

    const flee = automationForSpell(spell, { variant: 'flee' });
    expect(flee.effects?.[0]?.modifiers).toEqual([]);
    expect(flee.effects?.[0]?.conditions).toBeUndefined();
    expect(spellAutomated({ key: 'XPHB:Command', automation: 'manual' })).toBe(true);
  });
});

describe('automationForAction', () => {
  it('Misty Step: телепорт до 30 футов (utility)', () => {
    const def = automationForSpell(makeSpell({ key: 'XPHB:Misty Step', name: 'Misty Step', level: 2 }), {});
    expect(def.resolution).toBe('utility');
    expect(def.utility).toEqual({ kind: 'teleport', amount: 30 });
  });

  it('базовое действие: Рывок — utility extraMovement', () => {
    const def = automationForAction(makeAction({ id: 'dash', name: 'Рывок' }));
    expect(def?.resolution).toBe('utility');
    expect(def?.utility).toEqual({ kind: 'extraMovement' });
  });

  it('Второе дыхание: 1d10 + уровень воина', () => {
    const def = automationForAction(makeAction({ id: 'class:fighter:secondWind', source: 'class' }), {
      classes: [{ className: 'fighter', level: 3 }],
    });
    expect(def?.resolution).toBe('auto');
    expect(def?.heal?.dice).toBe('1d10+3');
  });

  it('черта без каталога — undefined (заглушка в чат)', () => {
    expect(automationForAction(makeAction({ id: 'class:wizard:portent', source: 'class' }))).toBeUndefined();
  });
});

describe('Green-Flame Blade (клинок-кантрип)', () => {
  const spell = () =>
    makeSpell({
      key: 'TCE:Green-Flame Blade',
      name: 'Green-Flame Blade',
      level: 0,
      cantrip: [
        { level: 5, dice: '1d8' },
        { level: 11, dice: '2d8' },
        { level: 17, dice: '3d8' },
      ],
    });

  it('билдер: оружейная атака правой рукой, райдер и вторичный урон по уровням', () => {
    const l1 = automationForSpell(spell(), { characterLevel: 1 });
    expect(l1.resolution).toBe('attack');
    expect(l1.attack).toEqual({ rangeType: 'melee' });
    expect(l1.weaponAttack?.riderDice).toBeUndefined();
    expect(l1.weaponAttack?.secondary).toEqual({ rangeFeet: 5, damageType: 'fire' });

    const l5 = automationForSpell(spell(), { characterLevel: 5 });
    expect(l5.weaponAttack?.riderDice).toBe('1d8fire');
    expect(l5.weaponAttack?.secondary?.dice).toBe('1d8');

    const l11 = automationForSpell(spell(), { characterLevel: 11 });
    expect(l11.weaponAttack?.riderDice).toBe('2d8fire');
    expect(l11.weaponAttack?.secondary?.dice).toBe('2d8');

    const l17 = automationForSpell(spell(), { characterLevel: 17 });
    expect(l17.weaponAttack?.riderDice).toBe('3d8fire');
    expect(l17.weaponAttack?.secondary?.dice).toBe('3d8');
    expect(spellAutomated(spell())).toBe(true);
  });
});

describe('Составной урон (D)', () => {
  const flameStrike = () =>
    makeSpell({
      key: 'XPHB:Flame Strike',
      name: 'Flame Strike',
      level: 5,
      save: ['dex'],
      saveHalf: true,
      damage: {
        dice: ['5d6'],
        types: ['fire', 'radiant'],
        parts: [
          { dice: '5d6', types: ['fire'], role: 'main' },
          { dice: '5d6', types: ['radiant'], role: 'main' },
        ],
      },
      upcast: { above: 5, every: 1, dice: '1d6' },
    });

  it('Flame Strike: две части одним броском, апкаст +1к6 каждой', () => {
    const base = automationForSpell(flameStrike());
    expect(base.resolution).toBe('save');
    expect(base.save).toEqual({ ability: 'dex', half: true });
    expect(base.damage).toEqual({ dice: '5d6fire + 5d6radiant', types: ['fire', 'radiant'] });
    expect(automationForSpell(flameStrike(), { castLevel: 7 }).damage?.dice).toBe('7d6fire + 7d6radiant');
    expect(spellAutomated(flameStrike())).toBe(true);
  });

  it('Ice Storm: 2к10 дробящим + 4к6 холодом; апкаст — только дробящая; зона града', () => {
    const storm = () =>
      makeSpell({
        key: 'XPHB:Ice Storm',
        name: 'Ice Storm',
        level: 4,
        save: ['dex'],
        saveHalf: true,
        damage: { dice: ['2d10', '4d6', '2d8'], types: ['bludgeoning', 'cold'] },
        upcast: { above: 4, every: 1, dice: '1d10' },
      });
    const base = automationForSpell(storm());
    expect(base.damage).toEqual({ dice: '2d10bludgeoning + 4d6cold', types: ['bludgeoning', 'cold'] });
    expect(automationForSpell(storm(), { castLevel: 6 }).damage?.dice).toBe('4d10bludgeoning + 4d6cold');
    expect(base.zone?.flags).toEqual({ difficultTerrain: true });
    expect(base.zone?.duration).toEqual({ type: 'rounds', rounds: 2 });
  });

  it('Destructive Wave: тип второй части из варианта, ничком при провале', () => {
    const wave = () =>
      makeSpell({
        key: 'XPHB:Destructive Wave',
        name: 'Destructive Wave',
        level: 5,
        save: ['con'],
        saveHalf: true,
        damage: { dice: ['5d6'], types: ['necrotic', 'radiant', 'thunder'] },
      });
    const radiant = automationForSpell(wave(), { variant: 'radiant' });
    expect(radiant.damage).toEqual({ dice: '5d6thunder + 5d6radiant', types: ['thunder', 'radiant'] });
    expect(radiant.effects?.[0]?.conditions).toEqual(['prone']);
    expect(radiant.effects?.[0]?.to).toBe('targets');
    expect(automationForSpell(wave(), { variant: 'necrotic' }).damage?.types).toEqual(['thunder', 'necrotic']);
    expect(spellVariantDef('XPHB:Destructive Wave')?.options).toEqual(['radiant', 'necrotic']);
  });

  it('Wall of Thorns: каст колющим, зона-линия с рубящим входом/концом хода, ×4 и мгла', () => {
    const wall = () =>
      makeSpell({
        key: 'XPHB:Wall of Thorns',
        name: 'Wall of Thorns',
        level: 6,
        concentration: true,
        save: ['dex'],
        saveHalf: true,
        damage: { dice: ['7d8'], types: ['piercing', 'slashing'] },
        upcast: { above: 6, every: 1, dice: '1d8' },
      });
    const base = automationForSpell(wall());
    expect(base.damage).toEqual({ dice: '7d8piercing', types: ['piercing'] });
    expect(base.zone?.area).toEqual({ shape: 'line', size: 60, width: 5 });
    expect(base.zone?.flags).toEqual({ difficultTerrain: true, obscured: 'heavy', movementCost: 4 });
    expect(base.zone?.enterOncePerTurn).toBe(true);
    expect(base.zone?.triggers?.enter?.damage).toEqual({ dice: '7d8slashing', types: ['slashing'] });
    expect(base.zone?.triggers?.endOfTurn?.save).toEqual({ ability: 'dex', half: true });
    const up = automationForSpell(wall(), { castLevel: 8 });
    expect(up.damage?.dice).toBe('9d8piercing');
    expect(up.zone?.triggers?.enter?.damage?.dice).toBe('9d8slashing');
    // Круг: внутри свободно 10 фт от центра, стена 5 фт наружу (внешний радиус 15).
    expect(automationForSpell(wall(), { variant: 'ring' }).zone?.area).toEqual({ shape: 'ring', size: 15, inner: 10 });
    expect(spellVariantDef('XPHB:Wall of Thorns')?.options).toEqual(['vertical', 'horizontal', 'ring']);
    expect(spellAutomated(wall())).toBe(true);
  });

  it('Wall of Fire / Blade Barrier / Wall of Sand: параметры стены и триггеры', () => {
    const fire = makeSpell({
      key: 'XPHB:Wall of Fire',
      name: 'Wall of Fire',
      level: 4,
      concentration: true,
      save: ['dex'],
      saveHalf: true,
      damage: { dice: ['5d8'], types: ['fire'] },
      upcast: { above: 4, every: 1, dice: '1d8' },
    });
    const fireBase = automationForSpell(fire, { variant: 'vertical' });
    expect(fireBase.zone?.area).toEqual({ shape: 'line', size: 60, width: 10 });
    expect(fireBase.zone?.triggers?.enter?.save).toEqual({ ability: 'dex', half: true });
    expect(fireBase.zone?.triggers?.enter?.damage).toEqual({ dice: '5d8fire', types: ['fire'] });
    expect(fireBase.zone?.flags).toEqual({ obscured: 'heavy' });
    // Кольцо 20 фт в диаметре: внешний радиус 10, свободная середина 5.
    expect(automationForSpell(fire, { variant: 'ring' }).zone?.area).toEqual({ shape: 'ring', size: 10, inner: 5 });
    expect(automationForSpell(fire, { castLevel: 6 }).damage?.dice).toBe('7d8fire');

    const blades = makeSpell({
      key: 'XPHB:Blade Barrier',
      name: 'Blade Barrier',
      level: 6,
      concentration: true,
      save: ['dex'],
      saveHalf: true,
      damage: { dice: ['6d10'], types: ['force'] },
    });
    expect(automationForSpell(blades, { variant: 'vertical' }).zone?.area).toEqual({
      shape: 'line',
      size: 100,
      width: 5,
    });
    expect(automationForSpell(blades, { variant: 'ring' }).zone?.area).toEqual({
      shape: 'ring',
      size: 30,
      inner: 25,
    });
    expect(automationForSpell(blades).zone?.flags).toEqual({ difficultTerrain: true });
    expect(automationForSpell(blades).zone?.triggers?.endOfTurn?.save).toEqual({ ability: 'dex', half: true });

    const sand = makeSpell({ key: 'XGE:Wall of Sand', name: 'Wall of Sand', level: 3, concentration: true });
    const sandDef = automationForSpell(sand, { variant: 'horizontal' });
    expect(sandDef.zone?.area).toEqual({ shape: 'line', size: 30, width: 10 });
    expect(sandDef.zone?.aura?.effects?.[0]?.conditions).toEqual(['blinded']);
    expect(sandDef.zone?.flags).toEqual({ obscured: 'heavy', movementCost: 3 });
    expect(spellVariantDef('XGE:Wall of Sand')?.options).toEqual(['vertical', 'horizontal']);
    for (const s of [fire, blades, sand]) expect(spellAutomated(s), s.key).toBe(true);
  });

  it('Wall of Ice: тонкая стена с секциями, купол r10 и пробой', () => {
    const ice = makeSpell({
      key: 'XPHB:Wall of Ice',
      name: 'Wall of Ice',
      level: 6,
      concentration: true,
      save: ['dex', 'con'],
      saveHalf: true,
      damage: {
        dice: ['10d6', '5d6'],
        types: ['cold'],
        parts: [
          { dice: '10d6', types: ['cold'], role: 'main' as const },
          { dice: '5d6', types: ['cold'], role: 'trigger' as const },
        ],
      },
      upcast: { above: 6, every: 1, dice: '1d6' },
    });
    const def = automationForSpell(ice, { variant: 'vertical' });
    expect(def.resolution).toBe('save');
    expect(def.save).toEqual({ ability: 'dex', half: true });
    expect(def.damage?.dice).toBe('10d6cold');
    expect(def.zone?.area).toEqual({ shape: 'line', size: 100, width: 1 });
    expect(def.zone?.wall?.hp).toBe(30);
    expect(def.zone?.wall?.ac).toBe(12);
    expect(def.zone?.wall?.immunities).toEqual(['cold', 'poison', 'psychic']);
    expect(def.zone?.wall?.vulnerabilities).toEqual(['fire']);
    expect(def.zone?.wall?.breach?.save).toEqual({ ability: 'con', half: true });
    expect(def.zone?.wall?.breach?.damage).toEqual({ dice: '5d6cold', types: ['cold'] });
    // Оси стены: проход и обзор — явные флаги стены; флаги зоны — только обзор.
    expect(def.zone?.wall?.blocksMovement).toBe(true);
    expect(def.zone?.wall?.blocksLineOfSight).toBe(true);
    expect(def.zone?.flags).toEqual({ blocksLineOfSight: true });
    // Купол/сфера: радиус 10, стена 1 фт (inner 9).
    expect(automationForSpell(ice, { variant: 'ring' }).zone?.area).toEqual({ shape: 'ring', size: 10, inner: 9 });
    // Апкаст: +2к6 появлению, +1к6 листу за круг выше 6.
    const up = automationForSpell(ice, { castLevel: 8 });
    expect(up.damage?.dice).toBe('14d6cold');
    expect(up.zone?.wall?.breach?.damage?.dice).toBe('7d6cold');
    expect(spellVariantDef('XPHB:Wall of Ice')?.options).toEqual(['wall', 'ring']);
    expect(spellAutomated(ice)).toBe(true);
    expect(isThinWallSpell('XPHB:Wall of Ice')).toBe(true);
    expect(isThinWallSpell('XPHB:Wall of Fire')).toBe(false);
  });

  it('Wall of Force / Wall of Stone: тонкие стены — прозрачная неуязвимая и каменная с HP', () => {
    const force = makeSpell({ key: 'XPHB:Wall of Force', name: 'Wall of Force', level: 5, concentration: true });
    const forceDef = automationForSpell(force, { variant: 'wall' });
    expect(forceDef.resolution).toBe('effect');
    expect(forceDef.save).toBeUndefined();
    expect(forceDef.damage).toBeUndefined();
    expect(forceDef.zone?.area).toEqual({ shape: 'line', size: 100, width: 0.25 });
    expect(forceDef.zone?.wall).toEqual({
      sectionFeet: 10,
      immune: true,
      blocksMovement: true,
      blocksLineOfSight: false,
      blocksActions: true,
    });
    expect(forceDef.zone?.flags).toBeUndefined();
    expect(automationForSpell(force, { variant: 'ring' }).zone?.area).toEqual({ shape: 'ring', size: 10, inner: 9 });
    expect(spellVariantDef('XPHB:Wall of Force')?.options).toEqual(['wall', 'ring']);
    expect(spellAutomated(force)).toBe(true);

    const stone = makeSpell({
      key: 'XPHB:Wall of Stone',
      name: 'Wall of Stone',
      level: 5,
      concentration: true,
      save: ['dex'],
    });
    const stoneDef = automationForSpell(stone, { variant: 'wall' });
    expect(stoneDef.save).toBeUndefined();
    expect(stoneDef.zone?.area).toEqual({ shape: 'line', size: 100, width: 0.5 });
    expect(stoneDef.zone?.wall?.hp).toBe(180);
    expect(stoneDef.zone?.wall?.ac).toBe(15);
    expect(stoneDef.zone?.wall?.immunities).toEqual(['poison', 'psychic']);
    expect(stoneDef.zone?.wall?.blocksLineOfSight).toBe(true);
    expect(stoneDef.zone?.wall?.blocksMovement).toBe(true);
    expect(stoneDef.zone?.flags).toEqual({ blocksLineOfSight: true });
    expect(spellVariantDef('XPHB:Wall of Stone')?.options).toEqual(['wall']);
    expect(spellAutomated(stone)).toBe(true);
    expect(wallMaxPanels('XPHB:Wall of Force')).toBe(10);
    expect(wallMaxPanels('XPHB:Wall of Stone')).toBe(10);
  });

  it('Wall of Light: спас CON, слепота с повтором, урон конца хода, свет и луч с сокращением', () => {
    const light = makeSpell({
      key: 'XGE:Wall of Light',
      name: 'Wall of Light',
      level: 5,
      concentration: true,
      save: ['con'],
      saveHalf: true,
      damage: {
        dice: ['4d8'],
        types: ['radiant'],
        parts: [
          { dice: '4d8', types: ['radiant'], role: 'main' as const },
          { dice: '4d8', types: ['radiant'], role: 'repeat' as const },
          { dice: '4d8', types: ['radiant'], role: 'repeat' as const },
        ],
      },
      upcast: { above: 5, every: 1, dice: '1d8' },
    });
    const def = automationForSpell(light, { variant: 'vertical' });
    expect(def.resolution).toBe('save');
    expect(def.save).toEqual({ ability: 'con', half: true });
    expect(def.damage?.dice).toBe('4d8radiant');
    expect(def.effects?.[0]?.conditions).toEqual(['blinded']);
    expect(def.effects?.[0]?.duration).toEqual({ type: 'untilSave', ability: 'con', dc: 0, timing: 'end' });
    expect(def.zone?.area).toEqual({ shape: 'line', size: 60, width: 5 });
    expect(def.zone?.light).toEqual({ bright: 120, dim: 120 });
    expect(def.zone?.flags).toEqual({ blocksLineOfSight: true });
    expect(def.zone?.triggers?.endOfTurn?.damage).toEqual({ dice: '4d8radiant', types: ['radiant'] });
    const beam = def.zone?.actions?.[0];
    expect(beam?.id).toBe('beam');
    expect(beam?.shrinkFeet).toBe(10);
    expect(beam?.def?.attack).toEqual({ rangeType: 'ranged' });
    expect(beam?.def?.targeting).toEqual({ kind: 'creature', range: 60, from: 'origin' });
    expect(beam?.def?.damage).toEqual({ dice: '4d8radiant', types: ['radiant'] });
    // Апкаст: +1к8 появлению, концу хода и лучу.
    const up = automationForSpell(light, { castLevel: 7 });
    expect(up.damage?.dice).toBe('6d8radiant');
    expect(up.zone?.triggers?.endOfTurn?.damage?.dice).toBe('6d8radiant');
    expect(up.zone?.actions?.[0]?.def?.damage?.dice).toBe('6d8radiant');
    expect(spellVariantDef('XGE:Wall of Light')?.options).toEqual(['vertical', 'horizontal']);
    expect(spellAutomated(light)).toBe(true);
  });

  it('spellDamageParts: строки по ролям частей данных (Destructive Wave — оба типа варианта)', () => {
    expect(spellDamageParts(flameStrike())).toEqual([
      { dice: '5d6', types: ['fire'] },
      { dice: '5d6', types: ['radiant'] },
    ]);
    const wave = makeSpell({
      key: 'XPHB:Destructive Wave',
      name: 'Destructive Wave',
      level: 5,
      damage: {
        dice: ['5d6'],
        types: ['necrotic', 'radiant', 'thunder'],
        parts: [
          { dice: '5d6', types: ['thunder'], role: 'main' },
          { dice: '5d6', types: ['necrotic', 'radiant'], role: 'main' },
        ],
      },
    });
    expect(spellDamageParts(wave)).toEqual([
      { dice: '5d6', types: ['thunder'] },
      { dice: '5d6', types: ['radiant', 'necrotic'] },
    ]);
    expect(spellDamageParts(makeSpell({}))).toBeUndefined();
    // Wall of Thorns: появление (`main`) + стена (`trigger` другого типа).
    const thorns = makeSpell({
      key: 'XPHB:Wall of Thorns',
      name: 'Wall of Thorns',
      level: 4,
      damage: {
        dice: ['7d8'],
        types: ['piercing', 'slashing'],
        parts: [
          { dice: '7d8', types: ['piercing'], role: 'main' },
          { dice: '7d8', types: ['slashing'], role: 'trigger' },
        ],
      },
    });
    expect(spellDamageParts(thorns)).toEqual([
      { dice: '7d8', types: ['piercing'] },
      { dice: '7d8', types: ['slashing'] },
    ]);
    // Jallarzi: две `main`-части одним броском.
    const jallarzi = makeSpell({
      key: "XPHB:Jallarzi's Storm of Radiance",
      name: 'Storm of Radiance',
      level: 6,
      damage: {
        dice: ['2d10'],
        types: ['radiant', 'thunder'],
        parts: [
          { dice: '2d10', types: ['radiant'], role: 'main' },
          { dice: '2d10', types: ['thunder'], role: 'main' },
        ],
      },
    });
    expect(spellDamageParts(jallarzi)).toEqual([
      { dice: '2d10', types: ['radiant'] },
      { dice: '2d10', types: ['thunder'] },
    ]);
    // Immolation: main + repeat — карточка не составная (repeat не строка карточки).
    const immolation = makeSpell({
      key: 'XGE:Immolation',
      name: 'Immolation',
      level: 4,
      damage: {
        dice: ['8d6', '4d6'],
        types: ['fire'],
        parts: [
          { dice: '8d6', types: ['fire'], role: 'main' },
          { dice: '4d6', types: ['fire'], role: 'repeat' },
        ],
      },
    });
    expect(spellDamageParts(immolation)).toBeUndefined();
    // Lightning Arrow: trigger того же типа, что main — второй строки нет.
    const arrow = makeSpell({
      key: 'XPHB:Lightning Arrow',
      name: 'Lightning Arrow',
      level: 3,
      damage: {
        dice: ['4d8', '2d8'],
        types: ['lightning'],
        parts: [
          { dice: '4d8', types: ['lightning'], role: 'main' },
          { dice: '2d8', types: ['lightning'], role: 'trigger' },
        ],
      },
    });
    expect(spellDamageParts(arrow)).toBeUndefined();
  });

  it('Ice Knife: атака колющим + взрыв 2к6 холодом (спас DEX, и по основной цели)', () => {
    const iceKnife = (opts: Partial<Spell> = {}) =>
      makeSpell({
        key: 'XPHB:Ice Knife',
        name: 'Ice Knife',
        level: 1,
        spellAttack: 'ranged',
        save: ['dex'],
        damage: {
          dice: ['1d10', '2d6'],
          types: ['cold', 'piercing'],
          parts: [
            { dice: '1d10', types: ['piercing'], role: 'main' },
            { dice: '2d6', types: ['cold'], role: 'trigger' },
          ],
        },
        upcast: { above: 1, every: 1, dice: '1d6' },
        ...opts,
      });
    const base = automationForSpell(iceKnife());
    expect(base.resolution).toBe('attack');
    expect(base.attack).toEqual({ rangeType: 'ranged' });
    expect(base.damage).toEqual({ dice: '1d10piercing', types: ['piercing'] });
    expect(base.burst).toEqual({
      rangeFeet: 5,
      dice: '2d6cold',
      damageType: 'cold',
      save: { ability: 'dex', half: false },
      includePrimary: true,
    });
    expect(automationForSpell(iceKnife(), { castLevel: 3 }).burst?.dice).toBe('4d6cold');
    expect(spellAutomated(iceKnife())).toBe(true);
    expect(spellDamageParts(iceKnife())).toEqual([
      { dice: '1d10', types: ['piercing'] },
      { dice: '2d6', types: ['cold'] },
    ]);
  });

  it('Vitriolic Sphere: 10к4 кислотой (+2к4/круг), провал — 5к4 в конце следующего хода', () => {
    const sphere = () =>
      makeSpell({
        key: 'XPHB:Vitriolic Sphere',
        name: 'Vitriolic Sphere',
        level: 4,
        save: ['dex'],
        saveHalf: true,
        damage: { dice: ['10d4', '5d4'], types: ['acid'] },
        upcast: { above: 4, every: 1, dice: '2d4' },
      });
    const base = automationForSpell(sphere());
    expect(base.resolution).toBe('save');
    expect(base.save).toEqual({ ability: 'dex', half: true });
    expect(base.damage).toEqual({ dice: '10d4acid', types: ['acid'] });
    expect(trigger(base.effects?.[0], 'endOfTurn')?.turn?.damage).toEqual({ dice: '5d4acid', types: ['acid'] });
    expect(automationForSpell(sphere(), { castLevel: 6 }).damage?.dice).toBe('14d4acid');
    expect(spellAutomated(sphere())).toBe(true);
  });

  it('False Life: временные хиты 2к4 + 4, апкаст +5 за круг', () => {
    const falseLife = () =>
      makeSpell({
        key: 'XPHB:False Life',
        name: 'False Life',
        level: 1,
        healing: true,
        damage: { dice: ['2d4 + 4'], types: [] },
      });
    const base = automationForSpell(falseLife());
    expect(base.resolution).toBe('utility');
    expect(base.utility).toEqual({ kind: 'tempHp', dice: '2d4 + 4' });
    expect(automationForSpell(falseLife(), { castLevel: 3 }).utility?.dice).toBe('2d4 + 4 + 10');
    expect(spellTempHp(falseLife())).toBe('2d4 + 4');
    expect(spellTempHp(falseLife(), 2)).toBe('2d4 + 4 + 5');
    expect(spellAutomated(falseLife())).toBe(true);
  });

  it('Negative Energy Flood: спас CON, 5d12 некротикой; нежить — врем. хиты половиной', () => {
    const spell = makeSpell({
      key: 'XGE:Negative Energy Flood',
      name: 'Negative Energy Flood',
      level: 5,
      save: ['con'],
      saveHalf: true,
      damage: { dice: ['5d12'], types: ['necrotic'] },
    });
    const def = automationForSpell(spell);
    expect(def.resolution).toBe('save');
    expect(def.save).toEqual({ ability: 'con', half: true });
    expect(def.damage).toEqual({ dice: '5d12necrotic', types: ['necrotic'] });
    expect(def.undeadTempHp).toBe(true);
    expect(spellAutomated(spell)).toBe(true);
  });
});

describe('SPELL_BASES: реестр констант класса C', () => {
  it('билдеры и каталог берут значения из реестра', () => {
    const heal = automationForSpell(makeSpell({ key: 'XPHB:Heal', name: 'Heal', level: 6 }), { castLevel: 7 });
    expect(heal.heal?.dice).toBe(String(SPELL_BASES.heal.flat + SPELL_BASES.heal.perLevel));

    const falseLife = automationForSpell(makeSpell({ key: 'XPHB:False Life', name: 'False Life', level: 1 }));
    expect(falseLife.utility?.dice).toBe(`${SPELL_BASES.falseLife.dice} + ${SPELL_BASES.falseLife.flat}`);

    const resistance = automationForSpell(makeSpell({ key: 'XPHB:Resistance', name: 'Resistance', level: 0 }));
    expect(trigger(resistance.effects?.[0], 'damaged')?.reduce?.dice).toBe(SPELL_BASES.resistance.damageReduceDice);

    const mirror = automationForSpell(makeSpell({ key: 'XPHB:Mirror Image', name: 'Mirror Image', level: 2 }));
    expect(mirror.effects?.[0]?.misdirect).toEqual({ ...SPELL_BASES.mirrorImage.misdirect });

    const bane = automationForSpell(makeSpell({ key: 'XGE:Elemental Bane', name: 'Elemental Bane', level: 4 }), {
      variant: 'fire',
    });
    expect(trigger(bane.effects?.[0], 'damaged')?.extraDamage?.dice).toBe(SPELL_BASES.elementalBane.extraDice);

    const feast = automationForSpell(makeSpell({ key: "XPHB:Heroes' Feast", name: "Heroes' Feast", level: 6 }));
    expect(feast.effects?.[0]?.maxHpBonus?.dice).toBe(SPELL_BASES.heroesFeast.maxHpDice);

    const bless = automationForSpell(makeSpell({ key: 'XPHB:Bless', name: 'Bless', level: 1 }));
    expect(bless.effects?.[0]?.modifiers.find((m) => m.target === 'attack')?.value).toBe(SPELL_BASES.d4Bonus);
  });
});

describe('Fly', () => {
  it('полёт 60 футов и состояние flying до конца концентрации', () => {
    const def = automationForSpell(makeSpell({ key: 'XPHB:Fly', name: 'Fly', level: 3, concentration: true }));
    expect(def.resolution).toBe('effect');
    expect(def.concentration).toBe(true);
    const effect = def.effects?.[0];
    expect(effect?.conditions).toEqual(['flying']);
    expect(effect?.modifiers).toContainEqual(expect.objectContaining({ target: 'speed', mode: 'set', value: 60 }));
  });
});
