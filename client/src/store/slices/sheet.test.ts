import { beforeEach, describe, expect, it } from 'vitest';
import { type PlayerResources } from 'shared/domain';
import { emptyResources } from 'shared/rules';
import { normalizeSheet } from 'shared';
import { fakeSocket, type EmittedEvent } from '../../test/fixtures';
import { useGameStore } from '../useGameStore';

let emitted: EmittedEvent[] = [];

beforeEach(() => {
  const { socket, emitted: out } = fakeSocket();
  emitted = out;
  useGameStore.setState({ socket, resources: null });
});

const last = (event: string) => emitted.filter((e) => e.event === event).at(-1)?.payload;

describe('sheet slice', () => {
  it('updateResources применяет updater к последним ресурсам, а не к замыканию', () => {
    const latest = { ...emptyResources(), notes: 'latest' } as PlayerResources;
    useGameStore.setState({ resources: latest });

    useGameStore.getState().updateResources((res) => ({ ...res, notes: `new:${res.notes}` }));

    const payload = last('resources:patch') as { base: PlayerResources; resources: PlayerResources; baseRev: number };
    expect(payload.base).toEqual(latest);
    expect(payload.resources.notes).toBe('new:latest');
    expect(payload.resources.hp).toEqual(latest.hp);
    expect(payload.baseRev).toBe(0);
    useGameStore.getState().onResourcesUpdate(latest);
  });

  it('setSheet отправляет sheet:patch с base', () => {
    const base = normalizeSheet({ name: 'Было' });
    const draft = normalizeSheet({ name: 'Стало' });
    useGameStore.getState().setSheet(draft, base);
    expect(last('sheet:patch')).toEqual({ sheet: draft, base });
  });
});
