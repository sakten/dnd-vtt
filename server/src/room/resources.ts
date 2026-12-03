import type { Token } from 'shared/domain';
import type { Room } from '../roomTypes';
import { tokensOfLibraryItem } from './helpers';
import { shapeStatblock } from './shape';

/** Зависимости домена ресурсов: сохранение комнаты. */
export interface ResourceDeps {
  saveSoon(room: Room): void;
}

/** Списывает ресурс игрока; false — если ресурса нет или не хватает. */
export function spendResource(m: ResourceDeps, room: Room, playerId: string, key: string, amount = 1): boolean {
  const item = room.resources[playerId]?.resources.find((r) => r.key === key);
  if (!item || item.current < amount) return false;
  item.current -= amount;
  m.saveSoon(room);
  return true;
}

/** Списывает ячейку заклинания круга (обычную, иначе pact). null — нет ячейки. */
export function spendSpellSlot(m: ResourceDeps, room: Room, playerId: string, level: number): 'slot' | 'pact' | null {
  const res = room.resources[playerId];
  if (!res || level < 1) return null;
  const slot = res.spellSlots.find((s) => s.level === level && s.current > 0);
  if (slot) {
    slot.current -= 1;
    m.saveSoon(room);
    return 'slot';
  }
  if (res.pact.level === level && res.pact.current > 0) {
    res.pact.current -= 1;
    m.saveSoon(room);
    return 'pact';
  }
  return null;
}

/** Возвращает одну потраченную обычную ячейку круга (Flex Caster: Downcast). */
export function regainSpellSlot(m: ResourceDeps, room: Room, playerId: string, level: number): boolean {
  const res = room.resources[playerId];
  if (!res || level < 1) return false;
  const slot = res.spellSlots.find((s) => s.level === level && s.current < s.max);
  if (!slot) return false;
  slot.current += 1;
  m.saveSoon(room);
  return true;
}

/** Списывает ячейку заклинания монстра из статблока; без настроенных ячеек — без учёта. */
export function spendTokenSpellSlot(m: ResourceDeps, room: Room, token: Token, level: number): boolean {
  const sc = shapeStatblock(token)?.spellcasting;
  if (!sc) return false;
  if (!sc.slots?.length) return true;
  const slot = sc.slots.find((s) => s.level === level && s.current > 0);
  if (!slot) return false;
  slot.current -= 1;
  m.saveSoon(room);
  return true;
}

/**
 * Токены персонажа игрока на всех картах. Статы не копируются: их резолвит
 * `actorStats` при отправке, так что зеркала в токене не нужны.
 */
export function characterTokens(room: Room, playerId: string): { mapId: string; token: Token }[] {
  const libId = room.controllers[playerId];
  return libId ? tokensOfLibraryItem(room, libId) : [];
}
