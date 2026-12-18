import { normalizeSheet, rollDice } from 'shared';
import {
  gridOfMap,
  type ActionCost,
  type AutomationDef,
  type AutomationEffect,
  type CharacterSheet,
  type ConditionKey,
  type InventoryItem,
  type ItemDef,
  type ItemSpellEffectDef,
  type Token,
} from 'shared/domain';
import {
  automationForSpell,
  characterLevel,
  findItemDef,
  gridDistanceFeet,
  hasFreeHand,
  isBanished,
  itemChargeKey,
  itemInvulnerabilityKey,
  itemInvisibilityKey,
  itemQty,
  itemUseEffectDefs,
  itemUseEffectToAutomation,
  itemUseSpellEffectDefs,
  parseItemActionKey,
  type SpellStats,
} from 'shared/rules';
import type { Room } from '../../roomTypes';
import { findSpell } from '../../spells';
import { executeAutomation } from '../automation';
import { areaTokens } from '../areaTokens';
import type { ConnCtx } from '../context';
import { applyDamage } from '../damage';
import { applyEffectTo, removeConditionInstances } from '../effectsApply';
import { fail } from '../errors';
import { rejectIfSpellsBlocked } from '../guards';
import { pushSaveMessage } from '../messages';
import { resolveSpellCastWithReactions } from '../reactions';
import { casterStatsFor, spellStatsFor } from '../spellStats';
import { validateCreatureTargets } from '../targeting';
import { collectSpellCast } from '../spellTargeting';
import { validateSpellCast } from '../spellResolve';
import { chooseSlot } from './common';

export interface ItemActionInput {
  room: Room;
  mapId: string;
  token: Token;
  sheet: CharacterSheet | undefined;
  actionId: string;
  targetIds: string[];
  advantage?: 'a' | 'd';
  origin?: { x: number; y: number };
  direction?: { x: number; y: number };
  slot?: ActionCost;
  itemCharges?: number;
  condition?: string;
  placements?: { targetId: string; x: number; y: number }[];
  author: string;
  playerId: string;
}

/** Уменьшает стопку расходника в листе на 1 и рассылает обновление листа. */
function spendConsumableStack(
  ctx: ConnCtx,
  room: Room,
  playerId: string,
  sheet: CharacterSheet,
  itemId: string
): void {
  const inventory: InventoryItem[] = (sheet.inventory ?? []).flatMap((entry) => {
    if (entry.id !== itemId) return [entry];
    const left = itemQty(entry) - 1;
    return left > 0 ? [{ ...entry, qty: left }] : [];
  });
  const updated = normalizeSheet({ ...sheet, inventory }, { customItems: room.customItems });
  room.sheets[playerId] = updated;
  ctx.emitTo(room, playerId, 'sheet:update', { sheet: updated });
  if (ctx.playerId && ctx.playerId !== playerId) ctx.socket.emit('sheet:update', { sheet: updated });
}

/**
 * Эффект расходника из заклинания-источника (Speed = Haste, Fly, Greater Invisibility):
 * компилируем эффект заклинания, снимаем концентрацию и перекрываем длительность.
 */
interface ResolvedPotionSpellEffect {
  effect: AutomationEffect;
  endConditions: ConditionKey[];
}

function spellUseEffectDef(room: Room, def: ItemDef, ref: ItemSpellEffectDef): ResolvedPotionSpellEffect | null {
  const spell = findSpell(ref.spellKey, room);
  if (!spell) return null;
  const automation = automationForSpell(spell);
  const effect = automation.effects?.[0];
  if (!effect) return null;
  const clone = structuredClone(effect);
  clone.name = def.name;
  const rounds = ref.durationRounds;
  if (typeof rounds === 'number' && Number.isFinite(rounds) && rounds > 0) {
    clone.duration = { type: 'rounds', rounds: Math.round(rounds) };
  }
  delete clone.concentration;
  if (ref.stripOnEnd) delete clone.onEnd;
  return { effect: clone, endConditions: [...(automation.endConditions ?? [])] };
}

/** Эффекты расходника (включая эффекты заклинаний) и снимаемые состояния; null — битая ссылка. */
function resolvePotionEffects(
  room: Room,
  def: ItemDef
): { effects: AutomationEffect[]; endConditions: ConditionKey[] } | null {
  const effects: AutomationEffect[] = itemUseEffectDefs(def);
  const endConditions: ConditionKey[] = [...(def.use?.endsConditions ?? [])];
  for (const ref of itemUseSpellEffectDefs(def)) {
    const spellEffect = spellUseEffectDef(room, def, ref);
    if (!spellEffect) return null;
    effects.push(spellEffect.effect);
    for (const condition of spellEffect.endConditions) {
      if (!endConditions.includes(condition)) endConditions.push(condition);
    }
  }
  return { effects, endConditions };
}

/** Лечение и эффекты зелья на цель (без списания стопки/траты слота). */
function applyPotionEffects(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  def: ItemDef,
  target: Token,
  resolved: { effects: AutomationEffect[]; endConditions: ConditionKey[] },
  sourcePrefix: string,
  author: string
): void {
  const use = def.use;
  if (!use) return;
  if (resolved.endConditions.length) {
    removeConditionInstances(ctx, room, mapId, target, resolved.endConditions);
  }
  if (use.heal) {
    const roll = rollDice(use.heal);
    applyDamage(ctx, {
      target,
      mapId,
      amount: roll.total,
      kind: 'heal',
      roll,
      author,
      params: { subject: def.name },
    });
  }
  if (use.damage) {
    const roll = rollDice(use.damage.dice);
    applyDamage(ctx, {
      target,
      mapId,
      amount: roll.total,
      damageType: use.damage.damageType,
      kind: 'damage',
      roll,
      author,
      params: { subject: def.name },
    });
  }
  if (use.save) {
    const { roll, success } = ctx.manager.rollSave(room, target, use.save.ability, use.save.dc);
    pushSaveMessage(ctx, room, { author, subject: `${def.name} · ${target.name}`, roll, success });
    if (!success && use.save.onFail) {
      const effectDef = itemUseEffectToAutomation(def.name, use.save.onFail);
      const sourceKey = `${sourcePrefix}:save`;
      applyEffectTo(ctx, room, { sourceKey, sourceId: sourceKey, mapId, effectDef, target });
    }
  }
  resolved.effects.forEach((effectDef, index) => {
    const sourceKey = resolved.effects.length === 1 ? sourcePrefix : `${sourcePrefix}:${index}`;
    applyEffectTo(ctx, room, { sourceKey, sourceId: sourceKey, mapId, effectDef, target });
  });
}

/** DM применяет любое зелье к любому токену без инвентаря и траты хода. */
export function applyPotionToToken(ctx: ConnCtx, mapId: string, tokenId: string, itemKey: string): void {
  const room = ctx.dmRoom();
  if (!room) return;
  if (typeof mapId !== 'string' || typeof tokenId !== 'string' || typeof itemKey !== 'string') {
    fail(ctx, 'itemUnavailable');
    return;
  }
  const token = ctx.manager.findToken(room, mapId, tokenId);
  const def = findItemDef(itemKey, room.customItems);
  if (!token || !def || def.consumable !== 'potion' || !def.use) {
    fail(ctx, 'itemUnavailable');
    return;
  }
  const resolvedEffects = resolvePotionEffects(room, def);
  if (!resolvedEffects) {
    fail(ctx, 'itemUnavailable');
    return;
  }
  const author = room.players.find((p) => p.id === ctx.playerId)?.name ?? 'DM';
  applyPotionEffects(ctx, room, mapId, def, token, resolvedEffects, `item-potion:dm:${def.key}`, author);
  ctx.emitChanged(room, [{ mapId, token }]);
  ctx.syncCombat(room, mapId);
}

/** Применение расходника (зелье): выпить самому или дать союзнику в 5 фт. */
function useConsumableItem(
  ctx: ConnCtx,
  args: ItemActionInput,
  item: InventoryItem,
  sheet: CharacterSheet,
  mode: 'use' | 'give'
): void {
  const { room, mapId, token, playerId, slot, author } = args;
  const def = findItemDef(item.key, room.customItems);
  const use = def?.use;
  if (!def || !use) {
    fail(ctx, 'itemUnavailable');
    return;
  }
  if (token.shape) {
    fail(ctx, 'shapeInForm');
    return;
  }
  if (use.throw) {
    if (mode !== 'use') {
      fail(ctx, 'itemUnavailable');
      return;
    }
    const throwDef = use.throw;
    const origin = args.origin;
    const map = ctx.manager.findMap(room, mapId);
    if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.y) || !map) {
      fail(ctx, 'noAreaPoint');
      return;
    }
    const grid = gridOfMap(map, room.scene.grid);
    const feet = (Math.hypot(origin.x - token.x, origin.y - token.y) / grid.size) * 5;
    if (feet > throwDef.rangeFeet) {
      fail(ctx, 'outOfRange', { feet: Math.round(feet) });
      return;
    }
    const combat = ctx.manager.combatOf(room, mapId);
    if (combat?.active && !item.beltSlot) {
      fail(ctx, 'itemNotOnBelt');
      return;
    }
    const isActive = !combat?.active || ctx.manager.isActiveToken(room, mapId, token.id);
    if (combat?.active && !isActive && !ctx.isDm()) {
      fail(ctx, 'notYourTurn');
      return;
    }
    const turn = isActive ? ctx.manager.turnForToken(room, mapId, token) : null;
    const chosen = chooseSlot(turn, [use.cost], slot);
    if (!ctx.manager.spendSlot(room, mapId, token, chosen)) {
      fail(ctx, 'noActions');
      return;
    }
    const automation: AutomationDef = {
      key: `item:${def.key}`,
      name: def.name,
      resolution: throwDef.save ? 'save' : 'manual',
      area: throwDef.area,
      ...(throwDef.save
        ? { save: { ability: throwDef.save.ability, half: throwDef.save.half === true } }
        : {}),
      ...(throwDef.damage ? { damage: { dice: throwDef.damage.dice, types: [...throwDef.damage.types] } } : {}),
      ...(throwDef.zone
        ? {
            zone: {
              area: throwDef.area,
              origin: 'point' as const,
              duration: { type: 'rounds' as const, rounds: throwDef.zone.durationRounds },
              ...(throwDef.zone.flags ? { flags: { ...throwDef.zone.flags } } : {}),
            },
          }
        : {}),
    };
    const saveStats = throwDef.save
      ? { ability: throwDef.save.ability, mod: 0, dc: throwDef.save.dc, attack: 0 }
      : null;
    executeAutomation(ctx, {
      caster: token,
      mapId,
      def: automation,
      targets: areaTokens(ctx, room, mapId, throwDef.area, origin),
      stats: saveStats,
      author,
      origin,
      area: throwDef.area,
    });
    spendConsumableStack(ctx, room, playerId, sheet, item.id);
    ctx.emitChanged(room, [{ mapId, token }]);
    ctx.syncCombat(room, mapId);
    return;
  }
  let target = token;
  if (mode === 'give') {
    const targetId = Array.isArray(args.targetIds)
      ? args.targetIds.find((id): id is string => typeof id === 'string')
      : undefined;
    const map = ctx.manager.findMap(room, mapId);
    const found = targetId ? ctx.manager.findToken(room, mapId, targetId) : undefined;
    if (!targetId || !map || !found || found.id === token.id || isBanished(found)) {
      fail(ctx, 'itemGiveNoTarget');
      return;
    }
    if (found.faction !== token.faction) {
      fail(ctx, 'itemGiveNotAlly');
      return;
    }
    if (found.conditions?.some((condition) => condition.key === 'dead')) {
      fail(ctx, 'itemGiveDead');
      return;
    }
    const grid = gridOfMap(map, room.scene.grid);
    const feet = gridDistanceFeet(token, found, grid.size);
    if (feet > 5) {
      fail(ctx, 'itemGiveTooFar', { feet: Math.round(feet) });
      return;
    }
    target = found;
  }
  const combat = ctx.manager.combatOf(room, mapId);
  if (combat?.active && !item.beltSlot) {
    fail(ctx, 'itemNotOnBelt');
    return;
  }
  const isActive = !combat?.active || ctx.manager.isActiveToken(room, mapId, token.id);
  if (combat?.active && !isActive && !ctx.isDm()) {
    fail(ctx, 'notYourTurn');
    return;
  }
  const turn = isActive ? ctx.manager.turnForToken(room, mapId, token) : null;
  // Эффекты готовим до траты слота действия: битая ссылка на заклинание не тратит ход.
  const resolvedEffects = resolvePotionEffects(room, def);
  if (!resolvedEffects) {
    fail(ctx, 'itemUnavailable');
    return;
  }
  const chosen = chooseSlot(turn, [use.cost], slot);
  if (!ctx.manager.spendSlot(room, mapId, token, chosen)) {
    fail(ctx, 'noActions');
    return;
  }
  applyPotionEffects(ctx, room, mapId, def, target, resolvedEffects, `item-potion:${item.id}`, author);
  spendConsumableStack(ctx, room, playerId, sheet, item.id);
  ctx.emitChanged(room, target.id === token.id ? [{ mapId, token }] : [{ mapId, token: target }, { mapId, token }]);
  ctx.syncCombat(room, mapId);
}

/** Использование предмета из инвентаря: активные (жезл/кольцо) или расходники (зелья). */
export function useItemAction(ctx: ConnCtx, args: ItemActionInput): void {
  const { room, mapId, token, sheet, actionId, targetIds, advantage, origin, direction, slot, author, playerId } =
    args;
  const parsed = parseItemActionKey(actionId);
  if (!parsed) return;
  const currentSheet = room.sheets[playerId] ?? sheet;
  const item = currentSheet?.inventory?.find((entry) => entry.id === parsed.itemId);
  const def = item ? findItemDef(item.key, room.customItems) : undefined;
  if (item && def?.consumable && currentSheet) {
    if ((parsed.actionId !== 'use' && parsed.actionId !== 'give') || !def.use) {
      fail(ctx, 'itemUnavailable');
      return;
    }
    if (parsed.actionId === 'give' && def.consumable !== 'potion') {
      fail(ctx, 'itemUnavailable');
      return;
    }
    useConsumableItem(ctx, args, item, currentSheet, parsed.actionId);
    return;
  }
  const action = def?.activeActions?.find((entry) => entry.id === parsed.actionId);
  if (!item || !item.equipped || !def || !action) {
    fail(ctx, 'itemUnavailable');
    return;
  }
  if (token.shape) {
    fail(ctx, 'shapeInForm');
    return;
  }
  if (def.slot === 'held' && sheet && !hasFreeHand(sheet)) {
    fail(ctx, 'noFreeHand');
    return;
  }
  if (action.spellKey && rejectIfSpellsBlocked(ctx, token)) return;

  // Заряды: проверяем до списания действия/целей.
  const resourceKey = itemChargeKey(item.id);
  let charges = 0;
  if (action.charges?.length) {
    const requested =
      args.itemCharges === undefined ? action.charges[0]! : Math.round(Number(args.itemCharges));
    if (!action.charges.includes(requested)) {
      fail(ctx, 'itemNoCharges');
      return;
    }
    if (!ctx.manager.hasResource(room, playerId, resourceKey, requested)) {
      fail(ctx, 'itemNoCharges');
      return;
    }
    charges = requested;
  }

  // Собираем и валидируем заклинание/эффект до траты слота действия.
  let spell: ReturnType<typeof findSpell> | undefined;
  let input: ReturnType<typeof collectSpellCast> | undefined;
  let ramTarget: Token | undefined;
  if (action.spellKey) {
    spell = findSpell(action.spellKey, room);
    if (!spell) {
      fail(ctx, 'spellNotFound');
      return;
    }
    if (!sheet) {
      fail(ctx, 'itemUnavailable');
      return;
    }
    const baseCharges = Math.max(1, Math.round(action.baseCharges ?? 1));
    const castLevel = spell.level + Math.max(0, charges > 0 ? charges - baseCharges : 0);
    const baseStats: SpellStats = casterStatsFor(room, token, spell.key) ??
      spellStatsFor(room, token) ?? { ability: sheet.spellAbility ?? 'int', mod: 0, dc: 10, attack: 3 };
    const stats: SpellStats = {
      ...baseStats,
      ...(action.dc !== undefined ? { dc: action.dc } : {}),
      ...(action.attack !== undefined ? { attack: action.attack } : {}),
    };
    input = collectSpellCast(ctx, {
      mapId,
      caster: token,
      spell,
      castLevel,
      characterLevel: characterLevel(sheet.classes),
      stats,
      targetIds: action.selfOnly ? [token.id] : targetIds,
      advantage,
      origin,
      direction,
      ...(args.condition !== undefined ? { condition: args.condition } : {}),
      ...(args.placements?.length ? { placements: args.placements } : {}),
      ...(action.area ? { area: action.area } : {}),
      author,
    });
    if (!input) return;
    const invalid = validateSpellCast(room, input);
    if (invalid) {
      ctx.socket.emit('chat:error', invalid);
      return;
    }
  } else if (action.effect === 'invisibility') {
    if (token.effects.some((effect) => effect.sourceKey === itemInvisibilityKey(item.id))) {
      fail(ctx, 'itemUnavailable');
      return;
    }
  } else if (action.effect === 'endInvisibility') {
    if (!token.effects.some((effect) => effect.sourceKey === itemInvisibilityKey(item.id))) {
      fail(ctx, 'itemUnavailable');
      return;
    }
  } else if (action.effect === 'invulnerability') {
    // Проверок цели нет: эффект на себя; заряд и действие проверяются общим путём.
  } else if (action.effect === 'ram') {
    const targetId = targetIds[0];
    const target = targetId ? ctx.manager.findToken(room, mapId, targetId) : undefined;
    if (!target || target.id === token.id || isBanished(target)) {
      fail(ctx, 'spellNoTarget');
      return;
    }
    const issue = validateCreatureTargets(room, mapId, token, [target], { rangeFeet: 60 });
    if (issue) {
      fail(ctx, issue.code, issue.params);
      return;
    }
    ramTarget = target;
  } else {
    fail(ctx, 'itemUnavailable');
    return;
  }

  const combat = ctx.manager.combatOf(room, mapId);
  const isActive = !combat?.active || ctx.manager.isActiveToken(room, mapId, token.id);
  if (combat?.active && !isActive && !ctx.isDm()) {
    fail(ctx, 'notYourTurn');
    return;
  }
  const turn = isActive ? ctx.manager.turnForToken(room, mapId, token) : null;
  const chosen = chooseSlot(turn, [action.cost], slot);
  if (!ctx.manager.spendSlot(room, mapId, token, chosen)) {
    fail(ctx, 'noActions');
    return;
  }
  if (input?.familiarDelivery && !ctx.manager.spendSlot(room, mapId, input.familiarDelivery, 'reaction')) {
    fail(ctx, 'reactionSpent');
    return;
  }
  ctx.syncCombat(room, mapId);

  if (charges > 0) {
    ctx.manager.spendResource(room, playerId, resourceKey, charges);
    ctx.emitResources(room, playerId);
    if (ctx.actingPlayerId === playerId && ctx.playerId) ctx.emitResources(room, ctx.playerId);
  }

  if (input && spell) {
    const result = resolveSpellCastWithReactions(ctx, input);
    if (result.error) ctx.socket.emit('chat:error', result.error);
    return;
  }

  if (action.effect === 'ram' && ramTarget) {
    // Кольцо барана: дальняя атака заклинанием +7, 2d10 силового за заряд и толчок 5 фт за заряд.
    const ramDef: AutomationDef = {
      key: `${def.key}:ram`,
      name: def.name,
      resolution: 'attack',
      attack: { rangeType: 'ranged' },
      damage: { dice: `${charges * 2}d10`, types: ['force'] },
      force: { kind: 'push', feet: charges * 5 },
      targeting: { kind: 'creature', range: 60 },
    };
    executeAutomation(ctx, {
      caster: token,
      mapId,
      def: ramDef,
      targets: [ramTarget],
      stats: { ability: 'int', mod: 0, dc: 10, attack: Math.round(action.attack ?? 7) },
      author,
    });
    ctx.syncCombat(room, mapId);
    return;
  }

  if (action.effect === 'invulnerability') {
    // Armor of Invulnerability: иммунитет к B/P/S на 10 минут (100 раундов); снимается вместе с бронёй.
    const invulnKey = itemInvulnerabilityKey(item.id);
    applyEffectTo(ctx, room, {
      sourceKey: invulnKey,
      sourceId: invulnKey,
      mapId,
      target: token,
      effectDef: {
        name: def.name,
        duration: { type: 'rounds', rounds: 100 },
        modifiers: [
          { target: 'damage', mode: 'immunity', filter: { damageType: 'bludgeoning' } },
          { target: 'damage', mode: 'immunity', filter: { damageType: 'piercing' } },
          { target: 'damage', mode: 'immunity', filter: { damageType: 'slashing' } },
        ],
      },
    });
    ctx.emitToken(room, 'token:update', mapId, token);
    ctx.syncCombat(room, mapId);
    return;
  }

  const key = itemInvisibilityKey(item.id);
  if (action.effect === 'invisibility') {
    applyEffectTo(ctx, room, {
      sourceKey: key,
      sourceId: key,
      mapId,
      target: token,
      effectDef: {
        name: def.name,
        duration: { type: 'permanent' },
        modifiers: [],
        conditions: ['invisible'],
      },
    });
  } else if (action.effect === 'endInvisibility') {
    for (const effect of token.effects.filter((entry) => entry.sourceKey === key)) {
      ctx.manager.removeEffect(room, token, effect.id);
    }
  }
  ctx.emitToken(room, 'token:update', mapId, token);
  ctx.syncCombat(room, mapId);
}
