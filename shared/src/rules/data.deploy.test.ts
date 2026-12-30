import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import spellsRaw from '../data/spells.json';
import catalogRaw from '../data/catalog.json';
import spellcastingRaw from '../data/spellcasting.json';
import subclassRaw from '../data/subclassSpells.json';
import featuresRaw from '../data/features.json';
import weaponsRaw from '../data/weapons.json';
import itemsRaw from '../data/items.json';
import featsRaw from '../data/feats.json';
import bestiaryRaw from '../data/bestiary.json';
import invocationsRaw from '../data/invocations.json';
import maneuversRaw from '../data/maneuvers.json';
import cbtFeaturesRaw from '../data/cbt/features.json';
import cbtSpellsRaw from '../data/cbt/spells.json';
import homebrewSpellsRaw from '../data/homebrew/spells.json';
import type { BestiaryEntry } from '../domain/bestiary';
import type { FeatureDef } from '../domain/feature';
import type { InvocationsData } from '../domain/invocation';
import type { ManeuversData } from '../domain/maneuver';
import { parseDiceExpression } from '../dice';
import { ATTACK_RIDERS } from './attackRiders';
import { CLASSES } from './classes';
import { CONDITION_KEYS } from './conditions';
import { automationForSpell, type SpellDef } from './automation';
import { AUTOMATION_SPECS } from '../automation';
import { INVOCATION_MECHANICS } from './invocations';
import { MANEUVERS_META } from './maneuvers';
import { ABSORB_SPELL_TYPES, REACTION_SPELL_TRIGGERS } from './reactions';
import { spellAttackCount, spellDamageExpression } from './spellCast';
import type { Spell } from './spells';

/**
 * Deploy-«замок» на замороженный снимок данных (перегенерации нет): запускается
 * только `npm run test:deploy`. Любая осознанная правка `data/*.json` требует
 * обновить hash ниже — иначе тест падает и сигналит, какой файл изменился.
 */
const HASHES = {
  spells: '2133927495d56bbf',
  catalog: '04685a75222743fb',
  spellcasting: '142392258946ec63',
  subclassSpells: '0538db9846fc0bec',
  features: 'd78e880ad9f8c0c4',
  weapons: '7d26ab6ef8ceff0b',
  items: '83b5aba8abde3243',
  feats: 'cb87367a9f7e75e5',
  bestiary: 'b1692a1f409a3026',
  invocations: '7efff7e520cc92ad',
  maneuvers: '98e5b88e86c01a3a',
  cbtFeatures: 'b0e88c690dd3a755',
  cbtSpells: 'e3399e74e76315f1',
  homebrewSpells: '9dc997398a4fa413',
};

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

const SPELLS = (spellsRaw as unknown as { count: number; spells: Spell[] }).spells;
const CASTING = spellcastingRaw as unknown as Record<
  string,
  {
    ability: string | null;
    casterProgression: string;
    cantrips: number[] | null;
    prepared: number[] | null;
    change: string | null;
  }
>;
const GRANTS = subclassRaw as unknown as {
  classes: Record<string, { key: string; level: number }[]>;
  subclasses: Record<string, { granted: { key: string; level: number }[]; pool: { key: string; level: number }[] }>;
};

/** Источники записей: заклинания — 5e24 + переизданные XGE/TCE, фичи — XPHB/EFA/RHW и подклассы XGE/TCE. */
const SOURCES = new Set(['XPHB', 'XGE', 'TCE', 'EFA', 'RHW', 'CBT', 'GHLoE']);
const SCHOOLS = new Set([
  'Abjuration',
  'Conjuration',
  'Divination',
  'Enchantment',
  'Evocation',
  'Illusion',
  'Necromancy',
  'Transmutation',
]);
const ABILITIES = new Set(['str', 'dex', 'con', 'int', 'wis', 'cha']);
const DAMAGE_KEYS = new Set([
  'bludgeoning',
  'piercing',
  'slashing',
  'magicalBludgeoning',
  'magicalPiercing',
  'magicalSlashing',
  'fire',
  'cold',
  'acid',
  'poison',
  'lightning',
  'thunder',
  'force',
  'necrotic',
  'radiant',
  'psychic',
]);
const AREA_SHAPES = new Set(['sphere', 'cone', 'cube', 'line', 'cylinder']);
/** Роли частей урона (collectDamageParts на сборке; потребители берут по роли). */
const PART_ROLES = new Set(['main', 'success', 'repeat', 'trigger', 'choice']);

describe('снимок данных', () => {
  it('hash файлов не менялся', () => {
    expect({
      spells: hash(spellsRaw),
      catalog: hash(catalogRaw),
      spellcasting: hash(spellcastingRaw),
      subclassSpells: hash(subclassRaw),
      features: hash(featuresRaw),
      weapons: hash(weaponsRaw),
      items: hash(itemsRaw),
      feats: hash(featsRaw),
      bestiary: hash(bestiaryRaw),
      invocations: hash(invocationsRaw),
      maneuvers: hash(maneuversRaw),
      cbtFeatures: hash(cbtFeaturesRaw),
      cbtSpells: hash(cbtSpellsRaw),
      homebrewSpells: hash(homebrewSpellsRaw),
    }).toEqual(HASHES);
  });

  it('cbt: подкласс друида и заклинания third-party', () => {
    const features = (cbtFeaturesRaw as unknown as { features: FeatureDef[] }).features;
    expect(features).toHaveLength(5);
    expect(
      features.every((f) => f.source === 'CBT' && f.className === 'druid' && f.subclass === 'symbiote')
    ).toBe(true);
    const spells = (cbtSpellsRaw as unknown as { spells: SpellDef[] }).spells;
    expect(spells.map((s) => [s.key, s.source])).toEqual([
      ["CBT:Cat's Spring", 'CBT'],
      ['GHLoE:Hunter Sense', 'GHLoE'],
      ['CBT:Confounding Shadows', 'CBT'],
    ]);
    const cat = spells[0]!;
    expect(cat.automation?.primary).toBe('attack');
    expect(cat.automation?.choices?.[0]?.options).toEqual(['slashing', 'force']);
    expect(cat.automation?.effects?.[0]?.consumeOnSourceAttack).toBe(true);
    expect(cat.cantrip?.map((t) => t.dice)).toEqual(['2d8', '3d8', '4d8']);
    const hunter = spells[1]!;
    expect(hunter.automation?.primary).toBe('effect');
    expect(hunter.automation?.concentration).toBe(true);
    expect(hunter.classes).toEqual(['druid']);
  });

  it('homebrew: ручные записи HB целы и компилируются', () => {
    const data = homebrewSpellsRaw as unknown as { attribution: string; count: number; spells: SpellDef[] };
    expect(data.count).toBe(data.spells.length);
    expect(new Set(data.spells.map((s) => s.key)).size).toBe(data.spells.length);
    const bad: string[] = [];
    for (const spell of data.spells) {
      const prefix = spell.source === 'HB' ? 'HB:' : spell.source === 'SGEHPP' ? 'SGEHPP:' : undefined;
      if (!prefix || !spell.key.startsWith(prefix)) bad.push(`${spell.key}: источник`);
      if (!Number.isInteger(spell.level) || spell.level < 0 || spell.level > 6) bad.push(`${spell.key}: уровень`);
      if (!SCHOOLS.has(spell.school)) bad.push(`${spell.key}: школа ${spell.school}`);
      if (spell.areaSpec && (!AREA_SHAPES.has(spell.areaSpec.shape) || !(spell.areaSpec.size > 0))) {
        bad.push(`${spell.key}: areaSpec`);
      }
      for (const className of spell.classes) {
        if (!(className in CLASSES)) bad.push(`${spell.key}: класс ${className}`);
      }
      if (!spell.description.length || spell.description.some((p) => !p)) bad.push(`${spell.key}: описание`);
      try {
        automationForSpell(spell, { castLevel: spell.level });
      } catch (error) {
        bad.push(`${spell.key}: ${(error as Error).message}`);
      }
    }
    expect(bad).toEqual([]);
    const mireball = data.spells.find((s) => s.key === 'HB:Mireball')!;
    expect(mireball.automation.zone?.onCreate?.save).toEqual({ ability: 'str', half: true });
    expect(mireball.automation.zone?.triggers?.move?.save).toEqual({ ability: 'dex' });
    expect(mireball.automation.zone?.duration).toEqual({ type: 'rounds', rounds: 10 });

    const cannon = data.spells.find((s) => s.key === 'HB:Conjure Cannonball')!;
    const cannonDef = automationForSpell(cannon, { castLevel: 3, characterLevel: 5 });
    expect(cannonDef.burst).toMatchObject({
      rangeFeet: 5,
      damageType: 'bludgeoning',
      shareOfPrimary: 0.5,
      onHitOnly: true,
      save: { ability: 'dex', half: false },
    });
    const cannonUp = automationForSpell(cannon, { castLevel: 4, characterLevel: 5 });
    expect(cannonUp.damage).toMatchObject({ dice: '5d10 + 1d10', types: ['bludgeoning'] });
  });

  it('maneuvers.json: контракт записей', () => {
    const data = maneuversRaw as unknown as ManeuversData;
    expect(data.maneuvers.length).toBe(data.count);
    expect(data.count).toBe(20);
    const bad: string[] = [];
    const keys = new Set<string>();
    for (const m of data.maneuvers) {
      if (!m.key.startsWith('XPHB:')) bad.push(`${m.key}: источник`);
      if (!m.name || !m.description) bad.push(`${m.key}: имя/описание`);
      if (m.source !== 'XPHB') bad.push(`${m.key}: source ${m.source}`);
      if (keys.has(m.key)) bad.push(`${m.key}: дубль`);
      keys.add(m.key);
    }
    expect(bad).toEqual([]);
    // Мета движка ссылается только на существующие манёвры, и у каждого есть мета.
    expect(MANEUVERS_META.filter((meta) => !keys.has(meta.key))).toEqual([]);
    expect([...keys].filter((key) => !MANEUVERS_META.some((meta) => meta.key === key))).toEqual([]);
  });

  it('invocations.json: контракт записей', () => {
    const data = invocationsRaw as unknown as InvocationsData;
    expect(data.invocations.length).toBe(data.count);
    expect(data.limits).toHaveLength(20);
    expect(data.limits[0]).toBe(1);
    expect(data.limits[19]).toBe(10);
    const keys = new Set(data.invocations.map((i) => i.key));
    const bad: string[] = [];
    for (const inv of data.invocations) {
      if (!inv.key.startsWith('XPHB:')) bad.push(`${inv.key}: источник`);
      if (!inv.name || inv.level < 1 || inv.level > 20) bad.push(`${inv.key}: уровень ${inv.level}`);
      if (!inv.description) bad.push(`${inv.key}: пустое описание`);
      if (inv.prereq?.pact && !['blade', 'chain', 'tome'].includes(inv.prereq.pact)) bad.push(`${inv.key}: пакт`);
      if (inv.prereq?.requires && !keys.has(inv.prereq.requires)) bad.push(`${inv.key}: requires ${inv.prereq.requires}`);
    }
    expect(bad).toEqual([]);
    // Известная движку механика ссылается только на существующие инвокации.
    expect(Object.keys(INVOCATION_MECHANICS).filter((key) => !keys.has(key))).toEqual([]);
  });

  it('feats.json: контракт записей', () => {
    const data = featsRaw as unknown as {
      count: number;
      feats: {
        key: string;
        name: string;
        category: string;
        levelReq?: number;
        abilityChoose?: string[];
        spellLists?: { name: string; className: string }[];
        description: string;
      }[];
    };
    expect(data.feats.length).toBe(data.count);
    const cats = new Set(['origin', 'general', 'fightingStyle']);
    // Точечные дополнительные источники (Feats вне PHB'24).
    const extraSources = new Set(['FRHoF:spellfireAdept', 'VSS:PP2:flexCaster', 'VSS:PP2:shadowmoorHexer']);
    const bad: string[] = [];
    const seen = new Set<string>();
    for (const f of data.feats) {
      if (!f.key.startsWith('XPHB:') && !extraSources.has(f.key)) bad.push(`${f.key}: источник`);
      if (seen.has(f.key)) bad.push(`${f.key}: дубль`);
      seen.add(f.key);
      if (!f.name || !f.description) bad.push(`${f.key}: имя/описание`);
      if (!cats.has(f.category)) bad.push(`${f.key}: категория ${f.category}`);
      if (f.levelReq !== undefined && !(f.levelReq >= 1 && f.levelReq <= 20)) bad.push(`${f.key}: уровень`);
      if (f.spellLists?.some((l) => !l.className || !l.name)) bad.push(`${f.key}: списки заклинаний`);
    }
    expect(bad).toEqual([]);
    expect(data.feats.filter((f) => f.category === 'epicBoon')).toEqual([]);
    const magic = data.feats.find((f) => f.key === 'XPHB:magicInitiate');
    expect(magic?.abilityChoose).toEqual(['int', 'wis', 'cha']);
    expect(magic?.spellLists?.map((l) => l.className)).toEqual(['cleric', 'druid', 'wizard']);
  });

  it('наездники атак: выражения урона парсятся', () => {
    const bad: string[] = [];
    for (const rider of ATTACK_RIDERS) {
      if (!rider.dice) continue;
      try {
        parseDiceExpression(rider.dice);
      } catch {
        bad.push(`${rider.id}: ${rider.dice}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('weapons.json: контракт записей', () => {
    const data = weaponsRaw as unknown as {
      count: number;
      weapons: {
        key: string;
        name: string;
        category: string;
        rangeType: string;
        damage: string;
        damageType: string;
        rangeNormal: number;
        rangeLong: number;
        properties: string[];
        mastery: string[];
        unarmed?: boolean;
      }[];
    };
    expect(data.weapons.length).toBe(data.count);
    const bad: string[] = [];
    for (const w of data.weapons) {
      if (!w.key || !w.name) bad.push(`${w.key}: имя/ключ`);
      if (w.category !== 'simple' && w.category !== 'martial') bad.push(`${w.key}: категория ${w.category}`);
      if (w.rangeType !== 'melee' && w.rangeType !== 'ranged') bad.push(`${w.key}: дальность ${w.rangeType}`);
      if (!/^\d+(d\d+)?$/.test(w.damage)) bad.push(`${w.key}: кость ${w.damage}`);
      if (!w.damageType) bad.push(`${w.key}: тип урона`);
      if (!(w.rangeNormal > 0)) bad.push(`${w.key}: дистанция ${w.rangeNormal}`);
      if (!Array.isArray(w.properties) || !Array.isArray(w.mastery)) bad.push(`${w.key}: свойства`);
    }
    expect(bad).toEqual([]);
    expect(data.weapons.filter((w) => w.unarmed)).toHaveLength(1);
  });

  it('items.json: контракт стартового каталога предметов', () => {
    const data = itemsRaw as unknown as {
      count: number;
      items: {
        key: string;
        name: string;
        rarity: string;
        slot?: string;
        consumable?: string;
        description: string;
        mechanics: {
          effects?: {
            modifiers?: {
              target: string;
              mode: string;
              value?: number;
              filter?: {
                damageType?: string;
                skill?: string;
                magical?: boolean;
                direction?: string;
                weapon?: boolean;
                weaponKey?: string;
                attackType?: string;
              };
            }[];
            abilitySet?: Record<string, number>;
            senseBonus?: { type: string; range: number }[];
            conditionImmunities?: string[];
            triggers?: { on: string; reduce?: { dice: string; types: string[] } }[];
            immuneToSpeedReduction?: boolean;
            ignoresDifficultTerrain?: boolean;
            critThreshold?: number;
            critThresholdWeapons?: string[];
            light?: { bright: number; dim: number; sunlight?: boolean };
          }[];
          abilityBonus?: Record<string, { value: number; max?: number }>;
          reactions?: {
            id: string;
            name: string;
            hook: { kind: string; radiusFeet?: number; ability?: string };
            effect: { kind: string; value?: number | string };
            chargeCost?: number;
            use?: string;
          }[];
        };
        charges?: number;
        byDesign?: boolean;
        standard?: boolean;
        armor?: { category: string; baseAc: number; dexMax?: number; strength?: number; stealthDisadvantage?: boolean };
        weapon?: {
          weaponKey: string;
          bonus?: number;
          magic?: boolean;
          thrown?: { normal: number; long: number };
          returning?: boolean;
          critThreshold?: number;
          attackAbility?: string;
          icon?: number;
          extraDamage?: string;
        };
        uses?: { id: string; name?: string; max?: number; reset?: string }[];
        onHit?: {
          id: string;
          name?: string;
          charges?: number[];
          use?: string;
          condition?: {
            crit?: string;
            targetTypes?: string[];
            excludeTargetTypes?: string[];
            bloodied?: boolean;
          };
          damage?: { dice: string; damageType: string; perCharge?: boolean };
          save?: {
            ability: string;
            dc: number;
            onFail: { duration?: { type: string; rounds?: number }; conditions?: string[] };
          };
          heal?: string;
          pushFeet?: number;
          pullFeet?: number;
          bonusAction?: boolean;
        }[];
        activeActions?: {
          id: string;
          labelKey?: string;
          spellKey?: string;
          utility?: string;
          use?: string;
          byDesign?: boolean;
          summon?: { creature: string; rangeFeet?: number; cooldownRounds?: number };
          revertSummon?: string;
          cost: string;
          charges?: number[];
          baseCharges?: number;
          selfOnly?: boolean;
          area?: { shape: string; size: number };
          dc?: number;
          attack?: number;
          applyEffect?: {
            duration?: { type: string; rounds?: number };
            conditions?: string[];
            endsOnConditions?: string[];
            freesHand?: boolean;
            modifiers?: { target: string; mode: string; filter?: { damageType?: string } }[];
          };
          endAction?: string;
          automation?: {
            resolution: string;
            attack?: { rangeType?: string };
            attackAbility?: string;
            save?: { ability: string; half?: boolean };
            damage?: { dice?: string; types?: string[] };
            force?: {
              kind: string;
              feet: number;
              prone?: boolean;
              proneIfSizeAtMostSource?: boolean;
            };
            effects?: {
              name?: string;
              duration?: { type: string; ability?: string; rounds?: number; timing?: string };
              conditions?: string[];
              to?: string;
              modifiers?: unknown[];
            }[];
            autoTargets?: { feet: number; side: string };
            targeting?: {
              kind: string;
              range?: number;
              area?: { shape: string; size: number; width?: number };
            };
            damagePerCharge?: boolean;
            forceFeetPerCharge?: boolean;
          };
        }[];
        use?: {
          cost: string;
          heal?: string;
          endsConditions?: string[];
          damage?: { dice: string; damageType: string };
          save?: {
            ability: string;
            dc: number;
            onFail?: {
              durationRounds?: number;
              conditions?: string[];
            };
          };
          effect?: {
            durationRounds?: number;
            modifiers?: { target: string; mode: string; filter?: { damageType?: string } }[];
            abilitySet?: Record<string, number>;
            tempHp?: number;
            conditions?: string[];
            triggers?: { on: string; endEffect?: boolean }[];
            actions?: { id: string; name?: string; cost: string }[];
            charges?: { count: number };
            fixedDc?: number;
            maximizeHitDice?: boolean;
          };
          spellEffect?: { spellKey: string; durationRounds?: number; stripOnEnd?: boolean };
          throw?: {
            rangeFeet: number;
            area: { shape: string; size: number };
            save?: { ability: string; dc: number; half?: boolean };
            damage?: { dice: string; types: string[] };
            zone?: { durationRounds: number; flags?: { obscured?: string }; name?: string };
          };
        };
      }[];
    };
    expect(data.items.length).toBe(data.count);
    expect(data.count).toBe(140);
    const slots = new Set(['head', 'eyes', 'neck', 'cloak', 'hands', 'feet', 'belt', 'ring', 'held', 'trinket', 'armor', 'shield']);
    const rarities = new Set(['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact']);
    const targets = new Set(['attack', 'ac', 'save', 'check', 'damage', 'spellAttack', 'spellDc', 'initiative']);
    const modes = new Set(['add', 'advantage', 'disadvantage', 'resistance', 'immunity']);
    const bad: string[] = [];
    const keys = new Set<string>();
    for (const item of data.items) {
      const standardKey = item.standard === true && item.key.startsWith('XPHB:');
      if ((!item.key.startsWith('XDMG:') && !standardKey) || keys.has(item.key)) bad.push(`${item.key}: ключ`);
      keys.add(item.key);
      if (item.standard === true) {
        if (!item.armor) bad.push(`${item.key}: стандартная броня без armor`);
        else {
          if (!['light', 'medium', 'heavy', 'shield'].includes(item.armor.category)) {
            bad.push(`${item.key}: категория брони ${item.armor.category}`);
          }
          if (!(item.armor.baseAc > 0)) bad.push(`${item.key}: baseAc`);
          if (item.armor.dexMax !== undefined && !(item.armor.dexMax > 0)) bad.push(`${item.key}: dexMax`);
          if (item.slot !== (item.armor.category === 'shield' ? 'shield' : 'armor')) {
            bad.push(`${item.key}: слот брони ${item.slot}`);
          }
        }
      }
      if (!item.name || !item.description) bad.push(`${item.key}: имя/описание`);
      if (!rarities.has(item.rarity)) bad.push(`${item.key}: редкость ${item.rarity}`);
      if (item.consumable) {
        if (item.slot !== undefined) bad.push(`${item.key}: расходник со слотом ${item.slot}`);
        if (item.consumable !== 'potion' && item.consumable !== 'grenade') {
          bad.push(`${item.key}: вид расходника ${item.consumable}`);
        }
        if (!item.use || !['action', 'bonus', 'free'].includes(item.use.cost)) bad.push(`${item.key}: применение`);
        const useMods = item.use?.effect?.modifiers ?? [];
        const throwDef = item.use?.throw;
        const hasUseEffect =
          !!item.use?.heal ||
          useMods.length > 0 ||
          !!item.use?.effect ||
          !!item.use?.spellEffect ||
          !!throwDef ||
          (item.use?.endsConditions?.length ?? 0) > 0 ||
          !!item.use?.damage ||
          !!item.use?.save;
        if (!hasUseEffect) bad.push(`${item.key}: нет эффекта расходника`);
        for (const condition of item.use?.endsConditions ?? []) {
          if (!CONDITION_KEYS.includes(condition as (typeof CONDITION_KEYS)[number])) {
            bad.push(`${item.key}: снимаемое состояние ${condition}`);
          }
        }
        if (item.use?.damage) {
          if (!item.use.damage.dice) bad.push(`${item.key}: кости урона`);
          if (!DAMAGE_KEYS.has(item.use.damage.damageType)) {
            bad.push(`${item.key}: тип урона ${item.use.damage.damageType}`);
          }
        }
        if (item.use?.save) {
          if (!ABILITIES.has(item.use.save.ability) || !(item.use.save.dc > 0)) {
            bad.push(`${item.key}: спасбросок при употреблении`);
          }
          for (const condition of item.use.save.onFail?.conditions ?? []) {
            if (!CONDITION_KEYS.includes(condition as (typeof CONDITION_KEYS)[number])) {
              bad.push(`${item.key}: состояние при провале ${condition}`);
            }
          }
          if (
            item.use.save.onFail?.durationRounds !== undefined &&
            item.use.save.onFail.durationRounds <= 0
          ) {
            bad.push(`${item.key}: длительность состояния при провале`);
          }
        }
        if (item.use?.effect?.durationRounds !== undefined && item.use.effect.durationRounds <= 0) {
          bad.push(`${item.key}: длительность`);
        }
        if (item.use?.spellEffect && (!item.use.spellEffect.spellKey || (item.use.spellEffect.durationRounds ?? 1) <= 0)) {
          bad.push(`${item.key}: эффект заклинания`);
        }
        for (const [ability, value] of Object.entries(item.use?.effect?.abilitySet ?? {})) {
          if (!['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(ability) || !(value > 0)) {
            bad.push(`${item.key}: abilitySet ${ability}`);
          }
        }
        if (item.use?.effect?.fixedDc !== undefined && !(item.use.effect.fixedDc > 0)) {
          bad.push(`${item.key}: fixedDc`);
        }
        for (const mod of useMods) {
          if (!targets.has(mod.target)) bad.push(`${item.key}: цель ${mod.target}`);
          if (!modes.has(mod.mode)) bad.push(`${item.key}: режим ${mod.mode}`);
        }
        if (throwDef) {
          if (!(throwDef.rangeFeet > 0)) bad.push(`${item.key}: дальность броска`);
          if (throwDef.area.shape !== 'sphere' || !(throwDef.area.size > 0)) bad.push(`${item.key}: область броска`);
          if (throwDef.save && (!['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(throwDef.save.ability) || throwDef.save.dc <= 0)) {
            bad.push(`${item.key}: спасбросок броска`);
          }
          if (throwDef.damage && !throwDef.damage.dice) bad.push(`${item.key}: урон броска`);
          if (throwDef.zone && !(throwDef.zone.durationRounds > 0)) bad.push(`${item.key}: зона броска`);
        }
        continue;
      }
      if (!slots.has(item.slot ?? '')) bad.push(`${item.key}: слот ${item.slot}`);
      const effects = item.mechanics.effects ?? [];
      const hasEffect =
        effects.length > 0 ||
        Object.keys(item.mechanics.abilityBonus ?? {}).length > 0 ||
        (item.mechanics.reactions?.length ?? 0) > 0 ||
        (item.activeActions?.length ?? 0) > 0 ||
        !!item.armor ||
        !!item.weapon ||
        (item.onHit?.length ?? 0) > 0 ||
        (item.uses?.length ?? 0) > 0 ||
        item.byDesign === true;
      if (!hasEffect) bad.push(`${item.key}: нет механики`);
      const useIds = new Set<string>();
      for (const use of item.uses ?? []) {
        if (!use.id || useIds.has(use.id)) bad.push(`${item.key}: id использования ${use.id}`);
        useIds.add(use.id);
        if (use.max !== undefined && !(Number.isInteger(use.max) && use.max > 0)) {
          bad.push(`${item.key}: максимум использования ${use.id}`);
        }
        if (use.reset !== undefined && use.reset !== 'short' && use.reset !== 'long') {
          bad.push(`${item.key}: сброс использования ${use.id}`);
        }
      }
      if (item.weapon) {
        if (!item.weapon.weaponKey) bad.push(`${item.key}: weaponKey оружия`);
        if (item.weapon.bonus !== undefined && !Number.isInteger(item.weapon.bonus)) {
          bad.push(`${item.key}: бонус оружия`);
        }
        if (item.weapon.magic !== undefined && typeof item.weapon.magic !== 'boolean') {
          bad.push(`${item.key}: магия оружия`);
        }
        if (item.weapon.thrown !== undefined) {
          const thrown = item.weapon.thrown;
          if (!(thrown.normal > 0) || !(thrown.long >= thrown.normal)) {
            bad.push(`${item.key}: дистанции броска оружия`);
          }
        }
        if (item.weapon.returning !== undefined && item.weapon.returning !== true) {
          bad.push(`${item.key}: возврат оружия`);
        }
        if (
          item.weapon.critThreshold !== undefined &&
          !(Number.isInteger(item.weapon.critThreshold) && item.weapon.critThreshold >= 2 && item.weapon.critThreshold <= 20)
        ) {
          bad.push(`${item.key}: порог крита оружия`);
        }
        if (item.weapon.attackAbility !== undefined && !ABILITIES.has(item.weapon.attackAbility)) {
          bad.push(`${item.key}: характеристика атаки оружия ${item.weapon.attackAbility}`);
        }
        if (item.weapon.icon !== undefined && !(item.weapon.icon >= 1 && item.weapon.icon <= 3)) {
          bad.push(`${item.key}: иконка оружия`);
        }
        if (item.weapon.extraDamage !== undefined && !item.weapon.extraDamage) {
          bad.push(`${item.key}: доп. урон оружия`);
        }
      }
      const onHitIds = new Set<string>();
      for (const rider of item.onHit ?? []) {
        if (!rider.id || onHitIds.has(rider.id)) bad.push(`${item.key}: id райдера ${rider.id}`);
        onHitIds.add(rider.id);
        const costCount = (rider.charges?.length ? 1 : 0) + (rider.use ? 1 : 0);
        if (costCount !== 1) bad.push(`${item.key}: райдер ${rider.id} — одна стоимость`);
        if (rider.charges && !rider.charges.every((n) => Number.isInteger(n) && n > 0)) {
          bad.push(`${item.key}: заряды райдера ${rider.id}`);
        }
        if (rider.use && !useIds.has(rider.use)) bad.push(`${item.key}: использование райдера ${rider.use}`);
        if (rider.condition?.crit !== undefined && rider.condition.crit !== 'any' && rider.condition.crit !== 'nat20') {
          bad.push(`${item.key}: крит-условие райдера ${rider.id}`);
        }
        if (!rider.damage && !rider.save && !rider.heal && !rider.pushFeet && !rider.pullFeet) {
          bad.push(`${item.key}: райдер ${rider.id} без эффекта`);
        }
        if (rider.pushFeet !== undefined && rider.pullFeet !== undefined) {
          bad.push(`${item.key}: райдер ${rider.id} — только одно направление`);
        }
        if (rider.pushFeet !== undefined && !(rider.pushFeet >= 5 && rider.pushFeet <= 120)) {
          bad.push(`${item.key}: отталкивание райдера ${rider.id}`);
        }
        if (rider.pullFeet !== undefined && !(rider.pullFeet >= 5 && rider.pullFeet <= 120)) {
          bad.push(`${item.key}: притягивание райдера ${rider.id}`);
        }
        if (rider.damage) {
          if (!rider.damage.dice) bad.push(`${item.key}: кости райдера ${rider.id}`);
          if (!DAMAGE_KEYS.has(rider.damage.damageType)) {
            bad.push(`${item.key}: тип урона райдера ${rider.damage.damageType}`);
          }
        }
        if (rider.save) {
          if (!ABILITIES.has(rider.save.ability) || !(rider.save.dc > 0)) {
            bad.push(`${item.key}: спас райдера ${rider.id}`);
          }
          if (!rider.save.onFail?.duration) bad.push(`${item.key}: эффект провала райдера ${rider.id}`);
          for (const condition of rider.save.onFail?.conditions ?? []) {
            if (!CONDITION_KEYS.includes(condition as (typeof CONDITION_KEYS)[number])) {
              bad.push(`${item.key}: состояние райдера ${condition}`);
            }
          }
        }
      }
      for (const effect of effects) {
        for (const trigger of effect.triggers ?? []) {
          if (trigger.on !== 'damaged' || !trigger.reduce?.dice) {
            bad.push(`${item.key}: триггер эффекта`);
            continue;
          }
          for (const type of trigger.reduce.types) {
            if (!DAMAGE_KEYS.has(type)) bad.push(`${item.key}: снижение урона ${type}`);
          }
        }
        if (effect.immuneToSpeedReduction !== undefined && effect.immuneToSpeedReduction !== true) {
          bad.push(`${item.key}: immuneToSpeedReduction`);
        }
        if (effect.ignoresDifficultTerrain !== undefined && effect.ignoresDifficultTerrain !== true) {
          bad.push(`${item.key}: ignoresDifficultTerrain`);
        }
        if (
          effect.critThreshold !== undefined &&
          !(Number.isInteger(effect.critThreshold) && effect.critThreshold >= 2 && effect.critThreshold <= 20)
        ) {
          bad.push(`${item.key}: порог крита эффекта`);
        }
        for (const key of effect.critThresholdWeapons ?? []) {
          if (typeof key !== 'string' || !key) bad.push(`${item.key}: оружие порога крита`);
        }
        if (effect.light !== undefined) {
          if (!(effect.light.bright > 0) || !(effect.light.dim >= 0)) bad.push(`${item.key}: свет эффекта`);
        }
        for (const mod of effect.modifiers ?? []) {
          if (!targets.has(mod.target)) bad.push(`${item.key}: цель ${mod.target}`);
          if (!modes.has(mod.mode)) bad.push(`${item.key}: режим ${mod.mode}`);
        }
      }
      for (const reaction of item.mechanics.reactions ?? []) {
        if (!reaction.id || !reaction.name) bad.push(`${item.key}: реакция без id/имени`);
        const simpleHooks = [
          'hitByAttack',
          'damaged',
          'critReceived',
          'hitWithAttack',
          'missWithAttack',
          'missedByAttack',
          'enemyFumbled',
          'critDealt',
          'saveFailed',
          'enemyLeavesReach',
        ];
        const radiusHooks = [
          'allyHitByAttack',
          'allyDamaged',
          'allySaveFailed',
          'enemySavePassed',
          'enemySpellCast',
          'enemyDied',
          'allyDowned',
        ];
        if (radiusHooks.includes(reaction.hook.kind)) {
          if (!(Number(reaction.hook.radiusFeet ?? 0) > 0)) bad.push(`${item.key}: радиус реакции`);
        } else if (!simpleHooks.includes(reaction.hook.kind)) {
          bad.push(`${item.key}: хук реакции ${reaction.hook.kind}`);
        }
        if (reaction.hook.ability !== undefined && !ABILITIES.has(reaction.hook.ability)) {
          bad.push(`${item.key}: характеристика хука ${reaction.hook.ability}`);
        }
        const effects = [
          'reduceDamage',
          'resistDamage',
          'takeHit',
          'takeDamage',
          'tempHp',
          'negateCrit',
          'critProtection',
          'attackResponse',
          'applyEffect',
          'counterAttack',
          'targetEffect',
          'moveTarget',
          'rerollAttack',
          'addAttackBonus',
          'redirectAttack',
          'heal',
          'restoreResource',
          'rerollSave',
          'saveBonus',
          'savePenalty',
          'saveSuccess',
          'saveFailure',
          'interruptSpell',
          'absorbSpell',
          'stopMovement',
          'burst',
          'summon',
          'empowerNextAttack',
          'stayAtOneHp',
          'moveAlly',
        ];
        const rawReaction = reaction as {
          effects?: { kind: string }[];
          effect?: { kind: string };
        };
        const reactionEffectList = rawReaction.effects?.length
          ? rawReaction.effects
          : rawReaction.effect
            ? [rawReaction.effect]
            : [];
        if (!reactionEffectList.length) bad.push(`${item.key}: реакция без эффекта`);
        for (const effect of reactionEffectList) {
          if (!effects.includes(effect.kind)) {
            bad.push(`${item.key}: эффект реакции ${effect.kind}`);
          }
        }
        if (reaction.chargeCost !== undefined && !(Number.isInteger(reaction.chargeCost) && reaction.chargeCost >= 0)) {
          bad.push(`${item.key}: стоимость реакции`);
        }
      }
      for (const [ability, entry] of Object.entries(item.mechanics.abilityBonus ?? {})) {
        if (!['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(ability)) {
          bad.push(`${item.key}: abilityBonus ${ability}`);
        }
        if (!(entry.value > 0) || (entry.max !== undefined && !(entry.max > 0))) {
          bad.push(`${item.key}: abilityBonus ${ability} значение`);
        }
      }
      for (const action of item.activeActions ?? []) {
        if (!action.id) bad.push(`${item.key}: действие без id`);
        if (!['action', 'bonus', 'free'].includes(action.cost)) bad.push(`${item.key}: стоимость ${action.cost}`);
        if (action.charges && !action.charges.every((n) => n > 0)) bad.push(`${item.key}: заряды`);
        if (action.use && !useIds.has(action.use)) bad.push(`${item.key}: использование действия ${action.use}`);
        if (action.use && action.charges?.length) bad.push(`${item.key}: действие ${action.id} — и заряды, и использование`);
        if (action.baseCharges !== undefined) {
          if (!(action.baseCharges > 0) || !action.charges?.includes(action.baseCharges)) {
            bad.push(`${item.key}: базовая стоимость зарядов`);
          }
        }
        if (action.area && (!AREA_SHAPES.has(action.area.shape) || !(action.area.size > 0))) {
          bad.push(`${item.key}: область действия`);
        }
        const kinds = [
          action.spellKey,
          action.applyEffect,
          action.endAction,
          action.automation,
          action.utility,
          action.byDesign,
          action.summon,
          action.revertSummon,
        ].filter(Boolean).length;
        if (kinds !== 1) bad.push(`${item.key}: действие ${action.id} должно иметь одну механику`);
        if (action.utility !== undefined && action.utility !== 'restoreSpellSlot') {
          bad.push(`${item.key}: служебное действие ${action.utility}`);
        }
        if (action.byDesign !== undefined && action.byDesign !== true) {
          bad.push(`${item.key}: byDesign действия ${action.id}`);
        }
        if (action.summon) {
          if (!action.summon.creature) bad.push(`${item.key}: существо призыва предмета`);
          if (action.summon.rangeFeet !== undefined && !(action.summon.rangeFeet > 0)) {
            bad.push(`${item.key}: дальность призыва предмета`);
          }
          if (action.summon.cooldownRounds !== undefined && !(action.summon.cooldownRounds > 0)) {
            bad.push(`${item.key}: кулдаун призыва предмета`);
          }
        }
        if (
          action.revertSummon &&
          !(item.activeActions ?? []).some((other) => other.id === action.revertSummon && other.summon)
        ) {
          bad.push(`${item.key}: revertSummon ${action.revertSummon}`);
        }
        if (action.applyEffect) {
          const effect = action.applyEffect;
          for (const mod of effect.modifiers ?? []) {
            if (!targets.has(mod.target)) bad.push(`${item.key}: цель ${mod.target}`);
            if (!modes.has(mod.mode)) bad.push(`${item.key}: режим ${mod.mode}`);
          }
          for (const condition of effect.conditions ?? []) {
            if (!CONDITION_KEYS.includes(condition as (typeof CONDITION_KEYS)[number])) {
              bad.push(`${item.key}: состояние эффекта ${condition}`);
            }
          }
          for (const condition of effect.endsOnConditions ?? []) {
            if (!CONDITION_KEYS.includes(condition as (typeof CONDITION_KEYS)[number])) {
              bad.push(`${item.key}: обрыв эффекта по состоянию ${condition}`);
            }
          }
          if (effect.freesHand !== undefined && effect.freesHand !== true) {
            bad.push(`${item.key}: freesHand`);
          }
          if (effect.duration?.type === 'rounds' && !((effect.duration.rounds ?? 0) > 0)) {
            bad.push(`${item.key}: длительность эффекта действия`);
          }
        }
        if (
          action.endAction &&
          !(item.activeActions ?? []).some((other) => other.id === action.endAction && other.applyEffect)
        ) {
          bad.push(`${item.key}: endAction ${action.endAction}`);
        }
        if (action.automation) {
          const auto = action.automation;
          if (!auto.resolution) bad.push(`${item.key}: автоматизация без resolution`);
          const tgt = auto.targeting;
          if (!tgt || !['creature', 'self', 'area'].includes(tgt.kind)) {
            bad.push(`${item.key}: автоматизация — цель`);
          } else if (tgt.kind !== 'self' && !((tgt.range ?? 0) > 0)) {
            bad.push(`${item.key}: автоматизация — дальность`);
          }
          if (tgt?.kind === 'area' && (!tgt.area || !AREA_SHAPES.has(tgt.area.shape) || !(tgt.area.size > 0))) {
            bad.push(`${item.key}: автоматизация — область`);
          }
          if (auto.attackAbility !== undefined && !ABILITIES.has(auto.attackAbility)) {
            bad.push(`${item.key}: характеристика атаки предмета ${auto.attackAbility}`);
          }
          if (auto.save && !ABILITIES.has(auto.save.ability)) bad.push(`${item.key}: спас автоматизации`);
          if (auto.autoTargets && !(auto.autoTargets.feet > 0)) bad.push(`${item.key}: autoTargets`);
          for (const effect of auto.effects ?? []) {
            for (const condition of effect.conditions ?? []) {
              if (!CONDITION_KEYS.includes(condition as (typeof CONDITION_KEYS)[number])) {
                bad.push(`${item.key}: состояние автоматизации ${condition}`);
              }
            }
            if (effect.duration?.type === 'untilSave') {
              if (!effect.duration.ability || !ABILITIES.has(effect.duration.ability)) {
                bad.push(`${item.key}: спас длительности автоматизации`);
              }
            }
            if (effect.duration?.type === 'rounds' && !((effect.duration.rounds ?? 0) > 0)) {
              bad.push(`${item.key}: длительность эффекта автоматизации`);
            }
          }
          if (auto.damagePerCharge && !auto.damage?.dice) bad.push(`${item.key}: damagePerCharge без урона`);
          if (auto.forceFeetPerCharge && !auto.force?.feet) bad.push(`${item.key}: forceFeetPerCharge без толчка`);
          if (auto.force && !(auto.force.feet > 0)) bad.push(`${item.key}: толчок автоматизации`);
          for (const type of auto.damage?.types ?? []) {
            if (!DAMAGE_KEYS.has(type)) bad.push(`${item.key}: тип урона автоматизации ${type}`);
          }
        }
      }
      if (
        (item.activeActions ?? []).some((action) => (action.charges?.length ?? 0) > 0) &&
        (item.charges ?? 0) <= 0
      ) {
        bad.push(`${item.key}: нет запаса зарядов`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('features.json: контракт записей', () => {
    const data = featuresRaw as unknown as {
      count: number;
      features: { key: string; name: string; className: string; subclass?: string; level: number; source: string; description: string }[];
    };
    expect(data.features.length).toBe(data.count);
    const bad: string[] = [];
    for (const f of data.features) {
      const [scope, name] = f.key.split(':');
      if (!scope || !name || !/^[a-z]+(\.[a-zA-Z]+)?$/.test(scope)) bad.push(`${f.key}: формат ключа`);
      if (!(f.className in CLASSES)) bad.push(`${f.key}: класс ${f.className}`);
      if (!Number.isInteger(f.level) || f.level < 1 || f.level > 20) bad.push(`${f.key}: уровень ${f.level}`);
      if (!SOURCES.has(f.source)) bad.push(`${f.key}: источник ${f.source}`);
      if (!f.description) bad.push(`${f.key}: описание`);
    }
    expect(bad).toEqual([]);
  });

  it('spells.json: контракт записей', () => {
    const bad: string[] = [];
    for (const s of SPELLS) {
      if (!s.key.startsWith(`${s.source}:`)) bad.push(`${s.key}: формат ключа`);
      if (!SOURCES.has(s.source)) bad.push(`${s.key}: источник ${s.source}`);
      if (!Number.isInteger(s.level) || s.level < 0 || s.level > 6) bad.push(`${s.key}: круг ${s.level}`);
      if (!SCHOOLS.has(s.school)) bad.push(`${s.key}: школа ${s.school}`);
      for (const die of s.damage?.dice ?? []) {
        if (!/^(?:\d*d\d+|\d+)(?:\s*[+;]\s*(?:\d*d\d+|\d+))*$/i.test(die)) bad.push(`${s.key}: кость ${die}`);
      }
      for (const type of s.damage?.types ?? []) {
        if (!type) bad.push(`${s.key}: пустой тип урона`);
      }
      // Части урона (кость+тип+роль): кости валидны, типы из каталога, роли известны.
      for (const part of s.damage?.parts ?? []) {
        try {
          parseDiceExpression(part.dice);
        } catch {
          bad.push(`${s.key}: часть ${part.dice}`);
        }
        if (!part.types.length || part.types.some((t) => !DAMAGE_KEYS.has(t))) {
          bad.push(`${s.key}: типы части ${JSON.stringify(part.types)}`);
        }
        if (!PART_ROLES.has(part.role)) bad.push(`${s.key}: роль части ${part.role}`);
      }
      for (const ability of s.save ?? []) {
        if (!ABILITIES.has(ability)) bad.push(`${s.key}: спасбросок ${ability}`);
      }
      if (s.spellAttack && s.spellAttack !== 'melee' && s.spellAttack !== 'ranged') {
        bad.push(`${s.key}: spellAttack ${s.spellAttack}`);
      }
      if (s.areaSpec && (!AREA_SHAPES.has(s.areaSpec.shape) || !(s.areaSpec.size > 0))) {
        bad.push(`${s.key}: areaSpec ${JSON.stringify(s.areaSpec)}`);
      }
      for (const condition of s.conditions ?? []) {
        if (!CONDITION_KEYS.includes(condition)) bad.push(`${s.key}: состояние ${condition}`);
      }
      for (const className of s.classes) {
        if (!(className in CLASSES)) bad.push(`${s.key}: класс ${className}`);
      }
      if (!s.description.length || s.description.some((p) => !p)) bad.push(`${s.key}: описание`);
      // Лицензия: текст правил `higherLevel` — только у SRD; галка `srd` для фильтра.
      if (!s.srd && s.higherLevel) bad.push(`${s.key}: не-SRD хранит higherLevel`);
      if (s.upcast && s.upcast.above === undefined && !s.upcast.tiers?.length) {
        bad.push(`${s.key}: upcast без above/tiers`);
      }
      for (const tier of s.cantrip ?? []) {
        const okDice = typeof tier.dice === 'string' && /^\d*d\d+$/i.test(tier.dice);
        const okCount = Number.isInteger(tier.count) && (tier.count ?? 0) > 1;
        if (!Number.isInteger(tier.level) || (!okDice && !okCount)) {
          bad.push(`${s.key}: cantrip ${JSON.stringify(tier)}`);
        }
      }
    }
    expect(bad).toEqual([]);
    expect(new Set(SPELLS.map((s) => s.key)).size).toBe(SPELLS.length);
    expect(new Set(SPELLS.map((s) => s.name)).size).toBe(SPELLS.length);
  });

  it('catalog.json: канонические записи (meta + automation) из spells.json', () => {
    const data = catalogRaw as unknown as { attribution: string; count: number; spells: SpellDef[] };
    expect(data.attribution).toContain('SRD 5.2');
    expect(data.count).toBe(data.spells.length);
    expect(data.count).toBe(SPELLS.length);
    const meta = new Map(SPELLS.map((s) => [s.key, s]));
    const bestiary = bestiaryRaw as unknown as { entries: BestiaryEntry[] };
    const byBestiaryKey = new Map(bestiary.entries.map((e) => [e.key, e]));
    const bad: string[] = [];
    for (const record of data.spells) {
      const source = meta.get(record.key);
      if (!source) {
        bad.push(`${record.key}: нет в spells.json`);
        continue;
      }
      if (record.name !== source.name) bad.push(`${record.key}: имя ${record.name}`);
      if (!record.automation) bad.push(`${record.key}: нет automation`);
      if (record.automation && record.automation.primary === 'manual' && record.automation.effects?.length) {
        bad.push(`${record.key}: manual с эффектами`);
      }
      // Срез 5b: существо призыва — ключ бестиария, профиль скейла перенесён в запись.
      const summon = record.automation?.summon;
      if (summon?.creature) {
        const entry = byBestiaryKey.get(summon.creature);
        if (!entry) bad.push(`${record.key}: существо ${summon.creature} не в бестиарии`);
        if (entry?.summon && !summon.profile) bad.push(`${record.key}: профиль ${summon.creature} не перенесён`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('каталоги кода ссылаются на существующие заклинания', () => {
    const keys = new Set(SPELLS.map((s) => s.key));
    const catalogKeys = [
      ...Object.keys(AUTOMATION_SPECS),
      ...Object.keys(REACTION_SPELL_TRIGGERS),
      ...Object.keys(ABSORB_SPELL_TYPES),
    ];
    expect(catalogKeys.filter((key) => !keys.has(key))).toEqual([]);

    const badCatalog: string[] = [];
    for (const [key, spec] of Object.entries(AUTOMATION_SPECS)) {
      if (spec.key !== key) badCatalog.push(`${key}: ключ spec ${spec.key}`);
      if (!spec.name) badCatalog.push(`${key}: пустое имя`);
      const manual = spec.manual;
      if (manual && spec.primary !== 'manual') badCatalog.push(`${key}: manual-блок не с primary manual`);
      if (manual?.chip && !manual.byDesign) badCatalog.push(`${key}: chip без byDesign`);
      if (manual?.chip && !CONDITION_KEYS.includes(manual.chip)) {
        badCatalog.push(`${key}: chip ${manual.chip}`);
      }
      if (manual?.chipActions?.length && !manual.chip) badCatalog.push(`${key}: chipActions без chip`);
      if (spec.primary === 'manual' && (spec.damage || spec.effects?.length || spec.zone)) {
        badCatalog.push(`${key}: manual с механикой`);
      }
    }
    expect(badCatalog).toEqual([]);

    const bad: string[] = [];
    const checkGrants = (label: string, list: { key: string; level: number }[]) => {
      for (const grant of list) {
        if (!keys.has(grant.key)) bad.push(`${label}: нет заклинания ${grant.key}`);
        if (!Number.isInteger(grant.level) || grant.level < 0 || grant.level > 6) {
          bad.push(`${label}: круг ${grant.level}`);
        }
      }
      const seen = new Set<string>();
      for (const grant of list) {
        if (seen.has(grant.key)) bad.push(`${label}: дубль ${grant.key}`);
        seen.add(grant.key);
      }
    };
    for (const [className, list] of Object.entries(GRANTS.classes)) checkGrants(className, list);
    for (const [subclass, data] of Object.entries(GRANTS.subclasses)) {
      if (!subclass.includes('.')) bad.push(`${subclass}: формат ключа подкласса`);
      checkGrants(`${subclass}.granted`, data.granted);
      checkGrants(`${subclass}.pool`, data.pool);
    }
    expect(bad).toEqual([]);
  });

  it('условия спеков: валидные ключи каталога состояний', () => {
    const bad: string[] = [];
    for (const [key, spec] of Object.entries(AUTOMATION_SPECS)) {
      for (const effect of spec.effects ?? []) {
        for (const entry of effect.conditions ?? []) {
          const value = entry && typeof entry === 'object' && 'if' in entry ? entry.then : entry;
          if (typeof value !== 'string') continue;
          if (!(CONDITION_KEYS as readonly string[]).includes(value)) bad.push(`${key}: ${value}`);
        }
        const escalate = effect.escalate?.condition;
        if (typeof escalate === 'string' && !(CONDITION_KEYS as readonly string[]).includes(escalate)) {
          bad.push(`${key}: escalate ${escalate}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('spellcasting.json: контракт классов', () => {
    const bad: string[] = [];
    for (const [className, info] of Object.entries(CASTING)) {
      if (!(className in CLASSES)) bad.push(`${className}: неизвестный класс`);
      if (info.ability !== null && !ABILITIES.has(info.ability)) bad.push(`${className}: характеристика ${info.ability}`);
      const tables: [string, number[] | null][] = [
        ['cantrips', info.cantrips],
        ['prepared', info.prepared],
      ];
      for (const [name, table] of tables) {
        if (table === null) continue;
        if (table.length !== 20) bad.push(`${className}.${name}: длина ${table.length}`);
        for (let i = 1; i < table.length; i++) {
          if (table[i]! < table[i - 1]!) bad.push(`${className}.${name}: убывает на уровне ${i + 1}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('bestiary.json: контракт записей', () => {
    const data = bestiaryRaw as unknown as { count: number; entries: BestiaryEntry[] };
    expect(data.entries.length).toBe(data.count);
    expect(data.count).toBeGreaterThanOrEqual(330);
    const bad: string[] = [];
    const seen = new Set<string>();
    const sources = new Set(['XMM', 'XPHB']);
    for (const entry of data.entries) {
      const key = entry.key;
      if (!sources.has(entry.source)) bad.push(`${key}: источник`);
      if (seen.has(key)) bad.push(`${key}: дубль`);
      seen.add(key);
      if (!entry.name || !entry.type || !entry.cr) bad.push(`${key}: мета`);
      if (!(entry.ac > 0 && entry.ac <= 30)) bad.push(`${key}: AC ${entry.ac}`);
      if (!(entry.hpAverage > 0 && entry.hpAverage <= 1000)) bad.push(`${key}: HP ${entry.hpAverage}`);
      if (!(entry.cells >= 1 && entry.cells <= 4)) bad.push(`${key}: клетки ${entry.cells}`);
      if (!(entry.speed > 0 && entry.speed <= 200)) bad.push(`${key}: скорость ${entry.speed}`);
      for (const attack of entry.attacks) {
        if (!attack.name || !attack.hit || !attack.damage) bad.push(`${key}: атака ${attack.name}`);
      }
      for (const list of [entry.immunities, entry.resistances, entry.vulnerabilities]) {
        for (const damageType of list) {
          if (!DAMAGE_KEYS.has(damageType)) bad.push(`${key}: защита ${damageType}`);
        }
      }
      for (const conditionKey of entry.conditionImmunities) {
        if (!CONDITION_KEYS.includes(conditionKey)) bad.push(`${key}: иммунитет к состоянию ${conditionKey}`);
      }
      const ids = new Set(entry.actions.map((a) => a.id));
      if (ids.size !== entry.actions.length) bad.push(`${key}: id действий`);
      for (const action of entry.actions) {
        if (!action.id.startsWith(`${entry.source.toLowerCase()}:`) || action.source !== 'monster') {
          bad.push(`${key}: действие ${action.id}`);
        }
        if (action.ability?.save && !(action.ability.dc && action.ability.dc >= 1)) bad.push(`${key}: СЛ ${action.name}`);
        if (action.ability?.attack && !action.ability.attack.rangeType) bad.push(`${key}: атака способности`);
      }
    }
    expect(bad).toEqual([]);
    // Срез 5b: особые формы Pact of the Chain помечены в данных (рантайм читает флаг).
    const pact = data.entries.filter((e) => e.pactOfChain).map((e) => e.key).sort();
    expect(pact).toEqual(
      [
        'XMM:Imp',
        'XMM:Pseudodragon',
        'XMM:Quasit',
        'XMM:Skeleton',
        'XMM:Sphinx of Wonder',
        'XMM:Sprite',
        'XMM:Venomous Snake',
      ].sort()
    );
    // Профиль скейла есть только у шаблонов призыва (XPHB) — не у обычных монстров.
    expect(data.entries.filter((e) => e.summon && !e.key.startsWith('XPHB:'))).toEqual([]);
  });

  it('парсеры проходят весь снимок без сбоев', () => {    const bad: string[] = [];
    for (const s of SPELLS) {
      const baseCast = Math.max(1, s.level);
      if (s.damage?.dice?.length && !spellDamageExpression(s, baseCast, 1)) {
        bad.push(`${s.key}: нет базового выражения урона`);
      }
      for (const characterLvl of [1, 5, 11, 17]) {
        const expression = spellDamageExpression(s, baseCast, characterLvl);
        if (expression !== null && !expression.trim()) bad.push(`${s.key}: пустое выражение (ур. ${characterLvl})`);
        const count = spellAttackCount(s, baseCast, characterLvl);
        if (!Number.isInteger(count) || count < 1 || count > 10) {
          bad.push(`${s.key}: атак ${count} (ур. ${characterLvl})`);
        }
      }
      if (s.level < 6) {
        const upcast = spellDamageExpression(s, s.level + 1, 20);
        if (upcast !== null && !upcast.trim()) bad.push(`${s.key}: пустой апкаст`);
      }
    }
    expect(bad).toEqual([]);
  });
});
