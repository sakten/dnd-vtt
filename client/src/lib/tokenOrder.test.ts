import { describe, expect, it } from 'vitest';
import { makeToken } from '../test/fixtures';
import { tokensInDrawOrder } from './tokenOrder';

describe('tokensInDrawOrder', () => {
  it('крупные токены рисуются под мелкими, чтобы не перекрывать соседей', () => {
    const small = makeToken('a', { cells: 1 });
    const large = makeToken('b', { cells: 2 });
    const huge = makeToken('c', { cells: 3 });
    expect(tokensInDrawOrder([small, large, huge]).map((t) => t.id)).toEqual(['c', 'b', 'a']);
  });

  it('внутри одного размера сохраняет исходный порядок', () => {
    const first = makeToken('a', { cells: 1 });
    const second = makeToken('b', { cells: 1 });
    const big = makeToken('c', { cells: 2 });
    expect(tokensInDrawOrder([first, big, second]).map((t) => t.id)).toEqual(['c', 'a', 'b']);
  });
});
