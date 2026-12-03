import { type AutomationDef, type Token } from 'shared/domain';
import { automationDamageTypes, damageTypeHooksFor } from 'shared/rules';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { sheetOfToken } from '../room/helpers';
import { markUsedThisTurn, usedThisTurn } from './turnMarks';
import { openReactionWindow } from './reactions/queue';
import { audienceOf, type ReactionChoice } from '../room/reactionRules';

/** Ключ метки «Fueled Spellfire уже использован в этом ходу». */
const SPELLFIRE_MARK = 'feat:FRHoF:spellfireAdept';

/** Хук Spellfire Adept: Fueled Spellfire — выбор 1–2 костей хитов. */
export const SPELLFIRE_FEAT = 'FRHoF:spellfireAdept';

/** Сколько костей хитов можно потратить под этот каст; null — окно не нужно. */
export function spellfireOptions(
  room: Room,
  mapId: string,
  token: Token,
  def: AutomationDef,
  variant?: string
): number[] | null {
  const { controllerId, sheet } = sheetOfToken(room, token);
  if (!controllerId || !sheet) return null;
  const damageTypes = automationDamageTypes(def);
  if (variant === 'radiant') damageTypes.push('radiant');
  for (const effect of token.effects) {
    if (effect.extraDamageDealt?.damageType) damageTypes.push(effect.extraDamageDealt.damageType);
  }
  if (!damageTypeHooksFor(sheet.choices, damageTypes).some((h) => h.key === SPELLFIRE_FEAT)) {
    return null;
  }
  // Бонус добавляется к одному броску урона; составные/многолучевые пока не трогаем.
  const singleRoll =
    typeof def.damage?.dice === 'string' ||
    typeof def.weaponAttack?.riderDice === 'string' ||
    (!!def.weaponAttack && variant === 'radiant');
  if (!singleRoll) return null;
  if (usedThisTurn(room, mapId, SPELLFIRE_MARK)) return null;
  const available = (room.resources[controllerId]?.hitDice ?? []).reduce(
    (sum, die) => sum + Math.max(0, die.current),
    0
  );
  if (available <= 0) return null;
  return available >= 2 ? [1, 2] : [1];
}

/**
 * Тратит кости хитов (от больших к меньшим) и возвращает выражение для добавления
 * к броску урона (`1d8radiant + 1d6radiant`). null — не удалось.
 */
export function takeSpellfireDice(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  token: Token,
  count: number
): string | null {
  const { controllerId, sheet } = sheetOfToken(room, token);
  if (!controllerId || !sheet) return null;
  if (!damageTypeHooksFor(sheet.choices, ['radiant']).some((h) => h.key === SPELLFIRE_FEAT)) return null;
  if (usedThisTurn(room, mapId, SPELLFIRE_MARK)) return null;
  const res = room.resources[controllerId];
  if (!res) return null;
  const counts = new Map<number, number>();
  let picked = 0;
  for (const die of [...res.hitDice].sort((a, b) => b.die - a.die)) {
    while (picked < count && die.current > 0) {
      die.current -= 1;
      picked += 1;
      counts.set(die.die, (counts.get(die.die) ?? 0) + 1);
    }
    if (picked >= count) break;
  }
  if (picked < count) {
    // Не хватило костей — возвращаем уже снятые.
    for (const die of res.hitDice) {
      const back = counts.get(die.die) ?? 0;
      if (!back) continue;
      die.current += back;
      counts.delete(die.die);
    }
    return null;
  }
  markUsedThisTurn(ctx, room, mapId, SPELLFIRE_MARK);
  ctx.emitResources(room, controllerId);
  return [...counts.entries()]
    .map(([die, amount]) => `${amount}d${die}radiant`)
    .join(' + ');
}

/**
 * Окно выбора Fueled Spellfire: открывается только когда заклинание уже
 * собирается нанести урон (после попадания/спасброска). `onResolve` получает
 * добавку к выражению урона или null (отказ/таймаут) — ровно один раз.
 */
export function offerSpellfire(args: {
  ctx: ConnCtx;
  room: Room;
  mapId: string;
  caster: Token;
  def: AutomationDef;
  variant?: string;
  onResolve: (diceExpr: string | null) => void;
}): boolean {
  const { ctx, room, mapId, caster, def, variant, onResolve } = args;
  const options = spellfireOptions(room, mapId, caster, def, variant);
  if (!options) return false;
  let chosen: string | null = null;
  let resolved = false;
  const finish = () => {
    if (resolved) return;
    resolved = true;
    onResolve(chosen);
  };
  return openReactionWindow(ctx, room, {
    mapId,
    trigger: 'spellCast',
    sourceName: `${caster.name}: Питаемое пламя`,
    offers: [
      {
        token: caster,
        audience: audienceOf(ctx.manager, room, mapId, caster),
        options: options.map((count) => ({
          id: `spellfire:${count}`,
          name: `Питаемое пламя (${count} к.х.)`,
          kind: 'feature' as const,
        })),
        apply: (choice: ReactionChoice): boolean => {
          if (!choice.optionId) return true;
          const count = Number(choice.optionId.slice('spellfire:'.length));
          if (count === 1 || count === 2) chosen = takeSpellfireDice(ctx, room, mapId, caster, count);
          return false;
        },
      },
    ],
    done: finish,
  });
}
