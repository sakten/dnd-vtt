import { MAX_CONDITIONS, MAX_EFFECTS, MAX_MODIFIERS, type AbilityKey } from '../domain/core';
import type {
  ConditionInstance,
  ConditionKey,
  EffectDuration,
  EffectInstance,
  EffectTurnPayload,
  Modifier,
  ModifierFilter,
  ModifierMode,
  ModifierTarget,
  Restrictions,
  TriggerEvent,
  TriggerInstance,
} from '../domain/effects';
import { TRIGGER_EVENTS } from '../domain/effects';
import { clampInt, isAbilityKey, newId } from './internal';
import { normalizeSenses } from './sense';
import type { GrantedAction, LightSource } from '../domain/automation';
import { CONDITION_KEYS } from '../rules/conditions';
import { CREATURE_TYPES, DAMAGE_TYPES } from '../labels';

const DAMAGE_KEYS = new Set(DAMAGE_TYPES.map((d) => d.key));

/** Потолок persisted-триггеров на эффект. */
const MAX_TRIGGERS = 24;

/** Payload начала/конца хода: временные HP и/или повторный урон. */
function parseTurnTrigger(value: unknown): EffectTurnPayload | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as { tempHp?: unknown; damage?: { dice?: unknown; types?: unknown } };
  const payload: EffectTurnPayload = {};
  const tempHp = clampInt(raw.tempHp, 0, 999, 0);
  if (tempHp > 0) payload.tempHp = tempHp;
  if (raw.damage && typeof raw.damage === 'object' && typeof raw.damage.dice === 'string' && raw.damage.dice.trim()) {
    payload.damage = {
      dice: raw.damage.dice.trim().slice(0, 40),
      ...(Array.isArray(raw.damage.types)
        ? { types: raw.damage.types.filter((t): t is string => typeof t === 'string').slice(0, 4) }
        : {}),
    };
  }
  return payload.tempHp || payload.damage ? payload : undefined;
}

/** Триггеры эффекта (R16): события × операции; неизвестное отбрасывается. */
function normalizeTriggers(raw: unknown): TriggerInstance[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: TriggerInstance[] = [];
  for (const item of raw.slice(0, MAX_TRIGGERS)) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    if (!TRIGGER_EVENTS.includes(t.on as TriggerEvent)) continue;
    const trigger: TriggerInstance = { on: t.on as TriggerEvent };
    if (t.save && typeof t.save === 'object') {
      const s = t.save as Record<string, unknown>;
      if (isAbilityKey(s.ability)) {
        trigger.save = {
          ability: s.ability,
          ...(typeof s.dc === 'number' ? { dc: clampInt(s.dc, 0, 40, 10) } : {}),
          ...(s.advantage === true ? { advantage: true } : {}),
        };
      }
    }
    if (t.damage && typeof t.damage === 'object') {
      const d = t.damage as Record<string, unknown>;
      if (d.to === 'source' || d.to === 'self') {
        const payload: NonNullable<TriggerInstance['damage']> = { to: d.to };
        if (typeof d.dice === 'string' && d.dice.trim()) payload.dice = d.dice.trim().slice(0, 40);
        if (typeof d.amount === 'number') payload.amount = clampInt(d.amount, 0, 999, 0);
        if (typeof d.damageType === 'string' && d.damageType) payload.damageType = d.damageType.slice(0, 40);
        if (typeof d.feet === 'number') payload.feet = clampInt(d.feet, 5, 120, 5);
        if (d.proficiency === true) payload.proficiency = true;
        if (d.oncePerTurn === true) payload.oncePerTurn = true;
        if (d.meleeOnly === true) payload.meleeOnly = true;
        if (d.requiresTempHp === true) payload.requiresTempHp = true;
        if (typeof d.requiresMark === 'string' && d.requiresMark.trim()) {
          payload.requiresMark = d.requiresMark.trim().slice(0, 80);
        }
        if (
          payload.dice !== undefined ||
          payload.amount !== undefined ||
          payload.proficiency === true
        ) {
          trigger.damage = payload;
        }
      }
    }
    if (t.reduce && typeof t.reduce === 'object') {
      const r = t.reduce as Record<string, unknown>;
      const types = Array.isArray(r.types)
        ? r.types.filter((x): x is string => typeof x === 'string' && DAMAGE_KEYS.has(x)).slice(0, 12)
        : [];
      if (typeof r.dice === 'string' && r.dice.trim() && types.length) {
        trigger.reduce = {
          dice: r.dice.trim().slice(0, 40),
          types: [...new Set(types)],
          ...(r.attackOnly === true ? { attackOnly: true } : {}),
          ...(r.requiresArmor === 'light' || r.requiresArmor === 'medium' || r.requiresArmor === 'heavy'
            ? { requiresArmor: r.requiresArmor }
            : {}),
        };
      }
    }
    if (t.extraDamage && typeof t.extraDamage === 'object') {
      const x = t.extraDamage as Record<string, unknown>;
      if (typeof x.dice === 'string' && x.dice.trim() && typeof x.damageType === 'string' && DAMAGE_KEYS.has(x.damageType)) {
        // Ровно один режим: раз за ход (Elemental Bane) или от атак источника (Spirit Shroud).
        const oncePerTurn = x.oncePerTurn === true;
        const fromSource = x.from === 'source';
        if (oncePerTurn !== fromSource) {
          trigger.extraDamage = {
            dice: x.dice.trim().slice(0, 40),
            damageType: x.damageType,
            ...(oncePerTurn ? { oncePerTurn: true } : { from: 'source' as const }),
          };
        }
      }
    }
    if (t.redirect === 'linked') trigger.redirect = 'linked';
    if (t.endEffect === true) trigger.endEffect = true;
    if (t.repeatSave && typeof t.repeatSave === 'object') {
      trigger.repeatSave = (t.repeatSave as Record<string, unknown>).advantage === true ? { advantage: true } : {};
    }
    if (t.preventHeal === true) trigger.preventHeal = true;
    if (t.maximizeHeal === true) trigger.maximizeHeal = true;
    if (t.survive && typeof t.survive === 'object' && (t.survive as Record<string, unknown>).hp === 1) {
      trigger.survive = { hp: 1 };
    }
    if (t.rollMode === 'advantage') trigger.rollMode = 'advantage';
    if (t.noDamageOnSuccess === true) trigger.noDamageOnSuccess = true;
    if (t.reaction && typeof t.reaction === 'object') {
      const r = t.reaction as Record<string, unknown>;
      if (r.kind === 'ward' && Array.isArray(r.types)) {
        const types = r.types.filter((x): x is string => typeof x === 'string' && !!x).slice(0, 12);
        if (types.length) trigger.reaction = { kind: 'ward', types: [...new Set(types)] };
      } else if (
        r.kind === 'saveCondition' &&
        isAbilityKey(r.ability) &&
        typeof r.condition === 'string' &&
        (CONDITION_KEYS as string[]).includes(r.condition)
      ) {
        trigger.reaction = {
          kind: 'saveCondition',
          ability: r.ability,
          feet: clampInt(r.feet, 5, 600, 60),
          condition: r.condition as ConditionKey,
        };
      }
    }
    const turn = parseTurnTrigger(t.turn);
    if (turn) trigger.turn = turn;
    if (Object.keys(trigger).length > 1) out.push(trigger);
  }
  return out.length ? out : undefined;
}

const MODIFIER_TARGETS: ModifierTarget[] = [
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
const MODIFIER_MODES: ModifierMode[] = [
  'add',
  'multiply',
  'set',
  'advantage',
  'disadvantage',
  'resistance',
  'immunity',
  'vulnerability',
];

/** Булевы ограничения экономики, переносимые из `restrictions` как есть. */
const RESTRICTION_KEYS = [
  'noActions',
  'noBonus',
  'noActionsFromEffect',
  'noReactions',
  'noOpportunityAttacks',
  'ignoresOpportunityAttacks',
  'oneAttackOnly',
  'actionOrBonusOnly',
  'noSpells',
] as const;

function normalizeModifierFilter(raw: unknown): ModifierFilter | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const f = raw as Record<string, unknown>;
  const out: ModifierFilter = {};
  if (f.attackType === 'melee' || f.attackType === 'ranged') out.attackType = f.attackType;
  if (isAbilityKey(f.ability)) out.ability = f.ability;
  if (typeof f.skill === 'string') out.skill = f.skill.slice(0, 40);
  if (typeof f.damageType === 'string') out.damageType = f.damageType.slice(0, 40);
  if (f.rangeType === 'melee' || f.rangeType === 'ranged' || f.rangeType === 'none') out.rangeType = f.rangeType;
  if (typeof f.targetId === 'string' && f.targetId) out.targetId = f.targetId.slice(0, 80);
  if (f.direction === 'self' || f.direction === 'against') out.direction = f.direction;
  if (typeof f.otherThanSource === 'boolean') out.otherThanSource = f.otherThanSource;
  if (typeof f.sourceOnly === 'boolean') out.sourceOnly = f.sourceOnly;
  if (typeof f.weapon === 'boolean') out.weapon = f.weapon;
  if (typeof f.weaponKey === 'string' && f.weaponKey.trim()) out.weaponKey = f.weaponKey.trim().slice(0, 80);
  if (typeof f.unarmed === 'boolean') out.unarmed = f.unarmed;
  const rawConditions = Array.isArray(f.conditions) ? f.conditions : [];
  const conditions = rawConditions.filter(
    (c): c is ConditionKey => typeof c === 'string' && (CONDITION_KEYS as string[]).includes(c)
  );
  if (conditions.length) out.conditions = [...new Set(conditions)];
  if (typeof f.magical === 'boolean') out.magical = f.magical;
  if (typeof f.concentration === 'boolean') out.concentration = f.concentration;
  if (typeof f.kenseiWeapon === 'boolean') out.kenseiWeapon = f.kenseiWeapon;
  if (f.crit === true) out.crit = true;
  else if (f.crit === false) out.crit = false;
  if (f.nat20 === true) out.nat20 = true;
  else if (f.nat20 === false) out.nat20 = false;
  const creatureTypeList = (value: unknown): string[] | undefined => {
    if (!Array.isArray(value)) return undefined;
    const types = value.filter((t): t is string => typeof t === 'string' && CREATURE_TYPES.some((c) => c.key === t));
    return types.length ? [...new Set(types)] : undefined;
  };
  const creatureTypes = creatureTypeList(f.creatureTypes);
  if (creatureTypes) out.creatureTypes = creatureTypes;
  const targetTypes = creatureTypeList(f.targetTypes);
  if (targetTypes) out.targetTypes = targetTypes;
  const excludeTargetTypes = creatureTypeList(f.excludeTargetTypes);
  if (excludeTargetTypes) out.excludeTargetTypes = excludeTargetTypes;
  return Object.keys(out).length ? out : undefined;
}

function normalizeModifier(raw: unknown): Modifier | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Partial<Modifier>;
  if (!MODIFIER_TARGETS.includes(m.target as ModifierTarget)) return null;
  if (!MODIFIER_MODES.includes(m.mode as ModifierMode)) return null;
  const value = typeof m.value === 'string' ? m.value.slice(0, 40) : clampInt(m.value, -9999, 9999, 0);
  return {
    id: typeof m.id === 'string' && m.id ? m.id : newId(),
    target: m.target as ModifierTarget,
    mode: m.mode as ModifierMode,
    value,
    ...(typeof m.min === 'number' ? { min: clampInt(m.min, -999, 999, 0) } : {}),
    filter: normalizeModifierFilter(m.filter),
  };
}

export function normalizeEffectDuration(raw: unknown): EffectDuration | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  if (d.type === 'rounds') return { type: 'rounds', rounds: clampInt(d.rounds, 0, 9999, 0) };
  if (d.type === 'untilSave') {
    if (!isAbilityKey(d.ability)) return null;
    const rawDamage = d.damage as { dice?: unknown; types?: unknown } | undefined;
    const damage =
      rawDamage && typeof rawDamage.dice === 'string' && rawDamage.dice.trim()
        ? {
            dice: rawDamage.dice.trim().slice(0, 40),
            types: Array.isArray(rawDamage.types)
              ? rawDamage.types.filter((t): t is string => typeof t === 'string' && DAMAGE_KEYS.has(t)).slice(0, 4)
              : [],
          }
        : undefined;
    return {
      type: 'untilSave',
      ability: d.ability,
      dc: clampInt(d.dc, 0, 40, 0),
      timing: d.timing === 'start' ? 'start' : d.timing === 'damage' ? 'damage' : 'end',
      ...(damage ? { damage } : {}),
    };
  }
  if (d.type === 'endOfTurn') {
    return {
      type: 'endOfTurn',
      of: d.of === 'target' ? 'target' : 'source',
      ...(d.timing === 'end' ? { timing: 'end' as const } : {}),
    };
  }
  if (d.type === 'concentration') return { type: 'concentration' };
  if (d.type === 'permanent') return { type: 'permanent' };
  return null;
}

/** Ограничения экономики: булевы ключи + шанс провала соматики. */
function normalizeRestrictions(raw: unknown): Restrictions | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw as Record<string, unknown>;
  const restrictions: Restrictions = {};
  for (const key of RESTRICTION_KEYS) {
    if (value[key] === true) restrictions[key] = true;
  }
  if (typeof value.spellFailureChance === 'number' && Number.isFinite(value.spellFailureChance)) {
    restrictions.spellFailureChance = clampInt(value.spellFailureChance, 0, 100, 0);
  }
  return Object.keys(restrictions).length ? restrictions : undefined;
}

/** `EffectInstance.onEnd` (Haste): минимальный набор полей для наложения при снятии. */
function normalizeEndEffect(raw: unknown): NonNullable<EffectInstance['onEnd']> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const e = raw as Record<string, unknown>;
  const duration = normalizeEffectDuration(e.duration);
  const name = typeof e.name === 'string' && e.name.trim() ? e.name.trim().slice(0, 60) : undefined;
  if (!duration || !name) return undefined;
  const modifiers = (Array.isArray(e.modifiers) ? e.modifiers : [])
    .map(normalizeModifier)
    .filter((m): m is Modifier => m !== null)
    .slice(0, MAX_MODIFIERS);
  const conditions = Array.isArray(e.conditions)
    ? e.conditions
        .filter((c): c is ConditionKey => typeof c === 'string' && (CONDITION_KEYS as string[]).includes(c))
        .slice(0, MAX_CONDITIONS)
    : [];
  const restrictions = normalizeRestrictions(e.restrictions);
  return {
    name,
    duration,
    modifiers,
    ...(restrictions ? { restrictions } : {}),
    ...(conditions.length ? { conditions } : {}),
  };
}

export function normalizeConditions(raw: unknown): ConditionInstance[] {
  if (!Array.isArray(raw)) return [];
  const out: ConditionInstance[] = [];
  for (const item of raw.slice(0, MAX_CONDITIONS)) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Partial<ConditionInstance>;
    const key = typeof c.key === 'string' && c.key ? c.key : 'custom';
    const condition: ConditionInstance = {
      key: key as ConditionKey,
      name: typeof c.name === 'string' && c.name.trim() ? c.name.trim().slice(0, 40) : key,
      rounds: c.rounds === undefined || c.rounds === null ? null : clampInt(c.rounds, 0, 9999, 0),
    };
    if (c.key === 'exhaustion') condition.level = clampInt(c.level, 1, 6, 1);
    if (typeof c.sourceId === 'string' && c.sourceId) condition.sourceId = c.sourceId;
    if (typeof c.sourceKey === 'string' && c.sourceKey) condition.sourceKey = c.sourceKey.slice(0, 80);
    if (typeof c.effectId === 'string' && c.effectId) condition.effectId = c.effectId.slice(0, 80);
    if (c.save && typeof c.save === 'object' && isAbilityKey(c.save.ability)) {
      condition.save = {
        ability: c.save.ability,
        dc: clampInt(c.save.dc, 0, 40, 0),
        timing: c.save.timing === 'start' ? 'start' : 'end',
      };
    }
    out.push(condition);
  }
  return out;
}

export function normalizeEffects(raw: unknown): EffectInstance[] {
  if (!Array.isArray(raw)) return [];
  const out: EffectInstance[] = [];
  for (const item of raw.slice(0, MAX_EFFECTS)) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Partial<EffectInstance>;
    const duration = normalizeEffectDuration(e.duration);
    if (!duration) continue;
    const modifiers = (Array.isArray(e.modifiers) ? e.modifiers : [])
      .map(normalizeModifier)
      .filter((m): m is Modifier => m !== null)
      .slice(0, MAX_MODIFIERS);
    const effect: EffectInstance = {
      id: typeof e.id === 'string' && e.id ? e.id : newId(),
      name: typeof e.name === 'string' && e.name.trim() ? e.name.trim().slice(0, 60) : 'Эффект',
      duration,
      modifiers,
    };
    if (typeof e.sourceKey === 'string' && e.sourceKey) effect.sourceKey = e.sourceKey;
    if (typeof e.sourceId === 'string' && e.sourceId) effect.sourceId = e.sourceId;
    // Ссылка на зону-ауру: без неё эффект не снимается при выходе из зоны
    // и при её окончании (Spirit Shroud/Spirit Guardians/HoH и подобные).
    if (typeof e.zoneId === 'string' && e.zoneId) effect.zoneId = e.zoneId.slice(0, 80);
    if (e.concentration === true) effect.concentration = true;
    if (e.concentrationAdvantage === true) effect.concentrationAdvantage = true;
    if (e.anchor === true) effect.anchor = true;
    if (typeof e.maxRounds === 'number' && Number.isFinite(e.maxRounds)) {
      effect.maxRounds = clampInt(e.maxRounds, 1, 9999, 10);
    }
    if (e.hidden === true) effect.hidden = true;
    if (e.size && typeof e.size === 'object') {
      const s = e.size as { cells?: unknown; previous?: unknown };
      const cells = clampInt(s.cells, 1, 8, 0);
      const previous = clampInt(s.previous, 1, 8, 0);
      if (cells > 0 && previous > 0) effect.size = { cells, previous };
    }
    if (e.consumeOnAttackRoll === true) effect.consumeOnAttackRoll = true;
    if (e.consumeOnIncomingAttack === true) effect.consumeOnIncomingAttack = true;
    if (e.consumeOnSourceAttack === true) effect.consumeOnSourceAttack = true;
    if (e.consumeOnSave === true) effect.consumeOnSave = true;
    if (e.magicWeapon === true) effect.magicWeapon = true;
    if (Array.isArray(e.magicWeaponKeys)) {
      const keys = [
        ...new Set(
          e.magicWeaponKeys.filter((key): key is string => typeof key === 'string' && !!key.trim()).map((key) => key.trim())
        ),
      ].slice(0, 8);
      if (keys.length) effect.magicWeaponKeys = keys;
    }
    if (isAbilityKey(e.attackAbility)) effect.attackAbility = e.attackAbility;
    if (Array.isArray(e.attackAbilityWeapons)) {
      const keys = [
        ...new Set(
          e.attackAbilityWeapons
            .filter((key): key is string => typeof key === 'string' && !!key.trim())
            .map((key) => key.trim())
        ),
      ].slice(0, 8);
      if (keys.length) effect.attackAbilityWeapons = keys;
    }
    if (typeof e.critThreshold === 'number' && Number.isFinite(e.critThreshold)) {
      effect.critThreshold = clampInt(e.critThreshold, 2, 20, 20);
    }
    if (Array.isArray(e.critThresholdWeapons)) {
      const keys = [
        ...new Set(
          e.critThresholdWeapons
            .filter((key): key is string => typeof key === 'string' && !!key.trim())
            .map((key) => key.trim())
        ),
      ].slice(0, 8);
      if (keys.length) effect.critThresholdWeapons = keys;
    }
    if (e.weaponOverride && typeof e.weaponOverride === 'object') {
      const o = e.weaponOverride as { weapons?: unknown; dice?: unknown; damageType?: unknown; abilityMod?: unknown };
      const weapons = Array.isArray(o.weapons)
        ? o.weapons.filter((w): w is string => typeof w === 'string' && !!w).slice(0, 8)
        : [];
      if (
        weapons.length &&
        typeof o.dice === 'string' &&
        o.dice.trim() &&
        typeof o.damageType === 'string' &&
        o.damageType
      ) {
        effect.weaponOverride = {
          weapons: [...new Set(weapons)],
          dice: o.dice.trim().slice(0, 40),
          damageType: o.damageType.slice(0, 40),
          abilityMod: clampInt(o.abilityMod, -30, 30, 0),
        };
      }
    }
    if (e.saveMarker === true) effect.saveMarker = true;
    const triggers = normalizeTriggers(e.triggers);
    if (triggers) effect.triggers = triggers;
    if (e.immuneToSpeedReduction === true) effect.immuneToSpeedReduction = true;
    if (e.ignoresDifficultTerrain === true) effect.ignoresDifficultTerrain = true;
    if (e.freesHand === true) effect.freesHand = true;
    if (e.maximizeHitDice === true) effect.maximizeHitDice = true;
    if (Array.isArray(e.ignoreResistances)) {
      const types = [
        ...new Set(
          e.ignoreResistances.filter((type): type is string => typeof type === 'string' && DAMAGE_KEYS.has(type))
        ),
      ].slice(0, 4);
      if (types.length) effect.ignoreResistances = types;
    }
    if (e.extraDamageDealt && typeof e.extraDamageDealt === 'object') {
      const extra = e.extraDamageDealt as { amount?: unknown; damageType?: unknown; oncePerTurn?: unknown };
      const amount = clampInt(extra.amount, 0, 100, 0);
      if (amount > 0 && typeof extra.damageType === 'string' && DAMAGE_KEYS.has(extra.damageType)) {
        effect.extraDamageDealt = {
          amount,
          damageType: extra.damageType,
          ...(extra.oncePerTurn === true ? { oncePerTurn: true } : {}),
        };
      }
    }
    if (e.seesInvisible === true) effect.seesInvisible = true;
    if (typeof e.viewFrom === 'string' && e.viewFrom) effect.viewFrom = e.viewFrom.slice(0, 80);
    if (e.banish && typeof e.banish === 'object') {
      const b = e.banish as { x?: unknown; y?: unknown };
      if (typeof b.x === 'number' && typeof b.y === 'number' && Number.isFinite(b.x) && Number.isFinite(b.y)) {
        effect.banish = { x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10 };
      }
    }
    if (e.dominates === true) effect.dominates = true;
    if (e.prevFaction === 'ally' || e.prevFaction === 'enemy' || e.prevFaction === 'neutral') {
      effect.prevFaction = e.prevFaction;
    }
    if (e.turnDodge && typeof e.turnDodge === 'object') {
      const d = e.turnDodge as { ability?: unknown; dc?: unknown };
      if (isAbilityKey(d.ability)) {
        effect.turnDodge = { ability: d.ability, dc: clampInt(d.dc, 0, 40, 10) };
      }
    }
    if (e.charges && typeof e.charges === 'object') {
      const charges = e.charges as { remaining?: unknown; on?: unknown };
      if (charges.on === undefined || charges.on === 'rangedWeaponAttack') {
        effect.charges = {
          remaining: clampInt(charges.remaining, 0, 99, 0),
          ...(charges.on === 'rangedWeaponAttack' ? { on: 'rangedWeaponAttack' as const } : {}),
        };
      }
    }
    if (e.abilitySet && typeof e.abilitySet === 'object') {
      const set: Partial<Record<AbilityKey, number>> = {};
      for (const [key, value] of Object.entries(e.abilitySet as Record<string, unknown>)) {
        if (isAbilityKey(key) && typeof value === 'number' && Number.isFinite(value)) {
          set[key] = clampInt(value, 1, 30, 10);
        }
      }
      if (Object.keys(set).length) effect.abilitySet = set;
    }
    if (typeof e.fixedDc === 'number' && Number.isFinite(e.fixedDc)) {
      effect.fixedDc = clampInt(e.fixedDc, 1, 40, 10);
    }
    if (typeof e.tempHpGranted === 'number' && Number.isFinite(e.tempHpGranted)) {
      const granted = clampInt(e.tempHpGranted, 0, 999, 0);
      if (granted > 0) effect.tempHpGranted = granted;
    }
    if (e.zephyrStrike && typeof e.zephyrStrike === 'object') {
      const z = e.zephyrStrike as { dice?: unknown; damageType?: unknown; speedFeet?: unknown };
      if (typeof z.dice === 'string' && z.dice.trim() && typeof z.damageType === 'string' && z.damageType) {
        effect.zephyrStrike = {
          dice: z.dice.trim().slice(0, 40),
          damageType: z.damageType.slice(0, 40),
          speedFeet: clampInt(z.speedFeet, 5, 120, 30),
        };
      }
    }
    if (e.commandDirection === 'up' || e.commandDirection === 'down' || e.commandDirection === 'left' || e.commandDirection === 'right') {
      effect.commandDirection = e.commandDirection;
    }
    if (e.shadowBlade && typeof e.shadowBlade === 'object') {
      const b = e.shadowBlade as { dice?: unknown; inHand?: unknown };
      if (typeof b.dice === 'string' && b.dice.trim()) {
        effect.shadowBlade = { dice: b.dice.trim().slice(0, 40), inHand: b.inHand !== false };
      }
    }
    if (Array.isArray(e.conditionImmunities)) {
      const immune = e.conditionImmunities
        .filter((k): k is ConditionKey => typeof k === 'string' && (CONDITION_KEYS as string[]).includes(k))
        .slice(0, 10);
      if (immune.length) effect.conditionImmunities = [...new Set(immune)];
    }
    if (e.conditionImmunitiesFrom && typeof e.conditionImmunitiesFrom === 'object') {
      const raw = e.conditionImmunitiesFrom as { conditions?: unknown; types?: unknown };
      const conditions = Array.isArray(raw.conditions)
        ? raw.conditions.filter((k): k is ConditionKey => typeof k === 'string' && (CONDITION_KEYS as string[]).includes(k))
        : [];
      const types = Array.isArray(raw.types)
        ? raw.types.filter((t): t is string => typeof t === 'string' && CREATURE_TYPES.some((c) => c.key === t))
        : [];
      if (conditions.length && types.length) {
        effect.conditionImmunitiesFrom = {
          conditions: [...new Set(conditions)].slice(0, 10),
          types: [...new Set(types)].slice(0, 14),
        };
      }
    }
    if (e.breakRange && typeof e.breakRange === 'object') {
      const raw = e.breakRange as { feet?: unknown; from?: unknown };
      const feet = clampInt(raw.feet, 5, 1000, 0);
      if (feet > 0 && (raw.from === undefined || raw.from === 'source')) {
        effect.breakRange = { feet, from: 'source' };
      }
    }
    if (typeof e.variant === 'string' && e.variant) effect.variant = e.variant.slice(0, 40);
    if (e.escape && typeof e.escape === 'object') {
      const esc = e.escape as { kind?: unknown; ability?: unknown; skill?: unknown; dc?: unknown; label?: unknown; iconKey?: unknown };
      if (isAbilityKey(esc.ability)) {
        effect.escape = {
          ability: esc.ability,
          dc: clampInt(esc.dc, 0, 40, 10),
          ...(esc.kind === 'save' ? { kind: 'save' as const } : {}),
          ...(typeof esc.skill === 'string' && esc.skill ? { skill: esc.skill.slice(0, 40) } : {}),
          ...(typeof esc.label === 'string' && esc.label ? { label: esc.label.slice(0, 40) } : {}),
          ...(typeof esc.iconKey === 'string' && esc.iconKey ? { iconKey: esc.iconKey.slice(0, 80) } : {}),
        };
      }
    }
    if (e.mark === true) effect.mark = true;
    if (e.light && typeof e.light === 'object') {
      const l = e.light as Partial<LightSource>;
      effect.light = {
        bright: clampInt(l.bright, 0, 1000, 0),
        dim: clampInt(l.dim, 0, 1000, 0),
        ...(l.sunlight === true ? { sunlight: true } : {}),
      };
    }
    if (Array.isArray(e.conditions)) {
      const conditions = e.conditions.filter((c): c is ConditionKey => typeof c === 'string');
      if (conditions.length) effect.conditions = conditions.slice(0, MAX_CONDITIONS);
    }
    if (Array.isArray(e.endsOnConditions)) {
      const ends = e.endsOnConditions.filter(
        (c): c is ConditionKey => typeof c === 'string' && (CONDITION_KEYS as string[]).includes(c)
      );
      if (ends.length) effect.endsOnConditions = [...new Set(ends)].slice(0, MAX_CONDITIONS);
    }
    if (Array.isArray(e.senses)) {
      const senses = normalizeSenses(e.senses);
      if (senses.length) effect.senses = senses;
    }
    if (Array.isArray(e.senseBonus)) {
      const senses = normalizeSenses(e.senseBonus);
      if (senses.length) effect.senseBonus = senses;
    }
    // Поля, которые исторически терялись при перезагрузке: эскалация, пробуждение,
    // ограничения, кости, образы и выданные действия (см. effectFieldsFromDef).
    if (e.escalate && typeof e.escalate === 'object') {
      const esc = e.escalate as { condition?: unknown; duration?: unknown };
      if (typeof esc.condition === 'string' && (CONDITION_KEYS as string[]).includes(esc.condition)) {
        const duration = normalizeEffectDuration(esc.duration);
        effect.escalate = { condition: esc.condition as ConditionKey, ...(duration ? { duration } : {}) };
      }
    }
    if (e.restrictions && typeof e.restrictions === 'object') {
      const restrictions = normalizeRestrictions(e.restrictions);
      if (restrictions) effect.restrictions = restrictions;
    }
    if (e.onEnd && typeof e.onEnd === 'object') {
      const onEnd = normalizeEndEffect(e.onEnd);
      if (onEnd) effect.onEnd = onEnd;
    }
    if (typeof e.bonusDie === 'string' && e.bonusDie.trim()) effect.bonusDie = e.bonusDie.trim().slice(0, 40);
    if (Array.isArray(e.bonusDieUses)) {
      const uses = e.bonusDieUses.filter((u): u is 'damage' | 'ac' => u === 'damage' || u === 'ac');
      if (uses.length) effect.bonusDieUses = [...new Set(uses)];
    }
    if (e.misdirect && typeof e.misdirect === 'object') {
      const m = e.misdirect as { charges?: unknown; die?: unknown; threshold?: unknown };
      if (typeof m.die === 'string' && m.die.trim()) {
        effect.misdirect = {
          charges: clampInt(m.charges, 0, 20, 0),
          die: m.die.trim().slice(0, 10),
          threshold: clampInt(m.threshold, 2, 20, 3),
        };
      }
    }
    if (Array.isArray(e.actions)) {
      const actions = e.actions.filter(
        (a): a is GrantedAction =>
          !!a &&
          typeof a === 'object' &&
          typeof (a as GrantedAction).id === 'string' &&
          typeof (a as GrantedAction).name === 'string' &&
          ((a as GrantedAction).cost === 'action' ||
            (a as GrantedAction).cost === 'bonus' ||
            (a as GrantedAction).cost === 'free')
      );
      if (actions.length) effect.actions = actions.slice(0, 8);
    }
    out.push(effect);
  }
  return out;
}
