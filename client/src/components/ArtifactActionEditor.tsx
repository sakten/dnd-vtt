import { useMemo } from 'react';
import type { ConditionKey, Spell } from 'shared/domain';
import { t, type MessageKey } from '../i18n';
import { abilityName, conditionLabel, damageLabel } from '../i18n/domain';
import { spellDisplayName } from '../i18n/names';
import {
  ARTIFACT_ACTION_COSTS,
  ARTIFACT_ACTION_KINDS,
  ARTIFACT_ACTION_USAGES,
  ARTIFACT_AREA_SHAPES,
  ARTIFACT_CONDITIONS,
  ARTIFACT_DAMAGE_TYPES,
  ARTIFACT_TARGET_MODES,
  type ArtifactActionDraft,
  type ArtifactActionKind,
  type ArtifactAreaShape,
  type ArtifactTargetMode,
} from '../lib/artifactConstructor';
import { EFFECT_DURATION_OPTIONS } from '../lib/effectDurations';
import { POTION_ABILITIES } from '../lib/potionConstructor';
import { CheckboxRow, Field } from './Field';

interface Props {
  action: ArtifactActionDraft;
  index: number;
  chargesMax: number;
  spells: Spell[] | null;
  onChange: (next: Partial<ArtifactActionDraft>) => void;
  onRemove: () => void;
}

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const value = Math.round(Number(raw));
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** Редактор активного действия кастомного предмета: заклинание или спасбросок/урон. */
export default function ArtifactActionEditor({ action, index, chargesMax, spells, onChange, onRemove }: Props) {
  const spellOptions = useMemo(
    () =>
      (spells ?? [])
        .slice()
        .sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || a.name.localeCompare(b.name)),
    [spells]
  );

  const changeKind = (kind: ArtifactActionKind) => {
    const patch: Partial<ArtifactActionDraft> = { kind };
    if (kind === 'spell') {
      if (!action.spellKey.trim()) patch.spellKey = spellOptions[0]?.key ?? '';
      patch.dc = '';
    } else if (!action.dc.trim()) {
      patch.dc = '13';
    }
    onChange(patch);
  };

  const showRange = action.targetMode === 'creature' || action.areaShape === 'sphere';
  const currentSpell = action.spellKey.trim();
  const fallbackSpellName = currentSpell.split(':').pop() ?? currentSpell;
  const missingSpell = !!currentSpell && !spellOptions.some((spell) => spell.key === currentSpell);

  return (
    <div className="potion-component artifact-action" data-testid="artifact-action">
      <div className="potion-component-head">
        <span className="sheet-section-title">{t('ui.artifact.actionTitle', { n: index + 1 })}</span>
        <button type="button" data-testid="artifact-remove-action" onClick={onRemove}>
          {t('ui.artifact.removeAction')}
        </button>
      </div>

      <div className="field-row">
        <Field label={t('ui.potion.actionName')}>
          <input
            value={action.name}
            maxLength={40}
            data-testid="artifact-action-name"
            aria-label={t('ui.potion.actionName')}
            onChange={(e) => onChange({ name: e.target.value })}
          />
        </Field>
        <Field label={t('ui.potion.cost')}>
          <select
            data-testid="artifact-action-cost"
            aria-label={t('ui.potion.cost')}
            value={action.cost}
            onChange={(e) => onChange({ cost: e.target.value as ArtifactActionDraft['cost'] })}
          >
            {ARTIFACT_ACTION_COSTS.map((cost) => (
              <option key={cost} value={cost}>
                {t(`ui.potion.cost.${cost}` as MessageKey)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('ui.artifact.actionKind')}>
          <select
            data-testid="artifact-action-kind"
            aria-label={t('ui.artifact.actionKind')}
            value={action.kind}
            onChange={(e) => changeKind(e.target.value as ArtifactActionKind)}
          >
            {ARTIFACT_ACTION_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(`ui.artifact.actionKind.${kind}` as MessageKey)}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="field-row">
        <Field label={t('ui.artifact.actionUsage')}>
          <select
            data-testid="artifact-action-usage"
            aria-label={t('ui.artifact.actionUsage')}
            value={action.usage}
            onChange={(e) => onChange({ usage: e.target.value as ArtifactActionDraft['usage'] })}
          >
            {ARTIFACT_ACTION_USAGES.map((usage) => (
              <option key={usage} value={usage}>
                {t(`ui.artifact.usage.${usage}` as MessageKey)}
              </option>
            ))}
          </select>
        </Field>
        {action.usage === 'charges' && (
          <Field label={t('ui.artifact.chargesCost')}>
            <input
              type="number"
              min={1}
              max={Math.max(1, chargesMax)}
              value={action.chargesCost}
              data-testid="artifact-action-charges"
              aria-label={t('ui.artifact.chargesCost')}
              onChange={(e) =>
                onChange({ chargesCost: clampInt(e.target.value, 1, Math.max(1, chargesMax || 20), 1) })
              }
            />
          </Field>
        )}
        {action.usage === 'use' && (
          <>
            <Field label={t('ui.artifact.useMax')}>
              <input
                type="number"
                min={1}
                max={20}
                value={action.useMax}
                data-testid="artifact-action-use-max"
                aria-label={t('ui.artifact.useMax')}
                onChange={(e) => onChange({ useMax: clampInt(e.target.value, 1, 20, 1) })}
              />
            </Field>
            <Field label={t('ui.artifact.useReset')}>
              <select
                data-testid="artifact-action-use-reset"
                aria-label={t('ui.artifact.useReset')}
                value={action.useReset}
                onChange={(e) => onChange({ useReset: e.target.value as ArtifactActionDraft['useReset'] })}
              >
                <option value="long">{t('ui.artifact.restOption.long')}</option>
                <option value="short">{t('ui.artifact.restOption.short')}</option>
              </select>
            </Field>
          </>
        )}
      </div>

      {action.kind === 'spell' ? (
        <div className="field-row">
          <Field label={t('ui.artifact.actionSpell')}>
            <select
              data-testid="artifact-action-spell"
              aria-label={t('ui.artifact.actionSpell')}
              value={action.spellKey}
              onChange={(e) => onChange({ spellKey: e.target.value })}
            >
              <option value="">—</option>
              {missingSpell && (
                <option value={currentSpell}>
                  {spellDisplayName({ key: currentSpell, name: fallbackSpellName })}
                </option>
              )}
              {spellOptions.map((spell) => (
                <option key={spell.key} value={spell.key}>
                  {spellDisplayName(spell)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('ui.artifact.dc')}>
            <input
              type="number"
              min={1}
              max={30}
              value={action.dc}
              placeholder={t('ui.artifact.dcPlaceholder')}
              data-testid="artifact-action-dc"
              aria-label={t('ui.artifact.dc')}
              onChange={(e) => onChange({ dc: e.target.value })}
            />
          </Field>
        </div>
      ) : (
        <>
          <div className="field-row">
            <Field label={t('ui.potion.save')}>
              <select
                data-testid="artifact-action-save"
                aria-label={t('ui.potion.save')}
                value={action.saveAbility}
                onChange={(e) =>
                  onChange({ saveAbility: e.target.value as ArtifactActionDraft['saveAbility'] })
                }
              >
                {POTION_ABILITIES.map((ability) => (
                  <option key={ability} value={ability}>
                    {abilityName(ability)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('ui.artifact.dc')}>
              <input
                type="number"
                min={1}
                max={30}
                value={action.dc}
                data-testid="artifact-action-dc"
                aria-label={t('ui.artifact.dc')}
                onChange={(e) => onChange({ dc: e.target.value })}
              />
            </Field>
            {showRange && (
              <Field label={t('ui.potion.rangeFeet')}>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={action.rangeFeet}
                  data-testid="artifact-action-range"
                  aria-label={t('ui.potion.rangeFeet')}
                  onChange={(e) => onChange({ rangeFeet: clampInt(e.target.value, 5, 300, 30) })}
                />
              </Field>
            )}
          </div>

          <div className="field-row">
            <Field label={t('ui.artifact.targetMode')}>
              <select
                data-testid="artifact-action-target-mode"
                aria-label={t('ui.artifact.targetMode')}
                value={action.targetMode}
                onChange={(e) => onChange({ targetMode: e.target.value as ArtifactTargetMode })}
              >
                {ARTIFACT_TARGET_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {t(`ui.artifact.targetMode.${mode}` as MessageKey)}
                  </option>
                ))}
              </select>
            </Field>
            {action.targetMode === 'area' && (
              <>
                <Field label={t('ui.artifact.areaShape')}>
                  <select
                    data-testid="artifact-action-area-shape"
                    aria-label={t('ui.artifact.areaShape')}
                    value={action.areaShape}
                    onChange={(e) => onChange({ areaShape: e.target.value as ArtifactAreaShape })}
                  >
                    {ARTIFACT_AREA_SHAPES.map((shape) => (
                      <option key={shape} value={shape}>
                        {t(`ui.artifact.areaShape.${shape}` as MessageKey)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('ui.artifact.areaSize')}>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={action.areaSize}
                    data-testid="artifact-action-area-size"
                    aria-label={t('ui.artifact.areaSize')}
                    onChange={(e) => onChange({ areaSize: clampInt(e.target.value, 5, 300, 20) })}
                  />
                </Field>
                {action.areaShape === 'line' && (
                  <Field label={t('ui.artifact.areaWidth')}>
                    <input
                      type="number"
                      min={5}
                      max={60}
                      value={action.areaWidth}
                      data-testid="artifact-action-area-width"
                      aria-label={t('ui.artifact.areaWidth')}
                      onChange={(e) => onChange({ areaWidth: clampInt(e.target.value, 5, 60, 5) })}
                    />
                  </Field>
                )}
              </>
            )}
          </div>

          <div className="field-row">
            <Field label={t('ui.potion.dice')}>
              <input
                value={action.dice}
                placeholder="4d6"
                data-testid="artifact-action-dice"
                aria-label={t('ui.potion.dice')}
                onChange={(e) => onChange({ dice: e.target.value })}
              />
            </Field>
            <Field label={t('ui.potion.damageType')}>
              <select
                data-testid="artifact-action-damage-type"
                aria-label={t('ui.potion.damageType')}
                value={action.damageType}
                onChange={(e) => onChange({ damageType: e.target.value })}
              >
                {ARTIFACT_DAMAGE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {damageLabel(type)}
                  </option>
                ))}
              </select>
            </Field>
            <CheckboxRow
              className="inline"
              checked={action.half}
              onChange={(half) => onChange({ half })}
            >
              {t('ui.potion.halfOnSave')}
            </CheckboxRow>
          </div>

          <div className="field-row">
            <Field label={t('ui.artifact.saveConditions')}>
              <div className="reaction-conditions">
                {action.saveConditions.map((condition) => (
                  <span key={condition} className="reaction-condition-chip">
                    {conditionLabel(condition)}
                    <button
                      type="button"
                      data-testid="artifact-action-condition-remove"
                      aria-label={`${t('ui.common.delete')} ${conditionLabel(condition)}`}
                      onClick={() =>
                        onChange({ saveConditions: action.saveConditions.filter((entry) => entry !== condition) })
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
                <select
                  data-testid="artifact-action-condition-add"
                  aria-label={t('ui.artifact.saveConditionAdd')}
                  value=""
                  onChange={(e) => {
                    const condition = e.target.value as ConditionKey;
                    if (condition && !action.saveConditions.includes(condition)) {
                      onChange({ saveConditions: [...action.saveConditions, condition] });
                    }
                    e.target.value = '';
                  }}
                >
                  <option value="">{t('ui.artifact.saveConditionAdd')}</option>
                  {ARTIFACT_CONDITIONS.filter((condition) => !action.saveConditions.includes(condition)).map(
                    (condition) => (
                      <option key={condition} value={condition}>
                        {conditionLabel(condition)}
                      </option>
                    )
                  )}
                </select>
              </div>
            </Field>
          </div>
          {action.saveConditions.length > 0 && (
            <div className="field-row">
              <Field label={t('ui.artifact.saveConditionDuration')}>
                <select
                  data-testid="artifact-action-condition-duration"
                  aria-label={t('ui.artifact.saveConditionDuration')}
                  value={action.saveConditionDurationKey}
                  onChange={(e) => onChange({ saveConditionDurationKey: e.target.value })}
                >
                  {EFFECT_DURATION_OPTIONS.map((option) => (
                    <option key={option.key} value={option.key}>
                      {t(option.label)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}
        </>
      )}
    </div>
  );
}
