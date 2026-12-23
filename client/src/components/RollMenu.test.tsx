import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AttackEntry } from 'shared/domain';
import { fakeSocket, makeMap, makeResources, makeScene, makeToken, type EmittedEvent } from '../test/fixtures';
import { defaultSheet } from '../lib/sheet';
import { useGameStore } from '../store/useGameStore';
import RollMenu from './RollMenu';

let emitted: EmittedEvent[] = [];

const last = (event: string) => emitted.filter((e) => e.event === event).at(-1)?.payload;

const sword: AttackEntry = {
  id: 'a1',
  name: 'Меч',
  hit: 'd20+5',
  damage: '1d8+3',
  damageType: 'slashing',
  rangeType: 'melee',
  rangeNormal: 5,
  rangeLong: 0,
};

const bow: AttackEntry = {
  id: 'a2',
  name: 'Лук',
  hit: 'd20+4',
  damage: '1d8+2',
  damageType: 'piercing',
  rangeType: 'ranged',
  rangeNormal: 80,
  rangeLong: 320,
};

function setup(attacks: AttackEntry[] = [sword], saveEffects: unknown[] = []) {
  const fake = fakeSocket();
  emitted = fake.emitted;
  const sheet = {
    ...defaultSheet(),
    name: 'Следопыт',
    abilities: { ...defaultSheet().abilities, str: 14, dex: 16 },
    attacks,
  };
  const map = makeMap('m1', [
    makeToken('t1', {
      libraryItemId: 'lib1',
      name: 'Следопыт',
      ...(saveEffects.length ? { effects: saveEffects as never } : {}),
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
    resources: makeResources(),
    library: [],
    rollMode: null,
    interaction: null,
    optionalRules: { surrounded: false, fogSight: 0 },
  });
}

const open = () => fireEvent.click(screen.getByRole('button', { name: 'ROLL' }));

describe('RollMenu', () => {
  it('открывает меню и бросает спасбросок', () => {
    setup();
    render(<RollMenu />);
    open();

    expect(screen.getByRole('button', { name: 'Attack' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сила' }));

    expect(last('dice:roll')).toMatchObject({ rollKind: 'save', subject: 'Сила' });
    expect(screen.queryByTestId('roll-menu')).toBeNull();
    expect(useGameStore.getState().rollMode).toBeNull();
  });

  it('спасбросок включает бонус предмета/эффекта', () => {
    setup([sword], [
      {
        id: 'amulet',
        name: 'Amulet of mind shield',
        duration: { type: 'permanent' },
        modifiers: [{ id: 'm1', target: 'save', mode: 'add', value: 2, filter: { ability: 'str' } }],
      },
    ]);
    useGameStore.setState((s) => ({
      sheet: s.sheet ? { ...s.sheet, saves: { ...s.sheet.saves, str: true } } : s.sheet,
    }));
    render(<RollMenu />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сила' }));

    const payload = last('dice:roll') as { expression: string };
    // STR 14 (+2), владение (+2), бонус амулета (+2)
    expect(payload.expression).toBe('d20+2+2+2');
  });

  it('выбирает проверку навыка через характеристику', () => {
    setup();
    render(<RollMenu />);
    open();

    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сила' }));
    fireEvent.click(screen.getByRole('button', { name: 'Атлетика' }));

    expect(last('dice:roll')).toMatchObject({ rollKind: 'check', subject: 'Атлетика' });
  });

  it('при одной атаке сразу входит в режим выбора цели', () => {
    setup();
    render(<RollMenu />);
    open();

    fireEvent.click(screen.getByRole('button', { name: 'Attack' }));

    expect(useGameStore.getState().interaction).toMatchObject({
      mode: 'target',
      target: { kind: 'rollAttack', tokenId: 't1', attackIndex: 0 },
    });
    expect(screen.queryByTestId('roll-menu')).toBeNull();
  });

  it('при нескольких атаках показывает выбор оружия', () => {
    setup([sword, bow]);
    render(<RollMenu />);
    open();

    fireEvent.click(screen.getByRole('button', { name: 'Attack' }));
    fireEvent.click(screen.getByRole('button', { name: 'Лук' }));

    expect(useGameStore.getState().interaction).toMatchObject({
      mode: 'target',
      target: { kind: 'rollAttack', tokenId: 't1', attackIndex: 1 },
    });
  });

  it('Adv включает преимущество для следующего броска', () => {
    setup();
    render(<RollMenu />);

    const adv = screen.getAllByTestId('adv-check')[0]!.querySelector('input')!;
    fireEvent.click(adv);
    expect(useGameStore.getState().rollMode).toBe('a');

    open();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сила' }));

    const payload = last('dice:roll') as { expression: string };
    expect(payload.expression).toContain('a');
    expect(useGameStore.getState().rollMode).toBeNull();
  });

  it('не показывает Death Save при стабильности', () => {
    setup();
    useGameStore.setState({ resources: makeResources({ hp: { current: 0, max: 10, temp: 0, deathSuccesses: 3, deathFailures: 0, stable: true } }) });
    render(<RollMenu />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.queryByRole('button', { name: 'Death Save' })).toBeNull();
  });
});
