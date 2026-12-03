import type { EffectInstance, Token, ZoneInstance } from 'shared/domain';
import { findSpell } from '../spells';
import type { Room } from '../roomTypes';

/** Эффекты на токене, которые может снять Dispel Magic. */
export function dispellableEffects(room: Room, token: Token): EffectInstance[] {
  return token.effects.filter((e) => !!e.sourceKey && !e.hidden && !!findSpell(e.sourceKey, room));
}

/** Уровень заклинания-источника эффекта (undefined — не заклинание). */
export function effectSpellLevel(room: Room, effect: EffectInstance): number | undefined {
  return effect.sourceKey ? findSpell(effect.sourceKey, room)?.level : undefined;
}

/** Уровень заклинания-источника зоны (undefined — не заклинание). */
export function zoneSpellLevel(room: Room, zone: ZoneInstance): number | undefined {
  return zone.sourceKey ? findSpell(zone.sourceKey, room)?.level : undefined;
}
