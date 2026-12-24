import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterSheet } from 'shared/domain';
import { fakeSocket, makeMap, makeScene, makeToken, type EmittedEvent } from '../test/fixtures';
import { useGameStore } from '../store/useGameStore';
import { defaultSheet } from '../lib/sheet';
import CharacterSheetModal from './CharacterSheetModal';

let emitted: EmittedEvent[] = [];

beforeEach(() => {
  const { socket, emitted: list } = fakeSocket();
  emitted = list;
  useGameStore.setState({
    socket,
    selfId: 'p1',
    players: [{ id: 'p1', name: 'Игрок', role: 'player', isConnected: true }],
    sheet: { ...defaultSheet(), name: 'Тест' },
  });
});

describe('CharacterSheetModal', () => {
  it('«Сохранить» отправляет sheet:patch с черновиком и закрывает окно', () => {
    const onClose = vi.fn();
    render(<CharacterSheetModal open onClose={onClose} />);

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Сила' }), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    const update = emitted.find((e) => e.event === 'sheet:patch');
    expect(update).toBeTruthy();
    expect((update!.payload as { sheet: CharacterSheet }).sheet.abilities.str).toBe(18);
  });

  it('отправляет base снимка, открытого до правок', () => {
    render(<CharacterSheetModal open onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Имя персонажа'), { target: { value: 'Новое имя' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    const payload = emitted.find((e) => e.event === 'sheet:patch')!.payload as {
      sheet: CharacterSheet;
      base: CharacterSheet;
    };
    expect(payload.base.name).toBe('Тест');
    expect(payload.sheet.name).toBe('Новое имя');
  });

  it('друид выбирает Природный орден на вкладке «Таланты» и сохраняет выбор', () => {
    useGameStore.setState({
      sheet: { ...defaultSheet(), name: 'Тест', classes: [{ className: 'druid', level: 1 }] },
    });
    render(<CharacterSheetModal open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Таланты/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Маг/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    const payload = emitted.find((e) => e.event === 'sheet:patch')!.payload as { sheet: CharacterSheet };
    expect(payload.sheet.choices).toEqual([
      { kind: 'featureOption', key: 'druid:primalOrder', list: 'magician' },
    ]);
  });

  it('выбор вида сохраняет race и выставляет скорость вида', () => {
    render(<CharacterSheetModal open onClose={vi.fn()} />);

    fireEvent.change(screen.getByRole('combobox', { name: 'Вид' }), { target: { value: 'XPHB:Goliath' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    const update = emitted.find((e) => e.event === 'sheet:patch');
    expect(update).toBeTruthy();
    const sheet = (update!.payload as { sheet: CharacterSheet }).sheet;
    expect(sheet.race).toEqual({ key: 'XPHB:Goliath' });
    expect(sheet.speed).toBe(35);
  });

  it('AC: новый лист без галки считает AC по правилам, галка включает ручной ввод', () => {
    useGameStore.setState({
      sheet: {
        ...defaultSheet(),
        name: 'Тест',
        abilities: { str: 10, dex: 16, con: 10, int: 10, wis: 10, cha: 10 },
      },
    });
    render(<CharacterSheetModal open onClose={vi.fn()} />);
    const checkbox = screen.getByTestId('sheet-ac-manual') as HTMLInputElement;
    const input = screen.getByTestId('sheet-ac-input') as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(input.disabled).toBe(true);
    expect(input.value).toBe('13'); // 10 + Ловкость 16 (+3)

    fireEvent.click(checkbox);
    expect(input.disabled).toBe(false);
    fireEvent.change(input, { target: { value: '17' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    const payload = emitted.find((e) => e.event === 'sheet:patch')!.payload as { sheet: CharacterSheet };
    expect(payload.sheet.acManual).toBe(true);
    expect(payload.sheet.ac).toBe('17');
  });

  it('инвентарь: предмет из каталога попадает в рюкзак и надевается кликом перед сохранением', () => {
    render(<CharacterSheetModal open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Инвентарь' }));
    fireEvent.click(screen.getByTestId('inventory-add'));
    fireEvent.click(
      screen.getByTestId('inventory-picker').querySelector('[data-key="XDMG:Ring of Protection"]')!
    );
    fireEvent.click(screen.getByTestId('inventory-item'));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    const payload = emitted.find((e) => e.event === 'sheet:patch')!.payload as { sheet: CharacterSheet };
    expect(payload.sheet.inventory).toHaveLength(1);
    expect(payload.sheet.inventory?.[0]).toMatchObject({ key: 'XDMG:Ring of Protection', equipped: true });
  });

  it('инвентарь: входящий предмет вливается в открытый черновик и сохраняется вместе с правками', () => {
    useGameStore.setState({
      sheet: { ...defaultSheet(), name: 'Тест', inventory: [] },
      sheetDelta: null,
    });
    render(<CharacterSheetModal open onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Имя персонажа'), { target: { value: 'Новое имя' } });
    fireEvent.click(screen.getByRole('button', { name: 'Инвентарь' }));

    const added = { id: 'gift', key: 'XDMG:Ring of Protection' };
    const updatedSheet: CharacterSheet = {
      ...useGameStore.getState().sheet!,
      name: 'Тест',
      inventory: [added],
    };
    act(() => {
      useGameStore.getState().onSheetUpdate({
        sheet: updatedSheet,
        inventoryDelta: { updated: [], added: [added], removed: [] },
      });
    });
    expect(
      screen.getAllByTestId('inventory-item').some((el) => el.getAttribute('data-key') === added.key)
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    const payload = emitted.find((e) => e.event === 'sheet:patch')!.payload as { sheet: CharacterSheet };
    expect(payload.sheet.name).toBe('Новое имя');
    expect(payload.sheet.inventory).toMatchObject([{ id: 'gift', key: 'XDMG:Ring of Protection' }]);
  });

  it('меню «Отдать» показывает только онлайн-игроков с персонажем, кроме себя и DM', () => {
    useGameStore.setState({
      players: [
        { id: 'p1', name: 'Я', role: 'player', isConnected: true, hasCharacter: true },
        { id: 'p2', name: 'Боб', role: 'player', isConnected: true, hasCharacter: true },
        { id: 'p3', name: 'Офлайн', role: 'player', isConnected: false, hasCharacter: true },
        { id: 'p4', name: 'Безлиста', role: 'player', isConnected: true, hasCharacter: false },
        { id: 'dm', name: 'Мастер', role: 'dm', isConnected: true, hasCharacter: true },
      ],
      sheet: {
        ...defaultSheet(),
        name: 'Тест',
        inventory: [{ id: 'ring', key: 'XDMG:Ring of Protection' }],
      },
      sheetDelta: null,
    });
    render(<CharacterSheetModal open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Инвентарь' }));
    fireEvent.contextMenu(screen.getByTestId('inventory-item'));
    expect(screen.getAllByTestId('inventory-give-option').map((el) => el.textContent)).toEqual([
      'Отдать: Боб',
    ]);
  });

  it('характеристика заклинаний сохраняется в лист', () => {
    render(<CharacterSheetModal open onClose={vi.fn()} />);

    fireEvent.change(
      screen.getByRole('combobox', { name: 'Характеристика заклинаний (для всех кастов)' }),
      { target: { value: 'wis' } }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    const update = emitted.find((e) => e.event === 'sheet:patch');
    expect((update!.payload as { sheet: CharacterSheet }).sheet.spellAbility).toBe('wis');
  });

  it('Escape закрывает окно, не применяя черновик', () => {
    const onClose = vi.fn();
    render(<CharacterSheetModal open onClose={onClose} />);

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Сила' }), { target: { value: '20' } });
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(emitted.some((e) => e.event === 'sheet:patch')).toBe(false);
    expect(useGameStore.getState().sheet?.abilities.str).not.toBe(20);
  });

  it('без open ничего не рендерит', () => {
    const { container } = render(<CharacterSheetModal open={false} onClose={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('read-only: показывает чужой лист, скрывает сохранение и блокирует поля', () => {
    const onClose = vi.fn();
    const foreign = { ...defaultSheet(), name: 'Чужой герой' };
    render(
      <CharacterSheetModal
        open
        onClose={onClose}
        sheetOverride={foreign}
        tokenOverride={makeToken('t1')}
        readOnly
      />
    );

    expect(screen.getByDisplayValue('Чужой герой')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Сохранить' })).toBeNull();
    // В браузере disabled fieldset блокирует все поля; JSDOM не пробрасывает disabled на input.
    expect((document.querySelector('fieldset.sheet-readonly') as HTMLFieldSetElement).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Закрыть' })).toBeTruthy();
  });

  it('поле «Попадание» атаки редактируется и уходит в sheet:patch (кэнсэй-монах)', () => {
    useGameStore.setState({
      sheet: {
        ...defaultSheet(),
        name: 'Тест',
        classes: [{ className: 'monk', level: 5, subclass: 'kensei' }],
        attacks: [
          {
            id: 'a1',
            name: 'Длинный меч',
            hit: 'd20+5',
            damage: '1d8+3',
            rangeType: 'melee',
            rangeNormal: 5,
            rangeLong: 0,
            weaponKey: 'XPHB:Longsword',
          },
        ],
      },
    });
    render(<CharacterSheetModal open onClose={vi.fn()} />);

    const hit = screen.getByDisplayValue('d20+5') as HTMLInputElement;
    expect(hit.readOnly).toBe(false);
    fireEvent.change(hit, { target: { value: 'd20+7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    const update = emitted.find((e) => e.event === 'sheet:patch');
    const saved = (update!.payload as { sheet: CharacterSheet }).sheet.attacks[0]!;
    expect(saved.hit).toBe('d20+7');
    expect(saved.manualHit).toBe(true);
  });

  it('показывает иммунитеты к состояниям от эффектов', () => {
    useGameStore.setState({
      scene: makeScene([
        makeMap('m1', [
          makeToken('t1', {
            libraryItemId: 'lib1',
            effects: [
              {
                id: 'ef1',
                name: "Heroes' Feast",
                duration: { type: 'permanent' },
                modifiers: [],
                conditionImmunities: ['frightened', 'poisoned'],
              },
            ],
          }),
        ]),
      ]),
      viewMapId: 'm1',
      currentCharacterId: 'lib1',
    });
    render(<CharacterSheetModal open onClose={vi.fn()} />);

    expect(screen.getByText('Иммунитеты к состояниям')).toBeTruthy();
    expect(screen.getByText('Испуган')).toBeTruthy();
    expect(screen.getByText('Отравлен')).toBeTruthy();
  });

  it('AC: пассивные эффекты надетых предметов из черновика меняют расчётный AC сразу', () => {
    const artifact = {
      key: 'CUSTOM:Амулет защиты',
      name: 'Амулет защиты',
      source: 'CUSTOM',
      rarity: 'rare' as const,
      slot: 'trinket' as const,
      description: '',
      mechanics: { effects: [{ modifiers: [{ target: 'ac' as const, mode: 'add' as const, value: 2 }] }] },
    } as const;
    useGameStore.setState({
      customItems: [artifact as never],
      scene: makeScene([]),
      viewMapId: 'm1',
      currentCharacterId: null,
      sheet: {
        ...defaultSheet(),
        name: 'Тест',
        abilities: { str: 10, dex: 16, con: 10, int: 10, wis: 10, cha: 10 },
        inventory: [{ id: 'trinket', key: artifact.key }],
      },
      sheetDelta: null,
    });
    render(<CharacterSheetModal open onClose={vi.fn()} />);
    expect((screen.getByTestId('sheet-ac-input') as HTMLInputElement).value).toBe('13');

    fireEvent.click(document.querySelectorAll('.sheet-tabs button')[3]!);
    fireEvent.click(screen.getByTestId('inventory-item'));
    fireEvent.click(document.querySelectorAll('.sheet-tabs button')[0]!);
    expect((screen.getByTestId('sheet-ac-input') as HTMLInputElement).value).toBe('15');
  });

  it('AC: сохранённый item-эффект не удваивается, прочие эффекты токена учитываются', () => {
    useGameStore.setState({
      customItems: [],
      sheet: {
        ...defaultSheet(),
        name: 'Тест',
        abilities: { str: 10, dex: 16, con: 10, int: 10, wis: 10, cha: 10 },
        inventory: [{ id: 'ring', key: 'XDMG:Ring of Protection', equipped: true }],
      },
      scene: makeScene([
        makeMap('m1', [
          makeToken('t1', {
            libraryItemId: 'lib1',
            effects: [
              {
                id: 'ef-item',
                name: 'Ring of Protection',
                sourceKey: 'item:ring#0',
                duration: { type: 'permanent' },
                modifiers: [{ id: 'm1', target: 'ac', mode: 'add', value: 1 }],
              },
              {
                id: 'ef-shield',
                name: 'Shield',
                sourceKey: 'spell:shield',
                duration: { type: 'rounds', rounds: 1 },
                modifiers: [{ id: 'm2', target: 'ac', mode: 'add', value: 1 }],
              },
            ],
          }),
        ]),
      ]),
      viewMapId: 'm1',
      currentCharacterId: 'lib1',
      sheetDelta: null,
    });
    render(<CharacterSheetModal open onClose={vi.fn()} />);
    const input = screen.getByTestId('sheet-ac-input') as HTMLInputElement;
    expect(input.value).toBe('15'); // 10 + dex 3 + item 1 + spell 1
  });

  it('бонус к сейвам от надетого предмета виден в карточке и обновляется при надевании', () => {
    const artifact = {
      key: 'CUSTOM:Амулет воли',
      name: 'Амулет воли',
      source: 'CUSTOM',
      rarity: 'uncommon' as const,
      slot: 'neck' as const,
      description: '',
      mechanics: {
        effects: [
          {
            modifiers: [
              { target: 'save' as const, mode: 'add' as const, value: 2 },
              { target: 'save' as const, mode: 'advantage' as const, filter: { ability: 'wis' } },
              { target: 'save' as const, mode: 'disadvantage' as const, filter: { ability: 'str' } },
            ],
          },
        ],
      },
    };
    useGameStore.setState({
      customItems: [artifact as never],
      scene: makeScene([]),
      viewMapId: 'm1',
      currentCharacterId: null,
      sheet: {
        ...defaultSheet(),
        name: 'Тест',
        abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        saves: {},
        inventory: [{ id: 'amulet', key: artifact.key }],
      },
      sheetDelta: null,
    });
    render(<CharacterSheetModal open onClose={vi.fn()} />);
    expect(screen.getByTestId('save-badge-str').textContent).toBe('+0');
    expect(screen.queryByTestId('save-bias-wis')).toBeNull();

    fireEvent.click(document.querySelectorAll('.sheet-tabs button')[3]!);
    fireEvent.click(screen.getByTestId('inventory-item'));
    fireEvent.click(document.querySelectorAll('.sheet-tabs button')[0]!);
    expect(screen.getByTestId('save-badge-str').textContent).toBe('+0+2');
    expect(screen.getByTestId('save-bias-wis').textContent).toBe('▲');
    expect(screen.getByTestId('save-bias-str').textContent).toBe('▼');
    expect(screen.queryByTestId('save-bias-dex')).toBeNull();
  });

  it('предмет-оружие (quarterstaff) и щит надеваются одновременно, вытесняя выбранную в руке атаку', () => {
    const rod = {
      key: 'CUSTOM:Посох',
      name: 'Посох',
      source: 'CUSTOM',
      rarity: 'rare' as const,
      slot: 'held' as const,
      description: '',
      weapon: { weaponKey: 'XPHB:Quarterstaff' },
      mechanics: {},
    };
    useGameStore.setState({
      customItems: [rod as never],
      scene: makeScene([]),
      viewMapId: 'm1',
      currentCharacterId: null,
      sheet: {
        ...defaultSheet(),
        name: 'Тест',
        attacks: [
          {
            id: 'rapier',
            name: 'Рапира',
            hit: 'd20+5',
            damage: '1d8+3',
            rangeType: 'melee',
            rangeNormal: 5,
            rangeLong: 0,
            weaponKey: 'XPHB:Rapier',
          },
        ],
        hands: { right: 'rapier' },
        inventory: [
          { id: 'rod', key: rod.key },
          { id: 'shield', key: 'XPHB:Shield' },
        ],
      },
      sheetDelta: null,
    });
    render(<CharacterSheetModal open onClose={vi.fn()} />);

    fireEvent.click(document.querySelectorAll('.sheet-tabs button')[3]!);
    fireEvent.click(document.querySelector('[data-testid="inventory-item"][data-key="CUSTOM:Посох"]')!);
    fireEvent.click(document.querySelector('[data-testid="inventory-item"][data-key="XPHB:Shield"]')!);
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    const payload = emitted.find((e) => e.event === 'sheet:patch')!.payload as { sheet: CharacterSheet };
    expect(payload.sheet.hands).toBeUndefined();
    expect(payload.sheet.inventory?.find((item) => item.id === 'rod')).toMatchObject({
      equipped: true,
      hand: 'right',
    });
    expect(payload.sheet.inventory?.find((item) => item.id === 'shield')).toMatchObject({
      equipped: true,
      hand: 'left',
    });
  });

  it('пассивные эффекты предмета: скорость, макс. HP, проверки и защиты видны в карточке', () => {
    const boots = {
      key: 'CUSTOM:Сапоги странника',
      name: 'Сапоги странника',
      source: 'CUSTOM',
      rarity: 'uncommon' as const,
      slot: 'feet' as const,
      description: '',
      mechanics: {
        effects: [
          {
            modifiers: [
              { target: 'speed' as const, mode: 'add' as const, value: 10 },
              { target: 'maxHp' as const, mode: 'add' as const, value: 5 },
              { target: 'check' as const, mode: 'add' as const, value: 2 },
              { target: 'damage' as const, mode: 'resistance' as const, filter: { damageType: 'fire' } },
            ],
          },
        ],
      },
    };
    useGameStore.setState({
      customItems: [boots as never],
      scene: makeScene([]),
      viewMapId: 'm1',
      currentCharacterId: null,
      sheet: {
        ...defaultSheet(),
        name: 'Тест',
        abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        classes: [{ className: 'fighter', level: 1 }],
        saves: {},
        inventory: [{ id: 'boots', key: boots.key, equipped: true }],
      },
      sheetDelta: null,
    });
    render(<CharacterSheetModal open onClose={vi.fn()} />);
    expect(screen.getByTestId('sheet-hero-speed').textContent).toBe('40');
    expect(screen.getByTestId('sheet-speed-effective').textContent).toContain('40');
    expect(screen.getByTestId('sheet-hero-hp').textContent).toBe('15'); // 10 + 5
    const acrobatics = screen
      .getAllByTestId('skill-row')
      .find((row) => row.textContent?.includes('Акробатика'));
    expect(acrobatics?.textContent).toContain('+0+2');
    expect(screen.getByTestId('sheet-item-defenses').textContent).toContain('Ог');
  });
});
