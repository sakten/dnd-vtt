import { beforeEach, describe, expect, it } from 'vitest';
import { CHEST_SLOTS, type ChestContents } from 'shared/domain';
import { ITEMS } from 'shared/rules';
import type { AppSocket } from '../../net/socket';
import { makeMap, makeScene } from '../../test/fixtures';
import { useGameStore } from '../useGameStore';

const potion = ITEMS.find((item) => item.consumable === 'potion')!;

interface Sent {
  event: string;
  payload: unknown;
  ack?: (res: unknown) => void;
}

let sent: Sent[] = [];

function ackContents(items: ChestContents): ChestContents {
  return items;
}

function emptyContents(): ChestContents {
  return Array.from({ length: CHEST_SLOTS }, () => null);
}

beforeEach(() => {
  sent = [];
  const socket = {
    connected: true,
    emit: (event: string, payload: unknown, cb?: (res: unknown) => void) => {
      sent.push({ event, payload, ...(cb ? { ack: cb } : {}) });
    },
  } as unknown as AppSocket;
  const map = makeMap('m1');
  map.chests = [{ id: 'c1', x: 75, y: 75, open: true, pickDc: 15 }];
  map.combat.active = false;
  useGameStore.setState({
    socket,
    scene: makeScene([map], 'm1'),
    viewMapId: 'm1',
    role: 'player',
    testMode: false,
    selfId: 'p1',
    chestModal: null,
    chestMenuId: null,
    chestPlace: false,
    rollMode: null,
    fogMode: { active: false, tool: 'brush', action: 'hide', brush: 2 },
    wallsMode: { active: false, tool: 'wall', start: null },
  });
});

describe('chests slice', () => {
  it('openChestView запрашивает содержимое и открывает окно только по ответу сервера', () => {
    const contents = emptyContents();
    contents[0] = { id: 's1', key: potion.key, qty: 2 };
    useGameStore.getState().openChestView('m1', 'c1');
    expect(sent.at(-1)).toMatchObject({ event: 'chest:view', payload: { mapId: 'm1', chestId: 'c1' } });
    expect(useGameStore.getState().chestModal).toBeNull();

    sent.at(-1)!.ack!({ ok: true, contents: ackContents(contents) });
    expect(useGameStore.getState().chestModal).toMatchObject({ mapId: 'm1', chestId: 'c1', busy: false });
    expect(useGameStore.getState().chestModal!.contents[0]).toMatchObject({ qty: 2 });
  });

  it('takeAllChestItems шлёт all:true, блокирует повтор и применяет ответ', () => {
    const contents = emptyContents();
    contents[0] = { id: 's1', key: potion.key, qty: 2 };
    useGameStore.setState({ chestModal: { mapId: 'm1', chestId: 'c1', contents, busy: false } });
    useGameStore.getState().takeAllChestItems();
    expect(useGameStore.getState().chestModal!.busy).toBe(true);
    expect(sent.at(-1)).toMatchObject({
      event: 'chest:take',
      payload: { mapId: 'm1', chestId: 'c1', all: true },
    });
    // Повторный клик во время ожидания ответа не шлёт второй запрос.
    useGameStore.getState().takeAllChestItems();
    expect(sent.filter((e) => e.event === 'chest:take')).toHaveLength(1);

    sent.at(-1)!.ack!({ ok: true, contents: emptyContents() });
    expect(useGameStore.getState().chestModal).toMatchObject({ busy: false });
    expect(useGameStore.getState().chestModal!.contents.every((slot) => slot === null)).toBe(true);
  });

  it('ошибка ack снимает busy и не ломает окно (текст ошибки приходит chat:error)', () => {
    const contents = emptyContents();
    contents[0] = { id: 's1', key: potion.key, qty: 2 };
    useGameStore.setState({ chestModal: { mapId: 'm1', chestId: 'c1', contents, busy: false } });
    useGameStore.getState().takeChestItem('s1');
    sent.at(-1)!.ack!({ error: { code: 'chestInventoryFull' } });
    expect(useGameStore.getState().chestModal).toMatchObject({ busy: false });
    expect(useGameStore.getState().chestModal!.contents[0]).toMatchObject({ id: 's1' });
  });

  it('onChestChanged перезапрашивает содержимое, а закрытие/удаление сундука закрывает окно игроку', () => {
    useGameStore.setState({
      chestModal: { mapId: 'm1', chestId: 'c1', contents: emptyContents(), busy: false },
    });
    useGameStore.getState().onChestChanged({ mapId: 'm1', chestId: 'c1' });
    expect(sent.at(-1)).toMatchObject({ event: 'chest:view' });
    const next = emptyContents();
    next[0] = { id: 's2', key: potion.key, qty: 1 };
    sent.at(-1)!.ack!({ ok: true, contents: next });
    expect(useGameStore.getState().chestModal!.contents[0]).toMatchObject({ id: 's2' });

    // DM закрыл сундук: игроку содержимое больше не показываем.
    useGameStore.getState().onChestsUpdate({ mapId: 'm1', chests: [{ id: 'c1', x: 75, y: 75 }] });
    expect(useGameStore.getState().chestModal).toBeNull();
  });

  it('DM-окно остаётся при закрытии сундука; удаление закрывает', () => {
    useGameStore.setState({
      role: 'dm',
      chestModal: { mapId: 'm1', chestId: 'c1', contents: emptyContents(), busy: false },
    });
    useGameStore.getState().onChestsUpdate({ mapId: 'm1', chests: [{ id: 'c1', x: 75, y: 75 }] });
    expect(useGameStore.getState().chestModal).not.toBeNull();
    useGameStore.getState().onChestsUpdate({ mapId: 'm1', chests: [] });
    expect(useGameStore.getState().chestModal).toBeNull();
  });

  it('toggleChest на запертом сундуке вне боя передаёт режим броска и сбрасывает rollMode', () => {
    useGameStore.setState({
      rollMode: 'a',
      scene: makeScene(
        [
          Object.assign(makeMap('m1'), {
            chests: [{ id: 'c1', x: 75, y: 75, pickDc: 15 }],
          }),
        ],
        'm1'
      ),
    });
    useGameStore.getState().toggleChest('c1');
    expect(sent.at(-1)).toEqual({
      event: 'chest:toggle',
      payload: { mapId: 'm1', chestId: 'c1', advantage: 'a' },
    });
    expect(useGameStore.getState().rollMode).toBeNull();
  });

  it('режим установки сундука выключает другие режимы и сам выключается при их включении', () => {
    useGameStore.getState().setFogMode({ active: true });
    useGameStore.getState().setChestPlace(true);
    expect(useGameStore.getState().fogMode.active).toBe(false);
    expect(useGameStore.getState().chestPlace).toBe(true);
    useGameStore.getState().setWallsMode({ active: true });
    expect(useGameStore.getState().chestPlace).toBe(false);
  });
});
