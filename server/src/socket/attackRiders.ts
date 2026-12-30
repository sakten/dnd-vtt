import { randomUUID } from 'node:crypto';
import {
  abilityMod,
  type AbilityKey,
  type AttackEntry,
  type EffectInstance,
  type Token,
} from 'shared/domain';
import {
  attackRidersFor,
  characterLevel,
  isKenseiAttack,
  martialArtsDie,
  proficiencyBonus,
  superiorityDie,
  type AttackRiderDef,
} from 'shared/rules';
import { parseDiceExpression } from 'shared';
import { controllerIdOfToken, hasResourceFor } from '../rooms';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { applyMasteryChoice, MASTERY_RU, masteryFor } from './masteries';
import { resolveSaveWithReactions } from './saveReactions';
import { markUsedThisTurn, usedThisTurn } from './turnMarks';
import { applyItemOnHitRiders, availableItemOnHitOptions, type ItemOnHitContext } from './itemOnHit';

const RAGE_KEY = 'class:barbarian:rage';
const RECKLESS_KEY = 'class:barbarian:recklessAttack';

/** Ключ метки «наездник уже сработал в этом ходу». */
function riderMark(rider: AttackRiderDef): string {
  return `rider:${rider.id}`;
}

export interface AppliedRiders {
  /** Дополнительное выражение урона ('1d6+5+2'), пустая строка — нет наездников. */
  expr: string;
  /** Сообщения в чат для сработавших наездников. */
  notes: string[];
}

/**
 * Применяет бонусные черты при попадании оружием: условия (ярость/безрассудство/метка),
 * расход ресурса, учёт «раз в ход» скрытой меткой. Вызывается перед броском урона.
 */
export function applyAttackRiders(
  ctx: ConnCtx,
  room: Room,
  attacker: Token,
  mapId: string,
  target?: Token | null,
  activated?: string[],
  attack?: AttackEntry,
  hitCtx?: ItemOnHitContext
): AppliedRiders {
  const cid = controllerIdOfToken(room, attacker);
  const sheet = cid ? room.sheets[cid] : undefined;
  const abilities = ctx.manager.abilitiesForToken(room, attacker) ?? {};
  const parts: string[] = [];
  const notes: string[] = [];

  if (cid && sheet) {
    // Мастерства по выбору (Push/Topple) из того же окна выбора, что и наездники.
    if (attack && target) {
      for (const id of activated ?? []) {
        if (id.startsWith('mastery:')) {
          applyMasteryChoice(ctx, room, mapId, attacker, target, attack, id.slice('mastery:'.length));
        }
      }
    }

    const wisMod = abilityMod((abilities as Partial<Record<string, number>>).wis ?? 10);
    const level = (className: string) => sheet.classes.find((c) => c.className === className)?.level ?? 0;
    const hasEffect = (key: string) => attacker.effects.some((e) => e.sourceKey === key);
    const saveDc = 8 + proficiencyBonus(characterLevel(sheet.classes)) + wisMod;
    // Кэнсэй-оружие: наездники Deft Strike срабатывают только с оружием основной руки.
    const kensei =
      !!attack && isKenseiAttack({ attacks: sheet.attacks, hands: sheet.hands, classes: sheet.classes }, attack);

    for (const rider of attackRidersFor(sheet.classes, sheet.race, sheet.choices)) {
      if (rider.requiresRage && !hasEffect(RAGE_KEY)) continue;
      if (rider.requiresReckless && !hasEffect(RECKLESS_KEY)) continue;
      if (rider.requiresMarker && !hasEffect(rider.requiresMarker)) continue;
      if (rider.kensei && !kensei) continue;
      if (rider.choiceOnHit && !activated?.includes(rider.id)) continue;
      if (!rider.noTurnLimit && usedThisTurn(room, mapId, riderMark(rider))) continue;
      if (rider.resourceKey && !hasResourceFor(room, cid, rider.resourceKey, rider.resourceAmount ?? 1)) continue;

      const expr = typedRiderExpression(riderExpression(rider, level, abilities), rider.damageType);
      if (!expr && !rider.save && !rider.conditionOnHit && !rider.targetEffect) continue;
      if (expr) {
        try {
          parseDiceExpression(expr);
        } catch {
          // Выражение — данные каталога; битое не применяем и не роняем атаку целиком.
          console.error(`Некорректное выражение наездника ${rider.id}: ${expr}`);
          continue;
        }
      }

      if (rider.resourceKey) {
        ctx.manager.spendResource(room, cid, rider.resourceKey, rider.resourceAmount ?? 1);
        ctx.emitResources(room, cid);
      }
      if (expr) parts.push(expr);
      notes.push(expr ? `${attacker.name}: ${rider.name} (+${expr})` : `${attacker.name}: ${rider.name}`);
      if (!rider.noTurnLimit) {
        // Метка-активатор (Vex и подобные) снимается вместе с расходом «раз в ход».
        if (rider.requiresMarker) {
          for (const effect of attacker.effects.filter((e) => e.sourceKey === rider.requiresMarker)) {
            ctx.manager.removeEffect(room, attacker, effect.id);
          }
          ctx.emitToken(room, 'token:update', mapId, attacker);
        }
        markUsedThisTurn(ctx, room, mapId, riderMark(rider));
      }
      if (rider.save && target) applyRiderSave(ctx, room, mapId, attacker, target, rider, saveDc);
      if (rider.conditionOnHit && target) applyRiderCondition(ctx, room, mapId, attacker, target, rider);
      if (rider.targetEffect && target) applyRiderTargetEffect(ctx, room, mapId, attacker, target, rider);
    }
  }
  // Райдеры попадания предметов в руке (Staff of Striking/Withering/Thunder and Lightning).
  const items = applyItemOnHitRiders(ctx, room, mapId, attacker, target, activated, hitCtx);
  if (items.parts.length) parts.push(...items.parts);
  notes.push(...items.notes);
  return { expr: parts.join('+'), notes };
}

/** Состояние цели без спасброска (Кувырок холма). */
function applyRiderCondition(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  attacker: Token,
  target: Token,
  rider: AttackRiderDef
): void {
  const def = rider.conditionOnHit;
  if (!def) return;
  const id = randomUUID();
  ctx.manager.applyEffect(room, target, {
    id,
    name: rider.name,
    sourceKey: `rider:${rider.id}`,
    sourceId: attacker.id,
    duration: def.duration ?? { type: 'endOfTurn', of: 'target' },
    modifiers: [],
    conditions: [def.condition],
  });
  ctx.emitToken(room, 'token:update', mapId, target);
}

/** Временный эффект цели (Холод мороза: −10 фт скорости). */
function applyRiderTargetEffect(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  attacker: Token,
  target: Token,
  rider: AttackRiderDef
): void {
  const def = rider.targetEffect;
  if (!def) return;
  const id = randomUUID();
  ctx.manager.applyEffect(room, target, {
    id,
    name: def.name,
    sourceKey: `rider:${rider.id}`,
    sourceId: attacker.id,
    duration: def.duration,
    modifiers: def.modifiers.map((m, i) => ({ ...m, id: `${id}:m${i}` })),
    ...(def.conditions?.length ? { conditions: def.conditions } : {}),
    ...(def.endsOnConditions?.length ? { endsOnConditions: def.endsOnConditions } : {}),
    ...(def.consumeOnIncomingAttack ? { consumeOnIncomingAttack: true } : {}),
  });
  ctx.emitToken(room, 'token:update', mapId, target);
}

/** Выбранные в окне наездники атакующего (choiceOnHit) с оплачиваемым ресурсом. */
export interface ChoiceRider {
  id: string;
  name: string;
  resourceKey?: string;
  resourceAmount?: number;
  iconKey?: string;
  /** Группа взаимоисключающих пунктов (варианты одного райдера предмета с разным числом зарядов). */
  group?: string;
  /** Требует бонусное действие (для последовательного окна выбора). */
  bonusAction?: boolean;
}

export function availableChoiceRiders(
  ctx: ConnCtx,
  room: Room,
  attacker: Token,
  attack?: AttackEntry,
  hitCtx?: ItemOnHitContext
): ChoiceRider[] {
  const cid = controllerIdOfToken(room, attacker);
  const sheet = cid ? room.sheets[cid] : undefined;
  const out: ChoiceRider[] = [];
  if (cid && sheet) {
    const mapId = ctx.manager.locateToken(room, attacker.id)?.mapId ?? null;
    const kensei =
      !!attack && isKenseiAttack({ attacks: sheet.attacks, hands: sheet.hands, classes: sheet.classes }, attack);
    for (const rider of attackRidersFor(sheet.classes, sheet.race, sheet.choices)) {
      if (!rider.choiceOnHit) continue;
      if (rider.kensei && !kensei) continue;
      if (!rider.noTurnLimit && usedThisTurn(room, mapId, riderMark(rider))) continue;
      if (rider.resourceKey && !hasResourceFor(room, cid, rider.resourceKey, rider.resourceAmount ?? 1)) continue;
      out.push({
        id: rider.id,
        name: rider.name,
        resourceKey: rider.resourceKey,
        resourceAmount: rider.resourceAmount,
        iconKey: rider.iconKey ?? rider.id,
      });
    }
    // Мастерства Push/Topple: правило «you can» — выбор игрока, отдельный пункт окна.
    if (attack) {
      const mastery = masteryFor(ctx, room, attacker, attack);
      if (mastery === 'Push' || mastery === 'Topple') {
        out.push({ id: `mastery:${mastery}`, name: `${MASTERY_RU[mastery] ?? mastery} (мастерство)` });
      }
    }
  }
  out.push(...availableItemOnHitOptions(ctx, room, attacker, attack, hitCtx));
  return out;
}

/** Типизирует выражение наездника: `1d6+2` → `1d6radiant+2radiant`. */
function typedRiderExpression(expr: string, damageType: string | undefined): string {
  if (!expr || !damageType) return expr;
  return expr
    .split('+')
    .map((term) => `${term.trim()}${damageType}`)
    .join('+');
}

function riderExpression(
  rider: AttackRiderDef,
  level: (className: string) => number,
  abilities: Partial<Record<AbilityKey, number>>
): string {
  const parts: string[] = [];
  if (rider.rageDamageDice) parts.push(level('barbarian') >= 9 ? '3d6' : '2d6');
  if (rider.dice) parts.push(rider.dice);
  if (rider.superiorityDice) parts.push(`1d${superiorityDie(level('fighter'))}`);
  if (rider.martialArtsDice) parts.push(`1d${martialArtsDie(level('monk'))}`);
  if (rider.halfLevelBonus) {
    const flat = Math.ceil(level(rider.halfLevelBonus) / 2);
    if (flat) parts.push(String(flat));
  }
  if (rider.abilityBonus) {
    const mod = abilityMod(abilities[rider.abilityBonus] ?? 10);
    if (mod) parts.push(String(mod));
  }
  return parts.join('+');
}

/** Спасбросок цели от наездника (Ошеломляющий удар): провал — условие, успех — скорость ×1/2. */
function applyRiderSave(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  attacker: Token,
  target: Token,
  rider: AttackRiderDef,
  dc: number
): void {
  const save = rider.save;
  if (!save) return;
  resolveSaveWithReactions(
    ctx,
    room,
    mapId,
    {
      target,
      ability: save.ability,
      dc,
      opts: { conditionsAutoFail: true, condition: save.condition },
      author: attacker.name,
      subject: `${rider.name} · ${target.name}`,
      damageExpected: false,
    },
    (state) => {
      const id = randomUUID();
      const effect: EffectInstance = state.success
        ? {
            id,
            name: `${rider.name}: успех`,
            sourceKey: `rider:${rider.id}`,
            sourceId: attacker.id,
            duration: { type: 'endOfTurn', of: 'source' },
            modifiers: [{ id: `${id}:m0`, target: 'speed', mode: 'multiply', value: 0.5 }],
          }
        : {
            id,
            name: rider.name,
            sourceKey: `rider:${rider.id}`,
            sourceId: attacker.id,
            duration: { type: 'endOfTurn', of: 'source' },
            modifiers: [],
            conditions: [save.condition],
          };
      ctx.manager.applyEffect(room, target, effect);
      ctx.emitToken(room, 'token:update', mapId, target);
    }
  );
}


