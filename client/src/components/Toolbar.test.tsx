import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { emptyCombatState } from 'shared/domain';
import { fakeSocket, makeMap, makeScene, type EmittedEvent } from '../test/fixtures';
import { useGameStore } from '../store/useGameStore';
import Toolbar from './Toolbar';

let emitted: EmittedEvent[] = [];

const last = (event: string) => emitted.filter((e) => e.event === event).at(-1)?.payload;

function setup(opts: { role?: 'dm' | 'player'; testMode?: boolean; combat?: boolean } = {}) {
  const fake = fakeSocket();
  emitted = fake.emitted;
  const map = makeMap('m1', []);
  map.combat = { ...emptyCombatState(), active: opts.combat ?? false, round: opts.combat ? 1 : 0 };
  useGameStore.setState({
    socket: fake.socket,
    selfId: 'p1',
    role: opts.role ?? 'dm',
    testMode: opts.testMode ?? false,
    scene: makeScene([map]),
    viewMapId: 'm1',
    viewport: { w: 1000, h: 800 },
    view: { x: 0, y: 0, scale: 1 },
    gridModalOpen: false,
    visionModalOpen: false,
    bestiaryOpen: false,
    roomSettingsOpen: false,
    optionalRulesOpen: false,
    fogMode: { active: false, tool: 'brush', action: 'hide', brush: 2 },
    wallsMode: { active: false, tool: 'wall', start: null },
    lightMode: { active: false, kind: 'darkness', place: null },
    deploymentMode: { active: false, draw: false },
    drawMode: { active: false, color: '#fff' },
    optionalRules: { surrounded: false, fogSight: 0 },
  });
}

describe('Toolbar', () => {
  it('DM открывает настройки, центрирует карту и бестиарий', () => {
    setup();
    render(<Toolbar />);

    fireEvent.click(screen.getByRole('button', { name: 'Сетка' }));
    expect(useGameStore.getState().gridModalOpen).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'По размеру' }));
    expect(useGameStore.getState().view.scale).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Бестиарий' }));
    expect(useGameStore.getState().bestiaryOpen).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Обзор' }));
    expect(useGameStore.getState().visionModalOpen).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Комната' }));
    expect(useGameStore.getState().roomSettingsOpen).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Правила' }));
    expect(useGameStore.getState().optionalRulesOpen).toBe(true);
  });

  it('запускает и завершает бой', () => {
    setup();
    const { rerender } = render(<Toolbar />);

    fireEvent.click(screen.getByRole('button', { name: 'Бой' }));
    expect(last('combat:start')).toEqual({ mapId: 'm1' });

    useGameStore.setState({
      scene: {
        ...useGameStore.getState().scene,
        maps: [{ ...useGameStore.getState().scene.maps[0]!, combat: { ...emptyCombatState(), active: true, round: 1 } }],
      },
    });
    rerender(<Toolbar />);
    fireEvent.click(screen.getByRole('button', { name: 'Конец боя' }));
    expect(last('combat:end')).toEqual({ mapId: 'm1' });
  });

  it('режимы карты взаимоисключающие', () => {
    setup();
    render(<Toolbar />);

    fireEvent.click(screen.getByRole('button', { name: 'Туман' }));
    expect(useGameStore.getState().fogMode.active).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Стены' }));
    expect(useGameStore.getState().wallsMode.active).toBe(true);
    expect(useGameStore.getState().fogMode.active).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Свет' }));
    expect(useGameStore.getState().lightMode.active).toBe(true);
    expect(useGameStore.getState().wallsMode.active).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Расстановка' }));
    expect(useGameStore.getState().deploymentMode.active).toBe(true);
    expect(useGameStore.getState().lightMode.active).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Рисовать' }));
    expect(useGameStore.getState().drawMode.active).toBe(true);
    expect(useGameStore.getState().deploymentMode.active).toBe(false);
  });

  it('testMode даёт DM-инструменты, но не настройки комнаты', () => {
    setup({ role: 'player', testMode: true });
    render(<Toolbar />);

    expect(screen.getByRole('button', { name: 'Сетка' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Комната' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Правила' })).toBeNull();
    expect(screen.getByRole('button', { name: 'По размеру' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Бестиарий' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Туман' })).toBeInTheDocument();
    expect(screen.queryByTestId('dice-menu-btn')).toBeNull();
  });
});
