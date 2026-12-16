import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ABILITIES, type AttackEntry } from 'shared/domain';
import { emptyResources } from 'shared/rules';
import { normalizeSheet } from 'shared';
import { fakeSocket, makeMap, makeScene, makeToken } from '../test/fixtures';
import { useGameStore } from '../store/useGameStore';
import ActionPanel from './ActionPanel';

beforeEach(() => {
  localStorage.clear();
  const { socket } = fakeSocket();
  const token = makeToken('t1', { name: 'Бард', libraryItemId: 'lib1', isPlayerToken: true, x: 50, y: 75 });
  const map = makeMap('m1', [token]);
  const sheet = normalizeSheet({
    name: 'Бард',
    abilities: { str: 10, dex: 12, con: 12, int: 10, wis: 10, cha: 16 },
    classes: [{ className: 'bard', level: 3, subclass: 'glamour' }],
  });
  useGameStore.setState({
    socket,
    selfId: 'p1',
    role: 'player',
    testMode: false,
    scene: makeScene([map], 'm1'),
    viewMapId: 'm1',
    selectedTokenId: 't1',
    currentCharacterId: 'lib1',
    sheet,
    resources: {
      ...emptyResources(),
      resources: [
        { id: 'r1', key: 'bard.glamour:beguilingMagic', name: 'Обольщающая магия', current: 1, max: 1, reset: 'long' },
      ],
    },
  });
});

describe('Обольщающая магия: выбор эффекта', () => {
  it('сначала спрашивает Очарован/Испуган и передаёт выбор в прицел', () => {
    render(<ActionPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Обольщающая магия (1)' }));
    expect(screen.getByTestId('feature-choice')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Испуган' }));

    const interaction = useGameStore.getState().interaction;
    expect(interaction?.mode).toBe('target');
    if (interaction?.mode === 'target' && interaction.target.kind === 'action') {
      expect(interaction.target.actionId).toBe('class:bard.glamour:beguilingMagic');
      expect(interaction.target.variant).toBe('frightened');
    }
  });
});

describe('полёт: кнопки высоты', () => {
  it('взлёт отправляет token:fly и спуск доступен только на высоте', () => {
    const { socket, emitted } = fakeSocket();
    const state = useGameStore.getState();
    const token = {
      ...state.scene.maps[0]!.tokens[0]!,
      conditions: [{ key: 'flying' as const, name: 'Полёт', rounds: null }],
      altitude: 0,
    };
    useGameStore.setState({
      socket,
      scene: makeScene([makeMap('m1', [token])], 'm1'),
      selectedTokenId: 't1',
    });
    const { rerender } = render(<ActionPanel />);

    const up = screen.getByRole('button', { name: 'Взлететь (15 фт движения)' });
    expect(up.hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('button', { name: 'Спуститься (15 фт движения)' }).hasAttribute('disabled')).toBe(true);

    fireEvent.click(up);
    expect(emitted.some((e) => e.event === 'token:fly')).toBe(true);

    const highToken = { ...token, altitude: 15 };
    useGameStore.setState({ scene: makeScene([makeMap('m1', [highToken])], 'm1') });
    rerender(<ActionPanel />);
    expect(screen.getByRole('button', { name: 'Взлететь (15 фт движения)' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Спуститься (15 фт движения)' }).hasAttribute('disabled')).toBe(false);
  });
});

describe('бейдж атаки: меч или стрела', () => {
  it('у дальней атаки — стрела, у ближней — меч', () => {
    const sheet = useGameStore.getState().sheet!;
    const melee: AttackEntry = {
      id: 'sword',
      name: 'Longsword',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
      weaponKey: 'XPHB:Longsword',
    };
    const ranged: AttackEntry = {
      id: 'bow',
      name: 'Shortbow',
      hit: 'd20+5',
      damage: '1d6+3',
      damageType: 'piercing',
      rangeType: 'ranged',
      rangeNormal: 80,
      rangeLong: 320,
      weaponKey: 'XPHB:Shortbow',
    };
    useGameStore.setState({ sheet: { ...sheet, attacks: [melee, ranged], hands: { right: 'sword' } } });
    render(<ActionPanel />);

    expect(
      screen.getByRole('button', { name: 'Атака: Shortbow' }).querySelector('.ap-badge-icon')?.getAttribute('data-icon')
    ).toBe('arrow');
    expect(
      screen.getByRole('button', { name: 'Атака: Shortbow' }).querySelector('.ap-attack-badge')?.classList.contains('ranged')
    ).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Атака: Longsword' }).querySelector('.ap-badge-icon')?.getAttribute('data-icon')
    ).toBe('sword');
    expect(
      screen.getByRole('button', { name: 'Атака: Longsword' }).querySelector('.ap-attack-badge')?.classList.contains('ranged')
    ).toBe(false);
  });
});

describe('Наложение рук: выбор количества', () => {
  const setupPaladin = (pool: number) => {
    const paladin = normalizeSheet({
      name: 'Паладин',
      abilities: { str: 16, dex: 10, con: 14, int: 8, wis: 10, cha: 14 },
      classes: [{ className: 'paladin', level: 5 }],
    });
    useGameStore.setState({
      sheet: paladin,
      resources: {
        ...emptyResources(),
        resources: [
          {
            id: 'r1',
            key: 'paladin:layOnHands',
            name: 'Наложение рук (запас)',
            current: pool,
            max: pool,
            reset: 'long',
          },
        ],
      },
    });
  };

  it('поле ввода, ползунок, −5/+5, «Макс» и отравление считают итог', () => {
    setupPaladin(25);
    render(<ActionPanel />);

    fireEvent.click(screen.getByRole('button', { name: /Lay on Hands/ }));
    const picker = screen.getByTestId('lay-picker');
    const amount = picker.querySelector<HTMLInputElement>('input[type="number"]')!;
    expect(amount.value).toBe('5');

    fireEvent.change(amount, { target: { value: '7' } });
    expect(amount.value).toBe('7');

    fireEvent.click(within(picker).getByRole('button', { name: 'Макс' }));
    expect(amount.value).toBe('25');

    fireEvent.click(within(picker).getByRole('button', { name: '−5' }));
    expect(amount.value).toBe('20');

    fireEvent.click(within(picker).getByRole('checkbox'));
    expect(amount.value).toBe('20');
    expect(within(picker).getByText('Итого: 25 из 25 HP')).toBeTruthy();

    fireEvent.change(amount, { target: { value: '7' } });
    fireEvent.keyDown(amount, { key: 'Enter' });

    const interaction = useGameStore.getState().interaction;
    expect(interaction?.mode).toBe('target');
    if (interaction?.mode === 'target' && interaction.target.kind === 'action') {
      expect(interaction.target.actionId).toBe('class:paladin:layOnHands');
      expect(interaction.target.featureAmount).toBe(12);
      expect(interaction.target.variant).toBe('poison');
    }
  });

  it('для маленького пула шаг быстрых кнопок — 1', () => {
    setupPaladin(2);
    render(<ActionPanel />);

    fireEvent.click(screen.getByRole('button', { name: /Lay on Hands/ }));
    const picker = screen.getByTestId('lay-picker');
    const amount = picker.querySelector<HTMLInputElement>('input[type="number"]')!;
    expect(amount.value).toBe('2');
    expect(picker.querySelector<HTMLInputElement>('input[type="range"]')!.max).toBe('2');
    expect(within(picker).getByRole('button', { name: '−1' })).toBeTruthy();
    expect(within(picker).getByRole('button', { name: '+1' })).toBeTruthy();
    expect(within(picker).queryByRole('button', { name: '−5' })).toBeNull();
    expect(within(picker).queryByRole('button', { name: '+5' })).toBeNull();

    fireEvent.click(within(picker).getByRole('button', { name: '−1' }));
    expect(amount.value).toBe('1');
  });
});

describe('фильтр заклинаний по уровню', () => {
  it('показывает только заклинания выбранного уровня, без атак и черт', async () => {
    const wizard = normalizeSheet({
      name: 'Волшебник',
      abilities: { str: 10, dex: 12, con: 12, int: 16, wis: 10, cha: 10 },
      classes: [{ className: 'wizard', level: 5 }],
      spells: [
        { key: 'XPHB:Fire Bolt', className: 'wizard' },
        { key: 'XPHB:Magic Missile', className: 'wizard' },
        { key: 'XPHB:Fireball', className: 'wizard' },
      ],
    });
    const sword: AttackEntry = {
      id: 'sword',
      name: 'Longsword',
      hit: 'd20+5',
      damage: '1d8+3',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
      weaponKey: 'XPHB:Longsword',
    };
    useGameStore.setState({ sheet: { ...wizard, attacks: [sword], hands: { right: 'sword' } } });
    render(<ActionPanel />);

    const group = await screen.findByRole('group', { name: 'Уровень заклинаний' });
    expect(screen.getByRole('button', { name: 'Атака: Longsword' })).toBeTruthy();

    fireEvent.click(within(group).getByRole('button', { name: '1' }));
    expect(await screen.findByRole('button', { name: 'Magic Missile' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Fire Bolt' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fireball' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Атака: Longsword' })).toBeNull();

    fireEvent.click(within(group).getByRole('button', { name: 'Все' }));
    expect(await screen.findByRole('button', { name: 'Атака: Longsword' })).toBeTruthy();
  });
});

describe('перетаскивание кнопок панели', () => {
  const slot = (id: string) => document.querySelector<HTMLElement>(`.ap-slot[data-item-id="${id}"]`);
  const actionIds = () =>
    Array.from(document.querySelectorAll('.ap-panel.actions .ap-slot')).map((el) => el.getAttribute('data-item-id'));

  const dragTo = (fromId: string, toId: string, after: boolean) => {
    const from = slot(fromId);
    const to = slot(toId);
    expect(from).toBeTruthy();
    expect(to).toBeTruthy();
    const dataTransfer = { effectAllowed: '', dropEffect: '', setData: () => {}, getData: () => '' };
    const clientX = after ? 1000 : -1000;
    const dragEvent = (type: 'dragover' | 'drop') => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX });
      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
      return event;
    };
    fireEvent.dragStart(from!, { dataTransfer });
    fireEvent(to!, dragEvent('dragover'));
    fireEvent(to!, dragEvent('drop'));
  };

  it('меняет порядок внутри секции, сохраняет его и сбрасывает кнопкой', () => {
    const { unmount } = render(<ActionPanel />);
    const before = actionIds();
    expect(before.indexOf('base:dash')).toBeLessThan(before.indexOf('base:dodge'));

    dragTo('base:dash', 'base:dodge', true);
    const after = actionIds();
    expect(after.indexOf('base:dash')).toBe(after.indexOf('base:dodge') + 1);
    expect(JSON.parse(localStorage.getItem('vtt-action-order') ?? '[]')).toContain('base:dash');

    unmount();
    render(<ActionPanel />);
    expect(actionIds().indexOf('base:dash')).toBe(actionIds().indexOf('base:dodge') + 1);

    fireEvent.click(screen.getByRole('button', { name: 'Сбросить порядок' }));
    expect(actionIds()).toEqual(before);
  });
});

describe('метка действий предметов', () => {
  it('стоит в уголке только у действий надетых предметов', () => {
    const sheet = useGameStore.getState().sheet!;
    useGameStore.setState({
      sheet: {
        ...sheet,
        inventory: [{ id: 'w1', key: 'XDMG:Wand of Magic Missiles', equipped: true }],
      },
      resources: {
        ...emptyResources(),
        resources: [{ id: 'r-item', key: 'item:w1', name: 'Заряды', current: 7, max: 7, reset: 'long' }],
      },
    });
    render(<ActionPanel />);

    const itemSlot = document.querySelector<HTMLElement>('.ap-slot[data-item-id="feature:item:w1:magic-missile"]');
    expect(itemSlot).toBeTruthy();
    const badge = itemSlot!.querySelector<HTMLElement>('.ap-item-badge');
    expect(badge?.textContent).toBe('✧');

    const baseBtn = screen.getByRole('button', { name: 'Рывок' });
    expect(baseBtn.querySelector('.ap-item-badge')).toBeNull();
  });
});

describe('способность-призыв босса', () => {
  it('клик открывает прицел клетки в пределах 60 фт с флагом призыва', () => {
    const token = makeToken('t1', {
      name: 'Босс',
      x: 100,
      y: 100,
      statblock: {
        abilities: { ...DEFAULT_ABILITIES },
        actions: [
          {
            id: 'callWolf',
            name: 'Зов волка',
            source: 'monster',
            costs: ['action'],
            targeting: { kind: 'point', range: 60 },
            ability: { summon: { libraryItemId: 'lib-wolf' } },
          },
        ],
      },
    });
    const map = makeMap('m1', [token]);
    useGameStore.setState({
      role: 'dm',
      testMode: false,
      scene: makeScene([map], 'm1'),
      viewMapId: 'm1',
      selectedTokenId: 't1',
      currentCharacterId: null,
      sheet: null,
      interaction: null,
    });
    render(<ActionPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Зов волка' }));
    const interaction = useGameStore.getState().interaction;
    expect(interaction?.mode).toBe('aim');
    if (interaction?.mode === 'aim') {
      expect(interaction.aim).toMatchObject({
        actionId: 'callWolf',
        originKind: 'point',
        rangeFeet: 60,
        summon: true,
        summonAbility: true,
      });
      expect(interaction.aim.spec).toEqual({ shape: 'sphere', size: 0 });
    }
  });
});
