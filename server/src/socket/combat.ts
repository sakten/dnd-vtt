import { isRecord } from 'shared';
import type { ConnCtx } from './context';
import { tickActiveTurn } from './conditions';
import { rejectIfReaction } from './guards';
import { isReactionPending, triggerOpportunityAttacks } from './reactions';
import { finishMovementTurn } from './moveTurns';
import { handleMovementZones } from './zones';

export function registerCombatHandlers(ctx: ConnCtx) {
  const { manager, dmRoom, syncCombat, getRoom, isDm } = ctx;

  const blocked = () => rejectIfReaction(ctx, true);

    ctx.on('combat:start', ({ mapId }) => {
      const room = dmRoom();
      if (blocked()) return;
      if (!room || typeof mapId !== 'string') return;
      manager.startCombat(room, mapId);
      tickActiveTurn(ctx, room, mapId, 'start');
      syncCombat(room, mapId);
    });

    ctx.on('combat:end', ({ mapId }) => {
      const room = dmRoom();
      if (blocked()) return;
      if (!room || typeof mapId !== 'string') return;
      manager.endCombat(room, mapId);
      syncCombat(room, mapId);
    });

    ctx.on('combat:clear', ({ mapId }) => {
      const room = dmRoom();
      if (blocked()) return;
      if (!room || typeof mapId !== 'string') return;
      manager.clearCombat(room, mapId);
      syncCombat(room, mapId);
    });

    ctx.on('combat:add', ({ mapId, tokenId }) => {
      const room = dmRoom();
      if (blocked()) return;
      if (!room || typeof mapId !== 'string' || typeof tokenId !== 'string') return;
      if (manager.addCombatToken(room, mapId, tokenId)) syncCombat(room, mapId);
    });

    ctx.on('combat:addMap', ({ mapId }) => {
      const room = dmRoom();
      if (blocked()) return;
      if (!room || typeof mapId !== 'string') return;
      manager.addMapTokensToCombat(room, mapId);
      syncCombat(room, mapId);
    });

    ctx.on('combat:remove', ({ mapId, id }) => {
      const room = dmRoom();
      if (blocked()) return;
      if (!room || typeof mapId !== 'string' || typeof id !== 'string') return;
      manager.removeCombatant(room, mapId, id);
      syncCombat(room, mapId);
    });

    ctx.on('combat:entryUpdate', ({ mapId, id, patch }) => {
      const room = dmRoom();
      if (blocked()) return;
      if (!room || typeof mapId !== 'string' || typeof id !== 'string' || !isRecord(patch)) return;
      manager.updateCombatant(room, mapId, id, patch);
      syncCombat(room, mapId);
    });

    ctx.on('combat:move', ({ mapId, id, toIndex }) => {
      const room = dmRoom();
      if (blocked()) return;
      if (!room || typeof mapId !== 'string' || typeof id !== 'string' || typeof toIndex !== 'number') return;
      manager.moveCombatant(room, mapId, id, toIndex);
      syncCombat(room, mapId);
    });

    ctx.on('combat:roll', (payload) => {
      const room = dmRoom();
      if (blocked()) return;
      if (!room || typeof payload?.mapId !== 'string') return;
      const id = typeof payload.id === 'string' ? payload.id : undefined;
      manager.rollCombat(room, payload.mapId, id);
      syncCombat(room, payload.mapId);
    });

    ctx.on('combat:endTurn', ({ mapId, turnSeq }) => {
      const room = getRoom();
      if (blocked()) return;
      if (!room || typeof mapId !== 'string') return;
      const combat = manager.combatOf(room, mapId);
      if (!combat?.active || combat.currentIndex < 0) return;
      // Двойной клик присылает тот же turnSeq: второй вызов уже не про этот ход.
      if (turnSeq !== undefined && turnSeq !== (combat.turnSeq ?? 0)) return;
      const active = combat.entries[combat.currentIndex];
      if (!isDm()) {
        if (!ctx.playerId || !active?.tokenId) return;
        const token = manager.findToken(room, mapId, active.tokenId);
        if (!token || !manager.playerControlsToken(room, mapId, ctx.playerId, token)) return;
      }
      // Ход «только движение» (Мантия вдохновения): без тиков эффектов и смены раунда.
      if (active && combat.turns[active.id]?.movementOnly) {
        finishMovementTurn(ctx, room, mapId);
        syncCombat(room, mapId);
        return;
      }
      tickActiveTurn(ctx, room, mapId, 'end');
      const skippedLegendary = manager.endTurn(room, mapId);
      if (skippedLegendary.length) {
        ctx.systemMessage(room, { code: 'combat.legendaryExhausted', params: { name: skippedLegendary[0]! } });
      }
      tickActiveTurn(ctx, room, mapId, 'start');
      syncCombat(room, mapId);
    });

    ctx.on('combat:setTurn', ({ mapId, id, index }) => {
      const room = dmRoom();
      if (blocked()) return;
      if (!room || typeof mapId !== 'string') return;
      manager.setTurn(room, mapId, {
        id: typeof id === 'string' ? id : undefined,
        index: typeof index === 'number' ? index : undefined,
      });
      tickActiveTurn(ctx, room, mapId, 'start');
      syncCombat(room, mapId);
    });

    ctx.on('combat:setMovement', ({ mapId, tokenId, used, diagonals, path }) => {
      const room = getRoom();
      if (!room || typeof mapId !== 'string' || typeof tokenId !== 'string' || typeof used !== 'number') return;
      if (!isDm()) {
        if (!ctx.playerId) return;
        const combat = manager.combatOf(room, mapId);
        const active = combat && combat.currentIndex >= 0 ? combat.entries[combat.currentIndex] : undefined;
        if (!active || active.tokenId !== tokenId) return;
        const token = manager.findToken(room, mapId, tokenId);
        if (!token || !manager.playerControlsToken(room, mapId, ctx.playerId, token)) return;
      }
      manager.setMovement(room, mapId, tokenId, used, typeof diagonals === 'number' ? diagonals : undefined);
      syncCombat(room, mapId);
      handleMovementZones(ctx, room, mapId);

      // Атаки по возможности: активный токен в бою, вне окна реакций.
      const combat = manager.combatOf(room, mapId);
      if (!combat?.active || combat.currentIndex < 0 || isReactionPending(room.code)) return;
      if (combat.entries[combat.currentIndex]?.tokenId !== tokenId) return;
      const mover = manager.findToken(room, mapId, tokenId);
      if (!mover) return;
      const points = (Array.isArray(path) ? path : [])
        .filter((p): p is { x: number; y: number } => !!p && Number.isFinite(p.x) && Number.isFinite(p.y))
        .slice(0, 400);
      triggerOpportunityAttacks(ctx, room, mapId, mover, points);
    });

}
