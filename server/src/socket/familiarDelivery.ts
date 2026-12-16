import type { ErrorPayload, GridSettings, MapInfo, Spell, Token } from 'shared/domain';
import {
  gridDistanceFeet,
  isBanished,
  spellIsSelf,
  tokenVisibleFrom,
  wallsWithZones,
} from 'shared/rules';
import type { Room } from '../roomTypes';
import { canSpendSlot } from '../room/combat';
import { summonSourceIds } from './summons';

const FAMILIAR_SPELL_KEY = 'XPHB:Find Familiar';
export const FAMILIAR_DELIVERY_RANGE_FEET = 100;
export const TOUCH_RANGE_FEET = 5;

/** Заклинание с базовой дистанцией «касание» (не на себя). */
export function isTouchSpell(spell: Spell): boolean {
  return spell.range.distance?.type === 'touch' && !spellIsSelf(spell);
}

/** Фамильяр кастера на карте (Find Familiar, не изгнан). */
export function findCasterFamiliar(room: Room, map: MapInfo | undefined, caster: Token): Token | undefined {
  if (!map) return undefined;
  const sourceIds = summonSourceIds(room, caster);
  return map.tokens.find(
    (t) =>
      !isBanished(t) &&
      t.summon?.spellKey === FAMILIAR_SPELL_KEY &&
      sourceIds.has(t.summon.casterTokenId)
  );
}

/**
 * Доставка заклинания касанием через фамильяра, когда обычная проверка цели
 * от кастера не прошла: целью может быть сам фамильяр или существо в 5 фт от
 * него; фамильяр должен быть в 100 фт от кастера и тратит свою реакцию.
 * undefined — доставка через фамильяра неприменима (ошибка обычной проверки).
 */
export function familiarDeliveryForTarget(
  room: Room,
  map: MapInfo | undefined,
  grid: GridSettings,
  mapId: string,
  caster: Token,
  spell: Spell,
  targets: Token[],
  area: boolean | undefined
): { familiar?: Token; error?: ErrorPayload } | undefined {
  if (area || targets.length !== 1 || !isTouchSpell(spell) || !map) return undefined;
  const target = targets[0]!;
  if (target.id === caster.id) return undefined;
  const familiar = findCasterFamiliar(room, map, caster);
  if (!familiar) return undefined;
  const nearFamiliar =
    target.id === familiar.id || gridDistanceFeet(familiar, target, grid.size) <= TOUCH_RANGE_FEET;
  if (!nearFamiliar) return undefined;
  const walls = wallsWithZones(map.walls, map.zones, grid);
  if (target.id !== familiar.id && !tokenVisibleFrom(familiar, target, walls, grid)) {
    return { error: { code: 'noClearPath' } };
  }
  const casterFeet = gridDistanceFeet(caster, familiar, grid.size);
  if (casterFeet > FAMILIAR_DELIVERY_RANGE_FEET) {
    return { error: { code: 'familiarTooFar', params: { feet: Math.round(casterFeet) } } };
  }
  if (!canSpendSlot(room, mapId, familiar, 'reaction')) {
    return { error: { code: 'reactionSpent' } };
  }
  return { familiar };
}
