import { normalizeSheet } from 'shared';
import { addChestStackToInventory, findItemDef, inventoryDelta, takeInventoryItemForGive } from 'shared/rules';
import type { ConnCtx } from './context';
import { fail, type ErrorCode } from './errors';
import { playerScope } from './scope';
import { saveCharacterSheet } from './sheet';

/** Передача предмета из рюкзака другого онлайн-игрока (только с листом персонажа). */
export function registerItemGiveHandlers(ctx: ConnCtx) {
  ctx.on('item:give', (payload, cb) => {
    const reject = (code: ErrorCode) => {
      fail(ctx, code);
      cb?.({ error: { code } });
    };
    const scope = playerScope(ctx);
    if (!scope) {
      reject('noRoom');
      return;
    }
    const { room, playerId: senderId } = scope;
    const toPlayerId = typeof payload?.toPlayerId === 'string' ? payload.toPlayerId : '';
    const itemId = typeof payload?.itemId === 'string' ? payload.itemId : '';
    if (!toPlayerId || !itemId) {
      reject('badRequest');
      return;
    }
    const sender = room.players.find((p) => p.id === senderId);
    const senderSheet = room.sheets[senderId];
    if (!sender || !senderSheet) {
      reject('sheetNotFound');
      return;
    }
    if (toPlayerId === senderId) {
      reject('itemGiveTargetInvalid');
      return;
    }
    const target = room.players.find((p) => p.id === toPlayerId);
    if (!target || target.role === 'dm' || !target.isConnected) {
      reject('itemGiveTargetInvalid');
      return;
    }
    const targetSheet = room.sheets[toPlayerId];
    if (!targetSheet) {
      reject('sheetNotFound');
      return;
    }
    const taken = takeInventoryItemForGive(senderSheet.inventory ?? [], itemId, payload?.qty, room.customItems);
    if (!taken.ok) {
      reject(
        taken.issue === 'notFound'
          ? 'itemNotFound'
          : taken.issue === 'notInBackpack'
            ? 'itemNotInBackpack'
            : 'itemGiveBadQty'
      );
      return;
    }
    const def = findItemDef(taken.key, room.customItems);
    if (!def) {
      reject('itemNotFound');
      return;
    }
    const targetInventory = addChestStackToInventory(
      targetSheet.inventory ?? [],
      { key: def.key, qty: taken.qty },
      def
    );
    if (!targetInventory) {
      reject('itemGiveInventoryFull');
      return;
    }
    const custom = { customItems: room.customItems };
    const senderAfter = normalizeSheet({ ...senderSheet, inventory: taken.inventory }, custom);
    const targetAfter = normalizeSheet({ ...targetSheet, inventory: targetInventory }, custom);
    const senderDelta = inventoryDelta(senderSheet.inventory ?? [], senderAfter.inventory ?? []);
    const targetDelta = inventoryDelta(targetSheet.inventory ?? [], targetAfter.inventory ?? []);
    const changedSender = saveCharacterSheet(ctx, room, senderId, senderAfter);
    const changedTarget = saveCharacterSheet(ctx, room, toPlayerId, targetAfter);
    ctx.socket.emit('sheet:update', { sheet: senderAfter, inventoryDelta: senderDelta });
    ctx.emitTo(room, toPlayerId, 'sheet:update', { sheet: targetAfter, inventoryDelta: targetDelta });
    ctx.emitResources(room, senderId);
    ctx.emitResources(room, toPlayerId);
    ctx.emitChanged(room, changedSender);
    ctx.emitChanged(room, changedTarget);
    ctx.notifyPlayers(room);
    const count = taken.qty > 1 ? ` ×${taken.qty}` : '';
    ctx.systemMessage(room, {
      code: 'items.given',
      params: { from: sender.name, to: target.name, itemKey: def.key, count },
    });
    cb?.({ ok: true });
  });
}
