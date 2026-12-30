import type {
  AbilityKey,
  AbilityTriggerKind,
  ActionTargeting,
  AreaSpec,
  ArmorCategory,
  AutomationDef,
  AutomationEffect,
  ConditionKey,
  EffectDuration,
  GrantedAction,
  ItemActionAutomationDef,
  ItemActiveActionDef,
  ItemArmorDef,
  ItemDef,
  ItemHookReactionDef,
  ItemOnHitConditionDef,
  ItemOnHitDef,
  ItemRarity,
  ItemReactionDuration,
  ItemReactionEffect,
  ItemReactionHook,
  ItemReactionStatusDef,
  ItemSlot,
  ItemSpellEffectDef,
  ItemTriggerDef,
  ItemUseDef,
  ItemUseEffectDef,
  ItemUseSlotDef,
  ItemWeaponDef,
  ItemEffectDef,
  Modifier,
  ModifierFilter,
  ModifierMode,
  ModifierTarget,
  MonsterAbilityEffect,
  MonsterAbilityForce,
  TriggerInstance,
} from 'shared/domain';
import { modifierModeAllowed } from 'shared/domain';
import spellData from 'shared/spellsData';
import { CREATURE_TYPES, DAMAGE_TYPES, parseDiceExpression } from 'shared';
import {
  CONDITION_KEYS,
  CUSTOM_ITEM_DESCRIPTION_MAX,
  CUSTOM_ITEM_PREFIX,
  POTION_SPELL_EFFECTS,
  potionSpellEffectOption,
  weaponByKey,
} from 'shared/rules';

/**
 * Кастомные зелья комнаты (`room.customItems`, ключ `CUSTOM:`): запись `ItemDef`
 * с `use.effects`/`use.spellEffects` (произвольная комбинация компонентов конструктора).
 * Импорт/сохранение — только DM; здесь строгая валидация и пересборка полей по белому списку.
 */

const ABILITY_KEYS: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const RARITIES: ItemRarity[] = ['common', 'uncommon', 'rare', 'very rare', 'legendary'];
const ARTIFACT_RARITIES: ItemRarity[] = [...RARITIES, 'artifact'];
const ITEM_SLOTS: ItemSlot[] = [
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
const COSTS = ['action', 'bonus', 'free'] as const;
const MOD_TARGETS: ModifierTarget[] = [
  'attack',
  'damage',
  'ac',
  'save',
  'check',
  'speed',
  'initiative',
  'maxHp',
  'spellDc',
  'spellAttack',
  'extraActions',
  'extraBonusActions',
  'reach',
];
const MOD_TARGETS_ARTIFACT: ModifierTarget[] = MOD_TARGETS.filter((target) => target !== 'spellAttack');
const MOD_MODES: ModifierMode[] = ['add', 'multiply', 'set', 'advantage', 'disadvantage', 'resistance', 'immunity', 'vulnerability'];
const BREAK_TRIGGERS = new Set(['ownAttackRoll', 'ownSpellCast', 'ownDamageDealt']);
const CONDITION_SET = new Set<string>(CONDITION_KEYS.filter((key) => key !== 'dead' && key !== 'custom' && key !== 'surrounded'));
const DAMAGE_SET = new Set<string>(DAMAGE_TYPES.map((type) => type.key));
const SPELL_KEYS = new Set<string>(POTION_SPELL_EFFECTS.map((option) => option.key));
const CANON_SPELL_KEYS = new Set<string>(spellData.spells.map((spell) => spell.key));
const ACTION_ID_RE = /^[a-z0-9_-]+$/i;
const MAX_ARTIFACT_ACTIONS = 6;
const MAX_ARTIFACT_REACTIONS = 6;
const MAX_ARTIFACT_REACTION_EFFECTS = 4;
const MAX_ARTIFACT_USES = 8;
const AREA_SHAPES = new Set(['sphere', 'cone', 'line']);
const REACTION_EFFECTS_BY_HOOK: Record<ItemReactionHook['kind'], string[]> = {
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

function bad(what: string): never {
  throw new Error(`Кастомный предмет: ${what}`);
}

function rec(value: unknown, what: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad(`${what} — объект`);
  return value as Record<string, unknown>;
}

function text(value: unknown, what: string, max = 200): string {
  if (typeof value !== 'string' || !value.trim()) bad(`${what} — непустая строка обязательна`);
  const trimmed = value.trim();
  if (trimmed.length > max) bad(`${what} длиннее ${max} символов`);
  return trimmed;
}

function intIn(value: unknown, what: string, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || Math.round(n) !== n || n < min || n > max) bad(`${what} — целое ${min}..${max}`);
  return Math.round(n);
}

function dice(value: unknown, what: string): string {
  const textValue = text(value, what, 40);
  try {
    parseDiceExpression(textValue);
  } catch {
    bad(`${what} — некорректная формула костей`);
  }
  return textValue;
}

function ability(value: unknown, what: string): AbilityKey {
  const key = text(value, what, 10);
  if (!ABILITY_KEYS.includes(key as AbilityKey)) bad(`${what} — неизвестная характеристика`);
  return key as AbilityKey;
}

function conditionList(value: unknown, what: string): ConditionKey[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) bad(`${what} — массив`);
  const out: ConditionKey[] = [];
  for (const entry of value.slice(0, 8)) {
    const key = text(entry, `${what}[]`, 30);
    if (!CONDITION_SET.has(key) || out.includes(key as ConditionKey)) bad(`${what}: состояние ${key}`);
    out.push(key as ConditionKey);
  }
  return out.length ? out : undefined;
}

function filter(value: unknown, what: string): ModifierFilter | undefined {
  const r = rec(value, what);
  const out: ModifierFilter = {};
  if (r.attackType !== undefined) {
    const attackType = text(r.attackType, `${what}.attackType`, 10);
    if (attackType !== 'melee' && attackType !== 'ranged') bad(`${what}.attackType: ${attackType}`);
    out.attackType = attackType;
  }
  if (r.damageType !== undefined) {
    const type = text(r.damageType, `${what}.damageType`, 30);
    if (!DAMAGE_SET.has(type)) bad(`${what}.damageType: тип ${type}`);
    out.damageType = type;
  }
  if (r.ability !== undefined) out.ability = ability(r.ability, `${what}.ability`);
  if (r.skill !== undefined && typeof r.skill === 'string' && r.skill.trim()) out.skill = r.skill.trim().slice(0, 30);
  if (r.unarmed !== undefined) out.unarmed = r.unarmed === true;
  if (r.weapon !== undefined) out.weapon = r.weapon === true;
  if (r.magical !== undefined) out.magical = r.magical === true;
  if (r.weaponKey !== undefined) {
    const key = text(r.weaponKey, `${what}.weaponKey`, 80);
    if (!weaponByKey(key)) bad(`${what}.weaponKey: неизвестное оружие ${key}`);
    out.weaponKey = key;
  }
  const creatureTypeList = (value: unknown, field: string): string[] | undefined => {
    if (value === undefined) return undefined;
    if (!Array.isArray(value) || value.length === 0 || value.length > 14) bad(`${what}.${field} — массив 1..14`);
    const outTypes = value.map((entry) => text(entry, `${what}.${field}[]`, 30));
    if (outTypes.some((type) => !CREATURE_TYPES.some((c) => c.key === type))) {
      bad(`${what}.${field}: неизвестный тип существа`);
    }
    return [...new Set(outTypes)];
  };
  const targetTypes = creatureTypeList(r.targetTypes, 'targetTypes');
  if (targetTypes) out.targetTypes = targetTypes;
  const excludeTargetTypes = creatureTypeList(r.excludeTargetTypes, 'excludeTargetTypes');
  if (excludeTargetTypes) out.excludeTargetTypes = excludeTargetTypes;
  if (r.crit !== undefined) out.crit = r.crit === true;
  if (r.nat20 !== undefined) out.nat20 = r.nat20 === true;
  return Object.keys(out).length ? out : undefined;
}

function modifiers(value: unknown): Omit<Modifier, 'id'>[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) bad('modifiers — массив');
  const out = value.slice(0, 8).map((entry, index): Omit<Modifier, 'id'> => {
    const r = rec(entry, `modifiers[${index}]`);
    const target = text(r.target, `modifiers[${index}].target`, 30) as ModifierTarget;
    if (!MOD_TARGETS.includes(target)) bad(`modifiers[${index}].target: ${target}`);
    const mode = text(r.mode, `modifiers[${index}].mode`, 30) as ModifierMode;
    if (!MOD_MODES.includes(mode) || !modifierModeAllowed(target, mode)) {
      bad(`modifiers[${index}]: ${target}/${mode}`);
    }
    const mod: Omit<Modifier, 'id'> = { target, mode };
    if (r.value !== undefined) {
      if (typeof r.value === 'number' && Number.isFinite(r.value)) mod.value = r.value;
      else if (typeof r.value === 'string' && r.value.trim()) mod.value = r.value.trim().slice(0, 40);
      else bad(`modifiers[${index}].value`);
    }
    if ((mode === 'add' || mode === 'multiply' || mode === 'set') && mod.value === undefined) {
      bad(`modifiers[${index}]: значение обязательно для ${mode}`);
    }
    if (r.filter !== undefined) {
      const parsed = filter(r.filter, `modifiers[${index}].filter`);
      if (parsed) mod.filter = parsed;
    }
    return mod;
  });
  return out.length ? out : undefined;
}

function triggers(value: unknown): TriggerInstance[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) bad('triggers — массив');
  const out: TriggerInstance[] = [];
  for (const entry of value.slice(0, 8)) {
    const r = rec(entry, 'triggers[]');
    const on = text(r.on, 'triggers[].on', 30);
    if (!BREAK_TRIGGERS.has(on) || r.endEffect !== true) bad(`triggers[]: поддерживается только обрыв (endEffect)`);
    const trigger: TriggerInstance = { on: on as TriggerInstance['on'], endEffect: true };
    if (!out.some((existing) => existing.on === trigger.on)) out.push(trigger);
  }
  return out.length ? out : undefined;
}

function actions(value: unknown): { actions: GrantedAction[]; charges?: { count: number }; fixedDc?: number } | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0 || value.length > 3) bad('actions — массив 1..3');
  const out = value.map((entry, index): GrantedAction => {
    const r = rec(entry, `actions[${index}]`);
    const id = text(r.id, `actions[${index}].id`, 30);
    if (!/^[a-z0-9_-]+$/i.test(id)) bad(`actions[${index}].id`);
    const name = text(r.name, `actions[${index}].name`, 40);
    const cost = text(r.cost, `actions[${index}].cost`, 12);
    if (!COSTS.includes(cost as (typeof COSTS)[number])) bad(`actions[${index}].cost`);
    const defRaw = rec(r.def, `actions[${index}].def`);
    if (defRaw.resolution !== 'save') bad(`actions[${index}].def.resolution — только save`);
    const saveRaw = rec(defRaw.save, `actions[${index}].def.save`);
    const saveAbility = ability(saveRaw.ability, `actions[${index}].def.save.ability`);
    const damageRaw = rec(defRaw.damage, `actions[${index}].def.damage`);
    const damageDice = dice(damageRaw.dice, `actions[${index}].def.damage.dice`);
    if (!Array.isArray(damageRaw.types) || damageRaw.types.length !== 1) bad(`actions[${index}].def.damage.types`);
    const damageType = text(damageRaw.types[0], `actions[${index}].def.damage.types[0]`, 30);
    if (!DAMAGE_SET.has(damageType)) bad(`actions[${index}].def.damage.types: ${damageType}`);
    const targetingRaw = rec(defRaw.targeting, `actions[${index}].def.targeting`);
    if (targetingRaw.kind !== 'creature') bad(`actions[${index}].def.targeting.kind — только creature`);
    const range = intIn(targetingRaw.range, `actions[${index}].def.targeting.range`, 5, 300);
    const def: AutomationDef = {
      key: typeof defRaw.key === 'string' && defRaw.key.trim() ? defRaw.key.trim().slice(0, 80) : `action:${id}`,
      name: typeof defRaw.name === 'string' && defRaw.name.trim() ? defRaw.name.trim().slice(0, 40) : name,
      resolution: 'save',
      save: { ability: saveAbility, ...(saveRaw.half === true ? { half: true } : {}) },
      damage: { dice: damageDice, types: [damageType] },
      targeting: { kind: 'creature', range },
    };
    return { id, name, cost: cost as GrantedAction['cost'], def };
  });
  const outWithMeta: { actions: GrantedAction[]; charges?: { count: number }; fixedDc?: number } = { actions: out };
  return outWithMeta;
}

function effectDef(raw: unknown): ItemUseEffectDef {
  const r = rec(raw, 'effect');
  const out: ItemUseEffectDef = {};
  if (r.durationRounds !== undefined) out.durationRounds = intIn(r.durationRounds, 'effect.durationRounds', 1, 9999);
  const mods = modifiers(r.modifiers);
  if (mods) out.modifiers = mods;
  const conditions = conditionList(r.conditions, 'effect.conditions');
  if (conditions) out.conditions = conditions;
  const immunities = conditionList(r.conditionImmunities, 'effect.conditionImmunities');
  if (immunities) out.conditionImmunities = immunities;
  const ends = conditionList(r.endsOnConditions, 'effect.endsOnConditions');
  if (ends) out.endsOnConditions = ends;
  if (r.tempHp !== undefined) out.tempHp = intIn(r.tempHp, 'effect.tempHp', 1, 999);
  if (r.abilitySet !== undefined) {
    const setRaw = rec(r.abilitySet, 'effect.abilitySet');
    const set: Partial<Record<AbilityKey, number>> = {};
    for (const [key, value] of Object.entries(setRaw).slice(0, 6)) {
      if (!ABILITY_KEYS.includes(key as AbilityKey)) bad(`effect.abilitySet: ${key}`);
      set[key as AbilityKey] = intIn(value, `effect.abilitySet.${key}`, 1, 30);
    }
    if (Object.keys(set).length) out.abilitySet = set;
  }
  const triggerList = triggers(r.triggers);
  if (triggerList) out.triggers = triggerList;
  const actionData = actions(r.actions);
  if (actionData) {
    out.actions = actionData.actions;
    if (r.charges !== undefined) {
      const chargesRaw = rec(r.charges, 'effect.charges');
      out.charges = { count: intIn(chargesRaw.count, 'effect.charges.count', 1, 20) };
    }
    if (r.fixedDc !== undefined) out.fixedDc = intIn(r.fixedDc, 'effect.fixedDc', 1, 30);
  }
  if (!out.modifiers?.length && !out.conditions?.length && !out.tempHp && !out.abilitySet && !out.actions?.length) {
    if (!out.conditionImmunities?.length && !out.endsOnConditions?.length && !out.triggers?.length) {
      bad('пустой эффект');
    }
  }
  return out;
}

function spellEffectDef(raw: unknown): ItemSpellEffectDef {
  const r = rec(raw, 'spellEffect');
  const spellKey = text(r.spellKey, 'spellEffect.spellKey', 120);
  const option = potionSpellEffectOption(spellKey);
  if (!SPELL_KEYS.has(spellKey) || !option) bad(`spellEffect.spellKey: ${spellKey}`);
  const durationRounds =
    r.durationRounds !== undefined ? intIn(r.durationRounds, 'spellEffect.durationRounds', 1, 9999) : undefined;
  if (r.stripOnEnd === true && !option.allowStripOnEnd) bad(`spellEffect.stripOnEnd недоступен для ${spellKey}`);
  return {
    spellKey,
    ...(durationRounds !== undefined ? { durationRounds } : {}),
    ...(r.stripOnEnd === true ? { stripOnEnd: true } : {}),
  };
}

/** Собирает и проверяет кастомный предмет; неизвестные поля отбрасываются. */
export function buildCustomItem(raw: unknown): ItemDef {
  const r = rec(raw, 'запись');
  const isArtifact = r.consumable === undefined && (r.slot !== undefined || r.use === undefined);
  if (isArtifact) return buildCustomArtifact(r);
  return buildCustomPotion(r);
}

function artifactUses(value: unknown): ItemUseSlotDef[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ARTIFACT_USES) {
    bad(`uses — массив 1..${MAX_ARTIFACT_USES}`);
  }
  const seen = new Set<string>();
  return value.map((entry, index): ItemUseSlotDef => {
    const r = rec(entry, `uses[${index}]`);
    const id = text(r.id, `uses[${index}].id`, 30);
    if (!ACTION_ID_RE.test(id) || seen.has(id)) bad(`uses[${index}].id: ${id}`);
    seen.add(id);
    const out: ItemUseSlotDef = { id };
    if (r.name !== undefined) out.name = text(r.name, `uses[${index}].name`, 40);
    if (r.max !== undefined) out.max = intIn(r.max, `uses[${index}].max`, 1, 20);
    if (r.reset !== undefined) {
      const reset = text(r.reset, `uses[${index}].reset`, 10);
      if (reset !== 'short' && reset !== 'long') bad(`uses[${index}].reset: ${reset}`);
      out.reset = reset;
    }
    return out;
  });
}

const ACTION_EFFECT_KEYS = new Set(['name', 'duration', 'conditions', 'to', 'modifiers']);

function artifactActionSaveEffect(
  raw: unknown,
  what: string,
  fallbackName: string,
  saveAbility: AbilityKey
): AutomationEffect {
  const e = rec(raw, what);
  for (const key of Object.keys(e)) {
    if (!ACTION_EFFECT_KEYS.has(key)) bad(`${what}.${key}: лишнее поле`);
  }
  const rawDuration = reactionDuration(e.duration, `${what}.duration`);
  if (!rawDuration) bad(`${what}.duration — обязательна`);
  const duration: EffectDuration =
    rawDuration.type === 'untilSave' ? { ...rawDuration, ability: saveAbility } : rawDuration;
  const conditions = conditionList(e.conditions, `${what}.conditions`);
  if (!conditions?.length) bad(`${what}.conditions — нужно хотя бы одно состояние`);
  if (e.to !== undefined && e.to !== 'targets') bad(`${what}.to — только targets`);
  if (e.modifiers !== undefined) {
    if (!Array.isArray(e.modifiers) || e.modifiers.length > 0) bad(`${what}.modifiers — только пустой массив`);
  }
  const name =
    typeof e.name === 'string' && e.name.trim() ? e.name.trim().slice(0, 80) : fallbackName;
  return { name, duration, to: 'targets', modifiers: [], conditions };
}

function artifactActionAutomation(raw: unknown, what: string, actionName: string): ItemActionAutomationDef {
  const r = rec(raw, what);
  if (r.resolution !== 'save') bad(`${what}.resolution — только save`);
  const saveRaw = rec(r.save, `${what}.save`);
  const saveAbility = ability(saveRaw.ability, `${what}.save.ability`);
  const damageRaw = rec(r.damage, `${what}.damage`);
  const damageDice = dice(damageRaw.dice, `${what}.damage.dice`);
  if (!Array.isArray(damageRaw.types) || damageRaw.types.length !== 1) bad(`${what}.damage.types`);
  const damageType = text(damageRaw.types[0], `${what}.damage.types[0]`, 30);
  if (!DAMAGE_SET.has(damageType)) bad(`${what}.damage.types: ${damageType}`);
  const targetRaw = rec(r.targeting, `${what}.targeting`);
  let targeting: ActionTargeting;
  if (targetRaw.kind === 'creature') {
    targeting = { kind: 'creature', range: intIn(targetRaw.range, `${what}.targeting.range`, 5, 300) };
  } else if (targetRaw.kind === 'area') {
    const areaRaw = rec(targetRaw.area, `${what}.targeting.area`);
    const shapeText = text(areaRaw.shape, `${what}.targeting.area.shape`, 10);
    if (!AREA_SHAPES.has(shapeText)) bad(`${what}.targeting.area.shape: ${shapeText}`);
    const shape = shapeText as AreaSpec['shape'];
    const size = intIn(areaRaw.size, `${what}.targeting.area.size`, 5, 300);
    const area: AreaSpec = { shape, size };
    if (shape === 'line') {
      area.width =
        areaRaw.width === undefined ? 5 : intIn(areaRaw.width, `${what}.targeting.area.width`, 5, 60);
    } else if (areaRaw.width !== undefined) {
      bad(`${what}.targeting.area.width — только для линии`);
    }
    const range =
      targetRaw.range !== undefined ? intIn(targetRaw.range, `${what}.targeting.range`, 5, 300) : undefined;
    if (shape === 'sphere' && range === undefined) bad(`${what}.targeting.range — нужен для сферы`);
    targeting = { kind: 'area', ...(range !== undefined ? { range } : {}), area };
  } else {
    bad(`${what}.targeting.kind — creature или area`);
  }
  let effects: AutomationEffect[] | undefined;
  if (r.effects !== undefined) {
    if (!Array.isArray(r.effects) || r.effects.length !== 1) {
      bad(`${what}.effects — массив из одного эффекта`);
    }
    effects = [artifactActionSaveEffect(r.effects[0], `${what}.effects[0]`, actionName, saveAbility)];
  }
  return {
    resolution: 'save',
    save: { ability: saveAbility, ...(saveRaw.half === true ? { half: true } : {}) },
    damage: { dice: damageDice, types: [damageType] },
    targeting,
    ...(effects ? { effects } : {}),
  };
}

function artifactActiveActions(
  value: unknown,
  charges: number | undefined,
  uses: ItemUseSlotDef[] | undefined
): ItemActiveActionDef[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ARTIFACT_ACTIONS) {
    bad(`activeActions — массив 1..${MAX_ARTIFACT_ACTIONS}`);
  }
  const seen = new Set<string>();
  return value.map((entry, index): ItemActiveActionDef => {
    const what = `activeActions[${index}]`;
    const r = rec(entry, what);
    const id = text(r.id, `${what}.id`, 30);
    if (!ACTION_ID_RE.test(id) || seen.has(id)) bad(`${what}.id: ${id}`);
    seen.add(id);
    const name = text(r.name, `${what}.name`, 40);
    const cost = text(r.cost, `${what}.cost`, 12);
    if (!COSTS.includes(cost as (typeof COSTS)[number])) bad(`${what}.cost: ${cost}`);
    const out: ItemActiveActionDef = { id, name, cost: cost as ItemActiveActionDef['cost'] };
    if (r.spellKey !== undefined && r.automation !== undefined) bad(`${what}: либо spellKey, либо automation`);
    if (r.spellKey !== undefined) {
      const spellKey = text(r.spellKey, `${what}.spellKey`, 120);
      const known = CANON_SPELL_KEYS.has(spellKey);
      const custom = spellKey.startsWith(CUSTOM_ITEM_PREFIX) && spellKey.length > CUSTOM_ITEM_PREFIX.length;
      if (!known && !custom) bad(`${what}.spellKey: ${spellKey}`);
      out.spellKey = spellKey;
    } else if (r.automation !== undefined) {
      out.automation = artifactActionAutomation(r.automation, `${what}.automation`, name);
    } else {
      bad(`${what}: нужен spellKey или automation`);
    }
    if (r.dc !== undefined) {
      out.dc = intIn(r.dc, `${what}.dc`, 1, 30);
    } else if (out.automation) {
      bad(`${what}.dc — обязателен для спасброска`);
    }
    if (r.charges !== undefined) {
      if (!Array.isArray(r.charges) || r.charges.length !== 1) bad(`${what}.charges — массив из одного числа`);
      const chargeCost = intIn(r.charges[0], `${what}.charges[0]`, 1, 20);
      if (!charges || chargeCost > charges) bad(`${what}.charges: ${chargeCost} при запасе ${charges ?? 0}`);
      out.charges = [chargeCost];
      if (r.baseCharges !== undefined) {
        const baseCharges = intIn(r.baseCharges, `${what}.baseCharges`, 1, 20);
        if (baseCharges !== chargeCost) bad(`${what}.baseCharges — должен совпадать с ценой`);
        out.baseCharges = baseCharges;
      }
    } else if (r.baseCharges !== undefined) {
      bad(`${what}.baseCharges без charges`);
    }
    if (r.use !== undefined) {
      const useId = text(r.use, `${what}.use`, 30);
      if (!uses?.some((use) => use.id === useId)) bad(`${what}.use: ${useId}`);
      if (out.charges) bad(`${what}: нельзя одновременно charges и use`);
      out.use = useId;
    }
    return out;
  });
}

function reactionDuration(value: unknown, what: string): EffectDuration | undefined;
function reactionDuration(value: unknown, what: string, allowAttack: true): ItemReactionDuration | undefined;
function reactionDuration(value: unknown, what: string, allowAttack = false): ItemReactionDuration | undefined {
  if (value === undefined) return undefined;
  const r = rec(value, what);
  const type = text(r.type, `${what}.type`, 20);
  if (type === 'permanent') return { type: 'permanent' };
  if (type === 'rounds') return { type: 'rounds', rounds: intIn(r.rounds, `${what}.rounds`, 1, 9999) };
  if (type === 'attack') {
    if (!allowAttack) bad(`${what}.type: attack доступен только для эффекта на себя/союзника против этой атаки`);
    return { type: 'attack' };
  }
  if (type === 'endOfTurn') {
    const of = text(r.of, `${what}.of`, 10);
    if (of !== 'source' && of !== 'target') bad(`${what}.of: ${of}`);
    let timing: 'end' | undefined;
    if (r.timing !== undefined) {
      const t = text(r.timing, `${what}.timing`, 10);
      if (t !== 'start' && t !== 'end') bad(`${what}.timing: ${t}`);
      // `start` — поведение по умолчанию (снятие в начале хода), не дублируем его в данных.
      if (t === 'end') timing = 'end';
    }
    return { type: 'endOfTurn', of, ...(timing ? { timing } : {}) };
  }
  if (type === 'untilSave') {
    const saveAbility = ability(r.ability, `${what}.ability`);
    const timing = text(r.timing, `${what}.timing`, 10);
    if (timing !== 'start' && timing !== 'end') bad(`${what}.timing: ${timing}`);
    const dc = r.dc === undefined ? 0 : intIn(r.dc, `${what}.dc`, 0, 30);
    return { type: 'untilSave', ability: saveAbility, dc, timing };
  }
  bad(`${what}.type: ${type}`);
}

function reactionStatus(
  raw: Record<string, unknown>,
  what: string,
  requireContent: boolean,
  allowAttack = false
): ItemReactionStatusDef {
  const out: ItemReactionStatusDef = {};
  const conditions = conditionList(raw.conditions, `${what}.conditions`);
  if (conditions) out.conditions = conditions;
  const mods = modifiers(raw.modifiers);
  if (mods) {
    if (mods.some((mod) => !MOD_TARGETS_ARTIFACT.includes(mod.target))) {
      bad(`${what}.modifiers: цель модификатора не поддерживается предметом`);
    }
    out.modifiers = mods;
  }
  const duration = allowAttack
    ? reactionDuration(raw.duration, `${what}.duration`, true)
    : reactionDuration(raw.duration, `${what}.duration`);
  if (duration) out.duration = duration;
  if (requireContent && !out.conditions?.length && !out.modifiers?.length) {
    bad(`${what}: нужны состояния или модификаторы`);
  }
  return out;
}

/** «Только эта атака» имеет смысл лишь для КЗ-модификатора в окне попадания. */
const ATTACK_ONLY_AC_HOOKS = new Set<ItemReactionHook['kind']>(['hitByAttack', 'allyHitByAttack', 'critReceived']);

function validateAttackOnlyStatus(status: ItemReactionStatusDef, hookKind: ItemReactionHook['kind'], what: string): void {
  if (status.duration?.type !== 'attack') return;
  if (!ATTACK_ONLY_AC_HOOKS.has(hookKind)) bad(`${what}.duration: «только эта атака» недоступна для этого хука`);
  if (status.conditions?.length) bad(`${what}: «только эта атака» не поддерживает состояния`);
  if (!status.modifiers?.length) bad(`${what}: «только эта атака» требует модификатор КЗ`);
  for (const mod of status.modifiers) {
    const num = typeof mod.value === 'number' ? mod.value : typeof mod.value === 'string' && /^[+-]?\d+$/.test(mod.value.trim()) ? Number(mod.value) : NaN;
    if (mod.target !== 'ac' || mod.mode !== 'add' || !Number.isFinite(num) || num === 0) {
      bad(`${what}: «только эта атака» поддерживает только числовой модификатор КЗ`);
    }
  }
}

function positiveValue(raw: unknown, what: string): number | string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const rounded = Math.round(raw);
    if (rounded < 1 || rounded > 999) bad(`${what} — целое 1..999`);
    return rounded;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim().replace(/^\+/, '').slice(0, 40);
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      if (n < 1 || n > 999) bad(`${what} — целое 1..999`);
      return n;
    }
    try {
      parseDiceExpression(trimmed);
    } catch {
      bad(`${what} — некорректная формула`);
    }
    if (trimmed.startsWith('-')) bad(`${what} — положительное значение`);
    return trimmed;
  }
  bad(`${what}`);
}

function reactionEffect(
  raw: unknown,
  hookKind: ItemReactionHook['kind'],
  what: string,
  charges: number | undefined,
  uses: ItemUseSlotDef[] | undefined
): ItemReactionEffect {
  const r = rec(raw, what);
  const kind = text(r.kind, `${what}.kind`, 30);
  // Легаси-формат старой «Защиты КЗ»: сразу приводим к единому модификатору КЗ на эту атаку.
  if (kind === 'acBonus') {
    if (hookKind !== 'hitByAttack' && hookKind !== 'allyHitByAttack') bad(`${what}.kind: ${kind}`);
    const amount = intIn(r.amount, `${what}.amount`, 1, 30);
    return {
      kind: 'applyEffect',
      modifiers: [{ target: 'ac', mode: 'add', value: amount }],
      duration: { type: 'attack' },
    };
  }
  if (!REACTION_EFFECTS_BY_HOOK[hookKind].includes(kind)) bad(`${what}.kind: ${kind}`);
  if (kind === 'reduceDamage') {
    let value: number | string | undefined;
    if (r.value !== undefined) {
      if (typeof r.value === 'number' && Number.isFinite(r.value)) {
        const rounded = Math.round(r.value);
        if (rounded < 0 || rounded > 999) bad(`${what}.value`);
        value = rounded;
      } else if (typeof r.value === 'string' && r.value.trim()) {
        const rawValue = r.value.trim().slice(0, 40);
        try {
          parseDiceExpression(rawValue);
        } catch {
          bad(`${what}.value — некорректная формула`);
        }
        value = rawValue;
      } else {
        bad(`${what}.value`);
      }
    }
    const halve = r.halve === true;
    const zero = r.zero === true;
    let damageType: string | undefined;
    if (r.damageType !== undefined && r.damageType !== '') {
      const typeText = text(r.damageType, `${what}.damageType`, 30);
      if (!DAMAGE_SET.has(typeText)) bad(`${what}.damageType: ${typeText}`);
      damageType = typeText;
    }
    if (value === undefined && !halve && !zero) bad(`${what}: нужен value, halve или zero`);
    return {
      kind: 'reduceDamage',
      ...(value !== undefined ? { value } : {}),
      ...(halve ? { halve: true } : {}),
      ...(zero ? { zero: true } : {}),
      ...(damageType ? { damageType } : {}),
    };
  }
  if (kind === 'resistDamage') {
    const modeText = text(r.mode, `${what}.mode`, 20);
    if (modeText !== 'resistance' && modeText !== 'immunity') bad(`${what}.mode: ${modeText}`);
    let damageType: string | undefined;
    if (r.damageType !== undefined && r.damageType !== '') {
      const typeText = text(r.damageType, `${what}.damageType`, 30);
      if (!DAMAGE_SET.has(typeText)) bad(`${what}.damageType: ${typeText}`);
      damageType = typeText;
    }
    const duration = reactionDuration(r.duration, `${what}.duration`);
    return {
      kind: 'resistDamage',
      mode: modeText,
      ...(damageType ? { damageType } : {}),
      ...(duration ? { duration } : {}),
    };
  }
  if (kind === 'takeHit') return { kind: 'takeHit' };
  if (kind === 'takeDamage') return { kind: 'takeDamage' };
  if (kind === 'tempHp') return { kind: 'tempHp', amount: intIn(r.amount, `${what}.amount`, 1, 999) };
  if (kind === 'negateCrit') return { kind: 'negateCrit' };
  if (kind === 'critProtection') {
    let reduce: { value?: number | string; halve?: boolean; zero?: boolean } | undefined;
    if (r.reduce !== undefined) {
      const red = rec(r.reduce, `${what}.reduce`);
      let value: number | string | undefined;
      if (red.value !== undefined) {
        if (typeof red.value === 'number' && Number.isFinite(red.value)) {
          const rounded = Math.round(red.value);
          if (rounded < 0 || rounded > 999) bad(`${what}.reduce.value`);
          value = rounded;
        } else if (typeof red.value === 'string' && red.value.trim()) {
          const rawValue = red.value.trim().slice(0, 40);
          try {
            parseDiceExpression(rawValue);
          } catch {
            bad(`${what}.reduce.value — некорректная формула`);
          }
          value = rawValue;
        } else {
          bad(`${what}.reduce.value`);
        }
      }
      const halve = red.halve === true;
      const zero = red.zero === true;
      if (value === undefined && !halve && !zero) bad(`${what}.reduce: нужен value, halve или zero`);
      reduce = {
        ...(value !== undefined ? { value } : {}),
        ...(halve ? { halve: true } : {}),
        ...(zero ? { zero: true } : {}),
      };
    }
    let resist: { mode: 'resistance' | 'immunity'; damageType?: string; duration?: EffectDuration } | undefined;
    if (r.resist !== undefined) {
      const res = rec(r.resist, `${what}.resist`);
      const modeText = text(res.mode, `${what}.resist.mode`, 20);
      if (modeText !== 'resistance' && modeText !== 'immunity') bad(`${what}.resist.mode: ${modeText}`);
      let damageType: string | undefined;
      if (res.damageType !== undefined && res.damageType !== '') {
        const typeText = text(res.damageType, `${what}.resist.damageType`, 30);
        if (!DAMAGE_SET.has(typeText)) bad(`${what}.resist.damageType: ${typeText}`);
        damageType = typeText;
      }
      const duration = reactionDuration(res.duration, `${what}.resist.duration`);
      resist = {
        mode: modeText,
        ...(damageType ? { damageType } : {}),
        ...(duration ? { duration } : {}),
      };
    }
    if (!reduce && !resist) bad(`${what}: нужен reduce или resist`);
    return {
      kind: 'critProtection',
      ...(reduce ? { reduce } : {}),
      ...(resist ? { resist } : {}),
    };
  }
  if (kind === 'counterAttack') return { kind: 'counterAttack' };
  if (kind === 'attackResponse') {
    let damage: { dice: string; damageType: string } | undefined;
    if (r.damage !== undefined) {
      const d = rec(r.damage, `${what}.damage`);
      const diceText = dice(d.dice, `${what}.damage.dice`);
      const rawTypes = d.types;
      const rawType =
        d.damageType ?? (Array.isArray(rawTypes) && rawTypes.length === 1 ? rawTypes[0] : undefined);
      const damageType = text(rawType, `${what}.damage.damageType`, 30);
      if (!DAMAGE_SET.has(damageType)) bad(`${what}.damage.damageType: ${damageType}`);
      damage = { dice: diceText, damageType };
    }
    let save: { ability: AbilityKey; dc: number; halfDamage?: boolean } | undefined;
    if (r.save !== undefined) {
      const s = rec(r.save, `${what}.save`);
      save = {
        ability: ability(s.ability, `${what}.save.ability`),
        dc: intIn(s.dc, `${what}.save.dc`, 1, 30),
        ...(s.halfDamage === true ? { halfDamage: true } : {}),
      };
    }
    const status = reactionStatus(r, what, false);
    if (!damage && !status.conditions?.length && !status.modifiers?.length) {
      bad(`${what}: нужен урон, состояние или модификатор`);
    }
    return {
      kind: 'attackResponse',
      ...(damage ? { damage } : {}),
      ...(save ? { save } : {}),
      ...(status.conditions ? { conditions: status.conditions } : {}),
      ...(status.modifiers ? { modifiers: status.modifiers } : {}),
      ...(status.duration ? { duration: status.duration } : {}),
    };
  }
  if (kind === 'targetEffect') {
    let damage: { dice: string; damageType: string } | undefined;
    if (r.damage !== undefined) {
      const d = rec(r.damage, `${what}.damage`);
      const diceText = dice(d.dice, `${what}.damage.dice`);
      const rawTypes = d.types;
      const rawType =
        d.damageType ?? (Array.isArray(rawTypes) && rawTypes.length === 1 ? rawTypes[0] : undefined);
      const damageType = text(rawType, `${what}.damage.damageType`, 30);
      if (!DAMAGE_SET.has(damageType)) bad(`${what}.damage.damageType: ${damageType}`);
      damage = { dice: diceText, damageType };
    }
    let save: { ability: AbilityKey; dc: number; halfDamage?: boolean } | undefined;
    if (r.save !== undefined) {
      const s = rec(r.save, `${what}.save`);
      save = {
        ability: ability(s.ability, `${what}.save.ability`),
        dc: intIn(s.dc, `${what}.save.dc`, 1, 30),
        ...(s.halfDamage === true ? { halfDamage: true } : {}),
      };
    }
    let pullFeet: number | undefined;
    if (r.pullFeet !== undefined) {
      if (hookKind !== 'hitWithAttack') bad(`${what}.pullFeet — только для hitWithAttack`);
      pullFeet = intIn(r.pullFeet, `${what}.pullFeet`, 5, 300);
    }
    const status = reactionStatus(r, what, false);
    if (!damage && !status.conditions?.length && !status.modifiers?.length && !pullFeet) {
      bad(`${what}: нужен урон, состояние, модификатор или pullFeet`);
    }
    return {
      kind: 'targetEffect',
      ...(damage ? { damage } : {}),
      ...(save ? { save } : {}),
      ...(status.conditions ? { conditions: status.conditions } : {}),
      ...(status.modifiers ? { modifiers: status.modifiers } : {}),
      ...(status.duration ? { duration: status.duration } : {}),
      ...(pullFeet ? { pullFeet } : {}),
    };
  }
  if (kind === 'moveTarget') {
    const moveText = text(r.move, `${what}.move`, 10);
    if (moveText !== 'push' && moveText !== 'pull' && moveText !== 'prone') bad(`${what}.move: ${moveText}`);
    if (hookKind === 'hitWithAttack' && moveText === 'pull') bad(`${what}.move: pull недоступен для hitWithAttack`);
    let feet: number | undefined;
    const pullToBearer = hookKind === 'enemyLeavesReach' && moveText === 'pull';
    if (moveText !== 'prone' && r.feet !== undefined) {
      feet = intIn(r.feet, `${what}.feet`, 5, 300);
    } else if (moveText !== 'prone' && !pullToBearer) {
      bad(`${what}.feet — обязательное расстояние`);
    } else if (moveText === 'prone' && r.feet !== undefined) {
      bad(`${what}.feet — только для push/pull`);
    }
    let save: { ability: AbilityKey; dc: number } | undefined;
    if (r.save !== undefined) {
      if (pullToBearer) bad(`${what}.save — не нужен для притягивания к носителю`);
      const s = rec(r.save, `${what}.save`);
      save = {
        ability: ability(s.ability, `${what}.save.ability`),
        dc: intIn(s.dc, `${what}.save.dc`, 1, 30),
      };
    }
    return {
      kind: 'moveTarget',
      move: moveText,
      ...(feet !== undefined ? { feet } : {}),
      ...(save ? { save } : {}),
    };
  }
  if (kind === 'rerollAttack') {
    let bonus: number | undefined;
    if (r.bonus !== undefined) {
      const b = intIn(r.bonus, `${what}.bonus`, 0, 30);
      if (b > 0) bonus = b;
    }
    if (r.advantage !== undefined && typeof r.advantage !== 'boolean') bad(`${what}.advantage — boolean`);
    return {
      kind: 'rerollAttack',
      ...(bonus ? { bonus } : {}),
      ...(r.advantage === true ? { advantage: true } : {}),
    };
  }
  if (kind === 'addAttackBonus') {
    return { kind: 'addAttackBonus', value: positiveValue(r.value, `${what}.value`) };
  }
  if (kind === 'redirectAttack') {
    return { kind: 'redirectAttack', radiusFeet: intIn(r.radiusFeet, `${what}.radiusFeet`, 5, 300) };
  }
  if (kind === 'heal') {
    return { kind: 'heal', amount: positiveValue(r.amount, `${what}.amount`) };
  }
  if (kind === 'restoreResource') {
    const resource = text(r.resource, `${what}.resource`, 10);
    if (resource === 'charges') {
      if (!charges) bad(`${what}: у предмета нет зарядов`);
      return { kind: 'restoreResource', resource: 'charges' };
    }
    if (resource === 'use') {
      const useId = text(r.use, `${what}.use`, 30);
      if (!uses?.some((use) => use.id === useId)) bad(`${what}.use: ${useId}`);
      return { kind: 'restoreResource', resource: 'use', use: useId };
    }
    bad(`${what}.resource: ${resource}`);
  }
  if (kind === 'rerollSave') return { kind: 'rerollSave' };
  if (kind === 'saveSuccess') return { kind: 'saveSuccess' };
  if (kind === 'saveFailure') return { kind: 'saveFailure' };
  if (kind === 'saveBonus') return { kind: 'saveBonus', value: positiveValue(r.value, `${what}.value`) };
  if (kind === 'savePenalty') return { kind: 'savePenalty', value: positiveValue(r.value, `${what}.value`) };
  if (kind === 'interruptSpell') {
    return { kind: 'interruptSpell', dc: intIn(r.dc, `${what}.dc`, 1, 30) };
  }
  if (kind === 'absorbSpell') {
    const hasRestore = r.restore !== undefined;
    const hasTempHp = r.tempHp !== undefined;
    if (hasRestore === hasTempHp) bad(`${what}: выберите восстановление ресурса или временные HP`);
    if (hasTempHp) {
      return { kind: 'absorbSpell', tempHp: intIn(r.tempHp, `${what}.tempHp`, 1, 999) };
    }
    const resource = text(r.restore, `${what}.restore`, 10);
    if (resource === 'charges') {
      if (!charges) bad(`${what}: у предмета нет зарядов`);
      return { kind: 'absorbSpell', restore: 'charges' };
    }
    if (resource === 'use') {
      const useId = text(r.use, `${what}.use`, 30);
      if (!uses?.some((use) => use.id === useId)) bad(`${what}.use: ${useId}`);
      return { kind: 'absorbSpell', restore: 'use', use: useId };
    }
    bad(`${what}.restore: ${resource}`);
  }
  if (kind === 'stopMovement') {
    let save: { ability: AbilityKey; dc: number } | undefined;
    if (r.save !== undefined) {
      const s = rec(r.save, `${what}.save`);
      save = {
        ability: ability(s.ability, `${what}.save.ability`),
        dc: intIn(s.dc, `${what}.save.dc`, 1, 30),
      };
    }
    return { kind: 'stopMovement', ...(save ? { save } : {}) };
  }
  if (kind === 'burst') {
    const radiusFeet = intIn(r.radiusFeet, `${what}.radiusFeet`, 5, 300);
    const d = rec(r.damage, `${what}.damage`);
    const diceText = dice(d.dice, `${what}.damage.dice`);
    const rawTypes = d.types;
    const rawType =
      d.damageType ?? (Array.isArray(rawTypes) && rawTypes.length === 1 ? rawTypes[0] : undefined);
    const damageType = text(rawType, `${what}.damage.damageType`, 30);
    if (!DAMAGE_SET.has(damageType)) bad(`${what}.damage.damageType: ${damageType}`);
    let save: { ability: AbilityKey; dc: number; halfDamage?: boolean } | undefined;
    if (r.save !== undefined) {
      const s = rec(r.save, `${what}.save`);
      save = {
        ability: ability(s.ability, `${what}.save.ability`),
        dc: intIn(s.dc, `${what}.save.dc`, 1, 30),
        ...(s.halfDamage === true ? { halfDamage: true } : {}),
      };
    }
    const conditions = conditionList(r.conditions, `${what}.conditions`);
    const duration = reactionDuration(r.duration, `${what}.duration`);
    return {
      kind: 'burst',
      radiusFeet,
      damage: { dice: diceText, damageType },
      ...(save ? { save } : {}),
      ...(conditions ? { conditions } : {}),
      ...(duration && conditions ? { duration } : {}),
    };
  }
  if (kind === 'summon') {
    return { kind: 'summon', libraryItemId: text(r.libraryItemId, `${what}.libraryItemId`, 100) };
  }
  if (kind === 'empowerNextAttack') {
    let damage: { dice: string; damageType: string } | undefined;
    if (r.damage !== undefined) {
      const d = rec(r.damage, `${what}.damage`);
      const diceText = dice(d.dice, `${what}.damage.dice`);
      const rawTypes = d.types;
      const rawType =
        d.damageType ?? (Array.isArray(rawTypes) && rawTypes.length === 1 ? rawTypes[0] : undefined);
      const damageType = text(rawType, `${what}.damage.damageType`, 30);
      if (!DAMAGE_SET.has(damageType)) bad(`${what}.damage.damageType: ${damageType}`);
      damage = { dice: diceText, damageType };
    }
    const attackBonus =
      r.attackBonus !== undefined ? positiveValue(r.attackBonus, `${what}.attackBonus`) : undefined;
    const advantage = r.advantage === true;
    if (!damage && attackBonus === undefined && !advantage) {
      bad(`${what}: нужен урон, бонус к атаке или преимущество`);
    }
    return {
      kind: 'empowerNextAttack',
      ...(damage ? { damage } : {}),
      ...(attackBonus !== undefined ? { attackBonus } : {}),
      ...(advantage ? { advantage: true } : {}),
    };
  }
  if (kind === 'stayAtOneHp') return { kind: 'stayAtOneHp' };
  if (kind === 'moveAlly') return { kind: 'moveAlly' };
  // applyEffect
  const status = reactionStatus(r, what, true, ATTACK_ONLY_AC_HOOKS.has(hookKind));
  validateAttackOnlyStatus(status, hookKind, what);
  return {
    kind: 'applyEffect',
    ...(status.conditions ? { conditions: status.conditions } : {}),
    ...(status.modifiers ? { modifiers: status.modifiers } : {}),
    ...(status.duration ? { duration: status.duration } : {}),
  };
}

function artifactReactions(
  value: unknown,
  charges: number | undefined,
  uses: ItemUseSlotDef[] | undefined,
  reservedIds: Set<string>
): ItemHookReactionDef[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ARTIFACT_REACTIONS) {
    bad(`mechanics.reactions — массив 1..${MAX_ARTIFACT_REACTIONS}`);
  }
  const seen = new Set<string>();
  return value.map((entry, index): ItemHookReactionDef => {
    const what = `mechanics.reactions[${index}]`;
    const r = rec(entry, what);
    const id = text(r.id, `${what}.id`, 30);
    if (!ACTION_ID_RE.test(id) || seen.has(id) || reservedIds.has(id)) bad(`${what}.id: ${id}`);
    seen.add(id);
    const name = text(r.name, `${what}.name`, 40);
    const hookRaw = rec(r.hook, `${what}.hook`);
    let hook: ItemReactionHook;
    if (hookRaw.kind === 'hitByAttack') {
      hook = { kind: 'hitByAttack' };
    } else if (hookRaw.kind === 'allyHitByAttack') {
      hook = {
        kind: 'allyHitByAttack',
        radiusFeet: intIn(hookRaw.radiusFeet, `${what}.hook.radiusFeet`, 5, 300),
      };
    } else if (hookRaw.kind === 'damaged') {
      hook = { kind: 'damaged' };
    } else if (hookRaw.kind === 'allyDamaged') {
      hook = {
        kind: 'allyDamaged',
        radiusFeet: intIn(hookRaw.radiusFeet, `${what}.hook.radiusFeet`, 5, 300),
      };
    } else if (hookRaw.kind === 'critReceived') {
      hook = { kind: 'critReceived' };
    } else if (hookRaw.kind === 'hitWithAttack') {
      hook = { kind: 'hitWithAttack' };
    } else if (hookRaw.kind === 'missWithAttack') {
      hook = { kind: 'missWithAttack' };
    } else if (hookRaw.kind === 'missedByAttack') {
      hook = { kind: 'missedByAttack' };
    } else if (hookRaw.kind === 'enemyFumbled') {
      hook = { kind: 'enemyFumbled' };
    } else if (hookRaw.kind === 'critDealt') {
      hook = { kind: 'critDealt' };
    } else if (hookRaw.kind === 'saveFailed') {
      const abilityKey =
        hookRaw.ability === undefined || hookRaw.ability === ''
          ? undefined
          : ability(hookRaw.ability, `${what}.hook.ability`);
      hook = { kind: 'saveFailed', ...(abilityKey ? { ability: abilityKey } : {}) };
    } else if (hookRaw.kind === 'allySaveFailed') {
      const abilityKey =
        hookRaw.ability === undefined || hookRaw.ability === ''
          ? undefined
          : ability(hookRaw.ability, `${what}.hook.ability`);
      hook = {
        kind: 'allySaveFailed',
        radiusFeet: intIn(hookRaw.radiusFeet, `${what}.hook.radiusFeet`, 5, 300),
        ...(abilityKey ? { ability: abilityKey } : {}),
      };
    } else if (hookRaw.kind === 'enemySavePassed') {
      const abilityKey =
        hookRaw.ability === undefined || hookRaw.ability === ''
          ? undefined
          : ability(hookRaw.ability, `${what}.hook.ability`);
      hook = {
        kind: 'enemySavePassed',
        radiusFeet: intIn(hookRaw.radiusFeet, `${what}.hook.radiusFeet`, 5, 300),
        ...(abilityKey ? { ability: abilityKey } : {}),
      };
    } else if (hookRaw.kind === 'enemySpellCast') {
      hook = {
        kind: 'enemySpellCast',
        radiusFeet: intIn(hookRaw.radiusFeet, `${what}.hook.radiusFeet`, 5, 300),
      };
    } else if (hookRaw.kind === 'enemyLeavesReach') {
      hook = { kind: 'enemyLeavesReach' };
    } else if (hookRaw.kind === 'enemyDied') {
      hook = {
        kind: 'enemyDied',
        radiusFeet: intIn(hookRaw.radiusFeet, `${what}.hook.radiusFeet`, 5, 300),
      };
    } else if (hookRaw.kind === 'allyDowned') {
      hook = {
        kind: 'allyDowned',
        radiusFeet: intIn(hookRaw.radiusFeet, `${what}.hook.radiusFeet`, 5, 300),
      };
    } else {
      bad(`${what}.hook.kind: ${String(hookRaw.kind)}`);
    }
    let effects: ItemReactionEffect[];
    if (r.effects !== undefined) {
      if (r.effect !== undefined) bad(`${what}: укажите effect или effects, а не оба`);
      if (
        !Array.isArray(r.effects) ||
        r.effects.length === 0 ||
        r.effects.length > MAX_ARTIFACT_REACTION_EFFECTS
      ) {
        bad(`${what}.effects — массив 1..${MAX_ARTIFACT_REACTION_EFFECTS}`);
      }
      effects = r.effects.map((entry, effectIndex) =>
        reactionEffect(entry, hook.kind, `${what}.effects[${effectIndex}]`, charges, uses)
      );
    } else {
      effects = [reactionEffect(r.effect, hook.kind, `${what}.effect`, charges, uses)];
    }
    const out: ItemHookReactionDef = {
      id,
      name,
      hook,
      ...(effects.length === 1 ? { effect: effects[0]! } : { effects }),
    };
    if (r.chargeCost !== undefined) {
      const cost = intIn(r.chargeCost, `${what}.chargeCost`, 0, 20);
      if (cost > 0) {
        if (!charges || cost > charges) bad(`${what}.chargeCost: ${cost} при запасе ${charges ?? 0}`);
        out.chargeCost = cost;
      }
    }
    if (r.use !== undefined) {
      const useId = text(r.use, `${what}.use`, 30);
      if (!uses?.some((use) => use.id === useId)) bad(`${what}.use: ${useId}`);
      if (out.chargeCost) bad(`${what}: нельзя одновременно chargeCost>0 и use`);
      out.use = useId;
    }
    return out;
  });
}

function customArmor(value: unknown, slot: 'armor' | 'shield'): ItemArmorDef {
  const a = rec(value, 'armor');
  const categoryText = text(a.category, 'armor.category', 12);
  if (slot === 'shield') {
    if (categoryText !== 'shield') bad('armor.category: для щита — shield');
  } else if (categoryText !== 'light' && categoryText !== 'medium' && categoryText !== 'heavy') {
    bad(`armor.category: ${categoryText}`);
  }
  const out: ItemArmorDef = {
    category: categoryText as ArmorCategory,
    baseAc: intIn(a.baseAc, 'armor.baseAc', 1, 30),
  };
  if (slot === 'armor' && categoryText === 'medium') {
    if (a.dexMax !== undefined) out.dexMax = intIn(a.dexMax, 'armor.dexMax', 0, 10);
  } else if (a.dexMax !== undefined) {
    bad('armor.dexMax — только для среднего доспеха');
  }
  if (a.stealthDisadvantage !== undefined) {
    if (slot !== 'armor') bad('armor.stealthDisadvantage — только для доспеха');
    if (typeof a.stealthDisadvantage !== 'boolean') bad('armor.stealthDisadvantage — boolean');
    if (a.stealthDisadvantage) out.stealthDisadvantage = true;
  }
  return out;
}

/** Оружие кастомного предмета (слот held): базовое оружие справочника + бонус/магия/бросок/крит. */
function customWeapon(value: unknown, slot: ItemSlot): ItemWeaponDef {
  if (slot !== 'held') bad('weapon — только для слота held');
  const w = rec(value, 'weapon');
  const weaponKey = text(w.weaponKey, 'weapon.weaponKey', 80);
  const base = weaponByKey(weaponKey);
  if (!base || base.unarmed) bad(`weapon.weaponKey: неизвестное оружие ${weaponKey}`);
  const out: ItemWeaponDef = { weaponKey };
  if (w.bonus !== undefined) {
    const bonus = intIn(w.bonus, 'weapon.bonus', 0, 5);
    if (bonus > 0) out.bonus = bonus;
  }
  if (w.magic !== undefined && typeof w.magic !== 'boolean') bad('weapon.magic — boolean');
  if (w.magic === true) out.magic = true;
  if (w.thrown !== undefined) {
    const thrown = rec(w.thrown, 'weapon.thrown');
    const normal = intIn(thrown.normal, 'weapon.thrown.normal', 1, 600);
    const long = intIn(thrown.long, 'weapon.thrown.long', normal, 1200);
    out.thrown = { normal, long };
  }
  if (w.returning !== undefined) {
    if (typeof w.returning !== 'boolean') bad('weapon.returning — boolean');
    if (w.returning) {
      if (!out.thrown) bad('weapon.returning без weapon.thrown');
      out.returning = true;
    }
  }
  if (w.critThreshold !== undefined) {
    const threshold = intIn(w.critThreshold, 'weapon.critThreshold', 2, 20);
    if (threshold < 20) out.critThreshold = threshold;
  }
  if (w.attackAbility !== undefined) {
    const abilityKey = text(w.attackAbility, 'weapon.attackAbility', 10);
    if (!ABILITY_KEYS.includes(abilityKey as AbilityKey)) bad(`weapon.attackAbility: ${abilityKey}`);
    out.attackAbility = abilityKey as AbilityKey;
  }
  if (w.icon !== undefined) out.icon = intIn(w.icon, 'weapon.icon', 1, 3) as 1 | 2 | 3;
  if (w.extraDamage !== undefined) out.extraDamage = dice(w.extraDamage, 'weapon.extraDamage');
  return out;
}

/** Свет предмета (LightSource эффекта): яркий/тусклый радиус и солнечный. */
function customLight(value: unknown): { bright: number; dim: number; sunlight?: boolean } {
  const l = rec(value, 'light');
  const bright = intIn(l.bright, 'light.bright', 1, 600);
  const dim = intIn(l.dim, 'light.dim', 0, 600);
  if (l.sunlight !== undefined && typeof l.sunlight !== 'boolean') bad('light.sunlight — boolean');
  return { bright, dim, ...(l.sunlight === true ? { sunlight: true } : {}) };
}

function customOnHitCondition(value: unknown, what: string): ItemOnHitConditionDef | undefined {
  const c = rec(value, what);
  const out: ItemOnHitConditionDef = {};
  if (c.crit !== undefined) {
    if (c.crit !== 'any' && c.crit !== 'nat20') bad(`${what}.crit: any | nat20`);
    out.crit = c.crit;
  }
  const typeList = (raw: unknown, field: string): string[] | undefined => {
    if (raw === undefined) return undefined;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 14) bad(`${what}.${field} — массив 1..14`);
    const types = raw.map((entry) => text(entry, `${what}.${field}[]`, 30));
    if (types.some((type) => !CREATURE_TYPES.some((item) => item.key === type))) {
      bad(`${what}.${field}: неизвестный тип существа`);
    }
    return [...new Set(types)];
  };
  const targetTypes = typeList(c.targetTypes, 'targetTypes');
  if (targetTypes) out.targetTypes = targetTypes;
  const excludeTargetTypes = typeList(c.excludeTargetTypes, 'excludeTargetTypes');
  if (excludeTargetTypes) out.excludeTargetTypes = excludeTargetTypes;
  if (c.bloodied !== undefined) {
    if (typeof c.bloodied !== 'boolean') bad(`${what}.bloodied — boolean`);
    if (c.bloodied) out.bloodied = true;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Райдеры попадания кастомного оружия (условия крит/тип цели/bloodied, урон, лечение, толчок, спас). */
function customOnHit(value: unknown): ItemOnHitDef[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0 || value.length > 6) bad('onHit — массив 1..6');
  const out = value.map((entry, index): ItemOnHitDef => {
    const what = `onHit[${index}]`;
    const r = rec(entry, what);
    const id = text(r.id, `${what}.id`, 40);
    if (!/^[a-z0-9_-]+$/i.test(id)) bad(`${what}.id`);
    const rider: ItemOnHitDef = { id };
    if (r.name !== undefined) rider.name = text(r.name, `${what}.name`, 80);
    if (r.charges !== undefined) {
      if (!Array.isArray(r.charges) || r.charges.length === 0 || r.charges.length > 4) bad(`${what}.charges`);
      rider.charges = r.charges.map((n) => intIn(n, `${what}.charges[]`, 1, 20));
    }
    if (r.bonusAction !== undefined) {
      if (typeof r.bonusAction !== 'boolean') bad(`${what}.bonusAction — boolean`);
      if (r.bonusAction) rider.bonusAction = true;
    }
    if (r.condition !== undefined) {
      const condition = customOnHitCondition(r.condition, `${what}.condition`);
      if (condition) rider.condition = condition;
    }
    if (r.damage !== undefined) {
      const d = rec(r.damage, `${what}.damage`);
      const damageType = text(d.damageType, `${what}.damage.damageType`, 30);
      if (!DAMAGE_SET.has(damageType)) bad(`${what}.damage.damageType: ${damageType}`);
      if (d.perCharge !== undefined && typeof d.perCharge !== 'boolean') bad(`${what}.damage.perCharge — boolean`);
      rider.damage = {
        dice: dice(d.dice, `${what}.damage.dice`),
        damageType,
        ...(d.perCharge === true ? { perCharge: true } : {}),
      };
    }
    if (r.heal !== undefined) rider.heal = dice(r.heal, `${what}.heal`);
    if (r.pushFeet !== undefined && r.pullFeet !== undefined) {
      bad(`${what}: pushFeet и pullFeet — только одно направление`);
    }
    if (r.pushFeet !== undefined) rider.pushFeet = intIn(r.pushFeet, `${what}.pushFeet`, 5, 120);
    if (r.pullFeet !== undefined) rider.pullFeet = intIn(r.pullFeet, `${what}.pullFeet`, 5, 120);
    if (r.save !== undefined) {
      const s = rec(r.save, `${what}.save`);
      const onFailRaw = rec(s.onFail, `${what}.save.onFail`);
      const duration = rec(onFailRaw.duration, `${what}.save.onFail.duration`);
      if (duration.type !== 'rounds') bad(`${what}.save.onFail.duration: нужен rounds`);
      const conditions = conditionList(onFailRaw.conditions, `${what}.save.onFail.conditions`);
      if (!conditions?.length) bad(`${what}.save.onFail.conditions: нужно состояние`);
      rider.save = {
        ability: ability(s.ability, `${what}.save.ability`),
        dc: intIn(s.dc, `${what}.save.dc`, 1, 40),
        onFail: {
          ...(onFailRaw.name !== undefined ? { name: text(onFailRaw.name, `${what}.save.onFail.name`, 80) } : {}),
          duration: { type: 'rounds', rounds: intIn(duration.rounds, `${what}.save.onFail.duration.rounds`, 1, 600) },
          conditions,
        },
      };
    }
    if (!rider.damage && !rider.save && !rider.heal && !rider.pushFeet && !rider.pullFeet) {
      bad(`${what}: нужен хотя бы один эффект`);
    }
    return rider;
  });
  if (new Set(out.map((rider) => rider.id)).size !== out.length) bad('onHit: id должны быть уникальны');
  return out;
}

function triggerEffectsList(raw: unknown, what: string): MonsterAbilityEffect[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 6) bad(`${what} — массив 1..6`);
  return raw.map((entry, index) => {
    const r = rec(entry, `${what}[${index}]`);
    const condition = text(r.condition, `${what}[${index}].condition`, 30);
    if (!CONDITION_SET.has(condition)) bad(`${what}[${index}].condition: ${condition}`);
    const duration = reactionDuration(r.duration, `${what}[${index}].duration`);
    if (!duration) bad(`${what}[${index}].duration — обязательна`);
    return { condition: condition as ConditionKey, duration };
  });
}

function triggerTempHp(value: unknown, what: string): string {
  const raw = text(value, what, 40);
  try {
    parseDiceExpression(raw);
  } catch {
    bad(`${what} — некорректная формула`);
  }
  return raw;
}

/** Автотриггеры кастомного предмета (как триггерные способности босса). */
function artifactTriggers(value: unknown, charges: number | undefined): ItemTriggerDef[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0 || value.length > 6) {
    bad('mechanics.triggers — массив 1..6');
  }
  const seen = new Set<string>();
  return value.map((entry, index): ItemTriggerDef => {
    const what = `mechanics.triggers[${index}]`;
    const r = rec(entry, what);
    const id = text(r.id, `${what}.id`, 40);
    if (!ACTION_ID_RE.test(id) || seen.has(id)) bad(`${what}.id: ${id}`);
    seen.add(id);
    const triggerText = text(r.trigger, `${what}.trigger`, 20);
    if (
      triggerText !== 'takeDamage' &&
      triggerText !== 'death' &&
      triggerText !== 'hitByAttack' &&
      triggerText !== 'saveFailed'
    ) {
      bad(`${what}.trigger: ${triggerText}`);
    }
    const sideText = text(r.side, `${what}.side`, 10);
    if (sideText !== 'any' && sideText !== 'hostile' && sideText !== 'ally') bad(`${what}.side: ${sideText}`);
    const out: ItemTriggerDef = {
      id,
      trigger: triggerText as AbilityTriggerKind,
      radiusFeet: intIn(r.radiusFeet, `${what}.radiusFeet`, 5, 300),
      side: sideText,
    };
    if (r.name !== undefined) out.name = text(r.name, `${what}.name`, 80);
    if (r.triggerAbility !== undefined) out.triggerAbility = ability(r.triggerAbility, `${what}.triggerAbility`);
    if (r.chargeCost !== undefined) {
      const cost = intIn(r.chargeCost, `${what}.chargeCost`, 0, 20);
      if (cost > (charges ?? 0)) bad(`${what}.chargeCost: больше пула charges`);
      if (cost > 0) out.chargeCost = cost;
    }
    if (r.oncePerTurn !== undefined) {
      if (typeof r.oncePerTurn !== 'boolean') bad(`${what}.oncePerTurn — boolean`);
      if (r.oncePerTurn) out.oncePerTurn = true;
    }
    if (r.save !== undefined) {
      const s = rec(r.save, `${what}.save`);
      out.save = { ability: ability(s.ability, `${what}.save.ability`) };
    }
    if (r.dc !== undefined) out.dc = intIn(r.dc, `${what}.dc`, 1, 40);
    if (r.damage !== undefined) {
      const d = rec(r.damage, `${what}.damage`);
      const damage: { dice: string; types?: string[] } = { dice: dice(d.dice, `${what}.damage.dice`) };
      if (d.types !== undefined) {
        if (!Array.isArray(d.types) || d.types.length === 0 || d.types.length > 4) bad(`${what}.damage.types`);
        const types = d.types.map((t) => text(t, `${what}.damage.types[]`, 30));
        if (types.some((t) => !DAMAGE_SET.has(t))) bad(`${what}.damage.types: неизвестный тип`);
        damage.types = [...new Set(types)];
      }
      out.damage = damage;
    }
    const effects = triggerEffectsList(r.effects, `${what}.effects`);
    if (effects) out.effects = effects;
    const selfEffects = triggerEffectsList(r.selfEffects, `${what}.selfEffects`);
    if (selfEffects) out.selfEffects = selfEffects;
    if (r.tempHp !== undefined) out.tempHp = triggerTempHp(r.tempHp, `${what}.tempHp`);
    if (r.force !== undefined) {
      const f = rec(r.force, `${what}.force`);
      const kind = text(f.kind, `${what}.force.kind`, 10);
      if (kind !== 'push' && kind !== 'pull') bad(`${what}.force.kind: ${kind}`);
      const force: MonsterAbilityForce = {
        kind,
        feet: intIn(f.feet, `${what}.force.feet`, 5, 300),
      };
      if (f.maxSize !== undefined) {
        const size = text(f.maxSize, `${what}.force.maxSize`, 10);
        if (size !== 'normal' && size !== 'large' && size !== 'huge') bad(`${what}.force.maxSize: ${size}`);
        force.maxSize = size;
      }
      out.force = force;
    }
    if (!out.damage && !out.effects?.length && !out.selfEffects?.length && !out.tempHp && !out.force) {
      bad(`${what}: нужен хотя бы один эффект`);
    }
    return out;
  });
}

/** Кастомный предмет (пассивные модификаторы, оружие, действия, реакции, заряды/использования). */
function buildCustomArtifact(r: Record<string, unknown>): ItemDef {
  const name = text(r.name, 'name', 80);
  const rawKey = typeof r.key === 'string' && r.key.trim() ? r.key.trim() : `${CUSTOM_ITEM_PREFIX}${name}`;
  const key = rawKey.startsWith(CUSTOM_ITEM_PREFIX) ? rawKey : `${CUSTOM_ITEM_PREFIX}${rawKey}`;
  if (key.length > 120) bad('ключ длиннее 120 символов');
  if (r.consumable !== undefined) bad('предмет не может быть расходником');
  if (r.use !== undefined) bad('у предмета не должно быть use');
  const slotText = text(r.slot, 'slot', 20);
  if (!ITEM_SLOTS.includes(slotText as ItemSlot)) bad(`slot: ${slotText}`);
  const rarity = ARTIFACT_RARITIES.includes(r.rarity as ItemRarity) ? (r.rarity as ItemRarity) : 'uncommon';
  const rawDescription = typeof r.description === 'string' ? r.description.trim() : '';
  const description = rawDescription.slice(0, CUSTOM_ITEM_DESCRIPTION_MAX);
  let armor: ItemArmorDef | undefined;
  if (r.armor !== undefined) {
    if (slotText !== 'armor' && slotText !== 'shield') bad('armor — только для слотов armor и shield');
    armor = customArmor(r.armor, slotText as 'armor' | 'shield');
  }
  let weapon: ItemWeaponDef | undefined;
  if (r.weapon !== undefined) {
    if (armor) bad('weapon и armor несовместимы');
    weapon = customWeapon(r.weapon, slotText as ItemSlot);
  }
  const mechanicsRaw = r.mechanics === undefined ? {} : rec(r.mechanics, 'mechanics');
  let effects: ItemEffectDef[] = [];
  if (mechanicsRaw.effects !== undefined) {
    const effectsRaw = mechanicsRaw.effects;
    if (!Array.isArray(effectsRaw) || effectsRaw.length === 0 || effectsRaw.length > 8) {
      bad('mechanics.effects — массив 1..8');
    }
    effects = effectsRaw.map((entry, index) => {
      const effectRaw = rec(entry, `mechanics.effects[${index}]`);
      if (Array.isArray(effectRaw.modifiers) && effectRaw.modifiers.length > 8) {
        bad(`mechanics.effects[${index}]: слишком много модификаторов (максимум 8)`);
      }
      const mods = modifiers(effectRaw.modifiers);
      const light = effectRaw.light !== undefined ? customLight(effectRaw.light) : undefined;
      if (!mods?.length && !light) bad(`mechanics.effects[${index}]: нужен хотя бы один модификатор или свет`);
      if (mods?.some((mod) => !MOD_TARGETS_ARTIFACT.includes(mod.target))) {
        bad(`mechanics.effects[${index}]: цель модификатора не поддерживается предметом`);
      }
      // Оружейные фильтры (привязка к оружию, тип цели, крит-бонус) — только у предмета-оружия.
      if (
        !weapon &&
        mods?.some(
          (mod) =>
            mod.filter?.weaponKey ||
            mod.filter?.targetTypes?.length ||
            mod.filter?.excludeTargetTypes?.length ||
            mod.filter?.crit !== undefined ||
            mod.filter?.nat20 !== undefined
        )
      ) {
        bad(`mechanics.effects[${index}]: оружейные фильтры доступны только предмету-оружию`);
      }
      return {
        ...(mods?.length ? { modifiers: mods } : {}),
        ...(light ? { light } : {}),
      };
    });
  }
  let charges: number | undefined;
  if (r.charges !== undefined) charges = intIn(r.charges, 'charges', 1, 20);
  let chargesReset: 'short' | 'long' | undefined;
  if (r.chargesReset !== undefined) {
    const resetText = text(r.chargesReset, 'chargesReset', 10);
    if (resetText !== 'short' && resetText !== 'long') bad(`chargesReset: ${resetText}`);
    if (charges === undefined) bad('chargesReset без charges');
    chargesReset = resetText;
  }
  const uses = artifactUses(r.uses);
  const onHit = customOnHit(r.onHit);
  if (onHit?.some((rider) => rider.charges?.some((n) => n > (charges ?? 0)))) {
    bad('onHit: стоимость в зарядах больше пула charges предмета');
  }
  const activeActions = artifactActiveActions(r.activeActions, charges, uses);
  const actionIds = new Set((activeActions ?? []).map((action) => action.id));
  const reactions = artifactReactions(mechanicsRaw.reactions, charges, uses, actionIds);
  const triggers = artifactTriggers(mechanicsRaw.triggers, charges);
  if (
    !effects.length &&
    !activeActions?.length &&
    !reactions?.length &&
    !triggers?.length &&
    !armor &&
    !weapon &&
    !onHit?.length
  ) {
    bad('нужен хотя бы один модификатор, свет, активное действие, реакция, триггер, райдер или оружие');
  }
  return {
    key,
    name,
    source: 'CUSTOM',
    rarity,
    slot: slotText as ItemSlot,
    description,
    ...(armor ? { armor } : {}),
    ...(weapon ? { weapon } : {}),
    ...(charges !== undefined ? { charges } : {}),
    ...(chargesReset !== undefined ? { chargesReset } : {}),
    ...(uses ? { uses } : {}),
    ...(onHit ? { onHit } : {}),
    ...(activeActions ? { activeActions } : {}),
    mechanics: {
      ...(effects.length ? { effects } : {}),
      ...(reactions ? { reactions } : {}),
      ...(triggers ? { triggers } : {}),
    },
  };
}

/** Собирает и проверяет кастомное зелье; неизвестные поля отбрасываются. */
function buildCustomPotion(r: Record<string, unknown>): ItemDef {
  const name = text(r.name, 'name', 80);
  const rawKey = typeof r.key === 'string' && r.key.trim() ? r.key.trim() : `${CUSTOM_ITEM_PREFIX}${name}`;
  const key = rawKey.startsWith(CUSTOM_ITEM_PREFIX) ? rawKey : `${CUSTOM_ITEM_PREFIX}${rawKey}`;
  if (key.length > 120) bad('ключ длиннее 120 символов');
  if (r.consumable !== undefined && r.consumable !== 'potion') bad('поддерживаются только зелья');
  if (r.slot !== undefined && r.slot) bad('зелье не может иметь слот экипировки');
  const rarity = RARITIES.includes(r.rarity as ItemRarity) ? (r.rarity as ItemRarity) : 'uncommon';
  let color: string | undefined;
  if (r.color !== undefined) {
    const colorText = text(r.color, 'color', 7);
    if (!/^#[0-9a-f]{6}$/i.test(colorText)) bad('color — формат #rrggbb');
    color = colorText.toLowerCase();
  }
  const rawDescription = typeof r.description === 'string' ? r.description.trim() : '';
  const description = rawDescription.slice(0, CUSTOM_ITEM_DESCRIPTION_MAX);
  const useRaw = rec(r.use, 'use');
  const cost = text(useRaw.cost, 'use.cost', 12);
  if (!COSTS.includes(cost as (typeof COSTS)[number])) bad('use.cost');
  const rawDuration =
    useRaw.durationRounds !== undefined ? intIn(useRaw.durationRounds, 'use.durationRounds', 1, 9999) : undefined;
  let heal: string | undefined;
  if (useRaw.heal !== undefined) heal = dice(useRaw.heal, 'use.heal');

  const rawEffects: unknown[] = [];
  if (useRaw.effects !== undefined) {
    if (!Array.isArray(useRaw.effects)) bad('use.effects — массив');
    rawEffects.push(...useRaw.effects);
  }
  if (rawEffects.length > 12) bad('слишком много эффектов (максимум 12)');
  const effects = rawEffects.map(effectDef);

  const rawSpells: unknown[] = [];
  if (useRaw.spellEffects !== undefined) {
    if (!Array.isArray(useRaw.spellEffects)) bad('use.spellEffects — массив');
    rawSpells.push(...useRaw.spellEffects);
  }
  if (rawSpells.length > 8) bad('слишком много эффектов заклинаний (максимум 8)');
  const spellEffects = rawSpells.map(spellEffectDef);
  if (!heal && !effects.length && !spellEffects.length) bad('нужен хотя бы один эффект или лечение');

  // Единая длительность зелья: явная `use.durationRounds`, иначе 1 час.
  // Все эффекты выравниваются по ней.
  const durationRounds = rawDuration ?? 600;
  for (const effect of effects) effect.durationRounds = durationRounds;
  for (const spell of spellEffects) spell.durationRounds = durationRounds;

  const use: ItemUseDef = {
    cost: cost as ItemUseDef['cost'],
    durationRounds,
    ...(heal ? { heal } : {}),
    ...(effects.length ? { effects } : {}),
    ...(spellEffects.length ? { spellEffects } : {}),
  };
  return {
    key,
    name,
    source: 'CUSTOM',
    rarity,
    consumable: 'potion',
    description,
    ...(color ? { color } : {}),
    mechanics: {},
    use,
  };
}

/** Импорт/сохранение кастомного зелья (ошибка — исключение с причиной). */
export function importCustomItem(raw: unknown): ItemDef {
  const item = buildCustomItem(raw);
  if (!item.key.startsWith(CUSTOM_ITEM_PREFIX)) bad('ключ должен начинаться с CUSTOM:');
  return item;
}

/** Нормализация сохранённого кастомного предмета при загрузке комнаты: битые записи отбрасываются. */
export function normalizeStoredCustomItem(raw: unknown): ItemDef | null {
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    if (typeof (raw as { key?: unknown }).key !== 'string') return null;
    if (!(raw as { key: string }).key.startsWith(CUSTOM_ITEM_PREFIX)) return null;
    return buildCustomItem(raw);
  } catch {
    return null;
  }
}
