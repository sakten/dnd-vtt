import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Wall } from 'shared/domain';
import { fakeSocket, makeMap, makeScene } from '../test/fixtures';
import { useGameStore } from '../store/useGameStore';
import WallsPanel from './WallsPanel';

const detected: Wall[] = [
  { id: 'w1', kind: 'wall', x1: 0, y1: 0, x2: 50, y2: 0 },
  { id: 'w2', kind: 'door', x1: 50, y1: 0, x2: 100, y2: 0 },
];

const mocks = vi.hoisted(() => ({
  loadWallAnalysis: vi.fn(async () => ({})),
  detectWallsInAnalysis: vi.fn(() => [] as Wall[]),
}));
vi.mock('../lib/wallDetectImage', () => mocks);

function setup(url = 'map.png') {
  const fake = fakeSocket();
  const map = makeMap('m1', []);
  map.url = url;
  useGameStore.setState({
    socket: fake.socket,
    scene: makeScene([map]),
    viewMapId: 'm1',
    wallsMode: { active: true, tool: 'wall', start: null },
    wallCandidates: null,
    optionalRules: { surrounded: false, fogSight: 0 },
  });
}

beforeEach(() => {
  mocks.loadWallAnalysis.mockClear();
  mocks.detectWallsInAnalysis.mockClear();
  mocks.detectWallsInAnalysis.mockReturnValue(detected);
});

describe('WallsPanel', () => {
  it('переключает инструмент и завершает режим', () => {
    setup();
    render(<WallsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Дверь' }));
    expect(useGameStore.getState().wallsMode.tool).toBe('door');

    fireEvent.click(screen.getByRole('button', { name: 'Стеклянная стена' }));
    expect(useGameStore.getState().wallsMode.tool).toBe('window');

    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
    expect(useGameStore.getState().wallsMode.active).toBe(false);
  });

  it('находит стены, применяет и отменяет кандидатов', async () => {
    setup();
    render(<WallsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Найти стены' }));
    await waitFor(() => expect(screen.getByText('Найдено: стен 1, дверей 1')).toBeInTheDocument());
    expect(mocks.loadWallAnalysis).toHaveBeenCalledWith('map.png');
    expect(mocks.detectWallsInAnalysis).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));
    expect(useGameStore.getState().scene.maps[0]!.walls).toHaveLength(2);
    expect(screen.getByText('Добавлено сегментов: 2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Применить' })).toBeNull();
  });

  it('очищает все стены', () => {
    setup();
    useGameStore.setState({
      scene: {
        ...useGameStore.getState().scene,
        maps: [{ ...useGameStore.getState().scene.maps[0]!, walls: detected }],
      },
    });
    render(<WallsPanel />);

    fireEvent.click(screen.getByTitle('Убрать все стены на карте'));
    expect(useGameStore.getState().scene.maps[0]!.walls).toEqual([]);
  });

  it('без карты поиск недоступен', () => {
    setup();
    useGameStore.setState({ scene: makeScene([], null), viewMapId: null });
    render(<WallsPanel />);
    expect(screen.getByRole('button', { name: 'Найти стены' })).toBeDisabled();
  });
});
