import { randomUUID } from 'node:crypto';
import {
  type ErrorPayload,
  type ReactionOption,
  type ReactionTriggerKind,
  type Spell,
  type Token,
} from 'shared/domain';
import {
  absorbTypesOf,
  automationForSpell,
  castableLevels,
  CAT_SPRING_KEY,
  characterLevel,
  COUNTERSPELL,
  d20Expr,
  hostileTokens as hostile,
  isIncapacitated,
  reactionSpellTrigger,
  saveConditionReactionOf,
  shapeAllowsSpellcast,
  wardReactionOf,
} from 'shared/rules';
import { rollDice } from 'shared';
import type { Room } from '../../roomTypes';
import type { ConnCtx } from '../context';
import { findSpell } from '../../spells';
import { controllerIdOfToken, sheetOfToken, withinFeet } from '../../rooms';
import { fail } from '../errors';
import { pushRollMessage } from '../messages';
import { resolveSaveWithReactions } from '../saveReactions';
import { casterStatsFor } from '../spellStats';
import { resolveCatSpring } from '../catSpring';
import { resolveSpellCast, validateSpellCast, type SpellCastInput } from '../spellResolve';
import { openReactionWindow, runAfterPendingReactions, type ReactionOfferInput } from './queue';
import {
  applySpellCastHookReaction,
  collectEnemySpellCastHookReactions,
  hookReactionOption,
} from '../itemHookReactions';
import {
  audienceOf,
  choiceToken,
  featFreeCastKey,
  knownSpellKeys,
  reactionCanSee,
  reactionSlotFree,
  spellPayable,
  type ReactionChoice,
} from '../../room/reactionRules';

/** Применимые к триггеру оплачиваемые варианты-заклинания. */
export function reactionSpellOptions(room: Room, token: Token, trigger: ReactionTriggerKind): ReactionOption[] {
  const { sheet } = sheetOfToken(room, token);
  // В форме зверя реакционные касты недоступны (кроме Beast Spells, друид 18+).
  if (!shapeAllowsSpellcast(token.shape, sheet?.classes)) return [];
  const out: ReactionOption[] = [];
  for (const key of knownSpellKeys(room, token)) {
    if (reactionSpellTrigger(key) !== trigger) continue;
    const spell = findSpell(key, room);
    if (!spell || !spellPayable(room, token, spell.level, key)) continue;
    out.push({ id: `spell:${key}`, name: spell.name, kind: 'spell', spellKey: key });
  }
  return out;
}

/** Бонус к AC от эффектов варианта (Shield +5); 0 — если неизвестно. */
export function acBonusOf(room: Room, option: ReactionOption): number {
  const spell = option.spellKey ? findSpell(option.spellKey, room) : undefined;
  if (!spell) return 0;
  let bonus = 0;
  for (const def of automationForSpell(spell).effects ?? []) {
    for (const mod of def.modifiers) {
      if (mod.target === 'ac' && mod.mode === 'add' && typeof mod.value === 'number') bonus += mod.value;
    }
  }
  return bonus;
}

/**
 * Круг ячейки для реакционного каста: бесплатный заряд фита — базовый круг,
 * иначе низшая доступная ячейка. Без ячейки базового круга реакция уходит
 * в апкаст (Shield 2-м кругом), а не отклоняется молча при списании.
 */
function reactionCastLevel(
  room: Room,
  token: Token,
  cid: string | undefined,
  spell: Spell,
  freeCast: boolean
): number {
  if (freeCast || spell.level === 0) return spell.level;
  const levels = cid
    ? castableLevels(spell, room.resources[cid] ?? null)
    : castableLevels(spell, null, token.statblock?.spellcasting?.slots);
  return levels[0] ?? spell.level;
}

/** Применяет выбранную в окне реакцию (Shield, Absorb Elements, Hellish Rebuke и т.п.). */
export function applyReactionChoice(
  ctx: ConnCtx,
  room: Room,
  choice: ReactionChoice,
  targets: Token[],
  damageType?: string
): void {
  const optionId = choice.optionId;
  if (!optionId?.startsWith('spell:')) return;
  const key = optionId.slice('spell:'.length);
  const spell = findSpell(key, room);
  const token = ctx.manager.findToken(room, choice.mapId, choice.tokenId);
  if (!spell || !token) return;

  const { controllerId: cid, sheet } = sheetOfToken(room, token);
  // Защита от устаревшего окна: в форме зверя реакционный каст запрещён.
  if (!shapeAllowsSpellcast(token.shape, sheet?.classes)) {
    fail(ctx, 'shapeInForm');
    return;
  }
  const stats = casterStatsFor(room, token, key);
  const chargeKey = cid ? featFreeCastKey(room, token, key) : undefined;
  const castLevel = reactionCastLevel(room, token, cid, spell, !!chargeKey);
  const input: SpellCastInput = {
    caster: token,
    mapId: choice.mapId,
    spell,
    castLevel,
    characterLevel: sheet ? characterLevel(sheet.classes) : 1,
    stats,
    targets,
    author: token.name,
  };
  if (validateSpellCast(room, input)) return;

  if (spell.level > 0) {
    if (cid && chargeKey) {
      // Magic Initiate: приоритет бесплатного каста, как в `spell:cast`.
      ctx.manager.spendResource(room, cid, chargeKey, 1);
      ctx.emitResources(room, cid);
      ctx.systemMessage(room, { code: 'spells.featCast', params: { name: token.name, spell: spell.name } });
    } else if (cid) {
      if (!ctx.manager.spendSpellSlot(room, cid, castLevel)) return;
      ctx.emitResources(room, cid);
    } else if (!ctx.manager.spendTokenSpellSlot(room, token, castLevel)) {
      return;
    }
  }
  if (!ctx.manager.spendSlot(room, choice.mapId, token, 'reaction')) return;

  // Absorb Elements: сопротивление типу сработавшего урона до начала следующего
  // хода носителя + заряд: первое попадание оружием на следующем ходу — +1d6 типом.
  const absorb = absorbTypesOf(key);
  if (absorb.length && damageType && absorb.includes(damageType)) {
    const resistanceId = randomUUID();
    ctx.manager.applyEffect(room, token, {
      id: resistanceId,
      name: spell.name,
      sourceKey: key,
      sourceId: token.id,
      duration: { type: 'rounds', rounds: 1 },
      modifiers: [
        { id: `${resistanceId}:r`, target: 'damage', mode: 'resistance', filter: { damageType } },
      ],
    });
    const chargeId = randomUUID();
    ctx.manager.applyEffect(room, token, {
      id: chargeId,
      name: spell.name,
      sourceKey: key,
      sourceId: token.id,
      // Заряд переживает начало следующего хода носителя (rounds:2 — спадёт после
      // него) и сгорает на первом же броске атаки (`consumeOnAttackRoll`).
      duration: { type: 'rounds', rounds: 2 },
      modifiers: [
        {
          id: `${chargeId}:d`,
          target: 'damage',
          mode: 'add',
          value: `1d6${damageType}`,
          filter: { weapon: true, attackType: 'melee' },
        },
      ],
      consumeOnAttackRoll: true,
    });
    ctx.emitToken(room, 'token:update', choice.mapId, token);
    ctx.systemMessage(room, {
      code: 'spells.resistance',
      params: { name: token.name, spell: spell.name, type: damageType },
    });
    ctx.syncCombat(room, choice.mapId);
    return;
  }

  // Реакционные касты (Shield и подобные) тоже могут отменить Counterspell;
  // окно отмены станет дочерним и отыграет до продолжения текущего резолва.
  resolveSpellCastWithReactions(ctx, input);
  ctx.syncCombat(room, choice.mapId);
}

/**
 * Primordial Ward: реакция на урон одного из типов — иммунитет к нему до конца
 * следующего хода, включая спровоцировавший урон; сопротивления гаснут,
 * концентрация держится до окончания иммунитета.
 */
export function applyWardReaction(
  ctx: ConnCtx,
  room: Room,
  choice: ReactionChoice,
  damage: { amount: number; damageType?: string }
): void {
  const token = choiceToken(ctx.manager, room, choice);
  const effect = token?.effects.find((e) => e.id === choice.optionId?.slice('ward:'.length));
  if (!token || !effect || !damage.damageType) return;
  const reaction = wardReactionOf(effect);
  if (!reaction || !reaction.types.includes(damage.damageType)) return;
  if (!ctx.manager.spendSlot(room, choice.mapId, token, 'reaction')) return;
  // «Включая спровоцировавший урон»: уже ушедший в HP урон возвращаем.
  if (damage.amount > 0) ctx.applyHp(room, choice.mapId, token, damage.amount);
  const id = randomUUID();
  ctx.manager.removeEffect(room, token, effect.id);
  ctx.manager.applyEffect(room, token, {
    id,
    name: `${effect.name} (иммунитет)`,
    sourceKey: effect.sourceKey,
    sourceId: effect.sourceId,
    concentration: effect.concentration,
    duration: { type: 'endOfTurn', of: 'target' },
    modifiers: [{ id: `${id}:i`, target: 'damage', mode: 'immunity', value: 0, filter: { damageType: damage.damageType } }],
  });
  ctx.emitToken(room, 'token:update', choice.mapId, token);
  ctx.systemMessage(room, {
    code: 'spells.wardImmunity',
    params: { name: token.name, spell: effect.name, type: damage.damageType },
  });
  ctx.syncCombat(room, choice.mapId);
}

/**
 * Fount of Moonlight: ослепляющая вспышка — реакция носителя на урон от видимого
 * существа в 60 фт: CON-спас против СЛ кастера, при провале слепота до начала
 * следующего хода кастера (`endOfTurn`, `of: 'source'`).
 */
export function applyFountReaction(ctx: ConnCtx, room: Room, choice: ReactionChoice, source: Token): void {
  const token = choiceToken(ctx.manager, room, choice);
  const effect = token?.effects.find((e) => e.id === choice.optionId?.slice('fount:'.length));
  if (!token || !effect) return;
  const reaction = saveConditionReactionOf(effect);
  if (!reaction) return;
  if (!ctx.manager.spendSlot(room, choice.mapId, token, 'reaction')) return;
  const dc = casterStatsFor(room, token, effect.sourceKey ?? 'XPHB:Fount of Moonlight')?.dc ?? 10;
  resolveSaveWithReactions(
    ctx,
    room,
    choice.mapId,
    {
      target: source,
      ability: reaction.ability,
      dc,
      opts: { magical: true },
      author: token.name,
      subject: `${effect.name} · ${source.name}`,
      damageExpected: false,
    },
    (save) => {
      if (!save.success) {
        const id = randomUUID();
        ctx.manager.applyEffect(room, source, {
          id,
          name: effect.name,
          sourceKey: effect.sourceKey,
          sourceId: token.id,
          duration: { type: 'endOfTurn', of: 'source' },
          modifiers: [],
          conditions: [reaction.condition],
        });
        ctx.emitToken(room, 'token:update', choice.mapId, source);
      }
      ctx.syncCombat(room, choice.mapId);
    }
  );
}

const { key: COUNTERSPELL_KEY, level: COUNTERSPELL_LEVEL, rangeFeet: COUNTERSPELL_RANGE_FEET } = COUNTERSPELL;

/** Офферы Counterspell: враги кастера в 60 фт с оплачиваемым заклинанием. */
function counterspellOffers(ctx: ConnCtx, room: Room, input: SpellCastInput): ReactionOfferInput[] {
  const map = ctx.manager.findMap(room, input.mapId);
  if (!map) return [];
  const offers: ReactionOfferInput[] = [];
  for (const reactor of map.tokens) {
    if (reactor.id === input.caster.id) continue;
    if (!hostile(reactor, input.caster)) continue;
    if (isIncapacitated(reactor.conditions)) continue;
    if (!withinFeet(room, reactor, input.caster, COUNTERSPELL_RANGE_FEET)) continue;
    // RAW: Counterspell — по существу, которое видишь.
    if (!reactionCanSee(room, map.id, reactor, input.caster)) continue;
    if (!reactionSlotFree(ctx.manager, room, map.id, reactor)) continue;
    if (!knownSpellKeys(room, reactor).includes(COUNTERSPELL_KEY)) continue;
    if (!spellPayable(room, reactor, COUNTERSPELL_LEVEL, COUNTERSPELL_KEY)) continue;
    offers.push({
      token: reactor,
      audience: audienceOf(ctx.manager, room, map.id, reactor),
      options: [{ id: `spell:${COUNTERSPELL_KEY}`, name: 'Counterspell', kind: 'spell', spellKey: COUNTERSPELL_KEY }],
    });
  }
  return offers;
}

/** Применяет Counterspell реактора; true — каст отменён. */
function applyCounterspell(ctx: ConnCtx, room: Room, choice: ReactionChoice, input: SpellCastInput): boolean {
  const reactor = ctx.manager.findToken(room, choice.mapId, choice.tokenId);
  if (!reactor) return false;
  const cid = controllerIdOfToken(room, reactor);
  const spell = findSpell(COUNTERSPELL_KEY, room);
  // Без ячейки 3 круга Counterspell уходит в апкаст: низшая доступная ячейка
  // усиливает порог отмены, как и положено.
  const castLevel = spell
    ? reactionCastLevel(room, reactor, cid, spell, false)
    : COUNTERSPELL_LEVEL;
  if (cid) {
    if (!ctx.manager.spendSpellSlot(room, cid, castLevel)) return false;
    ctx.emitResources(room, cid);
  } else if (!ctx.manager.spendTokenSpellSlot(room, reactor, castLevel)) {
    return false;
  }
  if (!ctx.manager.spendSlot(room, choice.mapId, reactor, 'reaction')) return false;

  const targetLevel = Math.max(1, input.spell.level);
  let success = castLevel >= targetLevel;
  if (!success) {
    const mod = casterStatsFor(room, reactor, COUNTERSPELL_KEY)?.mod ?? 0;
    const roll = rollDice(d20Expr(mod));
    const dc = 10 + targetLevel;
    success = roll.total >= dc;
    pushRollMessage(ctx, room, {
      author: reactor.name,
      roll,
      kind: 'check',
      params: { subject: `Counterspell: ${input.spell.name} (СЛ ${dc})` },
    });
  }
  ctx.syncCombat(room, choice.mapId);
  return success;
}

/** Каст с окном Counterspell и реакций предметов на каст (до резолва); экономика и проверки — на вызывающем. */
export function resolveSpellCastWithReactions(ctx: ConnCtx, input: SpellCastInput): { error?: ErrorPayload } {
  const room = ctx.getRoom();
  const resolve = () =>
    input.spell.key === CAT_SPRING_KEY ? resolveCatSpring(ctx, input) : resolveSpellCast(ctx, input);
  if (!room) return resolve();
  let countered = false;
  const pendingResponses: (() => void)[] = [];
  const counterspellList = counterspellOffers(ctx, room, input).map((offer) => ({
    ...offer,
    apply: (choice: ReactionChoice): boolean => {
      const currentRoom = ctx.getRoom();
      if (!choice.optionId || !currentRoom) return true;
      if (choice.optionId !== `spell:${COUNTERSPELL_KEY}`) return true;
      if (!applyCounterspell(ctx, currentRoom, choice, input)) return true;
      countered = true;
      ctx.systemMessage(currentRoom, {
        code: 'spells.countered',
        params: { name: input.caster.name, spell: input.spell.name },
      });
      // Отменено — остальным Counterspell не предлагаем.
      return false;
    },
  }));
  const itemList: ReactionOfferInput[] = collectEnemySpellCastHookReactions(
    ctx,
    room,
    input.mapId,
    input.caster
  ).map((source) => ({
    token: source.token,
    audience: source.audience,
    options: source.matches.map(hookReactionOption),
    apply: (choice: ReactionChoice): boolean => {
      const currentRoom = ctx.getRoom();
      if (!choice.optionId || !currentRoom) return true;
      const outcome = applySpellCastHookReaction(ctx, currentRoom, choice, {
        mapId: input.mapId,
        caster: input.caster,
        spellKey: input.spell.key,
        spellName: input.spell.name,
      });
      if (!outcome) return true;
      if (outcome.kind === 'cancelled') {
        countered = true;
        return false;
      }
      if (outcome.kind === 'after') pendingResponses.push(outcome.run);
      return true;
    },
  }));
  const offers = [...counterspellList, ...itemList];
  if (!offers.length) return resolve();
  const opened = openReactionWindow(ctx, room, {
    mapId: input.mapId,
    trigger: 'spellCast',
    sourceName: `${input.caster.name}: накладывает ${input.spell.name}`,
    offers,
    done: () => {
      if (countered) return;
      if (!ctx.getRoom()) return;
      resolve();
      if (pendingResponses.length) {
        const callbacks = pendingResponses.splice(0);
        runAfterPendingReactions(room.code, () => {
          const currentRoom = ctx.getRoom();
          if (!currentRoom) return;
          for (const run of callbacks) run();
          ctx.syncCombat(currentRoom, input.mapId);
        });
      }
    },
  });
  return opened ? {} : resolve();
}
