import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { applyDamage } from './damage';
import { pushSaveMessage } from './messages';
import { tickEffectTriggers, tickEndTurnEffectTriggers } from './effects';
import { removeTokenCompletely } from './tokenRemove';
import { tickZones } from './zones';
import {
  collectConditionSaveRequests,
  collectEffectSaveRequests,
  type TickSaveRequest,
} from '../room/effects';
import { openSaveReactionWindow, rollSaveState, type SaveState } from './saveReactions';

/**
 * Тик активного бойца в начале/конце его хода: состояния (спасброски, раунды)
 * и эффекты (спасброски, раунды, «до конца хода»). Вызывается из combat:*.
 * Все спасброски проходят через общее окно реакций.
 */
export function tickActiveTurn(ctx: ConnCtx, room: Room, mapId: string, phase: 'start' | 'end') {
  const combat = ctx.manager.combatOf(room, mapId);
  const entry = combat?.active && combat.currentIndex >= 0 ? combat.entries[combat.currentIndex] : undefined;
  if (!entry?.tokenId) return;
  const token = ctx.manager.findToken(room, mapId, entry.tokenId);
  if (!token) return;

  const rollRequests = (requests: TickSaveRequest[]): SaveState[] =>
    requests.map((req) => {
      const state = rollSaveState(room, {
        target: token,
        ability: req.ability,
        dc: req.dc,
        opts: req.opts,
        subject: req.subject,
      });
      pushSaveMessage(ctx, room, { subject: req.subject, roll: state.roll, success: state.success });
      return state;
    });

  let conditionsChanged = false;
  const runEffects = (): void => {
    const requests = collectEffectSaveRequests(token, phase);
    const states = rollRequests(requests);
    const finishEffects = (): void => {
      const effects = ctx.manager.tickEffects(
        room,
        token,
        phase,
        states.map((state) => ({ roll: state.roll, success: state.success }))
      );
      // Провал повторного спаса `untilSave.damage` (Immolation): урон картой в чат.
      for (const hit of effects.saveDamage) {
        applyDamage(ctx, {
          target: hit.token,
          mapId,
          amount: hit.roll.total,
          damageType: hit.damageType,
          roll: hit.roll,
          author: hit.name,
          kind: 'damage',
          params: { subject: `${hit.name} · ${hit.token.name}`, damageType: hit.damageType },
        });
      }
      for (const name of effects.removed) {
        ctx.systemMessage(room, { code: 'conditions.effectEnded', params: { name: token.name, effect: name } });
      }
      for (const esc of effects.escalated) {
        ctx.systemMessage(room, {
          code: 'conditions.escalated',
          params: { name: token.name, effect: esc.name, condition: esc.condition },
        });
      }
      // Bestow Curse: провал спаса в начале хода — цель вынуждена уклоняться.
      for (const name of effects.forced) {
        ctx.systemMessage(room, { code: 'conditions.forcedDodge', params: { name: token.name, effect: name } });
      }
      // Banishment: срок вышел, экстрапланетное существо не возвращается — токен удаляется.
      const vanishedIds = new Set(effects.vanished.map((v) => v.token.id));
      for (const gone of effects.vanished) {
        ctx.systemMessage(room, { code: 'automation.banishGone', params: { name: gone.token.name } });
        removeTokenCompletely(ctx, room, gone.mapId, gone.token);
      }
      // Целей у каста не осталось — концентрация кастера снята (якоря/чипы обновились).
      ctx.emitChanged(room, effects.changedTokens);
      ctx.emitChanged(room, effects.pruned.filter((c) => !vanishedIds.has(c.token.id)));
      if (effects.pruned.length) ctx.syncCombat(room, mapId);

      // Активным токеном был изгнанный навсегда — дальше тикать нечего (токена нет).
      if (vanishedIds.has(token.id)) return;

      // Зоны: аура, вход/выход, startOfTurn/endOfTurn.
      tickZones(ctx, room, mapId, token, phase);

      if (conditionsChanged || effects.changed) ctx.emitToken(room, 'token:update', mapId, token);
    };
    if (openSaveReactionWindow(ctx, room, mapId, states, finishEffects, 'save')) return;
    finishEffects();
  };

  const runConditions = (): void => {
    const requests = collectConditionSaveRequests(token, phase);
    const states = rollRequests(requests);
    const finishConditions = (): void => {
      const conditions = ctx.manager.tickConditions(
        room,
        token,
        phase,
        states.map((state) => ({ roll: state.roll, success: state.success }))
      );
      conditionsChanged = conditions.changed;
      for (const removed of conditions.removed) {
        ctx.systemMessage(room, {
          code: 'conditions.ended',
          params: { name: token.name, condition: removed.key, label: removed.name },
        });
      }
      runEffects();
    };
    if (openSaveReactionWindow(ctx, room, mapId, states, finishConditions, 'save')) return;
    finishConditions();
  };

  // Триггеры эффектов (Heroism, смайты) — до спасбросков untilSave: урон, затем спас.
  if (phase === 'start') tickEffectTriggers(ctx, room, mapId, token);
  // Отложенный урон в конце хода носителя (Vitriolic Sphere) — до тика эффектов.
  if (phase === 'end') tickEndTurnEffectTriggers(ctx, room, mapId, token);

  runConditions();
}
