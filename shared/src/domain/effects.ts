import type { GrantedAction, LightSource, WeaponOverride } from './automation';
import type { AttackRangeType, ConditionKey, EffectDuration } from './base';
import type { AbilityKey, Faction } from './core';
import type { ArmorCategory } from './items';
import type { Sense } from './sense';

export type { ConditionKey, EffectDuration } from './base';

/** Направление принудительного движения (Compulsion: бонусное действие мастера). */
export type DirectionKey = 'up' | 'down' | 'left' | 'right';

export interface ConditionInstance {
  key: ConditionKey;
  name: string;
  /** Осталось раундов; null — до снятия/бессрочно. */
  rounds?: number | null;
  /** Уровень истощения (для key='exhaustion'), 1..6. */
  level?: number;
  /** Повторный спасбросок для снятия. */
  save?: { ability: AbilityKey; dc: number; timing: 'start' | 'end' };
  /** Кто наложил состояние. */
  sourceId?: string;
  /** Ключ заклинания-источника (для иконки). */
  sourceKey?: string;
  /** id эффекта, наложившего состояние (снимается вместе с ним). */
  effectId?: string;
}

export type ModifierTarget =
  | 'attack'
  | 'damage'
  | 'ac'
  | 'save'
  | 'check'
  | 'speed'
  | 'initiative'
  | 'maxHp'
  | 'spellDc'
  | 'spellAttack'
  | 'extraActions'
  | 'extraBonusActions'
  /** Бонус к досягаемости ближних атак, футы. */
  | 'reach';

export type ModifierMode =
  | 'add'
  | 'multiply'
  | 'set'
  | 'advantage'
  | 'disadvantage'
  | 'resistance'
  | 'immunity'
  | 'vulnerability';

/** Режимы защиты от урона: только `target: 'damage'`. */
const DEFENSE_MODES = new Set<string>(['resistance', 'immunity', 'vulnerability']);
/** Режимы преимущества/помехи: только броски (атака/спас/проверка). */
const ROLL_MODES = new Set<string>(['advantage', 'disadvantage']);
const ROLL_TARGETS = new Set<string>(['attack', 'save', 'check']);

/** Допустима ли пара «цель × режим» модификатора (одна матрица для формы и валидации). */
export function modifierModeAllowed(target: ModifierTarget | string, mode: ModifierMode | string): boolean {
  if (DEFENSE_MODES.has(mode)) return target === 'damage';
  if (ROLL_MODES.has(mode)) return ROLL_TARGETS.has(target);
  return true;
}

export interface ModifierFilter {
  attackType?: 'melee' | 'ranged';
  ability?: AbilityKey;
  skill?: string;
  damageType?: string;
  rangeType?: AttackRangeType;
  /** Модификатор действует только против конкретного токена (Hex/Hunter's Mark). */
  targetId?: string;
  /**
   * Направление для модификаторов атаки: `self` — свои броски атаки,
   * `against` — атаки по носителю. Без значения — как раньше (обе стороны).
   */
  direction?: 'self' | 'against';
  /** Только атаки НЕ от источника эффекта (Отвлекающий удар: союзники бьют с преимуществом). */
  otherThanSource?: boolean;
  /** Только атаки источника эффекта (Cat's Spring: преимущество следующей атаки кастера). */
  sourceOnly?: boolean;
  /** Только броски атак оружием (не заклинаниями). */
  weapon?: boolean;
  /** Только атаки этим оружием (ключ справочника, `XPHB:Quarterstaff`). */
  weaponKey?: string;
  /** Безоружный удар (Divine Favor/Magic Weapon: `false` — только оружие в руках). */
  unarmed?: boolean;
  /** Спасбросок против набора состояний: совпадение с любым из списка (Protection from Poison, Aura of Purity). */
  conditions?: ConditionKey[];
  /** Только спасброски против заклинаний и магических эффектов (Circle of Power). */
  magical?: boolean;
  /** Только спасброски концентрации (Bladesong: INT к CON только на концентрацию). */
  concentration?: boolean;
  /** Только атаки кэнсэй-оружием основной руки (XGE, Kensei). */
  kenseiWeapon?: boolean;
  /** Тип существа атакующего (Protection from Evil and Good: помеха от шести типов). */
  creatureTypes?: string[];
  /** Тип существа цели (Mace of Smiting: бонус против Construct; Sun Blade: урон по Undead). */
  targetTypes?: string[];
  /** Исключить существ этих типов (Dwarven Thrower: 2d8 по Giant вместо 1d8). */
  excludeTargetTypes?: string[];
  /** Только при критическом попадании (любом). */
  crit?: boolean;
  /** Только при натуральной 20 на d20 (не любой крит). */
  nat20?: boolean;
}

export interface Modifier {
  id: string;
  target: ModifierTarget;
  mode: ModifierMode;
  /** Число, формула ('13+dex') или кость ('1d4'); нужно для add/set/multiply. */
  value?: number | string;
  /** Нижняя граница значения `add` (Пение клинка: +1 к AC даже при Инт ≤ 10). */
  min?: number;
  filter?: ModifierFilter;
}

export interface EffectTurnPayload {
  /** Временные HP в начале хода (Heroism; значение посчитано при касте). */
  tempHp?: number;
  /** Повторный урон (Searing Smite, Ensnaring Strike). */
  damage?: { dice: string; types?: string[] };
}

/** Смена состояния при провале повторного спасброска (Sleep: incapacitated → unconscious). */
export interface EffectEscalation {
  condition: ConditionKey;
  /** Новая длительность после эскалации (по умолчанию — прежняя). */
  duration?: EffectDuration;
}

/** Действие «Выпутаться»: проверка характеристики или спасбросок против СЛ эффекта (Web, Dance). */
export interface EffectEscape {
  /** `check` — проверка характеристики (по умолчанию), `save` — спасбросок. */
  kind?: 'check' | 'save';
  ability: AbilityKey;
  /** Навык (Athletics и т.п.), даёт владение при броске. */
  skill?: string;
  dc: number;
  /** Подпись действия (иначе «Выпутаться»). */
  label?: string;
  /** Ключ иконки действия (`<источник>:<id>`), иначе запасной глиф. */
  iconKey?: string;
}

/**
 * Ограничения экономики/действий от эффектов (Slow, Stinking Cloud).
 * Условия дают базовые запреты (`isIncapacitated`), эффекты — точечные.
 */
export interface Restrictions {
  noActions?: boolean;
  noBonus?: boolean;
  /** `noActions` пришёл от эффекта, а не от состояния (эффекты не обходит даже DM). */
  noActionsFromEffect?: boolean;
  noReactions?: boolean;
  /** Нельзя атаковать по возможности (Shocking Grasp). */
  noOpportunityAttacks?: boolean;
  /** Движение не провоцирует атаки по возможности (Мантия вдохновения). */
  ignoresOpportunityAttacks?: boolean;
  /** Если действие «Атака» — только одна атака за ход (Slow). */
  oneAttackOnly?: boolean;
  /** Действие или бонусное действие, но не оба (Slow). */
  actionOrBonusOnly?: boolean;
  /** Шанс провала заклинания с соматическим компонентом, % (Slow). */
  spellFailureChance?: number;
  /** Нельзя использовать заклинания (Ярость и подобные эффекты). */
  noSpells?: boolean;
}

/** Все события эффектов: turn-слоты и реактивные события. */
export const TRIGGER_EVENTS = [
  'startOfTurn',
  'endOfTurn',
  'targetedByAttack',
  'hitByAttack',
  'damaged',
  'hpReachedZero',
  'healReceived',
  'deathSave',
  'ownAttackRoll',
  'ownSpellCast',
  'ownDamageDealt',
  'willingMove',
  'saveSucceeded',
] as const;

/** Реактивные события (без startOfTurn/endOfTurn) — для редакторов и схемы. */
export const REACTIVE_TRIGGER_EVENTS = [
  'targetedByAttack',
  'hitByAttack',
  'damaged',
  'hpReachedZero',
  'healReceived',
  'deathSave',
  'ownAttackRoll',
  'ownSpellCast',
  'ownDamageDealt',
  'willingMove',
  'saveSucceeded',
] as const;

/** Событие триггера эффекта (R16): точки рантайма, на которые ссылаются способности. */
export type TriggerEvent = (typeof TRIGGER_EVENTS)[number];

/** Реакция на событие: окно с выбором (Primordial Ward, Fount of Moonlight). */
export type TriggerReaction =
  | { kind: 'ward'; types: string[] }
  | { kind: 'saveCondition'; ability: AbilityKey; feet: number; condition: ConditionKey };

/** Урон триггера (runtime): конкретные значения после компиляции. */
export interface TriggerDamage {
  dice?: string;
  amount?: number;
  damageType?: string;
  to: 'source' | 'self';
  feet?: number;
  /** Урон равен бонусу владения носителя (Shadowmoor Hexer). */
  proficiency?: boolean;
  /** Только если источник отмечен этим ключом (Hex). */
  requiresMark?: string;
  /** Только ближняя атака (Armor of Agathys/Fire Shield). */
  meleeOnly?: boolean;
  /** Только если у носителя были временные HP до урона (Armor of Agathys). */
  requiresTempHp?: boolean;
  /** Один раз за текущий ход (метка на состоянии боя). */
  oncePerTurn?: boolean;
}

/**
 * Инстанс триггера эффекта: событие + типизированный payload (R16, AUTOMATION.md §3.2).
 * Единый формат вместо именованных полей: способности ссылаются на событие, а не
 * заводят поле под механику.
 */
export interface TriggerInstance {
  on: TriggerEvent;
  /** Спас носителя события (Sanctuary: WIS против СЛ каста; `dc` подставляет apply). */
  save?: { ability: AbilityKey; dc?: number; advantage?: boolean };
  /** Урон: ответный источнику (`to:'source'`) или носителю (Booming Blade, `feet`). */
  damage?: TriggerDamage;
  /** Снижение входящего урона перечисленных типов (Resistance, Мастер тяжёлого доспеха). */
  reduce?: {
    dice: string;
    types: string[];
    /** Только урон от попадания атаки (hitByAttack). */
    attackOnly?: boolean;
    /** Требуется надетый доспех этой категории. */
    requiresArmor?: ArmorCategory;
  };
  /** Доп. урон по носителю: `oncePerTurn` — Elemental Bane, `from:'source'` — Spirit Shroud/CME. */
  extraDamage?: { dice: string; damageType: string; oncePerTurn?: boolean; from?: 'source' };
  /** Перенос входящего урона на источник эффекта (Warding Bond). */
  redirect?: 'linked';
  /** Снятие эффекта по событию (пробуждение, обрыв невидимости, расход). */
  endEffect?: true;
  /** Повторный спас против длительности при уроне (Hideous Laughter). */
  repeatSave?: { advantage?: boolean };
  /** Носитель не восстанавливает HP (Chill Touch). */
  preventHeal?: true;
  /** Лечение носителя — максимум костей (Beacon of Hope). */
  maximizeHeal?: true;
  /** Падение до 0 HP заменяется на 1 (Death Ward). */
  survive?: { hp: 1 };
  /** Преимущество на спас от смерти (Beacon of Hope). */
  rollMode?: 'advantage';
  /** Успешный спас отменяет урон полностью (Circle of Power). */
  noDamageOnSuccess?: true;
  /** Реакция на событие (окно выбора). */
  reaction?: TriggerReaction;
  /** Payload начала/конца хода (Heroism: врем. HP; смайты: отложенный урон). */
  turn?: EffectTurnPayload;
}

export interface EffectInstance {
  id: string;
  name: string;
  /** Ключ источника (заклинание/способность). */
  sourceKey?: string;
  /** id существа-источника. */
  sourceId?: string;
  concentration?: boolean;
  /**
   * Служебный якорь концентрации: пустая запись на кастере, которая лишь держит
   * каст (chips/зоны/выданные действия). `true` — якорь; отсутствие — реальный эффект.
   * Только по этому флагу `pruneConcentration` отличает якорь от эффекта-цели.
   */
  anchor?: boolean;
  duration: EffectDuration;
  /**
   * Лимит «1 минута» = 10 раундов: эффект гаснет на 10-м ходу носителя, даже если
   * его не сняли спас/концентрация. Ставится спеллам длительностью ровно 1 минута
   * (`spellMaxRounds`); длительности больше минуты не лимитируются.
   */
  maxRounds?: number;
  /** Extended Spell: преимущество на спасброски концентрации этого каста. */
  concentrationAdvantage?: boolean;
  modifiers: Modifier[];
  /** Установка характеристики не ниже значения, пока эффект активен (Potion of Giant Strength). */
  abilitySet?: Partial<Record<AbilityKey, number>>;
  /** Фиксированная СЛ спасброска выданных действий эффекта (Potion of Fire Breath). */
  fixedDc?: number;
  /** Сколько временных HP выдал эффект при наложении (снимается при его окончании). */
  tempHpGranted?: number;
  /** Ключи накладываемых состояний. */
  conditions?: ConditionKey[];
  /** Эффект досрочно оканчивается, когда носитель получает любое из состояний (Bladesong). */
  endsOnConditions?: ConditionKey[];
  /** При провале повторного спасброска состояние меняется (Sleep). */
  escalate?: EffectEscalation;
  /** Урон снимает эффект (Sleep, Hypnotic Pattern). */
  wakeOnDamage?: boolean;
  /** Повторный спасбросок при получении урона; успех снимает эффект (Hideous Laughter). */
  saveOnDamage?: { advantage?: boolean };
  /** Ограничения экономики/действий, пока эффект активен. */
  restrictions?: Restrictions;
  /**
   * Эффект при снятии носителя (Haste: «вялость до конца следующего хода»):
   * подмножество `AutomationEffect`, накладывается на того же носителя.
   */
  onEnd?: {
    name: string;
    duration: EffectDuration;
    modifiers: Modifier[];
    restrictions?: Restrictions;
    conditions?: ConditionKey[];
  };
  /** Bestow Curse (режим «Уклонение»): спас в начале хода, при провале — Уклонение на ход. */
  turnDodge?: { ability: AbilityKey; dc: number };
  /** id зоны-источника (аура): снимается при выходе из зоны и её окончании. */
  zoneId?: string;
  /** Можно ли выпутаться действием (Web: STR/Athletics против СЛ). */
  escape?: EffectEscape;
  /** Подмена попадания образами (Mirror Image): заряды, кость, порог. */
  misdirect?: { charges: number; die: string; threshold: number };
  /** Кость бонуса к d20-тесту, тратится при использовании (Бардовское вдохновение). */
  bonusDie?: string;
  /** Доп. способы траты кости (Боевое вдохновение коллегии Доблести): урон/AC. */
  bonusDieUses?: ('damage' | 'ac')[];
  /** Служебный эффект (пассивная черта класса): не показывается в чипах. */
  hidden?: boolean;
  /** Изменение размера токена; `previous` восстанавливается при снятии эффекта. */
  size?: { cells: number; previous: number };
  /** Восприятие, выдаваемое эффектом (Darkvision и подобные). */
  senses?: Sense[];
  /** Прибавка к дальности чувства (Очки ночного зрения: +60 к тёмному зрению). */
  senseBonus?: Sense[];
  /** Действия, выдаваемые эффектом (Expeditious Retreat: Рывок бонусным действием). */
  actions?: GrantedAction[];
  /** Выбранный при касте вариант (Dragon's Breath: тип урона) — для подписи. */
  variant?: string;
  /** Метка-прицел на цели (Hex/Hunter's Mark): клиент рисует прицел поверх токена. */
  mark?: boolean;
  /** Одноразовое мастерство (Sap/Vex): сгорает после ближайшего броска атаки носителя. */
  consumeOnAttackRoll?: boolean;
  /** Одноразовое «следующая атака по носителю» (Отвлекающий удар) — сгорает после броска атаки другого. */
  consumeOnIncomingAttack?: boolean;
  /** Одноразовое «следующая атака источника по носителю» (Cat's Spring) — сгорает после его броска. */
  consumeOnSourceAttack?: boolean;
  /** Одноразовый штраф: сгорает после ближайшего спасброска носителя (Mind Sliver). */
  consumeOnSave?: boolean;
  /** Свет, исходящий от эффекта (Light, Flame Blade, Sunbeam-огонёк). */
  light?: LightSource;
  /** Состояния, к которым носитель получает иммунитет (Freedom of Movement, Heroism). */
  conditionImmunities?: ConditionKey[];
  /** Иммунитет к состояниям только от существ указанных типов (Protection from Evil and Good). */
  conditionImmunitiesFrom?: { conditions: ConditionKey[]; types: string[] };
  /** Эффект гаснет, если носитель дальше `feet` от источника (Buzzing Bee, Warding Bond). */
  breakRange?: { feet: number; from: 'source' };
  /**
   * Срабатывания эффекта (R16): начало/конец хода (`turn`), перехваты урона/HP,
   * обрывы, реакции. Единый словарь событий × операций.
   */
  triggers?: TriggerInstance[];
  /** Оружейные атаки носителя считаются магическими (Magic Weapon). */
  magicWeapon?: boolean;
  /** Магическими считаются только атаки этими ключами оружия (посох-оружие предмета). */
  magicWeaponKeys?: string[];
  /**
   * Броски атаки и урона оружием считаются от этой характеристики вместо
   * Силы/Ловкости (Пение клинка: заклинательная характеристика).
   */
  attackAbility?: AbilityKey;
  /** Ключи оружия, к которым относится `attackAbility` (пусто — любые атаки). */
  attackAbilityWeapons?: string[];
  /** Shillelagh: дубинка/посох в руке бьёт новой костью, типом и характеристикой. */
  weaponOverride?: WeaponOverride;
  /** Порог критического попадания для атак носителя (Sword of Kas: 19 — крит на 19–20). */
  critThreshold?: number;
  /** Ключи оружия, к которым относится `critThreshold` (пусто — любые атаки). */
  critThresholdWeapons?: string[];
  /** Shadow Blade: синтетический клинок тени (кость, в руке/брошен). */
  shadowBlade?: { dice: string; inHand: boolean };
  /** Eyebite: скрытая метка «спасся против этого каста» (повторно не цель). */
  saveMarker?: boolean;
  /** Магические эффекты не снижают скорость (Freedom of Movement). */
  immuneToSpeedReduction?: boolean;
  /** Сложная местность (и союзники) не замедляют (Freedom of Movement). */
  ignoresDifficultTerrain?: boolean;
  /** Эффект освобождает руку, занятую предметом-источником (Animated Shield). */
  freesHand?: boolean;
  /** Потраченные кости хитов лечат по максимуму (Potion of Vitality). */
  maximizeHitDice?: boolean;
  /** Типы урона, сопротивление к которым игнорируется уроном носителя (Searing Spellfire). */
  ignoreResistances?: string[];
  /** Доп. урон носителя при нанесении урона (Celestial Revelation): тип и сумма, раз в ход. */
  extraDamageDealt?: { amount: number; damageType: string; oncePerTurn?: boolean };
  /** Носитель видит невидимых (See Invisibility). */
  seesInvisible?: boolean;
  /**
   * Обзор через другой токен (Find Familiar: смотреть глазами фамильяра):
   * id токена-источника зрения; носитель сохраняет и своё восприятие.
   */
  viewFrom?: string;
  /** Banishment: точка возврата изгнанного существа после снятия эффекта. */
  banish?: { x: number; y: number };
  /** Dominate Beast/Person: носитель под контролем источника (команды), пока эффект жив. */
  dominates?: boolean;
  /** Прежняя фракция до доминирования — для отката при снятии эффекта. */
  prevFaction?: Faction;
  /** Расходуемый счётчик (Flame Arrows: 12 боеприпасов; Magic Stone: 3 камня). */
  charges?: { remaining: number; on?: 'rangedWeaponAttack' };
  /** Zephyr Strike: одноразовая атака — 1d8 силовым и скорость до конца хода. */
  zephyrStrike?: { dice: string; damageType: string; speedFeet: number };
  /** Compulsion: выбранное направление — плашка над целью до её хода (ведёт мастер). */
  commandDirection?: DirectionKey;
}
