import type { RoomManager } from './rooms';
import { createCtx, type AppServer, type AppSocket, type ConnCtx } from './socket/context';
import { registerAdminHandlers } from './socket/admin';
import { registerRoomHandlers } from './socket/room';
import { registerMapHandlers } from './socket/map';
import { registerDoorHandlers } from './socket/doors';
import { registerChestHandlers } from './socket/chests';
import { registerDrawHandlers } from './socket/draw';
import { registerLibraryHandlers } from './socket/library';
import { registerCombatHandlers } from './socket/combat';
import { registerTokenHandlers } from './socket/token';
import { registerFlightHandlers } from './socket/flight';
import { registerFormHandlers } from './socket/forms';
import { registerChatHandlers } from './socket/chat';
import { registerSheetHandlers } from './socket/sheet';
import { registerItemGiveHandlers } from './socket/itemGive';
import { registerResourceHandlers } from './socket/resources';
import { registerDiceHandlers } from './socket/dice';
import { registerRollAnimHandlers } from './socket/rollAnim';
import { registerActionHandlers } from './socket/actions';
import { registerSpellHandlers } from './socket/spells';
import { registerCustomHandlers } from './socket/custom';
import { registerReactionHandlers } from './socket/reactions';
import { registerPromptHandlers } from './socket/prompts';
import { registerUndoHandlers } from './socket/undo';

/** Все регистраторы поверх готового контекста (используют и socket, и тест-кит). */
export function registerHandlers(ctx: ConnCtx) {
  ctx.socket.on('ping', () => {
    ctx.socket.emit('pong');
  });
  registerAdminHandlers(ctx);
  registerRoomHandlers(ctx);
  registerMapHandlers(ctx);
  registerDoorHandlers(ctx);
  registerChestHandlers(ctx);
  registerDrawHandlers(ctx);
  registerLibraryHandlers(ctx);
  registerCombatHandlers(ctx);
  registerTokenHandlers(ctx);
  registerFlightHandlers(ctx);
  registerFormHandlers(ctx);
  registerChatHandlers(ctx);
  registerSheetHandlers(ctx);
  registerItemGiveHandlers(ctx);
  registerResourceHandlers(ctx);
  registerDiceHandlers(ctx);
  registerRollAnimHandlers(ctx);
  registerActionHandlers(ctx);
  registerSpellHandlers(ctx);
  registerCustomHandlers(ctx);
  registerReactionHandlers(ctx);
  registerPromptHandlers(ctx);
  registerUndoHandlers(ctx);
}

export function registerSocket(io: AppServer, manager: RoomManager) {
  io.on('connection', (socket: AppSocket) => {
    registerHandlers(createCtx(io, socket, manager));
  });
}
