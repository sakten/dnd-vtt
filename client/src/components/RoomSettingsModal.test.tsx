import { fireEvent, render, screen } from '@testing-library/react';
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
  });
});

describe('RoomSettingsModal: кастомные предметы', () => {
  it('разделяет предметы и зелья, открывает конструктор и импортирует JSON', () => {
    render(<RoomSettingsModal />);
    const artifactItem = screen.getByTestId('artifact-list-item');
    expect(artifactItem.getAttribute('data-key')).toBe(ARTIFACT.key);
    expect(screen.getAllByTestId('artifact-list-item')).toHaveLength(1);
    // Зелье остаётся отдельным списком и не попадает в предметы.
    expect(screen.getAllByTestId('potion-list-item')).toHaveLength(1);
    expect(screen.getByTestId('potion-list-item').getAttribute('data-key')).toBe(POTION.key);

    fireEvent.click(screen.getByTestId('artifact-create'));
    expect(screen.getByTestId('artifact-constructor')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Отмена'));

    fireEvent.change(screen.getByTestId('artifact-import-json'), {
      target: { value: JSON.stringify(ARTIFACT) },
    });
    fireEvent.click(screen.getByTestId('artifact-import'));
    expect(emitted.at(-1)).toEqual({
      event: 'customItem:import',
      payload: { json: JSON.stringify(ARTIFACT) },
    });

    fireEvent.click(screen.getByTestId('artifact-remove'));
    expect(emitted.at(-1)).toEqual({ event: 'customItem:remove', payload: ARTIFACT.key });
  });
});
