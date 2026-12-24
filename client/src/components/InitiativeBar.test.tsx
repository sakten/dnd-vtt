import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyTurnState, type CombatState } from 'shared/domain';
import { fakeSocket, makeMap, makeScene, makeToken, type EmittedEvent } from '../test/fixtures';
import { useGameStore } from '../store/useGameStore';
import InitiativeBar from './InitiativeBar';

let emitted: EmittedEvent[] = [];

const last = (event: string) => emitted.filter((e) => e.event === event).at(-1)?.payload;

function combatState(active = true): CombatState {
  return {
    active,
    round: 3,
    currentIndex: 0,
    turnSeq: 7,
    entries: [
      { id: 'e1', tokenId: 't1', name: 'Герой', imageUrl: '', initiative: 10, bonus: '' },
      { id: 'e2', tokenId: 't2', name: 'Гоблин', imageUrl: '', initiative: 5, bonus: '' },
    ],
    turns: {
      e1: {
        ...emptyTurnState(30),
        movementUsed: 10,
        actionUsed: true,
        reactionUsed: true,
        legendaryMax: 2,
        legendaryRemaining: 1,
      },
      e2: emptyTurnState(30),
    },
  };
}

function setup(opts: { active?: boolean; role?: 'dm' | 'player' } = {}) {
  const fake = fakeSocket();
  emitted = fake.emitted;
  const map = makeMap('m1', [
    makeToken('t1', { libraryItemId: 'lib1', name: 'Герой' }),
    makeToken('t2', { name: 'Гоблин' }),
  ]);
  map.combat = combatState(opts.active ?? true);
  useGameStore.setState({
    socket: fake.socket,
    selfId: 'p1',
    role: opts.role ?? 'dm',
    testMode: false,
    scene: makeScene([map]),
    viewMapId: 'm1',
    currentCharacterId: opts.role === 'player' ? 'lib1' : null,
    selectedTokenId: null,
    hoverTokenId: null,
    optionalRules: { surrounded: false, fogSight: 0 },
    undoCounts: {},
    reactionOffer: null,
    promptOffer: null,
  });
}

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  Object.defineProperty(HTMLElement.prototype, 'scrollBy', { configurable: true, value: vi.fn() });
});

describe('InitiativeBar', () => {
  it('не рендерится вне боя', () => {
    setup({ active: false });
    const { container } = render(<InitiativeBar />);
    expect(container.firstChild).toBeNull();
  });

  it('показывает раунд, активного, ресурсы и завершает ход с turnSeq', () => {
    setup();
    render(<InitiativeBar />);

    expect(screen.getByText('Раунд 3')).toBeInTheDocument();
    expect(screen.getByText('Герой')).toBeInTheDocument();
    expect(screen.getByTitle('Действие израсходовано')).toBeInTheDocument();
    expect(screen.getByTitle('Реакция израсходована')).toBeInTheDocument();
    expect(screen.getByTitle('Осталось передвижения')).toHaveTextContent('20 фт');
    expect(screen.getByTitle('Легендарные действия: 1/2')).toHaveTextContent('1');

    vi.spyOn(Date, 'now').mockReturnValue(1000);
    const end = screen.getByRole('button', { name: 'Завершить ход' });
    fireEvent.click(end);
    fireEvent.click(end);

    expect(emitted.filter((e) => e.event === 'combat:endTurn')).toHaveLength(1);
    expect(last('combat:endTurn')).toEqual({ mapId: 'm1', turnSeq: 7 });
  });

  it('DM управляет очередью и добавляет токены', () => {
    setup();
    render(<InitiativeBar />);

    fireEvent.click(screen.getAllByTitle('Сделать активным')[0]!);
    expect(last('combat:setTurn')).toEqual({ mapId: 'm1', id: 'e2' });

    fireEvent.click(screen.getAllByTitle('Убрать из очереди')[0]!);
    expect(last('combat:remove')).toEqual({ mapId: 'm1', id: 'e1' });

    fireEvent.click(screen.getByTitle('Добавить токены текущей карты'));
    expect(last('combat:addMap')).toEqual({ mapId: 'm1' });

    const chips = screen.getAllByTestId('initiative-chip');
    fireEvent.doubleClick(chips[1]!);
    expect(last('combat:roll')).toEqual({ mapId: 'm1', id: 'e2' });
  });

  it('перетаскивание меняет порядок, клик и hover выделяют токен', () => {
    setup();
    render(<InitiativeBar />);
    const chips = screen.getAllByTestId('initiative-chip');

    fireEvent.mouseEnter(chips[0]!);
    expect(useGameStore.getState().hoverTokenId).toBe('t1');
    fireEvent.mouseLeave(chips[0]!);
    expect(useGameStore.getState().hoverTokenId).toBeNull();

    fireEvent.click(chips[0]!);
    expect(useGameStore.getState().selectedTokenId).toBe('t1');

    fireEvent.dragStart(chips[0]!);
    fireEvent.dragOver(chips[1]!);
    fireEvent.drop(chips[1]!);
    expect(last('combat:move')).toEqual({ mapId: 'm1', id: 'e1', toIndex: 1 });
  });

  it('игрок может завершить ход только своим активным токеном', () => {
    setup({ role: 'player' });
    render(<InitiativeBar />);
    const end = screen.getByRole('button', { name: 'Завершить ход' });
    expect(end).toBeEnabled();
    expect(screen.queryByTitle('Сделать активным')).toBeNull();
    expect(screen.queryByTitle('Добавить токены текущей карты')).toBeNull();

    const map = useGameStore.getState().scene.maps[0]!;
    act(() => {
      useGameStore.setState({
        scene: {
          ...useGameStore.getState().scene,
          maps: [{ ...map, combat: { ...map.combat, currentIndex: 1 } }],
        },
      });
    });
    expect(screen.getByRole('button', { name: 'Завершить ход' })).toBeDisabled();
  });

  it('DM: кнопка отмены действия над шкалой — по счётчику, блокируется при реакции', () => {
    setup();
    useGameStore.setState({ undoCounts: { m1: 2 } });
    render(<InitiativeBar />);
    const undo = screen.getByTestId('initiative-undo');
    expect(undo).toBeEnabled();
    expect(undo).toHaveTextContent('2/3');
    fireEvent.click(undo);
    expect(last('combat:undo')).toEqual({ mapId: 'm1' });

    act(() => {
      useGameStore.setState({ undoCounts: { m1: 0 } });
    });
    expect(screen.getByTestId('initiative-undo')).toBeDisabled();

    act(() => {
      useGameStore.setState({
        undoCounts: { m1: 1 },
        promptOffer: { kind: 'test' } as never,
      });
    });
    expect(screen.getByTestId('initiative-undo')).toBeDisabled();
  });

  it('игроку кнопка отмены действия не показывается', () => {
    setup({ role: 'player' });
    render(<InitiativeBar />);
    expect(screen.queryByTestId('initiative-undo')).toBeNull();
  });
});
