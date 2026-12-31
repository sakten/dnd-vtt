import type { AbilityKey } from '../domain/core';
import type { FlexCastMode } from '../domain/actions';
import { permanentEffect, type AutomationEffect } from '../domain/automation';
import type { FeatureChoice } from '../domain/feature';
import type { CharacterSheet, ClassLevel } from '../domain/sheet';
import raw from '../data/feats.json';
import { clampLevel, proficiencyBonus } from './classes';
import { primarySpellcastingAbility } from './spellLimits';
import type { Spell } from './spells';

/**
 * Каталог фитов PHB'24 (`npm run feats`) и ручной слой их механик (R8.8, выборы).
 * `featChoiceEffects` отдаёт пассивные эффекты выбранных фитов — их синкает сервер
 * скрытыми эффектами (как пассивные черты классов).
 */

export type FeatCategory = 'origin' | 'general' | 'fightingStyle';

export interface FeatDef {
  key: string;
  name: string;
  category: FeatCategory;
  levelReq?: number;
  prereq?: string;
  repeatable?: boolean;
  abilityChoose?: AbilityKey[];
  spellLists?: { name: string; className: string }[];
  description: string;
}

export const FEATS: FeatDef[] = (raw as unknown as { feats: FeatDef[] }).feats;

export function featByKey(key: string): FeatDef | undefined {
  return FEATS.find((feat) => feat.key === key);
}

/** Flex Caster (VSS:PP2): Upcast/Downcast при касте. */
export const FLEX_CASTER_KEY = 'VSS:PP2:flexCaster';

/** Проклинатель Шэдоумура (VSS:PP2): всегда подготовленный Hex и урон проклятия. */
export const SHADOWMOOR_HEXER_KEY = 'VSS:PP2:shadowmoorHexer';

export function hasShadowmoorHexer(choices?: readonly FeatureChoice[]): boolean {
  return (choices ?? []).some((choice) => choice.kind === 'feat' && choice.key === SHADOWMOOR_HEXER_KEY);
}

/** Набор каст-опций Flex Caster у выбранных фитов персонажа. */
function flexCastsOf(choices: readonly FeatureChoice[] | undefined): NonNullable<FeatKit['flexCast']>[] {
  const out: NonNullable<FeatKit['flexCast']>[] = [];
  for (const choice of choices ?? []) {
    if (choice.kind !== 'feat') continue;
    const flex = FEAT_KITS[choice.key]?.flexCast;
    if (flex) out.push(flex);
  }
  return out;
}

export function hasFlexCaster(choices?: readonly FeatureChoice[]): boolean {
  return flexCastsOf(choices).length > 0;
}

/** Upcast доступен заклинаниям со структурным апкаст-скейлом (через kit фита). */
export function spellHasFlexUpcast(choices: readonly FeatureChoice[] | undefined, spell: Pick<Spell, 'upcast'>): boolean {
  return flexCastsOf(choices).some((flex) => flex.upcast(spell));
}

/**
 * Круг, на котором резолвится заклинание с учётом Flex Caster.
 * Twinned добавляет свой +1 отдельно (с общим потолком 9).
 */
export function flexEffectiveLevel(
  choices: readonly FeatureChoice[] | undefined,
  spellLevel: number,
  selectedLevel: number,
  flex?: FlexCastMode
): number {
  return flexCastsOf(choices)[0]?.effectiveLevel(spellLevel, selectedLevel, flex) ?? selectedLevel;
}

export function featsByCategory(category: FeatCategory): FeatDef[] {
  return FEATS.filter((feat) => feat.category === category);
}

/** Пассивная механика фита-выбора: имя для чипа и постоянные эффекты. */
export interface ChoiceFeature {
  key: string;
  name: string;
  effects: AutomationEffect[];
}

function totalLevel(classes: ClassLevel[]): number {
  return classes.reduce((acc, entry) => acc + clampLevel(entry.level), 0) || 1;
}

/** Префикс псевдокласса заклинаний фита: `feat:XPHB:magicInitiate`. */
export const FEAT_CAST_PREFIX = 'feat:';

export interface FeatSpellGrant {
  key: string;
  className: string;
  level: number;
}

/**
 * Механика фита одним пакетом: выдачи заклинаний, бесплатный каст,
 * пассивные эффекты и способность заклинаний. Ключ фита остаётся только здесь,
 * а `resources`/`spellCast`/`featSpellGrants` переиспользуют этот реестр.
 */
export interface FeatKit {
  passiveEffects?: (classes: ClassLevel[]) => ChoiceFeature[];
  spellGrants?: (choice: FeatureChoice) => FeatSpellGrant[];
  freeCast?: (choice: FeatureChoice) => boolean;
  spellAbility?: (sheet: CharacterSheet, choice: FeatureChoice) => AbilityKey | undefined;
  /** Flex Caster: Upcast/Downcast при касте. */
  flexCast?: {
    /** Доступен ли Upcast этому заклинанию. */
    upcast: (spell: Pick<Spell, 'upcast'>) => boolean;
    /** Эффективный круг резолва (не круг оплачиваемой ячейки). */
    effectiveLevel: (spellLevel: number, selectedLevel: number, flex?: FlexCastMode) => number;
  };
}

const FEAT_KITS: Record<string, FeatKit> = {
  // Стойкий: +2 хитов за каждый уровень персонажа.
  'XPHB:tough': {
    passiveEffects: (classes) => [
      {
        key: 'XPHB:tough',
        name: 'Стойкий',
        effects: [permanentEffect('Стойкий', [{ target: 'maxHp', mode: 'add', value: 2 * totalLevel(classes) }])],
      },
    ],
  },
  // Бдительный: +бонус владения к инициативе.
  'XPHB:alert': {
    passiveEffects: (classes) => [
      {
        key: 'XPHB:alert',
        name: 'Бдительный',
        effects: [
          permanentEffect('Бдительный', [
            { target: 'initiative', mode: 'add', value: proficiencyBonus(totalLevel(classes)) },
          ]),
        ],
      },
    ],
  },
  // Мастер тяжёлых доспехов: в тяжёлом доспехе урон B/P/S от попадания атаки меньше на бонус владения.
  'XPHB:heavyArmorMaster': {
    passiveEffects: (classes) => [
      {
        key: 'XPHB:heavyArmorMaster',
        name: 'Мастер тяжёлых доспехов',
        effects: [
          {
            name: 'Мастер тяжёлых доспехов',
            duration: { type: 'permanent' },
            hidden: true,
            modifiers: [],
            triggers: [
              {
                on: 'damaged',
                reduce: {
                  dice: String(proficiencyBonus(totalLevel(classes))),
                  types: [
                    'bludgeoning',
                    'piercing',
                    'slashing',
                    'magicalBludgeoning',
                    'magicalPiercing',
                    'magicalSlashing',
                  ],
                  attackOnly: true,
                  requiresArmor: 'heavy',
                },
              },
            ],
          },
        ],
      },
    ],
  },
  // Адепт чародейского пламени: урон излучением игнорирует сопротивление (Searing Spellfire).
  'FRHoF:spellfireAdept': {
    passiveEffects: () => [
      {
        key: 'FRHoF:spellfireAdept',
        name: 'Адепт чародейского пламени',
        effects: [
          {
            name: 'Обжигающее пламя заклинаний',
            duration: { type: 'permanent' },
            modifiers: [],
            ignoreResistances: ['radiant'],
          },
        ],
      },
    ],
  },
  // Magic Initiate: два заговора и заклинание 1 круга, бесплатный каст 1/долгий отдых.
  'XPHB:magicInitiate': {
    spellGrants: (choice) => {
      if (!choice.list) return [];
      const className = `${FEAT_CAST_PREFIX}${choice.key}`;
      return [
        ...(choice.spells ?? []).map((key) => ({ key, className, level: 0 })),
        ...(choice.spell ? [{ key: choice.spell, className, level: 1 }] : []),
      ];
    },
    freeCast: (choice) => !!choice.spell,
    spellAbility: (_sheet, choice) => choice.ability ?? 'int',
  },
  // Проклинатель Шэдоумура: Hex всегда подготовлен + пассивная Магия проклятия.
  [SHADOWMOOR_HEXER_KEY]: {
    spellGrants: (choice) => [
      { key: 'XPHB:Hex', className: `${FEAT_CAST_PREFIX}${choice.key}`, level: 1 },
    ],
    freeCast: () => true,
    spellAbility: (sheet) => primarySpellcastingAbility(sheet),
    passiveEffects: () => [
      {
        key: SHADOWMOOR_HEXER_KEY,
        name: 'Проклинатель Шэдоумура',
        effects: [
          {
            name: 'Магия проклятия',
            duration: { type: 'permanent' },
            hidden: true,
            modifiers: [],
            triggers: [
              {
                on: 'hitByAttack',
                damage: {
                  to: 'source',
                  damageType: 'psychic',
                  proficiency: true,
                  oncePerTurn: true,
                  requiresMark: 'XPHB:Hex',
                },
              },
            ],
          },
        ],
      },
    ],
  },
  // Flex Caster не имеет пассивного эффекта — только каст-опции Upcast/Downcast.
  [FLEX_CASTER_KEY]: {
    flexCast: {
      upcast: (spell) => !!spell.upcast,
      effectiveLevel: (spellLevel, selectedLevel, flex) => {
        if (flex === 'downcast') return spellLevel;
        return flex === 'upcast' ? Math.min(9, selectedLevel + 1) : selectedLevel;
      },
    },
  },
};

/** Пассивные эффекты фитов персонажа (Tough, Alert и подобные). */
export function featChoiceEffects(choices: FeatureChoice[] | undefined, classes: ClassLevel[]): ChoiceFeature[] {
  const out: ChoiceFeature[] = [];
  for (const choice of choices ?? []) {
    if (choice.kind !== 'feat') continue;
    const effects = FEAT_KITS[choice.key]?.passiveEffects?.(classes);
    if (effects?.length) out.push(...effects);
  }
  return out;
}

/** Есть ли бесплатный каст у выбора фита (Magic Initiate, Shadowmoor Hexer). */
export function featHasFreeCast(choice: FeatureChoice): boolean {
  return !!FEAT_KITS[choice.key]?.freeCast?.(choice);
}

/** Способность заклинаний фита (Magic Initiate — выбранная, Shadowmoor — основная). */
export function featSpellAbility(sheet: CharacterSheet, choice: FeatureChoice): AbilityKey | undefined {
  return FEAT_KITS[choice.key]?.spellAbility?.(sheet, choice) ?? choice.ability;
}

/** Реализована ли механика фита (иначе в UI показываем «(TODO)»). */
export function featMechanicsImplemented(key: string): boolean {
  return !!FEAT_KITS[key];
}

/** Заклинания, выданные фитами: заговоры (без лимита) и заклинание 1 круга (бесплатно 1/долгий отдых). */
export function featSpellGrants(choices: FeatureChoice[] | undefined): FeatSpellGrant[] {
  const out: FeatSpellGrant[] = [];
  for (const choice of choices ?? []) {
    if (choice.kind !== 'feat') continue;
    const grants = FEAT_KITS[choice.key]?.spellGrants?.(choice);
    if (grants?.length) out.push(...grants);
  }
  return out;
}
