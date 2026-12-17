import { useState } from 'react';
import type { AbilityKey, ConditionKey, ItemDef } from 'shared/domain';
import { POTION_SPELL_EFFECTS } from 'shared/rules';
import { t, type MessageKey } from '../i18n';
import { abilityName, conditionLabel, damageLabel, defenseLabel } from '../i18n/domain';
import { spellDisplayName } from '../i18n/names';
import { useSpells } from '../lib/useSpells';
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
  draftToItem,
  itemToDraft,
  validatePotionDraft,
  type PotionBreak,
  type PotionComponent,
  type PotionComponentKind,
  type PotionCost,
  type PotionDamageDefense,
  type PotionDraft,
  type PotionValidationError,
} from '../lib/potionConstructor';
import { useGameStore } from '../store/useGameStore';
import { CheckboxRow, Field } from './Field';
import Modal from './Modal';

interface Props {
  /** Существующее кастомное зелье (редактирование) или null — создание нового. */
  initial: ItemDef | null;
  onClose: () => void;
}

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
const MOD_TARGET_LABEL: Record<(typeof POTION_MODIFIER_TARGETS)[number], MessageKey> = {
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

function componentTitle(kind: PotionComponentKind): MessageKey {
  return `ui.potion.kind.${kind}` as MessageKey;
}

/** Конструктор кастомных зелий комнаты (только DM): комбинация эффектов + лечение. */
export default function PotionConstructorModal({ initial, onClose }: Props) {
  const importCustomItem = useGameStore((s) => s.importCustomItem);
  const spells = useSpells();
  const [draft, setDraft] = useState<PotionDraft>(() => (initial ? itemToDraft(initial) : blankPotionDraft()));
  const [error, setError] = useState<PotionValidationError | null>(null);

  const patch = (next: Partial<PotionDraft>) => setDraft((current) => ({ ...current, ...next }));
  const patchComponent = (index: number, next: Partial<PotionComponent>) =>
    setDraft((current) => ({
      ...current,
      components: current.components.map((component, i) =>
        i === index ? ({ ...component, ...next } as PotionComponent) : component
      ),
    }));
  const addComponent = (kind: PotionComponentKind) =>
    setDraft((current) => ({ ...current, components: [...current.components, blankComponent(kind)] }));
  const removeComponent = (index: number) =>
    setDraft((current) => ({ ...current, components: current.components.filter((_, i) => i !== index) }));

  const spellLabel = (key: string) => {
    const spell = spells?.find((entry) => entry.key === key);
    return spell ? spellDisplayName(spell) : spellDisplayName({ key, name: key });
  };

  const save = () => {
    const problem = validatePotionDraft(draft);
    if (problem) {
      setError(problem);
      return;
    }
    importCustomItem(JSON.stringify(draftToItem(draft)));
    onClose();
  };

  return (
    <Modal
      onClose={onClose}
      title={t('ui.potion.title')}
      className="spell-constructor potion-constructor"
      testId="potion-constructor"
    >
      <div className="constructor-grid">
        <div className="constructor-fields">
          <div className="field-row">
            <Field label={t('ui.potion.name')}>
              <input
                value={draft.name}
                maxLength={80}
                data-testid="potion-name"
                onChange={(e) => patch({ name: e.target.value })}
              />
            </Field>
            <Field label={t('ui.potion.rarity')}>
              <select value={draft.rarity} onChange={(e) => patch({ rarity: e.target.value as PotionDraft['rarity'] })}>
                {POTION_RARITIES.map((rarity) => (
                  <option key={rarity} value={rarity}>
                    {t(`ui.inventory.rarity.${rarity}` as MessageKey)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('ui.potion.color')}>
              <input type="color" value={draft.color} onChange={(e) => patch({ color: e.target.value })} />
            </Field>
            <Field label={t('ui.potion.cost')}>
              <select value={draft.cost} onChange={(e) => patch({ cost: e.target.value as PotionDraft['cost'] })}>
                {POTION_COSTS.map((cost) => (
                  <option key={cost} value={cost}>
                    {t(`ui.potion.cost.${cost}` as MessageKey)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="field-row">
            <Field label={t('ui.potion.durationMin')}>
              <input
                type="number"
                min={1}
                max={1440}
                value={draft.durationMin}
                data-testid="potion-duration"
                onChange={(e) =>
                  patch({ durationMin: Math.min(1440, Math.max(1, Math.round(Number(e.target.value) || 1))) })
                }
              />
            </Field>
            <Field label={t('ui.potion.heal')}>
              <input
                value={draft.heal}
                placeholder="2d4 + 2"
                data-testid="potion-heal"
                onChange={(e) => patch({ heal: e.target.value })}
              />
            </Field>
          </div>

          <div className="sheet-section-title">{t('ui.potion.components')}</div>
          {draft.components.map((component, index) => (
            <div className="potion-component" key={index} data-testid="potion-component" data-kind={component.kind}>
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
                        onChange={(e) => patchComponent(index, { value: Math.round(Number(e.target.value) || 1) })}
                      />
                    </Field>
                  </>
                )}
                {component.kind === 'tempHp' && (
                  <>
                    <Field label={t('ui.potion.amount')}>
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={component.amount}
                        onChange={(e) => patchComponent(index, { amount: Math.round(Number(e.target.value) || 1) })}
                      />
                    </Field>
                  </>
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
                            {t(MOD_TARGET_LABEL[target])}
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
                        onChange={(e) => patchComponent(index, { dc: Math.round(Number(e.target.value) || 1) })}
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
                        onChange={(e) => patchComponent(index, { charges: Math.round(Number(e.target.value) || 1) })}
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
                    {POTION_SPELL_EFFECTS.find((entry) => entry.key === component.spellKey)?.allowStripOnEnd && (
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
              {COMPONENT_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(componentTitle(kind))}
                </option>
              ))}
            </select>
          </div>

          <div className="sheet-section-title">{t('ui.potion.description')}</div>
          <textarea
            className="room-custom-json"
            data-testid="potion-description"
            maxLength={1000}
            value={draft.description}
            onChange={(e) => patch({ description: e.target.value })}
          />
        </div>

        <div className="constructor-aside">
          <div className="sheet-section-title">{t('ui.potion.preview')}</div>
          <div className="constructor-preview">
            <div>
              <div className="constructor-preview-name">{draft.name.trim() || t('ui.potion.unnamed')}</div>
              <div className="hint">
                {t(`ui.inventory.rarity.${draft.rarity}` as MessageKey)} · {t(`ui.potion.cost.${draft.cost}` as MessageKey)}
              </div>
            </div>
          </div>
          {error && (
            <div className="constructor-issues" data-testid="potion-error">
              {t(`ui.potion.error.${error}` as MessageKey)}
            </div>
          )}
          <div className="modal-actions">
            <button type="button" onClick={onClose}>
              {t('ui.common.cancel')}
            </button>
            <button type="button" className="primary" data-testid="potion-save" onClick={save}>
              {t('ui.common.save')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
