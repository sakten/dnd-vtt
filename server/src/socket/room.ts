import type { Token } from 'shared/domain';
import { LEAVE_GRACE_MS } from './constants';
import type { ConnCtx } from './context';
import { adminTokenOk } from './admin';
import { asBool, asString, asTrimmedString } from './decode';
import { playerNameKey } from '../room/playerName';
import { clearSurrounded, syncSurrounded } from './surrounded';

export function registerRoomHandlers(ctx: ConnCtx) {
  const { socket, io, manager, getRoom, dmRoom, broadcast, broadcastAll, emitToken, broadcastLibrary, systemMessage, emitJoined, cancelPendingLeave, pendingLeaves } = ctx;

    ctx.on('room:create', ({ name, clientId, adminToken, roomName, test }, cb) => {
      if (!adminTokenOk(adminToken)) {
        cb({ error: { code: 'passwordRequired' } });
        return;
      }
      const ownerId = asString(clientId);
      if (!ownerId) {
        cb({ error: { code: 'badRequest' } });
        return;
      }
      const playerName = asString(name, 30) ?? '';
      const room = manager.create(asString(roomName), { test: asBool(test) === true });
      room.players.push({ id: ownerId, name: playerName, role: 'dm', isConnected: true, socketId: socket.id, clientId: ownerId });
      ctx.roomCode = room.code;
      ctx.playerId = ownerId;
      socket.join(room.code);
      emitJoined(room, ownerId);
      cb({ ok: true });
      broadcast('players:update', manager.toState(room).players);
    });

    ctx.on('room:join', ({ code, name, clientId }, cb) => {
      const roomCode = asString(code);
      const playerId = asString(clientId);
      if (!roomCode || !playerId) {
        cb({ error: { code: 'roomNotFound' } });
        return;
      }
      const room = manager.get(roomCode.toUpperCase());
      if (!room) {
        cb({ error: { code: 'roomNotFound' } });
        return;
      }
      const safeName = asTrimmedString(name, 30) ?? '';
      const nameKey = playerNameKey(safeName);
      if (!safeName || !nameKey) {
        cb({ error: { code: 'badRequest' } });
        return;
      }
      // Аккаунт: сначала свой браузер (clientId/id — лист мог переименовать игрока),
      // затем имя как логин (вход с другого браузера после выхода). Имя сравниваем
      // канонически: раскладка, невидимые символы и Unicode-форма не должны
      // создавать второго игрока «с тем же именем».
      const byClient = room.players.find((p) => p.clientId === playerId || p.id === playerId);
      // Одноимённые записи — легаси-дубли: живой аккаунт важнее (даст nameTaken),
      // затем настоящий персонаж с листом/выбранным токеном, а не пустой дубль.
      const nameMatches = room.players.filter((p) => playerNameKey(p.name) === nameKey);
      const byName =
        nameMatches.find((p) => p.socketId !== null) ??
        nameMatches.find((p) => room.sheets[p.id] || room.controllers[p.id]) ??
        nameMatches[0];
      const existing = byClient ?? byName;
      if (existing) {
        const sameBrowser = existing === byClient;
        // Занятое имя: живая сессия чужого браузера недоступна, имя ведущего — тем более.
        if (!sameBrowser && (existing.socketId !== null || existing.role === 'dm')) {
          cb({ error: { code: 'nameTaken' } });
          return;
        }
        cancelPendingLeave(room.code, existing.id);
        existing.socketId = socket.id;
        existing.isConnected = true;
        existing.clientId = playerId;
        ctx.roomCode = room.code;
        ctx.playerId = existing.id;
        socket.join(room.code);
        emitJoined(room, existing.id);
        cb({ ok: true });
        broadcast('players:update', manager.toState(room).players);
        return;
      }
      room.players.push({ id: playerId, name: safeName, role: 'player', isConnected: true, socketId: socket.id, clientId: playerId });
      systemMessage(room, { code: 'room.joined', params: { name: safeName } });
      ctx.roomCode = room.code;
      ctx.playerId = playerId;
      socket.join(room.code);
      emitJoined(room, playerId);
      cb({ ok: true });
      broadcast('players:update', manager.toState(room).players);
    });

    ctx.on('room:settings:set', ({ testMode, optionalRules }) => {
      const room = getRoom();
      if (!room) return;
      const me = ctx.playerId ? room.players.find((p) => p.id === ctx.playerId) : undefined;
      if (me?.role !== 'dm') return; // настройку комнаты меняет только реальный ведущий
      let changed = false;
      const enabled = asBool(testMode);
      if (enabled !== undefined && enabled !== room.testMode) {
        manager.setTestMode(room, enabled);
        changed = true;
        // Переслать токены/библиотеку: в режиме тестов статы открываются всем.
        for (const map of room.scene.maps) {
          for (const token of map.tokens) emitToken(room, 'token:update', map.id, token);
        }
        broadcastLibrary(room);
        systemMessage(room, { code: enabled ? 'room.testModeOn' : 'room.testModeOff' });
      }
      const surrounded = optionalRules?.surrounded;
      if (typeof surrounded === 'boolean' && surrounded !== room.optionalRules.surrounded) {
        room.optionalRules = { ...room.optionalRules, surrounded };
        changed = true;
        if (surrounded) syncSurrounded(ctx, room);
        else clearSurrounded(ctx, room);
      }
      const fogSight = optionalRules?.fogSight;
      if (typeof fogSight === 'number' && Number.isFinite(fogSight)) {
        const next = Math.max(0, Math.min(10, Math.round(fogSight)));
        if (next !== room.optionalRules.fogSight) {
          room.optionalRules = { ...room.optionalRules, fogSight: next };
          changed = true;
        }
      }
      if (!changed) return;
      broadcastAll('room:settings', { testMode: room.testMode, optionalRules: room.optionalRules });
    });

    ctx.on('player:remove', ({ id }) => {
      const room = dmRoom();
      const targetId = asString(id);
      if (!room || !targetId || targetId === ctx.playerId) return;
      const target = room.players.find((p) => p.id === targetId);
      if (!target) return;
      const targetSocket = target.socketId ? io.sockets.sockets.get(target.socketId) : undefined;
      room.players = room.players.filter((p) => p.id !== targetId);
      ctx.notifyPlayers(room);
      if (targetSocket) {
        targetSocket.emit('player:kicked');
        setTimeout(() => targetSocket.disconnect(true), 300);
      }
    });


    ctx.onDisconnect(() => {
      if (!ctx.playerId) return;
      const room = getRoom();
      if (!room) return;
      const player = room.players.find((p) => p.id === ctx.playerId);
      if (!player || player.socketId !== socket.id) return;
      const lockedTokens: { id: string; token: Token }[] = [];
      for (const map of room.scene.maps) {
        for (const token of map.tokens) {
          if (token.lockedBy === ctx.playerId) lockedTokens.push({ id: map.id, token });
        }
      }
      player.socketId = null;
      manager.clearLocks(room, ctx.playerId);
      for (const { id, token } of lockedTokens) emitToken(room, 'token:update', id, token);
      // Не объявляем выход сразу: Socket.IO переподключения создают новый сокет,
      // и игрок успевает вернуться. Даём грейс-период и отменяем при повторном входе.
      const key = `${room.code}:${ctx.playerId}`;
      const previous = pendingLeaves.get(key);
      if (previous) clearTimeout(previous);
      pendingLeaves.set(
        key,
        setTimeout(() => {
          pendingLeaves.delete(key);
          const r = manager.get(room.code);
          if (!r) return;
          const p = r.players.find((x) => x.id === ctx.playerId);
          if (!p || p.socketId !== null) return;
          p.isConnected = false;
          ctx.notifyPlayers(r);
          systemMessage(r, { code: 'room.left', params: { name: p.name } });
          // Последний игрок ушёл — не ждём debounce, пишем сессию сразу.
          if (r.players.every((x) => !x.isConnected)) void manager.flushRoom(r.code);
          else manager.saveSoon(r);
        }, LEAVE_GRACE_MS)
      );
    });
}
