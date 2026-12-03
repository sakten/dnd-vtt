import { clampCells, snapToGrid, type Token } from 'shared/domain';
import { isBanished, movementCost, tokenCells } from 'shared/rules';
import { t } from '../../i18n';
import { patchCombatTurn, patchToken, removeTokenById, replaceToken, upsertToken } from '../../domain/scene';
import { emitInMap } from '../helpers';
import { beginOptimistic, settleOptimisticPrefix } from '../optimistic';
import { newId } from '../../lib/id';
import { activeGridOf, activeMapOf, tokenById } from '../selectors';
import { clearTokenUiFor } from '../uiReset';
import type { GameState, MovingToken, Slice } from '../types';

export const createTokenSlice: Slice<Pick<GameState, 'onTokenAdd' | 'onTokenUpdate' | 'onTokenRemove' | 'onTokenWalk' | 'addTokenAt' | 'removeToken' | 'moveToken' | 'startTokenWalk' | 'finishTokenWalk' | 'stepTokenWalk' | 'clearMoving' | 'setDragGhost' | 'setDragPath' | 'lockToken' | 'flyToken' | 'setTokenFields' | 'shapeToken' | 'revertShape' | 'setSelected' | 'setDragging' | 'setTokenMenu' | 'setHoverToken'>> = (set, get) => {
  const viewMapId = () => get().viewMapId;

  const patchTokenInMap = (mapId: string, id: string, patch: Partial<Token>) =>
    set((s) => ({ scene: patchToken(s.scene, mapId, id, patch) }));

  /** Свои начатые походы: по moveId игнорируем собственное эхо token:walk. */
  const ownWalks = new Map<string, number>();

  return {
    onTokenAdd: ({ mapId, token }) => set((s) => ({ scene: upsertToken(s.scene, mapId, token) })),

    onTokenUpdate: ({ mapId, token }) => {
      settleOptimisticPrefix(`token:update:${token.id}`);
      set((s) => {
        if (s.draggingTokenId !== token.id) return { scene: replaceToken(s.scene, mapId, token) };
        // Во время перетаскивания держим только позицию/геометрию, остальные поля принимаем:
        // иначе апдейты сервера (HP, эффекты, форма) теряются до следующей рассылки.
        const current = tokenById(activeMapOf(s), token.id);
        if (!current) return { scene: replaceToken(s.scene, mapId, token) };
        return {
          scene: replaceToken(s.scene, mapId, {
            ...token,
            x: current.x,
            y: current.y,
            w: current.w,
            h: current.h,
            scale: current.scale,
            rotation: current.rotation,
          }),
        };
      });
    },

    onTokenRemove: ({ mapId, id }) => {
      set((s) => ({
        ...clearTokenUiFor(s, id),
        scene: removeTokenById(s.scene, mapId, id),
      }));
    },

    addTokenAt: (libraryItemId, x, y) => {
      emitInMap(get, 'token:create', { libraryItemId, x, y });
    },

    removeToken: (id) => {
      emitInMap(get, 'token:remove', { id });
    },

    shapeToken: (id, formKey) => {
      emitInMap(get, 'token:shape', { id, formKey });
    },

    revertShape: (id) => {
      emitInMap(get, 'token:revert', { id });
    },

    moveToken: (id, x, y) => {
      const state = get();
      const mapId = state.viewMapId;
      if (!state.socket || !mapId) return;
      patchTokenInMap(mapId, id, { x, y });
    },

    startTokenWalk: (id, path) => {
      const state = get();
      const mapId = state.viewMapId;
      const map = activeMapOf(state);
      if (!state.socket || !mapId || !map || path.points.length === 0) return;
      const token = tokenById(map, id);
      if (!token) return;
      if (path.points.length < 2) {
        const only = path.points[0]!;
        set((s) => ({
          scene: patchToken(s.scene, mapId, id, { x: only.x, y: only.y }),
          dragGhost: null,
          dragPath: null,
        }));
        emitInMap(get, 'token:move', { id, x: only.x, y: only.y });
        emitInMap(get, 'token:lock', { id, lock: false });
        return;
      }
      const entry =
        map.combat.active && map.combat.currentIndex >= 0 ? map.combat.entries[map.combat.currentIndex] : undefined;
      const turn = entry?.tokenId === id ? map.combat.turns[entry.id] : undefined;
      const moving: MovingToken = {
        points: path.points,
        duration: Math.min(1500, Math.max(150, (path.points.length - 1) * 150)),
        own: true,
        startedAt: performance.now(),
        diagonalsBefore: turn?.diagonalsUsed ?? 0,
        ...(path.steps ? { steps: path.steps } : {}),
      };
      set((s) => ({
        movingTokens: { ...s.movingTokens, [id]: moving },
        dragGhost: null,
        dragPath: null,
      }));
      const moveId = newId();
      ownWalks.set(moveId, Date.now());
      emitInMap(get, 'token:walk', { id, path: path.points, moveId });
    },

    finishTokenWalk: (id, walked) => {
      const state = get();
      const moving = state.movingTokens[id];
      if (!moving) return;
      const mapId = state.viewMapId;
      const map = activeMapOf(state);
      const points = walked.length > 0 ? walked : moving.points;
      const last = points[points.length - 1] ?? moving.points[moving.points.length - 1]!;
      if (!mapId || !map || !moving.own) {
        set((s) => {
          const movingTokens = { ...s.movingTokens };
          delete movingTokens[id];
          return { movingTokens };
        });
        return;
      }
      const size = activeGridOf(state).size || 50;
      let feet = 0;
      let diagonals = moving.diagonalsBefore;
      for (let i = 1; i < points.length; i++) {
        const step = movementCost(points[i - 1]!, points[i]!, size, diagonals);
        diagonals = step.diagonals;
        // Местность/зоны: берём стоимость шага из маршрута (стена ×4, трудная ×2).
        feet += moving.steps?.[i - 1] ?? step.feet;
      }
      const entry =
        map.combat.active && map.combat.currentIndex >= 0 ? map.combat.entries[map.combat.currentIndex] : undefined;
      const turn = entry ? map.combat.turns[entry.id] : undefined;
      const used = entry?.tokenId === id && turn ? turn.movementUsed + feet : undefined;
      set((s) => {
        const movingTokens = { ...s.movingTokens };
        delete movingTokens[id];
        let scene = patchToken(s.scene, mapId, id, { x: last.x, y: last.y });
        if (entry?.tokenId === id && turn) {
          scene = patchCombatTurn(scene, mapId, entry.id, { movementUsed: used!, diagonalsUsed: diagonals });
        }
        return { scene, movingTokens };
      });
      emitInMap(get, 'token:move', { id, x: last.x, y: last.y });
      emitInMap(get, 'token:lock', { id, lock: false });
      if (used !== undefined) {
        emitInMap(get, 'combat:setMovement', { tokenId: id, used, diagonals, path: points });
      }
    },

    stepTokenWalk: (id, x, y) => {
      const state = get();
      if (!state.socket || !state.viewMapId) return;
      emitInMap(get, 'token:step', { id, x, y });
    },

    clearMoving: (id) =>
      set((s) => {
        if (!s.movingTokens[id]) return s;
        const movingTokens = { ...s.movingTokens };
        delete movingTokens[id];
        return { movingTokens };
      }),

    setDragGhost: (dragGhost) => set({ dragGhost }),

    setDragPath: (dragPath) => set({ dragPath }),

    onTokenWalk: ({ id, path, moveId }) => {
      if (moveId && ownWalks.delete(moveId)) return;
      if (!Array.isArray(path) || path.length < 2) return;
      // Новый поход того же токена заменяет текущий (иначе наблюдатели разъедутся).
      set((s) => ({
        movingTokens: {
          ...s.movingTokens,
          [id]: {
            points: path,
            duration: Math.min(1500, Math.max(150, (path.length - 1) * 150)),
            own: false,
            startedAt: performance.now(),
            diagonalsBefore: 0,
          },
        },
      }));
    },

    lockToken: (id, lock) => {
      emitInMap(get, 'token:lock', { id, lock });
    },

    flyToken: (id, direction) => {
      emitInMap(get, 'token:fly', { id, direction });
    },

    setTokenFields: (id, patch) => {
      const socket = get().socket;
      const mapId = viewMapId();
      if (!socket || !mapId) return;
      const local: Partial<Token> = { ...patch };
      const map = activeMapOf(get());
      const current = tokenById(map, id);
      if (typeof patch.cells === 'number') {
        const clamped = clampCells(patch.cells);
        const grid = activeGridOf(get());
        const size = grid.size;
        local.cells = clamped;
        local.w = clamped * size;
        local.h = clamped * size;
        if (current && map) {
          const x = grid.snap ? snapToGrid(current.x, grid.offsetX, size, clamped) : current.x;
          const y = grid.snap ? snapToGrid(current.y, grid.offsetY, size, clamped) : current.y;
          const occupied = new Set(
            map.tokens
              .filter((t) => t.id !== id && !isBanished(t))
              .flatMap((t) => tokenCells(t, map.grid))
          );
          if (tokenCells({ x, y, w: clamped * size, h: clamped * size }, map.grid).some((key) => occupied.has(key))) {
            get().onChatError(t('error.tokenNoSpace'));
            return;
          }
          local.x = x;
          local.y = y;
        }
      }
      // Оптимистично применяем и откатываем, если сервер не подтвердил эхо-патчем.
      const prev: Partial<Token> = {};
      if (current) {
        for (const key of Object.keys(local) as (keyof Token)[]) prev[key] = current[key] as never;
      }
      patchTokenInMap(mapId, id, local);
      if (current) {
        beginOptimistic(
          get,
          `token:update:${id}`,
          () => patchTokenInMap(mapId, id, prev),
          t('ui.store.tokenRevert')
        );
      }
      emitInMap(get, 'token:patch', { id, patch: local });
    },

    setSelected: (selectedTokenId) => set({ selectedTokenId }),
    setDragging: (draggingTokenId) => set({ draggingTokenId }),

    setTokenMenu: (tokenMenuId) => set({ tokenMenuId }),

    setHoverToken: (hoverTokenId) => set({ hoverTokenId }),
  };
};
