import type {
  AbilityKey,
  ActionDef,
  ActionTargeting,
  AreaSpec,
  AutomationEffect,
  ConditionKey,
  ItemActiveActionDef,
  ItemActionAutomationDef,
  ItemArmorDef,
  ItemDef,
  ItemHookReactionDef,
  ItemModifierDef,
  ItemOnHitConditionDef,
  ItemOnHitDef,
  ItemRarity,
  ItemReactionDuration,
  ItemReactionEffect,
  ItemReactionHook,
  ItemSlot,
  ItemTriggerDef,
  ItemUseSlotDef,
  ItemWeaponDef,
  Modifier,
  ModifierFilter,
  ModifierMode,
  ModifierTarget,
  MonsterAbilityDef,
  MonsterAbilityEffect,
} from 'shared/domain';
import { reactionEffects } from 'shared/domain';
import { ABILITIES, CREATURE_TYPES, DAMAGE_TYPES, SKILLS, parseDiceExpression } from 'shared';
import { CONDITION_KEYS, customItemKey, WEAPONS } from 'shared/rules';
import { EFFECT_DURATION_KEYS, effectDurationByKey, effectDurationKey } from './effectDurations';

export const ARTIFACT_SLOTS: ItemSlot[] = [
  'head',
  'eyes',
  'neck',
  'cloak',
  'hands',
  'feet',
  'belt',
  'ring',
  'held',
  'trinket',
  'armor',
  'shield',
];

export const ARTIFACT_ARMOR_CATEGORIES = ['light', 'medium', 'heavy'] as const;
export type ArtifactArmorCategory = (typeof ARTIFACT_ARMOR_CATEGORIES)[number];

export const ARTIFACT_RARITIES: ItemRarity[] = [
  'common',
  'uncommon',
  'rare',
  'very rare',
  'legendary',
  'artifact',
];

export const ARTIFACT_ABILITIES: AbilityKey[] = ABILITIES.map((entry) => entry.key);
export const ARTIFACT_SKILLS: string[] = SKILLS.map((entry) => entry.key);
export const ARTIFACT_DAMAGE_TYPES: string[] = DAMAGE_TYPES.map((type) => type.key);

export type ArtifactModifierTarget =
  | Exclude<ModifierTarget, 'damage' | 'spellAttack'>
  | 'damageBonus'
  | 'damageDefense';

export const ARTIFACT_MODIFIER_TARGETS: ArtifactModifierTarget[] = [
  'attack',
  'damageBonus',
  'damageDefense',
  'ac',
  'save',
  'check',
  'speed',
  'initiative',
  'maxHp',
  'spellDc',
  'extraActions',
  'extraBonusActions',
  'reach',
];

export function artifactModesFor(target: ArtifactModifierTarget): ModifierMode[] {
  if (target === 'attack' || target === 'save' || target === 'check') return ['add', 'advantage', 'disadvantage'];
  if (target === 'damageDefense') return ['resistance', 'immunity', 'vulnerability'];
  if (target === 'damageBonus') return ['add', 'multiply', 'set'];
  return ['add', 'multiply', 'set'];
}

const DAMAGE_TYPES_BY_LENGTH = [...ARTIFACT_DAMAGE_TYPES].sort((a, b) => b.length - a.length);

/** Разбирает типизированное значение урона (`1d6fire`, `2fire`) на формулу и тип. */
export function splitTypedDamageValue(value: number | string | undefined): { value: string; damageType: string } {
  if (value === undefined) return { value: '', damageType: '' };
  const raw = String(value).trim();
  const lower = raw.toLowerCase();
  for (const type of DAMAGE_TYPES_BY_LENGTH) {
    const typeLower = type.toLowerCase();
    if (!lower.endsWith(typeLower) || lower.length <= typeLower.length) continue;
    const prefix = raw.slice(0, raw.length - type.length).trim();
    if (!prefix) continue;
    if (/^[+-]?\d+$/.test(prefix) || /\d*d\d+/.test(prefix.toLowerCase())) {
      return { value: prefix, damageType: type };
    }
  }
  return { value: raw, damageType: '' };
}

export type ArtifactAttackKind = '' | 'weapon' | 'spell';
export type ArtifactAttackRange = '' | 'melee' | 'ranged';
export type ArtifactCheckKind = '' | 'ability' | 'skill';
/** Фильтр типа цели для модификаторов оружия: только перечисленные / все, кроме перечисленных. */
export type ArtifactTargetTypeMode = '' | 'only' | 'except';
/** Крит-бонус модификатора урона оружия: любой крит / только натуральная 20. */
export type ArtifactCritMode = '' | 'crit' | 'nat20';

export const ARTIFACT_CREATURE_TYPES: string[] = CREATURE_TYPES.map((type) => type.key);

export interface ArtifactModifierDraft {
  target: ArtifactModifierTarget;
  mode: ModifierMode;
  value: string;
  saveAbility: AbilityKey | '';
  checkKind: ArtifactCheckKind;
  checkAbility: AbilityKey | '';
  checkSkill: string;
  attackKind: ArtifactAttackKind;
  attackRange: ArtifactAttackRange;
  damageType: string;
  /** Оружейные фильтры (доступны только при выбранном оружии предмета). */
  targetTypeMode: ArtifactTargetTypeMode;
  targetTypes: string[];
  critMode: ArtifactCritMode;
}

export const ARTIFACT_ACTION_COSTS = ['action', 'bonus', 'free'] as const;
export const ARTIFACT_ACTION_KINDS = ['save', 'spell'] as const;
export const ARTIFACT_ACTION_USAGES = ['none', 'charges', 'use'] as const;
export const ARTIFACT_RESETS = ['short', 'long'] as const;
export const ARTIFACT_AREA_SHAPES = ['sphere', 'cone', 'line'] as const;
export const ARTIFACT_TARGET_MODES = ['creature', 'area'] as const;
export const MAX_ARTIFACT_ACTIONS = 6;
export const MAX_ARTIFACT_REACTIONS = 6;
export const MAX_ARTIFACT_ONHIT = 6;
export const MAX_ARTIFACT_USES = 8;

/** Райдер попадания оружия в конструкторе (условия крит/тип цели/bloodied + эффекты). */
export interface ArtifactOnHitDraft {
  id: string;
  name: string;
  /** Стоимость в зарядах предмета: 0 — бесплатно. */
  charges: number;
  bonusAction: boolean;
  critMode: '' | 'any' | 'nat20';
  targetTypeMode: ArtifactTargetTypeMode;
  targetTypes: string[];
  bloodied: boolean;
  damageEnabled: boolean;
  damageDice: string;
  damageType: string;
  damagePerCharge: boolean;
  /** Формула лечения носителя (пусто — нет). */
  heal: string;
  /** Отталкивание цели, футы (0 — нет). */
  pushFeet: number;
  /** Притягивание цели, футы (0 — нет; взаимоисключено с pushFeet). */
  pullFeet: number;
  saveEnabled: boolean;
  saveAbility: AbilityKey;
  saveDc: number;
  saveConditions: ConditionKey[];
  saveDurationRounds: number;
}

export function blankArtifactOnHit(id: string): ArtifactOnHitDraft {
  return {
    id,
    name: '',
    charges: 0,
    bonusAction: false,
    critMode: '',
    targetTypeMode: '',
    targetTypes: [],
    bloodied: false,
    damageEnabled: true,
    damageDice: '',
    damageType: 'fire',
    damagePerCharge: false,
    heal: '',
    pushFeet: 0,
    pullFeet: 0,
    saveEnabled: false,
    saveAbility: 'con',
    saveDc: 15,
    saveConditions: [],
    saveDurationRounds: 10,
  };
}

export function nextArtifactOnHitId(onHit: readonly Pick<ArtifactOnHitDraft, 'id'>[]): string {
  const ids = new Set(onHit.map((entry) => entry.id));
  for (let i = 1; i <= MAX_ARTIFACT_ONHIT + 1; i++) {
    const id = `onhit-${i}`;
    if (!ids.has(id)) return id;
  }
  return `onhit-${onHit.length + 1}`;
}

function onHitConditionFromDraft(rider: ArtifactOnHitDraft): ItemOnHitConditionDef | undefined {
  const condition: ItemOnHitConditionDef = {};
  if (rider.critMode === 'any' || rider.critMode === 'nat20') condition.crit = rider.critMode;
  if (rider.targetTypeMode === 'only' && rider.targetTypes.length) condition.targetTypes = [...rider.targetTypes];
  if (rider.targetTypeMode === 'except' && rider.targetTypes.length) {
    condition.excludeTargetTypes = [...rider.targetTypes];
  }
  if (rider.bloodied) condition.bloodied = true;
  return Object.keys(condition).length ? condition : undefined;
}

function onHitToDraft(rider: ItemOnHitDef): ArtifactOnHitDraft {
  const condition = rider.condition;
  const targetTypes = condition?.targetTypes?.length
    ? [...condition.targetTypes]
    : condition?.excludeTargetTypes?.length
      ? [...condition.excludeTargetTypes]
      : [];
  const duration = rider.save?.onFail?.duration;
  return {
    id: rider.id,
    name: rider.name ?? '',
    charges: rider.charges?.[0] ?? 0,
    bonusAction: rider.bonusAction === true,
    critMode: condition?.crit ?? '',
    targetTypeMode: condition?.targetTypes?.length ? 'only' : condition?.excludeTargetTypes?.length ? 'except' : '',
    targetTypes,
    bloodied: condition?.bloodied === true,
    damageEnabled: !!rider.damage,
    damageDice: rider.damage?.dice ?? '',
    damageType: rider.damage?.damageType ?? 'fire',
    damagePerCharge: rider.damage?.perCharge === true,
    heal: rider.heal ?? '',
    pushFeet: rider.pushFeet ?? 0,
    pullFeet: rider.pullFeet ?? 0,
    saveEnabled: !!rider.save,
    saveAbility: rider.save?.ability ?? 'con',
    saveDc: rider.save?.dc ?? 15,
    saveConditions: [...(rider.save?.onFail?.conditions ?? [])],
    saveDurationRounds: duration?.type === 'rounds' ? duration.rounds : 10,
  };
}

export const ARTIFACT_CONDITIONS: ConditionKey[] = CONDITION_KEYS.filter(
  (key) => key !== 'dead' && key !== 'custom' && key !== 'surrounded'
);

export const ARTIFACT_REACTION_HOOKS = [
  'hitByAttack',
  'allyHitByAttack',
  'damaged',
  'allyDamaged',
  'critReceived',
  'hitWithAttack',
  'missWithAttack',
  'missedByAttack',
  'enemyFumbled',
  'critDealt',
  'saveFailed',
  'allySaveFailed',
  'enemySavePassed',
  'enemySpellCast',
  'enemyLeavesReach',
  'enemyDied',
  'allyDowned',
] as const;
export const ARTIFACT_REACTION_EFFECTS = [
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
] as const;
export const ARTIFACT_REACTION_EFFECTS_BY_HOOK: Record<
  ArtifactReactionHookKind,
  ArtifactReactionEffectKind[]
> = {
  hitByAttack: ['reduceDamage', 'attackResponse', 'applyEffect', 'counterAttack'],
  allyHitByAttack: ['reduceDamage', 'takeHit', 'attackResponse', 'applyEffect', 'counterAttack'],
  damaged: ['reduceDamage', 'resistDamage', 'attackResponse', 'applyEffect', 'counterAttack'],
  allyDamaged: ['reduceDamage', 'resistDamage', 'takeDamage', 'attackResponse', 'applyEffect', 'counterAttack', 'tempHp'],
  critReceived: ['negateCrit', 'critProtection', 'attackResponse', 'applyEffect', 'counterAttack'],
  hitWithAttack: ['targetEffect', 'moveTarget'],
  missWithAttack: ['rerollAttack', 'addAttackBonus', 'targetEffect', 'redirectAttack'],
  missedByAttack: ['counterAttack', 'attackResponse'],
  enemyFumbled: ['counterAttack', 'attackResponse'],
  critDealt: ['targetEffect', 'moveTarget', 'heal', 'tempHp', 'restoreResource'],
  saveFailed: ['rerollSave', 'saveBonus', 'saveSuccess'],
  allySaveFailed: ['rerollSave', 'saveBonus', 'saveSuccess', 'takeDamage'],
  enemySavePassed: ['rerollSave', 'savePenalty', 'saveFailure'],
  enemySpellCast: ['interruptSpell', 'absorbSpell', 'attackResponse'],
  enemyLeavesReach: ['counterAttack', 'stopMovement', 'moveTarget'],
  enemyDied: ['heal', 'tempHp', 'burst', 'applyEffect', 'summon', 'empowerNextAttack'],
  allyDowned: ['heal', 'stayAtOneHp', 'moveAlly'],
};
export const ARTIFACT_REACTION_MOVE_KINDS = ['push', 'pull', 'prone'] as const;
export const ARTIFACT_RESTORE_RESOURCES = ['charges', 'use'] as const;
export const ARTIFACT_ABSORB_MODES = ['restore', 'tempHp'] as const;
export const ARTIFACT_REACTION_MODIFIER_TARGETS: ModifierTarget[] = [
  'attack',
  'ac',
  'save',
  'check',
  'speed',
  'initiative',
  'maxHp',
  'spellDc',
  'extraActions',
  'extraBonusActions',
  'reach',
];

export function reactionModifierModes(target: ModifierTarget): ModifierMode[] {
  if (target === 'attack' || target === 'save' || target === 'check') return ['add', 'advantage', 'disadvantage'];
  return ['add', 'multiply', 'set'];
}

export type ArtifactActionCost = (typeof ARTIFACT_ACTION_COSTS)[number];
export type ArtifactActionKind = (typeof ARTIFACT_ACTION_KINDS)[number];
export type ArtifactUseMode = (typeof ARTIFACT_ACTION_USAGES)[number];
export type ArtifactReset = (typeof ARTIFACT_RESETS)[number];
export type ArtifactAreaShape = (typeof ARTIFACT_AREA_SHAPES)[number];
export type ArtifactTargetMode = (typeof ARTIFACT_TARGET_MODES)[number];
export type ArtifactReactionHookKind = (typeof ARTIFACT_REACTION_HOOKS)[number];
export type ArtifactReactionEffectKind = (typeof ARTIFACT_REACTION_EFFECTS)[number];
export type ArtifactReactionMoveKind = (typeof ARTIFACT_REACTION_MOVE_KINDS)[number];
export type ArtifactRestoreResource = (typeof ARTIFACT_RESTORE_RESOURCES)[number];
export type ArtifactAbsorbMode = (typeof ARTIFACT_ABSORB_MODES)[number];

export interface ArtifactReactionModifierDraft {
  target: ModifierTarget;
  mode: ModifierMode;
  value: string;
}

export interface ArtifactReactionEffectDraft {
  /** Бонус/штраф к спасброску (число или формула). */
  saveModifier: string;
  effectKind: ArtifactReactionEffectKind;
  reduceMode: 'formula' | 'half' | 'zero';
  reduceValue: string;
  reduceDamageType: string;
  resistMode: 'resistance' | 'immunity';
  resistDamageType: string;
  critReduceEnabled: boolean;
  critReduceMode: 'formula' | 'half' | 'zero';
  critReduceValue: string;
  critResistEnabled: boolean;
  critResistMode: 'resistance' | 'immunity';
  critResistDamageType: string;
  tempHp: number;
  hasDamage: boolean;
  damageDice: string;
  damageType: string;
  saveEnabled: boolean;
  saveAbility: AbilityKey;
  saveDc: string;
  saveHalf: boolean;
  conditions: ConditionKey[];
  modifiers: ArtifactReactionModifierDraft[];
  durationKey: string;
  pullEnabled: boolean;
  pullFeet: number;
  moveKind: ArtifactReactionMoveKind;
  moveFeet: number;
  rerollBonus: number;
  rerollAdvantage: boolean;
  attackBonus: string;
  redirectRadius: number;
  healAmount: string;
  restoreResource: ArtifactRestoreResource;
  restoreUse: string;
  /** Поглощение заклинания: восстановление ресурса или временные HP (в конструкторе один вариант). */
  absorbMode: ArtifactAbsorbMode;
  /** Радиус волны при смерти противника, футы. */
  burstRadius: number;
  /** Токен-существо из библиотеки комнаты для призыва. */
  summonLibraryItemId: string;
  /** Усиление следующей атаки: бонус к попаданию и преимущество. */
  powerAttackBonus: string;
  powerAdvantage: boolean;
}

export interface ArtifactReactionDraft extends ArtifactReactionEffectDraft {
  id: string;
  name: string;
  hook: ArtifactReactionHookKind;
  /** Радиус для хуков с радиусом, футы. */
  radiusFeet: number;
  /** Необязательный фильтр характеристики для хуков спасбросков. */
  hookAbility: AbilityKey | '';
  usage: ArtifactUseMode;
  chargeCost: number;
  useMax: number;
  useReset: ArtifactReset;
  /** Несколько эффектов реакции. При одном эффекте поля лежат и в корне (совместимость). */
  effects?: ArtifactReactionEffectDraft[];
}

export type ArtifactReactionTarget =
  | 'self'
  | 'ally'
  | 'attacker'
  | 'caster'
  | 'target'
  | 'enemy'
  | 'area'
  | 'spell'
  | 'summon';

/** Куда направлен эффект реакции: на носителя, союзника, атакующего, цель и т.п. */
export function reactionEffectTarget(
  hook: ArtifactReactionHookKind,
  effectKind: ArtifactReactionEffectKind
): ArtifactReactionTarget {
  const allyHook =
    hook === 'allyHitByAttack' ||
    hook === 'allyDamaged' ||
    hook === 'allySaveFailed' ||
    hook === 'allyDowned';
  switch (effectKind) {
    case 'attackResponse':
      return hook === 'enemySpellCast' ? 'caster' : 'attacker';
    case 'targetEffect':
    case 'redirectAttack':
      return 'target';
    case 'moveTarget':
    case 'counterAttack':
    case 'stopMovement':
      return 'enemy';
    case 'burst':
      return 'area';
    case 'interruptSpell':
    case 'absorbSpell':
      return 'spell';
    case 'summon':
      return 'summon';
    case 'takeHit':
    case 'takeDamage':
    case 'empowerNextAttack':
    case 'restoreResource':
    case 'rerollAttack':
    case 'addAttackBonus':
      return 'self';
    case 'savePenalty':
    case 'saveFailure':
      return 'enemy';
    case 'rerollSave':
      return hook === 'allySaveFailed' ? 'ally' : hook === 'enemySavePassed' ? 'enemy' : 'self';
    case 'saveBonus':
    case 'saveSuccess':
      return allyHook ? 'ally' : 'self';
    case 'applyEffect':
    case 'heal':
    case 'tempHp':
    case 'stayAtOneHp':
    case 'moveAlly':
      return allyHook ? 'ally' : 'self';
    default:
      return allyHook ? 'ally' : 'self';
  }
}

export const MAX_ARTIFACT_REACTION_EFFECTS = 4;

export interface ArtifactActionDraft {
  /** Стабильный id действия (`action-1`, …): также id использования в `ItemDef.uses`. */
  id: string;
  name: string;
  cost: ArtifactActionCost;
  kind: ArtifactActionKind;
  usage: ArtifactUseMode;
  chargesCost: number;
  useMax: number;
  useReset: ArtifactReset;
  spellKey: string;
  /** СЛ: для спасброска обязательна, для заклинания пусто — СЛ персонажа. */
  dc: string;
  saveAbility: AbilityKey;
  targetMode: ArtifactTargetMode;
  areaShape: ArtifactAreaShape;
  areaSize: number;
  areaWidth: number;
  rangeFeet: number;
  dice: string;
  damageType: string;
  half: boolean;
  /** Состояния, накладываемые на цель при провале спасброска (только kind === 'save'). */
  saveConditions: ConditionKey[];
  /** Длительность состояний при провале спасброска (ключ EFFECT_DURATION_OPTIONS). */
  saveConditionDurationKey: string;
}

export interface ArtifactDraft {
  key?: string;
  name: string;
  description: string;
  rarity: ItemRarity;
  slot: ItemSlot;
  /** Паспорт доспеха для слота `armor`: тип, базовый AC, потолок Ловкости (medium), помеха Скрытности. */
  armorCategory: ArtifactArmorCategory;
  armorBaseAc: number;
  armorDexMax: number;
  armorStealthDisadvantage: boolean;
  /** Бонус AC для слота `shield`. */
  shieldBaseAc: number;
  /** Оружие предмета (слот held): базовое оружие справочника и его уникальные свойства. */
  weaponKey: string;
  weaponBonus: number;
  weaponMagic: boolean;
  weaponThrownNormal: number;
  weaponThrownLong: number;
  weaponReturning: boolean;
  weaponCritThreshold: number;
  weaponAttackAbility: AbilityKey | '';
  /** Вариант иконки оружия (1–3, разные модели). */
  weaponIcon: 1 | 2 | 3;
  /** Дополнительный урон оружия формулой с типом (`1d8thunder`). */
  weaponExtraDamage: string;
  /** Свет предмета (яркий/тусклый радиус, солнечный): 0 — не светит. */
  lightBright: number;
  lightDim: number;
  lightSunlight: boolean;
  charges: number;
  chargesReset: ArtifactReset;
  modifiers: ArtifactModifierDraft[];
  onHit: ArtifactOnHitDraft[];
  actions: ArtifactActionDraft[];
  reactions: ArtifactReactionDraft[];
  /** Автотриггеры предмета (как триггерные способности босса). */
  triggers: ItemTriggerDef[];
}

export function blankArtifactModifier(): ArtifactModifierDraft {
  return {
    target: 'ac',
    mode: 'add',
    value: '1',
    saveAbility: '',
    checkKind: '',
    checkAbility: '',
    checkSkill: '',
    attackKind: '',
    attackRange: '',
    damageType: '',
    targetTypeMode: '',
    targetTypes: [],
    critMode: '',
  };
}

export function blankArtifactAction(id: string): ArtifactActionDraft {
  return {
    id,
    name: '',
    cost: 'action',
    kind: 'save',
    usage: 'none',
    chargesCost: 1,
    useMax: 1,
    useReset: 'long',
    spellKey: '',
    dc: '13',
    saveAbility: 'dex',
    targetMode: 'creature',
    areaShape: 'sphere',
    areaSize: 20,
    areaWidth: 5,
    rangeFeet: 30,
    dice: '4d6',
    damageType: 'fire',
    half: true,
    saveConditions: [],
    saveConditionDurationKey: 'round1',
  };
}

export function nextArtifactActionId(actions: readonly Pick<ArtifactActionDraft, 'id'>[]): string {
  const ids = new Set(actions.map((action) => action.id));
  for (let n = 1; ; n += 1) {
    const id = `action-${n}`;
    if (!ids.has(id)) return id;
  }
}

function blankArtifactReactionEffectFields(): ArtifactReactionEffectDraft {
  return {
    saveModifier: '2',
    effectKind: 'applyEffect',
    reduceMode: 'formula',
    reduceValue: '1d10',
    reduceDamageType: '',
    resistMode: 'resistance',
    resistDamageType: '',
    critReduceEnabled: true,
    critReduceMode: 'formula',
    critReduceValue: '1d10',
    critResistEnabled: false,
    critResistMode: 'resistance',
    critResistDamageType: '',
    tempHp: 10,
    hasDamage: false,
    damageDice: '1d6',
    damageType: 'fire',
    saveEnabled: false,
    saveAbility: 'dex',
    saveDc: '13',
    saveHalf: true,
    conditions: [],
    modifiers: [],
    durationKey: 'round1',
    pullEnabled: false,
    pullFeet: 10,
    moveKind: 'push',
    moveFeet: 10,
    rerollBonus: 0,
    rerollAdvantage: false,
    attackBonus: '2',
    redirectRadius: 10,
    healAmount: '10',
    restoreResource: 'charges',
    restoreUse: '',
    absorbMode: 'restore',
    burstRadius: 10,
    summonLibraryItemId: '',
    powerAttackBonus: '',
    powerAdvantage: false,
  };
}

export function blankArtifactReactionEffect(
  hook: ArtifactReactionHookKind,
  kind?: ArtifactReactionEffectKind
): ArtifactReactionEffectDraft {
  const allowed = ARTIFACT_REACTION_EFFECTS_BY_HOOK[hook];
  return {
    ...blankArtifactReactionEffectFields(),
    effectKind: kind && allowed.includes(kind) ? kind : allowed[0]!,
  };
}

export function nextArtifactReactionEffectKind(
  hook: ArtifactReactionHookKind,
  existing: readonly ArtifactReactionEffectKind[]
): ArtifactReactionEffectKind {
  const allowed = ARTIFACT_REACTION_EFFECTS_BY_HOOK[hook];
  const preferred: ArtifactReactionEffectKind[] = [
    'applyEffect',
    'attackResponse',
    'targetEffect',
    'reduceDamage',
    'heal',
    'tempHp',
  ];
  for (const kind of preferred) {
    if (allowed.includes(kind) && !existing.includes(kind)) return kind;
  }
  return allowed.find((kind) => !existing.includes(kind)) ?? allowed[0]!;
}

export function reactionDraftEffects(reaction: ArtifactReactionDraft): ArtifactReactionEffectDraft[] {
  if (reaction.effects?.length) return reaction.effects;
  if (!reaction.effectKind) return [];
  const out = blankArtifactReactionEffectFields();
  for (const key of Object.keys(out) as (keyof ArtifactReactionEffectDraft)[]) {
    (out as unknown as Record<string, unknown>)[key] = reaction[key];
  }
  return [out];
}

export function withReactionEffects(
  effects: ArtifactReactionEffectDraft[]
): Partial<ArtifactReactionDraft> {
  const first = effects[0]!;
  return effects.length > 1 ? { effects, ...first } : { effects: undefined, ...first };
}

export function blankArtifactReaction(id: string): ArtifactReactionDraft {
  return {
    id,
    name: '',
    hook: 'hitByAttack',
    radiusFeet: 5,
    hookAbility: '',
    usage: 'none',
    chargeCost: 1,
    useMax: 1,
    useReset: 'long',
    ...blankArtifactReactionEffectFields(),
  };
}

export function nextArtifactReactionId(
  reactions: readonly Pick<ArtifactReactionDraft, 'id'>[],
  reserved: readonly string[] = []
): string {
  const ids = new Set([...reactions.map((reaction) => reaction.id), ...reserved]);
  for (let n = 1; ; n += 1) {
    const id = `reaction-${n}`;
    if (!ids.has(id)) return id;
  }
}

export function blankArtifactDraft(): ArtifactDraft {
  return {
    name: '',
    description: '',
    rarity: 'uncommon',
    slot: 'trinket',
    armorCategory: 'light',
    armorBaseAc: 11,
    armorDexMax: 2,
    armorStealthDisadvantage: false,
    shieldBaseAc: 2,
    weaponKey: '',
    weaponBonus: 0,
    weaponMagic: true,
    weaponThrownNormal: 0,
    weaponThrownLong: 0,
    weaponReturning: false,
    weaponCritThreshold: 20,
    weaponAttackAbility: '',
    weaponIcon: 1,
    weaponExtraDamage: '',
    lightBright: 0,
    lightDim: 0,
    lightSunlight: false,
    charges: 0,
    chargesReset: 'long',
    modifiers: [],
    onHit: [],
    actions: [],
    reactions: [],
    triggers: [],
  };
}

function parseValue(raw: string): number | string {
  const text = raw.trim();
  return /^[+-]?\d+$/.test(text) ? Number(text) : text;
}

function hasValue(mode: ModifierMode): boolean {
  return mode === 'add' || mode === 'multiply' || mode === 'set';
}

export function draftToModifier(mod: ArtifactModifierDraft, weaponKey?: string): Omit<Modifier, 'id'> {
  const canonicalTarget: ModifierTarget =
    mod.target === 'damageBonus' || mod.target === 'damageDefense' ? 'damage' : mod.target;
  const out: Omit<Modifier, 'id'> = { target: canonicalTarget, mode: mod.mode };
  if (hasValue(mod.mode)) {
    let raw = mod.value.trim().replace(/^\+/, '');
    if (raw && mod.target === 'damageBonus' && mod.mode === 'add' && mod.damageType) {
      const lower = raw.toLowerCase();
      const typeLower = mod.damageType.toLowerCase();
      if (!lower.endsWith(typeLower)) raw = `${raw}${mod.damageType}`;
    }
    if (raw) out.value = parseValue(raw);
  }
  const filter: ModifierFilter = {};
  if (mod.target === 'save' && mod.saveAbility) filter.ability = mod.saveAbility;
  if (mod.target === 'check') {
    if (mod.checkKind === 'ability' && mod.checkAbility) filter.ability = mod.checkAbility;
    if (mod.checkKind === 'skill' && mod.checkSkill) filter.skill = mod.checkSkill;
  }
  if (mod.target === 'attack' || mod.target === 'damageBonus') {
    if (mod.attackKind === 'weapon') filter.weapon = true;
    if (mod.attackKind === 'spell') filter.weapon = false;
    if (mod.attackRange === 'melee' || mod.attackRange === 'ranged') filter.attackType = mod.attackRange;
    // Оружейные свойства: привязка к оружию предмета, тип цели и крит-бонус.
    if (weaponKey && mod.attackKind !== 'spell') {
      filter.weapon = true;
      filter.weaponKey = weaponKey;
      if (mod.targetTypeMode === 'only' && mod.targetTypes.length) filter.targetTypes = [...mod.targetTypes];
      if (mod.targetTypeMode === 'except' && mod.targetTypes.length) {
        filter.excludeTargetTypes = [...mod.targetTypes];
      }
      if (mod.target === 'damageBonus' && mod.critMode === 'crit') filter.crit = true;
      if (mod.target === 'damageBonus' && mod.critMode === 'nat20') filter.nat20 = true;
    }
  }
  if (
    mod.target === 'damageDefense' &&
    (mod.mode === 'resistance' || mod.mode === 'immunity' || mod.mode === 'vulnerability') &&
    mod.damageType
  ) {
    filter.damageType = mod.damageType;
  }
  if (Object.keys(filter).length) out.filter = filter;
  return out;
}

function modifierToDraft(mod: Omit<Modifier, 'id'>): ArtifactModifierDraft {
  const f = mod.filter;
  const defense =
    mod.target === 'damage' && (mod.mode === 'resistance' || mod.mode === 'immunity' || mod.mode === 'vulnerability');
  const typed = mod.target === 'damage' && !defense && mod.mode === 'add' ? splitTypedDamageValue(mod.value) : undefined;
  const target: ArtifactModifierTarget =
    mod.target === 'damage'
      ? defense
        ? 'damageDefense'
        : 'damageBonus'
      : (mod.target as Exclude<ModifierTarget, 'damage' | 'spellAttack'>);
  const includeTypes = !defense && f?.targetTypes?.length ? [...f.targetTypes] : [];
  const excludeTypes = !defense && f?.excludeTargetTypes?.length ? [...f.excludeTargetTypes] : [];
  return {
    target,
    mode: mod.mode,
    value: typed ? typed.value : mod.value === undefined ? '' : String(mod.value),
    saveAbility: mod.target === 'save' && f?.ability ? f.ability : '',
    checkKind: f?.skill ? 'skill' : f?.ability ? 'ability' : '',
    checkAbility: f?.ability ?? '',
    checkSkill: f?.skill ?? '',
    attackKind: f?.weapon === true ? 'weapon' : f?.weapon === false ? 'spell' : '',
    attackRange: f?.attackType ?? '',
    damageType: defense ? (f?.damageType ?? '') : (typed?.damageType ?? ''),
    targetTypeMode: includeTypes.length ? 'only' : excludeTypes.length ? 'except' : '',
    targetTypes: includeTypes.length ? includeTypes : excludeTypes,
    critMode: !defense && f?.nat20 ? 'nat20' : !defense && f?.crit ? 'crit' : '',
  };
}

function actionDraftToItem(action: ArtifactActionDraft): ItemActiveActionDef {
  const dcText = action.dc.trim();
  const dc = dcText ? Math.round(Number(dcText)) : undefined;
  const out: ItemActiveActionDef = {
    id: action.id,
    name: action.name.trim(),
    cost: action.cost,
  };
  if (action.usage === 'charges') {
    const cost = Math.max(1, Math.round(action.chargesCost));
    out.charges = [cost];
    if (action.kind === 'spell') out.baseCharges = cost;
  } else if (action.usage === 'use') {
    out.use = action.id;
  }
  if (action.kind === 'spell') {
    out.spellKey = action.spellKey.trim();
    if (dc !== undefined) out.dc = dc;
    return out;
  }
  const area: AreaSpec = {
    shape: action.areaShape,
    size: Math.max(1, Math.round(action.areaSize)),
    ...(action.targetMode === 'area' && action.areaShape === 'line'
      ? { width: Math.max(1, Math.round(action.areaWidth)) }
      : {}),
  };
  let targeting: ActionTargeting;
  if (action.targetMode === 'creature') {
    targeting = { kind: 'creature', range: Math.max(1, Math.round(action.rangeFeet)) };
  } else if (action.areaShape === 'sphere') {
    targeting = { kind: 'area', range: Math.max(1, Math.round(action.rangeFeet)), area };
  } else {
    targeting = { kind: 'area', area };
  }
  const automation: ItemActionAutomationDef = {
    resolution: 'save',
    save: { ability: action.saveAbility, ...(action.half ? { half: true } : {}) },
    damage: { dice: action.dice.trim(), types: [action.damageType] },
    targeting,
  };
  if (action.saveConditions.length) {
    const baseDuration = effectDurationByKey(action.saveConditionDurationKey);
    const duration =
      baseDuration.type === 'untilSave' ? { ...baseDuration, ability: action.saveAbility } : baseDuration;
    const saveEffect: AutomationEffect = {
      name: action.name.trim(),
      duration,
      to: 'targets',
      modifiers: [],
      conditions: [...action.saveConditions],
    };
    automation.effects = [saveEffect];
  }
  out.dc = dc ?? 13;
  out.automation = automation;
  return out;
}

function reactionModifierToItem(mod: ArtifactReactionModifierDraft): ItemModifierDef {
  const out: ItemModifierDef = { target: mod.target, mode: mod.mode };
  if (hasValue(mod.mode)) {
    const raw = mod.value.trim().replace(/^\+/, '');
    if (raw) out.value = parseValue(raw);
  }
  return out;
}

function reactionModifierToDraft(mod: ItemModifierDef): ArtifactReactionModifierDraft {
  const target = ARTIFACT_REACTION_MODIFIER_TARGETS.includes(mod.target) ? mod.target : 'ac';
  return {
    target,
    mode: mod.mode,
    value: mod.value === undefined ? '' : String(mod.value),
  };
}

/** «Только на эту атаку»: эффект на себя/союзника с числовым модификатором КЗ в окне попадания. */
export function canAttackOnlyAcEffect(
  hook: ArtifactReactionHookKind,
  effect: ArtifactReactionEffectDraft
): boolean {
  if (effect.effectKind !== 'applyEffect') return false;
  if (hook !== 'hitByAttack' && hook !== 'allyHitByAttack' && hook !== 'critReceived') {
    return false;
  }
  if (effect.conditions.length > 0 || effect.modifiers.length === 0) return false;
  return effect.modifiers.every((mod) => {
    if (mod.target !== 'ac' || mod.mode !== 'add') return false;
    const raw = mod.value.trim();
    if (!/^[+-]?\d+$/.test(raw)) return false;
    return Number(raw) !== 0;
  });
}

export function canAttackOnlyAcReaction(reaction: ArtifactReactionDraft): boolean {
  return canAttackOnlyAcEffect(reaction.hook, reactionDraftEffects(reaction)[0] ?? reaction);
}

function reactionDurationFromDraft(effect: ArtifactReactionEffectDraft): ItemReactionDuration {
  if (effect.durationKey === 'attack') return { type: 'attack' };
  return effectDurationByKey(effect.durationKey);
}

function reactionDurationKey(duration: ItemReactionDuration | undefined): string {
  if (duration?.type === 'attack') return 'attack';
  return effectDurationKey(duration);
}

function reactionStatusFromDraft(effect: ArtifactReactionEffectDraft): {
  conditions?: ConditionKey[];
  modifiers?: ItemModifierDef[];
  duration?: ItemReactionDuration;
} {
  const conditions = effect.conditions.length ? [...effect.conditions] : undefined;
  const modifiers = effect.modifiers.length ? effect.modifiers.map(reactionModifierToItem) : undefined;
  return {
    ...(conditions ? { conditions } : {}),
    ...(modifiers ? { modifiers } : {}),
    ...(conditions || modifiers ? { duration: reactionDurationFromDraft(effect) } : {}),
  };
}

function reactionEffectToItem(
  effect: ArtifactReactionEffectDraft,
  hook: ArtifactReactionHookKind
): ItemReactionEffect {
  switch (effect.effectKind) {
    case 'reduceDamage': {
      const damageType = effect.reduceDamageType.trim();
      return {
        kind: 'reduceDamage',
        ...(effect.reduceMode === 'half'
          ? { halve: true }
          : effect.reduceMode === 'zero'
            ? { zero: true }
            : { value: parseValue(effect.reduceValue.trim()) }),
        ...(damageType ? { damageType } : {}),
      };
    }
    case 'resistDamage': {
      const damageType = effect.resistDamageType.trim();
      return {
        kind: 'resistDamage',
        mode: effect.resistMode,
        ...(damageType ? { damageType } : {}),
        duration: effectDurationByKey(effect.durationKey),
      };
    }
    case 'takeHit':
      return { kind: 'takeHit' };
    case 'takeDamage':
      return { kind: 'takeDamage' };
    case 'tempHp':
      return { kind: 'tempHp', amount: Math.max(1, Math.round(effect.tempHp)) };
    case 'negateCrit':
      return { kind: 'negateCrit' };
    case 'critProtection': {
      const reduce = effect.critReduceEnabled
        ? {
            ...(effect.critReduceMode === 'half'
              ? { halve: true }
              : effect.critReduceMode === 'zero'
                ? { zero: true }
                : { value: parseValue(effect.critReduceValue.trim()) }),
          }
        : undefined;
      const resist = effect.critResistEnabled
        ? {
            mode: effect.critResistMode,
            ...(effect.critResistDamageType.trim()
              ? { damageType: effect.critResistDamageType.trim() }
              : {}),
            duration: effectDurationByKey(effect.durationKey),
          }
        : undefined;
      return {
        kind: 'critProtection',
        ...(reduce ? { reduce } : {}),
        ...(resist ? { resist } : {}),
      };
    }
    case 'counterAttack':
      return { kind: 'counterAttack' };
    case 'attackResponse': {
      const status = reactionStatusFromDraft(effect);
      const dc = effect.saveDc.trim() ? Math.round(Number(effect.saveDc.trim())) : 10;
      return {
        kind: 'attackResponse',
        ...(effect.hasDamage
          ? { damage: { dice: effect.damageDice.trim(), damageType: effect.damageType } }
          : {}),
        ...(effect.saveEnabled
          ? { save: { ability: effect.saveAbility, dc, ...(effect.saveHalf ? { halfDamage: true } : {}) } }
          : {}),
        ...status,
      };
    }
    case 'applyEffect': {
      const status = reactionStatusFromDraft(effect);
      return {
        kind: 'applyEffect',
        ...status,
        duration: reactionDurationFromDraft(effect),
      };
    }
    case 'targetEffect': {
      const status = reactionStatusFromDraft(effect);
      const dc = effect.saveDc.trim() ? Math.round(Number(effect.saveDc.trim())) : 10;
      return {
        kind: 'targetEffect',
        ...(effect.hasDamage
          ? { damage: { dice: effect.damageDice.trim(), damageType: effect.damageType } }
          : {}),
        ...(effect.saveEnabled
          ? { save: { ability: effect.saveAbility, dc, ...(effect.saveHalf ? { halfDamage: true } : {}) } }
          : {}),
        ...status,
        ...(hook === 'hitWithAttack' && effect.pullEnabled
          ? { pullFeet: Math.max(1, Math.round(effect.pullFeet)) }
          : {}),
      };
    }
    case 'moveTarget': {
      const dc = effect.saveDc.trim() ? Math.round(Number(effect.saveDc.trim())) : 10;
      const pullToBearer = hook === 'enemyLeavesReach' && effect.moveKind === 'pull';
      return {
        kind: 'moveTarget',
        move: effect.moveKind,
        ...(effect.moveKind === 'prone' || pullToBearer
          ? {}
          : { feet: Math.max(1, Math.round(effect.moveFeet)) }),
        ...(!pullToBearer && effect.saveEnabled
          ? { save: { ability: effect.saveAbility, dc } }
          : {}),
      };
    }
    case 'rerollAttack':
      return {
        kind: 'rerollAttack',
        ...(effect.rerollBonus > 0 ? { bonus: Math.round(effect.rerollBonus) } : {}),
        ...(effect.rerollAdvantage ? { advantage: true } : {}),
      };
    case 'addAttackBonus':
      return { kind: 'addAttackBonus', value: parseValue(effect.attackBonus.trim()) };
    case 'redirectAttack':
      return { kind: 'redirectAttack', radiusFeet: Math.max(1, Math.round(effect.redirectRadius)) };
    case 'heal':
      return { kind: 'heal', amount: parseValue(effect.healAmount.trim()) };
    case 'restoreResource':
      return {
        kind: 'restoreResource',
        resource: effect.restoreResource,
        ...(effect.restoreResource === 'use' ? { use: effect.restoreUse.trim() } : {}),
      };
    case 'rerollSave':
      return { kind: 'rerollSave' };
    case 'saveBonus':
      return { kind: 'saveBonus', value: parseValue(effect.saveModifier.trim()) };
    case 'savePenalty':
      return { kind: 'savePenalty', value: parseValue(effect.saveModifier.trim()) };
    case 'saveSuccess':
      return { kind: 'saveSuccess' };
    case 'saveFailure':
      return { kind: 'saveFailure' };
    case 'interruptSpell': {
      const dc = effect.saveDc.trim() ? Math.round(Number(effect.saveDc.trim())) : 10;
      return { kind: 'interruptSpell', dc };
    }
    case 'absorbSpell': {
      if (effect.absorbMode === 'tempHp') {
        return { kind: 'absorbSpell', tempHp: Math.max(1, Math.round(effect.tempHp)) };
      }
      return {
        kind: 'absorbSpell',
        restore: effect.restoreResource,
        ...(effect.restoreResource === 'use' ? { use: effect.restoreUse.trim() } : {}),
      };
    }
    case 'stopMovement': {
      const dc = effect.saveDc.trim() ? Math.round(Number(effect.saveDc.trim())) : 10;
      return {
        kind: 'stopMovement',
        ...(effect.saveEnabled ? { save: { ability: effect.saveAbility, dc } } : {}),
      };
    }
    case 'burst': {
      const dc = effect.saveDc.trim() ? Math.round(Number(effect.saveDc.trim())) : 10;
      const conditions = effect.conditions.length ? [...effect.conditions] : undefined;
      return {
        kind: 'burst',
        radiusFeet: Math.max(1, Math.round(effect.burstRadius)),
        damage: { dice: effect.damageDice.trim(), damageType: effect.damageType },
        ...(effect.saveEnabled
          ? { save: { ability: effect.saveAbility, dc, ...(effect.saveHalf ? { halfDamage: true } : {}) } }
          : {}),
        ...(conditions
          ? { conditions, duration: effectDurationByKey(effect.durationKey) }
          : {}),
      };
    }
    case 'summon':
      return { kind: 'summon', libraryItemId: effect.summonLibraryItemId.trim() };
    case 'empowerNextAttack':
      return {
        kind: 'empowerNextAttack',
        ...(effect.hasDamage
          ? { damage: { dice: effect.damageDice.trim(), damageType: effect.damageType } }
          : {}),
        ...(effect.powerAttackBonus.trim()
          ? { attackBonus: parseValue(effect.powerAttackBonus.trim()) }
          : {}),
        ...(effect.powerAdvantage ? { advantage: true } : {}),
      };
    case 'stayAtOneHp':
      return { kind: 'stayAtOneHp' };
    case 'moveAlly':
      return { kind: 'moveAlly' };
  }
}

function reactionHookFromDraft(reaction: ArtifactReactionDraft): ItemReactionHook {
  if (
    reaction.hook === 'allyHitByAttack' ||
    reaction.hook === 'allyDamaged' ||
    reaction.hook === 'enemySpellCast' ||
    reaction.hook === 'enemyDied' ||
    reaction.hook === 'allyDowned'
  ) {
    return { kind: reaction.hook, radiusFeet: Math.max(1, Math.round(reaction.radiusFeet)) };
  }
  if (reaction.hook === 'damaged') return { kind: 'damaged' };
  if (reaction.hook === 'critReceived') return { kind: 'critReceived' };
  if (reaction.hook === 'hitWithAttack') return { kind: 'hitWithAttack' };
  if (reaction.hook === 'missWithAttack') return { kind: 'missWithAttack' };
  if (reaction.hook === 'missedByAttack') return { kind: 'missedByAttack' };
  if (reaction.hook === 'enemyFumbled') return { kind: 'enemyFumbled' };
  if (reaction.hook === 'critDealt') return { kind: 'critDealt' };
  if (reaction.hook === 'enemyLeavesReach') return { kind: 'enemyLeavesReach' };
  if (reaction.hook === 'saveFailed' || reaction.hook === 'allySaveFailed' || reaction.hook === 'enemySavePassed') {
    const ability = reaction.hookAbility || undefined;
    if (reaction.hook === 'saveFailed') {
      return { kind: 'saveFailed', ...(ability ? { ability } : {}) };
    }
    return {
      kind: reaction.hook,
      radiusFeet: Math.max(1, Math.round(reaction.radiusFeet)),
      ...(ability ? { ability } : {}),
    };
  }
  return { kind: 'hitByAttack' };
}

function reactionDraftToItem(reaction: ArtifactReactionDraft): ItemHookReactionDef {
  const hook: ItemReactionHook = reactionHookFromDraft(reaction);
  const effects = reactionDraftEffects(reaction).map((effect) => reactionEffectToItem(effect, reaction.hook));
  const out: ItemHookReactionDef = {
    id: reaction.id,
    name: reaction.name.trim(),
    hook,
    ...(effects.length === 1 ? { effect: effects[0]! } : { effects }),
  };
  if (reaction.usage === 'charges') out.chargeCost = Math.max(1, Math.round(reaction.chargeCost));
  else if (reaction.usage === 'use') out.use = reaction.id;
  return out;
}

/** Draft конструктора → канонический кастомный предмет (`CUSTOM:`): модификаторы, действия, реакции. */
export function draftToItem(draft: ArtifactDraft): ItemDef {
  const name = draft.name.trim();
  const key = draft.key?.trim() ? draft.key.trim() : customItemKey(name);
  const modifiers = draft.modifiers.map((mod) => draftToModifier(mod, draft.weaponKey || undefined));
  const uses: ItemUseSlotDef[] = [
    ...draft.actions
      .filter((action) => action.usage === 'use')
      .map((action) => ({
        id: action.id,
        name: action.name.trim(),
        max: Math.max(1, Math.round(action.useMax)),
        reset: action.useReset,
      })),
    ...draft.reactions
      .filter((reaction) => reaction.usage === 'use')
      .map((reaction) => ({
        id: reaction.id,
        name: reaction.name.trim(),
        max: Math.max(1, Math.round(reaction.useMax)),
        reset: reaction.useReset,
      })),
  ];
  const activeActions = draft.actions.map(actionDraftToItem);
  const reactions = draft.reactions.map(reactionDraftToItem);
  const charges = draft.charges > 0 ? Math.round(draft.charges) : undefined;
  const armor: ItemArmorDef | undefined =
    draft.slot === 'armor'
      ? {
          category: draft.armorCategory,
          baseAc: Math.max(1, Math.round(draft.armorBaseAc)),
          ...(draft.armorCategory === 'medium'
            ? { dexMax: Math.max(0, Math.round(draft.armorDexMax)) }
            : {}),
          ...(draft.armorStealthDisadvantage ? { stealthDisadvantage: true } : {}),
        }
      : draft.slot === 'shield'
        ? { category: 'shield', baseAc: Math.max(1, Math.round(draft.shieldBaseAc)) }
        : undefined;
  const weaponBonus = Math.round(draft.weaponBonus);
  const weapon: ItemWeaponDef | undefined = draft.weaponKey
    ? {
        weaponKey: draft.weaponKey,
        ...(weaponBonus > 0 ? { bonus: weaponBonus } : {}),
        ...(draft.weaponMagic ? { magic: true } : {}),
        ...(draft.weaponThrownNormal > 0
          ? {
              thrown: {
                normal: Math.round(draft.weaponThrownNormal),
                long: Math.max(
                  Math.round(draft.weaponThrownNormal),
                  Math.round(draft.weaponThrownLong) || Math.round(draft.weaponThrownNormal)
                ),
              },
            }
          : {}),
        ...(draft.weaponReturning && draft.weaponThrownNormal > 0 ? { returning: true } : {}),
        ...(draft.weaponCritThreshold >= 2 && draft.weaponCritThreshold < 20
          ? { critThreshold: Math.round(draft.weaponCritThreshold) }
          : {}),
        ...(draft.weaponAttackAbility ? { attackAbility: draft.weaponAttackAbility } : {}),
        ...(draft.weaponIcon !== 1 ? { icon: draft.weaponIcon } : {}),
        ...(draft.weaponExtraDamage.trim() ? { extraDamage: draft.weaponExtraDamage.trim() } : {}),
      }
    : undefined;
  const light =
    draft.lightBright > 0 || draft.lightDim > 0
      ? {
          bright: Math.max(0, Math.round(draft.lightBright)),
          dim: Math.max(0, Math.round(draft.lightDim)),
          ...(draft.lightSunlight ? { sunlight: true } : {}),
        }
      : undefined;
  const onHit: ItemOnHitDef[] = draft.onHit.map((rider) => {
    const condition = onHitConditionFromDraft(rider);
    const riderName = rider.name.trim();
    const save = rider.saveEnabled
      ? {
          ability: rider.saveAbility,
          dc: Math.max(1, Math.round(rider.saveDc)),
          onFail: {
            ...(riderName ? { name: riderName } : {}),
            duration: { type: 'rounds' as const, rounds: Math.max(1, Math.round(rider.saveDurationRounds)) },
            conditions: [...rider.saveConditions],
          },
        }
      : undefined;
    return {
      id: rider.id,
      ...(riderName ? { name: riderName } : {}),
      ...(rider.charges > 0 ? { charges: [Math.max(1, Math.round(rider.charges))] } : {}),
      ...(condition ? { condition } : {}),
      ...(rider.damageEnabled && rider.damageDice.trim()
        ? {
            damage: {
              dice: rider.damageDice.trim(),
              damageType: rider.damageType || 'force',
              ...(rider.damagePerCharge ? { perCharge: true } : {}),
            },
          }
        : {}),
      ...(rider.heal.trim() ? { heal: rider.heal.trim() } : {}),
      ...(rider.pushFeet > 0 ? { pushFeet: Math.max(5, Math.round(rider.pushFeet)) } : {}),
      ...(rider.pullFeet > 0 ? { pullFeet: Math.max(5, Math.round(rider.pullFeet)) } : {}),
      ...(save ? { save } : {}),
      ...(rider.bonusAction ? { bonusAction: true } : {}),
    };
  });
  const mechanics: ItemDef['mechanics'] = {
    ...(modifiers.length || light
      ? {
          effects: [
            {
              ...(modifiers.length ? { modifiers } : {}),
              ...(light ? { light } : {}),
            },
          ],
        }
      : {}),
    ...(reactions.length ? { reactions } : {}),
    ...(draft.triggers.length ? { triggers: structuredClone(draft.triggers) } : {}),
  };
  return {
    key,
    name,
    source: 'CUSTOM',
    rarity: draft.rarity,
    slot: draft.slot,
    description: draft.description.trim(),
    ...(armor ? { armor } : {}),
    ...(weapon ? { weapon } : {}),
    ...(charges !== undefined ? { charges, chargesReset: draft.chargesReset } : {}),
    ...(uses.length ? { uses } : {}),
    ...(onHit.length ? { onHit } : {}),
    ...(activeActions.length ? { activeActions } : {}),
    mechanics,
  };
}

function actionEffectDurationKey(duration: AutomationEffect['duration'] | undefined): string {
  if (duration?.type === 'untilSave') {
    return duration.timing === 'start' ? 'untilSaveStart' : 'untilSaveEnd';
  }
  return effectDurationKey(duration);
}

function actionToDraft(action: ItemActiveActionDef, uses: Map<string, ItemUseSlotDef>): ArtifactActionDraft {
  const use = action.use ? uses.get(action.use) : undefined;
  const automation = action.automation;
  const targeting = automation?.targeting;
  const area = targeting?.kind === 'area' ? targeting.area : undefined;
  const areaShape: ArtifactAreaShape =
    area?.shape === 'cone' || area?.shape === 'line' ? area.shape : 'sphere';
  const saveEffect = automation?.effects?.find((effect) => effect.conditions?.length);
  return {
    id: action.id,
    name: action.name ?? action.id,
    cost: action.cost,
    kind: action.spellKey ? 'spell' : 'save',
    usage: action.use ? 'use' : action.charges?.length ? 'charges' : 'none',
    chargesCost: action.charges?.[0] ?? 1,
    useMax: use?.max ?? 1,
    useReset: use?.reset ?? 'long',
    spellKey: action.spellKey ?? '',
    dc: action.dc !== undefined ? String(action.dc) : '',
    saveAbility: automation?.save?.ability ?? 'dex',
    targetMode: targeting?.kind === 'area' ? 'area' : 'creature',
    areaShape,
    areaSize: area?.size ?? 20,
    areaWidth: area?.width ?? 5,
    rangeFeet: targeting?.kind === 'creature' || targeting?.kind === 'area' ? targeting.range ?? 30 : 30,
    dice: automation?.damage?.dice ?? '4d6',
    damageType: automation?.damage?.types?.[0] ?? 'fire',
    half: automation?.save?.half === true,
    saveConditions: saveEffect?.conditions ? [...saveEffect.conditions] : [],
    saveConditionDurationKey: saveEffect ? actionEffectDurationKey(saveEffect.duration) : 'round1',
  };
}

function effectToDraft(effect: ItemReactionEffect): ArtifactReactionEffectDraft {
  const out: ArtifactReactionEffectDraft = {
    ...blankArtifactReactionEffectFields(),
    effectKind: effect.kind,
  };
  if (effect.kind === 'reduceDamage') {
    if (effect.zero) out.reduceMode = 'zero';
    else if (effect.halve) out.reduceMode = 'half';
    else {
      out.reduceMode = 'formula';
      out.reduceValue = effect.value === undefined ? '' : String(effect.value);
    }
    out.reduceDamageType = effect.damageType ?? '';
  } else if (effect.kind === 'resistDamage') {
    out.resistMode = effect.mode;
    out.resistDamageType = effect.damageType ?? '';
    out.durationKey = effectDurationKey(effect.duration);
  } else if (effect.kind === 'tempHp') out.tempHp = effect.amount;
  else if (effect.kind === 'critProtection') {
    out.critReduceEnabled = !!effect.reduce;
    if (effect.reduce) {
      if (effect.reduce.zero) out.critReduceMode = 'zero';
      else if (effect.reduce.halve) out.critReduceMode = 'half';
      else {
        out.critReduceMode = 'formula';
        out.critReduceValue = effect.reduce.value === undefined ? '' : String(effect.reduce.value);
      }
    }
    out.critResistEnabled = !!effect.resist;
    if (effect.resist) {
      out.critResistMode = effect.resist.mode;
      out.critResistDamageType = effect.resist.damageType ?? '';
      out.durationKey = effectDurationKey(effect.resist.duration);
    }
  } else if (effect.kind === 'attackResponse' || effect.kind === 'applyEffect' || effect.kind === 'targetEffect') {
    out.conditions = [...(effect.conditions ?? [])];
    out.modifiers = (effect.modifiers ?? []).map(reactionModifierToDraft);
    out.durationKey = reactionDurationKey(effect.duration);
    if (effect.kind === 'attackResponse' || effect.kind === 'targetEffect') {
      out.hasDamage = !!effect.damage;
      if (effect.damage) {
        out.damageDice = effect.damage.dice;
        out.damageType = effect.damage.damageType;
      }
      out.saveEnabled = !!effect.save;
      if (effect.save) {
        out.saveAbility = effect.save.ability;
        out.saveDc = String(effect.save.dc);
        out.saveHalf = effect.save.halfDamage === true;
      }
      if (effect.kind === 'targetEffect' && effect.pullFeet) {
        out.pullEnabled = true;
        out.pullFeet = effect.pullFeet;
      }
    }
  } else if (effect.kind === 'moveTarget') {
    out.moveKind = effect.move;
    out.moveFeet = effect.feet ?? 10;
    out.saveEnabled = !!effect.save;
    if (effect.save) {
      out.saveAbility = effect.save.ability;
      out.saveDc = String(effect.save.dc);
      out.saveHalf = false;
    }
  } else if (effect.kind === 'rerollAttack') {
    out.rerollBonus = effect.bonus ?? 0;
    out.rerollAdvantage = effect.advantage === true;
  } else if (effect.kind === 'addAttackBonus') {
    out.attackBonus = String(effect.value);
  } else if (effect.kind === 'redirectAttack') {
    out.redirectRadius = effect.radiusFeet;
  } else if (effect.kind === 'heal') {
    out.healAmount = String(effect.amount);
  } else if (effect.kind === 'restoreResource') {
    out.restoreResource = effect.resource;
    out.restoreUse = effect.use ?? '';
  } else if (effect.kind === 'saveBonus' || effect.kind === 'savePenalty') {
    out.saveModifier = String(effect.value);
  } else if (effect.kind === 'interruptSpell') {
    out.saveDc = String(effect.dc);
  } else if (effect.kind === 'absorbSpell') {
    if (effect.tempHp !== undefined) {
      out.absorbMode = 'tempHp';
      out.tempHp = effect.tempHp;
    } else {
      out.absorbMode = 'restore';
      out.restoreResource = effect.restore === 'use' ? 'use' : 'charges';
      out.restoreUse = effect.use ?? '';
    }
  } else if (effect.kind === 'stopMovement') {
    out.saveEnabled = !!effect.save;
    if (effect.save) {
      out.saveAbility = effect.save.ability;
      out.saveDc = String(effect.save.dc);
    }
    out.saveHalf = false;
  } else if (effect.kind === 'burst') {
    out.burstRadius = effect.radiusFeet;
    out.damageDice = effect.damage.dice;
    out.damageType = effect.damage.damageType;
    out.saveEnabled = !!effect.save;
    if (effect.save) {
      out.saveAbility = effect.save.ability;
      out.saveDc = String(effect.save.dc);
      out.saveHalf = effect.save.halfDamage === true;
    }
    out.conditions = [...(effect.conditions ?? [])];
    out.durationKey = effectDurationKey(effect.duration);
  } else if (effect.kind === 'summon') {
    out.summonLibraryItemId = effect.libraryItemId;
  } else if (effect.kind === 'empowerNextAttack') {
    out.hasDamage = !!effect.damage;
    if (effect.damage) {
      out.damageDice = effect.damage.dice;
      out.damageType = effect.damage.damageType;
    }
    out.powerAttackBonus = effect.attackBonus === undefined ? '' : String(effect.attackBonus);
    out.powerAdvantage = effect.advantage === true;
  }
  return out;
}

function reactionToDraft(
  reaction: ItemHookReactionDef,
  uses: Map<string, ItemUseSlotDef>
): ArtifactReactionDraft {
  const base = blankArtifactReaction(reaction.id);
  const use = reaction.use ? uses.get(reaction.use) : undefined;
  const mapped = reactionEffects(reaction).map(effectToDraft);
  const first = mapped[0] ?? blankArtifactReactionEffect('hitByAttack');
  return {
    ...base,
    name: reaction.name,
    hook: reaction.hook.kind,
    radiusFeet:
      reaction.hook.kind === 'allyHitByAttack' ||
      reaction.hook.kind === 'allyDamaged' ||
      reaction.hook.kind === 'allySaveFailed' ||
      reaction.hook.kind === 'enemySavePassed' ||
      reaction.hook.kind === 'enemySpellCast' ||
      reaction.hook.kind === 'enemyDied' ||
      reaction.hook.kind === 'allyDowned'
        ? reaction.hook.radiusFeet
        : base.radiusFeet,
    hookAbility:
      (reaction.hook.kind === 'saveFailed' ||
        reaction.hook.kind === 'allySaveFailed' ||
        reaction.hook.kind === 'enemySavePassed') &&
      reaction.hook.ability
        ? reaction.hook.ability
        : '',
    ...first,
    usage: reaction.use ? 'use' : (reaction.chargeCost ?? 0) > 0 ? 'charges' : 'none',
    chargeCost: reaction.chargeCost && reaction.chargeCost > 0 ? reaction.chargeCost : 1,
    useMax: use?.max ?? 1,
    useReset: use?.reset ?? 'long',
    ...(mapped.length > 1 ? { effects: mapped } : {}),
  };
}

/** Канонический кастомный предмет → Draft конструктора (для редактирования). */
export function itemToDraft(item: ItemDef): ArtifactDraft {
  const modifiers: ArtifactModifierDraft[] = [];
  for (const effect of item.mechanics.effects ?? []) {
    for (const mod of effect.modifiers ?? []) modifiers.push(modifierToDraft(mod));
  }
  const uses = new Map((item.uses ?? []).map((use) => [use.id, use]));
  const armor = item.armor;
  const armorCategory: ArtifactArmorCategory =
    armor && (armor.category === 'light' || armor.category === 'medium' || armor.category === 'heavy')
      ? armor.category
      : 'light';
  return {
    key: item.key || undefined,
    name: item.name,
    description: item.description,
    rarity: item.rarity,
    slot: item.slot ?? 'trinket',
    armorCategory,
    armorBaseAc: item.slot === 'armor' && armor && armor.category !== 'shield' ? armor.baseAc : 11,
    armorDexMax: armor?.dexMax ?? 2,
    armorStealthDisadvantage: armor?.stealthDisadvantage === true,
    shieldBaseAc: item.slot === 'shield' && armor ? armor.baseAc : 2,
    weaponKey: item.weapon?.weaponKey ?? '',
    weaponBonus: item.weapon?.bonus ?? 0,
    weaponThrownNormal: item.weapon?.thrown?.normal ?? 0,
    weaponThrownLong: item.weapon?.thrown?.long ?? 0,
    weaponReturning: item.weapon?.returning === true,
    weaponCritThreshold: item.weapon?.critThreshold ?? 20,
    weaponAttackAbility: item.weapon?.attackAbility ?? '',
    weaponIcon: item.weapon?.icon ?? 1,
    weaponExtraDamage: item.weapon?.extraDamage ?? '',
    weaponMagic: item.weapon?.magic === true,
    lightBright: item.mechanics.effects?.find((effect) => effect.light)?.light?.bright ?? 0,
    lightDim: item.mechanics.effects?.find((effect) => effect.light)?.light?.dim ?? 0,
    lightSunlight: item.mechanics.effects?.some((effect) => effect.light?.sunlight === true) === true,
    charges: item.charges ?? 0,
    chargesReset: item.chargesReset ?? 'long',
    modifiers,
    onHit: (item.onHit ?? []).map(onHitToDraft),
    actions: (item.activeActions ?? []).map((action) => actionToDraft(action, uses)),
    reactions: (item.mechanics.reactions ?? []).map((reaction) => reactionToDraft(reaction, uses)),
    triggers: structuredClone(item.mechanics.triggers ?? []),
  };
}

/** Триггер предмета → ActionDef для редактора способностей монстра (и обратно). */
export function triggerToAction(trigger: ItemTriggerDef): ActionDef {
  const ability: MonsterAbilityDef = {
    trigger: trigger.trigger,
    ...(trigger.triggerAbility && trigger.trigger === 'saveFailed'
      ? { triggerAbility: trigger.triggerAbility }
      : {}),
    radius: trigger.radiusFeet,
    side: trigger.side,
    ...(trigger.chargeCost && trigger.chargeCost > 0 ? { chargeCost: trigger.chargeCost } : {}),
    ...(trigger.oncePerTurn ? { oncePerTurn: true } : {}),
    ...(trigger.save ? { save: trigger.save } : {}),
    ...(trigger.dc !== undefined ? { dc: trigger.dc } : {}),
    ...(trigger.damage ? { damage: trigger.damage } : {}),
    ...(trigger.effects?.length ? { effects: trigger.effects } : {}),
    ...(trigger.selfEffects?.length ? { selfEffects: trigger.selfEffects } : {}),
    ...(trigger.tempHp ? { tempHp: trigger.tempHp } : {}),
    ...(trigger.force ? { force: trigger.force } : {}),
  };
  return { id: trigger.id, name: trigger.name ?? '', source: 'monster', costs: [], ability };
}

export function actionToTrigger(action: ActionDef, prev?: ItemTriggerDef): ItemTriggerDef {
  const a = action.ability ?? {};
  const trigger = a.trigger ?? prev?.trigger ?? 'takeDamage';
  return {
    id: action.id,
    ...(action.name.trim() ? { name: action.name.trim() } : {}),
    trigger,
    ...(trigger === 'saveFailed' && a.triggerAbility ? { triggerAbility: a.triggerAbility } : {}),
    radiusFeet: a.radius ?? prev?.radiusFeet ?? 5,
    side: a.side ?? prev?.side ?? 'any',
    ...(a.chargeCost && a.chargeCost > 0 ? { chargeCost: Math.max(1, Math.round(a.chargeCost)) } : {}),
    ...(a.oncePerTurn ? { oncePerTurn: true } : {}),
    ...(a.save ? { save: a.save } : {}),
    ...(a.dc !== undefined ? { dc: a.dc } : {}),
    ...(a.damage ? { damage: a.damage } : {}),
    ...(a.effects?.length ? { effects: a.effects } : {}),
    ...(a.selfEffects?.length ? { selfEffects: a.selfEffects } : {}),
    ...(a.tempHp ? { tempHp: a.tempHp } : {}),
    ...(a.force ? { force: a.force } : {}),
  };
}

export type ArtifactValidationError =
  | 'name'
  | 'empty'
  | 'armor'
  | 'weapon'
  | 'light'
  | 'onHit'
  | 'modifier'
  | 'action'
  | 'reaction'
  | 'trigger';

const ARTIFACT_TRIGGER_KINDS: ItemTriggerDef['trigger'][] = [
  'takeDamage',
  'death',
  'hitByAttack',
  'saveFailed',
];

function validTriggerEffectsList(list: MonsterAbilityEffect[] | undefined): boolean {
  if (!list?.length) return true;
  if (list.length > 6) return false;
  return list.every(
    (effect) =>
      ARTIFACT_CONDITIONS.includes(effect.condition) &&
      EFFECT_DURATION_KEYS.includes(effectDurationKey(effect.duration))
  );
}

function validateTriggerDraft(draft: ArtifactDraft, trigger: ItemTriggerDef): boolean {
  if (!trigger.id || !/^[a-z0-9_-]{1,40}$/i.test(trigger.id)) return false;
  if (trigger.name && trigger.name.trim().length > 80) return false;
  if (!ARTIFACT_TRIGGER_KINDS.includes(trigger.trigger)) return false;
  if (!isIntBetween(trigger.radiusFeet, 5, 300)) return false;
  if (trigger.side !== 'any' && trigger.side !== 'hostile' && trigger.side !== 'ally') return false;
  if (trigger.triggerAbility) {
    if (trigger.trigger !== 'saveFailed' || !ARTIFACT_ABILITIES.includes(trigger.triggerAbility)) return false;
  }
  if (trigger.chargeCost !== undefined) {
    if (!isIntBetween(trigger.chargeCost, 1, 20) || trigger.chargeCost > draft.charges) return false;
  }
  if (trigger.save && !ARTIFACT_ABILITIES.includes(trigger.save.ability)) return false;
  if (trigger.dc !== undefined && !isIntBetween(trigger.dc, 1, 40)) return false;
  if (trigger.damage) {
    const formula = trigger.damage.dice.trim();
    if (!formula) return false;
    try {
      parseDiceExpression(formula);
    } catch {
      return false;
    }
    if (trigger.damage.types?.some((type) => !ARTIFACT_DAMAGE_TYPES.includes(type))) return false;
    if ((trigger.damage.types?.length ?? 0) > 4) return false;
  }
  if (!validTriggerEffectsList(trigger.effects)) return false;
  if (!validTriggerEffectsList(trigger.selfEffects)) return false;
  if (trigger.tempHp !== undefined) {
    const formula = trigger.tempHp.trim();
    if (!formula || formula.length > 40) return false;
    if (!/^\d+$/.test(formula)) {
      try {
        parseDiceExpression(formula);
      } catch {
        return false;
      }
    }
  }
  if (trigger.force) {
    if (trigger.force.kind !== 'push' && trigger.force.kind !== 'pull') return false;
    if (!isIntBetween(trigger.force.feet, 5, 300)) return false;
    if (
      trigger.force.maxSize !== undefined &&
      trigger.force.maxSize !== 'normal' &&
      trigger.force.maxSize !== 'large' &&
      trigger.force.maxSize !== 'huge'
    ) {
      return false;
    }
  }
  const hasEffect =
    !!trigger.damage ||
    !!trigger.effects?.length ||
    !!trigger.selfEffects?.length ||
    !!trigger.tempHp ||
    !!trigger.force;
  return hasEffect;
}

function isIntInRange(raw: string, min: number, max: number): boolean {
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return false;
  const value = Number(text);
  return Number.isInteger(value) && value >= min && value <= max;
}

function isIntBetween(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

function validateActionDraft(draft: ArtifactDraft, action: ArtifactActionDraft): boolean {
  if (!/^[a-z0-9_-]{1,30}$/i.test(action.id)) return false;
  if (!action.name.trim() || action.name.trim().length > 40) return false;
  if (!ARTIFACT_ACTION_COSTS.includes(action.cost)) return false;
  if (!ARTIFACT_ACTION_USAGES.includes(action.usage)) return false;
  if (action.usage === 'charges') {
    if (!isIntBetween(draft.charges, 1, 20)) return false;
    if (!isIntBetween(action.chargesCost, 1, draft.charges)) return false;
  }
  if (action.usage === 'use') {
    if (!isIntBetween(action.useMax, 1, 20)) return false;
    if (!ARTIFACT_RESETS.includes(action.useReset)) return false;
  }
  if (action.kind === 'spell') {
    if (!action.spellKey.trim() || action.spellKey.trim().length > 120) return false;
    if (action.dc.trim() && !isIntInRange(action.dc, 1, 30)) return false;
    return true;
  }
  if (action.kind !== 'save') return false;
  if (!ARTIFACT_ABILITIES.includes(action.saveAbility)) return false;
  if (!isIntInRange(action.dc, 1, 30)) return false;
  if (!isIntBetween(action.rangeFeet, 5, 300)) return false;
  if (!ARTIFACT_TARGET_MODES.includes(action.targetMode)) return false;
  if (action.targetMode === 'area') {
    if (!ARTIFACT_AREA_SHAPES.includes(action.areaShape)) return false;
    if (!isIntBetween(action.areaSize, 5, 300)) return false;
    if (action.areaShape === 'line' && !isIntBetween(action.areaWidth, 5, 60)) return false;
  }
  const formula = action.dice.trim();
  if (!formula) return false;
  try {
    parseDiceExpression(formula);
  } catch {
    return false;
  }
  if (action.saveConditions.some((condition) => !ARTIFACT_CONDITIONS.includes(condition))) return false;
  if (new Set(action.saveConditions).size !== action.saveConditions.length) return false;
  if (!EFFECT_DURATION_KEYS.includes(action.saveConditionDurationKey)) return false;
  return ARTIFACT_DAMAGE_TYPES.includes(action.damageType);
}

function validateReactionModifierDraft(mod: ArtifactReactionModifierDraft): boolean {
  if (!ARTIFACT_REACTION_MODIFIER_TARGETS.includes(mod.target)) return false;
  if (!reactionModifierModes(mod.target).includes(mod.mode)) return false;
  if (!hasValue(mod.mode)) return true;
  const raw = mod.value.trim();
  if (!raw) return false;
  if (/^[+-]?\d+$/.test(raw)) return true;
  try {
    parseDiceExpression(raw);
    return true;
  } catch {
    return false;
  }
}

function validateReactionStatusDraft(reaction: ArtifactReactionDraft): boolean {
  if (reaction.conditions.some((condition) => !ARTIFACT_CONDITIONS.includes(condition))) return false;
  if (reaction.modifiers.length > 6) return false;
  if (reaction.modifiers.some((mod) => !validateReactionModifierDraft(mod))) return false;
  if (reaction.durationKey === 'attack') return canAttackOnlyAcReaction(reaction);
  return EFFECT_DURATION_KEYS.includes(reaction.durationKey);
}

function isValidPositiveFormula(raw: string): boolean {
  const text = raw.trim().replace(/^\+/, '');
  if (!text) return false;
  if (/^\d+$/.test(text)) {
    const value = Number(text);
    return Number.isInteger(value) && value >= 1 && value <= 999;
  }
  try {
    parseDiceExpression(text);
    return true;
  } catch {
    return false;
  }
}

function draftUseIds(draft: ArtifactDraft): Set<string> {
  const ids = new Set<string>();
  for (const action of draft.actions) if (action.usage === 'use') ids.add(action.id);
  for (const reaction of draft.reactions) if (reaction.usage === 'use') ids.add(reaction.id);
  return ids;
}

function validateReactionDraft(draft: ArtifactDraft, reaction: ArtifactReactionDraft): boolean {
  if (!/^[a-z0-9_-]{1,30}$/i.test(reaction.id)) return false;
  if (!reaction.name.trim() || reaction.name.trim().length > 40) return false;
  if (!ARTIFACT_REACTION_HOOKS.includes(reaction.hook)) return false;
  if (
    (reaction.hook === 'allyHitByAttack' ||
      reaction.hook === 'allyDamaged' ||
      reaction.hook === 'allySaveFailed' ||
      reaction.hook === 'enemySavePassed' ||
      reaction.hook === 'enemySpellCast' ||
      reaction.hook === 'enemyDied' ||
      reaction.hook === 'allyDowned') &&
    !isIntBetween(reaction.radiusFeet, 5, 300)
  ) {
    return false;
  }
  if (
    (reaction.hook === 'saveFailed' ||
      reaction.hook === 'allySaveFailed' ||
      reaction.hook === 'enemySavePassed') &&
    reaction.hookAbility !== '' &&
    !ARTIFACT_ABILITIES.includes(reaction.hookAbility)
  ) {
    return false;
  }
  if (!ARTIFACT_ACTION_USAGES.includes(reaction.usage)) return false;
  if (reaction.usage === 'charges') {
    if (!isIntBetween(draft.charges, 1, 20)) return false;
    if (!isIntBetween(reaction.chargeCost, 1, draft.charges)) return false;
  }
  if (reaction.usage === 'use') {
    if (!isIntBetween(reaction.useMax, 1, 20)) return false;
    if (!ARTIFACT_RESETS.includes(reaction.useReset)) return false;
  }
  const effects = reactionDraftEffects(reaction);
  if (!effects.length || effects.length > MAX_ARTIFACT_REACTION_EFFECTS) return false;
  for (const effect of effects) {
    if (!ARTIFACT_REACTION_EFFECTS_BY_HOOK[reaction.hook].includes(effect.effectKind)) return false;
    const view: ArtifactReactionDraft = { ...reaction, ...effect, effects: undefined };
    if (!validateReactionStatusDraft(view)) return false;
    if (!validateSingleReactionEffectDraft(draft, view)) return false;
  }
  return true;
}

function validateSingleReactionEffectDraft(draft: ArtifactDraft, reaction: ArtifactReactionDraft): boolean {
  switch (reaction.effectKind) {
    case 'reduceDamage': {
      if (reaction.reduceDamageType && !ARTIFACT_DAMAGE_TYPES.includes(reaction.reduceDamageType)) return false;
      if (reaction.reduceMode === 'zero' || reaction.reduceMode === 'half') return true;
      if (reaction.reduceMode !== 'formula') return false;
      if (!reaction.reduceValue.trim()) return false;
      if (/^[+-]?\d+$/.test(reaction.reduceValue.trim())) return true;
      try {
        parseDiceExpression(reaction.reduceValue.trim());
        return true;
      } catch {
        return false;
      }
    }
    case 'resistDamage':
      if (reaction.resistMode !== 'resistance' && reaction.resistMode !== 'immunity') return false;
      return !reaction.resistDamageType || ARTIFACT_DAMAGE_TYPES.includes(reaction.resistDamageType);
    case 'takeHit':
    case 'takeDamage':
    case 'negateCrit':
    case 'counterAttack':
      return true;
    case 'tempHp':
      return isIntBetween(reaction.tempHp, 1, 999);
    case 'critProtection': {
      if (!reaction.critReduceEnabled && !reaction.critResistEnabled) return false;
      if (reaction.critReduceEnabled) {
        if (reaction.critReduceMode === 'formula') {
          const raw = reaction.critReduceValue.trim();
          if (!raw) return false;
          if (!/^[+-]?\d+$/.test(raw)) {
            try {
              parseDiceExpression(raw);
            } catch {
              return false;
            }
          }
        } else if (reaction.critReduceMode !== 'half' && reaction.critReduceMode !== 'zero') {
          return false;
        }
      }
      if (reaction.critResistEnabled) {
        if (reaction.critResistMode !== 'resistance' && reaction.critResistMode !== 'immunity') return false;
        if (reaction.critResistDamageType && !ARTIFACT_DAMAGE_TYPES.includes(reaction.critResistDamageType)) {
          return false;
        }
      }
      return true;
    }
    case 'attackResponse': {
      if (!reaction.hasDamage && reaction.conditions.length === 0 && reaction.modifiers.length === 0) {
        return false;
      }
      if (reaction.hasDamage) {
        const formula = reaction.damageDice.trim();
        if (!formula) return false;
        try {
          parseDiceExpression(formula);
        } catch {
          return false;
        }
        if (!ARTIFACT_DAMAGE_TYPES.includes(reaction.damageType)) return false;
      }
      if (reaction.saveEnabled) {
        if (!ARTIFACT_ABILITIES.includes(reaction.saveAbility)) return false;
        if (!isIntInRange(reaction.saveDc, 1, 30)) return false;
      }
      return true;
    }
    case 'applyEffect':
      return reaction.conditions.length > 0 || reaction.modifiers.length > 0;
    case 'targetEffect': {
      if (reaction.pullEnabled && reaction.hook !== 'hitWithAttack') return false;
      if (reaction.pullEnabled && !isIntBetween(reaction.pullFeet, 5, 300)) return false;
      if (!reaction.hasDamage && reaction.conditions.length === 0 && reaction.modifiers.length === 0 && !reaction.pullEnabled) {
        return false;
      }
      if (reaction.hasDamage) {
        const formula = reaction.damageDice.trim();
        if (!formula) return false;
        try {
          parseDiceExpression(formula);
        } catch {
          return false;
        }
        if (!ARTIFACT_DAMAGE_TYPES.includes(reaction.damageType)) return false;
      }
      if (reaction.saveEnabled) {
        if (!ARTIFACT_ABILITIES.includes(reaction.saveAbility)) return false;
        if (!isIntInRange(reaction.saveDc, 1, 30)) return false;
      }
      return true;
    }
    case 'moveTarget': {
      if (!ARTIFACT_REACTION_MOVE_KINDS.includes(reaction.moveKind)) return false;
      if (reaction.hook === 'hitWithAttack' && reaction.moveKind === 'pull') return false;
      const pullToBearer = reaction.hook === 'enemyLeavesReach' && reaction.moveKind === 'pull';
      if (reaction.moveKind !== 'prone' && !pullToBearer && !isIntBetween(reaction.moveFeet, 5, 300)) {
        return false;
      }
      if (!pullToBearer && reaction.saveEnabled) {
        if (!ARTIFACT_ABILITIES.includes(reaction.saveAbility)) return false;
        if (!isIntInRange(reaction.saveDc, 1, 30)) return false;
      }
      return true;
    }
    case 'rerollAttack':
      return isIntBetween(reaction.rerollBonus, 0, 30);
    case 'addAttackBonus':
      return isValidPositiveFormula(reaction.attackBonus);
    case 'redirectAttack':
      return isIntBetween(reaction.redirectRadius, 5, 300);
    case 'heal':
      return isValidPositiveFormula(reaction.healAmount);
    case 'restoreResource': {
      if (!ARTIFACT_RESTORE_RESOURCES.includes(reaction.restoreResource)) return false;
      if (reaction.restoreResource === 'charges') return isIntBetween(draft.charges, 1, 20);
      return draftUseIds(draft).has(reaction.restoreUse.trim());
    }
    case 'rerollSave':
    case 'saveSuccess':
    case 'saveFailure':
      return true;
    case 'saveBonus':
    case 'savePenalty':
      return isValidPositiveFormula(reaction.saveModifier);
    case 'interruptSpell':
      return isIntInRange(reaction.saveDc, 1, 30);
    case 'absorbSpell': {
      if (!ARTIFACT_ABSORB_MODES.includes(reaction.absorbMode)) return false;
      if (reaction.absorbMode === 'tempHp') return isIntBetween(reaction.tempHp, 1, 999);
      if (!ARTIFACT_RESTORE_RESOURCES.includes(reaction.restoreResource)) return false;
      if (reaction.restoreResource === 'charges') return isIntBetween(draft.charges, 1, 20);
      return draftUseIds(draft).has(reaction.restoreUse.trim());
    }
    case 'stopMovement': {
      if (!reaction.saveEnabled) return true;
      return (
        ARTIFACT_ABILITIES.includes(reaction.saveAbility) && isIntInRange(reaction.saveDc, 1, 30)
      );
    }
    case 'burst': {
      if (!isIntBetween(reaction.burstRadius, 5, 300)) return false;
      const formula = reaction.damageDice.trim();
      if (!formula) return false;
      try {
        parseDiceExpression(formula);
      } catch {
        return false;
      }
      if (!ARTIFACT_DAMAGE_TYPES.includes(reaction.damageType)) return false;
      if (
        reaction.conditions.some((condition) => !ARTIFACT_CONDITIONS.includes(condition)) ||
        !EFFECT_DURATION_KEYS.includes(reaction.durationKey)
      ) {
        return false;
      }
      if (reaction.saveEnabled) {
        if (!ARTIFACT_ABILITIES.includes(reaction.saveAbility)) return false;
        if (!isIntInRange(reaction.saveDc, 1, 30)) return false;
      }
      return true;
    }
    case 'summon':
      return (
        reaction.summonLibraryItemId.trim().length > 0 &&
        reaction.summonLibraryItemId.trim().length <= 100
      );
    case 'empowerNextAttack': {
      if (!reaction.hasDamage && !reaction.powerAttackBonus.trim() && !reaction.powerAdvantage) {
        return false;
      }
      if (reaction.hasDamage) {
        const formula = reaction.damageDice.trim();
        if (!formula) return false;
        try {
          parseDiceExpression(formula);
        } catch {
          return false;
        }
        if (!ARTIFACT_DAMAGE_TYPES.includes(reaction.damageType)) return false;
      }
      if (reaction.powerAttackBonus.trim() && !isValidPositiveFormula(reaction.powerAttackBonus)) {
        return false;
      }
      return true;
    }
    case 'stayAtOneHp':
    case 'moveAlly':
      return true;
  }
}

export function validateArtifactDraft(draft: ArtifactDraft): ArtifactValidationError | null {
  if (!draft.name.trim()) return 'name';
  if (draft.slot === 'armor') {
    if (!ARTIFACT_ARMOR_CATEGORIES.includes(draft.armorCategory)) return 'armor';
    if (!isIntBetween(draft.armorBaseAc, 1, 30)) return 'armor';
    if (draft.armorCategory === 'medium' && !isIntBetween(draft.armorDexMax, 0, 10)) return 'armor';
  } else if (draft.slot === 'shield') {
    if (!isIntBetween(draft.shieldBaseAc, 1, 30)) return 'armor';
  }
  if (draft.weaponKey) {
    if (draft.slot !== 'held') return 'weapon';
    const base = WEAPONS.find((weapon) => weapon.key === draft.weaponKey);
    if (!base || base.unarmed) return 'weapon';
    if (!isIntBetween(draft.weaponBonus, 0, 5)) return 'weapon';
    if (typeof draft.weaponMagic !== 'boolean') return 'weapon';
    if (!isIntBetween(draft.weaponThrownNormal, 0, 600)) return 'weapon';
    if (!isIntBetween(draft.weaponThrownLong, 0, 1200)) return 'weapon';
    if (draft.weaponThrownNormal === 0 && draft.weaponThrownLong > 0) return 'weapon';
    if (draft.weaponThrownNormal > 0 && draft.weaponThrownLong < draft.weaponThrownNormal) return 'weapon';
    if (draft.weaponReturning && draft.weaponThrownNormal <= 0) return 'weapon';
    if (!isIntBetween(draft.weaponCritThreshold, 2, 20)) return 'weapon';
    if (draft.weaponAttackAbility && !ARTIFACT_ABILITIES.includes(draft.weaponAttackAbility)) return 'weapon';
    if (draft.weaponIcon !== 1 && draft.weaponIcon !== 2 && draft.weaponIcon !== 3) return 'weapon';
    if (draft.weaponExtraDamage.trim()) {
      try {
        parseDiceExpression(draft.weaponExtraDamage.trim());
      } catch {
        return 'weapon';
      }
    }
  }
  if (!isIntBetween(draft.lightBright, 0, 600) || !isIntBetween(draft.lightDim, 0, 600)) return 'light';
  if (draft.lightDim > 0 && draft.lightBright <= 0) return 'light';
  if (
    draft.modifiers.length === 0 &&
    draft.actions.length === 0 &&
    draft.reactions.length === 0 &&
    draft.triggers.length === 0 &&
    draft.onHit.length === 0 &&
    !draft.weaponKey &&
    draft.lightBright <= 0 &&
    draft.lightDim <= 0 &&
    draft.slot !== 'armor' &&
    draft.slot !== 'shield'
  ) {
    return 'empty';
  }
  if (draft.onHit.length > MAX_ARTIFACT_ONHIT) return 'onHit';
  if (draft.onHit.length > 0 && (!draft.weaponKey || draft.slot !== 'held')) return 'onHit';
  const onHitIds = new Set<string>();
  for (const rider of draft.onHit) {
    if (!rider.id || onHitIds.has(rider.id)) return 'onHit';
    onHitIds.add(rider.id);
    if (!isIntBetween(rider.charges, 0, 20)) return 'onHit';
    if (rider.charges > 0 && (draft.charges <= 0 || rider.charges > draft.charges)) return 'onHit';
    if (rider.critMode !== '' && rider.critMode !== 'any' && rider.critMode !== 'nat20') return 'onHit';
    if (rider.targetTypeMode !== '' && rider.targetTypeMode !== 'only' && rider.targetTypeMode !== 'except') {
      return 'onHit';
    }
    if (rider.targetTypeMode && rider.targetTypes.length === 0) return 'onHit';
    if (rider.targetTypes.some((type) => !ARTIFACT_CREATURE_TYPES.includes(type))) return 'onHit';
    if (!isIntBetween(rider.pushFeet, 0, 120) || !isIntBetween(rider.pullFeet, 0, 120)) return 'onHit';
    if (rider.pushFeet > 0 && rider.pullFeet > 0) return 'onHit';
    const hasEffect =
      (rider.damageEnabled && rider.damageDice.trim()) ||
      rider.heal.trim() ||
      rider.pushFeet > 0 ||
      rider.pullFeet > 0 ||
      rider.saveEnabled;
    if (!hasEffect) return 'onHit';
    if (rider.damageEnabled && rider.damageDice.trim()) {
      try {
        parseDiceExpression(rider.damageDice.trim());
      } catch {
        return 'onHit';
      }
      if (!ARTIFACT_DAMAGE_TYPES.includes(rider.damageType)) return 'onHit';
      if (rider.damagePerCharge && rider.charges <= 0) return 'onHit';
    }
    if (rider.heal.trim()) {
      try {
        parseDiceExpression(rider.heal.trim());
      } catch {
        return 'onHit';
      }
    }
    if (rider.saveEnabled) {
      if (!ARTIFACT_ABILITIES.includes(rider.saveAbility)) return 'onHit';
      if (!isIntBetween(rider.saveDc, 1, 40)) return 'onHit';
      if (!isIntBetween(rider.saveDurationRounds, 1, 600)) return 'onHit';
      if (!rider.saveConditions.length) return 'onHit';
      if (rider.saveConditions.some((condition) => !ARTIFACT_CONDITIONS.includes(condition))) return 'onHit';
    }
  }
  if (draft.modifiers.length > 8) return 'modifier';
  for (const mod of draft.modifiers) {
    if (!ARTIFACT_MODIFIER_TARGETS.includes(mod.target)) return 'modifier';
    // Оружейные фильтры (тип цели, крит-бонус) доступны только оружию предмета.
    if (mod.targetTypeMode && !draft.weaponKey) return 'modifier';
    if (mod.critMode && (!draft.weaponKey || mod.target !== 'damageBonus')) return 'modifier';
    if (mod.targetTypeMode !== '' && mod.targetTypeMode !== 'only' && mod.targetTypeMode !== 'except') {
      return 'modifier';
    }
    if (mod.critMode !== '' && mod.critMode !== 'crit' && mod.critMode !== 'nat20') return 'modifier';
    if (mod.targetTypeMode && mod.targetTypes.length === 0) return 'modifier';
    if (mod.targetTypes.some((type) => !ARTIFACT_CREATURE_TYPES.includes(type))) return 'modifier';
    if (!artifactModesFor(mod.target).includes(mod.mode)) return 'modifier';
    if (hasValue(mod.mode)) {
      const raw = mod.value.trim();
      if (!raw) return 'modifier';
      if (!/^[+-]?\d+$/.test(raw)) {
        try {
          parseDiceExpression(raw);
        } catch {
          return 'modifier';
        }
      }
    }
    if (mod.target === 'save' && mod.saveAbility && !ARTIFACT_ABILITIES.includes(mod.saveAbility)) {
      return 'modifier';
    }
    if (mod.target === 'check') {
      if (mod.checkKind === 'ability' && !ARTIFACT_ABILITIES.includes(mod.checkAbility as AbilityKey)) {
        return 'modifier';
      }
      if (mod.checkKind === 'skill' && !ARTIFACT_SKILLS.includes(mod.checkSkill)) return 'modifier';
    }
    if (mod.target === 'damageDefense' || mod.target === 'damageBonus') {
      if (mod.damageType && !ARTIFACT_DAMAGE_TYPES.includes(mod.damageType)) return 'modifier';
    }
  }
  if (!isIntBetween(draft.charges, 0, 20)) return 'action';
  if (!ARTIFACT_RESETS.includes(draft.chargesReset)) return 'action';
  if (draft.actions.length > MAX_ARTIFACT_ACTIONS) return 'action';
  const ids = new Set<string>();
  for (const action of draft.actions) {
    if (ids.has(action.id)) return 'action';
    ids.add(action.id);
    if (!validateActionDraft(draft, action)) return 'action';
  }
  if (draft.reactions.length > MAX_ARTIFACT_REACTIONS) return 'reaction';
  for (const reaction of draft.reactions) {
    if (ids.has(reaction.id)) return 'reaction';
    ids.add(reaction.id);
    if (!validateReactionDraft(draft, reaction)) return 'reaction';
  }
  const usesCount =
    draft.actions.filter((action) => action.usage === 'use').length +
    draft.reactions.filter((reaction) => reaction.usage === 'use').length;
  if (usesCount > MAX_ARTIFACT_USES) return 'reaction';
  if (draft.triggers.length > 6) return 'trigger';
  for (const trigger of draft.triggers) {
    if (ids.has(trigger.id)) return 'trigger';
    ids.add(trigger.id);
    if (!validateTriggerDraft(draft, trigger)) return 'trigger';
  }
  return null;
}
