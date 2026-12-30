import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ActionDef, LibraryItem } from 'shared/domain';
import { useGameStore } from '../store/useGameStore';
import MonsterAbilityEditor from './MonsterAbilityEditor';

vi.mock('../lib/useSpells', () => ({ useSpellByKey: () => new Map(), useSpells: () => null }));

const libraryItem = (id: string, name: string, isPlayerToken = false): LibraryItem => ({
  id,
  name,
  description: '',
  imageUrl: '',
  cells: 1,
  round: false,
  initiativeBonus: '',
  isPlayerToken,
  owner: '',
  attacks: [],
  ac: '12',
  hpMax: '10',
  showStats: false,
  canInteract: false,
  damageDefenses: [],
});

afterEach(() => {
  useGameStore.setState({ library: [] });
});

function Harness({
  initial,
  onActions,
  mode,
  chargesMax,
}: {
  initial: ActionDef[];
  onActions?: (actions: ActionDef[]) => void;
  mode?: 'monster' | 'itemTrigger';
  chargesMax?: number;
}) {
  const [actions, setActions] = useState<ActionDef[]>(initial);
  return (
    <MonsterAbilityEditor
      actions={actions}
      mode={mode}
      chargesMax={chargesMax}
      onChange={(next) => {
        setActions(next);
        onActions?.(next);
      }}
    />
  );
}

function renderEditor() {
  let latest: ActionDef[] = [];
  render(<Harness initial={[]} onActions={(a) => { latest = a; }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Новая способность' }));
  return () => latest;
}

describe('MonsterAbilityEditor', () => {
  it('новая способность: галка «Атака» сохраняется и включает цель', () => {
    const latest = renderEditor();
    const attack = screen.getByRole('checkbox', { name: 'Атака' });
    fireEvent.click(attack);

    expect(attack).toBeChecked();
    expect(latest()[0]?.ability?.attack).toEqual({ rangeType: 'melee' });
    expect(latest()[0]?.targeting).toMatchObject({ kind: 'creature', range: 5 });
  });

  it('смена типа атаки на дальнюю сохраняется и меняет дистанцию по умолчанию', () => {
    const latest = renderEditor();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Атака' }));
    fireEvent.change(screen.getByLabelText('Тип атаки'), { target: { value: 'ranged' } });

    expect(screen.getByLabelText('Тип атаки')).toHaveValue('ranged');
    expect(latest()[0]?.ability?.attack).toEqual({ rangeType: 'ranged' });
    expect(latest()[0]?.targeting?.range).toBe(30);
  });

  it('атака с эффектом: урон переносится в атаку, эффект добавляется', () => {
    const latest = renderEditor();
    fireEvent.change(screen.getByLabelText('Урон'), { target: { value: '1d6+3' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Атака' }));
    fireEvent.click(screen.getByText('Добавить эффект'));

    expect(latest()[0]?.ability?.attack).toEqual({ rangeType: 'melee', damage: '1d6+3' });
    expect(latest()[0]?.ability?.damage).toBeUndefined();
    expect(latest()[0]?.ability?.effects).toHaveLength(1);
  });

  it('снятие галки «Атака» возвращает урон в способность', () => {
    const latest = renderEditor();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Атака' }));
    fireEvent.change(screen.getByLabelText('Урон'), { target: { value: '2d4' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Атака' }));

    expect(latest()[0]?.ability?.attack).toBeUndefined();
    expect(latest()[0]?.ability?.damage).toEqual({ dice: '2d4' });
  });

  it('призыв из библиотеки: отдельный режим, выбор существа и точка 60 фт', () => {
    useGameStore.setState({
      library: [libraryItem('lib-wolf', 'Волк'), libraryItem('lib-pc', 'Игрок', true)],
    });
    const latest = renderEditor();
    const toggle = screen.getByRole('checkbox', { name: 'Призыв существа из библиотеки' });
    fireEvent.click(toggle);

    expect(toggle).toBeChecked();
    expect(screen.getByLabelText('Дистанция, фт')).toHaveValue(60);
    expect(screen.queryByRole('checkbox', { name: 'Атака' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Спасбросок' })).toBeNull();
    expect(screen.queryByLabelText('Таргетинг')).toBeNull();

    const picker = screen.getByLabelText('Существо');
    const options = Array.from(picker.querySelectorAll('option')).map((o) => o.textContent);
    expect(options).toContain('Волк');
    expect(options).not.toContain('Игрок');
    fireEvent.change(picker, { target: { value: 'lib-wolf' } });
    expect(latest()[0]?.ability).toEqual({ summon: { libraryItemId: 'lib-wolf' } });
    expect(latest()[0]?.targeting).toEqual({ kind: 'point', range: 60 });

    fireEvent.change(screen.getByLabelText('Дистанция, фт'), { target: { value: '120' } });
    expect(latest()[0]?.targeting).toEqual({ kind: 'point', range: 120 });

    fireEvent.click(toggle);
    expect(latest()[0]?.ability).toEqual({});
    expect(latest()[0]?.targeting).toEqual({ kind: 'creature', range: 30 });
  });

  it('перемещение цели: направление, расстояние и предел размера сохраняются', () => {
    const latest = renderEditor();
    fireEvent.change(screen.getByTestId('ability-force-kind'), { target: { value: 'push' } });
    expect(latest()[0]?.ability?.force).toEqual({ kind: 'push', feet: 10 });
    fireEvent.change(screen.getByLabelText('Расстояние, фт'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Макс. размер'), { target: { value: 'large' } });
    expect(latest()[0]?.ability?.force).toEqual({ kind: 'push', feet: 20, maxSize: 'large' });
    fireEvent.change(screen.getByTestId('ability-force-kind'), { target: { value: 'pull' } });
    expect(latest()[0]?.ability?.force).toEqual({ kind: 'pull', feet: 20, maxSize: 'large' });
    fireEvent.change(screen.getByTestId('ability-force-kind'), { target: { value: '' } });
    expect(latest()[0]?.ability?.force).toBeUndefined();
  });

  it('новые триггеры, фильтр сейва, раз в ход, эффект на себя и временные HP', () => {
    const latest = renderEditor();
    fireEvent.change(screen.getByLabelText('Триггер'), { target: { value: 'saveFailed' } });
    fireEvent.change(screen.getByTestId('ability-trigger-ability'), { target: { value: 'dex' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Не чаще раза за ход' }));
    fireEvent.click(screen.getByText('Добавить эффект на себя'));
    fireEvent.change(screen.getByLabelText('Временные HP себе (формула)'), { target: { value: '1d6' } });
    expect(latest()[0]?.ability).toMatchObject({
      trigger: 'saveFailed',
      triggerAbility: 'dex',
      oncePerTurn: true,
      selfEffects: [{ condition: 'invisible', duration: { type: 'rounds', rounds: 1 } }],
      tempHp: '1d6',
    });
  });

  it('режим триггера предмета: chargeCost и скрытые боевые поля', () => {
    let latest: ActionDef[] = [];
    render(
      <Harness
        mode="itemTrigger"
        chargesMax={3}
        initial={[
          {
            id: 't1',
            name: '',
            source: 'monster',
            costs: [],
            ability: { trigger: 'takeDamage', radius: 5, side: 'any' },
          },
        ]}
        onActions={(a) => {
          latest = a;
        }}
      />
    );
    expect(screen.queryByRole('checkbox', { name: 'Атака' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Заклинание' })).toBeNull();
    fireEvent.click(screen.getByText('Без названия'));
    fireEvent.change(screen.getByLabelText('Зарядов за срабатывание'), { target: { value: '2' } });
    expect(latest[0]?.ability?.chargeCost).toBe(2);
  });

  it('призыв сбрасывает боевые поля способности', () => {
    const latest = renderEditor();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Атака' }));
    fireEvent.change(screen.getByLabelText('Урон'), { target: { value: '1d6+2' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Призыв существа из библиотеки' }));

    expect(latest()[0]?.ability).toEqual({ summon: { libraryItemId: '' } });
    expect(latest()[0]?.targeting).toEqual({ kind: 'point', range: 60 });
  });
});
