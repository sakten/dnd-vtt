import type { ConditionKey, ModifierMode, ModifierTarget } from 'shared/domain';
import { t, type MessageKey } from '../i18n';
import { abilityName, conditionLabel, damageLabel } from '../i18n/domain';
import {
  ARTIFACT_ABSORB_MODES,
  ARTIFACT_ABILITIES,
  ARTIFACT_CONDITIONS,
  ARTIFACT_DAMAGE_TYPES,
  ARTIFACT_REACTION_EFFECTS_BY_HOOK,
  ARTIFACT_REACTION_HOOKS,
  ARTIFACT_REACTION_MODIFIER_TARGETS,
  ARTIFACT_REACTION_MOVE_KINDS,
  ARTIFACT_RESTORE_RESOURCES,
  canAttackOnlyAcReaction,
  reactionModifierModes,
  type ArtifactReactionDraft,
  type ArtifactReactionHookKind,
} from '../lib/artifactConstructor';
import { EFFECT_DURATION_OPTIONS } from '../lib/effectDurations';
import { CheckboxRow, Field } from './Field';

interface Props {
  reaction: ArtifactReactionDraft;
  index: number;
  chargesMax: number;
  availableUses: { id: string; name: string }[];
  /** Библиотека токенов комнаты для призыва существ (выбор из меню токенов, не бестиария). */
  library?: { id: string; name: string; isPlayerToken?: boolean }[];
  onChange: (next: Partial<ArtifactReactionDraft>) => void;
  onRemove: () => void;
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

const MOD_TARGET_LABEL: Record<ModifierTarget, MessageKey> = {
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

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const value = Math.round(Number(raw));
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** Редактор реакции кастомного предмета: хук + эффект + стоимость. */
export default function ArtifactReactionEditor({
  reaction,
  index,
  chargesMax,
  availableUses,
  library = [],
  onChange,
  onRemove,
}: Props) {
  const allowedEffects = ARTIFACT_REACTION_EFFECTS_BY_HOOK[reaction.hook];
  const moveKinds = ARTIFACT_REACTION_MOVE_KINDS.filter(
    (move) => !(reaction.hook === 'hitWithAttack' && move === 'pull')
  );
  const pullToBearer = reaction.hook === 'enemyLeavesReach' && reaction.moveKind === 'pull';
  const effectLabel = (effectKind: ArtifactReactionDraft['effectKind']) => {
    if (effectKind === 'tempHp' && (reaction.hook === 'critDealt' || reaction.hook === 'enemyDied')) {
      return t('ui.artifact.reactionEffect.tempHpSelf');
    }
    if (effectKind === 'heal' && reaction.hook === 'allyDowned') {
      return t('ui.artifact.reactionEffect.healAlly');
    }
    if (effectKind === 'attackResponse' && reaction.hook === 'enemySpellCast') {
      return t('ui.artifact.reactionEffect.spellResponse');
    }
    if (effectKind === 'counterAttack' && reaction.hook === 'enemyLeavesReach') {
      return t('ui.artifact.reactionEffect.opportunityAttack');
    }
    return t(`ui.artifact.reactionEffect.${effectKind}` as MessageKey);
  };

  const changeReaction = (patch: Partial<ArtifactReactionDraft>) => {
    const next = { ...reaction, ...patch };
    if (next.durationKey === 'attack' && !canAttackOnlyAcReaction(next)) {
      onChange({ ...patch, durationKey: 'round1' });
      return;
    }
    onChange(patch);
  };

  const changeHook = (hook: ArtifactReactionHookKind) => {
    const nextAllowed = ARTIFACT_REACTION_EFFECTS_BY_HOOK[hook];
    changeReaction({
      hook,
      ...(nextAllowed.includes(reaction.effectKind) ? {} : { effectKind: nextAllowed[0]! }),
    });
  };

  const changeEffect = (effectKind: ArtifactReactionDraft['effectKind']) => {
    const next: Partial<ArtifactReactionDraft> = { effectKind };
    if (effectKind === 'restoreResource') {
      if (chargesMax <= 0 && availableUses[0]) {
        next.restoreResource = 'use';
        if (!reaction.restoreUse) next.restoreUse = availableUses[0].id;
      } else if (reaction.restoreResource === 'use' && !reaction.restoreUse && availableUses[0]) {
        next.restoreUse = availableUses[0].id;
      }
    }
    changeReaction(next);
  };

  const addCondition = (condition: string) => {
    if (!condition || reaction.conditions.includes(condition as ConditionKey)) return;
    changeReaction({ conditions: [...reaction.conditions, condition as ConditionKey] });
  };

  const patchModifier = (modIndex: number, next: Partial<ArtifactReactionDraft['modifiers'][number]>) => {
    changeReaction({
      modifiers: reaction.modifiers.map((mod, i) => (i === modIndex ? { ...mod, ...next } : mod)),
    });
  };

  const addModifier = () => {
    changeReaction({
      modifiers: [...reaction.modifiers, { target: 'ac', mode: 'add', value: '1' }],
    });
  };

  const removeModifier = (modIndex: number) => {
    changeReaction({ modifiers: reaction.modifiers.filter((_, i) => i !== modIndex) });
  };

  const conditionsEditor = (
    <div className="field-row">
      <Field label={t('ui.artifact.reactionConditions')}>
        <div className="reaction-conditions">
          {reaction.conditions.map((condition) => (
            <span key={condition} className="reaction-condition-chip">
              {conditionLabel(condition)}
              <button
                type="button"
                data-testid="artifact-reaction-condition-remove"
                aria-label={`${t('ui.common.delete')} ${conditionLabel(condition)}`}
                onClick={() => changeReaction({ conditions: reaction.conditions.filter((entry) => entry !== condition) })}
              >
                ×
              </button>
            </span>
          ))}
          <select
            data-testid="artifact-reaction-condition-add"
            aria-label={t('ui.artifact.reactionAddCondition')}
            value=""
            onChange={(e) => {
              addCondition(e.target.value);
              e.target.value = '';
            }}
          >
            <option value="">{t('ui.artifact.reactionAddCondition')}</option>
            {ARTIFACT_CONDITIONS.filter((condition) => !reaction.conditions.includes(condition)).map(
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
  );

  const modifiersEditor = (
    <div className="field-row">
      <Field label={t('ui.artifact.reactionModifiers')}>
        <div className="reaction-modifiers">
          {reaction.modifiers.map((mod, modIndex) => (
            <div className="field-row" key={modIndex} data-testid="artifact-reaction-modifier">
              <select
                data-testid="artifact-reaction-mod-target"
                aria-label={t('ui.artifact.target')}
                value={mod.target}
                onChange={(e) => {
                  const target = e.target.value as ModifierTarget;
                  const modes = reactionModifierModes(target);
                  patchModifier(modIndex, {
                    target,
                    mode: modes.includes(mod.mode) ? mod.mode : modes[0]!,
                  });
                }}
              >
                {ARTIFACT_REACTION_MODIFIER_TARGETS.map((target) => (
                  <option key={target} value={target}>
                    {t(MOD_TARGET_LABEL[target])}
                  </option>
                ))}
              </select>
              <select
                data-testid="artifact-reaction-mod-mode"
                aria-label={t('ui.artifact.mode')}
                value={mod.mode}
                onChange={(e) => patchModifier(modIndex, { mode: e.target.value as ModifierMode })}
              >
                {reactionModifierModes(mod.target).map((mode) => (
                  <option key={mode} value={mode}>
                    {t(MODE_KEYS[mode] ?? 'ui.constructor.mmode.add')}
                  </option>
                ))}
              </select>
              <input
                value={mod.value}
                placeholder={t('ui.artifact.valuePlaceholder')}
                data-testid="artifact-reaction-mod-value"
                aria-label={t('ui.potion.value')}
                onChange={(e) => patchModifier(modIndex, { value: e.target.value })}
              />
              <button
                type="button"
                data-testid="artifact-reaction-mod-remove"
                onClick={() => removeModifier(modIndex)}
              >
                {t('ui.artifact.removeModifier')}
              </button>
            </div>
          ))}
          <button type="button" data-testid="artifact-reaction-add-modifier" onClick={addModifier}>
            {t('ui.artifact.reactionAddModifier')}
          </button>
        </div>
      </Field>
    </div>
  );

  const attackOnlyAllowed = canAttackOnlyAcReaction(reaction);
  const durationOptions = [
    ...(attackOnlyAllowed
      ? [{ key: 'attack', label: 'ui.artifact.reactionDurationAttack' as MessageKey }]
      : []),
    ...EFFECT_DURATION_OPTIONS,
  ];
  const durationEditor = (
    <div className="field-row">
      <Field label={t('ui.artifact.reactionDuration')}>
        <select
          data-testid="artifact-reaction-duration"
          aria-label={t('ui.artifact.reactionDuration')}
          value={reaction.durationKey}
          onChange={(e) => onChange({ durationKey: e.target.value })}
        >
          {durationOptions.map((option) => (
            <option key={option.key} value={option.key}>
              {t(option.label)}
            </option>
          ))}
        </select>
      </Field>
    </div>
  );

  return (
    <div className="potion-component artifact-reaction" data-testid="artifact-reaction">
      <div className="potion-component-head">
        <span className="sheet-section-title">{t('ui.artifact.reactionTitle', { n: index + 1 })}</span>
        <button type="button" data-testid="artifact-remove-reaction" onClick={onRemove}>
          {t('ui.artifact.removeReaction')}
        </button>
      </div>

      <div className="field-row">
        <Field label={t('ui.artifact.reactionName')}>
          <input
            value={reaction.name}
            maxLength={40}
            data-testid="artifact-reaction-name"
            aria-label={t('ui.artifact.reactionName')}
            onChange={(e) => onChange({ name: e.target.value })}
          />
        </Field>
        <Field label={t('ui.artifact.reactionHook')}>
          <select
            data-testid="artifact-reaction-hook"
            aria-label={t('ui.artifact.reactionHook')}
            value={reaction.hook}
            onChange={(e) => changeHook(e.target.value as ArtifactReactionHookKind)}
          >
            {ARTIFACT_REACTION_HOOKS.map((hook) => (
              <option key={hook} value={hook}>
                {t(`ui.artifact.reactionHook.${hook}` as MessageKey)}
              </option>
            ))}
          </select>
        </Field>
        {(reaction.hook === 'allyHitByAttack' ||
          reaction.hook === 'allyDamaged' ||
          reaction.hook === 'allySaveFailed' ||
          reaction.hook === 'enemySavePassed' ||
          reaction.hook === 'enemySpellCast' ||
          reaction.hook === 'enemyDied' ||
          reaction.hook === 'allyDowned') && (
          <Field label={t('ui.artifact.reactionRadius')}>
            <input
              type="number"
              min={5}
              max={300}
              value={reaction.radiusFeet}
              data-testid="artifact-reaction-radius"
              aria-label={t('ui.artifact.reactionRadius')}
              onChange={(e) => onChange({ radiusFeet: clampInt(e.target.value, 5, 300, 5) })}
            />
          </Field>
        )}
        {(reaction.hook === 'saveFailed' ||
          reaction.hook === 'allySaveFailed' ||
          reaction.hook === 'enemySavePassed') && (
          <Field label={t('ui.artifact.reactionHookAbility')}>
            <select
              data-testid="artifact-reaction-hook-ability"
              aria-label={t('ui.artifact.reactionHookAbility')}
              value={reaction.hookAbility}
              onChange={(e) =>
                onChange({ hookAbility: e.target.value as ArtifactReactionDraft['hookAbility'] })
              }
            >
              <option value="">{t('ui.artifact.reactionHookAbilityAny')}</option>
              {ARTIFACT_ABILITIES.map((ability) => (
                <option key={ability} value={ability}>
                  {abilityName(ability)}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>

      <div className="field-row">
        <Field label={t('ui.artifact.reactionEffect')}>
          <select
            data-testid="artifact-reaction-effect"
            aria-label={t('ui.artifact.reactionEffect')}
            value={reaction.effectKind}
            onChange={(e) => changeEffect(e.target.value as ArtifactReactionDraft['effectKind'])}
          >
            {allowedEffects.map((effectKind) => (
              <option key={effectKind} value={effectKind}>
                {effectLabel(effectKind)}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="field-row">
        <Field label={t('ui.artifact.actionUsage')}>
          <select
            data-testid="artifact-reaction-usage"
            aria-label={t('ui.artifact.actionUsage')}
            value={reaction.usage}
            onChange={(e) => onChange({ usage: e.target.value as ArtifactReactionDraft['usage'] })}
          >
            {(['none', 'charges', 'use'] as const).map((usage) => (
              <option key={usage} value={usage}>
                {t(`ui.artifact.usage.${usage}` as MessageKey)}
              </option>
            ))}
          </select>
        </Field>
        {reaction.usage === 'charges' && (
          <Field label={t('ui.artifact.chargesCost')}>
            <input
              type="number"
              min={1}
              max={Math.max(1, chargesMax)}
              value={reaction.chargeCost}
              data-testid="artifact-reaction-charges"
              aria-label={t('ui.artifact.chargesCost')}
              onChange={(e) =>
                onChange({ chargeCost: clampInt(e.target.value, 1, Math.max(1, chargesMax || 20), 1) })
              }
            />
          </Field>
        )}
        {reaction.usage === 'use' && (
          <>
            <Field label={t('ui.artifact.useMax')}>
              <input
                type="number"
                min={1}
                max={20}
                value={reaction.useMax}
                data-testid="artifact-reaction-use-max"
                aria-label={t('ui.artifact.useMax')}
                onChange={(e) => onChange({ useMax: clampInt(e.target.value, 1, 20, 1) })}
              />
            </Field>
            <Field label={t('ui.artifact.useReset')}>
              <select
                data-testid="artifact-reaction-use-reset"
                aria-label={t('ui.artifact.useReset')}
                value={reaction.useReset}
                onChange={(e) => onChange({ useReset: e.target.value as ArtifactReactionDraft['useReset'] })}
              >
                <option value="long">{t('ui.artifact.restOption.long')}</option>
                <option value="short">{t('ui.artifact.restOption.short')}</option>
              </select>
            </Field>
          </>
        )}
      </div>

      {reaction.effectKind === 'reduceDamage' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionReduceMode')}>
            <select
              data-testid="artifact-reaction-reduce-mode"
              aria-label={t('ui.artifact.reactionReduceMode')}
              value={reaction.reduceMode}
              onChange={(e) => onChange({ reduceMode: e.target.value as ArtifactReactionDraft['reduceMode'] })}
            >
              <option value="formula">{t('ui.artifact.reactionReduceFormula')}</option>
              <option value="half">{t('ui.artifact.reactionReduceHalf')}</option>
              <option value="zero">{t('ui.artifact.reactionReduceZero')}</option>
            </select>
          </Field>
          {reaction.reduceMode === 'formula' && (
            <Field label={t('ui.artifact.reactionReduceValue')}>
              <input
                value={reaction.reduceValue}
                placeholder="1d10+2"
                data-testid="artifact-reaction-reduce-value"
                aria-label={t('ui.artifact.reactionReduceValue')}
                onChange={(e) => onChange({ reduceValue: e.target.value })}
              />
            </Field>
          )}
          <Field label={t('ui.artifact.reactionReduceDamageType')}>
            <select
              data-testid="artifact-reaction-reduce-damage-type"
              aria-label={t('ui.artifact.reactionReduceDamageType')}
              value={reaction.reduceDamageType}
              onChange={(e) => onChange({ reduceDamageType: e.target.value })}
            >
              <option value="">{t('ui.artifact.reactionAllDamage')}</option>
              {ARTIFACT_DAMAGE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {damageLabel(type)}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}

      {reaction.effectKind === 'resistDamage' && (
        <>
          <div className="field-row">
            <Field label={t('ui.artifact.reactionResistMode')}>
              <select
                data-testid="artifact-reaction-resist-mode"
                aria-label={t('ui.artifact.reactionResistMode')}
                value={reaction.resistMode}
                onChange={(e) => onChange({ resistMode: e.target.value as ArtifactReactionDraft['resistMode'] })}
              >
                <option value="resistance">{t('ui.artifact.reactionResist.resistance')}</option>
                <option value="immunity">{t('ui.artifact.reactionResist.immunity')}</option>
              </select>
            </Field>
            <Field label={t('ui.artifact.reactionResistDamageType')}>
              <select
                data-testid="artifact-reaction-resist-damage-type"
                aria-label={t('ui.artifact.reactionResistDamageType')}
                value={reaction.resistDamageType}
                onChange={(e) => onChange({ resistDamageType: e.target.value })}
              >
                <option value="">{t('ui.artifact.reactionAllDamage')}</option>
                {ARTIFACT_DAMAGE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {damageLabel(type)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {durationEditor}
        </>
      )}

      {reaction.effectKind === 'tempHp' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionTempHp')}>
            <input
              type="number"
              min={1}
              max={999}
              value={reaction.tempHp}
              data-testid="artifact-reaction-temp-hp"
              aria-label={t('ui.artifact.reactionTempHp')}
              onChange={(e) => onChange({ tempHp: clampInt(e.target.value, 1, 999, 1) })}
            />
          </Field>
        </div>
      )}

      {reaction.effectKind === 'critProtection' && (
        <>
          <div className="field-row">
            <CheckboxRow
              className="inline"
              checked={reaction.critReduceEnabled}
              onChange={(critReduceEnabled) => onChange({ critReduceEnabled })}
            >
              {t('ui.artifact.reactionCritReduce')}
            </CheckboxRow>
            <CheckboxRow
              className="inline"
              checked={reaction.critResistEnabled}
              onChange={(critResistEnabled) => onChange({ critResistEnabled })}
            >
              {t('ui.artifact.reactionCritResist')}
            </CheckboxRow>
          </div>
          {reaction.critReduceEnabled && (
            <div className="field-row">
              <Field label={t('ui.artifact.reactionReduceMode')}>
                <select
                  data-testid="artifact-reaction-crit-reduce-mode"
                  aria-label={t('ui.artifact.reactionReduceMode')}
                  value={reaction.critReduceMode}
                  onChange={(e) =>
                    onChange({ critReduceMode: e.target.value as ArtifactReactionDraft['critReduceMode'] })
                  }
                >
                  <option value="formula">{t('ui.artifact.reactionReduceFormula')}</option>
                  <option value="half">{t('ui.artifact.reactionReduceHalf')}</option>
                  <option value="zero">{t('ui.artifact.reactionReduceZero')}</option>
                </select>
              </Field>
              {reaction.critReduceMode === 'formula' && (
                <Field label={t('ui.artifact.reactionReduceValue')}>
                  <input
                    value={reaction.critReduceValue}
                    placeholder="1d10+2"
                    data-testid="artifact-reaction-crit-reduce-value"
                    aria-label={t('ui.artifact.reactionReduceValue')}
                    onChange={(e) => onChange({ critReduceValue: e.target.value })}
                  />
                </Field>
              )}
            </div>
          )}
          {reaction.critResistEnabled && (
            <>
              <div className="field-row">
                <Field label={t('ui.artifact.reactionResistMode')}>
                  <select
                    data-testid="artifact-reaction-crit-resist-mode"
                    aria-label={t('ui.artifact.reactionResistMode')}
                    value={reaction.critResistMode}
                    onChange={(e) =>
                      onChange({ critResistMode: e.target.value as ArtifactReactionDraft['critResistMode'] })
                    }
                  >
                    <option value="resistance">{t('ui.artifact.reactionResist.resistance')}</option>
                    <option value="immunity">{t('ui.artifact.reactionResist.immunity')}</option>
                  </select>
                </Field>
                <Field label={t('ui.artifact.reactionResistDamageType')}>
                  <select
                    data-testid="artifact-reaction-crit-resist-damage-type"
                    aria-label={t('ui.artifact.reactionResistDamageType')}
                    value={reaction.critResistDamageType}
                    onChange={(e) => onChange({ critResistDamageType: e.target.value })}
                  >
                    <option value="">{t('ui.artifact.reactionAllDamage')}</option>
                    {ARTIFACT_DAMAGE_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {damageLabel(type)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              {durationEditor}
            </>
          )}
        </>
      )}

      {(reaction.effectKind === 'attackResponse' || reaction.effectKind === 'targetEffect') && (
        <>
          <div className="field-row">
            <CheckboxRow
              className="inline"
              checked={reaction.hasDamage}
              onChange={(hasDamage) => onChange({ hasDamage })}
            >
              {t('ui.artifact.reactionHasDamage')}
            </CheckboxRow>
            <CheckboxRow
              className="inline"
              checked={reaction.saveEnabled}
              onChange={(saveEnabled) => onChange({ saveEnabled })}
            >
              {t('ui.artifact.reactionSaveEnabled')}
            </CheckboxRow>
            {reaction.effectKind === 'targetEffect' && reaction.hook === 'hitWithAttack' && (
              <CheckboxRow
                className="inline"
                checked={reaction.pullEnabled}
                onChange={(pullEnabled) => onChange({ pullEnabled })}
              >
                {t('ui.artifact.reactionHasPull')}
              </CheckboxRow>
            )}
          </div>
          {reaction.effectKind === 'targetEffect' &&
            reaction.hook === 'hitWithAttack' &&
            reaction.pullEnabled && (
              <div className="field-row">
                <Field label={t('ui.artifact.reactionPullFeet')}>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={reaction.pullFeet}
                    data-testid="artifact-reaction-pull-feet"
                    aria-label={t('ui.artifact.reactionPullFeet')}
                    onChange={(e) => onChange({ pullFeet: clampInt(e.target.value, 5, 300, 10) })}
                  />
                </Field>
              </div>
            )}
          {reaction.hasDamage && (
            <div className="field-row">
              <Field label={t('ui.potion.dice')}>
                <input
                  value={reaction.damageDice}
                  placeholder="1d6"
                  data-testid="artifact-reaction-damage-dice"
                  aria-label={t('ui.potion.dice')}
                  onChange={(e) => onChange({ damageDice: e.target.value })}
                />
              </Field>
              <Field label={t('ui.potion.damageType')}>
                <select
                  data-testid="artifact-reaction-damage-type"
                  aria-label={t('ui.potion.damageType')}
                  value={reaction.damageType}
                  onChange={(e) => onChange({ damageType: e.target.value })}
                >
                  {ARTIFACT_DAMAGE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {damageLabel(type)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}
          {reaction.saveEnabled && (
            <div className="field-row">
              <Field label={t('ui.potion.save')}>
                <select
                  data-testid="artifact-reaction-save-ability"
                  aria-label={t('ui.potion.save')}
                  value={reaction.saveAbility}
                  onChange={(e) =>
                    onChange({ saveAbility: e.target.value as ArtifactReactionDraft['saveAbility'] })
                  }
                >
                  {ARTIFACT_ABILITIES.map((ability) => (
                    <option key={ability} value={ability}>
                      {abilityName(ability)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('ui.potion.dc')}>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={reaction.saveDc}
                  data-testid="artifact-reaction-save-dc"
                  aria-label={t('ui.potion.dc')}
                  onChange={(e) => onChange({ saveDc: e.target.value })}
                />
              </Field>
              <CheckboxRow
                className="inline"
                checked={reaction.saveHalf}
                onChange={(saveHalf) => onChange({ saveHalf })}
              >
                {t('ui.potion.halfOnSave')}
              </CheckboxRow>
            </div>
          )}
          {conditionsEditor}
          {modifiersEditor}
          {durationEditor}
        </>
      )}

      {reaction.effectKind === 'applyEffect' && (
        <>
          {conditionsEditor}
          {modifiersEditor}
          {durationEditor}
        </>
      )}

      {reaction.effectKind === 'stopMovement' && (
        <>
          <div className="field-row">
            <CheckboxRow
              className="inline"
              checked={reaction.saveEnabled}
              onChange={(saveEnabled) => onChange({ saveEnabled })}
            >
              {t('ui.artifact.reactionSaveEnabled')}
            </CheckboxRow>
          </div>
          {reaction.saveEnabled && (
            <div className="field-row">
              <Field label={t('ui.potion.save')}>
                <select
                  data-testid="artifact-reaction-save-ability"
                  aria-label={t('ui.potion.save')}
                  value={reaction.saveAbility}
                  onChange={(e) =>
                    onChange({ saveAbility: e.target.value as ArtifactReactionDraft['saveAbility'] })
                  }
                >
                  {ARTIFACT_ABILITIES.map((ability) => (
                    <option key={ability} value={ability}>
                      {abilityName(ability)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('ui.potion.dc')}>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={reaction.saveDc}
                  data-testid="artifact-reaction-save-dc"
                  aria-label={t('ui.potion.dc')}
                  onChange={(e) => onChange({ saveDc: e.target.value })}
                />
              </Field>
            </div>
          )}
        </>
      )}

      {reaction.effectKind === 'moveTarget' && (
        <>
          <div className="field-row">
            <Field label={t('ui.artifact.reactionMoveKind')}>
              <select
                data-testid="artifact-reaction-move-kind"
                aria-label={t('ui.artifact.reactionMoveKind')}
                value={reaction.moveKind}
                onChange={(e) =>
                  onChange({ moveKind: e.target.value as ArtifactReactionDraft['moveKind'] })
                }
              >
                {moveKinds.map((move) => (
                  <option key={move} value={move}>
                    {t(
                      `ui.artifact.reactionMove.${move === 'pull' && reaction.hook === 'enemyLeavesReach' ? 'pullToBearer' : move}` as MessageKey
                    )}
                  </option>
                ))}
              </select>
            </Field>
            {reaction.moveKind !== 'prone' && !pullToBearer && (
              <Field label={t('ui.artifact.reactionMoveFeet')}>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={reaction.moveFeet}
                  data-testid="artifact-reaction-move-feet"
                  aria-label={t('ui.artifact.reactionMoveFeet')}
                  onChange={(e) => onChange({ moveFeet: clampInt(e.target.value, 5, 300, 10) })}
                />
              </Field>
            )}
            {!pullToBearer && (
              <CheckboxRow
                className="inline"
                checked={reaction.saveEnabled}
                onChange={(saveEnabled) => onChange({ saveEnabled })}
              >
                {t('ui.artifact.reactionSaveEnabled')}
              </CheckboxRow>
            )}
          </div>
          {reaction.saveEnabled && !pullToBearer && (
            <div className="field-row">
              <Field label={t('ui.potion.save')}>
                <select
                  data-testid="artifact-reaction-save-ability"
                  aria-label={t('ui.potion.save')}
                  value={reaction.saveAbility}
                  onChange={(e) =>
                    onChange({ saveAbility: e.target.value as ArtifactReactionDraft['saveAbility'] })
                  }
                >
                  {ARTIFACT_ABILITIES.map((ability) => (
                    <option key={ability} value={ability}>
                      {abilityName(ability)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('ui.potion.dc')}>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={reaction.saveDc}
                  data-testid="artifact-reaction-save-dc"
                  aria-label={t('ui.potion.dc')}
                  onChange={(e) => onChange({ saveDc: e.target.value })}
                />
              </Field>
            </div>
          )}
        </>
      )}

      {reaction.effectKind === 'rerollAttack' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionRerollBonus')}>
            <input
              type="number"
              min={0}
              max={30}
              value={reaction.rerollBonus}
              data-testid="artifact-reaction-reroll-bonus"
              aria-label={t('ui.artifact.reactionRerollBonus')}
              onChange={(e) => onChange({ rerollBonus: clampInt(e.target.value, 0, 30, 0) })}
            />
          </Field>
          <CheckboxRow
            className="inline"
            checked={reaction.rerollAdvantage}
            onChange={(rerollAdvantage) => onChange({ rerollAdvantage })}
          >
            {t('ui.artifact.reactionRerollAdvantage')}
          </CheckboxRow>
        </div>
      )}

      {reaction.effectKind === 'addAttackBonus' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionAttackBonus')}>
            <input
              value={reaction.attackBonus}
              placeholder="+2 или 1d6"
              data-testid="artifact-reaction-attack-bonus"
              aria-label={t('ui.artifact.reactionAttackBonus')}
              onChange={(e) => onChange({ attackBonus: e.target.value })}
            />
          </Field>
        </div>
      )}

      {reaction.effectKind === 'redirectAttack' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionRedirectRadius')}>
            <input
              type="number"
              min={5}
              max={300}
              value={reaction.redirectRadius}
              data-testid="artifact-reaction-redirect-radius"
              aria-label={t('ui.artifact.reactionRedirectRadius')}
              onChange={(e) => onChange({ redirectRadius: clampInt(e.target.value, 5, 300, 10) })}
            />
          </Field>
        </div>
      )}

      {reaction.effectKind === 'heal' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionHealAmount')}>
            <input
              value={reaction.healAmount}
              placeholder="2d8+3 или 10"
              data-testid="artifact-reaction-heal-amount"
              aria-label={t('ui.artifact.reactionHealAmount')}
              onChange={(e) => onChange({ healAmount: e.target.value })}
            />
          </Field>
        </div>
      )}

      {reaction.effectKind === 'restoreResource' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionRestoreResource')}>
            <select
              data-testid="artifact-reaction-restore-resource"
              aria-label={t('ui.artifact.reactionRestoreResource')}
              value={reaction.restoreResource}
              onChange={(e) => {
                const restoreResource = e.target.value as ArtifactReactionDraft['restoreResource'];
                onChange({
                  restoreResource,
                  ...(restoreResource === 'use' &&
                  !reaction.restoreUse &&
                  availableUses[0]
                    ? { restoreUse: availableUses[0].id }
                    : {}),
                });
              }}
            >
              {ARTIFACT_RESTORE_RESOURCES.filter(
                (resource) => resource !== 'charges' || chargesMax > 0
              ).map((resource) => (
                <option key={resource} value={resource}>
                  {t(`ui.artifact.reactionRestore.${resource}` as MessageKey)}
                </option>
              ))}
            </select>
          </Field>
          {reaction.restoreResource === 'use' && (
            <Field label={t('ui.artifact.reactionRestoreUse')}>
              <select
                data-testid="artifact-reaction-restore-use"
                aria-label={t('ui.artifact.reactionRestoreUse')}
                value={reaction.restoreUse}
                onChange={(e) => onChange({ restoreUse: e.target.value })}
              >
                <option value="">—</option>
                {availableUses.map((use) => (
                  <option key={use.id} value={use.id}>
                    {use.name || use.id}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
      )}

      {(reaction.effectKind === 'saveBonus' || reaction.effectKind === 'savePenalty') && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionSaveModifier')}>
            <input
              value={reaction.saveModifier}
              placeholder="2 или 1d4"
              data-testid="artifact-reaction-save-modifier"
              aria-label={t('ui.artifact.reactionSaveModifier')}
              onChange={(e) => onChange({ saveModifier: e.target.value })}
            />
          </Field>
        </div>
      )}

      {reaction.effectKind === 'interruptSpell' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionInterruptDc')}>
            <input
              type="number"
              min={1}
              max={30}
              value={reaction.saveDc}
              data-testid="artifact-reaction-interrupt-dc"
              aria-label={t('ui.artifact.reactionInterruptDc')}
              onChange={(e) => onChange({ saveDc: e.target.value })}
            />
          </Field>
        </div>
      )}

      {reaction.effectKind === 'absorbSpell' && (
        <>
          <div className="field-row">
            <Field label={t('ui.artifact.reactionAbsorbMode')}>
              <select
                data-testid="artifact-reaction-absorb-mode"
                aria-label={t('ui.artifact.reactionAbsorbMode')}
                value={reaction.absorbMode}
                onChange={(e) =>
                  onChange({ absorbMode: e.target.value as ArtifactReactionDraft['absorbMode'] })
                }
              >
                {ARTIFACT_ABSORB_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {t(`ui.artifact.reactionAbsorb.${mode}` as MessageKey)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {reaction.absorbMode === 'tempHp' ? (
            <div className="field-row">
              <Field label={t('ui.artifact.reactionTempHp')}>
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={reaction.tempHp}
                  data-testid="artifact-reaction-absorb-temp-hp"
                  aria-label={t('ui.artifact.reactionTempHp')}
                  onChange={(e) => onChange({ tempHp: clampInt(e.target.value, 1, 999, 1) })}
                />
              </Field>
            </div>
          ) : (
            <div className="field-row">
              <Field label={t('ui.artifact.reactionRestoreResource')}>
                <select
                  data-testid="artifact-reaction-absorb-resource"
                  aria-label={t('ui.artifact.reactionRestoreResource')}
                  value={reaction.restoreResource}
                  onChange={(e) => {
                    const restoreResource = e.target
                      .value as ArtifactReactionDraft['restoreResource'];
                    onChange({
                      restoreResource,
                      ...(restoreResource === 'use' &&
                      !reaction.restoreUse &&
                      availableUses[0]
                        ? { restoreUse: availableUses[0].id }
                        : {}),
                    });
                  }}
                >
                  {ARTIFACT_RESTORE_RESOURCES.filter(
                    (resource) => resource !== 'charges' || chargesMax > 0
                  ).map((resource) => (
                    <option key={resource} value={resource}>
                      {t(`ui.artifact.reactionRestore.${resource}` as MessageKey)}
                    </option>
                  ))}
                </select>
              </Field>
              {reaction.restoreResource === 'use' && (
                <Field label={t('ui.artifact.reactionRestoreUse')}>
                  <select
                    data-testid="artifact-reaction-absorb-use"
                    aria-label={t('ui.artifact.reactionRestoreUse')}
                    value={reaction.restoreUse}
                    onChange={(e) => onChange({ restoreUse: e.target.value })}
                  >
                    <option value="">—</option>
                    {availableUses.map((use) => (
                      <option key={use.id} value={use.id}>
                        {use.name || use.id}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
          )}
        </>
      )}

      {reaction.effectKind === 'burst' && (
        <>
          <div className="field-row">
            <Field label={t('ui.artifact.reactionBurstRadius')}>
              <input
                type="number"
                min={5}
                max={300}
                value={reaction.burstRadius}
                data-testid="artifact-reaction-burst-radius"
                aria-label={t('ui.artifact.reactionBurstRadius')}
                onChange={(e) => onChange({ burstRadius: clampInt(e.target.value, 5, 300, 10) })}
              />
            </Field>
            <Field label={t('ui.potion.dice')}>
              <input
                value={reaction.damageDice}
                placeholder="2d6"
                data-testid="artifact-reaction-burst-dice"
                aria-label={t('ui.potion.dice')}
                onChange={(e) => onChange({ damageDice: e.target.value })}
              />
            </Field>
            <Field label={t('ui.potion.damageType')}>
              <select
                data-testid="artifact-reaction-burst-damage-type"
                aria-label={t('ui.potion.damageType')}
                value={reaction.damageType}
                onChange={(e) => onChange({ damageType: e.target.value })}
              >
                {ARTIFACT_DAMAGE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {damageLabel(type)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="field-row">
            <CheckboxRow
              className="inline"
              checked={reaction.saveEnabled}
              onChange={(saveEnabled) => onChange({ saveEnabled })}
            >
              {t('ui.artifact.reactionSaveEnabled')}
            </CheckboxRow>
          </div>
          {reaction.saveEnabled && (
            <div className="field-row">
              <Field label={t('ui.potion.save')}>
                <select
                  data-testid="artifact-reaction-burst-save-ability"
                  aria-label={t('ui.potion.save')}
                  value={reaction.saveAbility}
                  onChange={(e) =>
                    onChange({ saveAbility: e.target.value as ArtifactReactionDraft['saveAbility'] })
                  }
                >
                  {ARTIFACT_ABILITIES.map((ability) => (
                    <option key={ability} value={ability}>
                      {abilityName(ability)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('ui.potion.dc')}>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={reaction.saveDc}
                  data-testid="artifact-reaction-burst-save-dc"
                  aria-label={t('ui.potion.dc')}
                  onChange={(e) => onChange({ saveDc: e.target.value })}
                />
              </Field>
              <CheckboxRow
                className="inline"
                checked={reaction.saveHalf}
                onChange={(saveHalf) => onChange({ saveHalf })}
              >
                {t('ui.potion.halfOnSave')}
              </CheckboxRow>
            </div>
          )}
          {conditionsEditor}
          {durationEditor}
        </>
      )}

      {reaction.effectKind === 'summon' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionSummonCreature')}>
            <select
              data-testid="artifact-reaction-summon-creature"
              aria-label={t('ui.artifact.reactionSummonCreature')}
              value={reaction.summonLibraryItemId}
              onChange={(e) => onChange({ summonLibraryItemId: e.target.value })}
            >
              <option value="">{t('ui.artifact.reactionSummonPick')}</option>
              {library
                .filter((item) => !item.isPlayerToken)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              {reaction.summonLibraryItemId &&
                !library.some(
                  (item) => item.id === reaction.summonLibraryItemId && !item.isPlayerToken
                ) && (
                  <option value={reaction.summonLibraryItemId}>
                    {t('ui.artifact.reactionSummonMissing')}
                  </option>
                )}
            </select>
          </Field>
        </div>
      )}

      {reaction.effectKind === 'empowerNextAttack' && (
        <>
          <div className="field-row">
            <CheckboxRow
              className="inline"
              checked={reaction.hasDamage}
              onChange={(hasDamage) => onChange({ hasDamage })}
            >
              {t('ui.artifact.reactionEmpowerDamage')}
            </CheckboxRow>
            <CheckboxRow
              className="inline"
              checked={reaction.powerAdvantage}
              onChange={(powerAdvantage) => onChange({ powerAdvantage })}
            >
              {t('ui.artifact.reactionPowerAdvantage')}
            </CheckboxRow>
          </div>
          {reaction.hasDamage && (
            <div className="field-row">
              <Field label={t('ui.potion.dice')}>
                <input
                  value={reaction.damageDice}
                  placeholder="1d6"
                  data-testid="artifact-reaction-empower-dice"
                  aria-label={t('ui.potion.dice')}
                  onChange={(e) => onChange({ damageDice: e.target.value })}
                />
              </Field>
              <Field label={t('ui.potion.damageType')}>
                <select
                  data-testid="artifact-reaction-empower-damage-type"
                  aria-label={t('ui.potion.damageType')}
                  value={reaction.damageType}
                  onChange={(e) => onChange({ damageType: e.target.value })}
                >
                  {ARTIFACT_DAMAGE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {damageLabel(type)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}
          <div className="field-row">
            <Field label={t('ui.artifact.reactionPowerAttackBonus')}>
              <input
                value={reaction.powerAttackBonus}
                placeholder="+2 или 1d4"
                data-testid="artifact-reaction-power-attack-bonus"
                aria-label={t('ui.artifact.reactionPowerAttackBonus')}
                onChange={(e) => onChange({ powerAttackBonus: e.target.value })}
              />
            </Field>
          </div>
        </>
      )}
    </div>
  );
}
