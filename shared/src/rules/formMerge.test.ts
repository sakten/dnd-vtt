import { describe, expect, it } from 'vitest';
import type { ConditionInstance } from '../domain/effects';
import { normalizeSheet } from '../normalize/sheet';
import { mergeConditions, mergeSheetDraft, valuesEqual } from './formMerge';

const prone = (rounds: number | null = null): ConditionInstance => ({ key: 'prone', name: 'Сбит с ног', rounds });
const frightened: ConditionInstance = { key: 'frightened', name: 'Испуган', rounds: 2 };
const poisoned: ConditionInstance = { key: 'poisoned', name: 'Отравлен', rounds: null };

describe('valuesEqual', () => {
  it('сравнивает вложенные объекты и массивы', () => {
    expect(valuesEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(valuesEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] })).toBe(false);
    expect(valuesEqual(undefined, null)).toBe(false);
  });
});

describe('mergeConditions', () => {
  it('сохраняет условия, добавленные сервером, и правки игрока', () => {
    const merged = mergeConditions([prone()], [prone(), frightened], [prone(), poisoned]);
    expect(merged.map((c) => c.key).sort()).toEqual(['frightened', 'poisoned', 'prone']);
  });

  it('снятие условия игроком важнее серверного состояния', () => {
    expect(mergeConditions([prone()], [], [prone()])).toEqual([]);
  });

  it('правка условия игроком важнее серверной версии', () => {
    const merged = mergeConditions([prone(1)], [prone(3)], [prone(2)]);
    expect(merged).toEqual([prone(3)]);
  });

  it('добавление игрока не теряется', () => {
    expect(mergeConditions([], [frightened], [poisoned]).map((c) => c.key).sort()).toEqual([
      'frightened',
      'poisoned',
    ]);
  });
});

describe('mergeSheetDraft', () => {
  const current = normalizeSheet({
    name: 'Текущее',
    speed: 40,
    race: { key: 'XPHB:Goliath' },
  });

  it('применяет только изменённые поля, чужие правки сохраняет', () => {
    const base = normalizeSheet({ name: 'База', speed: 30, race: { key: 'XPHB:Goliath' } });
    const draft = normalizeSheet({ name: 'Новое', speed: 30, race: { key: 'XPHB:Goliath' } });
    const merged = mergeSheetDraft(current, base, draft);
    expect(merged.name).toBe('Новое');
    expect(merged.speed).toBe(40);
    expect(merged.race).toEqual({ key: 'XPHB:Goliath' });
  });

  it('удаляет опциональное поле, если в черновике его нет', () => {
    const base = normalizeSheet({ name: 'База', race: { key: 'XPHB:Goliath' } });
    const draft = normalizeSheet({ name: 'База' });
    const merged = mergeSheetDraft(current, base, draft);
    expect(merged.race).toBeUndefined();
  });

  it('не трогает поле, если черновик совпадает с базой', () => {
    const base = normalizeSheet({ name: 'База', speed: 30 });
    const draft = normalizeSheet({ name: 'База', speed: 30 });
    expect(mergeSheetDraft(current, base, draft).speed).toBe(40);
  });
});
