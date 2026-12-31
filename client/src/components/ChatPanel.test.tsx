import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage, RollMessage, TextMessage } from 'shared/domain';
import { fakeSocket, makeMap, makeScene, type EmittedEvent } from '../test/fixtures';
import { useGameStore } from '../store/useGameStore';
import ChatPanel from './ChatPanel';

let emitted: EmittedEvent[] = [];

const last = (event: string) => emitted.filter((e) => e.event === event).at(-1)?.payload;

const text = (id: string, author: string, body: string, ts = 1): TextMessage => ({
  id,
  kind: 'text',
  author,
  text: body,
  ts,
});

const roll = (id: string, author: string, ts = 1): RollMessage => ({
  id,
  kind: 'roll',
  author,
  roll: {
    expression: 'd20+5',
    dice: [{ sides: 20, values: [15], dropped: [], advantage: null, sign: 1 }],
    modifier: 5,
    total: 20,
    breakdown: '15 + 5',
    damageParts: [],
  },
  label: 'Атака: Меч',
  rollKind: 'attack',
  ts,
});

function setup(chat: ChatMessage[] = [], opts: { chatError?: string | null } = {}) {
  const fake = fakeSocket();
  emitted = fake.emitted;
  useGameStore.setState({
    socket: fake.socket,
    selfId: 'p1',
    role: 'player',
    testMode: false,
    scene: makeScene([makeMap('m1', [])]),
    viewMapId: 'm1',
    currentCharacterId: null,
    sheet: null,
    resources: null,
    players: [],
    roomCode: 'ROOM1234',
    roomName: 'Тестовая',
    chat,
    chatError: opts.chatError ?? null,
    lang: 'ru',
    sheetOpen: false,
    optionalRules: { surrounded: false, fogSight: 0 },
  });
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', vi.fn());
  localStorage.clear();
});

const input = () => screen.getByPlaceholderText('Сообщение или бросок: d20 + 3');

describe('ChatPanel', () => {
  it('рисует текст, системные сообщения, броски и ошибку, группируя автора', () => {
    setup([text('m1', 'Аня', 'Привет'), text('m2', 'Аня', 'Ещё'), text('m3', 'Система', 'падение'), roll('r1', 'Борис')], {
      chatError: 'Ошибка соединения',
    });
    render(<ChatPanel />);

    expect(screen.getByText('Привет')).toBeInTheDocument();
    expect(screen.getByText('Ещё')).toBeInTheDocument();
    expect(screen.getByText('падение')).toBeInTheDocument();
    expect(screen.getAllByText('Аня')).toHaveLength(1);
    expect(screen.getByTestId('roll-total-big')).toHaveTextContent('20');
    expect(screen.getByText('Ошибка соединения')).toBeInTheDocument();
  });

  it('красит d20 с 19 в зелёный, если бросок атаки был критом', () => {
    const roll19 = (id: string, ts: number, crit: boolean): RollMessage => ({
      ...roll(id, 'Борис', ts),
      crit,
      roll: {
        expression: 'd20+5',
        dice: [{ sides: 20, values: [19], dropped: [], advantage: null, sign: 1 }],
        modifier: 5,
        total: 24,
        breakdown: '19 + 5',
        damageParts: [],
      },
    });
    setup([roll19('r1', 1, true), roll19('r2', 2, false)]);
    const { container } = render(<ChatPanel />);
    const fills = Array.from(container.querySelectorAll('.die-icon polygon')).map((p) => p.getAttribute('fill'));
    expect(fills).toEqual(['#4ecb71', '#2b3039']);
  });

  it('отправляет текст Enter и кнопкой, хранит историю стрелками', () => {
    setup();
    render(<ChatPanel />);

    fireEvent.change(input(), { target: { value: 'привет' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(last('chat:send')).toBe('привет');
    expect(input()).toHaveValue('');

    fireEvent.change(input(), { target: { value: 'пока' } });
    fireEvent.click(screen.getByRole('button', { name: '→' }));
    expect(last('chat:send')).toBe('пока');

    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    expect(input()).toHaveValue('пока');
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(input()).toHaveValue('');
  });

  it('формула уходит как бросок, клик по карточке повторяет её', () => {
    setup([roll('r1', 'Борис')]);
    render(<ChatPanel />);

    fireEvent.change(input(), { target: { value: 'd20+3' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(last('dice:roll')).toMatchObject({ expression: 'd20+3' });

    emitted.length = 0;
    fireEvent.click(screen.getByTestId('chat-msg-roll'));
    expect(last('dice:roll')).toMatchObject({ expression: 'd20+5' });
  });

  it('отменённые сообщения помечены и не перебрасываются кликом', () => {
    setup([
      { ...text('m1', 'Аня', 'было'), cancelled: true },
      { ...roll('r1', 'Борис'), cancelled: true },
    ]);
    render(<ChatPanel />);
    const rollCard = screen.getByTestId('chat-msg-roll');
    expect(rollCard).toHaveAttribute('data-cancelled', 'true');
    expect(screen.getByTestId('chat-msg')).toHaveAttribute('data-cancelled', 'true');
    expect(screen.getAllByText('отменено')).toHaveLength(2);
    emitted.length = 0;
    fireEvent.click(rollCard);
    expect(emitted.filter((e) => e.event === 'dice:roll')).toHaveLength(0);
  });

  it('Tab дописывает тип урона и не отправляет бросок', () => {
    setup();
    render(<ChatPanel />);

    fireEvent.change(input(), { target: { value: '1d6fi' } });
    expect(screen.getByTestId('damage-hints')).toBeInTheDocument();
    fireEvent.keyDown(input(), { key: 'Tab' });

    expect(input()).toHaveValue('1d6fire');
    expect(emitted.some((e) => e.event === 'dice:roll')).toBe(false);

    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(last('dice:roll')).toMatchObject({ expression: '1d6fire' });
  });

  it('переключает язык и открывает список игроков', () => {
    setup();
    render(<ChatPanel />);

    fireEvent.click(screen.getByTitle('Список игроков'));
    expect(screen.getByText('Игроки').closest('.players-drawer')).toHaveClass('open');

    fireEvent.click(screen.getByTestId('lang-toggle'));
    expect(useGameStore.getState().lang).toBe('en');
  });
});
