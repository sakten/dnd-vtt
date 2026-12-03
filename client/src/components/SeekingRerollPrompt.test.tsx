import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PromptOffer } from 'shared/domain';
import SeekingRerollPrompt from './SeekingRerollPrompt';

const offer: Extract<PromptOffer, { kind: 'seekingReroll' }> = {
  kind: 'seekingReroll',
  id: 'seek1',
  mapId: 'm1',
  casterId: 't1',
  casterName: 'Сорк',
  spellName: 'Fire Bolt',
  targetName: 'Гоблин',
  attackTotal: 8,
  targetAc: 15,
  cost: 1,
  points: 4,
  active: true,
  expiresAt: Date.now() + 30_000,
};

describe('SeekingRerollPrompt', () => {
  it('перебрасывает промах за 1 ОЧ', () => {
    const onRespond = vi.fn();
    render(<SeekingRerollPrompt offer={offer} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: 'Перебросить · 1 ОЧ' }));
    expect(onRespond).toHaveBeenCalledWith(true);
  });

  it('«Оставить промах» отдаёт false', () => {
    const onRespond = vi.fn();
    render(<SeekingRerollPrompt offer={offer} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: 'Оставить промах' }));
    expect(onRespond).toHaveBeenCalledWith(false);
  });

  it('без ОЧ переброс недоступен', () => {
    render(<SeekingRerollPrompt offer={{ ...offer, points: 0 }} onRespond={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Перебросить · 1 ОЧ' })).toBeDisabled();
    expect(screen.getByText('Недостаточно очков чародейства')).toBeInTheDocument();
  });
});
