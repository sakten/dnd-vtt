import type { Token } from 'shared/domain';

/**
 * Порядок отрисовки токенов: крупные рисуются раньше (ниже), мелкие — поверх,
 * чтобы увеличенный способностью токен не перекрывал соседних существ.
 * Внутри одного размера сохраняется исходный порядок (стабильная сортировка).
 */
export function tokensInDrawOrder(tokens: readonly Token[]): Token[] {
  const size = (token: Token) => Math.max(1, Math.round(token.cells ?? 1));
  return [...tokens].sort((a, b) => size(b) - size(a));
}
