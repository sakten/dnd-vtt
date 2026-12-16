import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { InventoryItem } from 'shared/domain';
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
const picker = () => screen.getByTestId('inventory-picker');
const option = (key: string) => picker().querySelector<HTMLButtonElement>(`[data-key="${key}"]`)!;

describe('InventoryPanel: окна слотов', () => {
  it('показывает квадратные слоты с подписями в логичном порядке', () => {
    render(<Harness />);
    for (const key of ['head', 'eyes', 'neck', 'cloak', 'hands', 'belt', 'ring1', 'ring2', 'held', 'trinket', 'feet']) {
      expect(slot(key)).toBeTruthy();
    }
    expect(slot('head').textContent).toContain('Голова');
    expect(slot('feet').textContent).toContain('Ноги');
    expect(slot('ring1').textContent).toContain('Кольцо 1');
    expect(slot('ring2').textContent).toContain('Кольцо 2');
    expect(screen.queryByTestId('inventory-picker')).toBeNull();
  });

  it('клик по слоту открывает список предметов этого слота; выбор надевает предмет', () => {
    render(<Harness />);
    fireEvent.click(slot('cloak'));
    expect(picker().textContent).toContain('Слот: Плащ — выберите предмет');
    const options = within(picker()).getAllByTestId('inventory-option');
    expect(options.map((el) => el.textContent)).toEqual([
      expect.stringContaining('Плащ защиты'),
      expect.stringContaining('Мантия сопротивления заклинаниям'),
    ]);

    fireEvent.click(option('XDMG:Cloak of Protection'));
    expect(state()).toMatchObject([{ key: 'XDMG:Cloak of Protection', equipped: true }]);
    expect(slot('cloak').getAttribute('aria-label')).toBe('Плащ: Плащ защиты');
    expect(slot('cloak').textContent).toContain('Плащ защиты');
    expect(screen.queryByTestId('inventory-picker')).toBeNull();
  });

  it('выбор другого предмета заменяет надетый, прежний остаётся в инвентаре', () => {
    render(<Harness />);
    fireEvent.click(slot('cloak'));
    fireEvent.click(option('XDMG:Cloak of Protection'));
    fireEvent.click(slot('cloak'));
    fireEvent.click(option('XDMG:Mantle of Spell Resistance'));

    expect(slot('cloak').textContent).toContain('Мантия сопротивления заклинаниям');
    const items = state();
    expect(items).toHaveLength(2);
    expect(items.filter((item) => item.equipped)).toEqual([
      expect.objectContaining({ key: 'XDMG:Mantle of Spell Resistance', equipped: true }),
    ]);
    expect(items.find((item) => item.key === 'XDMG:Cloak of Protection')?.equipped).toBeUndefined();
  });

  it('кнопка «Снять» в списке освобождает слот', () => {
    render(<Harness initial={[{ id: 'c1', key: 'XDMG:Cloak of Protection', equipped: true }]} />);
    fireEvent.click(slot('cloak'));
    fireEvent.click(screen.getByTestId('inventory-option-unequip'));
    expect(slot('cloak').getAttribute('aria-label')).toBe('Плащ');
    expect(slot('cloak').textContent).not.toContain('Плащ защиты');
    expect(state()[0]?.equipped).toBeUndefined();
  });

  it('два окна колец независимы: второе кольцо добавляется, замена в первом сохраняет второе', () => {
    render(<Harness />);
    fireEvent.click(slot('ring1'));
    fireEvent.click(option('XDMG:Ring of Protection'));
    fireEvent.click(slot('ring2'));
    fireEvent.click(option('XDMG:Ring of Fire Resistance'));
    expect(slot('ring1').textContent).toContain('Кольцо защиты');
    expect(slot('ring2').textContent).toContain('Кольцо сопротивления огню');

    fireEvent.click(slot('ring1'));
    fireEvent.click(option('XDMG:Ring of Cold Resistance'));
    expect(slot('ring1').textContent).toContain('Кольцо сопротивления холоду');
    expect(slot('ring2').textContent).toContain('Кольцо сопротивления огню');
    expect(state().filter((item) => item.equipped)).toHaveLength(2);
  });

  it('слот «В руке» предлагает жезлы, а «Голова» — повязку интеллекта', () => {
    render(<Harness />);
    fireEvent.click(slot('held'));
    const held = within(picker()).getAllByTestId('inventory-option');
    expect(held.map((el) => el.getAttribute('data-key'))).toEqual([
      'XDMG:Wand of Magic Missiles',
      'XDMG:Wand of Web',
      'XDMG:Wand of Fireballs',
    ]);
    fireEvent.click(slot('head'));
    expect(within(picker()).getAllByTestId('inventory-option').map((el) => el.getAttribute('data-key'))).toEqual([
      'XDMG:Headband of Intellect',
    ]);
  });
});
