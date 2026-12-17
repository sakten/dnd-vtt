import { describe, expect, it } from 'vitest';
import { makeRoom } from '../test/fixtures';
import { toPersistedRoom } from './state';

describe('toPersistedRoom', () => {
  it('сохраняет только persisted-поля и делает глубокий снимок', () => {
    const room = makeRoom();
    room.players.push({
      id: 'p1',
      name: 'P1',
      role: 'player',
      isConnected: true,
      socketId: 's1',
      clientId: 'c1',
    });

    const persisted = toPersistedRoom(room);

    expect(Object.keys(persisted).sort()).toEqual(
      [
        'chat',
        'chestItems',
        'code',
        'controllers',
        'customItems',
        'customSpecs',
        'library',
        'name',
        'nextZ',
        'optionalRules',
        'players',
        'resources',
        'scene',
        'sheets',
        'testMode',
      ].sort()
    );
    expect(persisted.players).toEqual([
      { id: 'p1', name: 'P1', role: 'player', rollAnimChance: 0, clientId: 'c1' },
    ]);
    expect(persisted.players[0]).not.toHaveProperty('socketId');
    expect(persisted.players[0]).not.toHaveProperty('isConnected');
    expect(persisted.scene).not.toBe(room.scene);
  });
});
