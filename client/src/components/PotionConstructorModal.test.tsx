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
    fireEvent.change(screen.getByTestId('potion-add-component'), { target: { value: 'defense' } });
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
    expect(item.description).toBe('Описание');
  });

  it('конструктор сохраняет иммунитет и уязвимость к урону', () => {
    render(<PotionConstructorModal initial={null} onClose={vi.fn()} />);
    fireEvent.change(screen.getByTestId('potion-name'), { target: { value: 'Защитное' } });
    fireEvent.change(screen.getByTestId('potion-add-component'), { target: { value: 'defense' } });
    fireEvent.change(screen.getByLabelText('Тип защиты'), { target: { value: 'immunity' } });
    fireEvent.change(screen.getByLabelText('Тип урона'), { target: { value: 'cold' } });
    fireEvent.change(screen.getByTestId('potion-add-component'), { target: { value: 'defense' } });
    fireEvent.change(screen.getAllByLabelText('Тип защиты')[1]!, { target: { value: 'vulnerability' } });
    fireEvent.change(screen.getAllByLabelText('Тип урона')[1]!, { target: { value: '' } });
    fireEvent.click(screen.getByTestId('potion-save'));
    const item = importedItem();
    expect(item.use?.effects?.[0]?.modifiers).toEqual([
      { target: 'damage', mode: 'immunity', filter: { damageType: 'cold' } },
    ]);
    expect(item.use?.effects?.[1]?.modifiers).toEqual([{ target: 'damage', mode: 'vulnerability' }]);
  });

  it('общая длительность одна на зелье и проставляется всем эффектам', () => {
    render(<PotionConstructorModal initial={null} onClose={vi.fn()} />);
    fireEvent.change(screen.getByTestId('potion-name'), { target: { value: 'Долгое' } });
    fireEvent.change(screen.getByTestId('potion-add-component'), { target: { value: 'tempHp' } });
    fireEvent.change(screen.getByTestId('potion-add-component'), { target: { value: 'spell' } });
    fireEvent.change(screen.getByTestId('potion-duration'), { target: { value: '15' } });
    fireEvent.click(screen.getByTestId('potion-save'));
    const item = importedItem();
    expect(item.use?.durationRounds).toBe(150);
    expect(item.use?.effects?.[0]?.durationRounds).toBe(150);
    expect(item.use?.spellEffects?.[0]?.durationRounds).toBe(150);
  });

  it('у существующего зелья в поле длительности — минимальная из длительностей эффектов', () => {
    const existing: ItemDef = {
      key: 'CUSTOM:Разное',
      name: 'Разное',
      source: 'CUSTOM',
      rarity: 'rare',
      consumable: 'potion',
      description: '',
      mechanics: {},
      use: {
        cost: 'action',
        effects: [{ durationRounds: 600, tempHp: 5 }],
        spellEffects: [{ spellKey: 'XPHB:Haste', durationRounds: 200 }],
      },
    };
    render(<PotionConstructorModal initial={existing} onClose={vi.fn()} />);
    expect((screen.getByTestId('potion-duration') as HTMLInputElement).value).toBe('20');
    fireEvent.click(screen.getByTestId('potion-save'));
    const item = importedItem();
    expect(item.use?.durationRounds).toBe(200);
    expect(item.use?.effects?.[0]?.durationRounds).toBe(200);
    expect(item.use?.spellEffects?.[0]?.durationRounds).toBe(200);
  });
});
