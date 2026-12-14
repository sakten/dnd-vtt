import type { ActionCost, Token } from 'shared/domain';
import {
  cellNearTargetFeet,
  crossesWalls,
  pointCell,
  wallsWithZones,
} from 'shared/rules';
import { gridOfMap } from 'shared/domain';
import type { ConnCtx } from '../context';
import { executeAutomation } from '../automation';
import { fail } from '../errors';
import { casterStatsFor } from '../spellStats';
import { moveZone, shrinkZone } from '../zones';
import { actionTargets, chooseSlot } from './common';
import type { Scope } from '../guards';

/**
 * Действие зоны (`zone:<zoneId>:<actionId>`): перемещение Moonbeam/Flaming Sphere
 * или удар/эффект зоны (Call Lightning). Доступ — контролёр кастера-источника или DM.
 */
export function useZoneAction(
  ctx: ConnCtx,
  room: Scope['room'],
  mapId: string,
  actionId: string,
  opts: { actor: Token; slot?: ActionCost; origin?: { x: number; y: number }; targetIds?: unknown }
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
  // Действия зоны доступны только самому кастеру-источнику (его контролёру/DM,
  // действующему этим токеном): DM с выбранным боссом не управляет чужими зонами.
  if (opts.actor.id !== caster.id) {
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
