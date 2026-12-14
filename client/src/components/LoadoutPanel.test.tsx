import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet } from 'shared';
import { HANDS_SHIELD } from 'shared/rules';
import { makeToken } from '../test/fixtures';
import LoadoutPanel from './LoadoutPanel';

describe('LoadoutPanel: пикер рук', () => {
  it('отмечает текущее оружие и щит в выбранной руке', () => {
    const sheet = normalizeSheet({
      name: 'Тест',
      attacks: [
        { id: 'a1', name: 'Меч', hit: 'd20+3', damage: '1d8+1', rangeType: 'melee', rangeNormal: 5, rangeLong: 0 },
        { id: 'a2', name: 'Кинжал', hit: 'd20+3', damage: '1d4+1', rangeType: 'melee', rangeNormal: 5, rangeLong: 0 },
      ],
      hands: { right: 'a1', left: HANDS_SHIELD },
    });
    const { container } = render(
      <LoadoutPanel token={makeToken('t1', {})} sheet={sheet} onChange={vi.fn()} />
    );
    const hands = container.querySelectorAll<HTMLButtonElement>('.ap-hand');
    expect(hands).toHaveLength(2);

    fireEvent.click(hands[0]!);
    const sword = screen.getByRole('button', { name: 'Меч' });
    expect(sword.getAttribute('aria-pressed')).toBe('true');
    expect(sword.classList.contains('selected')).toBe(true);
    expect(screen.getByRole('button', { name: /Щит/ }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Кинжал' }).getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(hands[1]!);
    const shield = screen.getByRole('button', { name: /Щит/ });
    expect(shield.getAttribute('aria-pressed')).toBe('true');
    expect(shield.classList.contains('selected')).toBe(true);
    expect(screen.getByRole('button', { name: 'Меч' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: /Убрать/ }).getAttribute('aria-pressed')).toBe('false');
  });
});
