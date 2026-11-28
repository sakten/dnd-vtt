import {
  abilityMod,
  parseDiceExpression,
  rerollDamageDice,
  type DamageRerollDie,
  type DamageRerollPromptOffer,
  type DiceRollResult,
  type PromptResponse,
  type Token,
} from 'shared';
import type { Room } from '../roomTypes';
import { controllerIdOfToken } from '../room/helpers';
import { isDmViewer, type ConnCtx } from './context';
import { fail } from './errors';
import { openPrompt } from './prompts';

const SORCERY_POINTS = 'sorcerer:sorceryPoints';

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

function pointsOf(room: Room, controllerId: string | null): number {
  if (!controllerId) return 0;
  return room.resources[controllerId]?.resources.find((r) => r.key === SORCERY_POINTS)?.current ?? 0;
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
    resume: (roll: DiceRollResult, used: boolean) => void;
  }
): boolean {
  if (!args.spellExpression) return false;
  const controllerId = controllerIdOfToken(args.room, args.caster) ?? null;
  const points = pointsOf(args.room, controllerId);
  if (points < 1) return false;
  const dice = spellDice(args.roll, args.spellExpression);
  if (!dice.length) return false;
  const maxDice = Math.max(1, Math.min(dice.length, abilityMod(args.abilities?.cha ?? 10)));
  const audience = new Set<string>();
  if (controllerId) audience.add(controllerId);
  for (const player of args.room.players) {
    if (isDmViewer(args.room, player.id)) audience.add(player.id);
  }
  if (!audience.size) return false;

  const payload: DamageRerollPromptOffer = {
    kind: 'damageReroll',
    mapId: args.mapId,
    casterId: args.caster.id,
    casterName: args.caster.name,
    spellName: args.spellName,
    dice,
    maxDice,
    cost: 1,
    points,
  };
  return (
    openPrompt(ctx, {
      room: args.room,
      payload,
      active: audience,
      onRespond: (response) => {
        const picks = validPicks(response, payload);
        if (!picks.length) {
          args.resume(args.roll, false);
          return;
        }
        if (!controllerId || !ctx.manager.hasResource(args.room, controllerId, SORCERY_POINTS, 1)) {
          fail(ctx, 'noResource', { key: SORCERY_POINTS, name: 'Метамагия' });
          args.resume(args.roll, false);
          return;
        }
        ctx.manager.spendResource(args.room, controllerId, SORCERY_POINTS, 1);
        ctx.emitResources(args.room, controllerId);
        args.resume(rerollDamageDice(args.roll, picks), true);
      },
      onTimeout: () => args.resume(args.roll, false),
    }) !== null
  );
}
