import { normalizeInventory, normalizeSheet, rollDice } from 'shared';
import {
  abilityMod,
  gridOfMap,
  type ActionCost,
  type AreaSpec,
  type AutomationDef,
  type AutomationEffect,
  type CharacterSheet,
  type ConditionKey,
  type InventoryItem,
  type ItemDef,
  type ItemSpellEffectDef,
  type PlayerResources,
  type Token,
} from 'shared/domain';
import {
  automationForSpell,
  characterLevel,
  findItemDef,
  gridDistanceFeet,
  bestiaryTokenFields,
  hasFreeHand,
  isBanished,
  itemActionEffectKey,
  itemChargeKey,
  itemEffectToAutomation,
  itemQty,
  itemUseEffectDefs,
  itemUseKey,
  itemUseEffectToAutomation,
  itemUseSpellEffectDefs,
  parseItemActionKey,
  proficiencyBonus,
  scaleItemDiceByCharges,
  syncTokenItemResources,
  type SpellStats,
} from 'shared/rules';
import { controllerIdOfToken } from '../../room/helpers';
import type { Room } from '../../roomTypes';
import { findSpell } from '../../spells';
import { executeAutomation } from '../automation';
import { areaTokens } from '../areaTokens';
import type { ConnCtx } from '../context';
import { applyDamage } from '../damage';
import { applyEffectTo, removeConditionInstances } from '../effectsApply';
import { fail } from '../errors';
import { rejectIfSpellsBlocked } from '../guards';
import { resolveSpellCastWithReactions } from '../reactions';
import { resolveSaveWithReactions } from '../saveReactions';
import { casterStatsFor, spellStatsFor } from '../spellStats';
import { hasFreeSummonSpot, removeSummonToken, runSummon, summonEntry } from '../summons';
import { validateCreatureTargets } from '../targeting';
import { collectSpellCast } from '../spellTargeting';
import { validateSpellCast } from '../spellResolve';
import { chooseSlot } from './common';

/** Есть ли что восстанавливать: потраченная ячейка Колдуна (pact) или обычная. */
function canRestoreSpellSlot(res: PlayerResources | undefined): boolean {
  if (!res) return false;
  if (res.pact.max > 0 && res.pact.current < res.pact.max) return true;
  return res.spellSlots.some((slot) => slot.current < slot.max);
}

/** Восстанавливает одну ячейку: сначала pact (Колдун), иначе старшую потраченную обычную. */
function restoreOneSpellSlot(res: PlayerResources): boolean {
  if (res.pact.max > 0 && res.pact.current < res.pact.max) {
    res.pact.current += 1;
    return true;
  }
  for (let i = res.spellSlots.length - 1; i >= 0; i--) {
    const slot = res.spellSlots[i]!;
    if (slot.current < slot.max) {
      slot.current += 1;
      return true;
    }
  }
  return false;
}

/** Призыв-существо предмета (Staff of the Python): токен с `summon.itemId` у кастера. */
function findItemSummon(
  room: Room,
  itemId: string,
  casterTokenId: string
): { mapId: string; token: Token } | undefined {
  for (const map of room.scene.maps) {
    const token = map.tokens.find(
      (entry) => entry.summon?.itemId === itemId && entry.summon?.casterTokenId === casterTokenId
    );
    if (token) return { mapId: map.id, token };
  }
  return undefined;
}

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

/** Уменьшает стопку расходника в инвентаре монстра на 1 и рассылает обновление токена. */
function spendTokenConsumableStack(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  token: Token,
  itemId: string
): void {
  const inventory = (token.inventory ?? []).flatMap((entry) => {
    if (entry.id !== itemId) return [entry];
    const left = itemQty(entry) - 1;
    return left > 0 ? [{ ...entry, qty: left }] : [];
  });
  const normalized = normalizeInventory(inventory, { customItems: room.customItems });
  if (normalized.length) token.inventory = normalized;
  else delete token.inventory;
  syncTokenItemResources(token, room.customItems);
  ctx.emitToken(room, 'token:update', mapId, token);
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
    resolveSaveWithReactions(
      ctx,
      room,
      mapId,
      {
        target,
        ability: use.save.ability,
        dc: use.save.dc,
        author,
        subject: `${def.name} · ${target.name}`,
        damageExpected: false,
      },
      (save) => {
        if (save.success || !use.save?.onFail) return;
        const effectDef = itemUseEffectToAutomation(def.name, use.save.onFail);
        const sourceKey = `${sourcePrefix}:save`;
        applyEffectTo(ctx, room, { sourceKey, sourceId: sourceKey, mapId, effectDef, target });
      }
    );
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
  sheet: CharacterSheet | undefined,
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
    if (sheet) spendConsumableStack(ctx, room, playerId, sheet, item.id);
    else spendTokenConsumableStack(ctx, room, mapId, token, item.id);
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
  if (sheet) spendConsumableStack(ctx, room, playerId, sheet, item.id);
  else spendTokenConsumableStack(ctx, room, mapId, token, item.id);
  ctx.emitChanged(room, target.id === token.id ? [{ mapId, token }] : [{ mapId, token: target }, { mapId, token }]);
  ctx.syncCombat(room, mapId);
}

/** Использование предмета из инвентаря: активные (жезл/кольцо) или расходники (зелья). */
export function useItemAction(ctx: ConnCtx, args: ItemActionInput): void {
  const { room, mapId, token, sheet, actionId, targetIds, advantage, origin, direction, slot, author, playerId } =
    args;
  const parsed = parseItemActionKey(actionId);
  if (!parsed) return;
  const controllerId = controllerIdOfToken(room, token);
  const currentSheet = sheet ?? (controllerId ? room.sheets[playerId] : undefined);
  // Инвентарь монстра доступен только DM (у персонажа — инвентарь листа).
  const monsterInventory = !currentSheet && !sheet && ctx.isDm() && !controllerId;
  if (monsterInventory) syncTokenItemResources(token, room.customItems);
  const inventory = currentSheet?.inventory ?? (monsterInventory ? token.inventory : undefined);
  const item = inventory?.find((entry) => entry.id === parsed.itemId);
  const def = item ? findItemDef(item.key, room.customItems) : undefined;
  if (item && def?.consumable) {
    if (!currentSheet && !monsterInventory) {
      fail(ctx, 'itemUnavailable');
      return;
    }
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
  if (def.slot === 'held' && sheet && !hasFreeHand(sheet, token.effects)) {
    fail(ctx, 'noFreeHand');
    return;
  }
  if (action.spellKey && rejectIfSpellsBlocked(ctx, token)) return;

  // Заряды/использования: проверяем до списания действия/целей.
  const hasItemResource = (key: string, amount: number): boolean =>
    monsterInventory
      ? (token.itemResources?.[key] ?? 0) >= amount
      : ctx.manager.hasResource(room, playerId, key, amount);
  let monsterResourcesSpent = false;
  const spendItemResource = (key: string, amount: number): void => {
    if (!monsterInventory) {
      ctx.manager.spendResource(room, playerId, key, amount);
      ctx.emitResources(room, playerId);
      if (ctx.actingPlayerId === playerId && ctx.playerId) ctx.emitResources(room, ctx.playerId);
      return;
    }
    const current = token.itemResources?.[key] ?? 0;
    token.itemResources = { ...(token.itemResources ?? {}), [key]: Math.max(0, current - amount) };
    monsterResourcesSpent = true;
  };
  const resourceKey = itemChargeKey(item.id);
  let charges = 0;
  if (action.charges?.length) {
    const requested =
      args.itemCharges === undefined ? action.charges[0]! : Math.round(Number(args.itemCharges));
    if (!action.charges.includes(requested)) {
      fail(ctx, 'itemNoCharges');
      return;
    }
    if (!hasItemResource(resourceKey, requested)) {
      fail(ctx, 'itemNoCharges');
      return;
    }
    charges = requested;
  }
  if (action.use) {
    if (!def.uses?.some((entry) => entry.id === action.use)) {
      fail(ctx, 'itemUnavailable');
      return;
    }
    if (!hasItemResource(itemUseKey(item.id, action.use), 1)) {
      fail(ctx, 'itemNoCharges');
      return;
    }
  }

  // Собираем и валидируем заклинание/эффект до траты слота действия.
  let spell: ReturnType<typeof findSpell> | undefined;
  let input: ReturnType<typeof collectSpellCast> | undefined;
  let automationTarget: Token | undefined;
  let automationArea:
    | { area: AreaSpec; origin: { x: number; y: number }; direction: { x: number; y: number } | null }
    | undefined;
  if (action.spellKey) {
    spell = findSpell(action.spellKey, room);
    if (!spell) {
      fail(ctx, 'spellNotFound');
      return;
    }
    if (!sheet && !monsterInventory) {
      fail(ctx, 'itemUnavailable');
      return;
    }
    const baseCharges = Math.max(1, Math.round(action.baseCharges ?? 1));
    const castLevel = spell.level + Math.max(0, charges > 0 ? charges - baseCharges : 0);
    const baseStats: SpellStats = casterStatsFor(room, token, spell.key) ??
      spellStatsFor(room, token) ??
      (sheet
        ? { ability: sheet.spellAbility ?? 'int', mod: 0, dc: 10, attack: 3 }
        : { ability: 'int', mod: 0, dc: 10, attack: 3 });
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
      characterLevel: sheet ? characterLevel(sheet.classes) : 1,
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
  } else if (action.applyEffect) {
    // Эффект на себя (невидимость, металлическая оболочка): пока активен, повторно нельзя.
    const sourceKey = itemActionEffectKey(item.id, action.id);
    if (token.effects.some((effect) => effect.sourceKey === sourceKey)) {
      fail(ctx, 'itemUnavailable');
      return;
    }
  } else if (action.endAction) {
    const sourceKey = itemActionEffectKey(item.id, action.endAction);
    if (!token.effects.some((effect) => effect.sourceKey === sourceKey)) {
      fail(ctx, 'itemUnavailable');
      return;
    }
  } else if (action.automation) {
    const targeting = action.automation.targeting;
    if (targeting?.kind === 'creature') {
      // Встроенная автоматизация (Кольцо барана, Wand of Paralysis): цель — существо.
      const targetId = targetIds[0];
      const target = targetId ? ctx.manager.findToken(room, mapId, targetId) : undefined;
      if (!target || target.id === token.id || isBanished(target)) {
        fail(ctx, 'spellNoTarget');
        return;
      }
      const issue = validateCreatureTargets(room, mapId, token, [target], {
        rangeFeet: targeting.range ?? 60,
      });
      if (issue) {
        fail(ctx, issue.code, issue.params);
        return;
      }
      automationTarget = target;
    } else if (targeting?.kind === 'area' && targeting.area) {
      const area = targeting.area;
      const directional = area.shape === 'line' || area.shape === 'cone';
      const originPt = directional ? { x: token.x, y: token.y } : origin;
      if (!originPt || !Number.isFinite(originPt.x) || !Number.isFinite(originPt.y)) {
        fail(ctx, 'noAreaPoint');
        return;
      }
      if (directional && (!direction || !Number.isFinite(direction.x) || !Number.isFinite(direction.y))) {
        fail(ctx, 'noAreaPoint');
        return;
      }
      if (!directional) {
        const map = ctx.manager.findMap(room, mapId);
        const grid = map ? gridOfMap(map, room.scene.grid) : null;
        const feet = grid ? (Math.hypot(originPt.x - token.x, originPt.y - token.y) / grid.size) * 5 : 0;
        if (targeting.range !== undefined && feet > targeting.range) {
          fail(ctx, 'outOfRange', { feet: Math.round(feet) });
          return;
        }
      }
      automationArea = { area, origin: originPt, direction: direction ?? null };
    } else if (targeting?.kind === 'self') {
      // Без выбора цели: эманация от себя / autoTargets (Thunderclap).
    } else {
      fail(ctx, 'itemUnavailable');
      return;
    }
  } else if (action.summon) {
    const map = ctx.manager.findMap(room, mapId);
    if (!map || !origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.y)) {
      fail(ctx, 'summonNoPoint');
      return;
    }
    const grid = gridOfMap(map, room.scene.grid);
    const feet = (Math.hypot(origin.x - token.x, origin.y - token.y) / grid.size) * 5;
    if (feet > (action.summon.rangeFeet ?? 10)) {
      fail(ctx, 'outOfRange', { feet: Math.round(feet) });
      return;
    }
    if (findItemSummon(room, item.id, token.id)) {
      fail(ctx, 'itemUnavailable');
      return;
    }
    if (token.effects.some((effect) => effect.sourceKey === itemActionEffectKey(item.id, action.id))) {
      fail(ctx, 'itemUnavailable');
      return;
    }
    const entry = summonEntry(action.summon.creature);
    if (!entry) {
      fail(ctx, 'summonNoCreature');
      return;
    }
    const cells = bestiaryTokenFields(entry, { slotLevel: 1 }).cells;
    if (!hasFreeSummonSpot(room, mapId, cells, origin)) {
      fail(ctx, 'summonNoSpace');
      return;
    }
  } else if (action.revertSummon) {
    if (!findItemSummon(room, item.id, token.id)) {
      fail(ctx, 'itemUnavailable');
      return;
    }
  } else if (action.utility === 'restoreSpellSlot') {
    if (monsterInventory || !canRestoreSpellSlot(room.resources[playerId])) {
      fail(ctx, 'noExpendedSlots');
      return;
    }
  } else if (action.byDesign) {
    // Действие-текст (Tree Form): тратит действие/заряды, остальное ведёт DM.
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

  if (charges > 0) spendItemResource(resourceKey, charges);
  if (action.use) spendItemResource(itemUseKey(item.id, action.use), 1);
  if (monsterResourcesSpent) ctx.emitChanged(room, [{ mapId, token }]);

  if (input && spell) {
    const result = resolveSpellCastWithReactions(ctx, input);
    if (result.error) ctx.socket.emit('chat:error', result.error);
    return;
  }

  if (action.summon) {
    // Staff of the Python: бросить посох в точку → существо из бестиария (инициатива после кастера).
    const spawned = runSummon(ctx, {
      caster: token,
      mapId,
      level: 1,
      def: {
        creature: action.summon.creature,
        duration: { type: 'permanent' },
        initiative: 'afterCaster',
      },
      stats: null,
      origin: origin ?? null,
      spellKey: `${def.key}:${action.id}`,
    });
    const summon = spawned[0];
    if (summon) {
      summon.summon = { ...(summon.summon ?? { casterTokenId: token.id }), itemId: item.id, itemKey: def.key };
      ctx.emitToken(room, 'token:update', mapId, summon);
      applyEffectTo(ctx, room, {
        sourceKey: `item:${item.id}:summoned`,
        sourceId: `item:${item.id}:summoned`,
        mapId,
        target: token,
        effectDef: itemEffectToAutomation(def.name, { freesHand: true }, { hidden: true }),
      });
      ctx.emitToken(room, 'token:update', mapId, token);
    }
    ctx.syncCombat(room, mapId);
    return;
  }

  if (action.revertSummon) {
    const found = findItemSummon(room, item.id, token.id);
    if (found) {
      removeSummonToken(ctx, room, found.mapId, found.token);
      for (const effect of token.effects.filter((entry) => entry.sourceKey === `item:${item.id}:summoned`)) {
        ctx.manager.removeEffect(room, token, effect.id);
      }
      ctx.emitToken(room, 'token:update', mapId, token);
      const summonAction = def.activeActions?.find((entry) => entry.id === action.revertSummon);
      const rounds = Math.max(1, Math.round(summonAction?.summon?.cooldownRounds ?? 600));
      const cooldownKey = itemActionEffectKey(item.id, action.revertSummon);
      applyEffectTo(ctx, room, {
        sourceKey: cooldownKey,
        sourceId: cooldownKey,
        mapId,
        target: token,
        effectDef: { name: def.name, duration: { type: 'rounds', rounds }, modifiers: [], hidden: true },
      });
      ctx.emitToken(room, 'token:update', mapId, token);
      ctx.syncCombat(room, mapId);
    }
    return;
  }

  if (action.automation) {
    // Встроенная автоматизация: шаблон AutomationDef + масштаб урона/толчка от потраченных зарядов.
    const { damagePerCharge, forceFeetPerCharge, attackAbility, ...template } = structuredClone(action.automation);
    const automationDef: AutomationDef = { key: `${def.key}:${action.id}`, name: def.name, ...template };
    if (charges > 0) {
      if (damagePerCharge && automationDef.damage) {
        automationDef.damage = {
          ...automationDef.damage,
          dice: scaleItemDiceByCharges(automationDef.damage.dice, charges),
        };
      }
      if (forceFeetPerCharge && automationDef.force) {
        automationDef.force = { ...automationDef.force, feet: automationDef.force.feet * charges };
      }
    }
    // Оружейная атака предмета (Forceful Bash): бонус = владение + мод характеристики, урон += мод.
    let stats: SpellStats = {
      ability: 'int',
      mod: 0,
      dc: action.dc ?? 10,
      attack: Math.round(action.attack ?? 0),
    };
    if (attackAbility) {
      const abilities = ctx.manager.abilitiesForToken(room, token);
      const mod = abilityMod(abilities?.[attackAbility] ?? 10);
      const prof = sheet ? proficiencyBonus(characterLevel(sheet.classes) || 1) : 2;
      stats = {
        ability: attackAbility,
        mod,
        dc: action.dc ?? 10,
        attack: Math.round(action.attack ?? prof + mod),
      };
    }
    const targets = automationTarget
      ? [automationTarget]
      : automationArea
        ? areaTokens(ctx, room, mapId, automationArea.area, automationArea.origin, {
            direction: automationArea.direction,
            excludeId: token.id,
          })
        : [];
    executeAutomation(ctx, {
      caster: token,
      mapId,
      def: automationDef,
      targets,
      stats,
      author,
      ...(automationArea
        ? {
            origin: automationArea.origin,
            ...(automationArea.direction ? { direction: automationArea.direction } : {}),
            area: automationArea.area,
          }
        : {}),
    });
    ctx.syncCombat(room, mapId);
    return;
  }

  if (action.utility === 'restoreSpellSlot') {
    const res = room.resources[playerId];
    if (!res || !restoreOneSpellSlot(res)) {
      fail(ctx, 'noExpendedSlots');
      return;
    }
    ctx.manager.saveSoon(room);
    ctx.emitResources(room, playerId);
    if (ctx.actingPlayerId === playerId && ctx.playerId) ctx.emitResources(room, ctx.playerId);
    return;
  }

  if (action.applyEffect) {
    // Активный эффект предмета: `item:<id>:<actionId>`, живёт до снятия действием/раздевания.
    const sourceKey = itemActionEffectKey(item.id, action.id);
    applyEffectTo(ctx, room, {
      sourceKey,
      sourceId: sourceKey,
      mapId,
      target: token,
      effectDef: itemEffectToAutomation(def.name, action.applyEffect),
    });
    ctx.emitToken(room, 'token:update', mapId, token);
    ctx.syncCombat(room, mapId);
    return;
  }

  if (action.endAction) {
    const sourceKey = itemActionEffectKey(item.id, action.endAction);
    for (const effect of token.effects.filter((entry) => entry.sourceKey === sourceKey)) {
      ctx.manager.removeEffect(room, token, effect.id);
    }
    ctx.emitToken(room, 'token:update', mapId, token);
    ctx.syncCombat(room, mapId);
    return;
  }
}
