import { randomUUID } from 'node:crypto';
import {
  effectFieldsFromDef,
  gridOfMap,
  snapToGrid,
  type AutomationEffect,
  type ConditionKey,
  type EffectInstance,
  type Token,
} from 'shared/domain';
import {
  endsOn,
  isIncapacitated,
  primarySpellcastingAbility,
  sheetProficiencyBonus,
  triggerOn,
} from 'shared/rules';
import { rollDice } from 'shared';
import type { Room } from '../roomTypes';
import { sheetOfToken } from '../room/helpers';
import type { ConnCtx } from './context';
import { pushRollMessage } from './messages';
import { endShapeToken } from './shapeLifecycle';

export interface ApplyEffectArgs {
  sourceKey: string;
  sourceId: string;
  mapId: string;
  effectDef: AutomationEffect;
  target: Token;
  markedId?: string;
  /** СЛ повторного спасброска для `untilSave`-эффектов (Sleep и т.п.). */
  untilSaveDc?: number;
  /** СЛ выпутывания действием (`effectDef.escape`). */
  escapeDc?: number;
  /** Зона-источник (аура): эффект снимается при выходе и окончании зоны. */
  zoneId?: string;
  /** Лимит «1 минута» = 10 раундов (из `def.maxRounds`); null — без лимита. */
  maxRounds?: number | null;
}

/** Накладывает один эффект на токен (заменяя прошлый каст того же источника). */
export function applyEffectTo(ctx: ConnCtx, room: Room, args: ApplyEffectArgs): string {
  const { sourceKey, sourceId, mapId, effectDef, target, markedId, untilSaveDc, escapeDc, zoneId } = args;
  // «Не может получать выгоду» (Shining Smite, Faerie Fire, Aura of Purity):
  // уже активные состояния из списка гаснут вместе с эффектами-источниками (R18).
  if (effectDef.conditionImmunities?.length) {
    removeConditionInstances(ctx, room, mapId, target, effectDef.conditionImmunities);
  }
  // Концентрацию не заменяем: её жизненным циклом управляет clearConcentration
  // (иначе аура зоны, попавшая на своего кастера, снимает якорь концентрации).
  // Перекаст на ту же цель не считаем «спадом» для onEnd (Haste: вялость).
  for (const stale of target.effects.filter(
    (e) => e.sourceKey === sourceKey && e.sourceId === sourceId && !e.concentration
  )) {
    ctx.manager.removeEffect(room, target, stale.id, { triggerEnd: false });
  }
  const effectId = randomUUID();
  let duration = effectDef.duration;
  if (duration.type === 'untilSave' && untilSaveDc !== undefined) duration = { ...duration, dc: untilSaveDc };
  // Skill Empowerment: `$proficiency` = ПБ носителя (экспертиза); при уже имеющейся
  // экспертизе по навыку модификатор не дублируется (RAW).
  const controllerId = ctx.manager.controllerOfToken(room, target);
  const sheet = controllerId ? room.sheets[controllerId] : undefined;
  const modifiers: EffectInstance['modifiers'] = [];
  effectDef.modifiers.forEach((m, i) => {
    let value = m.value;
    if (value === '$proficiency') {
      if (sheet && m.filter?.skill && sheet.skills[m.filter.skill] === 2) return;
      // ПБ листа может быть числом или костью (домашнее правило): берём как есть.
      const raw = sheet?.proficiencyBonus?.trim() ?? '';
      value = raw
        ? /^\d+$/.test(raw)
          ? Number(raw)
          : raw
        : sheet
          ? sheetProficiencyBonus(sheet)
          : 2;
    }
    modifiers.push({
      ...m,
      value,
      id: `${effectId}:m${i}`,
      ...(markedId ? { filter: { ...m.filter, targetId: markedId } } : {}),
    });
  });
  // Heroes' Feast: +2к10 к максимуму HP — бросок один раз при наложении, откат по нему же.
  if (effectDef.maxHpBonus) {
    const roll = rollDice(effectDef.maxHpBonus.dice);
    modifiers.push({
      id: `${effectId}:maxHp`,
      target: 'maxHp',
      mode: 'add',
      value: roll.total,
    });
    const source = ctx.manager.findToken(room, mapId, sourceId);
    pushRollMessage(ctx, room, {
      author: source?.name ?? effectDef.name,
      roll,
      kind: 'heal',
      params: { subject: `${effectDef.name} · ${target.name}` },
    });
  }
  // Пение клинка: `attackAbility` берётся из заклинательной характеристики кастера
  // (лист может выбрать не INT), а не из статического дефа.
  const sourceToken = ctx.manager.findToken(room, mapId, sourceId);
  const sourceSheet = sourceToken ? sheetOfToken(room, sourceToken).sheet : undefined;
  const effectAttackAbility =
    effectDef.attackAbilitySource === 'spellcasting' && sourceSheet
      ? primarySpellcastingAbility(sourceSheet)
      : effectDef.attackAbility;
  const effect: EffectInstance = {
    ...effectFieldsFromDef(effectDef),
    id: effectId,
    name: effectDef.name,
    sourceKey,
    sourceId,
    duration,
    ...(effectAttackAbility ? { attackAbility: effectAttackAbility } : {}),
    ...(args.maxRounds ? { maxRounds: args.maxRounds } : {}),
    modifiers,
    zoneId,
    escape: effectDef.escape
      ? { ...effectDef.escape, dc: escapeDc ?? effectDef.escape.dc ?? 10 }
      : undefined,
    // Bestow Curse («Уклонение»): СЛ спаса в начале хода — СЛ каста.
    turnDodge: effectDef.turnDodge ? { ability: effectDef.turnDodge.ability, dc: untilSaveDc ?? 10 } : undefined,
    banish: effectDef.banish ? { x: target.x, y: target.y } : undefined,
  };
  // Sanctuary: СЛ спасброска атакующего — СЛ каста (передаётся как untilSaveDc).
  const sanctuary = triggerOn(effect, 'targetedByAttack');
  if (sanctuary) sanctuary.save = { ability: 'wis', dc: untilSaveDc ?? 10 };
  const sizeCells = Math.round(Number(effectDef.sizeCells) || 0);
  if (sizeCells > target.cells) {
    const map = ctx.manager.findMap(room, mapId);
    const grid = gridOfMap(map, room.scene.grid);
    const previous = target.cells;
    target.cells = sizeCells;
    target.w = sizeCells * grid.size;
    target.h = sizeCells * grid.size;
    if (grid.snap) {
      target.x = snapToGrid(target.x, grid.offsetX, grid.size, sizeCells);
      target.y = snapToGrid(target.y, grid.offsetY, grid.size, sizeCells);
    }
    effect.size = { cells: sizeCells, previous };
  }
  ctx.manager.applyEffect(room, target, effect);
  // Бонус к максимуму HP: у персонажа он в ресурсах — обновляем панель сразу.
  if (controllerId && (effectDef.maxHpBonus || effectDef.modifiers.some((m) => m.target === 'maxHp'))) {
    ctx.emitResources(room, controllerId);
  }
  // Dominate: цель переходит под контроль источника — фракция меняется, прежняя в эффекте.
  if (effectDef.dominates) {
    const source = ctx.manager.findToken(room, mapId, sourceId);
    if (source) {
      effect.prevFaction = target.faction;
      target.faction = source.faction;
    }
  }
  // Banishment: носитель покидает поле — аура-эффекты зон на нём прекращаются.
  if (effectDef.banish) {
    for (const zoneEffect of target.effects.filter((e) => e.zoneId)) {
      ctx.manager.removeEffect(room, target, zoneEffect.id);
    }
  }
  // Wild Shape/Polymorph оканчиваются от недееспособности (XPHB).
  if (target.shape && isIncapacitated(target.conditions)) {
    endShapeToken(ctx, room, mapId, target);
  }
  if (effectDef.tempHp) {
    const granted = ctx.manager.grantTempHp(room, target, effectDef.tempHp);
    if (granted) effect.tempHpGranted = Math.round(effectDef.tempHp);
    const controllerId = ctx.manager.controllerOfToken(room, target);
    if (controllerId) ctx.emitResources(room, controllerId);
  }
  ctx.emitToken(room, 'token:update', mapId, target);
  return effectId;
}

/**
 * Снимает с токена состояния по ключам (Heal/Lesser/Greater Restoration):
 * состояние снимается вместе с эффектом-источником, у концентрации проверяется якорь.
 * Возвращает имена снятых состояний.
 */
export function removeConditionInstances(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  token: Token,
  keys: ConditionKey[]
): string[] {
  const wanted = new Set(keys);
  const removed = token.conditions.filter((c) => wanted.has(c.key));
  if (!removed.length) return [];
  const effectIds = new Set(removed.map((c) => c.effectId).filter((id): id is string => !!id));
  const removedEffects: EffectInstance[] = [];
  for (const id of effectIds) {
    const effect = token.effects.find((e) => e.id === id);
    if (effect && ctx.manager.removeEffect(room, token, id)) removedEffects.push(effect);
  }
  token.conditions = token.conditions.filter((c) => !wanted.has(c.key));
  // Снятие эффекта-цели: если это была последняя цель каста — концентрация гаснет.
  for (const effect of removedEffects) {
    if (!effect.concentration || !effect.sourceId || !effect.sourceKey) continue;
    ctx.emitChanged(
      room,
      ctx.manager.pruneConcentration(room, effect.sourceId, effect.sourceKey).filter((c) => c.token !== token)
    );
  }
  ctx.emitToken(room, 'token:update', mapId, token);
  return removed.map((c) => c.name);
}

/** Снимает с токена все эффекты, наложенные зоной; true — что-то снято. */
export function removeZoneEffects(ctx: ConnCtx, room: Room, mapId: string, token: Token, zoneId: string): boolean {
  const ids = token.effects.filter((e) => e.zoneId === zoneId).map((e) => e.id);
  if (!ids.length) return false;
  for (const id of ids) ctx.manager.removeEffect(room, token, id);
  ctx.emitToken(room, 'token:update', mapId, token);
  return true;
}

/**
 * Досрочный обрыв эффектов по событию (Invisibility: бросок атаки/применение
 * заклинания/нанесение урона носителем). `onlyIds` — снимок до события: эффекты,
 * наложенные самим событием, не трогаем. Возвращает id снятых эффектов.
 */
export function removeBrokenEffects(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  token: Token,
  event: 'ownAttackRoll' | 'ownSpellCast' | 'ownDamageDealt',
  onlyIds?: Set<string>
): string[] {
  const broken = token.effects.filter((e) => endsOn(e, event) && (!onlyIds || onlyIds.has(e.id)));
  if (!broken.length) return [];
  const anchors = new Set<string>();
  const removed: string[] = [];
  for (const effect of broken) {
    if (!ctx.manager.removeEffect(room, token, effect.id)) continue;
    removed.push(effect.id);
    if (effect.concentration && effect.sourceId && effect.sourceKey) {
      anchors.add(`${effect.sourceId}\n${effect.sourceKey}`);
    }
  }
  for (const anchor of anchors) {
    const [sourceId, sourceKey] = anchor.split('\n');
    if (!sourceId || !sourceKey) continue;
    ctx.emitChanged(
      room,
      ctx.manager.pruneConcentration(room, sourceId, sourceKey).filter((c) => c.token !== token)
    );
  }
  if (removed.length) ctx.emitToken(room, 'token:update', mapId, token);
  return removed;
}
