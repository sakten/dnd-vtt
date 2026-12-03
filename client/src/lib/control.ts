import { type LibraryItem, type Token } from 'shared/domain';
import { controlsToken, isCharacterToken } from 'shared/rules';
import { useGameStore } from '../store/useGameStore';
import { activeMapOf, characterTokenOf, tokenById } from '../store/selectors';

type State = ReturnType<typeof useGameStore.getState>;

export function characterNameOf(s: State, charId: string | null): string {
  if (!charId) return '';
  const map =
    activeMapOf(s) ?? s.scene.maps.find((m) => m.tokens.some((t) => t.libraryItemId === charId));
  const placed = characterTokenOf(map, charId);
  if (placed) return placed.name;
  return s.library.find((i) => i.id === charId)?.name ?? '';
}

export function isDmWith(s: Pick<State, 'role' | 'testMode'>): boolean {
  return s.role === 'dm' || s.testMode;
}

/** Хук: эффективные права ведущего (реальная роль DM или режим тестов комнаты). */
export function useIsDm(): boolean {
  return useGameStore((s) => s.role === 'dm' || s.testMode);
}

/** Хук: только реальный DM (режим тестов прав не даёт — например, настройки комнаты). */
export function useIsRealDm(): boolean {
  return useGameStore((s) => s.role === 'dm');
}

type ControlState = Pick<State, 'role' | 'testMode' | 'selfId' | 'currentCharacterId'>;

/**
 * Проверка контроля по минимальному срезу состояния (для мемоизированных предикатов,
 * где нельзя тянуть весь стор): единое правило `controlsToken` из shared.
 */
export function canControlTokenWith(
  s: ControlState,
  token: Token,
  charName: string,
  controlledTokenIds?: Set<string>
): boolean {
  return controlsToken({
    isDm: isDmWith(s),
    selfId: s.selfId,
    currentCharacterId: s.currentCharacterId,
    charName,
    token,
    ...(controlledTokenIds ? { controlledTokenIds } : {}),
  });
}

/**
 * Токен — персонаж игрока (привязка через контроллера). Только для него доступен
 * лист игрока: серверный `Scope.character` тоже требует `controllers[playerId] === libraryItemId`.
 */
export function isCharacterTokenWith(
  s: Pick<ControlState, 'selfId' | 'currentCharacterId'>,
  token: Token
): boolean {
  return !!s.selfId && isCharacterToken(s.currentCharacterId, token);
}

/** Хук: может завершить текущий ход (DM/тест или контролёр активного токена). */
export function useCanEndTurn(): boolean {
  return useGameStore((s) => {
    if (isDmWith(s)) return true;
    const map = activeMapOf(s);
    const combat = map?.combat;
    const entry = combat && combat.currentIndex >= 0 ? combat.entries[combat.currentIndex] : undefined;
    const token = entry?.tokenId ? tokenById(map, entry.tokenId) : null;
    return token ? canControlWith(s, token) : false;
  });
}

export function canControlWith(s: State, token: Token): boolean {
  const map = activeMapOf(s);
  const charName = characterNameOf(s, s.currentCharacterId);
  const controlledTokenIds = new Set<string>();
  if (map) {
    for (const t of map.tokens) {
      if (canControlTokenWith(s, t, charName)) controlledTokenIds.add(t.id);
    }
  }
  return canControlTokenWith(s, token, charName, controlledTokenIds);
}

export function canAddLibraryItemWith(
  s: State,
  item: Pick<LibraryItem, 'id' | 'isPlayerToken' | 'owner'>
): boolean {
  if (isDmWith(s)) return true;
  if (!s.selfId) return false;
  if (item.isPlayerToken && item.id === s.currentCharacterId) return true;
  if (item.isPlayerToken && item.owner) {
    const name = characterNameOf(s, s.currentCharacterId);
    if (name && item.owner === name) return true;
  }
  return false;
}

export function canControlToken(token: Token): boolean {
  return canControlWith(useGameStore.getState(), token);
}

/** Хук: может ли текущий пользователь управлять токеном. */
export function useCanControl(token: Token): boolean {
  return useGameStore((s) => canControlWith(s, token));
}

/** Хук: может ли текущий пользователь управлять токеном на активной карте по id. */
export function useCanControlId(id: string | null): boolean {
  return useGameStore((s) => {
    const token = tokenById(activeMapOf(s), id);
    return token ? canControlWith(s, token) : false;
  });
}

export function canAddLibraryItem(item: Pick<LibraryItem, 'id' | 'isPlayerToken' | 'owner'>): boolean {
  return canAddLibraryItemWith(useGameStore.getState(), item);
}

export function canSetAsCharacter(item: Pick<LibraryItem, 'isPlayerToken' | 'owner'>): boolean {
  return item.isPlayerToken && !item.owner.trim();
}

/** Может ли игрок сам пометить предмет «токеном игрока»: его автор, DM,
 *  либо (старый предмет без автора) — свободный неотмеченный предмет. */
export function canMarkPlayerTokenWith(
  s: Pick<State, 'role' | 'testMode' | 'selfId'>,
  item: Pick<LibraryItem, 'createdBy' | 'isPlayerToken'> | null | undefined
): boolean {
  if (isDmWith(s)) return true;
  if (!s.selfId || !item) return false;
  if (item.isPlayerToken) return item.createdBy === s.selfId;
  return !item.createdBy || item.createdBy === s.selfId;
}

export function useCanMarkPlayerToken(
  item: Pick<LibraryItem, 'createdBy' | 'isPlayerToken'> | null | undefined
): boolean {
  return useGameStore((s) => canMarkPlayerTokenWith(s, item));
}
