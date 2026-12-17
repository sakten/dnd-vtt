import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { InventoryItem } from 'shared/domain';
import { useGameStore } from '../store/useGameStore';
import InventoryPanel from './InventoryPanel';

function Harness({ initial = [] }: { initial?: InventoryItem[] }) {
  const [items, setItems] = useState<InventoryItem[]>(initial);
  return (
    <>
      <InventoryPanel inventory={items} onChange={setItems} />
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
    for (const key of ['head', 'eyes', 'neck', 'cloak', 'hands', 'belt', 'ring1', 'ring2', 'held', 'trinket', 'feet']) {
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
    expect(options.length).toBe(55);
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

    expect(within(picker()).getAllByTestId('inventory-catalog-option')).toHaveLength(55);

    fireEvent.change(search, { target: { value: 'интеллект' } });
    expect(within(picker()).getAllByTestId('inventory-catalog-option').map((el) => el.getAttribute('data-key'))).toEqual([
      'XDMG:Headband of Intellect',
    ]);

    fireEvent.change(search, { target: { value: '' } });
    fireEvent.change(filter, { target: { value: 'head' } });
    expect(within(picker()).getAllByTestId('inventory-catalog-option').map((el) => el.getAttribute('data-key'))).toEqual([
      'XDMG:Headband of Intellect',
    ]);

    fireEvent.change(filter, { target: { value: 'held' } });
    expect(within(picker()).getAllByTestId('inventory-catalog-option')).toHaveLength(3);

    fireEvent.change(filter, { target: { value: 'consumable' } });
    expect(within(picker()).getAllByTestId('inventory-catalog-option')).toHaveLength(30);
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
    expect(within(picker()).getAllByTestId('inventory-catalog-option')).toHaveLength(55);
    expect((screen.getByTestId('inventory-search') as HTMLInputElement).value).toBe('');
    expect((screen.getByTestId('inventory-slot-filter') as HTMLSelectElement).value).toBe('all');
  });

  it('выбор другого предмета в слот возвращает прежний в рюкзак', () => {
    render(<Harness />);
    addFromCatalog('XDMG:Cloak of Protection');
    fireEvent.click(backpackItem('XDMG:Cloak of Protection'));
    addFromCatalog('XDMG:Mantle of Spell Resistance');
    fireEvent.click(backpackItem('XDMG:Mantle of Spell Resistance'));

    expect(slot('cloak').textContent).toContain('Мантия сопротивления заклинаниям');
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

  it('два окна колец независимы: второе кольцо добавляется, замена в первом сохраняет второе', () => {
    render(<Harness />);
    addFromCatalog('XDMG:Ring of Protection');
    fireEvent.click(backpackItem('XDMG:Ring of Protection'));
    addFromCatalog('XDMG:Ring of Fire Resistance');
    fireEvent.click(backpackItem('XDMG:Ring of Fire Resistance'));
    expect(slot('ring1').textContent).toContain('Кольцо защиты');
    expect(slot('ring2').textContent).toContain('Кольцо сопротивления огню');

    addFromCatalog('XDMG:Ring of Cold Resistance');
    fireEvent.click(backpackItem('XDMG:Ring of Cold Resistance'));
    expect(slot('ring1').textContent).toContain('Кольцо сопротивления холоду');
    expect(slot('ring2').textContent).toContain('Кольцо сопротивления огню');
    expect(state().filter((item) => item.equipped)).toHaveLength(2);
  });
});
