import {
  actionSlotAvailable,
  druidLevelOf,
  effectiveAbilities,
  hasMoonCircle,
  wildShapeFormIssue,
  wildShapeLimit,
  wildShapeTempHp,
} from 'shared/rules';
import { beginShape, shapeGrid, wisdomModOf } from '../room/shape';
import type { ConnCtx } from './context';
import { fail } from './errors';
import { rejectIfIncapacitated, rejectIfReaction, scopedToken } from './guards';
import { endShapeToken, fuseTempHp, shapeEntry, shapeSpotFree, syncShapeCombat } from './shapeLifecycle';

export function registerFormHandlers(ctx: ConnCtx) {
  ctx.on('token:shape', (payload) => {
    const scope = scopedToken(ctx, payload?.mapId, payload?.id);
    if (!scope) return;
    if (rejectIfReaction(ctx)) return;
    const { room, token, character } = scope;
    if (!character || character.playerId !== ctx.playerId) {
      fail(ctx, 'badRequest');
      return;
    }
    if (rejectIfIncapacitated(ctx, token)) return;
    // Повторный Wild Shape меняет форму за новый заряд (XPHB: «until you use Wild Shape again»),
    // из Polymorph в Wild Shape нельзя — форма держится чужой концентрацией.
    if (token.shape?.kind === 'polymorph') {
      fail(ctx, 'shapePolymorph');
      return;
    }
    const sheet = character.sheet;
    if (!sheet) {
      fail(ctx, 'invalidCharacter');
      return;
    }
    const level = druidLevelOf(sheet.classes);
    const moon = hasMoonCircle(sheet.classes);
    const limit = wildShapeLimit(level, moon);
    if (!limit) {
      fail(ctx, 'shapeNoAbility');
      return;
    }
    const formKey = typeof payload?.formKey === 'string' ? payload.formKey : '';
    if (!(sheet.wildShape?.known ?? []).includes(formKey)) {
      fail(ctx, 'shapeNoForm');
      return;
    }
    const entry = shapeEntry(formKey);
    if (!entry || wildShapeFormIssue(entry, limit)) {
      fail(ctx, 'shapeNoForm');
      return;
    }
    const res = room.resources[character.playerId];
    const use = res?.resources.find((r) => r.auto && r.key === 'druid:wildShape');
    if (!use || use.current <= 0) {
      fail(ctx, 'shapeNoUse');
      return;
    }
    const map = ctx.manager.findMap(room, payload.mapId);
    if (!map || !shapeSpotFree(map, token, entry.cells)) {
      fail(ctx, 'shapeNoSpace');
      return;
    }
    // Wild Shape — бонусное действие (XPHB): только в свой ход и при свободном бонусе.
    if (!scope.isDm && !ctx.manager.isActiveToken(room, payload.mapId, token.id)) {
      fail(ctx, 'notYourTurn');
      return;
    }
    const turn = ctx.manager.turnForToken(room, payload.mapId, token);
    if (turn && !actionSlotAvailable(turn, 'bonus')) {
      fail(ctx, 'noActions');
      return;
    }
    use.current -= 1;
    const pool = fuseTempHp(room, token, wildShapeTempHp(level, moon));
    ctx.emitResources(room, character.playerId);
    beginShape(
      token,
      {
        entry,
        kind: 'wildShape',
        tempHp: pool,
        ...(moon ? { wisMod: wisdomModOf(effectiveAbilities(sheet)) } : {}),
      },
      shapeGrid(room, payload.mapId)
    );
    ctx.manager.spendSlot(room, payload.mapId, token, 'bonus');
    syncShapeCombat(ctx, room, payload.mapId, token);
    ctx.emitToken(room, 'token:update', payload.mapId, token);
    ctx.notifyPlayers(room);
  });

  ctx.on('token:revert', (payload) => {
    const scope = scopedToken(ctx, payload?.mapId, payload?.id);
    if (!scope) return;
    if (rejectIfReaction(ctx)) return;
    const { room, mapId, token, isDm } = scope;
    if (!token.shape) return;
    // Polymorph снимается только концентрацией кастера или обнулением пула (XPHB);
    // вручную может отменить ведущий.
    if (token.shape.kind === 'polymorph' && !isDm) {
      fail(ctx, 'shapeNoRevert');
      return;
    }
    // Досрочный выход из Wild Shape — бонусное действие (XPHB), только в свой ход.
    if (!isDm && !ctx.manager.isActiveToken(room, mapId, token.id)) {
      fail(ctx, 'notYourTurn');
      return;
    }
    const turn = ctx.manager.turnForToken(room, mapId, token);
    if (turn && !actionSlotAvailable(turn, 'bonus')) {
      fail(ctx, 'noActions');
      return;
    }
    ctx.manager.spendSlot(room, mapId, token, 'bonus');
    endShapeToken(ctx, room, mapId, token);
    ctx.notifyPlayers(room);
  });
}
