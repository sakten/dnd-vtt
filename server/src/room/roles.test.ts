import { describe, expect, it } from 'vitest';
import { makeRoom } from '../test/fixtures';
import { isDmViewer } from './roles';

function roomWithPlayers() {
  const room = makeRoom();
  room.players.push(
    { id: 'dm', name: 'DM', role: 'dm', isConnected: true, socketId: null },
    { id: 'p1', name: 'Игрок', role: 'player', isConnected: true, socketId: null }
  );
  return room;
}

describe('isDmViewer', () => {
  it('dm и testMode дают права ведущего, обычный игрок — нет', () => {
    const room = roomWithPlayers();
    expect(isDmViewer(room, 'dm')).toBe(true);
    expect(isDmViewer(room, 'p1')).toBe(false);
    room.testMode = true;
    expect(isDmViewer(room, 'p1')).toBe(true);
  });

  it('null и неизвестный игрок — false', () => {
    const room = roomWithPlayers();
    expect(isDmViewer(room, null)).toBe(false);
    expect(isDmViewer(room, 'nobody')).toBe(false);
  });
});
