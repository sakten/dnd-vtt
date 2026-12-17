import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ItemDef } from 'shared/domain';
import { useGameStore } from '../store/useGameStore';
import { fakeSocket, type EmittedEvent } from '../test/fixtures';
import PotionConstructorModal from './PotionConstructorModal';

vi.mock('../lib/useSpells', () => ({ useSpellByKey: () => new Map(), useSpells: () => null }));

let emitted: EmittedEvent[] = [];

beforeEach(() => {
  const { socket, emitted: list } = fakeSocket();
  emitted = list;
  useGameStore.setState({ socket, role: 'dm', selfId: 'dm', testMode: false, customItems: [] });
});

const importedItem = (): ItemDef =>
  JSON.parse(
    (emitted.filter((event) => event.event === 'customItem:import').at(-1)!.payload as { json: string }).json
  ) as ItemDef;

describe('PotionConstructorModal', () => {
  it('создаёт составное зелье из нескольких эффектов и отправляет customItem:import', () => {
    const onClose = vi.fn();
    render(<PotionConstructorModal initial={null} onClose={onClose} />);

    fireEvent.change(screen.getByTestId('potion-name'), { target: { value: 'Пламенный шаг' } });
    fireEvent.change(screen.getByTestId('potion-add-component'), { target: { value: 'resistance' } });
    fireEvent.change(screen.getByTestId('potion-add-component'), { target: { value: 'tempHp' } });
    fireEvent.click(screen.getByTestId('potion-save'));

    const item = importedItem();
    expect(item.key).toBe('CUSTOM:Пламенный шаг');
    expect(item.consumable).toBe('potion');
    expect(item.use?.effects).toHaveLength(2);
    expect(item.use?.effects?.[0]?.modifiers?.[0]).toMatchObject({ mode: 'resistance', target: 'damage' });
    expect(item.use?.effects?.[1]?.tempHp).toBe(10);
    expect(onClose).toHaveBeenCalled();
  });

  it('пустое имя или отсутствие эффектов блокируют сохранение', () => {
    const onClose = vi.fn();
    render(<PotionConstructorModal initial={null} onClose={onClose} />);
    fireEvent.click(screen.getByTestId('potion-save'));
    expect(screen.getByTestId('potion-error')).toBeTruthy();
    fireEvent.change(screen.getByTestId('potion-name'), { target: { value: 'Пусто' } });
    fireEvent.click(screen.getByTestId('potion-save'));
    expect(screen.getByTestId('potion-error')).toBeTruthy();
    expect(emitted.some((event) => event.event === 'customItem:import')).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('редактирование сохраняет ключ существующего зелья', () => {
    const existing: ItemDef = {
      key: 'CUSTOM:Старое',
      name: 'Старое',
      source: 'CUSTOM',
      rarity: 'uncommon',
      consumable: 'potion',
      description: 'Описание',
      mechanics: {},
      use: { cost: 'bonus', effects: [{ durationRounds: 600, tempHp: 5 }] },
    };
    render(<PotionConstructorModal initial={existing} onClose={vi.fn()} />);
    expect(screen.getAllByTestId('potion-component')).toHaveLength(1);
    fireEvent.change(screen.getByTestId('potion-name'), { target: { value: 'Новое имя' } });
    fireEvent.click(screen.getByTestId('potion-save'));
    const item = importedItem();
    expect(item.key).toBe('CUSTOM:Старое');
    expect(item.name).toBe('Новое имя');
  });
});
