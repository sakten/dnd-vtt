import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PromptOffer } from 'shared/domain';
import DamageRerollPrompt from './DamageRerollPrompt';

const offer: Extract<PromptOffer, { kind: 'damageReroll' }> = {
  kind: 'damageReroll',
  id: 'dmg1',
  mapId: 'm1',
  casterId: 't1',
  casterName: 'Сорк',
  spellName: 'Chromatic Orb',
  dice: [
    { term: 0, index: 0, sides: 8, value: 5 },
    { term: 0, index: 1, sides: 8, value: 5 },
    { term: 0, index: 2, sides: 8, value: 2 },
  ],
  maxDice: 2,
  cost: 1,
  points: 3,
  active: true,
  expiresAt: Date.now() + 30_000,
};

describe('DamageRerollPrompt', () => {
  it('выбирает не больше maxDice и отдаёт выбранные кубы', () => {
    const onRespond = vi.fn();
    render(<DamageRerollPrompt offer={offer} onRespond={onRespond} />);
    const dice = screen.getAllByRole('button', { name: /^5d8$/ });
    expect(dice).toHaveLength(2);
    fireEvent.click(dice[0]!);
    fireEvent.click(dice[1]!);
    fireEvent.click(screen.getByRole('button', { name: /^2d8$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Перебросить · 1 ОЧ' }));
    expect(onRespond).toHaveBeenCalledWith([
      { term: 0, index: 0 },
      { term: 0, index: 1 },
    ]);
  });

  it('«Оставить» отдаёт null', () => {
    const onRespond = vi.fn();
    render(<DamageRerollPrompt offer={offer} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: 'Оставить' }));
    expect(onRespond).toHaveBeenCalledWith(null);
  });
});
