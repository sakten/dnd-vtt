import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeSocket, type EmittedEvent } from '../test/fixtures';
import { useGameStore } from '../store/useGameStore';
import PromptHost from './PromptHost';

let emitted: EmittedEvent[] = [];

beforeEach(() => {
  const { socket, emitted: list } = fakeSocket();
  emitted = list;
  useGameStore.setState({
    socket,
    promptOffer: {
      kind: 'leap',
      id: 'leap1',
      mapId: 'm1',
      casterId: 't1',
      casterName: 'Волшебник',
      spellKey: 'XPHB:Chromatic Orb',
      spellName: 'Chromatic Orb',
      sourceTokenId: 't2',
      leapsLeft: 1,
      candidates: [{ id: 't3', name: 'Гоблин' }],
      active: true,
      expiresAt: Date.now() + 30_000,
    },
  });
  localStorage.clear();
});

describe('PromptHost', () => {
  it('рендерит окно отскока без списка целей и отправляет prompt:respond при отказе', () => {
    render(<PromptHost />);
    expect(screen.queryByRole('button', { name: 'Гоблин' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Не отскакивать' }));
    expect(emitted).toEqual([
      { event: 'prompt:respond', payload: { id: 'leap1', response: { kind: 'leap', targetId: null } } },
    ]);
    expect(useGameStore.getState().promptOffer).toBeNull();
  });
});
