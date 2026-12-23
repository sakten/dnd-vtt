import { useState } from 'react';
import type { AbilityKey, ConditionKey, ItemDef, ItemRarity } from 'shared/domain';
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
import Modal from './Modal';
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
        return;
      }
      importCustomItem(JSON.stringify(artifactDraftToItem(draft)));
    } else {
      const draft = potionDraft();
      const problem = validatePotionDraft(draft);
      if (problem) {
        setError({ kind: 'potion', code: problem });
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

  return (
    <Modal
      onClose={onClose}
      title={t(kind === 'potion' ? 'ui.potion.title' : 'ui.artifact.title')}
      className="spell-constructor item-constructor"
      testId="item-constructor"
    >
      <div className="constructor-grid">
        <div className="constructor-fields">
          <div className="field-row">
            <Field label={t('ui.item.kind')}>
              <select
                data-testid="item-kind"
                value={kind}
                disabled={!!initial}
                onChange={(e) => changeKind(e.target.value as ItemKind)}
              >
                <option value="artifact">{t('ui.item.kind.artifact')}</option>
                <option value="potion">{t('ui.item.kind.potion')}</option>
              </select>
            </Field>
            <Field label={t('ui.potion.name')}>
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
                {(kind === 'potion' ? POTION_RARITIES : ARTIFACT_RARITIES).map((entry) => (
                  <option key={entry} value={entry}>
                    {t(`ui.inventory.rarity.${entry}` as MessageKey)}
                  </option>
                ))}
              </select>
            </Field>
            {kind === 'artifact' ? (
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
            ) : (
              <>
                <Field label={t('ui.potion.color')}>
                  <input
                    type="color"
                    data-testid="potion-color"
                    value={potionColor}
                    onChange={(e) => setPotionColor(e.target.value)}
                  />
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
              </>
            )}
          </div>

          {kind === 'artifact' && artifactSlot === 'armor' && (
            <>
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
            </>
          )}
          {kind === 'artifact' && artifactSlot === 'shield' && (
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
          )}

          {kind === 'artifact' && (
            <>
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
            </>
          )}

          {kind === 'artifact' && (
            <>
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
            </>
          )}

          {kind === 'artifact' && (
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
          )}

          {kind === 'potion' && (
            <>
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

              <div className="sheet-section-title">{t('ui.potion.components')}</div>
              {potionComponents.map((component, index) => (
                <div
                  className="potion-component"
                  key={index}
                  data-testid="potion-component"
                  data-kind={component.kind}
                >
                  <div className="potion-component-head">
                    <span className="sheet-section-title">{t(componentTitle(component.kind))}</span>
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
              <div className="field-row">
                <select
                  value=""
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
            </>
          )}

          {kind === 'artifact' && (
            <>
              <div className="sheet-section-title">{t('ui.artifact.modifiers')}</div>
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
              <button type="button" data-testid="artifact-add-modifier" onClick={addModifier}>
                {t('ui.artifact.addModifier')}
              </button>

              <div className="sheet-section-title">{t('ui.artifact.onHit')}</div>
              {!artifactWeaponKey && <div className="hint">{t('ui.artifact.onHitWeaponOnly')}</div>}
              {artifactOnHit.map((rider, index) => (
                <div className="weapon-block" data-testid="artifact-onhit" key={rider.id}>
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
                  <div className="sheet-section-title">{t('ui.artifact.onHitCondition')}</div>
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
                    <Field label={t('ui.artifact.onHitPush')}>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        value={rider.pushFeet}
                        data-testid="artifact-onhit-push"
                        onChange={(e) =>
                          patchOnHit(index, {
                            pushFeet: Math.min(120, Math.max(0, Math.round(Number(e.target.value) || 0))),
                          })
                        }
                      />
                    </Field>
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
                data-testid="artifact-add-onhit"
                disabled={!artifactWeaponKey || artifactOnHit.length >= MAX_ARTIFACT_ONHIT}
                onClick={addOnHit}
              >
                {t('ui.artifact.onHitAdd')}
              </button>

              <div className="sheet-section-title">{t('ui.artifact.activeActions')}</div>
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
                data-testid="artifact-add-action"
                disabled={artifactActions.length >= MAX_ARTIFACT_ACTIONS}
                onClick={addAction}
              >
                {t('ui.artifact.addAction')}
              </button>

              <div className="sheet-section-title">{t('ui.artifact.reactions')}</div>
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
                data-testid="artifact-add-reaction"
                disabled={artifactReactions.length >= MAX_ARTIFACT_REACTIONS}
                onClick={addReaction}
              >
                {t('ui.artifact.addReaction')}
              </button>
            </>
          )}

          <Field label={t('ui.potion.description')}>
            <textarea
              className="room-custom-json"
              rows={3}
              maxLength={1000}
              data-testid="item-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
        </div>

        <div className="constructor-aside">
          <div className="sheet-section-title">{t('ui.potion.preview')}</div>
          <div className="constructor-preview artifact-preview">
            <div className="artifact-preview-glyph">
              {kind === 'artifact' && artifactWeaponKey ? (
                <img
                  className="artifact-preview-icon"
                  src={weaponArtUrl(artifactWeaponKey, artifactWeaponIcon)}
                  alt=""
                />
              ) : kind === 'artifact' ? (
                <ItemGlyph def={{ slot: artifactSlot, rarity }} />
              ) : (
                <PotionGlyph className="artifact-preview-potion" color={potionColor} />
              )}
            </div>
            <div>
              <div className="constructor-preview-name">{name.trim() || t('ui.potion.unnamed')}</div>
              <div className="hint">
                {t(`ui.inventory.rarity.${rarity}` as MessageKey)} ·{' '}
                {kind === 'artifact'
                  ? artifactSlotLabel(artifactSlot)
                  : t(`ui.potion.cost.${potionCost}` as MessageKey)}
              </div>
            </div>
          </div>
          {kind === 'artifact' ? (
            <ul className="artifact-preview-list">
              {artifactSlot === 'armor' && (
                <li data-testid="artifact-preview-armor">
                  {t(`ui.artifact.armorCategory.${artifactArmorCategory}` as MessageKey)} · AC {artifactArmorBaseAc}
                  {artifactArmorCategory === 'medium'
                    ? ` · ${t('ui.artifact.armorDexMax')} ${artifactArmorDexMax}`
                    : ''}
                  {artifactArmorStealth ? ` · ${t('ui.artifact.armorStealth')}` : ''}
                </li>
              )}
              {artifactSlot === 'shield' && (
                <li data-testid="artifact-preview-armor">
                  {t('ui.artifact.desc.armor.shield', { bonus: artifactShieldBaseAc })}
                </li>
              )}
              {artifactWeaponKey && (
                <li data-testid="artifact-preview-weapon">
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
                </li>
              )}
              {artifactLightBright > 0 && (
                <li data-testid="artifact-preview-light">
                  {t('ui.artifact.desc.light', { bright: artifactLightBright, dim: artifactLightDim })}
                  {artifactLightSunlight ? ` (${t('ui.artifact.lightSunlight')})` : ''}
                </li>
              )}
              {artifactCharges > 0 && (
                <li data-testid="artifact-preview-charges">
                  {t('ui.artifact.charges')}: {artifactCharges} ·{' '}
                  {t(
                    artifactChargesReset === 'short'
                      ? 'ui.artifact.restOption.short'
                      : 'ui.artifact.restOption.long'
                  )}
                </li>
              )}
              {artifactModifiers.map((mod, index) => (
                <li key={index} data-testid="artifact-preview-modifier">
                  {artifactTargetLabel(mod.target)}:{' '}
                  {t(MODE_KEYS[mod.mode] ?? 'ui.constructor.mmode.add')}
                  {hasValue(mod.mode) && mod.value.trim() ? ` ${mod.value.trim()}` : ''}
                </li>
              ))}
              {artifactActions.map((action) => (
                <li key={action.id} data-testid="artifact-preview-action">
                  {action.name.trim() || t('ui.artifact.actionDefaultName')}:{' '}
                  {t(`ui.potion.cost.${action.cost}` as MessageKey)}
                </li>
              ))}
              {artifactReactions.map((reaction) => (
                <li key={reaction.id} data-testid="artifact-preview-reaction">
                  {t('ui.artifact.reactions')}: {reaction.name.trim() || t('ui.artifact.reactionDefaultName')}
                </li>
              ))}
            </ul>
          ) : (
            <ul className="artifact-preview-list">
              {potionComponents.map((component, index) => (
                <li key={index} data-testid="potion-preview-component">
                  {t(componentTitle(component.kind))}
                </li>
              ))}
            </ul>
          )}
          {error && (
            <div className="constructor-issues" data-testid="item-error">
              {errorText}
            </div>
          )}
          <div className="modal-actions">
            <button type="button" onClick={onClose}>
              {t('ui.common.cancel')}
            </button>
            <button type="button" className="primary" data-testid="item-save" onClick={save}>
              {t('ui.common.save')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
