import { useState, type ComponentProps } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InventoryItem } from 'shared/domain';
import { useGameStore } from '../store/useGameStore';
import InventoryPanel from './InventoryPanel';

function Harness({
  initial = [],
  recipients,
  onGive,
  handContext,
}: {
  initial?: InventoryItem[];
  recipients?: { id: string; name: string }[];
  onGive?: (toPlayerId: string, itemId: string, qty: number) => void;
  handContext?: ComponentProps<typeof InventoryPanel>['handContext'];
}) {
  const [items, setItems] = useState<InventoryItem[]>(initial);
  return (
    <>
      <InventoryPanel
        inventory={items}
        onChange={setItems}
        recipients={recipients}
        onGive={onGive}
        handContext={handContext}
      />
      <output data-testid="inventory-state">{JSON.stringify(items)}</output>
    </>
  );
}

const state = (): InventoryItem[] => JSON.parse(screen.getByTestId('inventory-state').textContent ?? '[]');
const slot = (key: string) => screen.getByTestId(`inventory-slot-${key}`);
const belt = (n: number) => screen.getByTestId(`inventory-belt-${n}`);
const picker = () => screen.getByTestId('inventory-picker');
const catalogOption = (key: string) => picker().querySelector<HTMLButtonElement>(`[data-key="${key}"]`)!;
const backpackItem = (key: string) => {
  const el = screen
    .getAllByTestId('inventory-item')
    .find((entry) => entry.getAttribute('data-key') === key);
  if (!el) throw new Error(`no backpack item ${key}`);
  return el;
};

function addFromCatalog(key: string) {
  fireEvent.click(screen.getByTestId('inventory-add'));
  fireEvent.click(catalogOption(key));
}

function dragTo(from: Element, to: Element) {
  const dataTransfer = { effectAllowed: '', dropEffect: '', setData: () => {}, getData: () => '' };
  fireEvent.dragStart(from, { dataTransfer });
  fireEvent.dragOver(to, { dataTransfer });
  fireEvent.drop(to, { dataTransfer });
}

afterEach(() => {
  useGameStore.setState({ customItems: [] });
});

describe('InventoryPanel: броня и две руки', () => {
  it('броня надевается в слот брони, щит — только в левую руку, палочка — в свободную руку', () => {
    render(<Harness />);
    addFromCatalog('XPHB:Plate Armor');
    fireEvent.click(backpackItem('XPHB:Plate Armor'));
    expect(state()[0]).toMatchObject({ key: 'XPHB:Plate Armor', equipped: true });
    expect(slot('armor').getAttribute('aria-label')).toBe('Броня: Латный доспех');

    addFromCatalog('XPHB:Shield');
    fireEvent.click(backpackItem('XPHB:Shield'));
    expect(state().find((i) => i.key === 'XPHB:Shield')).toMatchObject({ equipped: true, hand: 'left' });
    expect(slot('handLeft').getAttribute('aria-label')).toBe('Левая рука: Щит');

    addFromCatalog('XDMG:Wand of Web');
    fireEvent.click(backpackItem('XDMG:Wand of Web'));
    expect(state().find((i) => i.key === 'XDMG:Wand of Web')).toMatchObject({ equipped: true, hand: 'right' });
  });

  it('пустые слоты показывают иконку-подсказку, занятые — нет', () => {
    render(<Harness />);
    expect(screen.getByTestId('inventory-slot-ghost-head').getAttribute('src')).toBe(
      '/items/slots/icons/helm.svg?v=4'
    );
    expect(screen.getByTestId('inventory-slot-ghost-feet').getAttribute('src')).toBe(
      '/items/slots/icons/boot.svg?v=4'
    );
    expect(screen.getByTestId('inventory-slot-ghost-handLeft').getAttribute('src')).toBe(
      '/items/slots/icons/shield.svg?v=4'
    );

    addFromCatalog('XPHB:Shield');
    fireEvent.click(backpackItem('XPHB:Shield'));
    expect(screen.queryByTestId('inventory-slot-ghost-handLeft')).toBeNull();
    expect(screen.getByTestId('inventory-slot-ghost-head')).toBeTruthy();
  });

  it('рука с оружием недоступна: двуручное в правой блокирует обе руки, щит нельзя бросить в правую', () => {
    const sword = {
      id: 'gs',
      name: 'Greatsword',
      hit: 'd20+5',
      damage: '2d6+3',
      rangeType: 'melee' as const,
      rangeNormal: 5,
      rangeLong: 0,
      weaponKey: 'XPHB:Greatsword',
    };
    render(
      <Harness
        initial={[
          { id: 'sh', key: 'XPHB:Shield' },
          { id: 'w', key: 'XDMG:Wand of Web' },
          { id: 'a', key: 'XPHB:Leather Armor' },
        ]}
        handContext={{ attacks: [sword], hands: { right: 'gs' } }}
      />
    );
    dragTo(backpackItem('XPHB:Shield'), slot('handLeft'));
    dragTo(backpackItem('XDMG:Wand of Web'), slot('handRight'));
    expect(state().every((i) => !i.equipped)).toBe(true);
    dragTo(backpackItem('XPHB:Leather Armor'), slot('armor'));
    expect(state().find((i) => i.id === 'a')).toMatchObject({ equipped: true });
  });
});

describe('InventoryPanel: рюкзак, пояс и слоты', () => {
  it('кастомное зелье комнаты видно в каталоге и кладётся в рюкзак/на пояс', () => {
    useGameStore.setState({
      customItems: [
        {
          key: 'CUSTOM:Тестовое зелье',
          name: 'Тестовое зелье',
          source: 'CUSTOM',
          rarity: 'rare',
          consumable: 'potion',
          description: 'Из конструктора',
          color: '#44aa88',
          mechanics: {},
          use: { cost: 'bonus', effects: [{ durationRounds: 600, tempHp: 5 }] },
        },
      ],
    });
    render(<Harness />);
    fireEvent.click(screen.getByTestId('inventory-add'));
    const option = catalogOption('CUSTOM:Тестовое зелье');
    const pickerDesc = option.querySelector('.inv-picker-desc')?.textContent ?? '';
    expect(pickerDesc).toContain('Из конструктора');
    expect(pickerDesc).toContain('Длительность: 1 час');
    expect(pickerDesc).not.toContain('Тестовое зелье');
    expect(option.querySelector('.potion-desc-header')?.textContent).toContain('Редкость: редкий');
    expect(option.querySelector('.potion-desc-body')?.textContent).toContain('5 временных хитов');
    fireEvent.click(option);
    const backpack = backpackItem('CUSTOM:Тестовое зелье');
    expect(backpack).toBeTruthy();
    expect(backpack.getAttribute('title')?.match(/Тестовое зелье/g)).toHaveLength(1);
    fireEvent.click(backpack);
    expect(state()).toMatchObject([{ key: 'CUSTOM:Тестовое зелье', qty: 1, beltSlot: 1 }]);
  });
  it('показывает слоты экипировки, два слота пояса и пустой рюкзак', () => {
    render(<Harness />);
    for (const key of ['head', 'eyes', 'neck', 'cloak', 'armor', 'hands', 'belt', 'ring1', 'ring2', 'handRight', 'handLeft', 'trinket', 'feet']) {
      expect(slot(key)).toBeTruthy();
    }
    expect(slot('head').textContent).toContain('Голова');
    expect(slot('belt').textContent).toContain('Пояс');
    expect(belt(1).textContent).toContain('Пояс 1');
    expect(belt(2).textContent).toContain('Пояс 2');
    expect(screen.getByTestId('inventory-backpack-empty')).toBeTruthy();
    expect(screen.queryByTestId('inventory-picker')).toBeNull();
  });

  it('каталог кладёт предмет в рюкзак; клик по экипировке надевает её в слот', () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('inventory-add'));
    const options = within(picker()).getAllByTestId('inventory-catalog-option');
    expect(options.length).toBe(139);
    expect(options.some((el) => el.getAttribute('data-key') === 'XDMG:Potion of Healing')).toBe(true);

    fireEvent.click(catalogOption('XDMG:Ring of Protection'));
    expect(state()).toMatchObject([{ key: 'XDMG:Ring of Protection' }]);
    expect(state()[0]?.equipped).toBeUndefined();
    expect(screen.queryByTestId('inventory-picker')).toBeNull();

    fireEvent.click(backpackItem('XDMG:Ring of Protection'));
    expect(state()[0]).toMatchObject({ key: 'XDMG:Ring of Protection', equipped: true });
    expect(slot('ring1').getAttribute('aria-label')).toBe('Кольцо 1: Кольцо защиты');
  });

  it('каталог: поиск и фильтр по слоту', () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('inventory-add'));
    const search = screen.getByTestId('inventory-search');
    const filter = screen.getByTestId('inventory-slot-filter');

    expect(within(picker()).getAllByTestId('inventory-catalog-option')).toHaveLength(139);

    fireEvent.change(search, { target: { value: 'интеллект' } });
    expect(within(picker()).getAllByTestId('inventory-catalog-option').map((el) => el.getAttribute('data-key'))).toEqual([
      'XDMG:Headband of Intellect',
      'XDMG:Ioun Stone, Intellect',
    ]);

    fireEvent.change(search, { target: { value: '' } });
    fireEvent.change(filter, { target: { value: 'head' } });
    expect(within(picker()).getAllByTestId('inventory-catalog-option').map((el) => el.getAttribute('data-key'))).toEqual([
      'XDMG:Headband of Intellect',
      'XDMG:Circlet of Blasting',
      'XDMG:Hat of Disguise',
      'XDMG:Helm of Comprehending Languages',
    ]);

    fireEvent.change(filter, { target: { value: 'shield' } });
    expect(
      within(picker())
        .getAllByTestId('inventory-catalog-option')
        .map((el) => el.getAttribute('data-key'))
    ).toEqual([
      'XDMG:Sentinel Shield',
      'XDMG:Spellguard Shield',
      'XDMG:Shield of Expression',
      'XDMG:Animated Shield',
      'XDMG:Arrow-Catching Shield',
      'XDMG:Shield of Missile Attraction',
      'XDMG:Shield of the Cavalier',
      'XPHB:Shield',
    ]);

    fireEvent.change(filter, { target: { value: 'held' } });
    expect(within(picker()).getAllByTestId('inventory-catalog-option')).toHaveLength(23);

    fireEvent.change(filter, { target: { value: 'consumable' } });
    expect(within(picker()).getAllByTestId('inventory-catalog-option')).toHaveLength(33);
    fireEvent.change(search, { target: { value: 'огню' } });
    expect(within(picker()).getAllByTestId('inventory-catalog-option').map((el) => el.getAttribute('data-key'))).toEqual([
      'XDMG:Potion of Fire Resistance',
    ]);

    fireEvent.change(search, { target: { value: 'граната' } });
    expect(within(picker()).getAllByTestId('inventory-catalog-option').map((el) => el.getAttribute('data-key'))).toEqual([
      'XDMG:Fragmentation Grenade',
      'XDMG:Smoke Grenade',
    ]);

    fireEvent.change(search, { target: { value: 'нет-такого' } });
    expect(within(picker()).queryAllByTestId('inventory-catalog-option')).toHaveLength(0);
    expect(screen.getByTestId('inventory-catalog-empty')).toBeTruthy();
  });

  it('при повторном открытии каталога поиск и фильтр сбрасываются', () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('inventory-add'));
    fireEvent.change(screen.getByTestId('inventory-search'), { target: { value: 'интеллект' } });
    fireEvent.change(screen.getByTestId('inventory-slot-filter'), { target: { value: 'head' } });
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    fireEvent.click(screen.getByTestId('inventory-add'));
    expect(within(picker()).getAllByTestId('inventory-catalog-option')).toHaveLength(139);
    expect((screen.getByTestId('inventory-search') as HTMLInputElement).value).toBe('');
    expect((screen.getByTestId('inventory-slot-filter') as HTMLSelectElement).value).toBe('all');
  });

  it('выбор другого предмета в слот возвращает прежний в рюкзак', () => {
    render(<Harness />);
    addFromCatalog('XDMG:Cloak of Protection');
    fireEvent.click(backpackItem('XDMG:Cloak of Protection'));
    addFromCatalog('XDMG:Mantle of Spell Resistance');
    fireEvent.click(backpackItem('XDMG:Mantle of Spell Resistance'));

    expect(slot('cloak').getAttribute('aria-label')).toBe('Плащ: Мантия сопротивления заклинаниям');
    const items = state();
    expect(items).toHaveLength(2);
    expect(items.filter((item) => item.equipped)).toEqual([
      expect.objectContaining({ key: 'XDMG:Mantle of Spell Resistance', equipped: true }),
    ]);
    expect(backpackItem('XDMG:Cloak of Protection')).toBeTruthy();
  });

  it('клик по надетому предмету снимает его обратно в рюкзак', () => {
    render(<Harness initial={[{ id: 'c1', key: 'XDMG:Cloak of Protection', equipped: true }]} />);
    fireEvent.click(slot('cloak'));
    expect(slot('cloak').getAttribute('aria-label')).toBe('Плащ');
    expect(state()[0]?.equipped).toBeUndefined();
    expect(backpackItem('XDMG:Cloak of Protection')).toBeTruthy();
  });

  it('зелья складываются в стопку с количеством в углу; +/- меняют количество', () => {
    render(<Harness />);
    addFromCatalog('XDMG:Potion of Healing');
    addFromCatalog('XDMG:Potion of Healing');
    const item = backpackItem('XDMG:Potion of Healing');
    expect(state()).toMatchObject([{ key: 'XDMG:Potion of Healing', qty: 2 }]);
    expect(item.querySelector('.inv-qty')?.textContent).toBe('2');
    expect(item.querySelector('img')?.getAttribute('src')).toContain('potion-of-healing.svg');

    fireEvent.click(within(item).getByTestId('inventory-inc'));
    expect(state()[0]?.qty).toBe(3);
    fireEvent.click(within(item).getByTestId('inventory-dec'));
    expect(state()[0]?.qty).toBe(2);
    fireEvent.click(within(item).getByTestId('inventory-dec'));
    fireEvent.click(within(item).getByTestId('inventory-dec'));
    expect(state()).toEqual([]);
  });

  it('клик по зелью кладёт стопку на свободный слот пояса; клик по поясу возвращает в рюкзак', () => {
    render(<Harness />);
    addFromCatalog('XDMG:Potion of Healing');
    addFromCatalog('XDMG:Potion of Healing');
    fireEvent.click(backpackItem('XDMG:Potion of Healing'));

    expect(state()).toMatchObject([{ key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 }]);
    expect(belt(1).querySelector('.inv-qty')?.textContent).toBe('2');
    expect(screen.getByTestId('inventory-backpack-empty')).toBeTruthy();

    fireEvent.click(belt(1));
    expect(state()[0]?.beltSlot).toBeUndefined();
    expect(backpackItem('XDMG:Potion of Healing')).toBeTruthy();
  });

  it('перетаскивание зелья из рюкзака во второй слот пояса и обратно', () => {
    render(<Harness />);
    addFromCatalog('XDMG:Potion of Fire Resistance');
    const item = backpackItem('XDMG:Potion of Fire Resistance');
    dragTo(item, belt(2));
    expect(state()).toMatchObject([{ key: 'XDMG:Potion of Fire Resistance', qty: 1, beltSlot: 2 }]);
    expect(belt(2).textContent).not.toBe('+');
    dragTo(belt(2), screen.getByTestId('inventory-backpack'));
    expect(state()[0]?.beltSlot).toBeUndefined();
  });

  it('перетаскивание в занятый слот пояса заменяет стопку, прежняя возвращается в рюкзак', () => {
    render(<Harness />);
    addFromCatalog('XDMG:Potion of Healing');
    addFromCatalog('XDMG:Potion of Fire Resistance');
    fireEvent.click(backpackItem('XDMG:Potion of Healing'));
    dragTo(backpackItem('XDMG:Potion of Fire Resistance'), belt(1));

    expect(state().find((item) => item.key === 'XDMG:Potion of Fire Resistance')?.beltSlot).toBe(1);
    expect(state().find((item) => item.key === 'XDMG:Potion of Healing')?.beltSlot).toBeUndefined();
    expect(backpackItem('XDMG:Potion of Healing')).toBeTruthy();
  });

  it('ПКМ открывает меню предмета: «Экипировать»/«Снять», «Удалить» и «Отдать» для рюкзака', () => {
    const onGive = vi.fn();
    render(
      <Harness
        initial={[
          { id: 'ring', key: 'XDMG:Ring of Protection' },
          { id: 'ring2', key: 'XDMG:Ring of Fire Resistance' },
        ]}
        recipients={[{ id: 'p2', name: 'Боб' }]}
        onGive={onGive}
      />
    );
    fireEvent.click(backpackItem('XDMG:Ring of Protection'));
    fireEvent.contextMenu(slot('ring1'));
    const equippedMenu = screen.getByTestId('inventory-context-menu');
    expect(within(equippedMenu).getByTestId('inventory-unequip-option').textContent).toBe('Снять');
    expect(within(equippedMenu).getByTestId('inventory-delete-option').textContent).toBe('Удалить');
    expect(within(equippedMenu).queryByTestId('inventory-equip-option')).toBeNull();
    expect(within(equippedMenu).queryByTestId('inventory-give-option')).toBeNull();
    fireEvent.mouseMove(document.body);

    fireEvent.contextMenu(backpackItem('XDMG:Ring of Fire Resistance'));
    expect(screen.getByTestId('inventory-context-menu')).toBeTruthy();
    expect(screen.getByTestId('inventory-equip-option').textContent).toBe('Экипировать');
    expect(screen.getByTestId('inventory-delete-option').textContent).toBe('Удалить');
    const option = screen.getByTestId('inventory-give-option');
    expect(option.textContent).toBe('Отдать: Боб');
    fireEvent.click(option);
    expect(onGive).toHaveBeenCalledWith('p2', 'ring2', 1);
    expect(screen.queryByTestId('inventory-context-menu')).toBeNull();
  });

  it('меню предмета без onGive (инвентарь монстра): экипировать, снять и удалить', () => {
    render(
      <Harness
        initial={[
          { id: 'ring', key: 'XDMG:Ring of Protection' },
          { id: 'cloak', key: 'XDMG:Cloak of Protection', equipped: true },
        ]}
      />
    );
    fireEvent.contextMenu(backpackItem('XDMG:Ring of Protection'));
    const menu = screen.getByTestId('inventory-context-menu');
    expect(within(menu).queryByTestId('inventory-give-option')).toBeNull();
    expect(within(menu).queryByText('Нет игроков онлайн с персонажем')).toBeNull();
    fireEvent.click(within(menu).getByTestId('inventory-equip-option'));
    expect(state().find((item) => item.id === 'ring')).toMatchObject({ equipped: true });

    fireEvent.contextMenu(slot('cloak'));
    fireEvent.click(screen.getByTestId('inventory-delete-option'));
    expect(state().some((item) => item.id === 'cloak')).toBe(false);
    expect(slot('cloak').getAttribute('aria-label')).toBe('Плащ');

    fireEvent.contextMenu(slot('ring1'));
    fireEvent.click(screen.getByTestId('inventory-unequip-option'));
    expect(state().find((item) => item.id === 'ring')).not.toHaveProperty('equipped');
    expect(backpackItem('XDMG:Ring of Protection')).toBeTruthy();
  });

  it('стопка открывает ползунок количества; подтверждение отдаёт выбранное количество', () => {
    const onGive = vi.fn();
    render(
      <Harness
        initial={[{ id: 'pot', key: 'XDMG:Potion of Healing', qty: 5 }]}
        recipients={[{ id: 'p2', name: 'Боб' }]}
        onGive={onGive}
      />
    );
    fireEvent.contextMenu(backpackItem('XDMG:Potion of Healing'));
    fireEvent.click(screen.getByTestId('inventory-give-option'));
    expect(onGive).not.toHaveBeenCalled();
    const slider = screen.getByTestId('inventory-give-slider') as HTMLInputElement;
    expect(slider.min).toBe('1');
    expect(slider.max).toBe('5');
    expect(slider.value).toBe('1');
    fireEvent.change(slider, { target: { value: '3' } });
    expect(screen.getByTestId('inventory-give-modal').textContent).toContain('Количество: 3 из 5');
    fireEvent.click(screen.getByTestId('inventory-give-confirm'));
    expect(onGive).toHaveBeenCalledWith('p2', 'pot', 3);
    expect(screen.queryByTestId('inventory-give-modal')).toBeNull();
  });

  it('без подходящих игроков меню сообщает, что отдавать некому', () => {
    render(
      <Harness
        initial={[{ id: 'ring', key: 'XDMG:Ring of Protection' }]}
        recipients={[]}
        onGive={vi.fn()}
      />
    );
    fireEvent.contextMenu(backpackItem('XDMG:Ring of Protection'));
    expect(screen.queryAllByTestId('inventory-give-option')).toHaveLength(0);
    const menu = screen.getByTestId('inventory-context-menu');
    expect(menu.textContent).toContain('Нет игроков онлайн с персонажем');
    fireEvent.mouseMove(menu);
    expect(screen.getByTestId('inventory-context-menu')).toBeTruthy();
    fireEvent.mouseMove(document.body);
    expect(screen.queryByTestId('inventory-context-menu')).toBeNull();
  });

  it('при перетаскивании подсвечивает только допустимые слоты и сбрасывает подсветку после dragEnd', () => {
    const dataTransfer = { effectAllowed: '', dropEffect: '', setData: () => {}, getData: () => '' };
    render(
      <Harness
        initial={[
          { id: 'ring', key: 'XDMG:Ring of Protection' },
          { id: 'pot', key: 'XDMG:Potion of Healing', qty: 2 },
          { id: 'cloak', key: 'XDMG:Cloak of Protection', equipped: true },
          { id: 'beltpot', key: 'XDMG:Potion of Fire Resistance', qty: 2, beltSlot: 1 },
        ]}
      />
    );

    fireEvent.dragStart(backpackItem('XDMG:Ring of Protection'), { dataTransfer });
    expect(slot('ring1').className).toContain('drop-valid');
    expect(slot('ring2').className).toContain('drop-valid');
    expect(slot('head').className).not.toContain('drop-valid');
    expect(belt(1).className).not.toContain('drop-valid');
    expect(screen.getByTestId('inventory-backpack').className).not.toContain('drop-valid');
    fireEvent.dragOver(slot('ring2'), { dataTransfer });
    expect(slot('ring2').className).toContain('drop-target');
    fireEvent.dragEnd(backpackItem('XDMG:Ring of Protection'));
    expect(slot('ring1').className).not.toContain('drop-valid');
    expect(slot('ring2').className).not.toContain('drop-target');

    fireEvent.dragStart(backpackItem('XDMG:Potion of Healing'), { dataTransfer });
    expect(belt(1).className).toContain('drop-valid');
    expect(belt(2).className).toContain('drop-valid');
    expect(slot('head').className).not.toContain('drop-valid');
    fireEvent.dragEnd(backpackItem('XDMG:Potion of Healing'));

    fireEvent.dragStart(slot('cloak'), { dataTransfer });
    expect(screen.getByTestId('inventory-backpack').className).toContain('drop-valid');
    expect(slot('cloak').className).not.toContain('drop-valid');
    expect(slot('head').className).not.toContain('drop-valid');
    fireEvent.dragEnd(slot('cloak'));

    fireEvent.dragStart(belt(1), { dataTransfer });
    expect(screen.getByTestId('inventory-backpack').className).toContain('drop-valid');
    expect(belt(2).className).toContain('drop-valid');
    expect(belt(1).className).not.toContain('drop-valid');
    fireEvent.dragEnd(belt(1));
  });

  it('два окна колец независимы: второе кольцо добавляется, замена в первом сохраняет второе', () => {
    render(<Harness />);
    addFromCatalog('XDMG:Ring of Protection');
    fireEvent.click(backpackItem('XDMG:Ring of Protection'));
    addFromCatalog('XDMG:Ring of Fire Resistance');
    fireEvent.click(backpackItem('XDMG:Ring of Fire Resistance'));
    expect(slot('ring1').getAttribute('aria-label')).toBe('Кольцо 1: Кольцо защиты');
    expect(slot('ring2').getAttribute('aria-label')).toBe('Кольцо 2: Кольцо сопротивления огню');

    addFromCatalog('XDMG:Ring of Cold Resistance');
    fireEvent.click(backpackItem('XDMG:Ring of Cold Resistance'));
    expect(slot('ring1').getAttribute('aria-label')).toBe('Кольцо 1: Кольцо сопротивления холоду');
    expect(slot('ring2').getAttribute('aria-label')).toBe('Кольцо 2: Кольцо сопротивления огню');
    expect(state().filter((item) => item.equipped)).toHaveLength(2);
  });
});
