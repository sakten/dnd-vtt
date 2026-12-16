import { type AbilityKey, type EffectInstance, type Token } from 'shared/domain';
import { effectiveAbilities, effectiveCharacterMaxHp, modifiedValue } from 'shared/rules';
import type { Room } from '../roomTypes';
import { tokensOfLibraryItem } from './helpers';

function hasMaxHpModifier(effect: EffectInstance): boolean {
  return effect.modifiers.some((modifier) => modifier.target === 'maxHp');
}

function maxHpBonus(effect: EffectInstance, abilities?: Partial<Record<AbilityKey, number>>): number {
  return modifiedValue(0, [effect], 'maxHp', {}, abilities);
}

/**
 * Уникальные maxHp-эффекты персонажа. Один источник (фит/заклинание) на
 * нескольких токенах персонажа считается один раз; при разных значениях
 * (например, Aid разных кругов) берём больший бонус.
 */
function uniqueMaxHpEffects(tokens: Token[], abilities?: Partial<Record<AbilityKey, number>>): EffectInstance[] {
  const bySource = new Map<string, { effect: EffectInstance; bonus: number }>();
  for (const token of tokens) {
    for (const effect of token.effects) {
      if (!hasMaxHpModifier(effect)) continue;
      const source = effect.sourceKey ?? `effect:${effect.id}`;
      const bonus = maxHpBonus(effect, abilities);
      const previous = bySource.get(source);
      if (!previous || bonus > previous.bonus) bySource.set(source, { effect, bonus });
    }
  }
  return [...bySource.values()].map((entry) => entry.effect);
}

/** Максимум HP персонажа: лист + уникальные maxHp-эффекты со всех его токенов. */
export function characterMaxHp(room: Room, playerId: string): number | undefined {
  const sheet = room.sheets[playerId];
  if (!sheet) return undefined;
  const libraryItemId = room.controllers[playerId];
  const tokens = libraryItemId
    ? tokensOfLibraryItem(room, libraryItemId).map((entry) => entry.token)
    : [];
  const base = effectiveCharacterMaxHp(sheet);
  const abilities = effectiveAbilities(sheet);
  const bonus = modifiedValue(0, uniqueMaxHpEffects(tokens, abilities), 'maxHp', {}, abilities);
  return Math.max(0, base + bonus);
}

export interface MaxHpSyncResult {
  before: number;
  after: number;
  changed: boolean;
}

/**
 * Приводит `res.hp.max` к серверному расчёту. Применение положительного
 * maxHp-эффекта (`heal: true`) добавляет дельту и к текущим HP; снятие —
 * только зажимает текущие HP новым максимумом.
 */
export function syncCharacterMaxHp(
  room: Room,
  playerId: string,
  opts: { heal?: boolean } = {}
): MaxHpSyncResult | undefined {
  const resources = room.resources[playerId];
  const next = characterMaxHp(room, playerId);
  if (!resources || next === undefined) return undefined;
  const before = resources.hp.max;
  if (next === before) return { before, after: before, changed: false };
  resources.hp.max = next;
  if (next > before && opts.heal === true) {
    resources.hp.current = Math.min(next, resources.hp.current + (next - before));
  } else {
    resources.hp.current = Math.min(resources.hp.current, next);
  }
  return { before, after: next, changed: true };
}
