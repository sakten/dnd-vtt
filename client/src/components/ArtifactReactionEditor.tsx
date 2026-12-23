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
  MAX_ARTIFACT_REACTION_EFFECTS,
  blankArtifactReactionEffect,
  canAttackOnlyAcEffect,
  nextArtifactReactionEffectKind,
  reactionDraftEffects,
  reactionEffectTarget,
  reactionModifierModes,
  withReactionEffects,
  type ArtifactReactionDraft,
  type ArtifactReactionEffectDraft,
  type ArtifactReactionHookKind,
  type ArtifactReactionTarget,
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
const TARGET_LABEL: Record<ArtifactReactionTarget, MessageKey> = {
  self: 'ui.artifact.reactionTarget.self',
  ally: 'ui.artifact.reactionTarget.ally',
  attacker: 'ui.artifact.reactionTarget.attacker',
  caster: 'ui.artifact.reactionTarget.caster',
  target: 'ui.artifact.reactionTarget.target',
  enemy: 'ui.artifact.reactionTarget.enemy',
  area: 'ui.artifact.reactionTarget.area',
  spell: 'ui.artifact.reactionTarget.spell',
  summon: 'ui.artifact.reactionTarget.summon',
};

function effectLabel(hook: ArtifactReactionHookKind, effectKind: ArtifactReactionEffectDraft['effectKind']) {
  if (effectKind === 'tempHp' && (hook === 'critDealt' || hook === 'enemyDied')) {
    return t('ui.artifact.reactionEffect.tempHpSelf');
  }
  if (effectKind === 'heal' && hook === 'allyDowned') {
    return t('ui.artifact.reactionEffect.healAlly');
  }
  if (effectKind === 'attackResponse' && hook === 'enemySpellCast') {
    return t('ui.artifact.reactionEffect.spellResponse');
  }
  if (effectKind === 'counterAttack' && hook === 'enemyLeavesReach') {
    return t('ui.artifact.reactionEffect.opportunityAttack');
  }
  return t(`ui.artifact.reactionEffect.${effectKind}` as MessageKey);
}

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
  const effects = reactionDraftEffects(reaction);

  const patchEffect = (effectIndex: number, patch: Partial<ArtifactReactionEffectDraft>) => {
    const nextEffects = effects.map((effect, i) => (i === effectIndex ? { ...effect, ...patch } : effect));
    const changed = nextEffects[effectIndex]!;
    if (changed.durationKey === 'attack' && !canAttackOnlyAcEffect(reaction.hook, changed)) {
      nextEffects[effectIndex] = { ...changed, durationKey: 'round1' };
    }
    onChange(withReactionEffects(nextEffects));
  };

  const changeHook = (hook: ArtifactReactionHookKind) => {
    const nextAllowed = ARTIFACT_REACTION_EFFECTS_BY_HOOK[hook];
    const nextEffects = effects.map((effect) => {
      let next = nextAllowed.includes(effect.effectKind)
        ? effect
        : { ...effect, effectKind: nextAllowed[0]! };
      if (next.durationKey === 'attack' && !canAttackOnlyAcEffect(hook, next)) {
        next = { ...next, durationKey: 'round1' };
      }
      return next;
    });
    onChange({ hook, ...withReactionEffects(nextEffects) });
  };

  const changeEffect = (
    effectIndex: number,
    effectKind: ArtifactReactionEffectDraft['effectKind']
  ) => {
    const next: Partial<ArtifactReactionEffectDraft> = { effectKind };
    if (effectKind === 'restoreResource') {
      const current = effects[effectIndex]!;
      if (chargesMax <= 0 && availableUses[0]) {
        next.restoreResource = 'use';
        if (!current.restoreUse) next.restoreUse = availableUses[0].id;
      } else if (current.restoreResource === 'use' && !current.restoreUse && availableUses[0]) {
        next.restoreUse = availableUses[0].id;
      }
    }
    patchEffect(effectIndex, next);
  };

  const addEffect = () => {
    if (effects.length >= MAX_ARTIFACT_REACTION_EFFECTS) return;
    const kind = nextArtifactReactionEffectKind(
      reaction.hook,
      effects.map((effect) => effect.effectKind)
    );
    onChange(withReactionEffects([...effects, blankArtifactReactionEffect(reaction.hook, kind)]));
  };

  const removeEffect = (effectIndex: number) => {
    if (effects.length <= 1) return;
    onChange(withReactionEffects(effects.filter((_, i) => i !== effectIndex)));
  };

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


      <div className="reaction-effects">
        {effects.map((effect, effectIndex) => {
          const target = reactionEffectTarget(reaction.hook, effect.effectKind);
          return (
            <div
              className="reaction-effect-block"
              data-testid="artifact-reaction-effect-block"
              key={effectIndex}
            >
              <div className="field-row reaction-effect-head">
                <span className="reaction-target-badge" data-testid="artifact-reaction-effect-target">
                  {t(TARGET_LABEL[target])}
                </span>
                {effects.length > 1 && (
                  <button
                    type="button"
                    data-testid="artifact-reaction-remove-effect"
                    onClick={() => removeEffect(effectIndex)}
                  >
                    {t('ui.artifact.reactionRemoveEffect')}
                  </button>
                )}
              </div>
              <div className="field-row">
                <Field label={t('ui.artifact.reactionEffect')}>
                  <select
                    data-testid="artifact-reaction-effect"
                    aria-label={t('ui.artifact.reactionEffect')}
                    value={effect.effectKind}
                    onChange={(e) =>
                      changeEffect(
                        effectIndex,
                        e.target.value as ArtifactReactionEffectDraft['effectKind']
                      )
                    }
                  >
                    {allowedEffects.map((effectKind) => (
                      <option key={effectKind} value={effectKind}>
                        {effectLabel(reaction.hook, effectKind)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <ReactionEffectFields
                hook={reaction.hook}
                effect={effect}
                onChange={(patch) => patchEffect(effectIndex, patch)}
                chargesMax={chargesMax}
                availableUses={availableUses}
                library={library}
              />
            </div>
          );
        })}
        {effects.length < MAX_ARTIFACT_REACTION_EFFECTS && (
          <button type="button" data-testid="artifact-reaction-add-effect" onClick={addEffect}>
            {t('ui.artifact.reactionAddEffect')}
          </button>
        )}
      </div>
    </div>
  );
}

interface EffectFieldsProps {
  hook: ArtifactReactionHookKind;
  effect: ArtifactReactionEffectDraft;
  onChange: (patch: Partial<ArtifactReactionEffectDraft>) => void;
  chargesMax: number;
  availableUses: { id: string; name: string }[];
  library: { id: string; name: string; isPlayerToken?: boolean }[];
}

function ReactionEffectFields({
  hook,
  effect,
  onChange,
  chargesMax,
  availableUses,
  library,
}: EffectFieldsProps) {
  const targetLabel = t(TARGET_LABEL[reactionEffectTarget(hook, effect.effectKind)]);
  const moveKinds = ARTIFACT_REACTION_MOVE_KINDS.filter(
    (move) => !(hook === 'hitWithAttack' && move === 'pull')
  );
  const pullToBearer = hook === 'enemyLeavesReach' && effect.moveKind === 'pull';
  const addCondition = (condition: string) => {
    if (!condition || effect.conditions.includes(condition as ConditionKey)) return;
    onChange({ conditions: [...effect.conditions, condition as ConditionKey] });
  };

  const patchModifier = (modIndex: number, next: Partial<ArtifactReactionEffectDraft['modifiers'][number]>) => {
    onChange({
      modifiers: effect.modifiers.map((mod, i) => (i === modIndex ? { ...mod, ...next } : mod)),
    });
  };

  const addModifier = () => {
    onChange({
      modifiers: [...effect.modifiers, { target: 'ac', mode: 'add', value: '1' }],
    });
  };

  const removeModifier = (modIndex: number) => {
    onChange({ modifiers: effect.modifiers.filter((_, i) => i !== modIndex) });
  };

  const conditionsEditor = (
    <div className="field-row">
      <Field label={t('ui.artifact.reactionConditionsFor', { target: targetLabel })}>
        <div className="reaction-conditions">
          {effect.conditions.map((condition) => (
            <span key={condition} className="reaction-condition-chip">
              {conditionLabel(condition)}
              <button
                type="button"
                data-testid="artifact-reaction-condition-remove"
                aria-label={`${t('ui.common.delete')} ${conditionLabel(condition)}`}
                onClick={() => onChange({ conditions: effect.conditions.filter((entry) => entry !== condition) })}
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
            {ARTIFACT_CONDITIONS.filter((condition) => !effect.conditions.includes(condition)).map(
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
      <Field label={t('ui.artifact.reactionModifiersFor', { target: targetLabel })}>
        <div className="reaction-modifiers">
          {effect.modifiers.map((mod, modIndex) => (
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

  const attackOnlyAllowed = canAttackOnlyAcEffect(hook, effect);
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
          value={effect.durationKey}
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
    <>
      {effect.effectKind === 'reduceDamage' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionReduceMode')}>
            <select
              data-testid="artifact-reaction-reduce-mode"
              aria-label={t('ui.artifact.reactionReduceMode')}
              value={effect.reduceMode}
              onChange={(e) => onChange({ reduceMode: e.target.value as ArtifactReactionEffectDraft['reduceMode'] })}
            >
              <option value="formula">{t('ui.artifact.reactionReduceFormula')}</option>
              <option value="half">{t('ui.artifact.reactionReduceHalf')}</option>
              <option value="zero">{t('ui.artifact.reactionReduceZero')}</option>
            </select>
          </Field>
          {effect.reduceMode === 'formula' && (
            <Field label={t('ui.artifact.reactionReduceValue')}>
              <input
                value={effect.reduceValue}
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
              value={effect.reduceDamageType}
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

      {effect.effectKind === 'resistDamage' && (
        <>
          <div className="field-row">
            <Field label={t('ui.artifact.reactionResistMode')}>
              <select
                data-testid="artifact-reaction-resist-mode"
                aria-label={t('ui.artifact.reactionResistMode')}
                value={effect.resistMode}
                onChange={(e) => onChange({ resistMode: e.target.value as ArtifactReactionEffectDraft['resistMode'] })}
              >
                <option value="resistance">{t('ui.artifact.reactionResist.resistance')}</option>
                <option value="immunity">{t('ui.artifact.reactionResist.immunity')}</option>
              </select>
            </Field>
            <Field label={t('ui.artifact.reactionResistDamageType')}>
              <select
                data-testid="artifact-reaction-resist-damage-type"
                aria-label={t('ui.artifact.reactionResistDamageType')}
                value={effect.resistDamageType}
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

      {effect.effectKind === 'tempHp' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionTempHp')}>
            <input
              type="number"
              min={1}
              max={999}
              value={effect.tempHp}
              data-testid="artifact-reaction-temp-hp"
              aria-label={t('ui.artifact.reactionTempHp')}
              onChange={(e) => onChange({ tempHp: clampInt(e.target.value, 1, 999, 1) })}
            />
          </Field>
        </div>
      )}

      {effect.effectKind === 'critProtection' && (
        <>
          <div className="field-row">
            <CheckboxRow
              className="inline"
              checked={effect.critReduceEnabled}
              onChange={(critReduceEnabled) => onChange({ critReduceEnabled })}
            >
              {t('ui.artifact.reactionCritReduce')}
            </CheckboxRow>
            <CheckboxRow
              className="inline"
              checked={effect.critResistEnabled}
              onChange={(critResistEnabled) => onChange({ critResistEnabled })}
            >
              {t('ui.artifact.reactionCritResist')}
            </CheckboxRow>
          </div>
          {effect.critReduceEnabled && (
            <div className="field-row">
              <Field label={t('ui.artifact.reactionReduceMode')}>
                <select
                  data-testid="artifact-reaction-crit-reduce-mode"
                  aria-label={t('ui.artifact.reactionReduceMode')}
                  value={effect.critReduceMode}
                  onChange={(e) =>
                    onChange({ critReduceMode: e.target.value as ArtifactReactionEffectDraft['critReduceMode'] })
                  }
                >
                  <option value="formula">{t('ui.artifact.reactionReduceFormula')}</option>
                  <option value="half">{t('ui.artifact.reactionReduceHalf')}</option>
                  <option value="zero">{t('ui.artifact.reactionReduceZero')}</option>
                </select>
              </Field>
              {effect.critReduceMode === 'formula' && (
                <Field label={t('ui.artifact.reactionReduceValue')}>
                  <input
                    value={effect.critReduceValue}
                    placeholder="1d10+2"
                    data-testid="artifact-reaction-crit-reduce-value"
                    aria-label={t('ui.artifact.reactionReduceValue')}
                    onChange={(e) => onChange({ critReduceValue: e.target.value })}
                  />
                </Field>
              )}
            </div>
          )}
          {effect.critResistEnabled && (
            <>
              <div className="field-row">
                <Field label={t('ui.artifact.reactionResistMode')}>
                  <select
                    data-testid="artifact-reaction-crit-resist-mode"
                    aria-label={t('ui.artifact.reactionResistMode')}
                    value={effect.critResistMode}
                    onChange={(e) =>
                      onChange({ critResistMode: e.target.value as ArtifactReactionEffectDraft['critResistMode'] })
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
                    value={effect.critResistDamageType}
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

      {(effect.effectKind === 'attackResponse' || effect.effectKind === 'targetEffect') && (
        <>
          <div className="field-row">
            <CheckboxRow
              className="inline"
              checked={effect.hasDamage}
              onChange={(hasDamage) => onChange({ hasDamage })}
            >
              {t('ui.artifact.reactionHasDamage')}
            </CheckboxRow>
            <CheckboxRow
              className="inline"
              checked={effect.saveEnabled}
              onChange={(saveEnabled) => onChange({ saveEnabled })}
            >
              {t('ui.artifact.reactionSaveEnabled')}
            </CheckboxRow>
            {effect.effectKind === 'targetEffect' && hook === 'hitWithAttack' && (
              <CheckboxRow
                className="inline"
                checked={effect.pullEnabled}
                onChange={(pullEnabled) => onChange({ pullEnabled })}
              >
                {t('ui.artifact.reactionHasPull')}
              </CheckboxRow>
            )}
          </div>
          {effect.effectKind === 'targetEffect' &&
            hook === 'hitWithAttack' &&
            effect.pullEnabled && (
              <div className="field-row">
                <Field label={t('ui.artifact.reactionPullFeet')}>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={effect.pullFeet}
                    data-testid="artifact-reaction-pull-feet"
                    aria-label={t('ui.artifact.reactionPullFeet')}
                    onChange={(e) => onChange({ pullFeet: clampInt(e.target.value, 5, 300, 10) })}
                  />
                </Field>
              </div>
            )}
          {effect.hasDamage && (
            <div className="field-row">
              <Field label={t('ui.potion.dice')}>
                <input
                  value={effect.damageDice}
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
                  value={effect.damageType}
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
          {effect.saveEnabled && (
            <div className="field-row">
              <Field label={t('ui.potion.save')}>
                <select
                  data-testid="artifact-reaction-save-ability"
                  aria-label={t('ui.potion.save')}
                  value={effect.saveAbility}
                  onChange={(e) =>
                    onChange({ saveAbility: e.target.value as ArtifactReactionEffectDraft['saveAbility'] })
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
                  value={effect.saveDc}
                  data-testid="artifact-reaction-save-dc"
                  aria-label={t('ui.potion.dc')}
                  onChange={(e) => onChange({ saveDc: e.target.value })}
                />
              </Field>
              <CheckboxRow
                className="inline"
                checked={effect.saveHalf}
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

      {effect.effectKind === 'applyEffect' && (
        <>
          {conditionsEditor}
          {modifiersEditor}
          {durationEditor}
        </>
      )}

      {effect.effectKind === 'stopMovement' && (
        <>
          <div className="field-row">
            <CheckboxRow
              className="inline"
              checked={effect.saveEnabled}
              onChange={(saveEnabled) => onChange({ saveEnabled })}
            >
              {t('ui.artifact.reactionSaveEnabled')}
            </CheckboxRow>
          </div>
          {effect.saveEnabled && (
            <div className="field-row">
              <Field label={t('ui.potion.save')}>
                <select
                  data-testid="artifact-reaction-save-ability"
                  aria-label={t('ui.potion.save')}
                  value={effect.saveAbility}
                  onChange={(e) =>
                    onChange({ saveAbility: e.target.value as ArtifactReactionEffectDraft['saveAbility'] })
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
                  value={effect.saveDc}
                  data-testid="artifact-reaction-save-dc"
                  aria-label={t('ui.potion.dc')}
                  onChange={(e) => onChange({ saveDc: e.target.value })}
                />
              </Field>
            </div>
          )}
        </>
      )}

      {effect.effectKind === 'moveTarget' && (
        <>
          <div className="field-row">
            <Field label={t('ui.artifact.reactionMoveKind')}>
              <select
                data-testid="artifact-reaction-move-kind"
                aria-label={t('ui.artifact.reactionMoveKind')}
                value={effect.moveKind}
                onChange={(e) =>
                  onChange({ moveKind: e.target.value as ArtifactReactionEffectDraft['moveKind'] })
                }
              >
                {moveKinds.map((move) => (
                  <option key={move} value={move}>
                    {t(
                      `ui.artifact.reactionMove.${move === 'pull' && hook === 'enemyLeavesReach' ? 'pullToBearer' : move}` as MessageKey
                    )}
                  </option>
                ))}
              </select>
            </Field>
            {effect.moveKind !== 'prone' && !pullToBearer && (
              <Field label={t('ui.artifact.reactionMoveFeet')}>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={effect.moveFeet}
                  data-testid="artifact-reaction-move-feet"
                  aria-label={t('ui.artifact.reactionMoveFeet')}
                  onChange={(e) => onChange({ moveFeet: clampInt(e.target.value, 5, 300, 10) })}
                />
              </Field>
            )}
            {!pullToBearer && (
              <CheckboxRow
                className="inline"
                checked={effect.saveEnabled}
                onChange={(saveEnabled) => onChange({ saveEnabled })}
              >
                {t('ui.artifact.reactionSaveEnabled')}
              </CheckboxRow>
            )}
          </div>
          {effect.saveEnabled && !pullToBearer && (
            <div className="field-row">
              <Field label={t('ui.potion.save')}>
                <select
                  data-testid="artifact-reaction-save-ability"
                  aria-label={t('ui.potion.save')}
                  value={effect.saveAbility}
                  onChange={(e) =>
                    onChange({ saveAbility: e.target.value as ArtifactReactionEffectDraft['saveAbility'] })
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
                  value={effect.saveDc}
                  data-testid="artifact-reaction-save-dc"
                  aria-label={t('ui.potion.dc')}
                  onChange={(e) => onChange({ saveDc: e.target.value })}
                />
              </Field>
            </div>
          )}
        </>
      )}

      {effect.effectKind === 'rerollAttack' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionRerollBonus')}>
            <input
              type="number"
              min={0}
              max={30}
              value={effect.rerollBonus}
              data-testid="artifact-reaction-reroll-bonus"
              aria-label={t('ui.artifact.reactionRerollBonus')}
              onChange={(e) => onChange({ rerollBonus: clampInt(e.target.value, 0, 30, 0) })}
            />
          </Field>
          <CheckboxRow
            className="inline"
            checked={effect.rerollAdvantage}
            onChange={(rerollAdvantage) => onChange({ rerollAdvantage })}
          >
            {t('ui.artifact.reactionRerollAdvantage')}
          </CheckboxRow>
        </div>
      )}

      {effect.effectKind === 'addAttackBonus' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionAttackBonus')}>
            <input
              value={effect.attackBonus}
              placeholder="+2 или 1d6"
              data-testid="artifact-reaction-attack-bonus"
              aria-label={t('ui.artifact.reactionAttackBonus')}
              onChange={(e) => onChange({ attackBonus: e.target.value })}
            />
          </Field>
        </div>
      )}

      {effect.effectKind === 'redirectAttack' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionRedirectRadius')}>
            <input
              type="number"
              min={5}
              max={300}
              value={effect.redirectRadius}
              data-testid="artifact-reaction-redirect-radius"
              aria-label={t('ui.artifact.reactionRedirectRadius')}
              onChange={(e) => onChange({ redirectRadius: clampInt(e.target.value, 5, 300, 10) })}
            />
          </Field>
        </div>
      )}

      {effect.effectKind === 'heal' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionHealAmount')}>
            <input
              value={effect.healAmount}
              placeholder="2d8+3 или 10"
              data-testid="artifact-reaction-heal-amount"
              aria-label={t('ui.artifact.reactionHealAmount')}
              onChange={(e) => onChange({ healAmount: e.target.value })}
            />
          </Field>
        </div>
      )}

      {effect.effectKind === 'restoreResource' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionRestoreResource')}>
            <select
              data-testid="artifact-reaction-restore-resource"
              aria-label={t('ui.artifact.reactionRestoreResource')}
              value={effect.restoreResource}
              onChange={(e) => {
                const restoreResource = e.target.value as ArtifactReactionEffectDraft['restoreResource'];
                onChange({
                  restoreResource,
                  ...(restoreResource === 'use' &&
                  !effect.restoreUse &&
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
          {effect.restoreResource === 'use' && (
            <Field label={t('ui.artifact.reactionRestoreUse')}>
              <select
                data-testid="artifact-reaction-restore-use"
                aria-label={t('ui.artifact.reactionRestoreUse')}
                value={effect.restoreUse}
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

      {(effect.effectKind === 'saveBonus' || effect.effectKind === 'savePenalty') && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionSaveModifier')}>
            <input
              value={effect.saveModifier}
              placeholder="2 или 1d4"
              data-testid="artifact-reaction-save-modifier"
              aria-label={t('ui.artifact.reactionSaveModifier')}
              onChange={(e) => onChange({ saveModifier: e.target.value })}
            />
          </Field>
        </div>
      )}

      {effect.effectKind === 'interruptSpell' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionInterruptDc')}>
            <input
              type="number"
              min={1}
              max={30}
              value={effect.saveDc}
              data-testid="artifact-reaction-interrupt-dc"
              aria-label={t('ui.artifact.reactionInterruptDc')}
              onChange={(e) => onChange({ saveDc: e.target.value })}
            />
          </Field>
        </div>
      )}

      {effect.effectKind === 'absorbSpell' && (
        <>
          <div className="field-row">
            <Field label={t('ui.artifact.reactionAbsorbMode')}>
              <select
                data-testid="artifact-reaction-absorb-mode"
                aria-label={t('ui.artifact.reactionAbsorbMode')}
                value={effect.absorbMode}
                onChange={(e) =>
                  onChange({ absorbMode: e.target.value as ArtifactReactionEffectDraft['absorbMode'] })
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
          {effect.absorbMode === 'tempHp' ? (
            <div className="field-row">
              <Field label={t('ui.artifact.reactionTempHp')}>
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={effect.tempHp}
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
                  value={effect.restoreResource}
                  onChange={(e) => {
                    const restoreResource = e.target
                      .value as ArtifactReactionEffectDraft['restoreResource'];
                    onChange({
                      restoreResource,
                      ...(restoreResource === 'use' &&
                      !effect.restoreUse &&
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
              {effect.restoreResource === 'use' && (
                <Field label={t('ui.artifact.reactionRestoreUse')}>
                  <select
                    data-testid="artifact-reaction-absorb-use"
                    aria-label={t('ui.artifact.reactionRestoreUse')}
                    value={effect.restoreUse}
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

      {effect.effectKind === 'burst' && (
        <>
          <div className="field-row">
            <Field label={t('ui.artifact.reactionBurstRadius')}>
              <input
                type="number"
                min={5}
                max={300}
                value={effect.burstRadius}
                data-testid="artifact-reaction-burst-radius"
                aria-label={t('ui.artifact.reactionBurstRadius')}
                onChange={(e) => onChange({ burstRadius: clampInt(e.target.value, 5, 300, 10) })}
              />
            </Field>
            <Field label={t('ui.potion.dice')}>
              <input
                value={effect.damageDice}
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
                value={effect.damageType}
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
              checked={effect.saveEnabled}
              onChange={(saveEnabled) => onChange({ saveEnabled })}
            >
              {t('ui.artifact.reactionSaveEnabled')}
            </CheckboxRow>
          </div>
          {effect.saveEnabled && (
            <div className="field-row">
              <Field label={t('ui.potion.save')}>
                <select
                  data-testid="artifact-reaction-burst-save-ability"
                  aria-label={t('ui.potion.save')}
                  value={effect.saveAbility}
                  onChange={(e) =>
                    onChange({ saveAbility: e.target.value as ArtifactReactionEffectDraft['saveAbility'] })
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
                  value={effect.saveDc}
                  data-testid="artifact-reaction-burst-save-dc"
                  aria-label={t('ui.potion.dc')}
                  onChange={(e) => onChange({ saveDc: e.target.value })}
                />
              </Field>
              <CheckboxRow
                className="inline"
                checked={effect.saveHalf}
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

      {effect.effectKind === 'summon' && (
        <div className="field-row">
          <Field label={t('ui.artifact.reactionSummonCreature')}>
            <select
              data-testid="artifact-reaction-summon-creature"
              aria-label={t('ui.artifact.reactionSummonCreature')}
              value={effect.summonLibraryItemId}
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
              {effect.summonLibraryItemId &&
                !library.some(
                  (item) => item.id === effect.summonLibraryItemId && !item.isPlayerToken
                ) && (
                  <option value={effect.summonLibraryItemId}>
                    {t('ui.artifact.reactionSummonMissing')}
                  </option>
                )}
            </select>
          </Field>
        </div>
      )}

      {effect.effectKind === 'empowerNextAttack' && (
        <>
          <div className="field-row">
            <CheckboxRow
              className="inline"
              checked={effect.hasDamage}
              onChange={(hasDamage) => onChange({ hasDamage })}
            >
              {t('ui.artifact.reactionEmpowerDamage')}
            </CheckboxRow>
            <CheckboxRow
              className="inline"
              checked={effect.powerAdvantage}
              onChange={(powerAdvantage) => onChange({ powerAdvantage })}
            >
              {t('ui.artifact.reactionPowerAdvantage')}
            </CheckboxRow>
          </div>
          {effect.hasDamage && (
            <div className="field-row">
              <Field label={t('ui.potion.dice')}>
                <input
                  value={effect.damageDice}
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
                  value={effect.damageType}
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
                value={effect.powerAttackBonus}
                placeholder="+2 или 1d4"
                data-testid="artifact-reaction-power-attack-bonus"
                aria-label={t('ui.artifact.reactionPowerAttackBonus')}
                onChange={(e) => onChange({ powerAttackBonus: e.target.value })}
              />
            </Field>
          </div>
        </>
      )}

    </>
  );
}
