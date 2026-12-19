import { useState } from 'react';
import type { ItemDef } from 'shared/domain';
import { t, type MessageKey } from '../i18n';
import { abilityName, damageLabel, skillName } from '../i18n/domain';
import {
  ARTIFACT_ABILITIES,
  ARTIFACT_DAMAGE_TYPES,
  ARTIFACT_MODIFIER_TARGETS,
  ARTIFACT_RARITIES,
  ARTIFACT_SKILLS,
  ARTIFACT_SLOTS,
  artifactModesFor,
  blankArtifactDraft,
  blankArtifactModifier,
  draftToItem,
  itemToDraft,
  validateArtifactDraft,
  type ArtifactDraft,
  type ArtifactModifierDraft,
  type ArtifactValidationError,
} from '../lib/artifactConstructor';
import { useGameStore } from '../store/useGameStore';
import { Field } from './Field';
import ItemGlyph from './ItemGlyph';
import Modal from './Modal';

interface Props {
  /** Редактируемый предмет (null — создание нового). */
  initial: ItemDef | null;
  onClose: () => void;
}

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

const ERROR_KEYS: Record<ArtifactValidationError, MessageKey> = {
  name: 'ui.artifact.error.name',
  empty: 'ui.artifact.error.empty',
  modifier: 'ui.artifact.error.modifier',
};

function slotLabel(slot: string): MessageKey {
  if (slot === 'ring') return 'ui.inventory.filter.ring';
  if (slot === 'shield') return 'ui.hands.shield';
  return `ui.inventory.slot.${slot}` as MessageKey;
}

function hasValue(mode: ArtifactModifierDraft['mode']): boolean {
  return mode === 'add' || mode === 'multiply' || mode === 'set';
}

export default function ArtifactConstructorModal({ initial, onClose }: Props) {
  const importCustomItem = useGameStore((s) => s.importCustomItem);
  const [draft, setDraft] = useState<ArtifactDraft>(() => (initial ? itemToDraft(initial) : blankArtifactDraft()));
  const [error, setError] = useState<ArtifactValidationError | null>(null);

  const patch = (next: Partial<ArtifactDraft>) => setDraft((current) => ({ ...current, ...next }));
  const patchModifier = (index: number, next: Partial<ArtifactModifierDraft>) =>
    setDraft((current) => ({
      ...current,
      modifiers: current.modifiers.map((mod, i) => (i === index ? { ...mod, ...next } : mod)),
    }));
  const addModifier = () => setDraft((current) => ({ ...current, modifiers: [...current.modifiers, blankArtifactModifier()] }));
  const removeModifier = (index: number) =>
    setDraft((current) => ({ ...current, modifiers: current.modifiers.filter((_, i) => i !== index) }));

  const changeTarget = (index: number, target: ArtifactModifierDraft['target']) => {
    const modes = artifactModesFor(target);
    setDraft((current) => ({
      ...current,
      modifiers: current.modifiers.map((mod, i) => {
        if (i !== index) return mod;
        return { ...mod, target, mode: modes.includes(mod.mode) ? mod.mode : modes[0]! };
      }),
    }));
  };

  const save = () => {
    const problem = validateArtifactDraft(draft);
    if (problem) {
      setError(problem);
      return;
    }
    importCustomItem(JSON.stringify(draftToItem(draft)));
    onClose();
  };

  const previewDef: Pick<ItemDef, 'slot' | 'rarity'> = { slot: draft.slot, rarity: draft.rarity };

  return (
    <Modal
      onClose={onClose}
      title={t('ui.artifact.title')}
      className="spell-constructor artifact-constructor"
      testId="artifact-constructor"
    >
      <div className="constructor-grid">
        <div className="constructor-fields">
          <div className="field-row">
            <Field label={t('ui.potion.name')}>
              <input
                value={draft.name}
                maxLength={80}
                data-testid="artifact-name"
                onChange={(e) => patch({ name: e.target.value })}
              />
            </Field>
            <Field label={t('ui.potion.rarity')}>
              <select
                data-testid="artifact-rarity"
                value={draft.rarity}
                onChange={(e) => patch({ rarity: e.target.value as ArtifactDraft['rarity'] })}
              >
                {ARTIFACT_RARITIES.map((rarity) => (
                  <option key={rarity} value={rarity}>
                    {t(`ui.inventory.rarity.${rarity}` as MessageKey)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('ui.artifact.slot')}>
              <select
                data-testid="artifact-slot"
                value={draft.slot}
                onChange={(e) => patch({ slot: e.target.value as ArtifactDraft['slot'] })}
              >
                {ARTIFACT_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {t(slotLabel(slot))}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label={t('ui.potion.description')}>
            <textarea
              rows={3}
              maxLength={1000}
              value={draft.description}
              data-testid="artifact-description"
              onChange={(e) => patch({ description: e.target.value })}
            />
          </Field>

          <div className="sheet-section-title">{t('ui.artifact.modifiers')}</div>
          {draft.modifiers.map((mod, index) => (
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
                        {t(`ui.potion.modTarget.${target}` as MessageKey)}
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
                {hasValue(mod.mode) && (
                  <Field label={t('ui.potion.value')}>
                    <input
                      value={mod.value}
                      placeholder={t('ui.artifact.valuePlaceholder')}
                      data-testid="artifact-value"
                      aria-label={t('ui.potion.value')}
                      onChange={(e) => patchModifier(index, { value: e.target.value })}
                    />
                  </Field>
                )}
              </div>

              {mod.target === 'save' && (
                <div className="field-row">
                  <Field label={t('ui.artifact.saveAbility')}>
                    <select
                      data-testid="artifact-save-ability"
                      aria-label={t('ui.artifact.saveAbility')}
                      value={mod.saveAbility}
                      onChange={(e) =>
                        patchModifier(index, { saveAbility: e.target.value as ArtifactModifierDraft['saveAbility'] })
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
                        patchModifier(index, { attackKind: e.target.value as ArtifactModifierDraft['attackKind'] })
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
                        patchModifier(index, { attackRange: e.target.value as ArtifactModifierDraft['attackRange'] })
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

              {mod.target === 'damage' &&
                (mod.mode === 'resistance' || mod.mode === 'immunity' || mod.mode === 'vulnerability') && (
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
            </div>
          ))}
          <button type="button" data-testid="artifact-add-modifier" onClick={addModifier}>
            {t('ui.artifact.addModifier')}
          </button>
        </div>

        <div className="constructor-aside">
          <div className="sheet-section-title">{t('ui.potion.preview')}</div>
          <div className="constructor-preview artifact-preview">
            <div className="artifact-preview-glyph">
              <ItemGlyph def={previewDef} />
            </div>
            <div>
              <div className="constructor-preview-name">
                {draft.name.trim() || t('ui.potion.unnamed')}
              </div>
              <div className="hint">
                {t(`ui.inventory.rarity.${draft.rarity}` as MessageKey)} · {t(slotLabel(draft.slot))}
              </div>
            </div>
          </div>
          <ul className="artifact-preview-list">
            {draft.modifiers.map((mod, index) => (
              <li key={index} data-testid="artifact-preview-modifier">
                {t(`ui.potion.modTarget.${mod.target}` as MessageKey)}:{' '}
                {t(MODE_KEYS[mod.mode] ?? 'ui.constructor.mmode.add')}
                {hasValue(mod.mode) && mod.value.trim() ? ` ${mod.value.trim()}` : ''}
              </li>
            ))}
          </ul>
          {error && (
            <div className="constructor-issues" data-testid="artifact-error">
              {t(ERROR_KEYS[error])}
            </div>
          )}
          <div className="modal-actions">
            <button type="button" onClick={onClose}>
              {t('ui.common.cancel')}
            </button>
            <button type="button" className="primary" data-testid="artifact-save" onClick={save}>
              {t('ui.common.save')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
