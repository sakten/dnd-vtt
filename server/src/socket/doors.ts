import {
  abilityMod,
  type SystemText,
  type Token,
  type Wall,
} from 'shared/domain';
import {
  combineRollMode,
  d20Check,
  d20Expr,
  effectiveAbilities,
  effectiveTokenAbilities,
  segmentRectDistance,
  tokenRect,
  withAdvantage,
  withRollParts,
} from 'shared/rules';
import { rollDice, SKILLS, type DiceRollResult } from 'shared';
import { gridSizeOfMap, sheetOfToken } from '../rooms';
import { checkPartsForToken } from '../room/effects';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { fail } from './errors';
import { pushRollMessage } from './messages';
import { maybeRollAnim } from './rollAnim';

/** Дистанция взаимодействия с дверью: 5 фт = сторона клетки. */
const DOOR_REACH_CELLS = 1;

/** Токен дотягивается до двери от края подошвы (в пределах одной клетки). */
export function inDoorReach(
  token: Pick<Token, 'x' | 'y' | 'w' | 'h'>,
  door: Pick<Wall, 'x1' | 'y1' | 'x2' | 'y2'>,
  cellPx: number
): boolean {
  const distance = segmentRectDistance(
    { x: door.x1, y: door.y1 },
    { x: door.x2, y: door.y2 },
    tokenRect(token)
  );
  return distance <= cellPx * DOOR_REACH_CELLS + 1e-6;
}

/** Формула взлома: персонаж — Ловкость рук с листа (владение может быть костью); canInteract — ЛОВ статблока. */
export function pickExpression(room: Room, token: Token): string {
  const { sheet } = sheetOfToken(room, token);
  if (sheet) {
    const skill = SKILLS.find((s) => s.key === 'sleightOfHand');
    const mod = abilityMod(effectiveAbilities(sheet)[skill?.ability ?? 'dex'] ?? 10);
    const level = sheet.skills['sleightOfHand'] ?? 0;
    return d20Check(mod, sheet.proficiencyBonus, level);
  }
  const dex = abilityMod(effectiveTokenAbilities(token, room.customItems)?.dex ?? token.statblock?.abilities?.dex ?? 10);
  return d20Expr(dex);
}

/** Может ли игрок взаимодействовать этой дверью с какого-то из своих токенов. */
function interactionActor(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  tokens: Token[],
  door: Wall,
  cellPx: number
): Token | undefined {
  return tokens.find(
    (t) =>
      (t.isPlayerToken || t.canInteract) && ctx.canControlToken(room, mapId, t) && inDoorReach(t, door, cellPx)
  );
}

function nameOf(room: Room, playerId: string | null): string {
  const player = playerId ? room.players.find((p) => p.id === playerId) : undefined;
  return player?.name ?? 'Ведущий';
}

export function registerDoorHandlers(ctx: ConnCtx) {
  ctx.on('door:update', ({ mapId, wallId, patch }) => {
    const room = ctx.dmRoom();
    if (!room || typeof mapId !== 'string' || typeof wallId !== 'string' || !patch || typeof patch !== 'object') return;
    const map = ctx.manager.findMap(room, mapId);
    const door = map?.walls.find((w) => w.id === wallId && w.kind === 'door');
    if (!map || !door) return;
    if (typeof patch.dmOnly === 'boolean') {
      if (patch.dmOnly) door.dmOnly = true;
      else delete door.dmOnly;
    }
    if (typeof patch.pickDc === 'number' && Number.isFinite(patch.pickDc)) {
      const dc = Math.min(40, Math.max(0, Math.round(patch.pickDc)));
      if (dc > 0) door.pickDc = dc;
      else delete door.pickDc;
    }
    ctx.broadcastAll('walls:update', { mapId, walls: map.walls });
  });

  ctx.on('door:toggle', ({ mapId, wallId, advantage }) => {
    const room = ctx.getRoom();
    if (!room || typeof mapId !== 'string' || typeof wallId !== 'string') return;
    const map = ctx.manager.findMap(room, mapId);
    if (!map) return;
    const door = map.walls.find((w) => w.id === wallId && w.kind === 'door');
    if (!door) return;

    const finish = (message: SystemText) => {
      ctx.systemMessage(room, message);
      // Автору тоже (у дверей нет локальной оптимистики — ждём подтверждения сервера).
      ctx.broadcastAll('walls:update', { mapId, walls: map.walls });
    };

    // DM/тест-режим: всегда, замок не ломается.
    if (ctx.isDm()) {
      door.open = !door.open;
      finish({ code: door.open ? 'doors.opened' : 'doors.closed', params: { name: nameOf(room, ctx.playerId) } });
      return;
    }

    const playerId = ctx.playerId;
    if (!playerId) return;
    const cellPx = gridSizeOfMap(map);
    const actor = interactionActor(ctx, room, mapId, map.tokens, door, cellPx);
    if (!actor) {
      fail(ctx, 'doorOutOfReach');
      return;
    }
    if (door.dmOnly) {
      fail(ctx, 'doorDmOnly');
      return;
    }

    // Открытая дверь закрывается свободно (в том числе в бою).
    if (door.open) {
      door.open = false;
      finish({ code: 'doors.closed', params: { name: actor.name } });
      return;
    }

    const dc = door.pickDc ?? 0;
    if (dc > 0) {
      if (map.combat.active) {
        fail(ctx, 'doorLockedInCombat');
        return;
      }
      // Галка Adv/Dis над ROLL: преимущество/помеха на проверку взлома; плюс модификаторы эффектов.
      const userMode = advantage === 'a' || advantage === 'd' ? advantage : null;
      const parts = checkPartsForToken(room, actor, { ability: 'dex', skill: 'sleightOfHand' });
      const expression = withRollParts(withAdvantage(pickExpression(room, actor), combineRollMode(parts, userMode)), parts);
      const applyPick = (roll: DiceRollResult) => {
        const success = roll.total >= dc;
        // Бросок идёт в чат карточкой (как проверки из roll menu), а не системной строкой.
        pushRollMessage(ctx, room, {
          author: actor.name,
          roll,
          kind: 'check',
          params: {
            subject: 'Взлом двери',
            subjectKey: 'doorPick',
            dc,
            checkOutcome: success ? 'success' : 'fail',
          },
        });
        maybeRollAnim(ctx, roll);
        if (!success) return;
        door.open = true;
        door.pickDc = 0; // взломана: следующим игрокам взламывать не нужно
        ctx.broadcastAll('walls:update', { mapId, walls: map.walls });
      };
      applyPick(rollDice(expression));
      return;
    }

    door.open = true;
    finish({ code: 'doors.opened', params: { name: actor.name } });
  });
}
