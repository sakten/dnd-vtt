import type { Server as SocketServer, Socket } from 'socket.io';
import {
  emptyCombatState,
  type ClassLevel,
  type LibraryItem,
  type SystemText,
  type Token,
} from 'shared/domain';
import {
  effectiveAbilities,
  effectiveCharacterMaxHp,
  emptyResources,
  hasTrigger,
  sheetMods,
  syncResources,
} from 'shared/rules';
import {
  redactLibraryItem,
  redactToken,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from 'shared';
import type { RoomManager } from '../rooms';
import type { Room } from '../roomTypes';
import { actorStats, applyActorStats } from '../room/actor';
import { gridSizeOfToken } from '../room/helpers';
import { isDmViewer } from '../room/roles';
import { shapeName } from '../room/shape';
import { rollConcentrationOnDamage, rollDamageSavesOnDamage } from './effects';
import { settleAltitudes } from './fall';
import { syncFeatureEffects } from './features';
import { syncItemEffects } from './itemEffects';
import { pushTextMessage } from './messages';
import { syncSurrounded } from './surrounded';
import { beginUndoEvent, emitUndoInitial, finishUndoEvent, type UndoCapture } from './undo';

export type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents>;
export type AppServer = SocketServer<ClientToServerEvents, ServerToClientEvents>;

interface ResolvedCacheEntry {
  view: Token;
}

/** Кэш resolved-объектов по токену: identity сохраняем, поля обновляем при каждом вызове. */
const resolvedCache = new WeakMap<Token, ResolvedCacheEntry>();

/**
 * Токен персонажа с подставленными статами из листа/ресурсов (см. `actorStats`).
 * Для монстров возвращает сам токен; для персонажа — стабильный по identity объект,
 * который при каждом вызове синхронизируется с текущими полями токена.
 */
function resolvedCharacterToken(room: Room, token: Token): Token {
  const stats = actorStats(room, token);
  if (!stats.character) return token;
  const entry = resolvedCache.get(token);
  const view = entry?.view ?? { ...token };
  Object.assign(view, token);
  view.character = true;
  // Кэш живёт между вызовами: исчезнувшие поля снимаем явно (Object.assign их не удаляет).
  if (!token.shape) delete view.shape;
  // Статы формы/листа и HP — единым маппингом (см. `actorStats`/`applyActorStats`).
  applyActorStats(view, stats);
  if (token.shape) {
    const grid = gridSizeOfToken(room, token);
    view.w = stats.cells * grid;
    view.h = stats.cells * grid;
  }
  if (!entry) resolvedCache.set(token, { view });
  return view;
}

export interface ConnCtx {
  io: AppServer;
  socket: AppSocket;
  manager: RoomManager;
  roomCode: string | null;
  playerId: string | null;
  /** Реальный DM, временно действующий за офлайн-игрока (его лист/ресурсы). */
  actingPlayerId: string | null;
  pendingLeaves: Map<string, ReturnType<typeof setTimeout>>;
  on: <E extends keyof ClientToServerEvents>(
    event: E,
    handler: (...args: Parameters<ClientToServerEvents[E]>) => void
  ) => void;
  onDisconnect: (handler: () => void) => void;
  /** Тестовый перехватчик ошибок хендлеров; в проде undefined → console.error. */
  onError?: (error: unknown, event: string) => void;
  broadcast: <E extends keyof ServerToClientEvents>(
    event: E,
    ...args: Parameters<ServerToClientEvents[E]>
  ) => void;
  broadcastAll: <E extends keyof ServerToClientEvents>(
    event: E,
    ...args: Parameters<ServerToClientEvents[E]>
  ) => void;
  broadcastMaps: (room: Room) => void;
  /** Точечная рассылка зон карты (ходьба/тик боя не шлют полный снапшот сцены). */
  broadcastZones: (room: Room, mapId: string) => void;
  getRoom: () => Room | null;
  cancelPendingLeave: (code: string, id: string) => void;
  isDm: () => boolean;
  dmRoom: () => Room | null;
  canControlToken: (room: Room, mapId: string, token: Token) => boolean;
  /** Отправка события конкретному игроку (по его сокету). */
  emitTo: <E extends keyof ServerToClientEvents>(
    room: Room,
    playerId: string,
    event: E,
    ...args: Parameters<ServerToClientEvents[E]>
  ) => void;
  /** Видимая зрителю версия токена; mapId можно передать, чтобы не искать токен заново. */
  visibleToken: (room: Room, token: Token, viewerId: string | null, mapId?: string) => Token;
  visibleLibrary: (room: Room, viewerId: string | null) => LibraryItem[];
  broadcastLibrary: (room: Room) => void;
  emitToken: (room: Room, event: 'token:add' | 'token:update', mapId: string, token: Token) => void;
  /** Рассылка списка изменённых токенов (`{mapId, token}`): тики, снятия, патчи. */
  emitChanged: (room: Room, changed: { mapId: string; token: Token }[]) => void;
  /** Отправляет `resources:update` конкретному игроку (по controllerId), если он подключён. */
  emitResources: (room: Room, playerId: string) => void;
  /** Рассылает обновлённый список игроков. */
  notifyPlayers: (room: Room) => void;
  /**
   * Начисляет/снимает HP токену и рассылает: токены, ресурсы контролёра,
   * список игроков, проверку концентрации при уроне.
   */
  applyHp: (
    room: Room,
    mapId: string,
    token: Token,
    amount: number,
    opts?: { crit?: boolean; concentration?: boolean; damageEvent?: boolean }
  ) => void;
  syncCombat: (room: Room, mapId: string) => void;
  cleanLabel: (label?: string) => string | undefined;
  systemMessage: (room: Room, text: string | SystemText) => void;
  emitJoined: (room: Room, selfId: string) => void;
  classIdentity: (classes?: ClassLevel[]) => string;
}

export function createCtx(io: AppServer, socket: AppSocket, manager: RoomManager): ConnCtx {
  const pendingLeaves = new Map<string, ReturnType<typeof setTimeout>>();

  // После каждого события комната сохраняется сама: хендлеру не нужно помнить про saveSoon.
  const persist = () => {
    const room = ctx.getRoom();
    if (room) manager.saveSoon(room);
  };

  const ctx: ConnCtx = {
    io,
    socket,
    manager,
    roomCode: null,
    playerId: null,
    actingPlayerId: null,
    pendingLeaves,
    on: (event, handler) => {
      socket.on(event, ((...rawArgs: unknown[]) => {
        const maybeAck = rawArgs[rawArgs.length - 1];
        const hasAck = typeof maybeAck === 'function';
        const args = hasAck ? rawArgs.slice(0, -1) : rawArgs;
        let settled = false;
        const ack = hasAck
          ? (res: unknown): void => {
              if (settled) return;
              settled = true;
              (maybeAck as (res: unknown) => void)(res);
            }
          : undefined;
        const report = (err: unknown): void => {
          if (ctx.onError) ctx.onError(err, String(event));
          else console.error(`socket ${String(event)} error:`, err);
          // Ack-контракт: даже исключение в хендлере не оставляет клиента без ответа.
          ack?.({ error: { code: 'badRequest' } });
        };
        let undoCapture: UndoCapture | null = null;
        try {
          undoCapture = beginUndoEvent(ctx, String(event), args[0]);
          const result = (handler as unknown as (...a: unknown[]) => unknown)(...(ack ? [...args, ack] : args));
          if (result && typeof (result as Promise<unknown>).then === 'function') {
            void (result as Promise<unknown>).catch(report);
          }
        } catch (err) {
          report(err);
        } finally {
          const room = ctx.getRoom();
          if (room) settleAltitudes(ctx, room);
          if (room) finishUndoEvent(ctx, String(event), args[0], undoCapture);
          persist();
        }
      }) as never);
    },
    onDisconnect: (handler) => {
      socket.on('disconnect', () => {
        try {
          handler();
        } catch (err) {
          if (ctx.onError) ctx.onError(err, 'disconnect');
          else console.error('socket disconnect error:', err);
        } finally {
          persist();
        }
      });
    },
    broadcast: (event, ...args) => {
      if (ctx.roomCode) socket.to(ctx.roomCode).emit(event, ...args);
    },
    broadcastAll: (event, ...args) => {
      if (ctx.roomCode) io.to(ctx.roomCode).emit(event, ...args);
    },
    broadcastMaps: (room) => {
      for (const p of room.players) {
        const maps = room.scene.maps.map((m) => ({
          ...m,
          tokens: m.tokens.map((t) => ctx.visibleToken(room, t, p.id, m.id)),
        }));
        ctx.emitTo(room, p.id, 'maps:update', {
          maps,
          activeMapId: room.scene.activeMapId,
        });
      }
    },
    broadcastZones: (room, mapId) => {
      const map = manager.findMap(room, mapId);
      io.to(room.code).emit('zones:update', { mapId, zones: map?.zones ?? [] });
    },
    getRoom: () => (ctx.roomCode ? manager.get(ctx.roomCode) ?? null : null),
    cancelPendingLeave: (code, id) => {
      const key = `${code}:${id}`;
      const t = pendingLeaves.get(key);
      if (t) {
        clearTimeout(t);
        pendingLeaves.delete(key);
      }
    },
    isDm: () => {
      const room = ctx.getRoom();
      if (!room || !ctx.playerId) return false;
      return isDmViewer(room, ctx.playerId);
    },
    dmRoom: () => (ctx.isDm() ? ctx.getRoom() : null),
    canControlToken: (room, mapId, token) => {
      if (ctx.isDm()) return true;
      if (!ctx.playerId) return false;
      return manager.playerControlsToken(room, mapId, ctx.playerId, token);
    },
    emitTo: (room, playerId, event, ...args) => {
      const player = room.players.find((p) => p.id === playerId);
      if (!player?.socketId) return;
      const s = io.sockets.sockets.get(player.socketId);
      if (!s) return;
      (s as { emit: (ev: string, ...a: unknown[]) => void }).emit(event, ...args);
    },
    // AC/HP/статблок токена видят: DM (или любой игрок в режиме тестов) — всегда;
    // игрок — только для токенов, которыми управляет. Остальным статы не отдаём.
    visibleToken: (room, token, viewerId, mapId) => {
      const view = resolvedCharacterToken(room, token);
      if (isDmViewer(room, viewerId)) return view;
      if (view.showStats) return view;
      const knownMapId = mapId ?? (viewerId ? manager.locateToken(room, view.id)?.mapId : undefined);
      if (viewerId && knownMapId && manager.playerControlsToken(room, knownMapId, viewerId, view)) return view;
      return redactToken(view);
    },
    visibleLibrary: (room, viewerId) => {
      if (isDmViewer(room, viewerId)) return room.library;
      return room.library.map((item) => (item.showStats ? item : redactLibraryItem(item)));
    },
    broadcastLibrary: (room) => {
      for (const p of room.players) {
        ctx.emitTo(room, p.id, 'library:update', ctx.visibleLibrary(room, p.id));
      }
    },
    emitToken: (room, event, mapId, token) => {
      for (const p of room.players) {
        ctx.emitTo(room, p.id, event, { mapId, token: ctx.visibleToken(room, token, p.id, mapId) });
      }
    },
    emitChanged: (room, changed) => {
      for (const c of changed) ctx.emitToken(room, 'token:update', c.mapId, c.token);
    },
    emitResources: (room, playerId) => {
      const res = room.resources[playerId];
      if (!res) return;
      // Любое authoritative-изменение двигает ревизию: клиентские patch-и
      // сравнивают base и текущее состояние, чтобы не откатить чужие правки.
      res.rev += 1;
      ctx.emitTo(room, playerId, 'resources:update', res);
    },
    notifyPlayers: (room) => {
      ctx.broadcastAll('players:update', manager.toState(room).players);
    },
    applyHp: (room, mapId, token, amount, opts = {}) => {
      if (!amount) return;
      const shapeBefore = token.shape?.key;
      const shapeSource = token.shape?.kind === 'polymorph' ? token.shape.sourceTokenId : undefined;
      // Death Ward — только на событие урона, не на ручную правку HP мастером.
      const hadWard = !!opts.damageEvent && amount < 0 && token.effects.some((e) => hasTrigger(e, 'hpReachedZero'));
      const changed = manager.adjustTokenHp(room, mapId, token, amount, { crit: opts.crit, damageEvent: opts.damageEvent });
      // Death Ward сработал и рассеялся — сообщаем в чат (HP уже 1).
      if (hadWard && !token.effects.some((e) => hasTrigger(e, 'hpReachedZero'))) {
        ctx.systemMessage(room, { code: 'automation.deathWard', params: { name: token.name } });
      }
      ctx.emitChanged(room, changed);
      // Смерть/недееспособность меняют контроль клеток — пересчёт «Окружён».
      syncSurrounded(ctx, room, mapId);
      // Форма кончилась от урона: имя в бою — снова своё.
      if (shapeBefore && !token.shape && manager.combatOf(room, mapId)?.active) {
        manager.renameCombatantByToken(room, mapId, token.id, shapeName(token));
        ctx.syncCombat(room, mapId);
      }
      // Polymorph обнулил пул: форма снята, концентрация кастера прекращается.
      if (shapeSource && !token.shape) {
        ctx.emitChanged(room, manager.clearConcentration(room, shapeSource));
      }
      const controllerId = manager.controllerOfToken(room, token);
      if (controllerId) ctx.emitResources(room, controllerId);
      ctx.notifyPlayers(room);
      if (amount < 0 && opts.concentration !== false) rollConcentrationOnDamage(ctx, room, token, -amount, mapId);
      if (amount < 0 && opts.damageEvent) rollDamageSavesOnDamage(ctx, room, mapId, token);
    },
    syncCombat: (room, mapId) => {
      ctx.broadcastAll('combat:update', {
        mapId,
        combat: manager.combatOf(room, mapId) ?? emptyCombatState(),
      });
    },
    cleanLabel: (label) => (label?.trim() ? label.trim().slice(0, 80) : undefined),
    systemMessage: (room, text) => {
      pushTextMessage(ctx, room, text);
    },
    emitJoined: (room, selfId) => {
      const sheet = room.sheets[selfId];
      if (!room.resources[selfId]) {
        const created = sheet
          ? syncResources(
              emptyResources(),
              sheet.classes,
              sheetMods(effectiveAbilities(sheet)),
              'full',
              sheet.choices,
              sheet.race,
              sheet.inventory,
              room.customItems
            )
          : emptyResources();
        if (sheet) {
          const hpMax = effectiveCharacterMaxHp(sheet);
          created.hp = { ...created.hp, max: hpMax, current: hpMax };
        }
        room.resources[selfId] = created;
      }
      const owned = manager.characterTokens(room, selfId);
      if (sheet) {
        for (const c of owned) {
          syncFeatureEffects(ctx, room, c.mapId, c.token, sheet.classes, sheet.choices, sheet.race);
          syncItemEffects(ctx, room, c.mapId, c.token, sheet.inventory);
        }
      }
      ctx.emitChanged(room, owned);
      const state = manager.toState(room);
      socket.emit('room:joined', {
        room: {
          ...state,
          library: ctx.visibleLibrary(room, selfId),
          scene: {
            ...state.scene,
            maps: state.scene.maps.map((m) => ({
              ...m,
              tokens: m.tokens.map((t) => ctx.visibleToken(room, t, selfId, m.id)),
            })),
          },
        },
        selfId,
        sheet: room.sheets[selfId] ?? null,
        resources: room.resources[selfId] ?? null,
      });
      emitUndoInitial(ctx, room, selfId);
    },
    classIdentity: (classes) => (classes ?? []).map((c) => `${c.className}:${c.subclass ?? ''}`).join('|'),
  };

  return ctx;
}
