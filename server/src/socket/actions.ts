import {
  actionSlotAvailable,
  actionTargeting,
  altitudeDiffers,
  applyAttackAbilityOverride,
  applyWeaponOverrides,
  automationForAction,
  casterStats,
  cellNearTargetFeet,
  classFeatures,
  combineRollMode,
  consumeSlotTurn,
  crossesWalls,
  distanceWithAltitude,
  featureActionAutomation,
  findBaseAction,
  findUnarmedAttack,
  firstSentence,
  gridDistanceFeet,
  gridOfMap,
  gripAdjustedDamage,
  handOf,
  isBanished,
  LARGE_FORM_END_ACTION,
  LARGE_FORM_END_DEF,
  legendaryOnly,
  loadoutOf,
  masteryAccessible,
  monsterStats,
  parseZoneTargetId,
  pointCell,
  raceActionAutomation,
  raceActionStats,
  raceActions,
  restrictionsFor,
  rightGrip,
  rollDice,
  savedAgainst,
  sheetProficiencyExpr,
  slotSpendable,
  tokenVisibleFrom,
  wallsWithZones,
  unarmedStrikeEntry as computedUnarmedStrike,
  weaponAttackEntry,
  weaponByKey,
  weaponContextOf,
  weaponHasProperty,
  weaponMastery,
  withAdvantage,
  withRollParts,
  type AbilityKey,
  type ActionCost,
  type ActionDef,
  type AreaSpec,
  type AttackEntry,
  type AutomationDef,
  type CharacterSheet,
  type EffectInstance,
  type Token,
  type TurnState,
} from 'shared';
import type { ConnCtx } from './context';
import { areaTokens } from './areaTokens';
import { executeAutomation } from './automation';
import { fail, type ErrorCode } from './errors';
import { applyEffectTo } from './effectsApply';
import { rejectIfIncapacitated, rejectIfReaction, rejectIfSpellsBlocked, scopedToken, type Scope } from './guards';
import { shapeAttacks, shapeStatblock } from '../room/shape';
import { creatureTypeOf } from '../room/actor';
import { checkPartsForToken } from '../room/effects';
import { moveZone, shrinkZone } from './zones';
import { toggleFamiliarSenses } from './summons';
import { agileParryEligible, applyAgileParry } from './kensei';
import { isManeuverAction, rollManualManeuver } from './maneuvers';
import { specialAction } from './specialActions';
import { applyTacticalShift } from './fighter';
import { resolveZoneSectionAttack } from './zoneAttacks';
import { markShadowBladeThrown, shadowBladeAttackAllowed } from './shadowBlade';
import { pushRollMessage, pushSaveMessage } from './messages';
import { resolveSpellCastWithReactions, resolveWeaponAttackWithReactions } from './reactions';
import { maybeRollAnim } from './rollAnim';
import { findSpell } from '../spells';
import { casterStatsFor, spellStatsFor } from './spellStats';
import { collectSpellCast } from './spellTargeting';
import { validateSpellCast } from './spellResolve';
import { teleportIssue } from './teleport';

/** Слот, которым будет оплачено действие: запрошенный, если доступен, иначе первый доступный. */
function chooseSlot(turn: TurnState | null, costs: ActionCost[], requested?: ActionCost): ActionCost {
  const order = requested && costs.includes(requested) ? [requested, ...costs.filter((c) => c !== requested)] : costs;
  if (!turn) return order[0] ?? 'action';
  return order.find((c) => actionSlotAvailable(turn, c)) ?? order[order.length - 1] ?? 'action';
}

/** Действие «Выпутаться»/«Собраться»: проверка или спасбросок снимает эффект (Web, Dance). */
function escapeEffect(
  ctx: ConnCtx,
  scope: Scope,
  effectId: string,
  advantage?: 'a' | 'd'
): void {
  const { room, mapId, token } = scope;
  const effect = token.effects.find((e) => e.id === effectId);
  const escape = effect?.escape;
  if (!effect || !escape) return;

  const combat = ctx.manager.combatOf(room, mapId);
  const isActive = !combat?.active || ctx.manager.isActiveToken(room, mapId, token.id);
  if (combat?.active && !isActive && !ctx.isDm()) {
    fail(ctx, 'notYourTurn');
    return;
  }

  if (!ctx.manager.spendSlot(room, mapId, token, 'action')) {
    fail(ctx, 'noActions');
    return;
  }
  ctx.syncCombat(room, mapId);

  const finish = () => {
    ctx.manager.removeEffect(room, token, effect.id);
    ctx.emitToken(room, 'token:update', mapId, token);
  };

  // Повторный спасбросок действием («Собраться»): спас с владением и истощением.
  if (escape.kind === 'save') {
    const { roll, success } = ctx.manager.rollSave(room, token, escape.ability, escape.dc);
    pushSaveMessage(ctx, room, { author: token.name, subject: escape.label ?? effect.name, roll, success });
    if (!success) return;
    finish();
    ctx.systemMessage(room, {
      code: 'actions.recovered',
      params: { name: token.name, action: escape.label ?? 'Выпутаться', effect: effect.name },
    });
    return;
  }

  const parts = checkPartsForToken(room, token, { ability: escape.ability, skill: escape.skill });
  const userMode = advantage === 'a' || advantage === 'd' ? advantage : null;
  const expression = withRollParts(
    withAdvantage(
      ctx.manager.abilityCheckExprForToken(room, token, escape.ability, escape.skill),
      combineRollMode(parts, userMode)
    ),
    parts
  );
  const roll = rollDice(expression);
  const success = roll.total >= escape.dc;
  pushRollMessage(ctx, room, {
    author: token.name,
    roll,
    kind: 'check',
    params: { subject: escape.label ?? `Выпутаться: ${effect.name}` },
  });
  maybeRollAnim(ctx, roll);
  if (!success) return;
  finish();
  ctx.systemMessage(room, { code: 'actions.escaped', params: { name: token.name, effect: effect.name } });
}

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
 * Цели действия: область от точки, выбранные id или сам носитель.
 * Общий сбор для обычных (`action:use`) и выданных эффектом действий.
 */
function actionTargets(
  ctx: ConnCtx,
  room: Scope['room'],
  mapId: string,
  token: Token,
  opts: {
    area?: AreaSpec;
    origin?: { x: number; y: number } | null;
    direction?: { x: number; y: number } | null;
    targetIds?: unknown;
    selfWhenEmpty?: boolean;
  }
): Token[] {
  const targets: Token[] = [];
  if (opts.area && opts.origin) {
    return areaTokens(ctx, room, mapId, opts.area, opts.origin, {
      direction: opts.direction ?? null,
      excludeId: token.id,
    });
  }
  for (const id of Array.isArray(opts.targetIds) ? opts.targetIds : []) {
    if (typeof id !== 'string') continue;
    const found = ctx.manager.findToken(room, mapId, id);
    if (found) targets.push(found);
  }
  if (!targets.length && opts.selfWhenEmpty) targets.push(token);
  return targets;
}

/**
 * Действие зоны (`zone:<zoneId>:<actionId>`): перемещение Moonbeam/Flaming Sphere
 * или удар/эффект зоны (Call Lightning). Доступ — контролёр кастера-источника или DM.
 */
function useZoneAction(
  ctx: ConnCtx,
  room: Scope['room'],
  mapId: string,
  actionId: string,
  opts: { slot?: ActionCost; origin?: { x: number; y: number }; targetIds?: unknown }
): void {
  const rest = actionId.slice('zone:'.length);
  const at = rest.indexOf(':');
  if (at < 0) return;
  const map = ctx.manager.findMap(room, mapId);
  const zone = (map?.zones ?? []).find((z) => z.id === rest.slice(0, at));
  const granted = zone?.actions?.find((a) => a.id === rest.slice(at + 1));
  if (!zone || !granted) return;
  const def = granted.def;
  if (!def) return;

  const caster = zone.sourceId ? ctx.manager.findToken(room, mapId, zone.sourceId) : null;
  if (!caster) return;
  if (!ctx.isDm() && !ctx.canControlToken(room, mapId, caster)) {
    fail(ctx, 'notYourToken');
    return;
  }

  const moving = def.utility?.kind === 'moveZone';
  const attacking = !!def.attack || !!def.save;
  const fromOrigin = def.targeting?.kind === 'creature' && (def.targeting.from ?? 'caster') === 'origin';
  const grid = gridOfMap(map, room.scene.grid);

  // Бесплатный «Удар силы» (Spiritual Weapon): бьёт из центра зоны, доступен, пока
  // заряжен кастом или «Переносом»; цель — в 5 фт от центра.
  if (attacking && fromOrigin) {
    // «Удар силы» (Spiritual Weapon) — только пока зона заряжена; бонусная молния
    // Storm Sphere ограничена экономикой бонусного действия и заряда не требует.
    const chargedStrike = granted.cost === 'free';
    if (chargedStrike && !zone.readyStrike) {
      fail(ctx, 'strikeNotCharged', { name: zone.name });
      return;
    }
    const stats = casterStatsFor(room, caster, zone.sourceKey);
    if (!stats) {
      fail(ctx, 'spellNoAttack');
      return;
    }
    const targets = actionTargets(ctx, room, mapId, caster, { targetIds: opts.targetIds, selfWhenEmpty: false }).filter(
      (t) => t.id !== caster.id
    );
    if (!targets.length) {
      fail(ctx, 'spellNoTarget');
      return;
    }
    const cell = pointCell(zone.origin, grid);
    for (const target of targets) {
      const distance = cellNearTargetFeet(cell.cx, cell.cy, target, grid);
      if (distance > (def.targeting?.range ?? 5)) {
        fail(ctx, 'outOfRange', { feet: distance });
        return;
      }
    }
    const combat = ctx.manager.combatOf(room, mapId);
    const isActive = !combat?.active || ctx.manager.isActiveToken(room, mapId, caster.id);
    if (combat?.active && !isActive && !ctx.isDm()) {
      fail(ctx, 'notYourTurn');
      return;
    }
    const turn = isActive ? ctx.manager.turnForToken(room, mapId, caster) : null;
    if (!ctx.manager.spendSlot(room, mapId, caster, chooseSlot(turn, [granted.cost], opts.slot))) {
      fail(ctx, 'noActions');
      return;
    }
    zone.readyStrike = chargedStrike ? false : zone.readyStrike;
    ctx.broadcastZones(room, mapId);
    ctx.syncCombat(room, mapId);
    const author = room.players.find((p) => p.id === ctx.playerId)?.name ?? '?';
    const outcome = executeAutomation(ctx, {
      caster,
      mapId,
      def: { ...def, name: granted.name },
      targets,
      stats,
      author,
      origin: zone.origin,
      direction: null,
      area: null,
      zoneId: zone.id,
    });
    // Луч Wall of Light: попадание или промах укорачивают стену на 10 фт (RAW);
    // если атака вообще не состоялась (нет броска), стена не меняется.
    if (granted.shrinkFeet && outcome?.attackRolled) shrinkZone(ctx, room, mapId, zone, granted.shrinkFeet);
    return;
  }

  // Перемещение и прочие зональные действия (Moonbeam, Call Lightning): точка клика.
  const origin =
    opts.origin && Number.isFinite(opts.origin.x) && Number.isFinite(opts.origin.y) ? opts.origin : null;
  if (!origin) {
    fail(ctx, 'noAreaPoint');
    return;
  }
  const requested = actionTargets(ctx, room, mapId, caster, { targetIds: opts.targetIds, selfWhenEmpty: false }).filter(
    (t) => t.id !== caster.id
  );
  const feet = (Math.hypot(origin.x - zone.origin.x, origin.y - zone.origin.y) / grid.size) * 5;
  const limit = moving ? Math.max(0, def.utility?.amount ?? 0) : def.targeting?.range ?? 0;
  if (feet > limit) {
    fail(ctx, 'outOfRange', { feet: Math.round(feet) });
    return;
  }
  if (map && crossesWalls(caster, origin, wallsWithZones(map.walls, map.zones, grid), 'action')) {
    fail(ctx, 'noClearPath');
    return;
  }

  // Удар/эффект зоны требует характеристик кастера — проверяем до списания слота.
  const stats = moving ? null : casterStatsFor(room, caster, zone.sourceKey);
  if (!moving && (def.save || def.attack) && !stats) {
    fail(ctx, def.save ? 'spellNoDc' : 'spellNoAttack');
    return;
  }
  const area = def.targeting?.kind === 'area' ? def.targeting.area : undefined;
  const targets = attacking
    ? requested.length
      ? requested
      : actionTargets(ctx, room, mapId, caster, { area, origin, selfWhenEmpty: !area })
    : [];

  const combat = ctx.manager.combatOf(room, mapId);
  const isActive = !combat?.active || ctx.manager.isActiveToken(room, mapId, caster.id);
  if (combat?.active && !isActive && !ctx.isDm()) {
    fail(ctx, 'notYourTurn');
    return;
  }
  const turn = isActive ? ctx.manager.turnForToken(room, mapId, caster) : null;
  if (!ctx.manager.spendSlot(room, mapId, caster, chooseSlot(turn, [granted.cost], opts.slot))) {
    fail(ctx, 'noActions');
    return;
  }
  ctx.syncCombat(room, mapId);

  if (moving) {
    // Перенос заряжает бесплатный удар силы, если у зоны он есть (Spiritual Weapon).
    const grantsStrike = (zone.actions ?? []).some(
      (a) => a.def?.targeting?.kind === 'creature' && (a.def.targeting.from ?? 'caster') === 'origin'
    );
    if (grantsStrike) zone.readyStrike = true;
    moveZone(ctx, room, mapId, zone, origin);
    if (!attacking) {
      ctx.systemMessage(room, {
        code: 'automation.zoneMoved',
        params: { name: caster.name, feature: zone.name },
      });
      return;
    }
  }
  if (!attacking) return;

  const author = room.players.find((p) => p.id === ctx.playerId)?.name ?? '?';
  executeAutomation(ctx, {
    caster,
    mapId,
    def: { ...def, name: granted.name },
    targets,
    stats,
    author,
    origin: zone.origin,
    direction: null,
    area: area ?? null,
    zoneId: zone.id,
  });
}

/**
 * Действие, выданное эффектом (`spell:<effectId>:<actionId>`): Рывок от
 * Expeditious Retreat, Выдох от Dragon's Breath и подобные. Слот — по стоимости
 * действия эффекта; спасброски/атаки считаются по характеристикам кастера.
 */
function useGrantedAction(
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
  const stats = caster ? casterStatsFor(room, caster, effect.sourceKey ?? def.key) : null;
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

/** Безоружный удар: явная атака из листа переопределяет расчёт, иначе — общие правила. */
function unarmedStrikeEntry(
  ctx: ConnCtx,
  room: Scope['room'],
  token: Token,
  sheet: CharacterSheet | undefined
): AttackEntry {
  const explicit = findUnarmedAttack(sheet?.attacks) ?? findUnarmedAttack(token.attacks);
  const abilities = ctx.manager.abilitiesForToken(room, token) ?? {};
  return computedUnarmedStrike(explicit, {
    abilities,
    classes: sheet?.classes ?? [],
    choices: sheet?.choices,
  });
}

export function registerActionHandlers(ctx: ConnCtx) {
  const { socket, manager, isDm, syncCombat, systemMessage } = ctx;

    ctx.on('action:use', ({ mapId, tokenId, actionId, targetIds, attackIndex, advantage, slot, offhand, cleave, origin, direction, placements, featureAmount, variant }) => {
      if (!ctx.playerId || typeof actionId !== 'string') return;
      if (rejectIfReaction(ctx)) return;
      const scope = scopedToken(ctx, mapId, tokenId);
      if (!scope) return;
      const { room, token, character } = scope;
      if (rejectIfIncapacitated(ctx, token)) return;
      // Изгнанные (Banishment) — не на поле: целью действия быть не могут.
      const requested = Array.isArray(targetIds) ? targetIds.filter((id): id is string => typeof id === 'string') : [];
      if (requested.some((id) => isBanished(manager.findToken(room, mapId, id)))) {
        fail(ctx, 'spellNoTarget');
        return;
      }

      // «Выпутаться» (Web и подобные): действие, проверка характеристики против СЛ эффекта.
      if (actionId.startsWith('escape:')) {
        escapeEffect(ctx, scope, actionId.slice('escape:'.length), advantage);
        return;
      }

      // Find Familiar: бонусное действие «смотреть глазами фамильяра» (до начала своего хода).
      if (actionId === 'familiar:senses') {
        toggleFamiliarSenses(ctx, room, mapId, token);
        return;
      }

      // Действия, выданные эффектами (Expeditious Retreat: Рывок бонусным действием).
      if (actionId.startsWith('spell:')) {
        const parsedPlacements = Array.isArray(placements)
          ? placements
              .filter(
                (p) =>
                  p && typeof p.targetId === 'string' && Number.isFinite(p.x) && Number.isFinite(p.y)
              )
              .slice(0, 5)
          : [];
        useGrantedAction(ctx, scope, actionId, {
          advantage,
          slot,
          origin,
          direction,
          targetIds,
          ...(parsedPlacements.length ? { placements: parsedPlacements } : {}),
        });
        return;
      }

      // Действия зон (перемещение Moonbeam/Flaming Sphere, удар силы Spiritual Weapon).
      if (actionId.startsWith('zone:')) {
        useZoneAction(ctx, room, mapId, actionId, { slot, origin, targetIds: requested });
        return;
      }

      const sheet = character?.sheet;
      const classAction = sheet ? classFeatures(sheet.classes, sheet.choices).find((a) => a.id === actionId) : undefined;
      const raceAction = sheet ? raceActions(sheet.race, sheet.classes).find((a) => a.id === actionId) : undefined;
      const action: ActionDef | undefined =
        shapeStatblock(token)?.actions?.find((a) => a.id === actionId) ??
        findBaseAction(actionId) ??
        classAction ??
        raceAction ??
        (actionId === LARGE_FORM_END_ACTION ? LARGE_FORM_END_DEF : undefined);
      if (!action) return;

      if (action.requiresEffect && !token.effects.some((e) => e.sourceKey === action.requiresEffect)) {
        fail(ctx, 'featureInactive');
        return;
      }

      const combat = manager.combatOf(room, mapId);
      const isActive = !combat?.active || manager.isActiveToken(room, mapId, token.id);
      // В чужой ход игрок может тратить только реакцию; DM — любые действия (как раньше).
      if (combat?.active && !isActive && !isDm() && !action.costs.includes('reaction')) {
        fail(ctx, 'notYourTurn');
        return;
      }

      const activeEntry =
        combat?.active && combat.currentIndex >= 0 ? combat.entries[combat.currentIndex] : undefined;
      const legendarySlot = !!activeEntry?.legendaryOwnerId;
      const legendaryCost = action.legendaryCost ?? 0;
      const ownedLegendary = legendaryOnly(action);
      if (legendarySlot && !ownedLegendary) {
        fail(ctx, 'legendarySlotOnly');
        return;
      }
      if (!legendarySlot && ownedLegendary) {
        fail(ctx, 'legendaryOnly');
        return;
      }
      const ownerTurn = manager.turnStateFor(room, mapId, token);
      if (action.recharge && (ownerTurn?.abilityCooldowns?.[action.id] ?? 0) > 0) {
        fail(ctx, 'recharging', { name: action.name });
        return;
      }

      // Проверки способности до списания действия: точка области и дистанция до целей.
      const abilityTargeting = actionTargeting(action);
      const abilityArea = abilityTargeting?.kind === 'area' ? abilityTargeting.area : undefined;
      const abilityOrigin = origin && Number.isFinite(origin.x) && Number.isFinite(origin.y) ? origin : null;
      // Конус/линия способности всегда исходят от носителя: присланная точка игнорируется.
      const anchoredOrigin =
        abilityArea && (abilityArea.shape === 'cone' || abilityArea.shape === 'line')
          ? { x: token.x, y: token.y }
          : abilityOrigin;
      if (action.ability) {
        const range = abilityTargeting?.range ?? (action.ability.attack?.rangeType === 'melee' ? 5 : 30);
        const map = manager.findMap(room, mapId);
        const grid = gridOfMap(map, room.scene.grid);
        const size = grid.size;
        if (abilityArea) {
          if (!anchoredOrigin) {
            fail(ctx, 'noAreaPoint');
            return;
          }
          const feet = (Math.hypot(anchoredOrigin.x - token.x, anchoredOrigin.y - token.y) / size) * 5;
          if (range > 0 && feet > range) {
            fail(ctx, 'outOfRange', { feet: Math.round(feet) });
            return;
          }
          // Чистый путь до точки области (стена/закрытая дверь блокируют).
          if (map && crossesWalls(token, anchoredOrigin, wallsWithZones(map.walls, map.zones, grid), 'action')) {
            fail(ctx, 'noClearPath');
            return;
          }
        } else if (action.ability.attack) {
          for (const id of Array.isArray(targetIds) ? targetIds : []) {
            if (typeof id !== 'string') continue;
            const found = manager.findToken(room, mapId, id);
            if (!found) continue;
            if (action.ability.attack.rangeType === 'melee' && altitudeDiffers(token, found)) {
              fail(ctx, 'attackOutOfReach', { feet: Math.round(gridDistanceFeet(token, found, size)) });
              return;
            }
            const feet = distanceWithAltitude(gridDistanceFeet(token, found, size), token, found);
            if (range > 0 && feet > range) {
              fail(ctx, 'outOfRange', { feet: Math.round(feet) });
              return;
            }
            if (map && !tokenVisibleFrom(token, found, wallsWithZones(map.walls, map.zones, grid), grid)) {
              fail(ctx, 'noClearPath');
              return;
            }
          }
        }
      }

      const author = room.players.find((p) => p.id === ctx.playerId)?.name ?? '?';

      if (action.id === 'attack' || action.id === 'unarmedStrike') {
        // В форме зверя безоружного удара нет (действуют атаки статблока формы).
        if (action.id === 'unarmedStrike' && token.shape) {
          fail(ctx, 'noWeapon');
          return;
        }
        const index = Math.round(Number(attackIndex));
        // В форме (Wild Shape/Polymorph) оружие и атаки — из статблока зверя, не из листа.
        const fromSheet = sheet && !token.shape ? sheet : undefined;
        const loadout = loadoutOf({
          attacks: fromSheet ? fromSheet.attacks : shapeAttacks(token),
          hands: fromSheet?.hands,
          effects: token.effects,
          ...weaponContextOf(sheet),
        });
        const attacks: AttackEntry[] = loadout.attacks;
        const entry = action.id === 'unarmedStrike' ? unarmedStrikeEntry(ctx, room, token, sheet) : attacks[index];
        if (!entry || (action.id === 'attack' && !Number.isFinite(index))) {
          fail(ctx, 'noWeapon');
          return;
        }
        // Синтетический клинок тени: запись допустима только у живого эффекта с клинком в руке.
        if (!shadowBladeAttackAllowed(token, entry)) {
          fail(ctx, 'noWeapon');
          return;
        }
        const unarmed = action.id === 'unarmedStrike' || entry.kind === 'unarmed';
        // Agile Parry (кэнсэй): безоружный удар частью действия «Атака» с melee-кэнсэй-оружием.
        const agileParry = agileParryEligible(ctx, room, mapId, token, sheet, action.id, offhand);
        const offTurn = manager.turnStateFor(room, mapId, token);
        const offRestrictions = restrictionsFor(token.conditions, token.effects);
        let attackEntry =
          action.id === 'unarmedStrike'
            ? applyAttackAbilityOverride(entry, token.effects, {
                abilities: manager.abilitiesForToken(room, token) ?? {},
                classes: sheet?.classes ?? [],
              })
            : entry;
        let offhandNick = false;
        if (cleave) {
          // Прорубающее: вторая цель в 5 фт от цели последнего попадания и в досягаемости,
          // частью действия «Атака», раз в ход; урон без модификатора.
          const weapon = entry.weaponKey ? weaponByKey(entry.weaponKey) : undefined;
          const chosenId = targetIds?.[0];
          const from = offTurn?.cleaveFrom ? manager.findToken(room, mapId, offTurn.cleaveFrom) : null;
          const chosen = typeof chosenId === 'string' ? manager.findToken(room, mapId, chosenId) : null;
          if (
            !offTurn ||
            offTurn.cleaveUsed ||
            unarmed ||
            !weapon ||
            weapon.rangeType !== 'melee' ||
            weaponMastery(entry, sheet?.classes) !== 'Cleave' ||
            !from ||
            !chosen
          ) {
            fail(ctx, 'actionSpent');
            return;
          }
          const map = manager.findMap(room, mapId);
          const grid = gridOfMap(map, room.scene.grid);
          const betweenFeet = gridDistanceFeet(from, chosen, grid.size);
          const reachFeet = gridDistanceFeet(token, chosen, grid.size);
          if (betweenFeet > 5 || reachFeet > (entry.rangeNormal || 5)) {
            fail(ctx, 'outOfRange', { feet: Math.round(Math.max(betweenFeet, reachFeet)) });
            return;
          }
          const abilities = manager.abilitiesForToken(room, token) ?? {};
          const weaponContext = {
            abilities,
            classes: sheet?.classes ?? [],
            ...(sheet ? { proficiency: sheetProficiencyExpr(sheet) } : {}),
          };
          attackEntry = {
            ...applyAttackAbilityOverride(
              applyWeaponOverrides(
                weaponAttackEntry(weapon, weaponContext, { offhand: true }),
                token.effects,
                weaponContext,
                { offhand: true }
              ),
              token.effects,
              weaponContext,
              { offhand: true }
            ),
            name: entry.name || weapon.name,
          };
        } else if (offhand) {
          // Атака второй рукой (Light): лёгкое оружие, отличное от оружия прошлой атаки;
          // Nick с доступом к мастерствам — частью действия, без бонусного.
          const weapon = entry.weaponKey ? weaponByKey(entry.weaponKey) : undefined;
          if (unarmed || !weapon || !weapon.properties.includes('L')) {
            fail(ctx, 'actionSpent');
            return;
          }
          // Оффхенд бьёт оружием левой руки (S1): индекс должен совпадать с рукой.
          if (sheet) {
            const leftAttack = handOf(loadout, 'left');
            if (!leftAttack || leftAttack.id !== entry.id) {
              fail(ctx, 'actionSpent');
              return;
            }
          }
          offhandNick = weapon.mastery.includes('Nick') && masteryAccessible(sheet?.classes);
          if (offTurn) {
            const last = offTurn.lastWeaponKey ? weaponByKey(offTurn.lastWeaponKey) : undefined;
            if (!last?.properties.includes('L') || offTurn.lastWeaponKey === weapon.key) {
              fail(ctx, 'actionSpent');
              return;
            }
            if (offhandNick ? offTurn.nickUsed : !slotSpendable(offTurn, offRestrictions, 'bonus')) {
              fail(ctx, 'actionSpent');
              return;
            }
          }
          const abilities = manager.abilitiesForToken(room, token) ?? {};
          const weaponContext = {
            abilities,
            classes: sheet?.classes ?? [],
            ...(sheet ? { proficiency: sheetProficiencyExpr(sheet) } : {}),
          };
          attackEntry = {
            ...applyAttackAbilityOverride(
              applyWeaponOverrides(
                weaponAttackEntry(weapon, weaponContext, { offhand: true }),
                token.effects,
                weaponContext,
                { offhand: true }
              ),
              token.effects,
              weaponContext,
              { offhand: true }
            ),
            name: entry.name || weapon.name,
          };
        } else if (!manager.canAttack(room, mapId, token, { unarmed })) {
          fail(ctx, 'actionSpent');
          return;
        } else if (sheet && !unarmed && entry.weaponKey) {
          // Универсальное оружие: кость по хвату (левая свободна — двуручная).
          const weapon = weaponByKey(entry.weaponKey);
          if (weapon?.properties.includes('V') && weapon.versatileDamage) {
            attackEntry = {
              ...entry,
              damage: gripAdjustedDamage(entry.damage, weapon, rightGrip(loadout.attacks, loadout.hands)),
            };
          }
        }

        // Списание обычной атаки (не Cleave/offhand) в момент броска; ошибки до броска ресурс не тратят.
        const spendPlainAttack = () => {
          if (!manager.canAttack(room, mapId, token, { unarmed })) {
            fail(ctx, 'actionSpent');
            return false;
          }
          manager.consumeAttack(room, mapId, token, {
            unarmed,
            loading: weaponHasProperty(attackEntry, 'LD'),
          });
          const turn = manager.turnStateFor(room, mapId, token);
          if (turn) turn.lastWeaponKey = attackEntry.weaponKey;
          syncCombat(room, mapId);
          return true;
        };

        // Тонкая стена-зона (Wall of Ice): атака по секции `zone:<id>#<n>`.
        const zoneRef = typeof targetIds?.[0] === 'string' ? parseZoneTargetId(targetIds[0]) : undefined;
        if (zoneRef) {
          if (cleave || offhand) {
            fail(ctx, 'actionSpent');
            return;
          }
          resolveZoneSectionAttack(ctx, room, {
            attacker: token,
            mapId,
            attack: attackEntry,
            ref: zoneRef,
            author,
            advantage,
            beforeRoll: spendPlainAttack,
          });
          return;
        }

        const targetId = targetIds?.[0];
        const target: Token | null = typeof targetId === 'string' ? manager.findToken(room, mapId, targetId) ?? null : null;
        const result = resolveWeaponAttackWithReactions(
          ctx,
          {
            attacker: token,
            attackerMapId: mapId,
            target,
            targetMapId: target ? mapId : null,
            attack: attackEntry,
            prefix: token.name,
            advantage,
            author,
          },
          {
            // Атака списывается в момент броска; ошибки до броска не тратят ресурс.
            beforeRoll: () => {
              if (cleave) {
                const turn = manager.turnStateFor(room, mapId, token);
                if (turn) {
                  if (turn.cleaveUsed) {
                    fail(ctx, 'actionSpent');
                    return false;
                  }
                  turn.cleaveUsed = true;
                  turn.cleaveFrom = undefined;
                  turn.cleaveWeapon = undefined;
                  turn.lastWeaponKey = attackEntry.weaponKey;
                }
                syncCombat(room, mapId);
                return true;
              }
              if (offhand) {
                const turn = manager.turnStateFor(room, mapId, token);
                if (turn) {
                  if (offhandNick) {
                    if (turn.nickUsed) {
                      fail(ctx, 'actionSpent');
                      return false;
                    }
                    turn.nickUsed = true;
                  } else if (!consumeSlotTurn(turn, restrictionsFor(token.conditions, token.effects), 'bonus')) {
                    fail(ctx, 'actionSpent');
                    return false;
                  }
                  turn.lastWeaponKey = attackEntry.weaponKey;
                }
                syncCombat(room, mapId);
                return true;
              }
              const ok = spendPlainAttack();
              if (ok && agileParry) applyAgileParry(ctx, room, mapId, token);
              return ok;
            },
            // Shadow Blade: метание — клинок исчезает из руки (возврат бонусным действием).
            afterCommit: () => markShadowBladeThrown(ctx, room, mapId, token, attackEntry),
          }
        );
        if (result.error) {
          socket.emit('chat:error', result.error);
          return;
        }
        return;
      }

      if (action.spellKey) {
        if (rejectIfSpellsBlocked(ctx, token)) return;
        const spell = findSpell(action.spellKey, room);
        if (!spell) return;
        const spellResourceAmount = action.resourceKey
          ? Math.max(1, action.resourceAmount ?? 1)
          : 0;
        if (
          spellResourceAmount &&
          !manager.hasResource(room, ctx.playerId, action.resourceKey!, spellResourceAmount)
        ) {
          fail(ctx, 'noResource', { key: action.resourceKey!, name: action.name });
          return;
        }
        const stats = casterStatsFor(room, token, action.spellKey) ?? spellStatsFor(room, token) ?? monsterStats(shapeStatblock(token), undefined);
        const input = collectSpellCast(ctx, {
          mapId,
          caster: token,
          spell,
          castLevel: spell.level,
          characterLevel: 1,
          stats,
          // Классовая способность с self-таргетингом всегда бьёт только себя.
          targetIds: action.targeting?.kind === 'self' ? [token.id] : targetIds,
          advantage,
          origin,
          direction,
          author,
        });
        if (!input) return;
        const invalid = validateSpellCast(room, input);
        if (invalid) {
          socket.emit('chat:error', invalid);
          return;
        }
        if (legendarySlot) {
          if (!manager.spendLegendary(room, mapId, token, legendaryCost)) {
            fail(ctx, 'noLegendary');
            return;
          }
        } else {
          const turn = isActive ? manager.turnForToken(room, mapId, token) : null;
          const offTurnReaction = !!combat?.active && !isActive && action.costs.includes('reaction');
          const chosen: ActionCost = offTurnReaction ? 'reaction' : chooseSlot(turn, action.costs, slot);
          if (!manager.spendSlot(room, mapId, token, chosen)) {
            fail(ctx, offTurnReaction ? 'reactionSpent' : 'noActions');
            return;
          }
          if (legendaryCost && !manager.spendLegendary(room, mapId, token, legendaryCost)) {
            fail(ctx, 'noLegendary');
            return;
          }
        }
        if (spellResourceAmount) {
          manager.spendResource(room, ctx.playerId, action.resourceKey!, spellResourceAmount);
          ctx.emitResources(room, ctx.playerId);
        }
        if (action.recharge) manager.startAbilityCooldown(room, mapId, token, action.id, action.recharge);
        syncCombat(room, mapId);
        const result = resolveSpellCastWithReactions(ctx, input);
        if (result.error) socket.emit('chat:error', result.error);
        return;
      }

      // Прочие действия: спецмеханики валидируем до траты слота/ки, чтобы отказ ничего не стоил.
      const special = specialAction(action.id);
      const specialInput = {
        ctx,
        room,
        mapId,
        token,
        sheet,
        action,
        targetId: requested[0],
        variant,
        featureAmount,
      };
      if (special?.issue) {
        const issue = special.issue(specialInput);
        if (issue) {
          fail(ctx, issue.code, issue.params);
          return;
        }
      }
      // Sharpen the Blade: игрок выбирает 1–3 ки (payload); остальные — фиксированную стоимость.
      const resourceAmount =
        special?.resourceAmount?.(specialInput) ??
        (action.resourceKey ? Math.max(1, action.resourceAmount ?? 1) : 0);
      // Оплата ресурса: основной, иначе запасной (Знай врага — кость превосходства).
      const resourceCost = Math.max(1, resourceAmount);
      const payKey = action.resourceKey
        ? manager.hasResource(room, ctx.playerId, action.resourceKey, resourceCost)
          ? action.resourceKey
          : action.fallbackResourceKey &&
              manager.hasResource(room, ctx.playerId, action.fallbackResourceKey, resourceCost)
            ? action.fallbackResourceKey
            : undefined
        : undefined;
      if (action.resourceKey && !payKey) {
        fail(ctx, 'noResource', { key: action.resourceKey, name: action.name });
        return;
      }

      const turn = isActive ? manager.turnForToken(room, mapId, token) : null;
      const offTurnReaction = !!combat?.active && !isActive && action.costs.includes('reaction');
      if (legendarySlot) {
        if (!manager.spendLegendary(room, mapId, token, legendaryCost)) {
          fail(ctx, 'noLegendary');
          return;
        }
      } else {
        const chosen: ActionCost = offTurnReaction ? 'reaction' : chooseSlot(turn, action.costs, slot);
        if (!manager.spendSlot(room, mapId, token, chosen)) {
          fail(ctx, offTurnReaction ? 'reactionSpent' : 'noActions');
          return;
        }
        if (legendaryCost && !manager.spendLegendary(room, mapId, token, legendaryCost)) {
          fail(ctx, 'noLegendary');
          return;
        }
      }
      syncCombat(room, mapId);
      if (action.recharge) manager.startAbilityCooldown(room, mapId, token, action.id, action.recharge);

      if (payKey && resourceCost) {
        manager.spendResource(room, ctx.playerId, payKey, resourceCost);
        ctx.emitResources(room, ctx.playerId);
      }

      // Спецдействия со своей серверной логикой (обмен, раскрытие защит, кэнсэй).
      if (special?.apply) {
        special.apply(specialInput);
        return;
      }

      // Автоматизированные действия (базовые/классовые) — через общий executor.
      const def =
        automationForAction(action, { classes: sheet?.classes }) ??
        featureActionAutomation(action.id, sheet?.classes, variant) ??
        raceActionAutomation(action.id, sheet?.race, sheet?.classes ?? [], variant);
      if (def) {
        const targets = actionTargets(ctx, room, mapId, token, {
          area: abilityArea,
          origin: anchoredOrigin,
          direction,
          targetIds,
          selfWhenEmpty: def.targeting?.kind === 'self',
        });
        // Классовые черты со спасбросками (Изгнание нежити, Сияние рассвета): СЛ из листа.
        const classKey = actionId.startsWith('class:') ? actionId.slice('class:'.length).split(/[:.]/)[0] : undefined;
        const stats = action.ability
          ? monsterStats(shapeStatblock(token), action.ability)
          : sheet && classKey
            ? casterStats(sheet, classKey)
            : sheet && action.id.startsWith('race:')
              ? raceActionStats(action.id, sheet)
              : null;
      executeAutomation(ctx, {
        caster: token,
        mapId,
        def: { ...def, name: action.name },
        targets,
        stats,
        author,
        advantage,
        origin: anchoredOrigin,
        direction,
        area: abilityArea ?? null,
        manual: { description: action.description ? [action.description] : undefined },
        amount: resourceAmount || undefined,
      });
      if (actionId === 'class:fighter:secondWind') applyTacticalShift(ctx, room, mapId, token, sheet);
        return;
      }

      // Заглушки: Help/Ready/Grapple/Shove/UseObject и черты без механики.
      // Манёвр без автоматизации: кость превосходства бросается в чат, эффект — по описанию.
      if (isManeuverAction(action.id) && sheet) rollManualManeuver(ctx, room, token, sheet, action.name);
      const summary = action.description ? firstSentence(action.description) : '';
      systemMessage(
        room,
        summary
          ? {
              code: 'actions.usedSummary',
              params: { name: token.name, action: action.name, summary },
            }
          : { code: 'actions.used', params: { name: token.name, action: action.name } }
      );
    });
}

