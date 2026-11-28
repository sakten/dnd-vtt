import type { DamageRerollOffer, LeapOffer } from './actions';

/** Общий слой окон выбора, которые сервер открывает игроку по ходу резолва. */
export type PromptKind = 'leap' | 'damageReroll';

export type LeapPromptOffer = Omit<LeapOffer, 'id' | 'active' | 'expiresAt'> & {
  kind: 'leap';
};

export type DamageRerollPromptOffer = Omit<DamageRerollOffer, 'id' | 'active' | 'expiresAt'> & {
  kind: 'damageReroll';
};

/** Полезная нагрузка окна без общих полей (id/active/expiresAt добавляет сервер). */
export type PromptPayload = LeapPromptOffer | DamageRerollPromptOffer;

/** Полное окно, которое уходит клиенту. */
export type PromptOffer = PromptPayload & {
  id: string;
  active: boolean;
  expiresAt: number;
};

/** Ответ на окно; `kind` защищает от ответа не тому окну. */
export type PromptResponse =
  | { kind: 'leap'; targetId: string | null }
  | { kind: 'damageReroll'; dice: { term: number; index: number }[] | null };
