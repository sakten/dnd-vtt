import type { ReactionTriggerKind } from '../domain/actions';
import type { AbilityKey } from '../domain/core';
import type { RaceSelection } from '../domain/race';
import type { ClassLevel } from '../domain/sheet';

/**
 * Триггеры реакционных заклинаний (R1/R2). Ключ — ключ заклинания,
 * значение — момент, когда его можно предложить.
 */
export const REACTION_SPELL_TRIGGERS: Record<string, ReactionTriggerKind> = {
  'XPHB:Shield': 'attackHit',
  'XGE:Absorb Elements': 'attackHit',
  'XPHB:Hellish Rebuke': 'damage',
  'XPHB:Counterspell': 'spellCast',
};

export function reactionSpellTrigger(key: string): ReactionTriggerKind | undefined {
  return REACTION_SPELL_TRIGGERS[key];
}

/** Параметры Counterspell (R1/R2): ключ, круг, дистанция срабатывания. */
export const COUNTERSPELL = { key: 'XPHB:Counterspell', level: 3, rangeFeet: 60 } as const;

/** Типы урона Absorb Elements (при получении — сопротивление до следующего хода). */
export const ABSORB_ELEMENTS_TYPES = ['acid', 'cold', 'fire', 'lightning', 'thunder'];

/** Реакции-поглощения: ключ заклинания → типы урона, дающие сопротивление. */
export const ABSORB_SPELL_TYPES: Record<string, string[]> = {
  'XGE:Absorb Elements': ABSORB_ELEMENTS_TYPES,
};

export function absorbTypesOf(spellKey: string): string[] {
  return ABSORB_SPELL_TYPES[spellKey] ?? [];
}

/**
 * Реакционные черты классов/подклассов (ручной каталог). Эффекты автоматизируются
 * на сервере по `kind`: halveDamage — половина урона атаки, acBonus — кость в AC,
 * reduceDamage — снижение урона на кости (себе или союзнику), acBonusAlly — кость в AC союзнику.
 * `targets` обязателен для reduceDamage: 'self' — только когда бьют носителя
 * (Отражение атак, Парирование), 'creature' — защита существа на дистанции (Щит духов).
 */
export interface ReactionFeatureDef {
  id: string;
  name: string;
  className?: string;
  subclass?: string;
  /** Реакция вида и выбранный вариант наследия. */
  raceKey?: string;
  raceChoice?: { id: string; key: string };
  levelReq: number;
  trigger: ReactionTriggerKind;
  kind:
    | 'halveDamage'
    | 'acBonus'
    | 'disadvantage'
    | 'counterAttack'
    | 'damageBack'
    | 'reduceDamage'
    | 'acBonusAlly'
    | 'rollBonus'
    | 'rollPenalty'
    | 'damagePenalty';
  resourceKey?: string;
  resourceAmount?: number;
  /** Манёвр боевого мастера: доступна только при выбранном приёме (`choices`, kind 'maneuver'). */
  requiresManeuver?: string;
  /** Максимальная дистанция до защищаемого союзника, футы. */
  rangeFeet?: number;
  /** Кого защищает черта (reduceDamage): себя или существо в пределах `rangeFeet`. */
  targets?: 'self' | 'creature';
  /** Только ближние атаки (Парирование/Ответный удар). */
  meleeOnly?: boolean;
  /** Типы урона, на которые срабатывает реакция (Отражение атак). */
  damageTypes?: string[];
  /** Только враждебный источник (Режущие слова). */
  hostileSource?: boolean;
  /** Тип урона ответной реакции (Гром бури: thunder). */
  damageType?: string;
  /** Готовый бонус к броску атаки (Направленный удар: +10). */
  amount?: number;
  /** Кости эффекта (reduceDamage/acBonusAlly). */
  dice?: string;
  /** Кость по уровню класса (Режущие слова: бардовская; Точный удар: превосходства). */
  diceFrom?: 'bard' | 'superiority';
  /** Бонус только себе и без траты реакции (Точный удар боевого мастера). */
  selfOnly?: boolean;
  /** Плюс модификатор способности к снижению (Отражение атак, +Ловкость). */
  abilityBonus?: AbilityKey;
  /** Плюс наибольший из модификаторов перечисленных способностей (Парирование: Сила или Ловкость). */
  abilityChoice?: AbilityKey[];
  /** Плюс уровень класса к снижению (Отражение атак, +уровень монаха). */
  levelBonusClass?: string;
  /** Полное снижение урона даёт окно перенаправления (Отражение атак). */
  redirect?: { save: AbilityKey; meleeRangeFeet: number; rangedRangeFeet: number; martialArtsDice: number };
}

const REACTION_FEATURES: ReactionFeatureDef[] = [
  {
    id: 'cleric.light:wardingFlare',
    name: 'Ослепляющая вспышка',
    className: 'cleric',
    subclass: 'light',
    levelReq: 1,
    trigger: 'attackRoll',
    kind: 'disadvantage',
    resourceKey: 'cleric.light:wardingFlare',
    resourceAmount: 1,
  },
  {
    id: 'rogue:uncannyDodge',
    name: 'Невероятное уклонение',
    className: 'rogue',
    levelReq: 5,
    trigger: 'attackHit',
    kind: 'halveDamage',
  },
  {
    id: 'fighter.battleMaster:parry',
    name: 'Парирование',
    className: 'fighter',
    subclass: 'battleMaster',
    levelReq: 3,
    trigger: 'attackHit',
    kind: 'reduceDamage',
    targets: 'self',
    resourceKey: 'fighter.battleMaster:superiorityDice',
    resourceAmount: 1,
    requiresManeuver: 'XPHB:Parry',
    meleeOnly: true,
    diceFrom: 'superiority',
    abilityChoice: ['str', 'dex'],
  },
  {
    id: 'fighter.battleMaster:riposte',
    name: 'Ответный удар',
    className: 'fighter',
    subclass: 'battleMaster',
    levelReq: 3,
    trigger: 'attackMiss',
    kind: 'counterAttack',
    resourceKey: 'fighter.battleMaster:superiorityDice',
    resourceAmount: 1,
    requiresManeuver: 'XPHB:Riposte',
    meleeOnly: true,
  },
  {
    id: 'fighter.battleMaster:precisionAttack',
    name: 'Точный удар',
    className: 'fighter',
    subclass: 'battleMaster',
    levelReq: 3,
    trigger: 'attackMiss',
    kind: 'rollBonus',
    resourceKey: 'fighter.battleMaster:superiorityDice',
    resourceAmount: 1,
    requiresManeuver: 'XPHB:Precision Attack',
    selfOnly: true,
    diceFrom: 'superiority',
  },
  {
    id: 'barbarian.ancestralGuardian:spiritShield',
    name: 'Щит духов',
    className: 'barbarian',
    subclass: 'ancestralGuardian',
    levelReq: 6,
    trigger: 'attackHit',
    kind: 'reduceDamage',
    targets: 'creature',
    rangeFeet: 30,
    dice: '2d6',
  },
  {
    id: 'fighter.cavalier:wardingManeuver',
    name: 'Защитный манёвр',
    className: 'fighter',
    subclass: 'cavalier',
    levelReq: 7,
    trigger: 'attackHit',
    kind: 'acBonusAlly',
    rangeFeet: 5,
    dice: '1d8',
    resourceKey: 'fighter.cavalier:wardingManeuver',
    resourceAmount: 1,
  },
  {
    id: 'monk:deflectAttacks',
    name: 'Отражение атак',
    className: 'monk',
    levelReq: 3,
    trigger: 'attackHit',
    kind: 'reduceDamage',
    targets: 'self',
    damageTypes: ['bludgeoning', 'piercing', 'slashing'],
    dice: '1d10',
    abilityBonus: 'dex',
    levelBonusClass: 'monk',
    redirect: { save: 'dex', meleeRangeFeet: 5, rangedRangeFeet: 60, martialArtsDice: 2 },
  },
  {
    id: 'cleric.war:guidedStrike',
    name: 'Направленный удар',
    className: 'cleric',
    subclass: 'war',
    levelReq: 3,
    trigger: 'attackMiss',
    kind: 'rollBonus',
    amount: 10,
    resourceKey: 'cleric:channelDivinity',
    resourceAmount: 1,
    rangeFeet: 30,
  },
  {
    id: 'barbarian.berserker:retaliation',
    name: 'Возмездие',
    className: 'barbarian',
    subclass: 'berserker',
    levelReq: 10,
    trigger: 'damage',
    kind: 'counterAttack',
    rangeFeet: 5,
  },
  {
    id: 'bard.lore:cuttingWords',
    name: 'Режущие слова',
    className: 'bard',
    subclass: 'lore',
    levelReq: 3,
    trigger: 'attackHit',
    kind: 'rollPenalty',
    diceFrom: 'bard',
    resourceKey: 'bard:bardicInspiration',
    resourceAmount: 1,
    rangeFeet: 60,
    hostileSource: true,
  },
  {
    id: 'bard.lore:cuttingWords:damage',
    name: 'Режущие слова (урон)',
    className: 'bard',
    subclass: 'lore',
    levelReq: 3,
    trigger: 'attackHit',
    kind: 'damagePenalty',
    diceFrom: 'bard',
    resourceKey: 'bard:bardicInspiration',
    resourceAmount: 1,
    rangeFeet: 60,
    hostileSource: true,
  },
  {
    id: 'race:XPHB:Goliath:giantAncestry:storm',
    name: 'Гром бури',
    raceKey: 'XPHB:Goliath',
    raceChoice: { id: 'giant', key: 'storm' },
    levelReq: 1,
    trigger: 'damage',
    kind: 'damageBack',
    dice: '1d8',
    damageType: 'thunder',
    rangeFeet: 60,
    resourceKey: 'race:XPHB:Goliath:giantAncestry',
    resourceAmount: 1,
  },
  {
    id: 'race:XPHB:Goliath:giantAncestry:stone',
    name: 'Стойкость камня',
    raceKey: 'XPHB:Goliath',
    raceChoice: { id: 'giant', key: 'stone' },
    levelReq: 1,
    trigger: 'attackHit',
    kind: 'reduceDamage',
    targets: 'self',
    dice: '1d12',
    abilityBonus: 'con',
    resourceKey: 'race:XPHB:Goliath:giantAncestry',
    resourceAmount: 1,
  },
];

/** Кость превосходства боевого мастера по уровню воина. */
export function superiorityDie(level: number): number {
  if (level >= 18) return 12;
  if (level >= 10) return 10;
  return 8;
}

/** Реакционные черты, доступные персонажу по классам/подклассам, виду и уровню. */
export function reactionFeatures(classes: ClassLevel[], race?: RaceSelection): ReactionFeatureDef[] {
  const out: ReactionFeatureDef[] = [];
  const total = classes.reduce((sum, entry) => sum + entry.level, 0);
  for (const def of REACTION_FEATURES) {
    if (def.raceKey) {
      if (race?.key !== def.raceKey) continue;
      if (def.raceChoice && race.choices?.[def.raceChoice.id] !== def.raceChoice.key) continue;
      if (total < def.levelReq) continue;
      out.push(def);
      continue;
    }
    if (!def.className) continue;
    const entry = classes.find((c) => c.className === def.className);
    if (!entry) continue;
    if (def.subclass && entry.subclass !== def.subclass) continue;
    if (entry.level < def.levelReq) continue;
    out.push(def);
  }
  return out;
}

