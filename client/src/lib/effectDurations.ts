import type { EffectDuration } from 'shared/domain';
import type { MessageKey } from '../i18n';

/** Варианты длительности эффекта (общие для способностей монстров и реакций предметов). */
export const EFFECT_DURATION_OPTIONS: { key: string; label: MessageKey; duration: EffectDuration }[] = [
  { key: 'turnSource', label: 'ui.ability.duration.turnSource', duration: { type: 'endOfTurn', of: 'source' } },
  { key: 'turnTarget', label: 'ui.ability.duration.turnTarget', duration: { type: 'endOfTurn', of: 'target' } },
  {
    key: 'turnSourceEnd',
    label: 'ui.ability.duration.turnSourceEnd',
    duration: { type: 'endOfTurn', of: 'source', timing: 'end' },
  },
  {
    key: 'untilSaveEnd',
    label: 'ui.ability.duration.untilSaveEnd',
    duration: { type: 'untilSave', ability: 'con', dc: 0, timing: 'end' },
  },
  {
    key: 'untilSaveStart',
    label: 'ui.ability.duration.untilSaveStart',
    duration: { type: 'untilSave', ability: 'con', dc: 0, timing: 'start' },
  },
  { key: 'round1', label: 'ui.ability.duration.round1', duration: { type: 'rounds', rounds: 1 } },
  { key: 'minute', label: 'ui.ability.duration.minute', duration: { type: 'rounds', rounds: 10 } },
  { key: 'permanent', label: 'ui.ability.duration.permanent', duration: { type: 'permanent' } },
];

export const EFFECT_DURATION_KEYS = EFFECT_DURATION_OPTIONS.map((option) => option.key);

export function effectDurationKey(duration: EffectDuration | undefined): string {
  // `timing: 'start'` совпадает с поведением по умолчанию (снятие в начале хода) — одна каноническая форма.
  if (duration?.type === 'endOfTurn' && duration.timing === 'start') {
    return duration.of === 'source' ? 'turnSource' : 'turnTarget';
  }
  return (
    EFFECT_DURATION_OPTIONS.find((option) => JSON.stringify(option.duration) === JSON.stringify(duration))?.key ??
    'turnTarget'
  );
}

export function effectDurationByKey(key: string): EffectDuration {
  return (
    EFFECT_DURATION_OPTIONS.find((option) => option.key === key)?.duration ?? { type: 'rounds', rounds: 1 }
  );
}
