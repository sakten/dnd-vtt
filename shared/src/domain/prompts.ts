import type { DamageRerollOffer, LeapOffer, SeekingRerollOffer } from './actions';

/** Общий слой окон выбора, которые сервер открывает игроку по ходу резолва. */
export type PromptKind = 'leap' | 'damageReroll' | 'seekingReroll';

export type LeapPromptOffer = Omit<LeapOffer, 'id' | 'active' | 'expiresAt'> & {
  kind: 'leap';
};

export type DamageRerollPromptOffer = Omit<DamageRerollOffer, 'id' | 'active' | 'expiresAt'> & {
  kind: 'damageReroll';
};

export type SeekingRerollPromptOffer = Omit<SeekingRerollOffer, 'id' | 'active' | 'expiresAt'> & {
  kind: 'seekingReroll';
};

/** Полезная нагрузка окна без общих полей (id/active/expiresAt добавляет сервер). */
export type PromptPayload = LeapPromptOffer | DamageRerollPromptOffer | SeekingRerollPromptOffer;

/** Полное окно, которое уходит клиенту. */
export type PromptOffer = PromptPayload & {
  id: string;
  active: boolean;
  expiresAt: number;
};

/** Ответ на окно; `kind` защищает от ответа не тому окну. */
export type PromptResponse =
  | { kind: 'leap'; targetId: string | null }
  | { kind: 'damageReroll'; dice: { term: number; index: number }[] | null }
  | { kind: 'seekingReroll'; use: boolean };
