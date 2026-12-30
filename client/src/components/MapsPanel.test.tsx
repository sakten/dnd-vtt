import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSocket, makeMap, makeScene, type EmittedEvent } from '../test/fixtures';
import { useGameStore } from '../store/useGameStore';
import MapsPanel from './MapsPanel';

vi.mock('../lib/api', () => ({
  uploadImage: vi.fn(async () => '/uploads/map.png'),
  readImageSize: vi.fn(async () => ({ width: 100, height: 200 })),
}));
vi.mock('../lib/gridDetectImage', () => ({
  detectGridFromUrl: vi.fn(async () => null),
}));

let emitted: EmittedEvent[] = [];

const last = (event: string) => emitted.filter((e) => e.event === event).at(-1)?.payload;

function setup(role: 'dm' | 'player' = 'dm') {
  const fake = fakeSocket();
  emitted = fake.emitted;
  const maps = [
    { ...makeMap('m1', []), name: 'Карта 1' },
    { ...makeMap('m2', []), name: 'Карта 2' },
  ];
  useGameStore.setState({
    socket: fake.socket,
    selfId: 'p1',
    role,
    testMode: false,
    scene: makeScene(maps, 'm1'),
    viewMapId: 'm1',
    optionalRules: { surrounded: false, fogSight: 0 },
  });
}

beforeEach(() => {
  localStorage.clear();
});

describe('MapsPanel', () => {
  it('игрок переключает карту, но не видит DM-кнопок', () => {
    setup('player');
    render(<MapsPanel />);

    expect(screen.queryByTitle('Добавить карту')).toBeNull();
    expect(screen.queryByTitle('Перенести всех игроков на эту карту')).toBeNull();
    expect(screen.queryByTitle('Удалить карту')).toBeNull();
    expect(screen.getAllByTestId('map-item')).toHaveLength(2);

    fireEvent.click(screen.getByText('Карта 2'));
    expect(useGameStore.getState().viewMapId).toBe('m2');
  });

  it('прокручивает список к активной карте при переключении', () => {
    const scrollIntoView = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      setup('player');
      render(<MapsPanel />);
      scrollIntoView.mockClear();

      fireEvent.click(screen.getByText('Карта 2'));
      expect(scrollIntoView).toHaveBeenCalled();
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it('DM переименовывает карту по двойному клику', () => {
    setup();
    render(<MapsPanel />);

    fireEvent.doubleClick(screen.getByText('Карта 1'));
    const input = screen.getByDisplayValue('Карта 1');
    fireEvent.change(input, { target: { value: 'Подземелье' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(last('map:rename')).toEqual({ id: 'm1', name: 'Подземелье' });
  });

  it('DM переносит и удаляет карту', () => {
    setup();
    render(<MapsPanel />);

    fireEvent.click(screen.getAllByTestId('map-bring')[0]!);
    expect(last('map:bring:request')).toBe('m1');

    fireEvent.click(screen.getAllByTitle('Удалить карту')[1]!);
    expect(last('map:remove')).toBe('m2');
  });

  it('сворачивает список и запоминает состояние', () => {
    setup();
    const { rerender } = render(<MapsPanel />);

    fireEvent.click(screen.getByTitle('Свернуть'));
    expect(screen.queryByTestId('map-item')).toBeNull();
    expect(localStorage.getItem('vtt-maps-panel')).toBe('collapsed');
    expect(screen.getByTitle('Развернуть')).toBeInTheDocument();

    rerender(<MapsPanel />);
    expect(screen.queryByTestId('map-item')).toBeNull();
  });

  it('загружает карту и добавляет её с размерами', async () => {
    setup();
    const { container } = render(<MapsPanel />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['map'], 'dungeon.png', { type: 'image/png' });

    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(last('map:add')).toMatchObject({
      name: 'dungeon',
      url: '/uploads/map.png',
      width: 100,
      height: 200,
    }));
  });

  it('показывает подсказку при пустом списке', () => {
    setup();
    useGameStore.setState({ scene: makeScene([], null) });
    render(<MapsPanel />);
    expect(screen.getByText('Добавьте карту')).toBeInTheDocument();
  });
});
