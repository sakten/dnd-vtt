import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ActionDef } from 'shared/domain';
import MonsterAbilityEditor from './MonsterAbilityEditor';

vi.mock('../lib/useSpells', () => ({ useSpellByKey: () => new Map(), useSpells: () => null }));

function Harness({ initial, onActions }: { initial: ActionDef[]; onActions?: (actions: ActionDef[]) => void }) {
  const [actions, setActions] = useState<ActionDef[]>(initial);
  return (
    <MonsterAbilityEditor
      actions={actions}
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
});
