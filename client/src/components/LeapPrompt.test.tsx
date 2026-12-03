import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PromptOffer } from 'shared/domain';
import LeapPrompt from './LeapPrompt';

const offer: Extract<PromptOffer, { kind: 'leap' }> = {
  kind: 'leap',
  id: 'leap1',
  mapId: 'm1',
  casterId: 't1',
  casterName: 'Волшебник',
  spellKey: 'XPHB:Chromatic Orb',
  spellName: 'Chromatic Orb',
  sourceTokenId: 't2',
  leapsLeft: 1,
  candidates: [
    { id: 't3', name: 'Гоблин' },
    { id: 't4', name: 'Орк' },
  ],
  active: true,
  expiresAt: Date.now() + 30_000,
};

describe('LeapPrompt', () => {
  it('не рисует список целей, а подсказывает выбрать цель на карте', () => {
    render(<LeapPrompt offer={offer} onRespond={vi.fn()} />);
    expect(screen.getByText('Кликните по подсвеченной цели на карте.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Гоблин' })).toBeNull();
    expect(screen.getByText(/Отскоков осталось/)).toBeInTheDocument();
  });

  it('«Не отскакивать» отдаёт null', () => {
    const onRespond = vi.fn();
    render(<LeapPrompt offer={offer} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: 'Не отскакивать' }));
    expect(onRespond).toHaveBeenCalledWith(null);
  });

  it('Escape отказывается от отскока', () => {
    const onRespond = vi.fn();
    render(<LeapPrompt offer={offer} onRespond={onRespond} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onRespond).toHaveBeenCalledWith(null);
  });

  it('рикошет при промахе: свои подписи и без счётчика отскоков', () => {
    render(<LeapPrompt offer={{ ...offer, reason: 'miss' }} onRespond={vi.fn()} />);
    expect(screen.getByText('Рикошет заклинания')).toBeInTheDocument();
    expect(screen.getByText('Кость раскололась — выберите другую цель.')).toBeInTheDocument();
    expect(screen.queryByText(/Отскоков осталось/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Не рикошетить' })).toBeInTheDocument();
  });
});
