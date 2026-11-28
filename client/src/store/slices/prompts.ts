import { emit } from '../helpers';
import type { GameState, Slice } from '../types';

/** Общие окна выбора: сервер присылает один оффер, ответ маршрутизируется по kind. */
export const createPromptSlice: Slice<
  Pick<GameState, 'onPromptOffer' | 'onPromptClose' | 'respondPrompt'>
> = (set, get) => ({
  onPromptOffer: (offer) => set({ promptOffer: offer }),

  onPromptClose: ({ id }) => set((s) => (s.promptOffer?.id === id ? { promptOffer: null } : {})),

  respondPrompt: (id, response) => {
    emit(get, 'prompt:respond', { id, response });
    set((s) => (s.promptOffer?.id === id ? { promptOffer: null } : {}));
  },
});
