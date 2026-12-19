import type {
  AbilityKey,
  ItemDef,
  ItemRarity,
  ItemSlot,
  Modifier,
  ModifierFilter,
  ModifierMode,
  ModifierTarget,
} from 'shared/domain';
import { ABILITIES, DAMAGE_TYPES, SKILLS, parseDiceExpression } from 'shared';
import { customItemKey } from 'shared/rules';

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

export const ARTIFACT_MODIFIER_TARGETS: ModifierTarget[] = [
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

export const ARTIFACT_MODIFIER_MODES: ModifierMode[] = [
  'add',
  'multiply',
  'set',
  'advantage',
  'disadvantage',
  'resistance',
  'immunity',
  'vulnerability',
];

export function artifactModesFor(target: ModifierTarget): ModifierMode[] {
  if (target === 'attack' || target === 'save' || target === 'check') return ['add', 'advantage', 'disadvantage'];
  if (target === 'damage') return ['add', 'resistance', 'immunity', 'vulnerability'];
  return ['add', 'multiply', 'set'];
}

export type ArtifactAttackKind = '' | 'weapon' | 'spell';
export type ArtifactAttackRange = '' | 'melee' | 'ranged';
export type ArtifactCheckKind = '' | 'ability' | 'skill';

export interface ArtifactModifierDraft {
  target: ModifierTarget;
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

export interface ArtifactDraft {
  key?: string;
  name: string;
  description: string;
  rarity: ItemRarity;
  slot: ItemSlot;
  modifiers: ArtifactModifierDraft[];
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

export function blankArtifactDraft(): ArtifactDraft {
  return {
    name: '',
    description: '',
    rarity: 'uncommon',
    slot: 'trinket',
    modifiers: [],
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
  const out: Omit<Modifier, 'id'> = { target: mod.target, mode: mod.mode };
  if (hasValue(mod.mode)) {
    const raw = mod.value.trim();
    if (raw) out.value = parseValue(raw);
  }
  const filter: ModifierFilter = {};
  if (mod.target === 'save' && mod.saveAbility) filter.ability = mod.saveAbility;
  if (mod.target === 'check') {
    if (mod.checkKind === 'ability' && mod.checkAbility) filter.ability = mod.checkAbility;
    if (mod.checkKind === 'skill' && mod.checkSkill) filter.skill = mod.checkSkill;
  }
  if (mod.target === 'attack') {
    if (mod.attackKind === 'weapon') filter.weapon = true;
    if (mod.attackKind === 'spell') filter.weapon = false;
    if (mod.attackRange === 'melee' || mod.attackRange === 'ranged') filter.attackType = mod.attackRange;
  }
  if (
    mod.target === 'damage' &&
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
  return {
    target: mod.target,
    mode: mod.mode,
    value: mod.value === undefined ? '' : String(mod.value),
    saveAbility: mod.target === 'save' && f?.ability ? f.ability : '',
    checkKind: f?.skill ? 'skill' : f?.ability ? 'ability' : '',
    checkAbility: f?.ability ?? '',
    checkSkill: f?.skill ?? '',
    attackKind: f?.weapon === true ? 'weapon' : f?.weapon === false ? 'spell' : '',
    attackRange: f?.attackType ?? '',
    damageType: f?.damageType ?? '',
  };
}

/** Draft конструктора → канонический кастомный предмет (`CUSTOM:`, пассивные модификаторы). */
export function draftToItem(draft: ArtifactDraft): ItemDef {
  const name = draft.name.trim();
  const key = draft.key?.trim() ? draft.key.trim() : customItemKey(name);
  return {
    key,
    name,
    source: 'CUSTOM',
    rarity: draft.rarity,
    slot: draft.slot,
    description: draft.description.trim(),
    mechanics: {
      effects: [{ modifiers: draft.modifiers.map(draftToModifier) }],
    },
  };
}

/** Канонический кастомный предмет → Draft конструктора (для редактирования). */
export function itemToDraft(item: ItemDef): ArtifactDraft {
  const modifiers: ArtifactModifierDraft[] = [];
  for (const effect of item.mechanics.effects ?? []) {
    for (const mod of effect.modifiers ?? []) modifiers.push(modifierToDraft(mod));
  }
  return {
    key: item.key || undefined,
    name: item.name,
    description: item.description,
    rarity: item.rarity,
    slot: item.slot ?? 'trinket',
    modifiers,
  };
}

export type ArtifactValidationError = 'name' | 'empty' | 'modifier';

export function validateArtifactDraft(draft: ArtifactDraft): ArtifactValidationError | null {
  if (!draft.name.trim()) return 'name';
  if (draft.modifiers.length === 0) return 'empty';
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
    if (mod.target === 'damage') {
      if (
        (mod.mode === 'resistance' || mod.mode === 'immunity' || mod.mode === 'vulnerability') &&
        mod.damageType &&
        !ARTIFACT_DAMAGE_TYPES.includes(mod.damageType)
      ) {
        return 'modifier';
      }
    }
  }
  return null;
}
