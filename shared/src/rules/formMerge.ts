import type { ConditionInstance } from '../domain/effects';
import type { CharacterSheet } from '../domain/sheet';
import { normalizeSheet } from '../normalize/sheet';
import type { InventoryNormalizeOptions } from '../normalize/items';

/** Глубокое сравнение простых данных (объекты/массивы/примитивы). */
export function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const other = b as unknown[];
    return a.length === other.length && a.every((item, index) => valuesEqual(item, other[index]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => key in right && valuesEqual(left[key], right[key]));
}

function conditionKey(condition: ConditionInstance): string {
  if (condition.effectId) return `effect:${condition.effectId}`;
  return `key:${condition.key}:${condition.sourceId ?? ''}:${condition.sourceKey ?? ''}:${condition.level ?? ''}`;
}

/**
 * Три-сторонний merge условий: `base` — снимок при открытии формы,
 * `mine` — черновик игрока, `theirs` — актуальное состояние сервера.
 * Изменения сервера по нетронутым условиям сохраняются.
 */
export function mergeConditions(
  base: ConditionInstance[],
  mine: ConditionInstance[],
  theirs: ConditionInstance[]
): ConditionInstance[] {
  const baseByKey = new Map(base.map((condition) => [conditionKey(condition), condition]));
  const mineByKey = new Map(mine.map((condition) => [conditionKey(condition), condition]));
  const result: ConditionInstance[] = [];
  const seen = new Set<string>();

  for (const current of theirs) {
    const key = conditionKey(current);
    const before = baseByKey.get(key);
    const draft = mineByKey.get(key);
    if (before && !draft) continue; // снято в черновике
    const next = before && draft && valuesEqual(before, draft) ? current : draft ?? current;
    result.push(next);
    seen.add(key);
  }

  for (const draft of mine) {
    const key = conditionKey(draft);
    if (seen.has(key)) continue;
    const before = baseByKey.get(key);
    // Условие добавлено игроком или изменено, пока сервер его уже снял.
    if (!before || !valuesEqual(before, draft)) {
      result.push(draft);
      seen.add(key);
    }
  }

  return result;
}

/**
 * Три-сторонний merge листа: к `current` применяются только ключи,
 * которые игрок изменил относительно `base`. Остальные поля (включая
 * правки другой вкладки) остаются как есть.
 */
export function mergeSheetDraft(
  current: CharacterSheet,
  base: Partial<CharacterSheet>,
  draft: Partial<CharacterSheet>,
  opts: InventoryNormalizeOptions = {}
): CharacterSheet {
  const merged = { ...current } as Record<string, unknown>;
  const keys = new Set([...Object.keys(base), ...Object.keys(draft)]);
  for (const key of keys) {
    const before = (base as Record<string, unknown>)[key];
    const next = (draft as Record<string, unknown>)[key];
    if (valuesEqual(before, next)) continue;
    if (next === undefined) delete merged[key];
    else merged[key] = next;
  }
  return normalizeSheet(merged as Partial<CharacterSheet>, opts);
}
