import { describe, expect, it } from 'vitest';
import { mergeSectionOrder, moveInSection, orderByCustom, parsePanelOrder } from './usePanelOrder';

describe('порядок кнопок панели действий', () => {
  it('читает только строковые id и терпит битое значение', () => {
    expect(parsePanelOrder('["a",1,null,"b"]')).toEqual(['a', 'b']);
    expect(parsePanelOrder('{oops')).toEqual([]);
    expect(parsePanelOrder(null)).toEqual([]);
  });

  it('переставляет элемент до/после цели', () => {
    expect(moveInSection(['a', 'b', 'c', 'd'], 'a', 'c', true)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveInSection(['a', 'b', 'c', 'd'], 'd', 'b', false)).toEqual(['a', 'd', 'b', 'c']);
    expect(moveInSection(['a', 'b'], 'a', 'a', true)).toEqual(['a', 'b']);
  });

  it('сортирует по сохранённому порядку, незнакомые оставляет в конце', () => {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(orderByCustom(items, ['c', 'a']).map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });

  it('меняет места только элементов видимой секции', () => {
    expect(mergeSectionOrder(['a', 'x', 'b', 'y', 'c'], ['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual([
      'c',
      'x',
      'a',
      'y',
      'b',
    ]);
  });

  it('добавляет новые элементы секции в конец общего порядка', () => {
    expect(mergeSectionOrder(['a'], ['a', 'b'], ['b', 'a'])).toEqual(['b', 'a']);
  });
});
