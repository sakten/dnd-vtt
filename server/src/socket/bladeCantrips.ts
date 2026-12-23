import { gridOfMap, type AutomationDef, type Token } from 'shared/domain';
import {
  altitudeDiffers,
  distanceWithAltitude,
  gridDistanceFeet,
  gripAdjustedDamage,
  handOf,
  hostileTokens,
  isBanished,
  loadoutOf,
  rightGrip,
  seesInvisible,
  spellWeaponEntry,
  tokenVisibleFrom,
  tokensNearFeet,
  wallsWithZones,
  effectiveAbilities,
  weaponAttackEntry,
  weaponByKey,
  weaponContextOf,
  type SpellStats,
} from 'shared/rules';
import { rollDice } from 'shared';
import type { Room } from '../roomTypes';
import { sheetOfToken } from '../room/helpers';
import type { ConnCtx } from './context';
import { fail } from './errors';
import { applyDamage } from './damage';
import { applyEffectTo } from './effectsApply';
import { resolveWeaponAttackWithReactions } from './reactions/attack';
import { offerSpellfire } from './spellfire';
import type { SpellCastInput } from './spellResolve';

/**
 * Клинок-кантрип (Green-Flame/Booming Blade, True Strike): каст резолвится оружейной
 * атакой правой руки (хват универсального учитывается), райдер — на попадании,
 * вторичная цель выбирается автоматически. True Strike бьёт любым оружием и
 * считает атаку/урон от заклинательной характеристики.
 */
export function runBladeCantrip(ctx: ConnCtx, room: Room, input: SpellCastInput, def: AutomationDef): void {
  const spec = def.weaponAttack;
  const target = input.targets.find((t): t is Token => !!t);
  if (!spec) return;
  // До сюда доходит только валидный каст, но молча выходить нельзя — игрок теряет действие.
  if (!target) {
    fail(ctx, 'spellNoTarget');
    return;
  }
  const sheet = sheetOfToken(room, input.caster).sheet;
  const loadout = loadoutOf({
    attacks: sheet?.attacks,
    hands: sheet?.hands,
    inventory: sheet?.inventory,
    customItems: room.customItems,
    effects: input.caster.effects,
    ...weaponContextOf(sheet),
  });
  const map = ctx.manager.findMap(room, input.mapId);
  const targetFeet = map
    ? distanceWithAltitude(gridDistanceFeet(input.caster, target, gridOfMap(map, room.scene.grid).size), input.caster, target)
    : 0;
  const held = sheet
    ? spec.anyWeapon
      ? spellWeaponEntry(loadout, targetFeet)
      : handOf(loadout, 'right')
    : undefined;
  if (!held || (!spec.anyWeapon && held.rangeType !== 'melee')) {
    fail(ctx, 'noHeldWeapon');
    return;
  }
  if (held.rangeType === 'melee' && altitudeDiffers(input.caster, target)) {
    fail(ctx, 'attackOutOfReach', { feet: Math.round(targetFeet) });
    return;
  }
  if (!held.hit.trim() && !held.damage.trim()) {
    fail(ctx, 'weaponUnusable');
    return;
  }
  const weapon = held.weaponKey ? weaponByKey(held.weaponKey) : undefined;
  const grip = rightGrip(loadout.attacks, loadout.hands, sheet?.inventory, input.caster.effects);
  // Shillelagh уже подменил кость/тип/характеристику в лоадауте: пересборка
  // атаки из каталожного оружия ниже затёрла бы эту подмену.
  const overridden = (input.caster.effects ?? []).some(
    (e) => !!held.weaponKey && !!e.weaponOverride?.weapons.includes(held.weaponKey)
  );
  let base = held;
  if (weapon && sheet && !overridden) {
    base = { ...held, damage: gripAdjustedDamage(held.damage, weapon, grip) };
    // True Strike: формулы листа — литералы (`d20+5`, `1d8+3`), поэтому атака/урон
    // пересобираются из оружия с заклинательной характеристикой вместо Силы/Ловкости.
    if (spec.spellAbility && input.stats) {
      const score = 10 + 2 * Math.round(input.stats.mod);
      base = {
        ...weaponAttackEntry(
          weapon,
          { ...weaponContextOf(sheet), abilities: { ...effectiveAbilities(sheet), str: score, dex: score } },
          { grip }
        ),
        name: held.name,
        ...(held.id ? { id: held.id } : {}),
        // Дистанции — из листа: досягаемость/выстрел настраиваются в карточке.
        rangeType: held.rangeType,
        rangeNormal: held.rangeNormal,
        rangeLong: held.rangeLong,
      };
    }
  }
  // True Strike: базовый урон — излучением (вариант) или обычным типом оружия.
  const attack = spec.spellAbility && input.variant === 'radiant' ? { ...base, damageType: 'radiant' } : base;
  resolveWeaponAttackWithReactions(ctx, {
    attacker: input.caster,
    attackerMapId: input.mapId,
    target,
    targetMapId: input.mapId,
    attack,
    prefix: input.caster.name,
    advantage: input.advantage,
    author: input.author,
    ...(spec.riderDice ? { riderDice: spec.riderDice } : {}),
    ...(spec.spellAbility && input.stats ? { attackAbility: input.stats.ability } : {}),
    afterHit: () => {
      if (spec.secondary) applySecondary(ctx, room, input, target, spec.secondary, input.stats);
      if (spec.hitEffect) applyHitEffect(ctx, room, input, target, spec.hitEffect);
    },
  }, {
    beforeDamage: (resume) =>
      offerSpellfire({
        ctx,
        room,
        mapId: input.mapId,
        caster: input.caster,
        def,
        variant: input.variant,
        onResolve: (dice) => resume(dice ?? undefined),
      }),
  });
}

/** Эффект на цель при попадании (Booming Blade): носится до начала вашего след. хода. */
function applyHitEffect(
  ctx: ConnCtx,
  room: Room,
  input: SpellCastInput,
  target: Token,
  effectDef: NonNullable<AutomationDef['weaponAttack']>['hitEffect']
): void {
  if (!effectDef) return;
  applyEffectTo(ctx, room, {
    sourceKey: input.spell.key,
    sourceId: input.caster.id,
    mapId: input.mapId,
    effectDef,
    target,
  });
}

/** Вторичный урон: мод заклинательной + кости уровня, ближайший враждебный в радиусе. */
function applySecondary(
  ctx: ConnCtx,
  room: Room,
  input: SpellCastInput,
  primary: Token,
  spec: NonNullable<AutomationDef['weaponAttack']>['secondary'],
  stats: SpellStats | null
): void {
  if (!spec) return;
  const map = ctx.manager.findMap(room, input.mapId);
  if (!map) return;
  const grid = gridOfMap(map, room.scene.grid);
  const seesHidden = seesInvisible(input.caster.effects);
  const victim = tokensNearFeet(map.tokens, primary, spec.rangeFeet, grid.size).find(
    (t) =>
      t.id !== primary.id &&
      !isBanished(t) &&
      hostileTokens(input.caster, t) &&
      tokenVisibleFrom(input.caster, t, wallsWithZones(map.walls, map.zones, grid), grid) &&
      (seesHidden || !t.conditions.some((c) => c.key === 'invisible'))
  );
  if (!victim) return;
  const mod = stats ? Math.round(stats.mod) : 0;
  const expr = [mod > 0 ? String(mod) : '', spec.dice ?? ''].filter(Boolean).join('+');
  if (!expr) return;
  const roll = rollDice(expr);
  applyDamage(ctx, {
    target: victim,
    mapId: input.mapId,
    amount: roll.total,
    damageType: spec.damageType,
    parts: roll.damageParts,
    roll,
    author: input.author,
    params: { subject: `${input.spell.name} · ${victim.name}`, damageType: spec.damageType },
    onResolved: (result) => {
      if (result.applied && result.amount > 0) {
        ctx.systemMessage(room, {
          code: 'automation.greenFlame',
          params: {
            name: input.caster.name,
            target: victim.name,
            amount: result.amount,
            type: spec.damageType,
          },
        });
      }
    },
  });
}
