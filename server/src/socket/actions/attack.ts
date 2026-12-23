import type { ActionDef, AttackEntry, CharacterSheet, Token } from 'shared/domain';
import {
  applyAttackAbilityOverride,
  applyWeaponOverrides,
  consumeSlotTurn,
  effectiveTokenAbilities,
  gridDistanceFeet,
  gripAdjustedDamage,
  handOf,
  loadoutOf,
  masteryAccessible,
  parseZoneTargetId,
  restrictionsFor,
  rightGrip,
  sheetProficiencyExpr,
  slotSpendable,
  weaponAttackEntry,
  weaponByKey,
  weaponContextOf,
  weaponHasProperty,
  weaponMastery,
} from 'shared/rules';
import { gridOfMap } from 'shared/domain';
import type { ConnCtx } from '../context';
import type { Room } from '../../roomTypes';
import { fail } from '../errors';
import { agileParryEligible, applyAgileParry } from '../kensei';
import { resolveWeaponAttackWithReactions } from '../reactions';
import { markShadowBladeThrown, shadowBladeAttackAllowed } from '../shadowBlade';
import { resolveZoneSectionAttack } from '../zoneAttacks';
import { shapeAttacks } from '../../room/shape';
import { unarmedStrikeEntry } from './common';

export interface AttackActionInput {
  room: Room;
  mapId: string;
  token: Token;
  sheet: CharacterSheet | undefined;
  action: ActionDef;
  targetIds?: string[];
  attackIndex?: number;
  advantage?: 'a' | 'd';
  offhand?: boolean;
  cleave?: boolean;
  author: string;
}

export function useAttackAction(ctx: ConnCtx, input: AttackActionInput): void {
  const { room, mapId, token, sheet, action, targetIds, attackIndex, advantage, offhand, cleave, author } = input;
  const { manager, socket, syncCombat } = ctx;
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
    inventory: fromSheet ? fromSheet.inventory : token.inventory,
    customItems: room.customItems,
    effects: token.effects,
    ...(fromSheet
      ? weaponContextOf(fromSheet, token.effects)
      : { abilities: effectiveTokenAbilities(token, room.customItems) ?? {}, classes: [] }),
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
        damage: gripAdjustedDamage(
          entry.damage,
          weapon,
          rightGrip(loadout.attacks, loadout.hands, sheet?.inventory, token.effects)
        ),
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
