import {
  choiceSpellGrants,
  featSpellGrants,
  grantedSpells,
  hasCondition,
  hasManeuver,
  maxCastableLevel,
  raceSpellGrants,
  reactionFeatures,
  reactionSpellTrigger,
  restrictionsFor,
  seesInvisible,
  shapeAllowsSpellcast,
  type Token,
} from 'shared';
import type { Room } from '../../roomTypes';
import { isDmViewer } from '../../room/roles';
import type { ConnCtx } from '../context';
import { findSpell } from '../../spells';
import { controllerIdOfToken, hasResourceFor, sheetOfToken, withinFeet } from '../../rooms';
import { attackUnseen } from '../../room/vision';

export interface ReactionChoice {
  tokenId: string;
  mapId: string;
  optionId: string | null;
}

/** Кто контролирует токен (игроки), иначе — все DM-зрители (в тестовом режиме все). */
export function audienceOf(ctx: ConnCtx, room: Room, mapId: string, token: Token): string[] {
  const byControl = room.players
    .filter((p) => ctx.manager.playerControlsToken(room, mapId, p.id, token))
    .map((p) => p.id);
  if (byControl.length) return byControl;
  return room.players.filter((p) => isDmViewer(room, p.id)).map((p) => p.id);
}

/**
 * Видит ли наблюдатель цель — гейт офферов реакций «по существу, которое видишь»:
 * стены/тьма/сенсы общим расчётом атак, плюс состояние «невидим» (без See Invisibility).
 */
export function reactionCanSee(ctx: ConnCtx, room: Room, mapId: string, viewer: Token, target: Token): boolean {
  const map = ctx.manager.findMap(room, mapId);
  if (!map) return false;
  if (hasCondition(target.conditions, 'invisible') && !seesInvisible(viewer.effects)) return false;
  return !attackUnseen(room, viewer, target, map).unseenTarget;
}

/** Гейт оффера реакции: в пределах `feet` (если задано) и цель видна наблюдателю. */
export function reactionOfferAllowed(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  viewer: Token,
  target: Token,
  feet?: number
): boolean {
  if (feet !== undefined && !withinFeet(room, viewer, target, feet)) return false;
  return reactionCanSee(ctx, room, mapId, viewer, target);
}

export function reactionSlotFree(manager: ConnCtx['manager'], room: Room, mapId: string, token: Token): boolean {
  if (restrictionsFor(token.conditions, token.effects).noReactions) return false;
  const turn = manager.turnStateFor(room, mapId, token);
  return !turn || !turn.reactionUsed;
}

/** Заклинания токена: лист персонажа/выданные или список статблока. */
export function knownSpellKeys(room: Room, token: Token): string[] {
  const { sheet } = sheetOfToken(room, token);
  if (sheet) {
    const keys = new Set<string>();
    for (const s of sheet.spells) keys.add(s.key);
    for (const g of grantedSpells(sheet.classes)) keys.add(g.key);
    for (const g of featSpellGrants(sheet.choices)) keys.add(g.key);
    for (const g of choiceSpellGrants(sheet.choices)) keys.add(g.key);
    for (const g of raceSpellGrants(sheet.race)) keys.add(g.key);
    return [...keys];
  }
  return token.statblock?.spellcasting?.spells ?? [];
}

/** Ключ оплачиваемого заряда бесплатного каста фита (Magic Initiate) под заклинание. */
export function featFreeCastKey(room: Room, token: Token, spellKey: string): string | undefined {
  const { sheet } = sheetOfToken(room, token);
  const cid = controllerIdOfToken(room, token);
  if (!sheet || !cid) return undefined;
  const grant = featSpellGrants(sheet.choices).find((g) => g.key === spellKey && g.level > 0);
  if (!grant) return undefined;
  const key = `${grant.className}:freeCast`;
  const item = room.resources[cid]?.resources.find((r) => r.key === key);
  return item && item.current > 0 ? key : undefined;
}

export function spellPayable(room: Room, token: Token, spellLevel: number, spellKey: string): boolean {
  const cid = controllerIdOfToken(room, token);
  if (cid) {
    const spell = findSpell(spellKey, room);
    if (!spell) return false;
    if (maxCastableLevel(spell, room.resources[cid] ?? null) >= spellLevel) return true;
    // Magic Initiate: заряд бесплатного каста того же заклинания 1 круга.
    return !!featFreeCastKey(room, token, spellKey);
  }
  const spell = findSpell(spellKey, room);
  if (!spell) return false;
  return maxCastableLevel(spell, null, token.statblock?.spellcasting?.slots) >= spellLevel;
}

/** Есть ли у токена оплачиваемый спец-вариант реакции (для решения «окно или авто-OA»). */
export function hasPayableSpecial(manager: ConnCtx['manager'], room: Room, mapId: string, token: Token): boolean {
  if (!reactionSlotFree(manager, room, mapId, token)) return false;
  const { controllerId: cid, sheet } = sheetOfToken(room, token);
  // В форме зверя реакционных кастов нет (кроме Beast Spells, друид 18+) — остаются только черты.
  if (shapeAllowsSpellcast(token.shape, sheet?.classes)) {
    for (const key of knownSpellKeys(room, token)) {
      const trigger = reactionSpellTrigger(key);
      const spell = findSpell(key, room);
      if (trigger && spell && spellPayable(room, token, spell.level, key)) return true;
    }
  }
  // Реакционные черты (Рипост, Парирование, Невероятное уклонение…) — тоже варианты:
  // окно открываем, чтобы игрок мог отказаться от OA и сохранить реакцию.
  if (!cid || !sheet) return false;
  return reactionFeatures(sheet.classes, sheet.race).some(
    (def) =>
      !def.selfOnly &&
      (!def.requiresManeuver || hasManeuver(sheet.choices, def.requiresManeuver)) &&
      (!def.resourceKey || hasResourceFor(room, cid, def.resourceKey, def.resourceAmount ?? 1))
  );
}

/** Токен, выбравший вариант в окне реакции. */
export function choiceToken(ctx: ConnCtx, room: Room, choice: ReactionChoice): Token | null {
  return ctx.manager.findToken(room, choice.mapId, choice.tokenId);
}

export function classLevelOf(room: Room, token: Token, className: string): number {
  const { sheet } = sheetOfToken(room, token);
  return sheet?.classes.find((c) => c.className === className)?.level ?? 0;
}

/** Максимум костей 'NdM' — проверка, сможет ли бонус к AC спасти от попадания. */
export function diceMax(expr?: string): number {
  const match = expr?.match(/^\s*(\d+)d(\d+)\s*$/);
  return match ? Number(match[1]) * Number(match[2]) : 0;
}
