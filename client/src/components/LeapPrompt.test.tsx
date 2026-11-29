import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PromptOffer } from 'shared';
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
  it('выбор цели отдаёт id цели', () => {
    const onRespond = vi.fn();
    render(<LeapPrompt offer={offer} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: 'Гоблин' }));
    expect(onRespond).toHaveBeenCalledWith('t3');
  });

  it('«Не отскакивать» отдаёт null', () => {
    const onRespond = vi.fn();
    render(<LeapPrompt offer={offer} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole('button', { name: 'Не отскакивать' }));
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
