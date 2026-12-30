import {
  applyDamageToParts,
  statNumber,
  type DamagePartAmount,
  type RollLabelParams,
  type Token,
} from 'shared/domain';
import { healBlocked, ignoredResistanceTypes, type ModifierContext } from 'shared/rules';
import { type DiceRollResult } from 'shared';
import { controllerIdOfToken } from '../rooms';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { actorStats } from '../room/actor';
import { afterDamage, beforeDamage, type DamageEvent } from './triggers';
import { markUsedThisTurn, usedThisTurn } from './turnMarks';
import { pushRollMessage } from './messages';
import { checkSummonDeath } from './summons';
import { openReactionWindow } from './reactions/queue';
import {
  applyDamageHookReaction,
  collectDamageHookReactions,
  hookReactionOption,
  type DamageReactionState,
} from './itemHookReactions';

export interface DamageApplication {
  /** Итог после защит и половины. */
  amount: number;
  /** Ушло ли в HP (false — у цели нет учёта HP или урона не осталось). */
  applied: boolean;
  /** Урон ждёт выбора реакции предмета (результат придёт в `onResolved`). */
  pending?: boolean;
}

/** Единственный тип урона из списка; undefined — типов нет или больше одного. */
export function singleDamageType(types: string[] | undefined): string | undefined {
  return types && types.length === 1 ? types[0] : undefined;
}

export interface ApplyDamageInput {
  target: Token | null;
  mapId: string | null;
  /** Урон до защит; для лечения — положительное число. */
  amount: number;
  damageType?: string;
  /** Разбивка составного урона по типам; части без типа наследуют `damageType`. */
  parts?: DamagePartAmount[];
  /** Половина после защит (успешный спасбросок, Невероятное уклонение). */
  halve?: boolean;
  /** Сообщение в чат — только когда переданы roll, author и params. */
  roll?: DiceRollResult;
  author?: string;
  kind?: 'damage' | 'heal';
  params?: RollLabelParams;
  crit?: boolean;
  /** Атакующий (для ответных триггеров цели: Armor of Agathys). */
  attacker?: Token;
  /** Ближняя атака — ответный урон срабатывает. */
  melee?: boolean;
  /** Урон нанесён попаданием атаки — триггеры hitByAttack срабатывают после урона. */
  hitByAttack?: boolean;
  /** Контекст атаки для условных защит (оружие/дальность): «сопротивление ranged-оружию». */
  attack?: ModifierContext;
  /** Урон нельзя уменьшить: защиты, Resistance и перенос Warding Bond пропускаются. */
  unreducible?: boolean;
  /** Типы урона, чьё сопротивление игнорируется (Searing Spellfire). */
  ignoreResistances?: string[];
  /** Внутреннее: не предлагать реакции на этот урон (перенаправленный урон и т.п.). */
  skipItemReactions?: boolean;
  /** Итог применения, в т.ч. после отложенного окна реакций на урон. */
  onResolved?: (result: DamageApplication) => void;
}

/** Есть ли у токена учёт HP: свои max HP или ресурсы персонажа-контролёра. */
export function hasHpTracking(room: Room, token: Token): boolean {
  return statNumber(token.hpMax) > 0 || controllerIdOfToken(room, token) !== undefined;
}

/** Доп. урон фичи «раз в ход» при нанесении урона носителем (Celestial Revelation). */
function extraDamageDealt(
  ctx: ConnCtx,
  room: Room,
  mapId: string | null,
  attacker: Token
): { amount: number; damageType: string } | null {
  for (const effect of attacker.effects) {
    const extra = effect.extraDamageDealt;
    if (!extra) continue;
    const key = `damage:${effect.id}`;
    if (extra.oncePerTurn && usedThisTurn(room, mapId, key)) continue;
    if (extra.oncePerTurn) markUsedThisTurn(ctx, room, mapId, key);
    return { amount: extra.amount, damageType: extra.damageType };
  }
  return null;
}

/**
 * Единая точка урона/лечения: защиты → половина → карточка → триггеры (`damaged`:
 * снижение/бейн до HP, перенос/обрыв после) → HP по гейту учёта. Ручные правки HP
 * мастера (`token:hp`) идут мимо события урона и триггеров не зажигают.
 */
export function applyDamage(ctx: ConnCtx, input: ApplyDamageInput): DamageApplication {
  const room = ctx.getRoom();
  if (!room) return { amount: 0, applied: false };
  const { target, mapId, damageType } = input;
  const kind = input.kind ?? 'damage';

  const ignored = new Set([
    ...(input.ignoreResistances ?? []),
    ...ignoredResistanceTypes(input.attacker?.effects),
  ]);
  const defenses = target
    ? ctx.manager
        .damageDefensesForToken(room, target, input.attack)
        .filter((defense) => !(defense.type === 'resistance' && ignored.has(defense.damageType)))
    : [];
  const groups =
    kind === 'heal' || !input.parts?.length
      ? [{ amount: input.amount, ...(damageType ? { damageType } : {}) }]
      : input.parts.map((part) => ({
          amount: part.amount,
          ...(part.damageType ?? damageType ? { damageType: part.damageType ?? damageType } : {}),
        }));
  const extra =
    kind === 'damage' && input.attacker ? extraDamageDealt(ctx, room, mapId, input.attacker) : null;
  if (extra) groups.push({ amount: extra.amount, damageType: extra.damageType });
  const adjusted = input.unreducible
    ? { amount: groups.reduce((sum, g) => sum + g.amount, 0), note: undefined }
    : applyDamageToParts(groups, defenses);
  const groupTypes = groups.map((g) => g.damageType).filter((t): t is string => !!t);
  const baseAmount = input.halve ? Math.floor(adjusted.amount / 2) : adjusted.amount;

  // Событие урона: фаза `before` (снижение Resistance, Elemental Bane) до применения HP.
  const event: DamageEvent | null = target
    ? {
        target,
        mapId: mapId ?? '',
        attacker: input.attacker,
        melee: input.melee,
        hitByAttack: input.hitByAttack === true,
        unreducible: input.unreducible,
        defenses,
        groups,
        groupTypes,
        amount: Math.max(0, baseAmount),
        note: adjusted.note,
        hpBefore: target.hpCurrent ?? 0,
        tempBefore: actorStats(room, target).hp.temp,
        roll: input.roll,
        author: input.author,
        params: input.params,
        crit: input.crit,
      }
    : null;

  const finish = (result: DamageApplication): DamageApplication => {
    input.onResolved?.(result);
    return result;
  };

  const finalize = (
    currentEvent: DamageEvent | null,
    currentKind: 'damage' | 'heal',
    currentTarget: Token | null,
    currentMapId: string | null
  ): DamageApplication => {
    if (currentKind !== 'heal' && currentEvent) {
      beforeDamage(ctx, room, currentEvent);
    } else if (input.roll && input.author && input.params) {
      pushRollMessage(ctx, room, {
        author: input.author,
        roll: input.roll,
        kind: currentKind,
        params: { ...input.params, damageNote: adjusted.note },
        crit: input.crit,
      });
    }
    const currentAmount = currentEvent ? currentEvent.amount : Math.max(0, baseAmount);
    // Chill Touch: носитель не восстанавливает HP, пока эффект жив.
    if (currentKind === 'heal' && currentTarget && healBlocked(currentTarget.effects)) {
      ctx.systemMessage(room, { code: 'automation.healBlocked', params: { name: currentTarget.name } });
      return finish({ amount: 0, applied: false });
    }
    if (!currentTarget || !currentMapId || currentAmount <= 0 || !hasHpTracking(room, currentTarget)) {
      return finish({ amount: currentAmount, applied: false });
    }
    // Применение HP: hp-level триггеры (wake/Death Ward/repeatSave) зажигаются событием урона.
    ctx.applyHp(room, currentMapId, currentTarget, currentKind === 'heal' ? currentAmount : -currentAmount, {
      crit: input.crit,
      damageEvent: currentKind !== 'heal',
    });
    checkSummonDeath(ctx, room, currentMapId, currentTarget);
    if (currentKind !== 'heal' && currentEvent) {
      afterDamage(ctx, room, currentEvent, (next) => applyDamage(ctx, next));
    }
    return finish({ amount: currentAmount, applied: true });
  };

  // Реакции предметов на урон (хуки damaged / allyDamaged) до применения HP.
  if (
    kind === 'damage' &&
    event &&
    target &&
    mapId &&
    event.amount > 0 &&
    !input.skipItemReactions &&
    !input.unreducible
  ) {
    const attacker = input.attacker ?? null;
    const hpNow = actorStats(room, target).hp;
    const wouldDropToZero = hpNow.current > 0 && event.amount >= hpNow.temp + hpNow.current;
    const sources = collectDamageHookReactions(ctx, room, mapId, target, attacker, event.groupTypes, wouldDropToZero);
    if (sources.length) {
      const state: DamageReactionState = { amount: event.amount };
      const context = {
        target,
        mapId,
        attacker,
        damageTypes: [...event.groupTypes],
        existingDefenses: event.defenses.map((d) => ({ type: d.type, damageType: d.damageType })),
      };
      const opened = openReactionWindow(ctx, room, {
        mapId,
        trigger: 'damage',
        sourceName: attacker?.name,
        offers: sources.map((source) => ({
          token: source.token,
          audience: source.audience,
          options: source.matches.map(hookReactionOption),
          apply: (choice) => {
            const currentRoom = ctx.getRoom();
            if (currentRoom && choice.optionId) {
              applyDamageHookReaction(ctx, currentRoom, choice, state, context);
            }
            return true;
          },
        })),
        done: () => {
          if (!ctx.getRoom()) {
            finish({ amount: 0, applied: false });
            return;
          }
          if (state.takeDamage) {
            const bearer = ctx.manager.findToken(room, state.takeDamage.mapId, state.takeDamage.tokenId);
            if (bearer) {
              applyDamage(ctx, {
                ...input,
                target: bearer,
                mapId: state.takeDamage.mapId,
                skipItemReactions: true,
              });
              return;
            }
          }
          if (state.stayAtOne) {
            const hp = actorStats(room, target).hp;
            if (hp.current > 0) state.amount = Math.min(state.amount, Math.max(0, hp.temp + hp.current - 1));
          }
          event.amount = state.amount;
          finalize(event, kind, target, mapId);
        },
      });
      if (opened) return { amount: 0, applied: false, pending: true };
    }
  }

  return finalize(event, kind, target, mapId);
}
