import { describe, expect, it } from 'vitest';
import { playerNameKey } from './playerName';

describe('playerNameKey', () => {
  it('не различает регистр, невидимые символы и Unicode-нормализацию', () => {
    expect(playerNameKey('  Лёша\u200B ')).toBe(playerNameKey('лёша'));
    expect(playerNameKey('Ле\u0308ша')).toBe(playerNameKey('Лёша'));
  });

  it('сводит кириллические и латинские двойники', () => {
    expect(playerNameKey('Нaдарр')).toBe(playerNameKey('Надарр'));
    expect(playerNameKey('Гpим')).toBe(playerNameKey('Грим'));
  });

  it('не склеивает разные имена', () => {
    expect(playerNameKey('Мара')).not.toBe(playerNameKey('Морок'));
    expect(playerNameKey('   ')).toBe('');
    expect(playerNameKey(undefined)).toBe('');
  });
});
