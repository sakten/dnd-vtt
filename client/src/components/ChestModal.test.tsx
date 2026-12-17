import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { CHEST_SLOTS, type ChestContents } from 'shared/domain';
import { ITEMS } from 'shared/rules';
import { fakeSocket, makeMap, makeScene, type EmittedEvent } from '../test/fixtures';
import { useGameStore } from '../store/useGameStore';
import ChestModal from './ChestModal';

const potion = ITEMS.find((item) => item.consumable === 'potion')!;
const gear = ITEMS.find((item) => !item.consumable)!;

let emitted: EmittedEvent[] = [];

function contents(): ChestContents {
  const out: ChestContents = Array.from({ length: CHEST_SLOTS }, () => null);
  out[0] = { id: 's1', key: potion.key, qty: 3 };
  out[1] = { id: 's2', key: gear.key };
  return out;
}

beforeEach(() => {
  const fake = fakeSocket();
  emitted = fake.emitted;
  const map = makeMap('m1');
  map.chests = [{ id: 'c1', x: 75, y: 75, open: true }];
  useGameStore.setState({
    socket: fake.socket,
    scene: makeScene([map], 'm1'),
    viewMapId: 'm1',
    role: 'player',
    testMode: false,
    selfId: 'p1',
    customItems: [],
    chestModal: { mapId: 'm1', chestId: 'c1', contents: contents(), busy: false },
  });
});

describe('ChestModal', () => {
  it('показывает сетку 4×4, стопки и кнопки «Забрать»/«Забрать всё»', () => {
    render(<ChestModal />);
    expect(screen.getByTestId('chest-modal')).toBeInTheDocument();
    expect(screen.getAllByTestId('chest-slot')).toHaveLength(2);
    expect(screen.getAllByTestId('chest-slot-empty')).toHaveLength(CHEST_SLOTS - 2);

    fireEvent.click(screen.getAllByTestId('chest-take-item')[0]!);
    expect(emitted.at(-1)).toEqual({
      event: 'chest:take',
      payload: { mapId: 'm1', chestId: 'c1', itemId: 's1' },
    });
  });

  it('«Забрать всё» шлёт chest:take с all: true', () => {
    render(<ChestModal />);
    fireEvent.click(screen.getByTestId('chest-take-all'));
    expect(emitted.at(-1)).toEqual({
      event: 'chest:take',
      payload: { mapId: 'm1', chestId: 'c1', all: true },
    });
  });

  it('DM: убирает предмет из сундука', () => {
    useGameStore.setState({ role: 'dm' });
    render(<ChestModal />);

    expect(screen.queryByTestId('chest-take-all')).toBeNull();
    fireEvent.click(screen.getAllByTestId('chest-remove-item')[0]!);
    expect(emitted.at(-1)).toEqual({
      event: 'chest:removeItem',
      payload: { mapId: 'm1', chestId: 'c1', itemId: 's1' },
    });
  });

  it('DM: открывает/закрывает сундук и кладёт предмет из каталога с количеством', () => {
    useGameStore.setState({ role: 'dm' });
    render(<ChestModal />);

    fireEvent.click(screen.getByTestId('chest-modal-toggle'));
    expect(emitted.at(-1)).toEqual({
      event: 'chest:toggle',
      payload: { mapId: 'm1', chestId: 'c1' },
    });

    fireEvent.click(screen.getByTestId('chest-add-item'));
    expect(screen.getByTestId('chest-picker')).toBeInTheDocument();
    const search = screen.getByTestId('chest-search');
    fireEvent.change(search, { target: { value: potion.key } });
    fireEvent.change(screen.getByTestId('chest-qty-input'), { target: { value: '3' } });
    const option = document.querySelector<HTMLButtonElement>(
      `[data-testid="chest-catalog-option"][data-key="${potion.key.replace(/"/g, '\\"')}"]`
    );
    expect(option).not.toBeNull();
    fireEvent.click(option!);
    expect(emitted.at(-1)).toEqual({
      event: 'chest:put',
      payload: { mapId: 'm1', chestId: 'c1', itemKey: potion.key, qty: 3 },
    });
  });
});
