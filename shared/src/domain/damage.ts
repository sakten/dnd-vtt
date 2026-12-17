export type DamageDefenseType = 'resistance' | 'immunity' | 'vulnerability';

/** Защита юнита: сопротивление/иммунитет/уязвимость к типу урона. */
export interface DamageDefense {
  id: string;
  type: DamageDefenseType;
  damageType: string;
}

export const MAX_DEFENSES = 20;

export interface DamageDefenseResult {
  amount: number;
  note?: DamageDefenseType;
}

/** Часть урона с типом (без типа — основной тип атаки/эффекта). */
export interface DamagePartAmount {
  damageType?: string;
  amount: number;
}

/** Роль части урона заклинания: основная, успешный спас, повтор или триггер. */
export type DamagePartRole =
  /** Основной урон применения; при нескольких `main` — составной (Flame Strike). */
  | 'main'
  /** Отдельный урон при успешном спасброске (Enervation: 2d8). */
  | 'success'
  /** Повтор: последующие ходы/действие/конец следующего хода (Witch Bolt, Melf's). */
  | 'repeat'
  /** Срабатывание по триггеру: вход/конец хода/движение/взрыв (Wall of Thorns, Ice Knife). */
  | 'trigger'
  /** Альтернатива вместо основного (Toll the Dead: 1d12 раненой цели; Spirit Guardians: некротика). */
  | 'choice';

/**
 * Применяет защиты цели к урону: иммунитет → 0; сопротивление/уязвимость
 * взаимно гасятся, иначе половина/двойной. Без типа урона — без изменений.
 */
export function applyDamageDefenses(
  amount: number,
  damageType: string | undefined,
  defenses: DamageDefense[] | undefined
): DamageDefenseResult {
  if (!damageType || amount <= 0 || !defenses?.length) return { amount };
  // `*` — сопротивление/иммунитет ко всем типам урона (Potion of Invulnerability).
  const matches = defenses.filter((d) => d.damageType === damageType || d.damageType === '*');
  if (!matches.length) return { amount };
  if (matches.some((d) => d.type === 'immunity')) return { amount: 0, note: 'immunity' };
  const resistant = matches.some((d) => d.type === 'resistance');
  const vulnerable = matches.some((d) => d.type === 'vulnerability');
  if (resistant && vulnerable) return { amount };
  if (resistant) return { amount: Math.floor(amount / 2), note: 'resistance' };
  if (vulnerable) return { amount: amount * 2, note: 'vulnerability' };
  return { amount };
}

/**
 * Защиты по частям составного урона (например `1d10 slashing + 2d4 fire`):
 * каждая группа типов проходит защиты отдельно, суммы складываются.
 */
export function applyDamageToParts(
  parts: DamagePartAmount[],
  defenses: DamageDefense[] | undefined
): DamageDefenseResult {
  let amount = 0;
  let note: DamageDefenseType | undefined;
  for (const part of parts) {
    const result = applyDamageDefenses(part.amount, part.damageType, defenses);
    amount += result.amount;
    if (result.note && !note) note = result.note;
  }
  return { amount, ...(note ? { note } : {}) };
}
