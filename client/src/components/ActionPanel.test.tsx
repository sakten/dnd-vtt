import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ABILITIES, emptyCombatState, emptyTurnState, type AttackEntry } from 'shared/domain';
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
    customItems: [],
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

describe('Кольцо барана: выбор зарядов', () => {
  it('открывает выбор 1–3 зарядов и передаёт itemCharges в прицел', () => {
    const sheet = useGameStore.getState().sheet!;
    useGameStore.setState({
      interaction: null,
      sheet: {
        ...sheet,
        inventory: [{ id: 'r1', key: 'XDMG:Ring of the Ram', equipped: true }],
      },
      resources: {
        ...emptyResources(),
        resources: [{ id: 'r-item', key: 'item:r1', name: 'Кольцо барана', current: 2, max: 3, reset: 'long' }],
      },
    });
    render(<ActionPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Удар барана — Кольцо барана (2)' }));
    expect(screen.getByTestId('item-charge-picker')).toBeTruthy();
    expect(screen.getByRole('button', { name: '3 заряда' }).hasAttribute('disabled')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '2 заряда' }));
    const interaction = useGameStore.getState().interaction;
    expect(interaction?.mode).toBe('target');
    if (interaction?.mode === 'target' && interaction.target.kind === 'action') {
      expect(interaction.target).toMatchObject({
        actionId: 'item:r1:ram',
        slot: 'action',
        itemCharges: 2,
      });
    }
  });
});

describe('действия расходников (зелий)', () => {
  it('вне боя зелья из рюкзака и пояса есть в панели, с артом/иконкой и уголковой меткой', () => {
    const { socket, emitted } = fakeSocket();
    const sheet = useGameStore.getState().sheet!;
    useGameStore.setState({
      socket,
      sheet: {
        ...sheet,
        inventory: [
          { id: 'p1', key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 },
          { id: 'p2', key: 'XDMG:Potion of Fire Resistance', qty: 1 },
        ],
      },
    });
    render(<ActionPanel />);

    const heal = screen.getByRole('button', { name: 'Зелье лечения (2)' });
    expect(heal.querySelector('img')?.getAttribute('src')).toContain('potion-of-healing.svg');
    expect(heal.querySelector('.ap-consumable-badge')).toBeTruthy();
    expect(heal.querySelector('.ap-item-badge')).toBeNull();
    expect(heal.getAttribute('data-tip')).toContain('Зелье лечения (2)');
    expect(heal.getAttribute('data-tip')).toContain('восстанавливаете 2к4 + 2 хитов');
    const resist = screen.getByRole('button', { name: 'Зелье сопротивления огню (1)' });
    expect(resist.querySelector('img')?.getAttribute('src')).toContain('potion-of-fire-resistance.svg');
    expect(resist.querySelector('.ap-consumable-badge')).toBeTruthy();

    fireEvent.click(heal);
    const use = emitted.find((e) => e.event === 'action:use');
    expect(use?.payload).toMatchObject({ tokenId: 't1', actionId: 'item:p1:use', slot: 'bonus' });
  });

  it('кастомное зелье: подсказка на панели содержит авто-описание без дубля названия', () => {
    const { socket } = fakeSocket();
    const sheet = useGameStore.getState().sheet!;
    const customItems = [
      {
        key: 'CUSTOM:Тестовое зелье',
        name: 'Тестовое зелье',
        source: 'CUSTOM',
        rarity: 'rare' as const,
        consumable: 'potion' as const,
        description: 'Из конструктора',
        mechanics: {},
        use: { cost: 'bonus' as const, durationRounds: 600, effects: [{ durationRounds: 600, tempHp: 5 }] },
      },
    ];
    useGameStore.setState({
      socket,
      customItems,
      sheet: { ...sheet, inventory: [{ id: 'p1', key: 'CUSTOM:Тестовое зелье', qty: 1, beltSlot: 1 }] },
    });
    render(<ActionPanel />);
    const btn = screen.getByRole('button', { name: 'Тестовое зелье (1)' });
    const tip = btn.getAttribute('data-tip') ?? '';
    expect(tip).toContain('Из конструктора');
    expect(tip).toContain('Длительность: 1 час');
    expect(tip).toContain('5 временных хитов');
    expect(tip.match(/Тестовое зелье/g)).toHaveLength(1);
    useGameStore.setState({ customItems: [] });
  });

  it('кнопка «Дать» со стрелкой вправо запускает прицел по союзнику', () => {
    const { socket, emitted } = fakeSocket();
    const sheet = useGameStore.getState().sheet!;
    useGameStore.setState({
      socket,
      interaction: null,
      sheet: {
        ...sheet,
        inventory: [{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 }],
      },
    });
    render(<ActionPanel />);

    const drink = screen.getByRole('button', { name: 'Зелье лечения (2)' });
    const give = screen.getByRole('button', { name: 'Дать: Зелье лечения (2)' });
    expect(drink.querySelector('.ap-give-arrow')).toBeNull();
    expect(give.querySelector('.ap-give-arrow')).toBeTruthy();
    expect(give.querySelector('.ap-consumable-badge')).toBeTruthy();

    fireEvent.click(give);
    expect(emitted).toHaveLength(0);
    const interaction = useGameStore.getState().interaction;
    expect(interaction?.mode).toBe('target');
    if (interaction?.mode === 'target' && interaction.target.kind === 'action') {
      expect(interaction.target.actionId).toBe('item:p1:give');
      expect(interaction.target.slot).toBe('bonus');
    }

    useGameStore.getState().resolveTargeting('t2');
    const use = emitted.find((e) => e.event === 'action:use');
    expect(use?.payload).toMatchObject({
      tokenId: 't1',
      actionId: 'item:p1:give',
      targetIds: ['t2'],
      slot: 'bonus',
    });
  });

  it('в бою в панели только зелья с пояса, рюкзачные скрыты', () => {
    const token = makeToken('t1', { name: 'Бард', libraryItemId: 'lib1', isPlayerToken: true });
    const map = makeMap('m1', [token]);
    map.combat = {
      ...emptyCombatState(),
      active: true,
      round: 1,
      currentIndex: 0,
      entries: [{ id: 'e1', tokenId: 't1', name: 'Бард', imageUrl: '', initiative: 10, bonus: '' }],
      turns: { e1: emptyTurnState(30) },
    };
    const sheet = useGameStore.getState().sheet!;
    useGameStore.setState({
      scene: makeScene([map], 'm1'),
      viewMapId: 'm1',
      selectedTokenId: 't1',
      sheet: {
        ...sheet,
        inventory: [
          { id: 'p1', key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 },
          { id: 'p2', key: 'XDMG:Potion of Fire Resistance', qty: 1 },
        ],
      },
    });
    render(<ActionPanel />);

    expect(screen.getByRole('button', { name: 'Зелье лечения (2)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Дать: Зелье лечения (2)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Зелье сопротивления огню (1)' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Дать: Зелье сопротивления огню (1)' })).toBeNull();
  });
});

describe('действия расходников: гранаты', () => {
  it('кнопка гранаты запускает прицел по точке, без «Дать» и с иконкой гранаты', () => {
    const { socket, emitted } = fakeSocket();
    const sheet = useGameStore.getState().sheet!;
    useGameStore.setState({
      socket,
      interaction: null,
      sheet: {
        ...sheet,
        inventory: [{ id: 'g1', key: 'XDMG:Fragmentation Grenade', qty: 2 }],
      },
    });
    render(<ActionPanel />);

    const grenade = screen.getByRole('button', { name: 'Осколочная граната (2)' });
    expect(grenade.querySelector('img')?.getAttribute('src')).toContain('fragmentation-grenade.svg');
    expect(grenade.querySelector('.ap-grenade-badge')).toBeTruthy();
    expect(grenade.querySelector('.ap-consumable-badge')).toBeNull();
    expect(grenade.querySelector('.ap-give-arrow')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Дать: Осколочная граната (2)' })).toBeNull();

    fireEvent.click(grenade);
    expect(emitted).toHaveLength(0);
    const interaction = useGameStore.getState().interaction;
    expect(interaction?.mode).toBe('aim');
    if (interaction?.mode === 'aim') {
      expect(interaction.aim.actionId).toBe('item:g1:use');
      expect(interaction.aim.originKind).toBe('point');
      expect(interaction.aim.rangeFeet).toBe(60);
      expect(interaction.aim.spec).toEqual({ shape: 'sphere', size: 20 });
    }

    useGameStore.getState().aimToCursor({ x: 200, y: 100 });
    useGameStore.getState().confirmAim();
    const use = emitted.find((e) => e.event === 'action:use');
    expect(use?.payload).toMatchObject({
      tokenId: 't1',
      actionId: 'item:g1:use',
      slot: 'action',
      origin: { x: 200, y: 100 },
    });
  });

  it('в бою граната из рюкзака не показывается, с пояса — показывается', () => {
    const token = makeToken('t1', { name: 'Бард', libraryItemId: 'lib1', isPlayerToken: true });
    const map = makeMap('m1', [token]);
    map.combat = {
      ...emptyCombatState(),
      active: true,
      round: 1,
      currentIndex: 0,
      entries: [{ id: 'e1', tokenId: 't1', name: 'Бард', imageUrl: '', initiative: 10, bonus: '' }],
      turns: { e1: emptyTurnState(30) },
    };
    const sheet = useGameStore.getState().sheet!;
    useGameStore.setState({
      scene: makeScene([map], 'm1'),
      viewMapId: 'm1',
      selectedTokenId: 't1',
      sheet: {
        ...sheet,
        inventory: [
          { id: 'g1', key: 'XDMG:Smoke Grenade', qty: 1, beltSlot: 1 },
          { id: 'g2', key: 'XDMG:Fragmentation Grenade', qty: 1 },
        ],
      },
    });
    render(<ActionPanel />);

    expect(screen.getByRole('button', { name: 'Дымовая граната (1)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Осколочная граната (1)' })).toBeNull();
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

  it('DM видит активные предметы и расходники из token.inventory монстра; заряды из itemResources', () => {
    const { socket } = fakeSocket();
    const monster = makeToken('t1', {
      name: 'Гоблин-шаман',
      x: 50,
      y: 75,
      hpMax: '30',
      hpCurrent: 30,
      faction: 'enemy',
      inventory: [
        { id: 'w1', key: 'XDMG:Wand of Magic Missiles', equipped: true },
        { id: 'p1', key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 },
      ],
      itemResources: { 'item:w1': 5 },
    });
    const map = makeMap('m1', [monster]);
    useGameStore.setState({
      socket,
      selfId: 'dm',
      role: 'dm',
      testMode: false,
      scene: makeScene([map], 'm1'),
      viewMapId: 'm1',
      selectedTokenId: 't1',
      currentCharacterId: null,
      sheet: null,
      resources: null,
      interaction: null,
    });
    const { rerender } = render(<ActionPanel />);

    const wand = document.querySelector<HTMLElement>('.ap-slot[data-item-id="feature:item:w1:magic-missile"]');
    expect(wand).toBeTruthy();
    expect(wand?.querySelector('button')?.getAttribute('aria-label')).toContain('(5)');
    expect(screen.getByRole('button', { name: 'Зелье лечения (2)' })).toBeTruthy();

    useGameStore.setState({
      scene: makeScene(
        [makeMap('m1', [{ ...monster, itemResources: { 'item:w1': 0 } }])],
        'm1'
      ),
    });
    rerender(<ActionPanel />);
    const wandZero = document.querySelector<HTMLElement>('.ap-slot[data-item-id="feature:item:w1:magic-missile"]');
    expect(wandZero?.querySelector('button')?.disabled).toBe(true);
  });
});
