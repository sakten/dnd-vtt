import { useMemo } from 'react';
import { type Token } from 'shared/domain';
import {
  gridDistanceFeet,
  hasCondition,
  isBanished,
  seesHidden,
  seesInvisible,
  sideMatches,
  tokenCells,
  type AreaGrid,
} from 'shared/rules';
import { useGameStore } from '../store/useGameStore';
import { useActiveMap } from '../store/hooks';
import { canControlTokenWith, characterNameOf } from './control';

/** Невидимость токена: условие `invisible` (заклинание или ручной чип DM). */
export function tokenInvisible(token: Pick<Token, 'conditions'>): boolean {
  return hasCondition(token.conditions, 'invisible');
}

/** Скрытость токена: условие `hidden` (видно с соседних клеток, слепым/истинным зрением). */
export function tokenHidden(token: Pick<Token, 'conditions'>): boolean {
  return hasCondition(token.conditions, 'hidden');
}

/**
 * Виден ли токен зрителю по состояниям (без LOS/тумана): невидимый — только с
 * See Invisibility; скрытый — с соседней клетки, слепым/истинным зрением или See Invisibility.
 * `at` — позиция зрителя, если она отличается от его токена (шаг по маршруту).
 */
export function tokenSeenByConditions(
  viewer: Token,
  token: Token,
  gridSize: number,
  at: { x: number; y: number } = { x: viewer.x, y: viewer.y }
): boolean {
  if (tokenInvisible(token) && !seesInvisible(viewer.effects)) return false;
  if (tokenHidden(token)) {
    const feet = gridDistanceFeet({ ...viewer, x: at.x, y: at.y }, token, gridSize);
    if (!seesHidden(viewer, feet)) return false;
  }
  return true;
}

export interface InvisibilityView {
  /** Токены, скрытые невидимостью/скрытностью от текущего зрителя (карта и чипы скрываются). */
  hidden: Set<string>;
  /** Из скрытых — не союзные: в трекере инициативы иконка заменяется на «?». */
  masked: Set<string>;
}

/** Скрытые невидимостью/скрытностью токены для зрителя: `mine` — его контролируемые токены. */
export function invisibilityViewFor(tokens: Token[], mine: Token[], isDm: boolean, gridSize = 50): InvisibilityView {
  const hidden = new Set<string>();
  const masked = new Set<string>();
  const mySeesInvisible = mine.some((t) => seesInvisible(t.effects));
  for (const token of tokens) {
    const invisible = tokenInvisible(token);
    const hiddenCond = tokenHidden(token);
    if (!invisible && !hiddenCond) continue;
    if (isDm || mine.some((m) => m.id === token.id)) continue;
    if (invisible && mySeesInvisible) continue;
    if (hiddenCond) {
      // Скрытого видит контролируемый токен с соседней клетки или с истинным зрением (See Invisibility — тоже).
      const seen = mine.some((m) =>
        seesHidden(m, gridDistanceFeet(m, token, gridSize))
      );
      if (seen) continue;
    }
    hidden.add(token.id);
    if (!mine.some((m) => sideMatches(m, token, 'ally'))) masked.add(token.id);
  }
  return { hidden, masked };
}

/**
 * Токены вне видимых клеток (тьма/стены/закрытые двери): игроку их нельзя рисовать —
 * иначе курсор/подсказка имени раскрывают, что там кто-то есть. `visible` — клетки
 * из `visibleCells`; null/undefined — расчёта нет, ничего не скрываем.
 */
export function visionHiddenTokens(
  tokens: Token[],
  visible: Set<string> | null | undefined,
  grid: AreaGrid
): Set<string> {
  const hidden = new Set<string>();
  if (!visible) return hidden;
  for (const token of tokens) {
    if (!tokenCells(token, grid).some((key) => visible.has(key))) hidden.add(token.id);
  }
  return hidden;
}

/**
 * Кто скрыт невидимостью/скрытностью для текущего пользователя: DM и контролёр видят токен
 * полупрозрачным, носитель See Invisibility — обычных невидимых, увидевший скрытого
 * (сосед/истинное зрение) — скрытого. Союзников в трекере не маскируем (только «?» для
 * врагов и нейтралов).
 */
export function useInvisibilityView(): InvisibilityView {
  const map = useActiveMap();
  const tokens = map?.tokens;
  const role = useGameStore((s) => s.role);
  const testMode = useGameStore((s) => s.testMode);
  const selfId = useGameStore((s) => s.selfId);
  const currentCharacterId = useGameStore((s) => s.currentCharacterId);
  const gridSize = map?.grid.size || 50;

  return useMemo(() => {
    if (!tokens?.length) return { hidden: new Set<string>(), masked: new Set<string>() };
    const charName = characterNameOf(useGameStore.getState(), currentCharacterId);
    const controlState = { role, testMode, selfId, currentCharacterId };
    // Прямо контролируемые токены: подконтрольные (Dominate) тоже «свои» — невидимость их не скрывает.
    const controlledTokenIds = new Set<string>();
    for (const t of tokens) {
      if (canControlTokenWith(controlState, t, charName)) controlledTokenIds.add(t.id);
    }
    const mine = tokens.filter((t) => canControlTokenWith(controlState, t, charName, controlledTokenIds));
    return invisibilityViewFor(tokens, mine, role === 'dm' || testMode, gridSize);
  }, [tokens, role, testMode, selfId, currentCharacterId, gridSize]);
}

/**
 * Изгнанные (Banishment): скрыты с карты для всех, кроме DM (он видит призрака
 * на месте возврата и чипы эффекта, чтобы управлять сценой).
 */
export function banishViewFor(tokens: Token[] | undefined, isDm: boolean): Set<string> {
  const hidden = new Set<string>();
  if (isDm) return hidden;
  for (const token of tokens ?? []) if (isBanished(token)) hidden.add(token.id);
  return hidden;
}

export function useBanishView(): Set<string> {
  const tokens = useActiveMap()?.tokens;
  const role = useGameStore((s) => s.role);
  const testMode = useGameStore((s) => s.testMode);
  return useMemo(() => banishViewFor(tokens, role === 'dm' || testMode), [tokens, role, testMode]);
}
