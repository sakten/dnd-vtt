import type { AppSocket } from '../net/socket';

export { makeMap, makeResources, makeScene, makeToken } from 'shared/testing';

export interface EmittedEvent {
  event: string;
  payload: unknown;
}

export function fakeSocket(connected = true): { socket: AppSocket; emitted: EmittedEvent[] } {
  const emitted: EmittedEvent[] = [];
  const socket = {
    connected,
    emit: (event: string, payload: unknown) => {
      emitted.push({ event, payload });
    },
  } as unknown as AppSocket;
  return { socket, emitted };
}
