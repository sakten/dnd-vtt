import type {
  AbilityKey,
  ActionTargeting,
  AreaSpec,
  ConditionKey,
  ItemActiveActionDef,
  ItemActionAutomationDef,
  ItemArmorDef,
  ItemDef,
  ItemHookReactionDef,
  ItemModifierDef,
  ItemRarity,
  ItemReactionDuration,
  ItemReactionEffect,
  ItemReactionHook,
  ItemSlot,
  ItemUseSlotDef,
  Modifier,
  ModifierFilter,
  ModifierMode,
  ModifierTarget,
} from 'shared/domain';
import { ABILITIES, DAMAGE_TYPES, SKILLS, parseDiceExpression } from 'shared';
import { CONDITION_KEYS, customItemKey } from 'shared/rules';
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
}

export const ARTIFACT_ACTION_COSTS = ['action', 'bonus', 'free'] as const;
export const ARTIFACT_ACTION_KINDS = ['save', 'spell'] as const;
export const ARTIFACT_ACTION_USAGES = ['none', 'charges', 'use'] as const;
export const ARTIFACT_RESETS = ['short', 'long'] as const;
export const ARTIFACT_AREA_SHAPES = ['sphere', 'cone', 'line'] as const;
export const ARTIFACT_TARGET_MODES = ['creature', 'area'] as const;
export const MAX_ARTIFACT_ACTIONS = 6;
export const MAX_ARTIFACT_REACTIONS = 6;
export const MAX_ARTIFACT_USES = 8;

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

export interface ArtifactReactionDraft {
  id: string;
  name: string;
  hook: ArtifactReactionHookKind;
  /** Радиус для хуков с радиусом, футы. */
  radiusFeet: number;
  /** Необязательный фильтр характеристики для хуков спасбросков. */
  hookAbility: AbilityKey | '';
  /** Бонус/штраф к спасброску (число или формула). */
  saveModifier: string;
  effectKind: ArtifactReactionEffectKind;
  usage: ArtifactUseMode;
  chargeCost: number;
  useMax: number;
  useReset: ArtifactReset;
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
  charges: number;
  chargesReset: ArtifactReset;
  modifiers: ArtifactModifierDraft[];
  actions: ArtifactActionDraft[];
  reactions: ArtifactReactionDraft[];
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
  };
}

export function nextArtifactActionId(actions: readonly Pick<ArtifactActionDraft, 'id'>[]): string {
  const ids = new Set(actions.map((action) => action.id));
  for (let n = 1; ; n += 1) {
    const id = `action-${n}`;
    if (!ids.has(id)) return id;
  }
}

export function blankArtifactReaction(id: string): ArtifactReactionDraft {
  return {
    id,
    name: '',
    hook: 'hitByAttack',
    radiusFeet: 5,
    hookAbility: '',
    saveModifier: '2',
    effectKind: 'applyEffect',
    usage: 'none',
    chargeCost: 1,
    useMax: 1,
    useReset: 'long',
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
    charges: 0,
    chargesReset: 'long',
    modifiers: [],
    actions: [],
    reactions: [],
  };
}

function parseValue(raw: string): number | string {
  const text = raw.trim();
  return /^[+-]?\d+$/.test(text) ? Number(text) : text;
}

function hasValue(mode: ModifierMode): boolean {
  return mode === 'add' || mode === 'multiply' || mode === 'set';
}

export function draftToModifier(mod: ArtifactModifierDraft): Omit<Modifier, 'id'> {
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
export function canAttackOnlyAcReaction(reaction: ArtifactReactionDraft): boolean {
  if (reaction.effectKind !== 'applyEffect') return false;
  if (reaction.hook !== 'hitByAttack' && reaction.hook !== 'allyHitByAttack' && reaction.hook !== 'critReceived') {
    return false;
  }
  if (reaction.conditions.length > 0 || reaction.modifiers.length === 0) return false;
  return reaction.modifiers.every((mod) => {
    if (mod.target !== 'ac' || mod.mode !== 'add') return false;
    const raw = mod.value.trim();
    if (!/^[+-]?\d+$/.test(raw)) return false;
    return Number(raw) !== 0;
  });
}

function reactionDurationFromDraft(reaction: ArtifactReactionDraft): ItemReactionDuration {
  if (reaction.durationKey === 'attack') return { type: 'attack' };
  return effectDurationByKey(reaction.durationKey);
}

function reactionDurationKey(duration: ItemReactionDuration | undefined): string {
  if (duration?.type === 'attack') return 'attack';
  return effectDurationKey(duration);
}

function reactionStatusFromDraft(reaction: ArtifactReactionDraft): {
  conditions?: ConditionKey[];
  modifiers?: ItemModifierDef[];
  duration?: ItemReactionDuration;
} {
  const conditions = reaction.conditions.length ? [...reaction.conditions] : undefined;
  const modifiers = reaction.modifiers.length ? reaction.modifiers.map(reactionModifierToItem) : undefined;
  return {
    ...(conditions ? { conditions } : {}),
    ...(modifiers ? { modifiers } : {}),
    ...(conditions || modifiers ? { duration: reactionDurationFromDraft(reaction) } : {}),
  };
}

function reactionEffectFromDraft(reaction: ArtifactReactionDraft): ItemReactionEffect {
  switch (reaction.effectKind) {
    case 'reduceDamage': {
      const damageType = reaction.reduceDamageType.trim();
      return {
        kind: 'reduceDamage',
        ...(reaction.reduceMode === 'half'
          ? { halve: true }
          : reaction.reduceMode === 'zero'
            ? { zero: true }
            : { value: parseValue(reaction.reduceValue.trim()) }),
        ...(damageType ? { damageType } : {}),
      };
    }
    case 'resistDamage': {
      const damageType = reaction.resistDamageType.trim();
      return {
        kind: 'resistDamage',
        mode: reaction.resistMode,
        ...(damageType ? { damageType } : {}),
        duration: effectDurationByKey(reaction.durationKey),
      };
    }
    case 'takeHit':
      return { kind: 'takeHit' };
    case 'takeDamage':
      return { kind: 'takeDamage' };
    case 'tempHp':
      return { kind: 'tempHp', amount: Math.max(1, Math.round(reaction.tempHp)) };
    case 'negateCrit':
      return { kind: 'negateCrit' };
    case 'critProtection': {
      const reduce = reaction.critReduceEnabled
        ? {
            ...(reaction.critReduceMode === 'half'
              ? { halve: true }
              : reaction.critReduceMode === 'zero'
                ? { zero: true }
                : { value: parseValue(reaction.critReduceValue.trim()) }),
          }
        : undefined;
      const resist = reaction.critResistEnabled
        ? {
            mode: reaction.critResistMode,
            ...(reaction.critResistDamageType.trim()
              ? { damageType: reaction.critResistDamageType.trim() }
              : {}),
            duration: effectDurationByKey(reaction.durationKey),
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
      const status = reactionStatusFromDraft(reaction);
      const dc = reaction.saveDc.trim() ? Math.round(Number(reaction.saveDc.trim())) : 10;
      return {
        kind: 'attackResponse',
        ...(reaction.hasDamage
          ? { damage: { dice: reaction.damageDice.trim(), damageType: reaction.damageType } }
          : {}),
        ...(reaction.saveEnabled
          ? { save: { ability: reaction.saveAbility, dc, ...(reaction.saveHalf ? { halfDamage: true } : {}) } }
          : {}),
        ...status,
      };
    }
    case 'applyEffect': {
      const status = reactionStatusFromDraft(reaction);
      return {
        kind: 'applyEffect',
        ...status,
        duration: reactionDurationFromDraft(reaction),
      };
    }
    case 'targetEffect': {
      const status = reactionStatusFromDraft(reaction);
      const dc = reaction.saveDc.trim() ? Math.round(Number(reaction.saveDc.trim())) : 10;
      return {
        kind: 'targetEffect',
        ...(reaction.hasDamage
          ? { damage: { dice: reaction.damageDice.trim(), damageType: reaction.damageType } }
          : {}),
        ...(reaction.saveEnabled
          ? { save: { ability: reaction.saveAbility, dc, ...(reaction.saveHalf ? { halfDamage: true } : {}) } }
          : {}),
        ...status,
        ...(reaction.hook === 'hitWithAttack' && reaction.pullEnabled
          ? { pullFeet: Math.max(1, Math.round(reaction.pullFeet)) }
          : {}),
      };
    }
    case 'moveTarget': {
      const dc = reaction.saveDc.trim() ? Math.round(Number(reaction.saveDc.trim())) : 10;
      const pullToBearer = reaction.hook === 'enemyLeavesReach' && reaction.moveKind === 'pull';
      return {
        kind: 'moveTarget',
        move: reaction.moveKind,
        ...(reaction.moveKind === 'prone' || pullToBearer
          ? {}
          : { feet: Math.max(1, Math.round(reaction.moveFeet)) }),
        ...(!pullToBearer && reaction.saveEnabled
          ? { save: { ability: reaction.saveAbility, dc } }
          : {}),
      };
    }
    case 'rerollAttack':
      return {
        kind: 'rerollAttack',
        ...(reaction.rerollBonus > 0 ? { bonus: Math.round(reaction.rerollBonus) } : {}),
        ...(reaction.rerollAdvantage ? { advantage: true } : {}),
      };
    case 'addAttackBonus':
      return { kind: 'addAttackBonus', value: parseValue(reaction.attackBonus.trim()) };
    case 'redirectAttack':
      return { kind: 'redirectAttack', radiusFeet: Math.max(1, Math.round(reaction.redirectRadius)) };
    case 'heal':
      return { kind: 'heal', amount: parseValue(reaction.healAmount.trim()) };
    case 'restoreResource':
      return {
        kind: 'restoreResource',
        resource: reaction.restoreResource,
        ...(reaction.restoreResource === 'use' ? { use: reaction.restoreUse.trim() } : {}),
      };
    case 'rerollSave':
      return { kind: 'rerollSave' };
    case 'saveBonus':
      return { kind: 'saveBonus', value: parseValue(reaction.saveModifier.trim()) };
    case 'savePenalty':
      return { kind: 'savePenalty', value: parseValue(reaction.saveModifier.trim()) };
    case 'saveSuccess':
      return { kind: 'saveSuccess' };
    case 'saveFailure':
      return { kind: 'saveFailure' };
    case 'interruptSpell': {
      const dc = reaction.saveDc.trim() ? Math.round(Number(reaction.saveDc.trim())) : 10;
      return { kind: 'interruptSpell', dc };
    }
    case 'absorbSpell': {
      if (reaction.absorbMode === 'tempHp') {
        return { kind: 'absorbSpell', tempHp: Math.max(1, Math.round(reaction.tempHp)) };
      }
      return {
        kind: 'absorbSpell',
        restore: reaction.restoreResource,
        ...(reaction.restoreResource === 'use' ? { use: reaction.restoreUse.trim() } : {}),
      };
    }
    case 'stopMovement': {
      const dc = reaction.saveDc.trim() ? Math.round(Number(reaction.saveDc.trim())) : 10;
      return {
        kind: 'stopMovement',
        ...(reaction.saveEnabled ? { save: { ability: reaction.saveAbility, dc } } : {}),
      };
    }
    case 'burst': {
      const dc = reaction.saveDc.trim() ? Math.round(Number(reaction.saveDc.trim())) : 10;
      const conditions = reaction.conditions.length ? [...reaction.conditions] : undefined;
      return {
        kind: 'burst',
        radiusFeet: Math.max(1, Math.round(reaction.burstRadius)),
        damage: { dice: reaction.damageDice.trim(), damageType: reaction.damageType },
        ...(reaction.saveEnabled
          ? { save: { ability: reaction.saveAbility, dc, ...(reaction.saveHalf ? { halfDamage: true } : {}) } }
          : {}),
        ...(conditions
          ? { conditions, duration: effectDurationByKey(reaction.durationKey) }
          : {}),
      };
    }
    case 'summon':
      return { kind: 'summon', libraryItemId: reaction.summonLibraryItemId.trim() };
    case 'empowerNextAttack':
      return {
        kind: 'empowerNextAttack',
        ...(reaction.hasDamage
          ? { damage: { dice: reaction.damageDice.trim(), damageType: reaction.damageType } }
          : {}),
        ...(reaction.powerAttackBonus.trim()
          ? { attackBonus: parseValue(reaction.powerAttackBonus.trim()) }
          : {}),
        ...(reaction.powerAdvantage ? { advantage: true } : {}),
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
  const out: ItemHookReactionDef = {
    id: reaction.id,
    name: reaction.name.trim(),
    hook,
    effect: reactionEffectFromDraft(reaction),
  };
  if (reaction.usage === 'charges') out.chargeCost = Math.max(1, Math.round(reaction.chargeCost));
  else if (reaction.usage === 'use') out.use = reaction.id;
  return out;
}

/** Draft конструктора → канонический кастомный предмет (`CUSTOM:`): модификаторы, действия, реакции. */
export function draftToItem(draft: ArtifactDraft): ItemDef {
  const name = draft.name.trim();
  const key = draft.key?.trim() ? draft.key.trim() : customItemKey(name);
  const modifiers = draft.modifiers.map(draftToModifier);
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
  const mechanics: ItemDef['mechanics'] = {
    ...(modifiers.length ? { effects: [{ modifiers }] } : {}),
    ...(reactions.length ? { reactions } : {}),
  };
  return {
    key,
    name,
    source: 'CUSTOM',
    rarity: draft.rarity,
    slot: draft.slot,
    description: draft.description.trim(),
    ...(armor ? { armor } : {}),
    ...(charges !== undefined ? { charges, chargesReset: draft.chargesReset } : {}),
    ...(uses.length ? { uses } : {}),
    ...(activeActions.length ? { activeActions } : {}),
    mechanics,
  };
}

function actionToDraft(action: ItemActiveActionDef, uses: Map<string, ItemUseSlotDef>): ArtifactActionDraft {
  const use = action.use ? uses.get(action.use) : undefined;
  const automation = action.automation;
  const targeting = automation?.targeting;
  const area = targeting?.kind === 'area' ? targeting.area : undefined;
  const areaShape: ArtifactAreaShape =
    area?.shape === 'cone' || area?.shape === 'line' ? area.shape : 'sphere';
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
  };
}

function reactionToDraft(
  reaction: ItemHookReactionDef,
  uses: Map<string, ItemUseSlotDef>
): ArtifactReactionDraft {
  const base = blankArtifactReaction(reaction.id);
  const effect = reaction.effect;
  const use = reaction.use ? uses.get(reaction.use) : undefined;
  const out: ArtifactReactionDraft = {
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
    effectKind: effect.kind === 'acBonus' ? 'applyEffect' : effect.kind,
    usage: reaction.use ? 'use' : (reaction.chargeCost ?? 0) > 0 ? 'charges' : 'none',
    chargeCost: reaction.chargeCost && reaction.chargeCost > 0 ? reaction.chargeCost : 1,
    useMax: use?.max ?? 1,
    useReset: use?.reset ?? 'long',
  };
  if (effect.kind === 'acBonus') {
    // Старые предметы с отдельной «Защитой КЗ» открываются как эффект с модификатором КЗ на эту атаку.
    out.modifiers = [{ target: 'ac', mode: 'add', value: String(effect.amount) }];
    out.durationKey = 'attack';
  } else if (effect.kind === 'reduceDamage') {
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
    charges: item.charges ?? 0,
    chargesReset: item.chargesReset ?? 'long',
    modifiers,
    actions: (item.activeActions ?? []).map((action) => actionToDraft(action, uses)),
    reactions: (item.mechanics.reactions ?? []).map((reaction) => reactionToDraft(reaction, uses)),
  };
}

export type ArtifactValidationError = 'name' | 'empty' | 'armor' | 'modifier' | 'action' | 'reaction';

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
  if (!ARTIFACT_REACTION_EFFECTS_BY_HOOK[reaction.hook].includes(reaction.effectKind)) return false;
  if (!ARTIFACT_ACTION_USAGES.includes(reaction.usage)) return false;
  if (reaction.usage === 'charges') {
    if (!isIntBetween(draft.charges, 1, 20)) return false;
    if (!isIntBetween(reaction.chargeCost, 1, draft.charges)) return false;
  }
  if (reaction.usage === 'use') {
    if (!isIntBetween(reaction.useMax, 1, 20)) return false;
    if (!ARTIFACT_RESETS.includes(reaction.useReset)) return false;
  }
  if (!validateReactionStatusDraft(reaction)) return false;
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
  if (
    draft.modifiers.length === 0 &&
    draft.actions.length === 0 &&
    draft.reactions.length === 0 &&
    draft.slot !== 'armor' &&
    draft.slot !== 'shield'
  ) {
    return 'empty';
  }
  if (draft.modifiers.length > 8) return 'modifier';
  for (const mod of draft.modifiers) {
    if (!ARTIFACT_MODIFIER_TARGETS.includes(mod.target)) return 'modifier';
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
  return null;
}
