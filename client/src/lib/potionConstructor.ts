import type {
  AbilityKey,
  ConditionKey,
  GrantedAction,
  ItemDef,
  ItemRarity,
  ItemSpellEffectDef,
  ItemUseEffectDef,
  ModifierMode,
  ModifierTarget,
} from 'shared/domain';
import { DAMAGE_TYPES, parseDiceExpression } from 'shared';
import { CONDITION_KEYS, POTION_SPELL_EFFECTS, customItemKey } from 'shared/rules';

/** Состояния, доступные в конструкторе зелий (без служебных и «мёртв»). */
export const POTION_CONDITIONS: ConditionKey[] = CONDITION_KEYS.filter(
  (key) => key !== 'dead' && key !== 'custom' && key !== 'surrounded'
);
export const POTION_DAMAGE_TYPES = DAMAGE_TYPES.map((type) => type.key);
export const POTION_ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
export const POTION_RARITIES: ItemRarity[] = ['common', 'uncommon', 'rare', 'very rare', 'legendary'];
export const POTION_COSTS = ['bonus', 'action', 'free'] as const;
export const POTION_SPELL_KEYS = POTION_SPELL_EFFECTS.map((option) => option.key);
export const POTION_MODIFIER_TARGETS = [
  'ac',
  'attack',
  'save',
  'check',
  'damage',
  'speed',
  'initiative',
  'maxHp',
  'spellDc',
  'spellAttack',
  'extraActions',
  'extraBonusActions',
  'reach',
] as const;

export type PotionCost = (typeof POTION_COSTS)[number];
export type PotionBreak = 'attack' | 'spell' | 'damage';
export type PotionComponentKind =
  | 'resistance'
  | 'abilitySet'
  | 'tempHp'
  | 'condition'
  | 'modifier'
  | 'action'
  | 'spell';

export type PotionComponent =
  | { kind: 'resistance'; damageType: string; durationMin: number }
  | { kind: 'abilitySet'; ability: AbilityKey; value: number; durationMin: number }
  | { kind: 'tempHp'; amount: number; durationMin: number }
  | { kind: 'condition'; condition: ConditionKey; breakOn: PotionBreak[]; durationMin: number }
  | { kind: 'modifier'; target: (typeof POTION_MODIFIER_TARGETS)[number]; mode: 'add' | 'advantage' | 'disadvantage'; value: string; durationMin: number }
  | { kind: 'action'; name: string; cost: PotionCost; rangeFeet: number; save: AbilityKey; half: boolean; dc: number; dice: string; damageType: string; charges: number; durationMin: number }
  | { kind: 'spell'; spellKey: string; durationMin: number; stripOnEnd: boolean };

export interface PotionDraft {
  /** Ключ существующего кастомного зелья (при редактировании). */
  key?: string;
  name: string;
  description: string;
  rarity: ItemRarity;
  color: string;
  cost: PotionCost;
  heal: string;
  components: PotionComponent[];
}

export type PotionValidationError = 'name' | 'empty' | 'heal' | 'component';

export function blankPotionDraft(): PotionDraft {
  return {
    name: '',
    description: '',
    rarity: 'uncommon',
    color: '#ff5c6c',
    cost: 'bonus',
    heal: '',
    components: [],
  };
}

export function blankComponent(kind: PotionComponentKind): PotionComponent {
  switch (kind) {
    case 'resistance':
      return { kind, damageType: 'fire', durationMin: 60 };
    case 'abilitySet':
      return { kind, ability: 'str', value: 21, durationMin: 60 };
    case 'tempHp':
      return { kind, amount: 10, durationMin: 60 };
    case 'condition':
      return { kind, condition: 'invisible', breakOn: ['attack', 'spell', 'damage'], durationMin: 60 };
    case 'modifier':
      return { kind, target: 'ac', mode: 'add', value: '2', durationMin: 10 };
    case 'action':
      return {
        kind,
        name: 'Выдох огнём',
        cost: 'bonus',
        rangeFeet: 30,
        save: 'dex',
        half: true,
        dc: 13,
        dice: '4d6',
        damageType: 'fire',
        charges: 3,
        durationMin: 60,
      };
    case 'spell': {
      const option = POTION_SPELL_EFFECTS[0]!;
      return { kind, spellKey: option.key, durationMin: 10, stripOnEnd: option.allowStripOnEnd === true };
    }
  }
}

function roundsOf(minutes: number): number {
  const value = Number(minutes);
  return Number.isFinite(value) ? Math.max(1, Math.round(value * 10)) : 10;
}

function minutesOf(rounds: number | undefined): number {
  const value = Number(rounds);
  return Number.isFinite(value) && value > 0 ? Math.max(1, Math.round(value / 10)) : 1;
}

function breakTriggers(breakOn: PotionBreak[]): ItemUseEffectDef['triggers'] {
  const triggers: NonNullable<ItemUseEffectDef['triggers']> = [];
  if (breakOn.includes('attack')) triggers.push({ on: 'ownAttackRoll', endEffect: true });
  if (breakOn.includes('spell')) triggers.push({ on: 'ownSpellCast', endEffect: true });
  if (breakOn.includes('damage')) triggers.push({ on: 'ownDamageDealt', endEffect: true });
  return triggers.length ? triggers : undefined;
}

function componentToParts(component: PotionComponent, key: string): {
  effect?: ItemUseEffectDef;
  spell?: ItemSpellEffectDef;
} {
  const durationRounds = roundsOf(component.durationMin);
  switch (component.kind) {
    case 'resistance':
      return {
        effect: {
          durationRounds,
          modifiers: [
            {
              target: 'damage',
              mode: 'resistance',
              ...(component.damageType ? { filter: { damageType: component.damageType } } : {}),
            },
          ],
        },
      };
    case 'abilitySet':
      return { effect: { durationRounds, abilitySet: { [component.ability]: Math.round(component.value) } } };
    case 'tempHp':
      return { effect: { durationRounds, tempHp: Math.max(1, Math.round(component.amount)) } };
    case 'condition': {
      const triggers = breakTriggers(component.breakOn);
      return {
        effect: {
          durationRounds,
          conditions: [component.condition],
          ...(triggers ? { triggers } : {}),
        },
      };
    }
    case 'modifier': {
      const value = component.value.trim();
      const parsed = /^-?\d+$/.test(value) ? Number(value) : value;
      return {
        effect: {
          durationRounds,
          modifiers: [
            {
              target: component.target as ModifierTarget,
              mode: component.mode as ModifierMode,
              ...(component.mode === 'add' ? { value: parsed } : {}),
            },
          ],
        },
      };
    }
    case 'action': {
      const actionName = component.name.trim() || 'Действие';
      const action: GrantedAction = {
        id: 'action',
        name: actionName,
        cost: component.cost,
        def: {
          key: `${key}:action`,
          name: actionName,
          resolution: 'save',
          save: { ability: component.save, ...(component.half ? { half: true } : {}) },
          damage: { dice: component.dice.trim(), types: [component.damageType] },
          targeting: { kind: 'creature', range: Math.round(component.rangeFeet) },
        },
      };
      return {
        effect: {
          durationRounds,
          charges: { count: Math.max(1, Math.round(component.charges)) },
          fixedDc: Math.round(component.dc),
          actions: [action],
        },
      };
    }
    case 'spell':
      return {
        spell: {
          spellKey: component.spellKey,
          durationRounds,
          ...(component.stripOnEnd ? { stripOnEnd: true } : {}),
        },
      };
  }
}

/** Draft конструктора → каноническое кастомное зелье (`ItemDef`, `CUSTOM:`). */
export function draftToItem(draft: PotionDraft): ItemDef {
  const name = draft.name.trim();
  const key = draft.key?.trim() ? draft.key.trim() : customItemKey(name);
  const effects: ItemUseEffectDef[] = [];
  const spellEffects: ItemSpellEffectDef[] = [];
  for (const component of draft.components) {
    const parts = componentToParts(component, key);
    if (parts.effect) effects.push(parts.effect);
    if (parts.spell) spellEffects.push(parts.spell);
  }
  const heal = draft.heal.trim();
  return {
    key,
    name,
    source: 'CUSTOM',
    rarity: draft.rarity,
    consumable: 'potion',
    description: draft.description.trim() || `Зелье «${name}».`,
    ...(draft.color ? { color: draft.color } : {}),
    mechanics: {},
    use: {
      cost: draft.cost,
      ...(heal ? { heal } : {}),
      ...(effects.length ? { effects } : {}),
      ...(spellEffects.length ? { spellEffects } : {}),
    },
  };
}

function effectToComponents(effect: ItemUseEffectDef): PotionComponent[] {
  const out: PotionComponent[] = [];
  const durationMin = minutesOf(effect.durationRounds);
  if (effect.actions?.length) {
    const action = effect.actions[0]!;
    const def = action.def;
    const damageType = def?.damage?.types?.[0] ?? 'fire';
    const save = def?.save?.ability ?? 'dex';
    out.push({
      kind: 'action',
      name: action.name,
      cost: action.cost,
      rangeFeet: def?.targeting?.range ?? 30,
      save,
      half: def?.save?.half === true,
      dc: effect.fixedDc ?? 13,
      dice: def?.damage?.dice ?? '4d6',
      damageType,
      charges: effect.charges?.count ?? 1,
      durationMin,
    });
  }
  if (effect.abilitySet) {
    for (const [ability, value] of Object.entries(effect.abilitySet)) {
      if (typeof value === 'number') {
        out.push({ kind: 'abilitySet', ability: ability as AbilityKey, value, durationMin });
      }
    }
  }
  if (effect.tempHp && !effect.actions?.length) {
    out.push({ kind: 'tempHp', amount: effect.tempHp, durationMin });
  }
  if (effect.conditions?.length && !effect.modifiers?.length && !effect.actions?.length) {
    const breakOn: PotionBreak[] = [];
    for (const trigger of effect.triggers ?? []) {
      if (trigger.endEffect !== true) continue;
      if (trigger.on === 'ownAttackRoll') breakOn.push('attack');
      if (trigger.on === 'ownSpellCast') breakOn.push('spell');
      if (trigger.on === 'ownDamageDealt') breakOn.push('damage');
    }
    for (const condition of effect.conditions) {
      out.push({ kind: 'condition', condition, breakOn: [...breakOn], durationMin });
    }
  }
  for (const mod of effect.modifiers ?? []) {
    if (mod.target === 'damage' && (mod.mode === 'resistance' || mod.mode === 'immunity' || mod.mode === 'vulnerability')) {
      if (mod.mode === 'resistance') {
        out.push({ kind: 'resistance', damageType: mod.filter?.damageType ?? '', durationMin });
      }
      continue;
    }
    const mode: 'add' | 'advantage' | 'disadvantage' =
      mod.mode === 'advantage' || mod.mode === 'disadvantage' ? mod.mode : 'add';
    out.push({
      kind: 'modifier',
      target: (POTION_MODIFIER_TARGETS.includes(mod.target as (typeof POTION_MODIFIER_TARGETS)[number])
        ? mod.target
        : 'ac') as (typeof POTION_MODIFIER_TARGETS)[number],
      mode,
      value: mod.value !== undefined ? String(mod.value) : '',
      durationMin,
    });
  }
  return out;
}

/** Каноническое зелье → Draft конструктора (для редактирования). */
export function itemToDraft(item: ItemDef): PotionDraft {
  const components: PotionComponent[] = [];
  const effects = [...(item.use?.effect ? [item.use.effect] : []), ...(item.use?.effects ?? [])];
  for (const effect of effects) components.push(...effectToComponents(effect));
  const spellEffects = [...(item.use?.spellEffect ? [item.use.spellEffect] : []), ...(item.use?.spellEffects ?? [])];
  for (const spell of spellEffects) {
    const option = POTION_SPELL_EFFECTS.find((entry) => entry.key === spell.spellKey);
    components.push({
      kind: 'spell',
      spellKey: spell.spellKey,
      durationMin: minutesOf(spell.durationRounds),
      stripOnEnd: spell.stripOnEnd === true && option?.allowStripOnEnd === true,
    });
  }
  return {
    key: item.key || undefined,
    name: item.name,
    description: item.description,
    rarity: item.rarity,
    color: item.color ?? '#ff5c6c',
    cost: item.use?.cost ?? 'bonus',
    heal: item.use?.heal ?? '',
    components,
  };
}

function validateComponent(component: PotionComponent): boolean {
  if (!Number.isFinite(component.durationMin) || component.durationMin < 1 || component.durationMin > 1440) {
    return false;
  }
  switch (component.kind) {
    case 'abilitySet':
      return Number.isFinite(component.value) && component.value >= 1 && component.value <= 30;
    case 'tempHp':
      return Number.isFinite(component.amount) && component.amount >= 1 && component.amount <= 999;
    case 'modifier':
      return component.mode !== 'add' || component.value.trim().length > 0;
    case 'action':
      if (!component.name.trim()) return false;
      if (!Number.isFinite(component.dc) || component.dc < 1 || component.dc > 30) return false;
      if (!Number.isFinite(component.rangeFeet) || component.rangeFeet < 5 || component.rangeFeet > 300) return false;
      if (!Number.isFinite(component.charges) || component.charges < 1 || component.charges > 20) return false;
      try {
        parseDiceExpression(component.dice.trim());
      } catch {
        return false;
      }
      return POTION_DAMAGE_TYPES.includes(component.damageType);
    case 'spell': {
      if (!POTION_SPELL_KEYS.includes(component.spellKey)) return false;
      const option = POTION_SPELL_EFFECTS.find((entry) => entry.key === component.spellKey);
      return !(component.stripOnEnd && option?.allowStripOnEnd !== true);
    }
    case 'resistance':
      return component.damageType === '' || POTION_DAMAGE_TYPES.includes(component.damageType);
    case 'condition':
      return POTION_CONDITIONS.includes(component.condition);
  }
}

/** Проверка черновика до отправки на сервер (сервер валидирует повторно). */
export function validatePotionDraft(draft: PotionDraft): PotionValidationError | null {
  if (!draft.name.trim()) return 'name';
  if (draft.heal.trim()) {
    try {
      parseDiceExpression(draft.heal.trim());
    } catch {
      return 'heal';
    }
  }
  if (!draft.heal.trim() && draft.components.length === 0) return 'empty';
  if (draft.components.some((component) => !validateComponent(component))) return 'component';
  return null;
}
