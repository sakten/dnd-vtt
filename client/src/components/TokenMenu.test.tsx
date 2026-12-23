import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_GRID } from 'shared/domain';
import { fakeSocket, makeMap, makeToken, type EmittedEvent } from '../test/fixtures';
import { useGameStore } from '../store/useGameStore';
import TokenMenu from './TokenMenu';

vi.mock('../lib/useSpells', () => ({ useSpellByKey: () => new Map(), useSpells: () => null }));

let emitted: EmittedEvent[] = [];

beforeEach(() => {
  const { socket, emitted: list } = fakeSocket();
  emitted = list;
  const map = makeMap('m1', [makeToken('t1', { name: 'Гоблин', hpMax: '30', hpCurrent: 30 })]);
  useGameStore.setState({
    socket,
    selfId: 'dm',
    role: 'dm',
    testMode: false,
    scene: { maps: [map], activeMapId: 'm1', grid: { ...DEFAULT_GRID } },
    viewMapId: 'm1',
    tokenMenuId: 't1',
    currentCharacterId: null,
    sheet: null,
  });
});

describe('TokenMenu', () => {
  it('«Готово» сохраняет черновик и закрывает меню', () => {
    render(<TokenMenu />);

    fireEvent.change(screen.getByLabelText('Название'), { target: { value: 'Гоблин-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));

    const update = emitted.find((e) => e.event === 'token:patch');
    expect(update?.payload).toMatchObject({ mapId: 'm1', id: 't1', patch: { name: 'Гоблин-2' } });
    expect(useGameStore.getState().tokenMenuId).toBeNull();
  });

  it('не отправляет устаревшие HP/высоту/условия, если их не правили', () => {
    const map = makeMap('m1', [
      makeToken('t1', { name: 'Гоблин', hpMax: '30', hpCurrent: 30, elevation: 15, conditions: [] }),
    ]);
    useGameStore.setState({
      scene: { maps: [map], activeMapId: 'm1', grid: { ...DEFAULT_GRID } },
      viewMapId: 'm1',
      tokenMenuId: 't1',
    });
    render(<TokenMenu />);

    // Пока меню открыто, сервер уронил токен и добавил состояние.
    act(() => {
      const state = useGameStore.getState();
      const currentMap = state.scene.maps[0]!;
      const current = currentMap.tokens[0]!;
      useGameStore.setState({
        scene: {
          ...state.scene,
          maps: [
            {
              ...currentMap,
              tokens: [
                {
                  ...current,
                  hpCurrent: 10,
                  elevation: 0,
                  conditions: [{ key: 'prone', name: 'Сбит с ног', rounds: null }],
                },
              ],
            },
          ],
        },
      });
    });

    fireEvent.change(screen.getByLabelText('Название'), { target: { value: 'Гоблин-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));

    const patch = (emitted.find((e) => e.event === 'token:patch')?.payload as { patch: Record<string, unknown> })
      .patch;
    expect(patch).toMatchObject({ name: 'Гоблин-2' });
    expect(patch).not.toHaveProperty('hpCurrent');
    expect(patch).not.toHaveProperty('elevation');
    expect(patch).not.toHaveProperty('conditions');
  });

  it('«Отпустить фамильяра» есть у призыва и удаляет токен', () => {
    const { socket, emitted: list } = fakeSocket();
    emitted = list;
    const map = makeMap('m1', [
      makeToken('t1', {
        name: 'Owl',
        summon: { casterTokenId: 'c1', spellKey: 'XPHB:Find Familiar' },
      }),
    ]);
    useGameStore.setState({ socket, scene: { maps: [map], activeMapId: 'm1', grid: { ...DEFAULT_GRID } } });
    render(<TokenMenu />);

    fireEvent.click(screen.getByRole('button', { name: 'Отпустить фамильяра' }));
    expect(emitted.find((e) => e.event === 'token:remove')?.payload).toMatchObject({ mapId: 'm1', id: 't1' });
    expect(useGameStore.getState().tokenMenuId).toBeNull();
  });

  it('DM применяет выбранное зелье к токену кнопкой справа от «Это токен игрока»', () => {
    render(<TokenMenu />);
    fireEvent.click(screen.getByRole('button', { name: 'Применить зелье' }));
    expect(screen.getByTestId('apply-potion-modal')).toBeTruthy();
    const options = screen.getAllByTestId('apply-potion-option');
    expect(options.length).toBeGreaterThan(0);
    fireEvent.click(options.find((el) => el.getAttribute('data-key') === 'XDMG:Potion of Healing')!);
    expect(emitted.find((e) => e.event === 'token:applyPotion')?.payload).toEqual({
      mapId: 'm1',
      tokenId: 't1',
      itemKey: 'XDMG:Potion of Healing',
    });
    expect(screen.queryByTestId('apply-potion-modal')).toBeNull();
  });

  it('закрытие без сохранения не отправляет token:update', () => {
    render(<TokenMenu />);

    fireEvent.change(screen.getByLabelText('Название'), { target: { value: 'Не сохранять' } });
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));

    expect(emitted.some((e) => e.event === 'token:patch')).toBe(false);
    expect(useGameStore.getState().tokenMenuId).toBeNull();
  });

  it('правка полей черновика не отправляет события до «Готово»', () => {
    render(<TokenMenu />);

    fireEvent.change(screen.getByLabelText('Текущее ХП'), { target: { value: '10' } });
    expect(emitted.some((e) => e.event === 'token:patch')).toBe(false);
    expect(useGameStore.getState().scene.maps[0]!.tokens[0]!.hpCurrent).toBe(30);
  });

  it('«Отвязать персонажа» снимает привязку игрока', () => {
    const { socket, emitted: list } = fakeSocket();
    emitted = list;
    const map = makeMap('m1', [
      makeToken('t1', { name: 'Гоблин', libraryItemId: 'lib1', isPlayerToken: true }),
    ]);
    useGameStore.setState({
      socket,
      selfId: 'p1',
      role: 'player',
      testMode: false,
      scene: { maps: [map], activeMapId: 'm1', grid: { ...DEFAULT_GRID } },
      viewMapId: 'm1',
      tokenMenuId: 't1',
      currentCharacterId: 'lib1',
      sheet: null,
    });
    render(<TokenMenu />);

    fireEvent.click(screen.getByRole('button', { name: 'Отвязать персонажа' }));

    expect(emitted.find((e) => e.event === 'player:setCharacter')?.payload).toEqual({ libraryItemId: null });
    expect(useGameStore.getState().tokenMenuId).toBeNull();
  });

  it('DM выдаёт предмет монстру на вкладке «Предметы»: выбор из каталога уходит в token:inventory', () => {
    render(<TokenMenu />);
    fireEvent.click(screen.getByTestId('token-tab-items'));
    expect(screen.getByTestId('inventory-panel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('inventory-add'));
    const picker = screen.getByTestId('inventory-picker');
    const option = picker.querySelector<HTMLButtonElement>('[data-key="XDMG:Cloak of Protection"]')!;
    fireEvent.click(option);

    const payload = emitted.find((event) => event.event === 'token:inventory')?.payload as {
      mapId: string;
      id: string;
      inventory: { key: string }[];
    };
    expect(payload).toMatchObject({ mapId: 'm1', id: 't1' });
    expect(payload.inventory).toHaveLength(1);
    expect(payload.inventory[0]).toMatchObject({ key: 'XDMG:Cloak of Protection' });
  });

  it('DM в меню предмета монстра может экипировать и удалить предмет (token:inventory)', () => {
    const map = makeMap('m1', [
      makeToken('t1', {
        name: 'Гоблин',
        hpMax: '30',
        hpCurrent: 30,
        inventory: [
          { id: 'cloak', key: 'XDMG:Cloak of Protection' },
          { id: 'ring', key: 'XDMG:Ring of Protection', equipped: true },
        ],
      }),
    ]);
    useGameStore.setState({
      scene: { maps: [map], activeMapId: 'm1', grid: { ...DEFAULT_GRID } },
      viewMapId: 'm1',
      tokenMenuId: 't1',
    });
    render(<TokenMenu />);
    fireEvent.click(screen.getByTestId('token-tab-items'));

    fireEvent.contextMenu(screen.getByTestId('inventory-item'));
    fireEvent.click(screen.getByTestId('inventory-equip-option'));
    const equipped = emitted.filter((event) => event.event === 'token:inventory').at(-1)?.payload as {
      inventory: { id: string; equipped?: boolean }[];
    };
    expect(equipped.inventory.find((item) => item.id === 'cloak')).toMatchObject({ equipped: true });

    fireEvent.contextMenu(screen.getByTestId('inventory-slot-ring1'));
    fireEvent.click(screen.getByTestId('inventory-delete-option'));
    const deleted = emitted.filter((event) => event.event === 'token:inventory').at(-1)?.payload as {
      inventory: { id: string }[];
    };
    expect(deleted.inventory.some((item) => item.id === 'ring')).toBe(false);
    expect(deleted.inventory.map((item) => item.id)).toContain('cloak');
  });

  it('вкладка «Предметы» скрыта у токена персонажа', () => {
    const map = makeMap('m1', [makeToken('t1', { name: 'Конан', character: true, libraryItemId: 'lib1' })]);
    useGameStore.setState({
      scene: { maps: [map], activeMapId: 'm1', grid: { ...DEFAULT_GRID } },
      viewMapId: 'm1',
      tokenMenuId: 't1',
    });
    render(<TokenMenu />);
    expect(screen.queryByTestId('token-tab-items')).toBeNull();
  });

  it('пассивные эффекты предметов видны в меню токена: AC, скорость, инициатива, защиты', () => {
    const { socket, emitted: list } = fakeSocket();
    emitted = list;
    const effects = [
      {
        id: 'item-boots',
        name: 'Сапоги странника',
        duration: { type: 'permanent' as const },
        modifiers: [
          { id: 'm1', target: 'ac' as const, mode: 'add' as const, value: 2 },
          { id: 'm2', target: 'speed' as const, mode: 'add' as const, value: 10 },
          { id: 'm3', target: 'initiative' as const, mode: 'add' as const, value: 2 },
          {
            id: 'm4',
            target: 'damage' as const,
            mode: 'resistance' as const,
            filter: { damageType: 'fire' },
          },
        ],
      },
    ];
    const map = makeMap('m1', [
      makeToken('t1', {
        name: 'Герой',
        character: true,
        libraryItemId: 'lib1',
        isPlayerToken: true,
        ac: '13',
        speed: 30,
        hpMax: '20',
        hpCurrent: 20,
        initiativeBonus: '+1',
        damageDefenses: [],
        effects: effects as never,
      }),
    ]);
    useGameStore.setState({
      socket,
      selfId: 'p1',
      role: 'player',
      testMode: false,
      scene: { maps: [map], activeMapId: 'm1', grid: { ...DEFAULT_GRID } },
      viewMapId: 'm1',
      tokenMenuId: 't1',
      currentCharacterId: 'lib1',
      sheet: {
        name: 'Герой',
        abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        proficiencyBonus: '2',
        saves: {},
        skills: {},
        attacks: [],
        classes: [],
        spells: [],
        hpMax: '',
        ac: '13',
        acManual: false,
        speed: 30,
        senses: [],
        damageDefenses: [],
        inventory: [],
      },
      customItems: [],
    });
    render(<TokenMenu />);

    const stats = document.querySelector('.tm-stats')!.textContent ?? '';
    expect(stats).toContain('AC 15');
    expect(stats).toContain('+2');
    expect(stats).toContain('40 фт');
    expect((screen.getByLabelText('Класс брони (AC)') as HTMLInputElement).value).toBe('15');
    expect((screen.getByLabelText('Скорость, фт') as HTMLInputElement).value).toBe('40');
    expect((screen.getByLabelText('Бонус инициативы') as HTMLInputElement).value).toBe('+3');
    expect(screen.getByTitle(/Сопротивление: Огонь/)).toBeInTheDocument();
  });

  it('в статблоке токена видны стрелки преимущества и помехи на спасбросках', () => {
    const { socket } = fakeSocket();
    const map = makeMap('m1', [
      makeToken('t1', {
        name: 'Конан',
        character: true,
        libraryItemId: 'lib1',
        isPlayerToken: true,
        statblock: {
          abilities: { str: 16, dex: 14, con: 12, int: 10, wis: 10, cha: 8 },
          saves: { str: 5 },
        },
        effects: [
          {
            id: 'bias',
            name: 'Амулет',
            duration: { type: 'permanent' as const },
            modifiers: [
              { id: 'm1', target: 'save' as const, mode: 'advantage' as const, filter: { ability: 'str' } },
              { id: 'm2', target: 'save' as const, mode: 'disadvantage' as const, filter: { ability: 'dex' } },
            ],
          },
        ] as never,
      }),
    ]);
    useGameStore.setState({
      socket,
      selfId: 'dm',
      role: 'dm',
      testMode: false,
      scene: { maps: [map], activeMapId: 'm1', grid: { ...DEFAULT_GRID } },
      viewMapId: 'm1',
      tokenMenuId: 't1',
      currentCharacterId: null,
      sheet: null,
    });
    render(<TokenMenu />);
    fireEvent.click(screen.getByRole('button', { name: 'Статблок' }));

    expect(screen.getByTestId('save-bias-str').textContent).toBe('▲');
    expect(screen.getByTestId('save-bias-dex').textContent).toBe('▼');
    expect(screen.queryByTestId('save-bias-wis')).toBeNull();
  });

  it('у токена персонажа статы read-only, статблок показывает данные листа', () => {
    const { socket, emitted: list } = fakeSocket();
    emitted = list;
    const map = makeMap('m1', [
      makeToken('t1', {
        name: 'Конан',
        libraryItemId: 'lib1',
        isPlayerToken: true,
        character: true,
        ac: '16',
        hpMax: '20',
        hpCurrent: 12,
        initiativeBonus: '+2',
        speed: 25,
        attacks: [{ name: 'Меч', hit: 'd20+5', damage: 'd8+3' } as never],
        statblock: {
          abilities: { str: 16, dex: 14, con: 12, int: 10, wis: 10, cha: 8 },
          saves: { str: 5 },
          multiattack: 2,
        },
      }),
    ]);
    useGameStore.setState({
      socket,
      selfId: 'dm',
      role: 'dm',
      testMode: false,
      scene: { maps: [map], activeMapId: 'm1', grid: { ...DEFAULT_GRID } },
      viewMapId: 'm1',
      tokenMenuId: 't1',
      currentCharacterId: null,
      sheet: null,
    });
    render(<TokenMenu />);

    expect(screen.getByLabelText('Название')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Бонус инициативы')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Класс брони (AC)')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Текущее ХП')).toHaveAttribute('readonly');

    fireEvent.click(screen.getByRole('button', { name: 'Статблок' }));
    expect(screen.getByDisplayValue('16')).toHaveAttribute('readonly');
    expect(screen.getByDisplayValue('5')).toHaveAttribute('readonly');
    expect(screen.getByDisplayValue('2')).toHaveAttribute('readonly');
    expect(screen.getByDisplayValue('d20+5')).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: '+ Добавить атаку' })).toBeNull();
  });
});
