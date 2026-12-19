import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ItemDef } from 'shared/domain';
import { useGameStore } from '../store/useGameStore';
import { fakeSocket, type EmittedEvent } from '../test/fixtures';
import ArtifactConstructorModal from './ArtifactConstructorModal';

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

describe('ArtifactConstructorModal', () => {
  it('создаёт предмет с AC, спасбросками, атаками и защитой от урона', () => {
    const onClose = vi.fn();
    render(<ArtifactConstructorModal initial={null} onClose={onClose} />);
    fireEvent.change(screen.getByTestId('artifact-name'), { target: { value: 'Кольцо стража' } });
    fireEvent.change(screen.getByTestId('artifact-rarity'), { target: { value: 'legendary' } });
    fireEvent.change(screen.getByTestId('artifact-slot'), { target: { value: 'ring' } });
    fireEvent.change(screen.getByTestId('artifact-description'), { target: { value: 'Тёплое кольцо.' } });

    fireEvent.click(screen.getByTestId('artifact-add-modifier'));
    fireEvent.change(screen.getByTestId('artifact-value'), { target: { value: '2' } });

    fireEvent.click(screen.getByTestId('artifact-add-modifier'));
    fireEvent.change(screen.getAllByTestId('artifact-target')[1]!, { target: { value: 'save' } });
    fireEvent.change(screen.getAllByTestId('artifact-value')[1]!, { target: { value: '3' } });
    fireEvent.change(screen.getAllByTestId('artifact-save-ability')[0]!, { target: { value: 'dex' } });

    fireEvent.click(screen.getByTestId('artifact-add-modifier'));
    fireEvent.change(screen.getAllByTestId('artifact-target')[2]!, { target: { value: 'attack' } });
    fireEvent.change(screen.getAllByTestId('artifact-mode')[2]!, { target: { value: 'advantage' } });
    fireEvent.change(screen.getAllByTestId('artifact-attack-kind')[0]!, { target: { value: 'spell' } });
    fireEvent.change(screen.getAllByTestId('artifact-attack-range')[0]!, { target: { value: 'ranged' } });

    fireEvent.click(screen.getByTestId('artifact-add-modifier'));
    fireEvent.change(screen.getAllByTestId('artifact-target')[3]!, { target: { value: 'damage' } });
    fireEvent.change(screen.getAllByTestId('artifact-mode')[3]!, { target: { value: 'resistance' } });
    fireEvent.change(screen.getAllByTestId('artifact-damage-type')[0]!, { target: { value: 'fire' } });

    fireEvent.click(screen.getByTestId('artifact-save'));

    const item = importedItem();
    expect(item).toMatchObject({
      key: 'CUSTOM:Кольцо стража',
      name: 'Кольцо стража',
      source: 'CUSTOM',
      rarity: 'legendary',
      slot: 'ring',
      description: 'Тёплое кольцо.',
    });
    expect(item.mechanics.effects?.[0]?.modifiers).toEqual([
      { target: 'ac', mode: 'add', value: 2 },
      { target: 'save', mode: 'add', value: 3, filter: { ability: 'dex' } },
      { target: 'attack', mode: 'advantage', filter: { attackType: 'ranged', weapon: false } },
      { target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } },
    ]);
    expect(onClose).toHaveBeenCalled();
  });

  it('показывает ошибки валидации и не отправляет пустой предмет', () => {
    const onClose = vi.fn();
    render(<ArtifactConstructorModal initial={null} onClose={onClose} />);
    fireEvent.click(screen.getByTestId('artifact-save'));
    expect(screen.getByTestId('artifact-error')).toBeTruthy();
    fireEvent.change(screen.getByTestId('artifact-name'), { target: { value: 'Пустышка' } });
    fireEvent.click(screen.getByTestId('artifact-save'));
    expect(screen.getByTestId('artifact-error')).toBeTruthy();
    fireEvent.click(screen.getByTestId('artifact-add-modifier'));
    fireEvent.change(screen.getByTestId('artifact-value'), { target: { value: 'xyz' } });
    fireEvent.click(screen.getByTestId('artifact-save'));
    expect(screen.getByTestId('artifact-error')).toBeTruthy();
    expect(emitted.some((event) => event.event === 'customItem:import')).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('редактирует существующий предмет, сохраняя ключ', () => {
    const existing: ItemDef = {
      key: 'CUSTOM:Старый',
      name: 'Старый',
      source: 'CUSTOM',
      rarity: 'uncommon',
      slot: 'head',
      description: 'Описание',
      mechanics: {
        effects: [{ modifiers: [{ target: 'ac', mode: 'add', value: 1 }] }],
      },
    };
    render(<ArtifactConstructorModal initial={existing} onClose={vi.fn()} />);
    expect(screen.getAllByTestId('artifact-modifier')).toHaveLength(1);
    fireEvent.change(screen.getByTestId('artifact-name'), { target: { value: 'Новый' } });
    fireEvent.click(screen.getByTestId('artifact-save'));
    const item = importedItem();
    expect(item.key).toBe('CUSTOM:Старый');
    expect(item.name).toBe('Новый');
    expect(item.description).toBe('Описание');
  });
});
