import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CharacterSheet, PlayerResources } from 'shared/domain';
import { fakeSocket, makeMap, makeResources, makeScene, makeToken, type EmittedEvent } from '../test/fixtures';
import { defaultSheet } from '../lib/sheet';
import { useGameStore } from '../store/useGameStore';
import ResourcesPanel from './ResourcesPanel';

let emitted: EmittedEvent[] = [];
let sheet: CharacterSheet;
let resources: PlayerResources;

const last = (event: string) => emitted.filter((e) => e.event === event).at(-1)?.payload;

beforeEach(() => {
  const fake = fakeSocket();
  emitted = fake.emitted;
  sheet = {
    ...defaultSheet(),
    name: 'Волшебник',
    ac: '12',
    hpMax: '30',
    classes: [{ className: 'wizard', level: 5 }],
  };
  resources = makeResources({
    hp: { current: 20, max: 30, temp: 5, deathSuccesses: 0, deathFailures: 0 },
    hitDice: [{ die: 8, current: 2, max: 3 }],
    spellSlots: [
      { level: 1, current: 0, max: 2 },
      { level: 3, current: 1, max: 1 },
    ],
    pact: { current: 1, max: 2, level: 1 },
    resources: [
      { id: 'rage', name: 'Ярость', current: 1, max: 3, reset: 'long' },
      {
        id: 'arcane',
        key: 'wizard:arcaneRecovery',
        name: 'Магическое восстановление',
        current: 1,
        max: 1,
        reset: 'long',
        auto: true,
      },
    ],
    notes: 'старые заметки',
  });
  const map = makeMap('m1', [
    makeToken('t1', {
      libraryItemId: 'lib1',
      name: 'Волшебник',
      effects: [
        {
          id: 'ef1',
          name: 'Hex',
          duration: { type: 'permanent' },
          modifiers: [],
          concentration: true,
          sourceId: 't1',
        },
      ],
    }),
  ]);
  useGameStore.setState({
    socket: fake.socket,
    selfId: 'p1',
    role: 'player',
    testMode: false,
    scene: makeScene([map]),
    viewMapId: 'm1',
    currentCharacterId: 'lib1',
    sheet,
    resources,
    optionalRules: { surrounded: false, fogSight: 0 },
  });
});

const open = () => {
  render(<ResourcesPanel />);
  fireEvent.click(screen.getByRole('button', { name: 'Ресурсы' }));
};

describe('ResourcesPanel', () => {
  it('открывается и сохраняет HP двойным кликом по числу', () => {
    open();
    expect(screen.getByText('Волшебник')).toBeInTheDocument();

    fireEvent.doubleClick(screen.getByTitle('Текущие хиты — двойной клик'));
    const input = screen.getByDisplayValue('20');
    fireEvent.change(input, { target: { value: '12' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(last('resources:patch')).toMatchObject({ resources: { hp: { current: 12 } } });
    expect(useGameStore.getState().resources?.hp.current).toBe(12);
  });

  it('death-сейвы, стабильность, ячейки, кость хитов и отдых', () => {
    resources.hp.stable = true;
    useGameStore.setState({ resources });
    open();

    fireEvent.click(screen.getByRole('button', { name: 'Стабилен' }));
    expect(last('resources:patch')).toMatchObject({ resources: { hp: { stable: false } } });

    fireEvent.click(screen.getAllByTitle('Удачный спасбросок от смерти')[1]!);
    expect(last('resources:patch')).toMatchObject({ resources: { hp: { deathSuccesses: 2 } } });

    const slots = screen.getByText('Ячейки заклинаний').closest('.resources-section') as HTMLElement;
    fireEvent.click(within(slots).getAllByRole('button')[0]!);
    expect(last('resources:patch')).toMatchObject({
      resources: { spellSlots: [{ level: 1, current: 1 }, { level: 3, current: 1 }] },
    });

    fireEvent.click(screen.getByTitle('Потратить кость d8 + мод. Телосложения и восстановить хиты'));
    expect(last('resources:hitDie')).toEqual({ die: 8 });

    fireEvent.click(screen.getByRole('button', { name: 'Короткий отдых' }));
    expect(last('resources:rest')).toEqual({ type: 'short' });
  });

  it('показывает концентрацию и прекращает её', () => {
    open();
    expect(screen.getByText('Концентрация')).toBeInTheDocument();
    expect(screen.getByText('Hex')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Прекратить' }));
    expect(last('spell:endConcentration')).toEqual({ mapId: 'm1', tokenId: 't1' });
  });

  it('магическое восстановление выбирает ячейки и отправляет бюджет', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Восстановить' }));
    expect(screen.getByText('Осталось уровней: 3')).toBeInTheDocument();

    const recover = screen.getAllByRole('button', { name: 'Восстановить' })[1]!;
    const dialog = recover.closest('.arcane-recovery') as HTMLElement;
    fireEvent.click(within(dialog).getAllByRole('button', { name: '+' })[0]!);
    fireEvent.click(within(dialog).getAllByRole('button', { name: '+' })[0]!);
    expect(screen.getByText('Осталось уровней: 1')).toBeInTheDocument();
    fireEvent.click(recover);

    expect(last('resources:arcaneRecovery')).toEqual({ slots: [{ level: 1, count: 2 }] });
  });

  it('добавляет, удаляет ресурс и сохраняет заметки', () => {
    open();

    fireEvent.change(screen.getByPlaceholderText('Свой ресурс'), { target: { value: 'Вдохновение' } });
    fireEvent.change(screen.getByTitle('Максимум'), { target: { value: '2' } });
    fireEvent.click(screen.getByTitle('Добавить'));
    const added = useGameStore.getState().resources!.resources.at(-1)!;
    expect(added).toMatchObject({ name: 'Вдохновение', current: 2, max: 2 });

    const row = screen.getByText('Ярость').closest('.resource-row') as HTMLElement;
    fireEvent.click(within(row).getByTitle('Удалить'));
    expect(useGameStore.getState().resources!.resources.some((item) => item.id === 'rage')).toBe(false);

    const notes = screen.getByPlaceholderText('Заметки игрока…');
    fireEvent.change(notes, { target: { value: 'новые заметки' } });
    fireEvent.blur(notes);
    expect(last('resources:patch')).toMatchObject({ resources: { notes: 'новые заметки' } });
  });
});
