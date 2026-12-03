import {
  abilityMod,
  type AbilityKey,
  type DamageRerollDie,
  type DamageRerollPromptOffer,
  type PromptResponse,
  type Token,
} from 'shared/domain';
import { parseDiceExpression, rerollDamageDice, type DiceRollResult } from 'shared';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { openSorceryPrompt, spendSorceryPoint } from './sorceryPrompt';

/** Кубы самого заклинания (без добавок эффектов, дописанных в конец выражения). */
function spellDice(roll: DiceRollResult, expression: string): DamageRerollDie[] {
  let terms = roll.dice.length;
  try {
    terms = parseDiceExpression(expression).dice.length;
  } catch {
    // Битая кастомная формула — показываем все кубы, лишь бы не ломать каст.
  }
  const dice: DamageRerollDie[] = [];
  for (let term = 0; term < Math.min(terms, roll.dice.length); term++) {
    const die = roll.dice[term]!;
    die.values.forEach((value, index) => {
      dice.push({
        term,
        index,
        sides: die.sides,
        value,
        ...(die.damageType ? { damageType: die.damageType } : {}),
      });
    });
  }
  return dice;
}

/** Проверяет выбранные кубы; возвращает только допустимые и не больше `max`. */
function validPicks(
  response: PromptResponse,
  offer: { dice: DamageRerollDie[]; maxDice: number }
): { term: number; index: number }[] {
  if (response.kind !== 'damageReroll') return [];
  const allowed = new Set(offer.dice.map((die) => `${die.term}:${die.index}`));
  const picks: { term: number; index: number }[] = [];
  const seen = new Set<string>();
  for (const pick of response.dice ?? []) {
    if (picks.length >= offer.maxDice) break;
    const key = `${pick?.term}:${pick?.index}`;
    if (!allowed.has(key) || seen.has(key)) continue;
    seen.add(key);
    picks.push(pick);
  }
  return picks;
}

/**
 * Открывает окно Empowered Spell контролёру кастера и DM. Один вызов на каст:
 * caller выставляет `run.empowered.offered` до вызова. false — окно не нужно.
 */
export function offerEmpoweredDamage(
  ctx: ConnCtx,
  args: {
    room: Room;
    mapId: string;
    caster: Token;
    spellName: string;
    roll: DiceRollResult;
    spellExpression: string;
    abilities: Partial<Record<string, number>> | undefined;
    /** Заклинательная характеристика каста; без неё — Charisma (как раньше). */
    ability?: AbilityKey;
    resume: (roll: DiceRollResult, used: boolean) => void;
  }
): boolean {
  if (!args.spellExpression) return false;
  const dice = spellDice(args.roll, args.spellExpression);
  if (!dice.length) return false;
  const maxDice = Math.max(1, Math.min(dice.length, abilityMod(args.abilities?.[args.ability ?? 'cha'] ?? 10)));
  const offer = { dice, maxDice };

  return openSorceryPrompt(ctx, {
    room: args.room,
    caster: args.caster,
    cost: 1,
    payload: (points): DamageRerollPromptOffer => ({
      kind: 'damageReroll',
      mapId: args.mapId,
      casterId: args.caster.id,
      casterName: args.caster.name,
      spellName: args.spellName,
      dice,
      maxDice,
      cost: 1,
      points,
    }),
    onRespond: (response, controllerId) => {
      const picks = validPicks(response, offer);
      if (!picks.length) {
        args.resume(args.roll, false);
        return;
      }
      if (!spendSorceryPoint(ctx, args.room, controllerId)) {
        args.resume(args.roll, false);
        return;
      }
      args.resume(rerollDamageDice(args.roll, picks), true);
    },
    onTimeout: () => args.resume(args.roll, false),
  });
}
