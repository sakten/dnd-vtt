import { useState, type CSSProperties } from 'react';
import type { AbilityKey, ConditionKey, ItemDef, ItemRarity, ItemTriggerDef } from 'shared/domain';
import { POTION_SPELL_EFFECTS, WEAPONS, thrownRange } from 'shared/rules';
import { t, type MessageKey } from '../i18n';
import { abilityName, conditionLabel, creatureTypeLabel, damageLabel, defenseLabel, skillName } from '../i18n/domain';
import { spellDisplayName, weaponDisplayName } from '../i18n/names';
import { artifactSlotLabel } from '../lib/artifactDescription';
import { weaponArtUrl } from '../lib/itemVisual';
import {
  ARTIFACT_ABILITIES,
  ARTIFACT_ARMOR_CATEGORIES,
  ARTIFACT_CONDITIONS,
  ARTIFACT_CREATURE_TYPES,
  ARTIFACT_DAMAGE_TYPES,
  ARTIFACT_MODIFIER_TARGETS,
  ARTIFACT_RARITIES,
  ARTIFACT_SKILLS,
  ARTIFACT_SLOTS,
  MAX_ARTIFACT_ACTIONS,
  MAX_ARTIFACT_ONHIT,
  MAX_ARTIFACT_REACTIONS,
  actionToTrigger,
  artifactModesFor,
  blankArtifactAction,
  blankArtifactDraft,
  blankArtifactModifier,
  blankArtifactOnHit,
  blankArtifactReaction,
  draftToItem as artifactDraftToItem,
  itemToDraft as artifactItemToDraft,
  nextArtifactActionId,
  nextArtifactOnHitId,
  nextArtifactReactionId,
  splitTypedDamageValue,
  triggerToAction,
  validateArtifactDraft,
  type ArtifactActionDraft,
  type ArtifactArmorCategory,
  type ArtifactDraft,
  type ArtifactModifierDraft,
  type ArtifactOnHitDraft,
  type ArtifactReactionDraft,
  type ArtifactValidationError,
} from '../lib/artifactConstructor';
import {
  POTION_ABILITIES,
  POTION_CONDITIONS,
  POTION_COSTS,
  POTION_DAMAGE_DEFENSES,
  POTION_DAMAGE_TYPES,
  POTION_MODIFIER_TARGETS,
  POTION_RARITIES,
  blankComponent,
  blankPotionDraft,
  draftToItem as potionDraftToItem,
  itemToDraft as potionItemToDraft,
  validatePotionDraft,
  type PotionBreak,
  type PotionComponent,
  type PotionComponentKind,
  type PotionCost,
  type PotionDamageDefense,
  type PotionDraft,
  type PotionValidationError,
} from '../lib/potionConstructor';
import { useSpells } from '../lib/useSpells';
import { useGameStore } from '../store/useGameStore';
import ArtifactActionEditor from './ArtifactActionEditor';
import ArtifactReactionEditor from './ArtifactReactionEditor';
import DamageDiceField from './DamageDiceField';
import { CheckboxRow, Field } from './Field';
import ItemGlyph from './ItemGlyph';
import ConstructorIcon, { type ConstructorIconName } from './ItemConstructorIcon';
import Modal from './Modal';
import MonsterAbilityEditor from './MonsterAbilityEditor';
import PotionGlyph from './PotionGlyph';

interface Props {
  /** Редактируемый кастомный предмет/зелье (null — создание нового). */
  initial: ItemDef | null;
  onClose: () => void;
}

type ItemKind = 'artifact' | 'potion';
type ConstructorError =
  | { kind: 'artifact'; code: ArtifactValidationError }
  | { kind: 'potion'; code: PotionValidationError };

const COMPONENT_KINDS: PotionComponentKind[] = [
  'defense',
  'abilitySet',
  'tempHp',
  'condition',
  'modifier',
  'action',
  'spell',
];
const COMPONENT_KIND_ICON: Record<PotionComponentKind, ConstructorIconName> = {
  defense: 'shield',
  abilitySet: 'sparkles',
  tempHp: 'heart',
  condition: 'eye',
  modifier: 'bolt',
  action: 'impact',
  spell: 'book',
};
type SectionId =
  | 'base'
  | 'gear'
  | 'modifiers'
  | 'onhit'
  | 'actions'
  | 'reactions'
  | 'triggers'
  | 'params'
  | 'components';
interface SectionDef {
  id: SectionId;
  labelKey: MessageKey;
  hintKey: MessageKey;
  icon: ConstructorIconName;
  count?: number;
}
const RARITY_META: Record<string, { color: string; glow: string; bg: string }> = {
  common: { color: '#c6ccd6', glow: 'rgba(198, 204, 214, 0.26)', bg: 'rgba(198, 204, 214, 0.1)' },
  uncommon: { color: '#8fe0a4', glow: 'rgba(143, 224, 164, 0.3)', bg: 'rgba(143, 224, 164, 0.1)' },
  rare: { color: '#8cc8ff', glow: 'rgba(140, 200, 255, 0.32)', bg: 'rgba(140, 200, 255, 0.1)' },
  'very rare': { color: '#d5a8ff', glow: 'rgba(213, 168, 255, 0.34)', bg: 'rgba(213, 168, 255, 0.1)' },
  legendary: { color: '#ffd782', glow: 'rgba(255, 215, 130, 0.36)', bg: 'rgba(255, 215, 130, 0.1)' },
  artifact: { color: '#ffb27a', glow: 'rgba(255, 178, 122, 0.36)', bg: 'rgba(255, 178, 122, 0.1)' },
};
function modeLabel(mode: string): string {
  return t(MODE_KEYS[mode] ?? 'ui.constructor.mmode.add');
}
function sectionClass(active: SectionId, mine: SectionId): string {
  return `ic-section${active === mine ? ' active' : ''}`;
}
/** Раздел, на который ведём пользователя при ошибке валидации. */
function sectionForArtifactError(code: ArtifactValidationError): SectionId {
  if (code === 'name') return 'base';
  if (code === 'armor' || code === 'weapon' || code === 'light') return 'gear';
  if (code === 'modifier' || code === 'empty') return 'modifiers';
  if (code === 'onHit') return 'onhit';
  if (code === 'action') return 'actions';
  if (code === 'trigger') return 'triggers';
  return 'reactions';
}
function sectionForPotionError(code: PotionValidationError): SectionId {
  if (code === 'name') return 'base';
  if (code === 'heal') return 'params';
  return 'components';
}
const BREAKS: PotionBreak[] = ['attack', 'spell', 'damage'];
const POTION_MOD_TARGET_LABEL: Record<(typeof POTION_MODIFIER_TARGETS)[number], MessageKey> = {
  ac: 'ui.potion.modTarget.ac',
  attack: 'ui.potion.modTarget.attack',
  save: 'ui.potion.modTarget.save',
  check: 'ui.potion.modTarget.check',
  damage: 'ui.potion.modTarget.damage',
  speed: 'ui.potion.modTarget.speed',
  initiative: 'ui.potion.modTarget.initiative',
  maxHp: 'ui.potion.modTarget.maxHp',
  spellDc: 'ui.potion.modTarget.spellDc',
  spellAttack: 'ui.potion.modTarget.spellAttack',
  extraActions: 'ui.potion.modTarget.extraActions',
  extraBonusActions: 'ui.potion.modTarget.extraBonusActions',
  reach: 'ui.potion.modTarget.reach',
};
const MODE_KEYS: Record<string, MessageKey> = {
  add: 'ui.constructor.mmode.add',
  multiply: 'ui.constructor.mmode.multiply',
  set: 'ui.constructor.mmode.set',
  advantage: 'ui.constructor.mmode.advantage',
  disadvantage: 'ui.constructor.mmode.disadvantage',
  resistance: 'ui.constructor.mmode.resistance',
  immunity: 'ui.constructor.mmode.immunity',
  vulnerability: 'ui.constructor.mmode.vulnerability',
};

function componentTitle(kind: PotionComponentKind): MessageKey {
  return `ui.potion.kind.${kind}` as MessageKey;
}

function artifactTargetLabel(target: ArtifactModifierDraft['target']): string {
  if (target === 'damageBonus') return t('ui.artifact.target.damageBonus');
  if (target === 'damageDefense') return t('ui.artifact.target.damageDefense');
  return t(`ui.potion.modTarget.${target}` as MessageKey);
}

function hasValue(mode: ArtifactModifierDraft['mode']): boolean {
  return mode === 'add' || mode === 'multiply' || mode === 'set';
}

/** Конструктор кастомных предметов и зелий комнаты (только DM). */
export default function ItemConstructorModal({ initial, onClose }: Props) {
  const importCustomItem = useGameStore((s) => s.importCustomItem);
  const library = useGameStore((s) => s.library);
  const spells = useSpells();
  const initialKind: ItemKind = initial?.consumable === 'potion' ? 'potion' : 'artifact';
  const initialArtifact = initial && initialKind === 'artifact' ? artifactItemToDraft(initial) : blankArtifactDraft();
  const initialPotion = initial && initialKind === 'potion' ? potionItemToDraft(initial) : blankPotionDraft();

  const [kind, setKind] = useState<ItemKind>(initialKind);
  const [section, setSection] = useState<SectionId>('base');
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(
    initialKind === 'potion' ? initialPotion.description : initialArtifact.description
  );
  const [rarity, setRarity] = useState<ItemRarity>(initial?.rarity ?? 'uncommon');
  const [artifactSlot, setArtifactSlot] = useState(initialArtifact.slot);
  const [artifactArmorCategory, setArtifactArmorCategory] = useState(initialArtifact.armorCategory);
  const [artifactArmorBaseAc, setArtifactArmorBaseAc] = useState(initialArtifact.armorBaseAc);
  const [artifactArmorDexMax, setArtifactArmorDexMax] = useState(initialArtifact.armorDexMax);
  const [artifactArmorStealth, setArtifactArmorStealth] = useState(initialArtifact.armorStealthDisadvantage);
  const [artifactShieldBaseAc, setArtifactShieldBaseAc] = useState(initialArtifact.shieldBaseAc);
  const [artifactWeaponKey, setArtifactWeaponKey] = useState(initialArtifact.weaponKey);
  const [artifactWeaponBonus, setArtifactWeaponBonus] = useState(initialArtifact.weaponBonus);
  const [artifactWeaponMagic, setArtifactWeaponMagic] = useState(initialArtifact.weaponMagic);
  const [artifactWeaponThrownNormal, setArtifactWeaponThrownNormal] = useState(initialArtifact.weaponThrownNormal);
  const [artifactWeaponThrownLong, setArtifactWeaponThrownLong] = useState(initialArtifact.weaponThrownLong);
  const [artifactWeaponReturning, setArtifactWeaponReturning] = useState(initialArtifact.weaponReturning);
  const [artifactWeaponCritThreshold, setArtifactWeaponCritThreshold] = useState(initialArtifact.weaponCritThreshold);
  const [artifactWeaponAttackAbility, setArtifactWeaponAttackAbility] = useState(initialArtifact.weaponAttackAbility);
  const [artifactWeaponIcon, setArtifactWeaponIcon] = useState<1 | 2 | 3>(initialArtifact.weaponIcon);
  const [artifactWeaponExtraDamage, setArtifactWeaponExtraDamage] = useState(initialArtifact.weaponExtraDamage);
  const [artifactLightBright, setArtifactLightBright] = useState(initialArtifact.lightBright);
  const [artifactLightDim, setArtifactLightDim] = useState(initialArtifact.lightDim);
  const [artifactLightSunlight, setArtifactLightSunlight] = useState(initialArtifact.lightSunlight);
  const [artifactCharges, setArtifactCharges] = useState(initialArtifact.charges);
  const [artifactChargesReset, setArtifactChargesReset] = useState(initialArtifact.chargesReset);
  const [artifactModifiers, setArtifactModifiers] = useState<ArtifactModifierDraft[]>(initialArtifact.modifiers);
  const [artifactOnHit, setArtifactOnHit] = useState<ArtifactOnHitDraft[]>(initialArtifact.onHit);
  const [artifactActions, setArtifactActions] = useState<ArtifactActionDraft[]>(initialArtifact.actions);
  const [artifactReactions, setArtifactReactions] = useState<ArtifactReactionDraft[]>(initialArtifact.reactions);
  const [artifactTriggers, setArtifactTriggers] = useState<ItemTriggerDef[]>(initialArtifact.triggers);
  const [potionColor, setPotionColor] = useState(initialPotion.color);
  const [potionCost, setPotionCost] = useState(initialPotion.cost);
  const [potionDurationMin, setPotionDurationMin] = useState(initialPotion.durationMin);
  const [potionHeal, setPotionHeal] = useState(initialPotion.heal);
  const [potionComponents, setPotionComponents] = useState<PotionComponent[]>(initialPotion.components);
  const [error, setError] = useState<ConstructorError | null>(null);

  const patchModifier = (index: number, next: Partial<ArtifactModifierDraft>) =>
    setArtifactModifiers((current) => current.map((mod, i) => (i === index ? { ...mod, ...next } : mod)));
  const addModifier = () => setArtifactModifiers((current) => [...current, blankArtifactModifier()]);
  const removeModifier = (index: number) =>
    setArtifactModifiers((current) => current.filter((_, i) => i !== index));
  const patchOnHit = (index: number, next: Partial<ArtifactOnHitDraft>) =>
    setArtifactOnHit((current) => current.map((rider, i) => (i === index ? { ...rider, ...next } : rider)));
  const addOnHit = () =>
    setArtifactOnHit((current) => [...current, blankArtifactOnHit(nextArtifactOnHitId(current))]);
  const removeOnHit = (index: number) =>
    setArtifactOnHit((current) => current.filter((_, i) => i !== index));
  const changeArtifactSlot = (next: ArtifactDraft['slot']) => {
    setArtifactSlot(next);
    // Оружие живёт только в слоте held: при смене слота оружейные поля сбрасываются.
    if (next !== 'held') {
      setArtifactWeaponKey('');
      setArtifactWeaponThrownNormal(0);
      setArtifactWeaponThrownLong(0);
      setArtifactWeaponReturning(false);
    }
  };
  const changeArtifactWeapon = (key: string) => {
    setArtifactWeaponKey(key);
    if (!key) {
      setArtifactWeaponThrownNormal(0);
      setArtifactWeaponThrownLong(0);
      setArtifactWeaponReturning(false);
      return;
    }
    setArtifactSlot('held');
    const weapon = WEAPONS.find((entry) => entry.key === key);
    const thrown = weapon ? thrownRange(weapon) : undefined;
    setArtifactWeaponThrownNormal(thrown?.normal ?? 0);
    setArtifactWeaponThrownLong(thrown?.long ?? 0);
    if (!thrown) setArtifactWeaponReturning(false);
  };
  const changeTarget = (index: number, target: ArtifactModifierDraft['target']) => {
    const modes = artifactModesFor(target);
    setArtifactModifiers((current) =>
      current.map((mod, i) => {
        if (i !== index) return mod;
        return { ...mod, target, mode: modes.includes(mod.mode) ? mod.mode : modes[0]! };
      })
    );
  };
  const patchAction = (index: number, next: Partial<ArtifactActionDraft>) =>
    setArtifactActions((current) =>
      current.map((action, i) => (i === index ? { ...action, ...next } : action))
    );
  const addAction = () =>
    setArtifactActions((current) => [
      ...current,
      { ...blankArtifactAction(nextArtifactActionId(current)), name: t('ui.artifact.actionDefaultName') },
    ]);
  const removeAction = (index: number) =>
    setArtifactActions((current) => current.filter((_, i) => i !== index));
  const patchReaction = (index: number, next: Partial<ArtifactReactionDraft>) =>
    setArtifactReactions((current) =>
      current.map((reaction, i) => (i === index ? { ...reaction, ...next } : reaction))
    );
  const addReaction = () =>
    setArtifactReactions((current) => [
      ...current,
      {
        ...blankArtifactReaction(nextArtifactReactionId(current, artifactActions.map((action) => action.id))),
        name: t('ui.artifact.reactionDefaultName'),
      },
    ]);
  const removeReaction = (index: number) =>
    setArtifactReactions((current) => current.filter((_, i) => i !== index));

  const patchComponent = (index: number, next: Partial<PotionComponent>) =>
    setPotionComponents((current) =>
      current.map((component, i) => (i === index ? ({ ...component, ...next } as PotionComponent) : component))
    );
  const addComponent = (componentKind: PotionComponentKind) =>
    setPotionComponents((current) => [...current, blankComponent(componentKind)]);
  const removeComponent = (index: number) =>
    setPotionComponents((current) => current.filter((_, i) => i !== index));

  const spellLabel = (key: string) => {
    const spell = spells?.find((entry) => entry.key === key);
    return spell ? spellDisplayName(spell) : spellDisplayName({ key, name: key });
  };

  const changeKind = (next: ItemKind) => {
    setKind(next);
    setSection('base');
    setError(null);
    if (next === 'potion' && rarity === 'artifact') setRarity('uncommon');
  };

  const artifactAvailableUses = [
    ...artifactActions
      .filter((action) => action.usage === 'use')
      .map((action) => ({
        id: action.id,
        name: action.name.trim() || t('ui.artifact.actionDefaultName'),
      })),
    ...artifactReactions
      .filter((reaction) => reaction.usage === 'use')
      .map((reaction) => ({
        id: reaction.id,
        name: reaction.name.trim() || t('ui.artifact.reactionDefaultName'),
      })),
  ];

  const artifactDraft = (): ArtifactDraft => ({
    key: initial?.key,
    name,
    description,
    rarity,
    slot: artifactSlot,
    armorCategory: artifactArmorCategory,
    armorBaseAc: artifactArmorBaseAc,
    armorDexMax: artifactArmorDexMax,
    armorStealthDisadvantage: artifactArmorStealth,
    shieldBaseAc: artifactShieldBaseAc,
    weaponKey: artifactWeaponKey,
    weaponBonus: artifactWeaponBonus,
    weaponMagic: artifactWeaponMagic,
    weaponThrownNormal: artifactWeaponThrownNormal,
    weaponThrownLong: artifactWeaponThrownLong,
    weaponReturning: artifactWeaponReturning,
    weaponCritThreshold: artifactWeaponCritThreshold,
    weaponAttackAbility: artifactWeaponAttackAbility,
    weaponIcon: artifactWeaponIcon,
    weaponExtraDamage: artifactWeaponExtraDamage,
    lightBright: artifactLightBright,
    lightDim: artifactLightDim,
    lightSunlight: artifactLightSunlight,
    charges: artifactCharges,
    chargesReset: artifactChargesReset,
    modifiers: artifactModifiers,
    onHit: artifactOnHit,
    actions: artifactActions,
    reactions: artifactReactions,
    triggers: artifactTriggers,
  });
  const potionDraft = (): PotionDraft => ({
    key: initial?.key,
    name,
    description,
    rarity,
    color: potionColor,
    cost: potionCost,
    durationMin: potionDurationMin,
    heal: potionHeal,
    components: potionComponents,
  });

  const save = () => {
    if (kind === 'artifact') {
      const draft = artifactDraft();
      const problem = validateArtifactDraft(draft);
      if (problem) {
        setError({ kind: 'artifact', code: problem });
        setSection(sectionForArtifactError(problem));
        return;
      }
      importCustomItem(JSON.stringify(artifactDraftToItem(draft)));
    } else {
      const draft = potionDraft();
      const problem = validatePotionDraft(draft);
      if (problem) {
        setError({ kind: 'potion', code: problem });
        setSection(sectionForPotionError(problem));
        return;
      }
      importCustomItem(JSON.stringify(potionDraftToItem(draft)));
    }
    onClose();
  };

  const weaponExtra = splitTypedDamageValue(artifactWeaponExtraDamage);
  const weaponExtraDamageValue = {
    dice: weaponExtra.value ? [weaponExtra.value] : [],
    types: weaponExtra.damageType ? [weaponExtra.damageType] : [],
  };

  const errorText = error
    ? t(
        (error.kind === 'artifact'
          ? `ui.artifact.error.${error.code}`
          : `ui.potion.error.${error.code}`) as MessageKey
      )
    : '';

  const sections: SectionDef[] =
    kind === 'artifact'
      ? [
          { id: 'base', labelKey: 'ui.constructor.section.base', hintKey: 'ui.constructor.hint.base', icon: 'book' },
          { id: 'gear', labelKey: 'ui.constructor.section.gear', hintKey: 'ui.constructor.hint.gear', icon: 'sword' },
          {
            id: 'modifiers',
            labelKey: 'ui.constructor.section.modifiers',
            hintKey: 'ui.constructor.hint.modifiers',
            icon: 'sparkles',
            count: artifactModifiers.length,
          },
          {
            id: 'onhit',
            labelKey: 'ui.constructor.section.onhit',
            hintKey: 'ui.constructor.hint.onhit',
            icon: 'impact',
            count: artifactOnHit.length,
          },
          {
            id: 'actions',
            labelKey: 'ui.constructor.section.actions',
            hintKey: 'ui.constructor.hint.actions',
            icon: 'bolt',
            count: artifactActions.length,
          },
          {
            id: 'reactions',
            labelKey: 'ui.constructor.section.reactions',
            hintKey: 'ui.constructor.hint.reactions',
            icon: 'shield',
            count: artifactReactions.length,
          },
          {
            id: 'triggers',
            labelKey: 'ui.constructor.section.triggers',
            hintKey: 'ui.constructor.hint.triggers',
            icon: 'bolt',
            count: artifactTriggers.length,
          },
        ]
      : [
          {
            id: 'base',
            labelKey: 'ui.constructor.section.base',
            hintKey: 'ui.constructor.hint.potionBase',
            icon: 'book',
          },
          { id: 'params', labelKey: 'ui.constructor.section.params', hintKey: 'ui.constructor.hint.params', icon: 'flask' },
          {
            id: 'components',
            labelKey: 'ui.constructor.section.components',
            hintKey: 'ui.constructor.hint.components',
            icon: 'sparkles',
            count: potionComponents.length,
          },
        ];
  const activeSection = sections.find((entry) => entry.id === section) ?? sections[0]!;
  const activeIndex = sections.indexOf(activeSection) + 1;
  const rarityMeta = RARITY_META[rarity] ?? RARITY_META.common!;
  const checklist = [
    { ok: name.trim().length > 0, label: t('ui.constructor.check.name') },
    kind === 'artifact'
      ? { ok: true, label: t('ui.constructor.check.slot') }
      : {
          ok: potionComponents.length > 0 || potionHeal.trim().length > 0,
          label: t('ui.constructor.check.effect'),
        },
  ];
  const previewTags: string[] = [];
  if (kind === 'artifact') {
    if (artifactWeaponKey) {
      const weaponLabel = weaponDisplayName(artifactWeaponKey, artifactWeaponKey);
      previewTags.push(`${weaponLabel}${artifactWeaponBonus > 0 ? ` +${artifactWeaponBonus}` : ''}`);
    }
    if (artifactCharges > 0) previewTags.push(t('ui.constructor.tag.charges', { n: artifactCharges }));
    if (artifactLightBright > 0) {
      previewTags.push(
        t('ui.constructor.tag.light', { bright: artifactLightBright, dim: artifactLightDim })
      );
    }
    if (artifactModifiers.length > 0) {
      previewTags.push(t('ui.constructor.tag.effects', { n: artifactModifiers.length }));
    }
  } else {
    previewTags.push(t('ui.constructor.tag.duration', { n: potionDurationMin }));
    if (potionHeal.trim()) previewTags.push(t('ui.constructor.tag.heal', { formula: potionHeal.trim() }));
    if (potionComponents.length > 0) {
      previewTags.push(t('ui.constructor.tag.effects', { n: potionComponents.length }));
    }
  }
  const hasArtifactPreview =
    artifactSlot === 'armor' ||
    artifactSlot === 'shield' ||
    !!artifactWeaponKey ||
    artifactLightBright > 0 ||
    artifactCharges > 0 ||
    artifactModifiers.length > 0 ||
    artifactActions.length > 0 ||
    artifactReactions.length > 0 ||
    artifactTriggers.length > 0;
  const hasPotionPreview = potionComponents.length > 0 || potionHeal.trim().length > 0;

  const descriptionField = (
    <Field label={t('ui.potion.description')}>
      <textarea
        className="room-custom-json"
        rows={5}
        maxLength={1000}
        data-testid="item-description"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      <span className="ic-counter">{description.length} / 1000</span>
    </Field>
  );

  return (
    <Modal onClose={onClose} className="item-constructor" testId="item-constructor">
      <div className="ic-root">
        <div className="ic-frame" aria-hidden="true">
          <span className="ic-corner tl" />
          <span className="ic-corner tr" />
          <span className="ic-corner bl" />
          <span className="ic-corner br" />
        </div>

        <header className="ic-header">
          <div className="ic-brand">
            <div className="ic-crest" aria-hidden="true">
              <span className="ic-crest-diamond" />
              <ConstructorIcon name={kind === 'artifact' ? 'gem' : 'flask'} size={22} />
            </div>
            <div className="ic-brand-text">
              <div className="ic-kicker">{t('ui.constructor.kicker')}</div>
              <h1>{t(kind === 'potion' ? 'ui.potion.title' : 'ui.artifact.title')}</h1>
            </div>
          </div>

          <div className="ic-kind-switch" role="group" aria-label={t('ui.item.kind')}>
            <button
              type="button"
              className={kind === 'artifact' ? 'on' : ''}
              aria-pressed={kind === 'artifact'}
              disabled={!!initial}
              onClick={() => changeKind('artifact')}
            >
              <ConstructorIcon name="gem" size={16} />
              {t('ui.item.kind.artifact')}
            </button>
            <button
              type="button"
              className={kind === 'potion' ? 'on' : ''}
              aria-pressed={kind === 'potion'}
              disabled={!!initial}
              onClick={() => changeKind('potion')}
            >
              <ConstructorIcon name="flask" size={16} />
              {t('ui.item.kind.potion')}
            </button>
          </div>
          <select
            className="ic-sr-only"
            data-testid="item-kind"
            aria-label={t('ui.item.kind')}
            value={kind}
            disabled={!!initial}
            onChange={(e) => changeKind(e.target.value as ItemKind)}
          >
            <option value="artifact">{t('ui.item.kind.artifact')}</option>
            <option value="potion">{t('ui.item.kind.potion')}</option>
          </select>

          <button
            type="button"
            className="ic-close"
            onClick={onClose}
            title={t('ui.common.close')}
            aria-label={t('ui.common.close')}
          >
            <ConstructorIcon name="close" size={18} />
          </button>
        </header>

        <div className="ic-body">
          <nav className="ic-nav" aria-label={t('ui.constructor.sections')}>
            <div className="ic-nav-label">{t('ui.constructor.sections')}</div>
            {sections.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`ic-nav-btn${section === entry.id ? ' active' : ''}`}
                aria-current={section === entry.id ? 'step' : undefined}
                onClick={() => setSection(entry.id)}
              >
                <span className="ic-nav-ico">
                  <ConstructorIcon name={entry.icon} size={16} />
                </span>
                <span className="ic-nav-text">{t(entry.labelKey)}</span>
                {typeof entry.count === 'number' && entry.count > 0 && (
                  <span className="ic-nav-count">{entry.count}</span>
                )}
              </button>
            ))}
            <div className="ic-nav-foot">
              <div className="ic-nav-label">{t('ui.constructor.beforeSave')}</div>
              {checklist.map((entry) => (
                <div key={entry.label} className={`ic-check${entry.ok ? ' ok' : ''}`}>
                  <span className="ic-check-ico">
                    <ConstructorIcon name={entry.ok ? 'check' : 'plus'} size={12} />
                  </span>
                  {entry.label}
                </div>
              ))}
            </div>
          </nav>

          <main className="ic-page">
            <div className="ic-page-head">
              <div>
                <div className="ic-kicker">
                  {t('ui.constructor.step', { n: activeIndex, total: sections.length })}
                </div>
                <h2>{t(activeSection.labelKey)}</h2>
                <p className="ic-page-sub">{t(activeSection.hintKey)}</p>
              </div>
              <span className="ic-draft">
                <span className="ic-draft-dot" />
                {initial ? t('ui.constructor.editing') : t('ui.constructor.draft')}
              </span>
            </div>

            <div className="ic-page-body">
              {kind === 'artifact' && (
                <div className={sectionClass(section, 'base')}>
                  <div className="ic-grid ic-grid-2">
                    <Field label={t('ui.potion.name')} className="ic-span-2">
                      <input
                        value={name}
                        maxLength={80}
                        data-testid="item-name"
                        onChange={(e) => setName(e.target.value)}
                      />
                    </Field>
                    <Field label={t('ui.potion.rarity')}>
                      <select
                        data-testid="item-rarity"
                        value={rarity}
                        onChange={(e) => setRarity(e.target.value as ItemRarity)}
                      >
                        {ARTIFACT_RARITIES.map((entry) => (
                          <option key={entry} value={entry}>
                            {t(`ui.inventory.rarity.${entry}` as MessageKey)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t('ui.artifact.slot')}>
                      <select
                        data-testid="artifact-slot"
                        value={artifactSlot}
                        onChange={(e) => changeArtifactSlot(e.target.value as ArtifactDraft['slot'])}
                      >
                        {ARTIFACT_SLOTS.map((slot) => (
                          <option key={slot} value={slot}>
                            {artifactSlotLabel(slot)}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  {descriptionField}
                </div>
              )}

              {kind === 'potion' && (
                <div className={sectionClass(section, 'base')}>
                  <div className="ic-grid ic-grid-2">
                    <Field label={t('ui.potion.name')} className="ic-span-2">
                      <input
                        value={name}
                        maxLength={80}
                        data-testid="item-name"
                        onChange={(e) => setName(e.target.value)}
                      />
                    </Field>
                    <Field label={t('ui.potion.rarity')}>
                      <select
                        data-testid="item-rarity"
                        value={rarity}
                        onChange={(e) => setRarity(e.target.value as ItemRarity)}
                      >
                        {POTION_RARITIES.map((entry) => (
                          <option key={entry} value={entry}>
                            {t(`ui.inventory.rarity.${entry}` as MessageKey)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t('ui.potion.cost')}>
                      <select
                        data-testid="potion-cost"
                        value={potionCost}
                        onChange={(e) => setPotionCost(e.target.value as PotionCost)}
                      >
                        {POTION_COSTS.map((cost) => (
                          <option key={cost} value={cost}>
                            {t(`ui.potion.cost.${cost}` as MessageKey)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t('ui.potion.color')}>
                      <div className="ic-color-row">
                        <input
                          type="color"
                          data-testid="potion-color"
                          value={potionColor}
                          onChange={(e) => setPotionColor(e.target.value)}
                        />
                        <span className="ic-color-swatch" style={{ background: potionColor }} />
                        <code>{potionColor.toUpperCase()}</code>
                      </div>
                    </Field>
                  </div>
                  {descriptionField}
                </div>
              )}

          <div className={sectionClass(section, 'gear')}>
          {kind === 'artifact' && artifactSlot === 'armor' && (
            <section className="ic-card">
              <div className="ic-card-head">
                <span className="ic-card-ico">
                  <ConstructorIcon name="shield" size={16} />
                </span>
                <div className="ic-card-head-text">
                  <div className="ic-card-title">{t('ui.constructor.gear.armor')}</div>
                  <div className="ic-card-sub">{t('ui.constructor.gear.armorSub')}</div>
                </div>
              </div>
              <div className="field-row">
                <Field label={t('ui.artifact.armorCategory')}>
                  <select
                    data-testid="artifact-armor-category"
                    value={artifactArmorCategory}
                    onChange={(e) => setArtifactArmorCategory(e.target.value as ArtifactArmorCategory)}
                  >
                    {ARTIFACT_ARMOR_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {t(`ui.artifact.armorCategory.${category}` as MessageKey)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('ui.artifact.armorBaseAc')}>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={artifactArmorBaseAc}
                    data-testid="artifact-armor-base-ac"
                    onChange={(e) =>
                      setArtifactArmorBaseAc(Math.min(30, Math.max(1, Math.round(Number(e.target.value) || 1))))
                    }
                  />
                </Field>
                {artifactArmorCategory === 'medium' && (
                  <Field label={t('ui.artifact.armorDexMax')}>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      value={artifactArmorDexMax}
                      data-testid="artifact-armor-dex-max"
                      onChange={(e) =>
                        setArtifactArmorDexMax(Math.min(10, Math.max(0, Math.round(Number(e.target.value) || 0))))
                      }
                    />
                  </Field>
                )}
              </div>
              <CheckboxRow
                className="inline"
                checked={artifactArmorStealth}
                onChange={setArtifactArmorStealth}
              >
                {t('ui.artifact.armorStealth')}
              </CheckboxRow>
            </section>
          )}
          {kind === 'artifact' && artifactSlot === 'shield' && (
            <section className="ic-card">
              <div className="ic-card-head">
                <span className="ic-card-ico">
                  <ConstructorIcon name="shield" size={16} />
                </span>
                <div className="ic-card-head-text">
                  <div className="ic-card-title">{t('ui.constructor.gear.shield')}</div>
                  <div className="ic-card-sub">{t('ui.constructor.gear.shieldSub')}</div>
                </div>
              </div>
              <div className="field-row">
                <Field label={t('ui.artifact.shieldBaseAc')}>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={artifactShieldBaseAc}
                    data-testid="artifact-shield-base-ac"
                    onChange={(e) =>
                      setArtifactShieldBaseAc(Math.min(30, Math.max(1, Math.round(Number(e.target.value) || 1))))
                    }
                  />
                </Field>
              </div>
            </section>
          )}

          {kind === 'artifact' && (
            <section className="ic-card">
              <div className="ic-card-head">
                <span className="ic-card-ico">
                  <ConstructorIcon name="sword" size={16} />
                </span>
                <div className="ic-card-head-text">
                  <div className="ic-card-title">{t('ui.artifact.weapon')}</div>
                  <div className="ic-card-sub">{t('ui.constructor.gear.weaponSub')}</div>
                </div>
              </div>
              <Field label={t('ui.artifact.weapon')}>
                <select
                  data-testid="artifact-weapon"
                  value={artifactWeaponKey}
                  onChange={(e) => changeArtifactWeapon(e.target.value)}
                >
                  <option value="">{t('ui.artifact.weaponNone')}</option>
                  {WEAPONS.filter((weapon) => !weapon.unarmed).map((weapon) => (
                    <option key={weapon.key} value={weapon.key}>
                      {weaponDisplayName(weapon.key, weapon.name)}
                    </option>
                  ))}
                </select>
              </Field>
              {artifactWeaponKey && (
                <div className="weapon-block" data-testid="artifact-weapon-fields">
                  <div className="ic-sub">{t('ui.constructor.sub.combat')}</div>
                  <div className="field-row">
                    <Field label={t('ui.artifact.weaponBonus')}>
                      <input
                        type="number"
                        min={0}
                        max={5}
                        value={artifactWeaponBonus}
                        data-testid="artifact-weapon-bonus"
                        onChange={(e) =>
                          setArtifactWeaponBonus(Math.min(5, Math.max(0, Math.round(Number(e.target.value) || 0))))
                        }
                      />
                    </Field>
                    <Field label={t('ui.artifact.weaponCrit')}>
                      <input
                        type="number"
                        min={2}
                        max={20}
                        value={artifactWeaponCritThreshold}
                        data-testid="artifact-weapon-crit"
                        title={t('ui.artifact.weaponCritHint')}
                        onChange={(e) =>
                          setArtifactWeaponCritThreshold(
                            Math.min(20, Math.max(2, Math.round(Number(e.target.value) || 20)))
                          )
                        }
                      />
                    </Field>
                  </div>
                  <CheckboxRow
                    className="inline"
                    checked={artifactWeaponMagic}
                    onChange={setArtifactWeaponMagic}
                  >
                    {t('ui.artifact.weaponMagic')}
                  </CheckboxRow>
                  <div className="field-row">
                    <Field label={t('ui.artifact.weaponThrownNormal')}>
                      <input
                        type="number"
                        min={0}
                        max={600}
                        value={artifactWeaponThrownNormal}
                        data-testid="artifact-weapon-thrown-normal"
                        onChange={(e) => {
                          const value = Math.min(600, Math.max(0, Math.round(Number(e.target.value) || 0)));
                          setArtifactWeaponThrownNormal(value);
                          if (value === 0) setArtifactWeaponReturning(false);
                          else if (artifactWeaponThrownLong < value) setArtifactWeaponThrownLong(value);
                        }}
                      />
                    </Field>
                    <Field label={t('ui.artifact.weaponThrownLong')}>
                      <input
                        type="number"
                        min={0}
                        max={1200}
                        value={artifactWeaponThrownLong}
                        data-testid="artifact-weapon-thrown-long"
                        onChange={(e) =>
                          setArtifactWeaponThrownLong(Math.min(1200, Math.max(0, Math.round(Number(e.target.value) || 0))))
                        }
                      />
                    </Field>
                  </div>
                  <CheckboxRow
                    className="inline"
                    checked={artifactWeaponReturning}
                    onChange={setArtifactWeaponReturning}
                  >
                    {t('ui.artifact.weaponReturning')}
                  </CheckboxRow>
                  <Field label={t('ui.artifact.weaponAbility')}>
                    <select
                      data-testid="artifact-weapon-ability"
                      value={artifactWeaponAttackAbility}
                      onChange={(e) =>
                        setArtifactWeaponAttackAbility(e.target.value as ArtifactDraft['weaponAttackAbility'])
                      }
                    >
                      <option value="">{t('ui.artifact.weaponAbilityDefault')}</option>
                      {ARTIFACT_ABILITIES.map((ability) => (
                        <option key={ability} value={ability}>
                          {abilityName(ability)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('ui.artifact.weaponIcon')}>
                    <div className="weapon-icon-picker" data-testid="artifact-weapon-icons">
                      {([1, 2, 3] as const).map((icon) => (
                        <button
                          key={icon}
                          type="button"
                          className={`weapon-icon-choice${artifactWeaponIcon === icon ? ' active' : ''}`}
                          data-testid={`artifact-weapon-icon-${icon}`}
                          title={t('ui.artifact.weaponIconN', { n: icon })}
                          onClick={() => setArtifactWeaponIcon(icon)}
                        >
                          <img src={weaponArtUrl(artifactWeaponKey, icon)} alt="" />
                        </button>
                      ))}
                    </div>
                  </Field>
                  <DamageDiceField
                    label={t('ui.artifact.weaponExtraDamage')}
                    testId="artifact-weapon-extra-damage"
                    value={weaponExtraDamageValue}
                    onChange={(next) => {
                      const dice = next.dice.join(' + ');
                      const type = next.types[0] ?? '';
                      setArtifactWeaponExtraDamage(dice ? `${dice}${type}` : '');
                    }}
                  />
                </div>
              )}
            </section>
          )}

          <div className="ic-grid ic-grid-2">
            <section className="ic-card">
              <div className="ic-card-head">
                <span className="ic-card-ico">
                  <ConstructorIcon name="sun" size={16} />
                </span>
                <div className="ic-card-head-text">
                  <div className="ic-card-title">{t('ui.constructor.gear.light')}</div>
                  <div className="ic-card-sub">{t('ui.constructor.gear.lightSub')}</div>
                </div>
              </div>
              <div className="field-row">
                <Field label={t('ui.artifact.lightBright')}>
                  <input
                    type="number"
                    min={0}
                    max={600}
                    value={artifactLightBright}
                    data-testid="artifact-light-bright"
                    onChange={(e) =>
                      setArtifactLightBright(Math.min(600, Math.max(0, Math.round(Number(e.target.value) || 0))))
                    }
                  />
                </Field>
                <Field label={t('ui.artifact.lightDim')}>
                  <input
                    type="number"
                    min={0}
                    max={600}
                    value={artifactLightDim}
                    data-testid="artifact-light-dim"
                    onChange={(e) =>
                      setArtifactLightDim(Math.min(600, Math.max(0, Math.round(Number(e.target.value) || 0))))
                    }
                  />
                </Field>
              </div>
              <CheckboxRow className="inline" checked={artifactLightSunlight} onChange={setArtifactLightSunlight}>
                {t('ui.artifact.lightSunlight')}
              </CheckboxRow>
            </section>

            <section className="ic-card">
              <div className="ic-card-head">
                <span className="ic-card-ico">
                  <ConstructorIcon name="bolt" size={16} />
                </span>
                <div className="ic-card-head-text">
                  <div className="ic-card-title">{t('ui.constructor.gear.charges')}</div>
                  <div className="ic-card-sub">{t('ui.constructor.gear.chargesSub')}</div>
                </div>
              </div>
              <div className="field-row">
                <Field label={t('ui.artifact.charges')}>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={artifactCharges}
                    data-testid="artifact-charges"
                    onChange={(e) =>
                      setArtifactCharges(
                        Math.min(20, Math.max(0, Math.round(Number(e.target.value) || 0)))
                      )
                    }
                  />
                </Field>
                <Field label={t('ui.artifact.chargesReset')}>
                  <select
                    data-testid="artifact-charges-reset"
                    value={artifactChargesReset}
                    disabled={artifactCharges <= 0}
                    onChange={(e) =>
                      setArtifactChargesReset(e.target.value as ArtifactDraft['chargesReset'])
                    }
                  >
                    <option value="long">{t('ui.artifact.restOption.long')}</option>
                    <option value="short">{t('ui.artifact.restOption.short')}</option>
                  </select>
                </Field>
              </div>
            </section>
          </div>
          </div>

          {kind === 'potion' && (
            <div className={sectionClass(section, 'params')}>
              <div className="field-row">
                <Field label={t('ui.potion.durationMin')}>
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={potionDurationMin}
                    data-testid="potion-duration"
                    onChange={(e) =>
                      setPotionDurationMin(
                        Math.min(1440, Math.max(1, Math.round(Number(e.target.value) || 1)))
                      )
                    }
                  />
                </Field>
                <Field label={t('ui.potion.heal')}>
                  <input
                    value={potionHeal}
                    placeholder="2d4 + 2"
                    data-testid="potion-heal"
                    onChange={(e) => setPotionHeal(e.target.value)}
                  />
                </Field>
              </div>
              <div className="ic-hint">
                <ConstructorIcon name="flask" size={18} />
                <span>{t('ui.constructor.paramsNote')}</span>
              </div>
            </div>
          )}

          {kind === 'potion' && (
            <div className={sectionClass(section, 'components')}>
              {potionComponents.length === 0 && (
                <div className="ic-hint">
                  <ConstructorIcon name="sparkles" size={18} />
                  <span>{t('ui.constructor.empty.components')}</span>
                </div>
              )}
              {potionComponents.map((component, index) => (
                <div
                  className="potion-component"
                  key={index}
                  data-testid="potion-component"
                  data-kind={component.kind}
                >
                  <div className="potion-component-head">
                    <span className="ic-card-ico">
                      <ConstructorIcon name={COMPONENT_KIND_ICON[component.kind]} size={16} />
                    </span>
                    <div className="ic-card-head-text">
                      <div className="ic-card-title">{t(componentTitle(component.kind))}</div>
                      <div className="ic-card-sub">{t('ui.constructor.componentN', { n: index + 1 })}</div>
                    </div>
                    <button type="button" onClick={() => removeComponent(index)}>
                      {t('ui.potion.removeComponent')}
                    </button>
                  </div>
                  <div className="field-row">
                    {component.kind === 'defense' && (
                      <>
                        <Field label={t('ui.potion.defenseMode')}>
                          <select
                            value={component.mode}
                            onChange={(e) =>
                              patchComponent(index, { mode: e.target.value as PotionDamageDefense })
                            }
                          >
                            {POTION_DAMAGE_DEFENSES.map((mode) => (
                              <option key={mode} value={mode}>
                                {defenseLabel(mode)}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label={t('ui.potion.damageType')}>
                          <select
                            value={component.damageType}
                            onChange={(e) => patchComponent(index, { damageType: e.target.value })}
                          >
                            <option value="">{t('ui.potion.allDamage')}</option>
                            {POTION_DAMAGE_TYPES.map((type) => (
                              <option key={type} value={type}>
                                {damageLabel(type)}
                              </option>
                            ))}
                          </select>
                        </Field>
                      </>
                    )}
                    {component.kind === 'abilitySet' && (
                      <>
                        <Field label={t('ui.potion.ability')}>
                          <select
                            value={component.ability}
                            onChange={(e) => patchComponent(index, { ability: e.target.value as AbilityKey })}
                          >
                            {POTION_ABILITIES.map((key) => (
                              <option key={key} value={key}>
                                {abilityName(key)}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label={t('ui.potion.value')}>
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={component.value}
                            onChange={(e) =>
                              patchComponent(index, { value: Math.round(Number(e.target.value) || 1) })
                            }
                          />
                        </Field>
                      </>
                    )}
                    {component.kind === 'tempHp' && (
                      <Field label={t('ui.potion.amount')}>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          value={component.amount}
                          onChange={(e) =>
                            patchComponent(index, { amount: Math.round(Number(e.target.value) || 1) })
                          }
                        />
                      </Field>
                    )}
                    {component.kind === 'condition' && (
                      <>
                        <Field label={t('ui.potion.condition')}>
                          <select
                            value={component.condition}
                            onChange={(e) =>
                              patchComponent(index, { condition: e.target.value as ConditionKey })
                            }
                          >
                            {POTION_CONDITIONS.map((key) => (
                              <option key={key} value={key}>
                                {conditionLabel(key)}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <div className="potion-breaks">
                          {BREAKS.map((event) => (
                            <CheckboxRow
                              key={event}
                              className="inline"
                              checked={component.breakOn.includes(event)}
                              onChange={(checked) =>
                                patchComponent(index, {
                                  breakOn: checked
                                    ? [...component.breakOn, event]
                                    : component.breakOn.filter((entry) => entry !== event),
                                })
                              }
                            >
                              {t(`ui.potion.break.${event}` as MessageKey)}
                            </CheckboxRow>
                          ))}
                        </div>
                      </>
                    )}
                    {component.kind === 'modifier' && (
                      <>
                        <Field label={t('ui.potion.modTarget')}>
                          <select
                            value={component.target}
                            onChange={(e) =>
                              patchComponent(index, {
                                target: e.target.value as (typeof POTION_MODIFIER_TARGETS)[number],
                              })
                            }
                          >
                            {POTION_MODIFIER_TARGETS.map((target) => (
                              <option key={target} value={target}>
                                {t(POTION_MOD_TARGET_LABEL[target])}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label={t('ui.potion.modMode')}>
                          <select
                            value={component.mode}
                            onChange={(e) =>
                              patchComponent(index, {
                                mode: e.target.value as 'add' | 'advantage' | 'disadvantage',
                              })
                            }
                          >
                            <option value="add">{t('ui.potion.modMode.add')}</option>
                            <option value="advantage">{t('ui.potion.modMode.advantage')}</option>
                            <option value="disadvantage">{t('ui.potion.modMode.disadvantage')}</option>
                          </select>
                        </Field>
                        {component.mode === 'add' && (
                          <Field label={t('ui.potion.value')}>
                            <input
                              value={component.value}
                              placeholder="2 или 1d4"
                              onChange={(e) => patchComponent(index, { value: e.target.value })}
                            />
                          </Field>
                        )}
                      </>
                    )}
                    {component.kind === 'action' && (
                      <>
                        <Field label={t('ui.potion.actionName')}>
                          <input
                            value={component.name}
                            maxLength={40}
                            onChange={(e) => patchComponent(index, { name: e.target.value })}
                          />
                        </Field>
                        <Field label={t('ui.potion.cost')}>
                          <select
                            value={component.cost}
                            onChange={(e) => patchComponent(index, { cost: e.target.value as PotionCost })}
                          >
                            {POTION_COSTS.map((cost) => (
                              <option key={cost} value={cost}>
                                {t(`ui.potion.cost.${cost}` as MessageKey)}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label={t('ui.potion.rangeFeet')}>
                          <input
                            type="number"
                            min={5}
                            max={300}
                            value={component.rangeFeet}
                            onChange={(e) =>
                              patchComponent(index, { rangeFeet: Math.round(Number(e.target.value) || 5) })
                            }
                          />
                        </Field>
                        <Field label={t('ui.potion.save')}>
                          <select
                            value={component.save}
                            onChange={(e) => patchComponent(index, { save: e.target.value as AbilityKey })}
                          >
                            {POTION_ABILITIES.map((key) => (
                              <option key={key} value={key}>
                                {abilityName(key)}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label={t('ui.potion.dc')}>
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={component.dc}
                            onChange={(e) =>
                              patchComponent(index, { dc: Math.round(Number(e.target.value) || 1) })
                            }
                          />
                        </Field>
                        <Field label={t('ui.potion.dice')}>
                          <input
                            value={component.dice}
                            placeholder="4d6"
                            onChange={(e) => patchComponent(index, { dice: e.target.value })}
                          />
                        </Field>
                        <Field label={t('ui.potion.damageType')}>
                          <select
                            value={component.damageType}
                            onChange={(e) => patchComponent(index, { damageType: e.target.value })}
                          >
                            {POTION_DAMAGE_TYPES.map((type) => (
                              <option key={type} value={type}>
                                {damageLabel(type)}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <CheckboxRow
                          className="inline"
                          checked={component.half}
                          onChange={(half) => patchComponent(index, { half })}
                        >
                          {t('ui.potion.halfOnSave')}
                        </CheckboxRow>
                        <Field label={t('ui.potion.charges')}>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={component.charges}
                            onChange={(e) =>
                              patchComponent(index, { charges: Math.round(Number(e.target.value) || 1) })
                            }
                          />
                        </Field>
                      </>
                    )}
                    {component.kind === 'spell' && (
                      <>
                        <Field label={t('ui.potion.spell')}>
                          <select
                            value={component.spellKey}
                            onChange={(e) => {
                              const spellKey = e.target.value;
                              const option = POTION_SPELL_EFFECTS.find((entry) => entry.key === spellKey);
                              patchComponent(index, {
                                spellKey,
                                stripOnEnd: option?.allowStripOnEnd === true,
                              });
                            }}
                          >
                            {POTION_SPELL_EFFECTS.map((option) => (
                              <option key={option.key} value={option.key}>
                                {spellLabel(option.key)}
                              </option>
                            ))}
                          </select>
                        </Field>
                        {POTION_SPELL_EFFECTS.find((entry) => entry.key === component.spellKey)
                          ?.allowStripOnEnd && (
                          <CheckboxRow
                            className="inline"
                            checked={component.stripOnEnd}
                            onChange={(stripOnEnd) => patchComponent(index, { stripOnEnd })}
                          >
                            {t('ui.potion.stripOnEnd')}
                          </CheckboxRow>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}
              <div className="ic-add-panel">
                <div className="ic-sub">{t('ui.constructor.addEffect')}</div>
                <div className="ic-add-grid">
                  {COMPONENT_KINDS.map((componentKind) => (
                    <button
                      key={componentKind}
                      type="button"
                      className="ic-add-tile"
                      onClick={() => addComponent(componentKind)}
                    >
                      <ConstructorIcon name={COMPONENT_KIND_ICON[componentKind]} size={15} />
                      <span>{t(componentTitle(componentKind))}</span>
                      <ConstructorIcon name="plus" size={13} />
                    </button>
                  ))}
                </div>
                <select
                  className="ic-sr-only"
                  value=""
                  tabIndex={-1}
                  aria-hidden="true"
                  data-testid="potion-add-component"
                  aria-label={t('ui.potion.addComponent')}
                  onChange={(e) => {
                    if (e.target.value) addComponent(e.target.value as PotionComponentKind);
                  }}
                >
                  <option value="">{t('ui.potion.addComponent')}</option>
                  {COMPONENT_KINDS.map((componentKind) => (
                    <option key={componentKind} value={componentKind}>
                      {t(componentTitle(componentKind))}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {kind === 'artifact' && (
            <>
              <div className={sectionClass(section, 'modifiers')}>
                {artifactModifiers.length === 0 && (
                  <div className="ic-hint">
                    <ConstructorIcon name="sparkles" size={18} />
                    <span>{t('ui.constructor.empty.modifiers')}</span>
                  </div>
                )}
                {artifactModifiers.map((mod, index) => (
                <div className="potion-component artifact-modifier" key={index} data-testid="artifact-modifier">
                  <div className="potion-component-head">
                    <span className="sheet-section-title">
                      {t('ui.artifact.modifierTitle', { n: index + 1 })}
                    </span>
                    <button type="button" data-testid="artifact-remove-modifier" onClick={() => removeModifier(index)}>
                      {t('ui.artifact.removeModifier')}
                    </button>
                  </div>
                  <div className="field-row">
                    <Field label={t('ui.artifact.target')}>
                      <select
                        data-testid="artifact-target"
                        aria-label={t('ui.artifact.target')}
                        value={mod.target}
                        onChange={(e) => changeTarget(index, e.target.value as ArtifactModifierDraft['target'])}
                      >
                        {ARTIFACT_MODIFIER_TARGETS.map((target) => (
                          <option key={target} value={target}>
                            {artifactTargetLabel(target)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t('ui.artifact.mode')}>
                      <select
                        data-testid="artifact-mode"
                        aria-label={t('ui.artifact.mode')}
                        value={mod.mode}
                        onChange={(e) =>
                          patchModifier(index, { mode: e.target.value as ArtifactModifierDraft['mode'] })
                        }
                      >
                        {artifactModesFor(mod.target).map((mode) => (
                          <option key={mode} value={mode}>
                            {t(MODE_KEYS[mode] ?? 'ui.constructor.mmode.add')}
                          </option>
                        ))}
                      </select>
                    </Field>
                    {hasValue(mod.mode) &&
                      (mod.target === 'damageBonus' && mod.mode === 'add' ? (
                        <DamageDiceField
                          label={t('ui.artifact.damageFormula')}
                          testId="artifact-value"
                          value={{
                            dice: mod.value ? [mod.value] : [],
                            types: mod.damageType ? [mod.damageType] : [],
                          }}
                          onChange={(next) =>
                            patchModifier(index, {
                              value: next.dice.join(' + '),
                              damageType: next.types[0] ?? mod.damageType,
                            })
                          }
                        />
                      ) : (
                        <Field label={t('ui.potion.value')}>
                          <input
                            value={mod.value}
                            placeholder={t('ui.artifact.valuePlaceholder')}
                            data-testid="artifact-value"
                            aria-label={t('ui.potion.value')}
                            onChange={(e) => patchModifier(index, { value: e.target.value })}
                          />
                        </Field>
                      ))}
                  </div>

                  {mod.target === 'save' && (
                    <div className="field-row">
                      <Field label={t('ui.artifact.saveAbility')}>
                        <select
                          data-testid="artifact-save-ability"
                          aria-label={t('ui.artifact.saveAbility')}
                          value={mod.saveAbility}
                          onChange={(e) =>
                            patchModifier(index, {
                              saveAbility: e.target.value as ArtifactModifierDraft['saveAbility'],
                            })
                          }
                        >
                          <option value="">{t('ui.artifact.allAbilities')}</option>
                          {ARTIFACT_ABILITIES.map((ability) => (
                            <option key={ability} value={ability}>
                              {abilityName(ability)}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>
                  )}

                  {mod.target === 'attack' && (
                    <div className="field-row">
                      <Field label={t('ui.artifact.attackKind')}>
                        <select
                          data-testid="artifact-attack-kind"
                          aria-label={t('ui.artifact.attackKind')}
                          value={mod.attackKind}
                          onChange={(e) =>
                            patchModifier(index, {
                              attackKind: e.target.value as ArtifactModifierDraft['attackKind'],
                            })
                          }
                        >
                          <option value="">{t('ui.artifact.attackAny')}</option>
                          <option value="weapon">{t('ui.artifact.attackWeapon')}</option>
                          <option value="spell">{t('ui.artifact.attackSpell')}</option>
                        </select>
                      </Field>
                      <Field label={t('ui.artifact.attackRange')}>
                        <select
                          data-testid="artifact-attack-range"
                          aria-label={t('ui.artifact.attackRange')}
                          value={mod.attackRange}
                          onChange={(e) =>
                            patchModifier(index, {
                              attackRange: e.target.value as ArtifactModifierDraft['attackRange'],
                            })
                          }
                        >
                          <option value="">{t('ui.artifact.rangeAny')}</option>
                          <option value="melee">{t('ui.artifact.rangeMelee')}</option>
                          <option value="ranged">{t('ui.artifact.rangeRanged')}</option>
                        </select>
                      </Field>
                    </div>
                  )}

                  {mod.target === 'check' && (
                    <div className="field-row">
                      <Field label={t('ui.artifact.checkKind')}>
                        <select
                          data-testid="artifact-check-kind"
                          aria-label={t('ui.artifact.checkKind')}
                          value={mod.checkKind}
                          onChange={(e) =>
                            patchModifier(index, { checkKind: e.target.value as ArtifactModifierDraft['checkKind'] })
                          }
                        >
                          <option value="">{t('ui.artifact.checkAny')}</option>
                          <option value="ability">{t('ui.artifact.checkAbility')}</option>
                          <option value="skill">{t('ui.artifact.checkSkill')}</option>
                        </select>
                      </Field>
                      {mod.checkKind === 'ability' && (
                        <Field label={t('ui.potion.ability')}>
                          <select
                            data-testid="artifact-check-ability"
                            aria-label={t('ui.potion.ability')}
                            value={mod.checkAbility}
                            onChange={(e) =>
                              patchModifier(index, {
                                checkAbility: e.target.value as ArtifactModifierDraft['checkAbility'],
                              })
                            }
                          >
                            {ARTIFACT_ABILITIES.map((ability) => (
                              <option key={ability} value={ability}>
                                {abilityName(ability)}
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}
                      {mod.checkKind === 'skill' && (
                        <Field label={t('ui.artifact.skill')}>
                          <select
                            data-testid="artifact-check-skill"
                            aria-label={t('ui.artifact.skill')}
                            value={mod.checkSkill}
                            onChange={(e) => patchModifier(index, { checkSkill: e.target.value })}
                          >
                            <option value="">—</option>
                            {ARTIFACT_SKILLS.map((skill) => (
                              <option key={skill} value={skill}>
                                {skillName(skill)}
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}
                    </div>
                  )}

                  {mod.target === 'damageDefense' && (
                    <div className="field-row">
                      <Field label={t('ui.artifact.damageType')}>
                        <select
                          data-testid="artifact-damage-type"
                          aria-label={t('ui.artifact.damageType')}
                          value={mod.damageType}
                          onChange={(e) => patchModifier(index, { damageType: e.target.value })}
                        >
                          <option value="">{t('ui.artifact.allDamage')}</option>
                          {ARTIFACT_DAMAGE_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {damageLabel(type)}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>
                  )}

                  {artifactWeaponKey &&
                    mod.attackKind !== 'spell' &&
                    (mod.target === 'attack' || mod.target === 'damageBonus') && (
                      <div className="field-row">
                        <Field label={t('ui.artifact.targetType')}>
                          <select
                            data-testid="artifact-target-type-mode"
                            aria-label={t('ui.artifact.targetType')}
                            value={mod.targetTypeMode}
                            onChange={(e) =>
                              patchModifier(index, {
                                targetTypeMode: e.target.value as ArtifactModifierDraft['targetTypeMode'],
                                targetTypes: e.target.value ? mod.targetTypes : [],
                              })
                            }
                          >
                            <option value="">{t('ui.artifact.targetTypeAny')}</option>
                            <option value="only">{t('ui.artifact.targetTypeOnly')}</option>
                            <option value="except">{t('ui.artifact.targetTypeExcept')}</option>
                          </select>
                        </Field>
                        {mod.targetTypeMode && (
                          <Field label={t('ui.artifact.targetTypes')}>
                            <select
                              multiple
                              size={4}
                              data-testid="artifact-target-types"
                              aria-label={t('ui.artifact.targetTypes')}
                              value={mod.targetTypes}
                              onChange={(e) =>
                                patchModifier(index, {
                                  targetTypes: Array.from(e.target.selectedOptions, (option) => option.value),
                                })
                              }
                            >
                              {ARTIFACT_CREATURE_TYPES.map((type) => (
                                <option key={type} value={type}>
                                  {creatureTypeLabel(type)}
                                </option>
                              ))}
                            </select>
                          </Field>
                        )}
                        {mod.target === 'damageBonus' && (
                          <Field label={t('ui.artifact.critMode')}>
                            <select
                              data-testid="artifact-crit-mode"
                              aria-label={t('ui.artifact.critMode')}
                              value={mod.critMode}
                              onChange={(e) =>
                                patchModifier(index, {
                                  critMode: e.target.value as ArtifactModifierDraft['critMode'],
                                })
                              }
                            >
                              <option value="">{t('ui.artifact.critModeAny')}</option>
                              <option value="crit">{t('ui.artifact.critModeCrit')}</option>
                              <option value="nat20">{t('ui.artifact.critModeNat20')}</option>
                            </select>
                          </Field>
                        )}
                      </div>
                    )}

                  {mod.target === 'damageBonus' && (
                    <div className="field-row">
                      <Field label={t('ui.artifact.attackKind')}>
                        <select
                          data-testid="artifact-damage-kind"
                          aria-label={t('ui.artifact.attackKind')}
                          value={mod.attackKind}
                          onChange={(e) =>
                            patchModifier(index, {
                              attackKind: e.target.value as ArtifactModifierDraft['attackKind'],
                            })
                          }
                        >
                          <option value="">{t('ui.artifact.attackAny')}</option>
                          <option value="spell">{t('ui.artifact.damageKindSpells')}</option>
                          <option value="weapon">{t('ui.artifact.damageKindNonSpell')}</option>
                        </select>
                      </Field>
                      {mod.mode === 'add' && (
                        <Field label={t('ui.artifact.damageType')}>
                          <select
                            data-testid="artifact-damage-type"
                            aria-label={t('ui.artifact.damageType')}
                            value={mod.damageType}
                            onChange={(e) => patchModifier(index, { damageType: e.target.value })}
                          >
                            <option value="">{t('ui.artifact.damageTypeInherit')}</option>
                            {ARTIFACT_DAMAGE_TYPES.map((type) => (
                              <option key={type} value={type}>
                                {damageLabel(type)}
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}
                    </div>
                  )}
                </div>
              ))}
              <button type="button" className="ic-add" data-testid="artifact-add-modifier" onClick={addModifier}>
                <ConstructorIcon name="plus" size={16} />
                {t('ui.artifact.addModifier')}
              </button>
              </div>

              <div className={sectionClass(section, 'onhit')}>
                {!artifactWeaponKey ? (
                  <div className="ic-hint">
                    <ConstructorIcon name="sword" size={18} />
                    <span>
                      {t('ui.artifact.onHitWeaponOnly')}{' '}
                      <button type="button" className="ic-link" onClick={() => setSection('gear')}>
                        {t('ui.constructor.goWeapon')}
                      </button>
                    </span>
                  </div>
                ) : (
                  <>
                    {artifactOnHit.length === 0 && (
                      <div className="ic-hint">
                        <ConstructorIcon name="impact" size={18} />
                        <span>{t('ui.constructor.empty.onhit')}</span>
                      </div>
                    )}
                    {artifactOnHit.map((rider, index) => (
                      <div className="ic-card ic-item-card" data-testid="artifact-onhit" key={rider.id}>
                        <div className="weapon-head">
                          <span>{t('ui.artifact.onHitTitle', { n: index + 1 })}</span>
                          <button type="button" className="weapon-remove" onClick={() => removeOnHit(index)}>
                            {t('ui.common.delete')}
                          </button>
                        </div>
                  <div className="field-row">
                    <Field label={t('ui.artifact.onHitName')}>
                      <input
                        value={rider.name}
                        maxLength={80}
                        data-testid="artifact-onhit-name"
                        onChange={(e) => patchOnHit(index, { name: e.target.value })}
                      />
                    </Field>
                    <Field label={t('ui.artifact.onHitCharges')}>
                      <input
                        type="number"
                        min={0}
                        max={Math.max(0, artifactCharges)}
                        value={rider.charges}
                        data-testid="artifact-onhit-charges"
                        onChange={(e) =>
                          patchOnHit(index, {
                            charges: Math.min(
                              Math.max(0, artifactCharges),
                              Math.max(0, Math.round(Number(e.target.value) || 0))
                            ),
                          })
                        }
                      />
                    </Field>
                  </div>
                  <CheckboxRow
                    className="inline"
                    checked={rider.bonusAction}
                    onChange={(checked) => patchOnHit(index, { bonusAction: checked })}
                  >
                    {t('ui.artifact.onHitBonusAction')}
                  </CheckboxRow>
                  <div className="ic-sub">{t('ui.constructor.sub.condition')}</div>
                  <div className="field-row">
                    <Field label={t('ui.artifact.onHitCrit')}>
                      <select
                        data-testid="artifact-onhit-crit"
                        value={rider.critMode}
                        onChange={(e) =>
                          patchOnHit(index, { critMode: e.target.value as ArtifactOnHitDraft['critMode'] })
                        }
                      >
                        <option value="">{t('ui.artifact.onHitCritNone')}</option>
                        <option value="any">{t('ui.artifact.onHitCritAny')}</option>
                        <option value="nat20">{t('ui.artifact.onHitCritNat20')}</option>
                      </select>
                    </Field>
                    <Field label={t('ui.artifact.onHitTargetType')}>
                      <select
                        data-testid="artifact-onhit-target-mode"
                        value={rider.targetTypeMode}
                        onChange={(e) =>
                          patchOnHit(index, {
                            targetTypeMode: e.target.value as ArtifactOnHitDraft['targetTypeMode'],
                            targetTypes: e.target.value ? rider.targetTypes : [],
                          })
                        }
                      >
                        <option value="">{t('ui.artifact.targetTypeAny')}</option>
                        <option value="only">{t('ui.artifact.targetTypeOnly')}</option>
                        <option value="except">{t('ui.artifact.targetTypeExcept')}</option>
                      </select>
                    </Field>
                  </div>
                  {rider.targetTypeMode && (
                    <Field label={t('ui.artifact.targetTypes')}>
                      <select
                        multiple
                        size={4}
                        data-testid="artifact-onhit-target-types"
                        value={rider.targetTypes}
                        onChange={(e) =>
                          patchOnHit(index, {
                            targetTypes: Array.from(e.target.selectedOptions, (option) => option.value),
                          })
                        }
                      >
                        {ARTIFACT_CREATURE_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {creatureTypeLabel(type)}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
                  <CheckboxRow
                    className="inline"
                    checked={rider.bloodied}
                    onChange={(checked) => patchOnHit(index, { bloodied: checked })}
                  >
                    {t('ui.artifact.onHitBloodied')}
                  </CheckboxRow>
                  <div className="ic-sub">{t('ui.constructor.sub.damageEffect')}</div>
                  <CheckboxRow
                    className="inline"
                    checked={rider.damageEnabled}
                    onChange={(checked) => patchOnHit(index, { damageEnabled: checked })}
                  >
                    {t('ui.artifact.onHitDamage')}
                  </CheckboxRow>
                  {rider.damageEnabled && (
                    <div className="field-row">
                      <DamageDiceField
                        label={t('ui.artifact.damageFormula')}
                        testId="artifact-onhit-damage"
                        value={{
                          dice: rider.damageDice ? [rider.damageDice] : [],
                          types: rider.damageType ? [rider.damageType] : [],
                        }}
                        onChange={(next) =>
                          patchOnHit(index, {
                            damageDice: next.dice.join(' + '),
                            damageType: next.types[0] ?? rider.damageType,
                          })
                        }
                      />
                      {rider.charges > 0 && (
                        <CheckboxRow
                          className="inline"
                          checked={rider.damagePerCharge}
                          onChange={(checked) => patchOnHit(index, { damagePerCharge: checked })}
                        >
                          {t('ui.artifact.onHitPerCharge')}
                        </CheckboxRow>
                      )}
                    </div>
                  )}
                  <div className="field-row">
                    <Field label={t('ui.artifact.onHitHeal')}>
                      <input
                        value={rider.heal}
                        placeholder="2d6"
                        data-testid="artifact-onhit-heal"
                        onChange={(e) => patchOnHit(index, { heal: e.target.value })}
                      />
                    </Field>
                    <Field label={t('ui.artifact.onHitMove')}>
                      <select
                        data-testid="artifact-onhit-move"
                        value={rider.pushFeet > 0 ? 'push' : rider.pullFeet > 0 ? 'pull' : ''}
                        onChange={(e) => {
                          const kind = e.target.value;
                          if (kind === 'push') {
                            patchOnHit(index, { pushFeet: rider.pushFeet || rider.pullFeet || 10, pullFeet: 0 });
                          } else if (kind === 'pull') {
                            patchOnHit(index, { pullFeet: rider.pullFeet || rider.pushFeet || 10, pushFeet: 0 });
                          } else {
                            patchOnHit(index, { pushFeet: 0, pullFeet: 0 });
                          }
                        }}
                      >
                        <option value="">{t('ui.artifact.onHitMoveNone')}</option>
                        <option value="push">{t('ui.artifact.onHitMovePush')}</option>
                        <option value="pull">{t('ui.artifact.onHitMovePull')}</option>
                      </select>
                    </Field>
                    {(rider.pushFeet > 0 || rider.pullFeet > 0) && (
                      <Field label={t('ui.artifact.onHitMoveFeet')}>
                        <input
                          type="number"
                          min={5}
                          max={120}
                          value={rider.pushFeet > 0 ? rider.pushFeet : rider.pullFeet}
                          data-testid="artifact-onhit-move-feet"
                          onChange={(e) => {
                            const feet = Math.min(120, Math.max(5, Math.round(Number(e.target.value) || 5)));
                            patchOnHit(index, rider.pullFeet > 0 ? { pullFeet: feet } : { pushFeet: feet });
                          }}
                        />
                      </Field>
                    )}
                  </div>
                  <CheckboxRow
                    className="inline"
                    checked={rider.saveEnabled}
                    onChange={(checked) => patchOnHit(index, { saveEnabled: checked })}
                  >
                    {t('ui.artifact.onHitSave')}
                  </CheckboxRow>
                  {rider.saveEnabled && (
                    <>
                      <div className="field-row">
                        <Field label={t('ui.artifact.onHitSaveAbility')}>
                          <select
                            data-testid="artifact-onhit-save-ability"
                            value={rider.saveAbility}
                            onChange={(e) =>
                              patchOnHit(index, { saveAbility: e.target.value as AbilityKey })
                            }
                          >
                            {ARTIFACT_ABILITIES.map((ability) => (
                              <option key={ability} value={ability}>
                                {abilityName(ability)}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label={t('ui.artifact.onHitSaveDc')}>
                          <input
                            type="number"
                            min={1}
                            max={40}
                            value={rider.saveDc}
                            data-testid="artifact-onhit-save-dc"
                            onChange={(e) =>
                              patchOnHit(index, {
                                saveDc: Math.min(40, Math.max(1, Math.round(Number(e.target.value) || 1))),
                              })
                            }
                          />
                        </Field>
                        <Field label={t('ui.artifact.onHitSaveDuration')}>
                          <input
                            type="number"
                            min={1}
                            max={600}
                            value={rider.saveDurationRounds}
                            data-testid="artifact-onhit-save-duration"
                            onChange={(e) =>
                              patchOnHit(index, {
                                saveDurationRounds: Math.min(
                                  600,
                                  Math.max(1, Math.round(Number(e.target.value) || 1))
                                ),
                              })
                            }
                          />
                        </Field>
                      </div>
                      <Field label={t('ui.artifact.onHitSaveConditions')}>
                        <select
                          multiple
                          size={4}
                          data-testid="artifact-onhit-save-conditions"
                          value={rider.saveConditions}
                          onChange={(e) =>
                            patchOnHit(index, {
                              saveConditions: Array.from(
                                e.target.selectedOptions,
                                (option) => option.value
                              ) as ConditionKey[],
                            })
                          }
                        >
                          {ARTIFACT_CONDITIONS.map((condition) => (
                            <option key={condition} value={condition}>
                              {conditionLabel(condition)}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </>
                  )}
                </div>
              ))}
                    <button
                      type="button"
                      className="ic-add"
                      data-testid="artifact-add-onhit"
                      disabled={!artifactWeaponKey || artifactOnHit.length >= MAX_ARTIFACT_ONHIT}
                      onClick={addOnHit}
                    >
                      <ConstructorIcon name="plus" size={16} />
                      {t('ui.artifact.onHitAdd')}
                    </button>
                  </>
                )}
              </div>

              <div className={sectionClass(section, 'actions')}>
                {artifactActions.length === 0 && (
                  <div className="ic-hint">
                    <ConstructorIcon name="bolt" size={18} />
                    <span>{t('ui.constructor.empty.actions')}</span>
                  </div>
                )}
                {artifactActions.map((action, index) => (
                  <ArtifactActionEditor
                    key={action.id}
                    action={action}
                    index={index}
                    chargesMax={artifactCharges}
                    spells={spells}
                    onChange={(next) => patchAction(index, next)}
                    onRemove={() => removeAction(index)}
                  />
                ))}
                <button
                  type="button"
                  className="ic-add"
                  data-testid="artifact-add-action"
                  disabled={artifactActions.length >= MAX_ARTIFACT_ACTIONS}
                  onClick={addAction}
                >
                  <ConstructorIcon name="plus" size={16} />
                  {t('ui.artifact.addAction')}
                </button>
              </div>

              <div className={sectionClass(section, 'reactions')}>
                {artifactReactions.length === 0 && (
                  <div className="ic-hint">
                    <ConstructorIcon name="shield" size={18} />
                    <span>{t('ui.constructor.empty.reactions')}</span>
                  </div>
                )}
                {artifactReactions.map((reaction, index) => (
                  <ArtifactReactionEditor
                    key={reaction.id}
                    reaction={reaction}
                    index={index}
                    chargesMax={artifactCharges}
                    availableUses={artifactAvailableUses}
                    library={library}
                    onChange={(next) => patchReaction(index, next)}
                    onRemove={() => removeReaction(index)}
                  />
                ))}
                <button
                  type="button"
                  className="ic-add"
                  data-testid="artifact-add-reaction"
                  disabled={artifactReactions.length >= MAX_ARTIFACT_REACTIONS}
                  onClick={addReaction}
                >
                  <ConstructorIcon name="plus" size={16} />
                  {t('ui.artifact.addReaction')}
                </button>
              </div>

              <div className={sectionClass(section, 'triggers')}>
                {artifactTriggers.length === 0 && (
                  <div className="ic-hint">
                    <ConstructorIcon name="bolt" size={18} />
                    <span>{t('ui.constructor.empty.triggers')}</span>
                  </div>
                )}
                <MonsterAbilityEditor
                  mode="itemTrigger"
                  chargesMax={artifactCharges}
                  actions={artifactTriggers.map(triggerToAction)}
                  onChange={(list) => setArtifactTriggers(list.map((action) => actionToTrigger(action)))}
                />
              </div>
            </>
          )}
            </div>
          </main>

          <aside className="ic-aside">
            <section className="ic-preview">
              <div className="ic-preview-kicker">
                <span>{t('ui.potion.preview')}</span>
                <span className="ic-live">
                  <span className="ic-live-dot" />
                  {t('ui.constructor.live')}
                </span>
              </div>

              <div
                className="ic-showcase"
                style={
                  {
                    '--ic-rarity': rarityMeta.color,
                    '--ic-rarity-glow': rarityMeta.glow,
                    '--ic-rarity-bg': rarityMeta.bg,
                  } as CSSProperties
                }
              >
                <div className="ic-glyph-frame">
                  {kind === 'artifact' && artifactWeaponKey ? (
                    <img src={weaponArtUrl(artifactWeaponKey, artifactWeaponIcon)} alt="" />
                  ) : kind === 'artifact' ? (
                    <ItemGlyph def={{ slot: artifactSlot, rarity }} />
                  ) : (
                    <PotionGlyph color={potionColor} />
                  )}
                </div>
                <div className={`ic-preview-name${name.trim() ? '' : ' empty'}`}>
                  {name.trim() || t('ui.potion.unnamed')}
                </div>
                <div className="ic-preview-meta">
                  <span
                    className="ic-pill rarity"
                    style={{ color: rarityMeta.color, borderColor: rarityMeta.glow, background: rarityMeta.bg }}
                  >
                    {t(`ui.inventory.rarity.${rarity}` as MessageKey)}
                  </span>
                  <span className="ic-pill">
                    {kind === 'artifact'
                      ? artifactSlotLabel(artifactSlot)
                      : t(`ui.potion.cost.${potionCost}` as MessageKey)}
                  </span>
                </div>
                {previewTags.length > 0 && (
                  <div className="ic-tags">
                    {previewTags.map((tag) => (
                      <span className="ic-tag" key={tag}>
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="ic-divider" />

              <div className="ic-sub">{t('ui.constructor.summary')}</div>
              {kind === 'artifact' ? (
                hasArtifactPreview ? (
                  <ul className="ic-summary">
                    {artifactSlot === 'armor' && (
                      <li className="ic-summary-item" data-testid="artifact-preview-armor">
                        <span className="ic-bullet" />
                        <span>
                          {t(`ui.artifact.armorCategory.${artifactArmorCategory}` as MessageKey)} · AC{' '}
                          {artifactArmorBaseAc}
                          {artifactArmorCategory === 'medium'
                            ? ` · ${t('ui.artifact.armorDexMax')} ${artifactArmorDexMax}`
                            : ''}
                          {artifactArmorStealth ? ` · ${t('ui.artifact.armorStealth')}` : ''}
                        </span>
                      </li>
                    )}
                    {artifactSlot === 'shield' && (
                      <li className="ic-summary-item" data-testid="artifact-preview-armor">
                        <span className="ic-bullet" />
                        <span>{t('ui.artifact.desc.armor.shield', { bonus: artifactShieldBaseAc })}</span>
                      </li>
                    )}
                    {artifactWeaponKey && (
                      <li className="ic-summary-item" data-testid="artifact-preview-weapon">
                        <span className="ic-bullet" />
                        <span>
                          {weaponDisplayName(artifactWeaponKey, artifactWeaponKey)}
                          {artifactWeaponBonus > 0 ? ` +${artifactWeaponBonus}` : ''}
                          {artifactWeaponAttackAbility ? ` · ${abilityName(artifactWeaponAttackAbility)}` : ''}
                          {artifactWeaponMagic ? ` · ${t('ui.artifact.desc.weaponMagic')}` : ''}
                          {artifactWeaponThrownNormal > 0
                            ? ` · ${t('ui.artifact.desc.weaponThrown', {
                                normal: artifactWeaponThrownNormal,
                                long: artifactWeaponThrownLong,
                              })}`
                            : ''}
                          {artifactWeaponReturning && artifactWeaponThrownNormal > 0
                            ? ` · ${t('ui.artifact.desc.weaponReturning')}`
                            : ''}
                          {artifactWeaponCritThreshold < 20
                            ? ` · ${t('ui.artifact.desc.weaponCrit', { min: artifactWeaponCritThreshold })}`
                            : ''}
                        </span>
                      </li>
                    )}
                    {artifactLightBright > 0 && (
                      <li className="ic-summary-item" data-testid="artifact-preview-light">
                        <span className="ic-bullet" />
                        <span>
                          {t('ui.artifact.desc.light', { bright: artifactLightBright, dim: artifactLightDim })}
                          {artifactLightSunlight ? ` (${t('ui.artifact.lightSunlight')})` : ''}
                        </span>
                      </li>
                    )}
                    {artifactCharges > 0 && (
                      <li className="ic-summary-item" data-testid="artifact-preview-charges">
                        <span className="ic-bullet" />
                        <span>
                          {t('ui.artifact.charges')}: {artifactCharges} ·{' '}
                          {t(
                            artifactChargesReset === 'short'
                              ? 'ui.artifact.restOption.short'
                              : 'ui.artifact.restOption.long'
                          )}
                        </span>
                      </li>
                    )}
                    {artifactModifiers.map((mod, index) => (
                      <li className="ic-summary-item" key={index} data-testid="artifact-preview-modifier">
                        <span className="ic-bullet" />
                        <span>
                          {artifactTargetLabel(mod.target)}: {modeLabel(mod.mode)}
                          {hasValue(mod.mode) && mod.value.trim() ? ` ${mod.value.trim()}` : ''}
                        </span>
                      </li>
                    ))}
                    {artifactActions.map((action) => (
                      <li className="ic-summary-item" key={action.id} data-testid="artifact-preview-action">
                        <span className="ic-bullet" />
                        <span>
                          {action.name.trim() || t('ui.artifact.actionDefaultName')}:{' '}
                          {t(`ui.potion.cost.${action.cost}` as MessageKey)}
                        </span>
                      </li>
                    ))}
                    {artifactReactions.map((reaction) => (
                      <li className="ic-summary-item" key={reaction.id} data-testid="artifact-preview-reaction">
                        <span className="ic-bullet" />
                        <span>
                          {t('ui.artifact.reactions')}:{' '}
                          {reaction.name.trim() || t('ui.artifact.reactionDefaultName')}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="ic-summary-empty">{t('ui.constructor.emptySummary.artifact')}</p>
                )
              ) : hasPotionPreview ? (
                <ul className="ic-summary">
                  {potionHeal.trim() && (
                    <li className="ic-summary-item">
                      <span className="ic-bullet" />
                      <span>
                        {t('ui.potion.heal')}: {potionHeal.trim()}
                      </span>
                    </li>
                  )}
                  {potionComponents.map((component, index) => (
                    <li className="ic-summary-item" key={index} data-testid="potion-preview-component">
                      <span className="ic-bullet" />
                      <span>{t(componentTitle(component.kind))}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ic-summary-empty">{t('ui.constructor.emptySummary.potion')}</p>
              )}
              {description.trim() && <p className="ic-quote">{description.trim()}</p>}
            </section>

            <section className="ic-actions">
              {error && (
                <div className="ic-error" data-testid="item-error" role="alert">
                  <ConstructorIcon name="impact" size={15} />
                  <span>{errorText}</span>
                </div>
              )}
              <div className="ic-action-row">
                <button type="button" className="ic-btn ghost" onClick={onClose}>
                  {t('ui.common.cancel')}
                </button>
                <button type="button" className="ic-btn primary" data-testid="item-save" onClick={save}>
                  {t('ui.common.save')}
                </button>
              </div>
              <div className="ic-actions-note">{t('ui.constructor.visibilityNote')}</div>
            </section>
          </aside>
        </div>
      </div>
    </Modal>
  );
}
