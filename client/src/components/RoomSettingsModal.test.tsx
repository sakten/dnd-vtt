import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ItemDef } from 'shared/domain';
import { useGameStore } from '../store/useGameStore';
import { fakeSocket, type EmittedEvent } from '../test/fixtures';
import RoomSettingsModal from './RoomSettingsModal';

const ARTIFACT: ItemDef = {
  key: 'CUSTOM:Кольцо',
  name: 'Кольцо',
  source: 'CUSTOM',
  rarity: 'rare',
  slot: 'ring',
  description: '',
  mechanics: { effects: [{ modifiers: [{ target: 'ac', mode: 'add', value: 1 }] }] },
};
const POTION: ItemDef = {
  key: 'CUSTOM:Зелье',
  name: 'Зелье',
  source: 'CUSTOM',
  rarity: 'uncommon',
  consumable: 'potion',
  description: '',
  mechanics: {},
  use: { cost: 'bonus', heal: '1d4' },
};

let emitted: EmittedEvent[] = [];

beforeEach(() => {
  const fake = fakeSocket();
  emitted = fake.emitted;
  useGameStore.setState({
    socket: fake.socket,
    role: 'dm',
    selfId: 'dm',
    testMode: false,
    customSpecs: [],
    customItems: [ARTIFACT, POTION],
    chatError: null,
  });
});

describe('RoomSettingsModal: кастомные предметы и зелья', () => {
  it('показывает оба типа в одном списке, открывает конструктор и импортирует JSON', () => {
    render(<RoomSettingsModal />);
    const items = screen.getAllByTestId('item-list-item');
    expect(items).toHaveLength(2);
    expect(items.map((entry) => entry.getAttribute('data-key'))).toEqual([ARTIFACT.key, POTION.key]);

    fireEvent.click(screen.getByTestId('item-create'));
    expect(screen.getByTestId('item-constructor')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Отмена'));

    fireEvent.change(screen.getByTestId('item-import-json'), {
      target: { value: JSON.stringify(ARTIFACT) },
    });
    fireEvent.click(screen.getByTestId('item-import'));
    expect(emitted.at(-1)).toEqual({
      event: 'customItem:import',
      payload: { json: JSON.stringify(ARTIFACT) },
    });

    fireEvent.click(screen.getAllByTestId('item-remove')[1]!);
    expect(emitted.at(-1)).toEqual({ event: 'customItem:remove', payload: POTION.key });
  });

  it('редактирование зелья открывает общий конструктор с типом potion', () => {
    render(<RoomSettingsModal />);
    fireEvent.click(screen.getAllByTestId('item-edit')[1]!);
    expect(screen.getByTestId('item-constructor')).toBeInTheDocument();
    expect((screen.getByTestId('item-kind') as HTMLSelectElement).value).toBe('potion');
  });

  it('импорт: битый JSON — ошибка в окне, успех — отметка и очистка поля', () => {
    render(<RoomSettingsModal />);
    fireEvent.change(screen.getByTestId('item-import-json'), { target: { value: 'C:\\items\\Blade.json' } });
    fireEvent.click(screen.getByTestId('item-import'));
    expect(screen.getByTestId('item-import-error')).toHaveTextContent('Не удалось разобрать JSON');
    expect(emitted).toHaveLength(0);

    fireEvent.change(screen.getByTestId('item-import-json'), {
      target: { value: JSON.stringify(ARTIFACT) },
    });
    fireEvent.click(screen.getByTestId('item-import'));
    expect(emitted.at(-1)).toEqual({
      event: 'customItem:import',
      payload: { json: JSON.stringify(ARTIFACT) },
    });
    act(() => {
      useGameStore.setState({ customItems: [ARTIFACT, POTION, { ...ARTIFACT, key: 'CUSTOM:Новое', name: 'Новое' }] });
    });
    expect(screen.getByTestId('item-import-ok')).toHaveTextContent('Импортировано');
    expect((screen.getByTestId('item-import-json') as HTMLTextAreaElement).value).toBe('');
  });

  it('импорт из файла: читает JSON и отправляет предмет', async () => {
    render(<RoomSettingsModal />);
    const file = new File([JSON.stringify(ARTIFACT)], 'CUSTOM_Blade of Depth.json', {
      type: 'application/json',
    });
    const input = screen.getByTestId('item-import-file') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);
    await waitFor(() =>
      expect(emitted.at(-1)).toEqual({
        event: 'customItem:import',
        payload: { json: JSON.stringify(ARTIFACT) },
      })
    );
    expect((screen.getByTestId('item-import-json') as HTMLTextAreaElement).value).toBe(JSON.stringify(ARTIFACT));
  });

  it('ошибка сервера при импорте видна в окне настроек', () => {
    render(<RoomSettingsModal />);
    act(() => {
      useGameStore.getState().onChatError({ code: 'customInvalid' });
    });
    expect(screen.getByTestId('room-custom-error')).toHaveTextContent('Кастомная запись не добавлена');
  });
});
