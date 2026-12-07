/**
 * Ключ сравнения имён игроков для входа с другого устройства.
 *
 * Имя — единственная связь с аккаунтом, когда у браузера ещё нет `clientId`,
 * поэтому «одно и то же на глаз» имя должно давать одинаковый ключ, даже если
 * оно набрано в другой раскладке, содержит невидимые символы или пришло в
 * другой Unicode-нормализации. Сам ключ наружу не показывается: отображаемое
 * имя остаётся как ввёл игрок.
 */

/**
 * Управляющие (`Cc`) и formatting-символы (`Cf`: ZWSP, soft hyphen, bidi-метки,
 * BOM и т.п.), которые не должны влиять на совпадение.
 */
const INVISIBLE = /[\p{Cc}\p{Cf}]/gu;

/** Кириллические буквы, которые на глаз неотличимы от латинских. */
const HOMOGLYPHS: Record<string, string> = {
  а: 'a',
  в: 'b',
  е: 'e',
  і: 'i',
  ј: 'j',
  к: 'k',
  м: 'm',
  н: 'h',
  о: 'o',
  р: 'p',
  с: 'c',
  ѕ: 's',
  т: 't',
  у: 'y',
  х: 'x',
};

export function playerNameKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const folded = raw
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return folded.replace(/[авеіјкмнорсѕтух]/g, (ch) => HOMOGLYPHS[ch] ?? ch);
}
