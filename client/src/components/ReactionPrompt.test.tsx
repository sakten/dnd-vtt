import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactionOffer } from 'shared/domain';
import { useGameStore } from '../store/useGameStore';
import ReactionPrompt from './ReactionPrompt';

const realRespond = useGameStore.getState().respondReaction;
const realSkip = useGameStore.getState().forceSkipReaction;

const offer: ReactionOffer = {
  id: 'r1',
  mapId: 'm1',
  trigger: 'attackHit',
  tokenId: 't1',
  tokenName: 'Гоблин',
  sourceName: 'Паладин',
  options: [{ id: 'feature:parry', name: 'Парирование', kind: 'feature' }],
  active: true,
  expiresAt: Date.now() + 30_000,
};

describe('ReactionPrompt', () => {
  beforeEach(() => {
    useGameStore.setState({
      reactionOffer: null,
      role: 'player',
      testMode: false,
      respondReaction: realRespond,
      forceSkipReaction: realSkip,
    });
  });

  it('реактор выбирает вариант окна', () => {
    const respond = vi.fn();
    useGameStore.setState({ reactionOffer: offer, respondReaction: respond });
    render(<ReactionPrompt />);

    expect(screen.getByRole('dialog', { name: 'Окно реакции' })).toBeInTheDocument();
    expect(screen.getByText('Паладин: попадание по нему')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Парирование' }));
    expect(respond).toHaveBeenCalledWith('r1', 'feature:parry');
  });

  it('зритель видит ожидание без вариантов', () => {
    useGameStore.setState({ reactionOffer: { ...offer, active: false, options: [] } });
    render(<ReactionPrompt />);

    expect(screen.getByText('Гоблин реагирует…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Парирование' })).toBeNull();
  });

  it('DM может пропустить окно, игрок — нет', () => {
    const skip = vi.fn();
    useGameStore.setState({ reactionOffer: offer, forceSkipReaction: skip });
    const { unmount } = render(<ReactionPrompt />);
    expect(screen.queryByRole('button', { name: 'Пропустить' })).toBeNull();
    unmount();

    useGameStore.setState({ role: 'dm' });
    render(<ReactionPrompt />);
    fireEvent.click(screen.getByRole('button', { name: 'Пропустить' }));
    expect(skip).toHaveBeenCalledWith('r1');
  });
});
