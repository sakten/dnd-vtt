import type { AbilityKey, ActionCost, AutomationDef, EffectInstance, Token } from 'shared/domain';
import {
  automationForAction,
  findBaseAction,
  gridDistanceFeet,
  isBanished,
  savedAgainst,
  tokenVisibleFrom,
  wallsWithZones,
} from 'shared/rules';
import { gridOfMap } from 'shared/domain';
import type { ConnCtx } from '../context';
import { executeAutomation } from '../automation';
import { applyEffectTo } from '../effectsApply';
import { fail, type ErrorCode } from '../errors';
import { validateAreaOrigin, validateCreatureTargets } from '../targeting';
import { teleportIssue } from '../../room/teleport';
import { creatureTypeOf } from '../../room/actor';
import { casterStatsFor } from '../spellStats';
import { actionTargets, chooseSlot } from './common';
import type { Scope } from '../guards';

/** Считается ли цель «убитой» для переноса метки: HP ≤ 0 или состояние без сознания/смерти. */
function targetDowned(ctx: ConnCtx, room: Scope['room'], token: Token): boolean {
  if (token.conditions.some((c) => c.key === 'unconscious' || c.key === 'dead')) return true;
  const controllerId = ctx.manager.controllerOfToken(room, token);
  const hp = controllerId ? room.resources[controllerId]?.hp.current : token.hpCurrent;
  return (hp ?? 1) <= 0;
}

/** Перенос метки Hex/Hunter's Mark на новую цель: только после смерти текущей, бонусным действием. */
function retargetMark(
  ctx: ConnCtx,
  room: Scope['room'],
  mapId: string,
  token: Token,
  mark: EffectInstance,
  def: AutomationDef,
  targetIds: unknown,
  slot?: ActionCost
): void {
  const newTargetId = (Array.isArray(targetIds) ? targetIds : []).find((id) => typeof id === 'string');
  const newTarget = typeof newTargetId === 'string' ? ctx.manager.findToken(room, mapId, newTargetId) : undefined;
  if (!newTarget) {
    fail(ctx, 'spellNoTarget');
    return;
  }
  // Изгнанный (Banishment) — не на поле: метку на него не перенести.
  if (isBanished(newTarget)) {
    fail(ctx, 'spellNoTarget');
    return;
  }
  const markedId = mark.modifiers.find((m) => m.filter?.targetId)?.filter?.targetId;
  const marked = markedId ? ctx.manager.findToken(room, mapId, markedId) : undefined;
  if (marked && !targetDowned(ctx, room, marked)) {
    fail(ctx, 'markTargetAlive');
    return;
  }

  const map = ctx.manager.findMap(room, mapId);
  const grid = gridOfMap(map, room.scene.grid);
  const range = def.targeting?.range ?? 90;
  const feet = gridDistanceFeet(token, newTarget, grid.size);
  if (feet > range) {
    fail(ctx, 'outOfRange', { feet: Math.round(feet) });
    return;
  }
  if (map && !tokenVisibleFrom(token, newTarget, wallsWithZones(map.walls, map.zones, grid), grid)) {
    fail(ctx, 'noClearPath');
    return;
  }

  const combat = ctx.manager.combatOf(room, mapId);
  const isActive = !combat?.active || ctx.manager.isActiveToken(room, mapId, token.id);
  if (combat?.active && !isActive && !ctx.isDm()) {
    fail(ctx, 'notYourTurn');
    return;
  }
  const turn = isActive ? ctx.manager.turnForToken(room, mapId, token) : null;
  if (!ctx.manager.spendSlot(room, mapId, token, chooseSlot(turn, ['bonus'], slot))) {
    fail(ctx, 'noActions');
    return;
  }
  ctx.syncCombat(room, mapId);

  // Модификаторы метки (урон) — на новую цель.
  for (const mod of mark.modifiers) {
    if (mod.filter?.targetId) mod.filter = { ...mod.filter, targetId: newTarget.id };
  }
  // Чип метки: снять со старой цели, повесить на новую с тем же выбором характеристики.
  const oldChip = marked?.effects.find(
    (e) => e.mark === true && e.sourceKey === mark.sourceKey && e.sourceId === mark.sourceId
  );
  if (marked && marked.id !== newTarget.id) {
    for (const chip of marked.effects.filter(
      (e) => e.mark === true && e.sourceKey === mark.sourceKey && e.sourceId === mark.sourceId
    )) {
      ctx.manager.removeEffect(room, marked, chip.id);
    }
    ctx.emitToken(room, 'token:update', mapId, marked);
  }
  const chipModifiers = oldChip
    ? oldChip.modifiers.map(({ id: _id, ...mod }) => mod)
    : mark.variant
      ? [{ target: 'check' as const, mode: 'disadvantage' as const, filter: { ability: mark.variant as AbilityKey } }]
      : [];
  applyEffectTo(ctx, room, {
    sourceKey: mark.sourceKey ?? def.key,
    sourceId: mark.sourceId ?? token.id,
    mapId,
    effectDef: {
      name: mark.name,
      duration: { type: 'concentration' },
      concentration: true,
      to: 'targets',
      variant: mark.variant,
      modifiers: chipModifiers,
      mark: true,
    },
    target: newTarget,
  });
  ctx.emitToken(room, 'token:update', mapId, token);
  ctx.systemMessage(room, {
    code: 'automation.markMoved',
    params: { name: token.name, feature: mark.name, target: newTarget.name },
  });
}

/**
 * Действие, выданное эффектом (`spell:<effectId>:<actionId>`): Рывок от
 * Expeditious Retreat, Выдох от Dragon's Breath и подобные. Слот — по стоимости
 * действия эффекта; спасброски/атаки считаются по характеристикам кастера.
 */
export function useGrantedAction(
  ctx: ConnCtx,
  scope: Scope,
  actionId: string,
  opts: {
    advantage?: 'a' | 'd';
    slot?: ActionCost;
    origin?: { x: number; y: number };
    direction?: { x: number; y: number };
    targetIds?: string[];
    /** Telekinesis: точка назначения для выбранной цели. */
    placements?: { targetId: string; x: number; y: number }[];
  }
): void {
  const { room, mapId, token } = scope;
  const rest = actionId.slice('spell:'.length);
  const at = rest.indexOf(':');
  if (at < 0) return;
  const effect = token.effects.find((e) => e.id === rest.slice(0, at));
  const granted = effect?.actions?.find((a) => a.id === rest.slice(at + 1));
  if (!effect || !granted) return;

  const base = granted.baseActionId ? findBaseAction(granted.baseActionId) : undefined;
  const def = base ? automationForAction(base) : granted.def;
  if (!def) return;

  // Shadow Blade: возврат брошенного клинка бонусным действием (флаг в эффекте).
  if (def.utility?.kind === 'recallWeapon') {
    const blade = effect.shadowBlade;
    if (!blade) {
      fail(ctx, 'noWeapon');
      return;
    }
    const combat = ctx.manager.combatOf(room, mapId);
    const isActive = !combat?.active || ctx.manager.isActiveToken(room, mapId, token.id);
    if (combat?.active && !isActive && !ctx.isDm()) {
      fail(ctx, 'notYourTurn');
      return;
    }
    const turn = isActive ? ctx.manager.turnForToken(room, mapId, token) : null;
    if (!ctx.manager.spendSlot(room, mapId, token, chooseSlot(turn, [granted.cost], opts.slot))) {
      fail(ctx, 'noActions');
      return;
    }
    effect.shadowBlade = { ...blade, inHand: true };
    ctx.emitToken(room, 'token:update', mapId, token);
    ctx.syncCombat(room, mapId);
    ctx.systemMessage(room, { code: 'automation.shadowBladeReturn', params: { name: token.name } });
    return;
  }

  // Перенос метки (Hex/Hunter's Mark): своя логика — проверки, слот, обновление filter.targetId.
  if (def.retarget) {
    retargetMark(ctx, room, mapId, token, effect, def, opts.targetIds, opts.slot);
    return;
  }

  const targeting = granted.def?.targeting;
  const area = targeting?.kind === 'area' ? targeting.area : undefined;
  const origin = opts.origin && Number.isFinite(opts.origin.x) && Number.isFinite(opts.origin.y) ? opts.origin : null;
  if (area && !origin) {
    fail(ctx, 'noAreaPoint');
    return;
  }
  if (area && origin) {
    const issue = validateAreaOrigin(room, mapId, token, origin, targeting?.range ?? 0);
    if (issue) {
      fail(ctx, issue.code, issue.params);
      return;
    }
  }
  // Выданный телепорт (Far Step): точка должна быть в пределах/видима/свободна.
  if (def.utility?.kind === 'teleport') {
    if (!origin) {
      fail(ctx, 'noAreaPoint');
      return;
    }
    const issue = teleportIssue(room, mapId, token, origin, def.utility.amount ?? 30);
    if (issue) {
      fail(ctx, issue.code as ErrorCode, issue.params);
      return;
    }
  }

  // СЛ/атака выданного действия считаются по характеристикам кастера-источника
  // (лист с классом заклинания или статблок); без них сейв молча пропускался бы.
  // Ключ для поиска класса — родительское заклинание эффекта: у под-действий
  // (Eyebite: Сон, Holy Weapon: Разряд) своего класса в листе нет.
  const caster = effect.sourceId ? ctx.manager.findToken(room, mapId, effect.sourceId) ?? undefined : undefined;
  const casterStats = caster ? casterStatsFor(room, caster, effect.sourceKey ?? def.key) : null;
  // Фиксированная СЛ от предмета (Potion of Fire Breath: DC 13) не зависит от листа носителя.
  const stats =
    effect.fixedDc !== undefined
      ? {
          ability: casterStats?.ability ?? ('con' as AbilityKey),
          mod: casterStats?.mod ?? 0,
          dc: effect.fixedDc,
          attack: casterStats?.attack ?? 0,
        }
      : casterStats;
  if ((def.save || def.attack) && !stats) {
    fail(ctx, def.save ? 'spellNoDc' : 'spellNoAttack');
    return;
  }

  let targets = actionTargets(ctx, room, mapId, token, {
    area,
    origin,
    direction: opts.direction ?? null,
    targetIds: opts.targetIds,
    selfWhenEmpty: def.targeting?.kind !== 'creature',
  });
  if (targeting?.kind === 'creature') {
    const issue = validateCreatureTargets(room, mapId, token, targets, {
      rangeFeet: targeting.range ?? 5,
      origin: targeting.from === 'origin' ? origin : null,
      melee: def.attack?.rangeType === 'melee',
    });
    if (issue) {
      fail(ctx, issue.code, issue.params);
      return;
    }
  }
  // Eyebite и подобные: спасшиеся против этого каста повторно не выбираются (метка на цели).
  if (caster && def.effects?.some((e) => e.markSaved)) {
    targets = targets.filter((t) => !savedAgainst(t.effects, caster.id, def.key));
    if (!targets.length) {
      fail(ctx, 'targetSaved');
      return;
    }
  }
  // Типы существ для выданного действия (Dispel Evil and Good: изгнание по типам).
  if (def.requiresCreatureTypes?.length) {
    const wrong = targets.some((t) => !def.requiresCreatureTypes!.includes(creatureTypeOf(room, t) ?? ''));
    if (wrong) {
      fail(ctx, 'spellNoTarget');
      return;
    }
  }

  const combat = ctx.manager.combatOf(room, mapId);
  const isActive = !combat?.active || ctx.manager.isActiveToken(room, mapId, token.id);
  if (combat?.active && !isActive && !ctx.isDm()) {
    fail(ctx, 'notYourTurn');
    return;
  }
  const turn = isActive ? ctx.manager.turnForToken(room, mapId, token) : null;
  if (!ctx.manager.spendSlot(room, mapId, token, chooseSlot(turn, [granted.cost], opts.slot))) {
    fail(ctx, 'noActions');
    return;
  }
  ctx.syncCombat(room, mapId);

  const author = room.players.find((p) => p.id === ctx.playerId)?.name ?? '?';
  executeAutomation(ctx, {
    caster: token,
    mapId,
    def: { ...def, name: granted.name },
    targets,
    stats,
    author,
    advantage: opts.advantage,
    origin,
    direction: opts.direction ?? null,
    area: area ?? null,
    ...(opts.placements?.length ? { placements: opts.placements } : {}),
  });
  // Заряды эффекта, выдавшего действие (Magic Stone: бросок тратит камень, hit or miss).
  if (effect.charges && !effect.charges.on) {
    effect.charges.remaining -= 1;
    if (effect.charges.remaining <= 0) {
      ctx.manager.removeEffect(room, token, effect.id);
      ctx.systemMessage(room, { code: 'automation.chargesSpent', params: { name: effect.name } });
    }
    ctx.emitToken(room, 'token:update', mapId, token);
  }
  // Holy Weapon: «Разряд» завершает эффект-носитель (и концентрацию кастера).
  if (granted.endsEffect && effect.concentration && effect.sourceId) {
    ctx.emitChanged(room, ctx.manager.clearConcentration(room, effect.sourceId));
  }
}
