import type { FeatureChoice } from '../domain/feature';
import type { ClassLevel } from '../domain/sheet';
import { clampLevel } from './classes';

/** Природный орден друида (XPHB, 1 уровень): выбор роли на листе персонажа. */
export const PRIMAL_ORDER_KEY = 'druid:primalOrder';
export const PRIMAL_ORDER_OPTIONS = ['magician', 'warden'] as const;
export type PrimalOrder = (typeof PRIMAL_ORDER_OPTIONS)[number];

/** Есть ли у персонажа друид 1+ уровня. */
export function primalOrderAvailable(classes: ClassLevel[]): boolean {
  const entry = classes.find((c) => c.className === 'druid');
  return !!entry && clampLevel(entry.level) >= 1;
}

/** Выбранный природный орден из `FeatureChoice` (`kind: 'featureOption'`). */
export function primalOrderOf(choices?: FeatureChoice[]): PrimalOrder | undefined {
  const chosen = (choices ?? []).find(
    (c) => c.kind === 'featureOption' && c.key === PRIMAL_ORDER_KEY
  )?.list;
  return PRIMAL_ORDER_OPTIONS.find((order) => order === chosen);
}

/** Маг: +1 заговор друида к лимиту известных заговоров. */
export function primalOrderCantripBonus(choices: FeatureChoice[] | undefined, className: string): number {
  return className === 'druid' && primalOrderOf(choices) === 'magician' ? 1 : 0;
}
