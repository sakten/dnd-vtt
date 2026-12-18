import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet } from 'shared';
import { makeToken } from '../test/fixtures';
import LoadoutPanel from './LoadoutPanel';

describe('LoadoutPanel: пикер рук', () => {
  it('отмечает текущее оружие; щит показывается из инвентаря и не предлагается в пикере', () => {
    const sheet = normalizeSheet({
      name: 'Тест',
      attacks: [
        { id: 'a1', name: 'Меч', hit: 'd20+3', damage: '1d8+1', rangeType: 'melee', rangeNormal: 5, rangeLong: 0 },
        { id: 'a2', name: 'Кинжал', hit: 'd20+3', damage: '1d4+1', rangeType: 'melee', rangeNormal: 5, rangeLong: 0 },
      ],
      hands: { right: 'a1' },
      inventory: [{ id: 'sh', key: 'XPHB:Shield', equipped: true }],
    });
    const { container } = render(
      <LoadoutPanel token={makeToken('t1', {})} sheet={sheet} onChange={vi.fn()} />
    );
    const hands = container.querySelectorAll<HTMLButtonElement>('.ap-hand');
    expect(hands).toHaveLength(2);
    expect(hands[1]!.getAttribute('data-tip')).toContain('Щит');

    fireEvent.click(hands[0]!);
    const sword = screen.getByRole('button', { name: 'Меч' });
    expect(sword.getAttribute('aria-pressed')).toBe('true');
    expect(sword.classList.contains('selected')).toBe(true);
    expect(screen.getByRole('button', { name: 'Кинжал' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('button', { name: /Щит/ })).toBeNull();

    fireEvent.click(hands[1]!);
    expect(screen.getByRole('button', { name: 'Меч' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: /Убрать/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: /Щит/ })).toBeNull();
  });

  it('AC в панели считается по броне и щиту в авто-режиме', () => {
    const sheet = normalizeSheet({
      name: 'Тест',
      ac: '10',
      acManual: false,
      abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 },
      inventory: [
        { id: 'a', key: 'XPHB:Leather Armor', equipped: true },
        { id: 's', key: 'XPHB:Shield', equipped: true },
      ],
    });
    const { container } = render(
      <LoadoutPanel token={makeToken('t1', {})} sheet={sheet} onChange={vi.fn()} />
    );
    expect(container.querySelector('.ap-vital.ac')?.textContent).toContain('15'); // 11 + 2 + 2
  });
});
