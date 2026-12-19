import type {
  AbilityKey,
  AutomationDef,
  ConditionKey,
  GrantedAction,
  ItemDef,
  ItemRarity,
  ItemSlot,
  ItemSpellEffectDef,
  ItemUseDef,
  ItemUseEffectDef,
  Modifier,
  ModifierFilter,
  ModifierMode,
  ModifierTarget,
  TriggerInstance,
} from 'shared/domain';
import { modifierModeAllowed } from 'shared/domain';
import { DAMAGE_TYPES, parseDiceExpression } from 'shared';
import {
  CONDITION_KEYS,
  CUSTOM_ITEM_DESCRIPTION_MAX,
  CUSTOM_ITEM_PREFIX,
  POTION_SPELL_EFFECTS,
  isLegacyCustomItemDescription,
  potionSpellEffectOption,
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

/** Кастомный предмет (пассивные модификаторы, слот экипировки). */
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
  const mechanicsRaw = r.mechanics === undefined ? {} : rec(r.mechanics, 'mechanics');
  const effectsRaw = mechanicsRaw.effects;
  if (!Array.isArray(effectsRaw) || effectsRaw.length === 0 || effectsRaw.length > 8) {
    bad('mechanics.effects — массив 1..8');
  }
  const effects = effectsRaw.map((entry, index) => {
    const effectRaw = rec(entry, `mechanics.effects[${index}]`);
    if (Array.isArray(effectRaw.modifiers) && effectRaw.modifiers.length > 8) {
      bad(`mechanics.effects[${index}]: слишком много модификаторов (максимум 8)`);
    }
    const mods = modifiers(effectRaw.modifiers);
    if (!mods?.length) bad(`mechanics.effects[${index}]: нужен хотя бы один модификатор`);
    if (mods.some((mod) => !MOD_TARGETS_ARTIFACT.includes(mod.target))) {
      bad(`mechanics.effects[${index}]: цель модификатора не поддерживается предметом`);
    }
    return { modifiers: mods };
  });
  return {
    key,
    name,
    source: 'CUSTOM',
    rarity,
    slot: slotText as ItemSlot,
    description,
    mechanics: { effects },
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
  const description = isLegacyCustomItemDescription(rawDescription, name)
    ? ''
    : rawDescription.slice(0, CUSTOM_ITEM_DESCRIPTION_MAX);
  const useRaw = rec(r.use, 'use');
  const cost = text(useRaw.cost, 'use.cost', 12);
  if (!COSTS.includes(cost as (typeof COSTS)[number])) bad('use.cost');
  const rawDuration =
    useRaw.durationRounds !== undefined ? intIn(useRaw.durationRounds, 'use.durationRounds', 1, 9999) : undefined;
  let heal: string | undefined;
  if (useRaw.heal !== undefined) heal = dice(useRaw.heal, 'use.heal');

  const rawEffects: unknown[] = [];
  if (useRaw.effect !== undefined) rawEffects.push(useRaw.effect);
  if (useRaw.effects !== undefined) {
    if (!Array.isArray(useRaw.effects)) bad('use.effects — массив');
    rawEffects.push(...useRaw.effects);
  }
  if (rawEffects.length > 12) bad('слишком много эффектов (максимум 12)');
  const effects = rawEffects.map(effectDef);

  const rawSpells: unknown[] = [];
  if (useRaw.spellEffect !== undefined) rawSpells.push(useRaw.spellEffect);
  if (useRaw.spellEffects !== undefined) {
    if (!Array.isArray(useRaw.spellEffects)) bad('use.spellEffects — массив');
    rawSpells.push(...useRaw.spellEffects);
  }
  if (rawSpells.length > 8) bad('слишком много эффектов заклинаний (максимум 8)');
  const spellEffects = rawSpells.map(spellEffectDef);
  if (!heal && !effects.length && !spellEffects.length) bad('нужен хотя бы один эффект или лечение');

  // Единая длительность зелья: явная `use.durationRounds`, иначе минимальная из эффектов
  // (старые записи), иначе 1 час. Все эффекты выравниваются по ней.
  const declaredDurations = [...effects, ...spellEffects]
    .map((entry) => entry.durationRounds)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0);
  const durationRounds = rawDuration ?? (declaredDurations.length ? Math.min(...declaredDurations) : 600);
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
