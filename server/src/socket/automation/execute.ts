import {
  gridOfMap,
  type AttackBurst,
  type AutomationDef,
  type AutomationEffect,
  type AutomationUtility,
  type Token,
} from 'shared/domain';
import {
  altitudeDiffers,
  areaContainsPoint,
  attackRollParts,
  autoCrit,
  collectAttackSources,
  combineRollParts,
  d20Expr,
  damageRollParts,
  distanceWithAltitude,
  exhaustionRollPenalty,
  gridDistanceFeet,
  isHigh,
  hasCondition,
  hostileTokens,
  EMPOWERED_SPELL_KEY,
  SEEKING_SPELL_KEY,
  INNATE_SORCERY_ID,
  isBanished,
  isSurrounded,
  knownMetamagic,
  saveNoDamage,
  seesInvisible,
  seesHidden,
  sideMatches,
  sourcesCounts,
  spellLeap,
  takenDamageParts,
  tokensNearFeet,
  withRollParts,
  type SpellStats,
} from 'shared/rules';
import { isCriticalFail, parseDiceExpression, rollDice, type DiceRollResult } from 'shared';
import type { ConnCtx } from '../context';
import type { Room } from '../../roomTypes';
import { gridSizeOfMap, sheetOfToken } from '../../rooms';
import { creatureTypeOf } from '../../room/actor';
import { applyDamage, singleDamageType } from '../damage';
import { consumeAttackRollEffects, consumeIncomingAttackEffects } from '../masteries';
import { attackDamageRoll, attackHitRoll, type WeaponDamageMods } from '../../room/attackMath';
import { attackUnseen } from '../../room/vision';
import { fail } from '../errors';
import { removeConditionInstances } from '../effectsApply';
import { applyForcedMovement } from '../force';
import { removeTokenCompletely } from '../tokenRemove';
import { executeTeleport } from '../teleport';
import { emitSpellFx, emitWeaponAttackFx, isStrikeAutomation } from '../fx';
import { pushRollMessage } from '../messages';
import { misdirectCheck } from '../misdirect';
import { spellClassFor } from '../spellStats';
import { createAttackWindowChain, offerDamageReactions } from '../reactions/windows';
import { openRedirectWindow } from '../reactions/features';
import { maybeRollAnim } from '../rollAnim';
import { runSummon, familiarCannotAttack } from '../summons';
import { applyPolymorphForm } from '../shapeLifecycle';
import { applyWallPush, createZoneFromDef } from '../zones';
import { offerLeap } from '../leaps';
import { offerEmpoweredDamage } from '../empowered';
import { offerSpellfire, spellfireOptions } from '../spellfire';
import { offerSeekingReroll } from '../seeking';
import { fireHitByAttack } from '../triggerDamage';
import { acAfterMods } from '../../room/attackMath';
import {
  anchorConcentration,
  applyEffectLight,
  applyMaxHpFromDamage,
  applyResult,
  applyTargetEffects,
  dropConcentration,
  lifeHealing,
  proficiencyFor,
  resolveDiceExpression,
  tokensAround,
  withSpellAbilityMod,
  type AutomationInput,
  type AutomationRun,
} from './core';
import { dispatchKind } from './dispatch';
import {
  applyDefEffects,
  applyUtility,
  openSaveWindow,
  rollTargetSaveFor,
  type TargetSave,
} from './handlers';
import { resolveSaveWithReactions } from '../saveReactions';

/**
 * Всплеск вокруг цели: спас и урон по всем существам в радиусе (Ice Knife —
 * независимо от попадания; Hail of Thorns/Lightning Arrow — райдер смайта).
 */
export function runBurst(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  attacker: Token,
  center: Token,
  source: { key: string; name: string },
  burst: AttackBurst,
  stats: SpellStats | null,
  author: string,
  primaryDamage?: number
): void {
  const save = burst.save;
  if (!save) return;
  const map = ctx.manager.findMap(room, mapId);
  if (!map) return;
  const grid = gridOfMap(map, room.scene.grid);
  const targets = tokensNearFeet(map.tokens, center, burst.rangeFeet, grid.size).filter(
    (t) => (burst.includePrimary === true || t.id !== center.id) && !isBanished(t)
  );
  if (!targets.length) return;
  const shareDamage =
    burst.shareOfPrimary !== undefined
      ? Math.max(0, Math.floor((primaryDamage ?? 0) * burst.shareOfPrimary))
      : undefined;
  if (shareDamage !== undefined && shareDamage <= 0) return;
  const dice = shareDamage !== undefined ? String(shareDamage) : burst.dice;
  const def: AutomationDef = {
    key: source.key,
    name: source.name,
    resolution: 'save',
    save: { ability: save.ability, half: save.half !== false },
    ...(dice ? { damage: { dice, types: [burst.damageType] } } : {}),
  };
  executeAutomation(ctx, { caster: attacker, mapId, def, targets, stats, author });
}

/**
 * Thunder Step: спас и урон по существам у покинутой точки (после телепорта).
 * `departure` — подошва кастера до перемещения (мутируется `executeTeleport`).
 */
function applyLeavingBurst(
  ctx: ConnCtx,
  room: Room,
  input: AutomationInput,
  burst: NonNullable<AutomationUtility['fromBurst']>,
  departure: { x: number; y: number; w: number; h: number }
): void {
  const map = ctx.manager.findMap(room, input.mapId);
  if (!map) return;
  const grid = gridOfMap(map, room.scene.grid);
  const targets = tokensNearFeet(map.tokens, departure, burst.feet, grid.size).filter((t) => !isBanished(t));
  if (!targets.length) return;
  const def: AutomationDef = {
    key: input.def.key,
    name: input.def.name,
    resolution: 'save',
    save: burst.save,
    ...(burst.damage ? { damage: burst.damage } : {}),
  };
  executeAutomation(ctx, { ...input, def, targets });
}

/**
 * Empowered Spell: одно окно переброса за каст. Возвращает true, если окно открыто
 * (урон применит `resume` после ответа), иначе вызывает `resume` синхронно.
 */
/** Совпадения на всех кубах урона заклинания (апкаст может быть отдельными термами). */
function duplicateSpellDice(roll: DiceRollResult, expression: string | null, sides: number): boolean {
  if (!expression) return false;
  let terms = roll.dice.length;
  try {
    terms = Math.min(terms, parseDiceExpression(expression).dice.length);
  } catch {
    // Битая формула — проверяем весь бросок, чтобы не потерять отскок.
  }
  const values: number[] = [];
  for (const die of roll.dice.slice(0, terms)) {
    if (die.sides === sides && die.sign === 1) values.push(...die.values);
  }
  return values.length > 1 && new Set(values).size < values.length;
}

function withEmpoweredDamage(
  run: AutomationRun,
  roll: DiceRollResult | undefined,
  expression: string | null,
  resume: (roll: DiceRollResult | undefined) => void
): boolean {
  const state = run.empowered;
  if (!state || state.offered || state.used || run.healing || !roll || !expression) return false;
  const opened = offerEmpoweredDamage(run.ctx, {
    room: run.room,
    mapId: run.mapId,
    caster: run.caster,
    spellName: run.def.name,
    roll,
    spellExpression: expression,
    abilities: run.abilities,
    ability: run.stats?.ability,
    resume: (next, used) => {
      state.offered = true;
      if (used) state.used = true;
      resume(next);
    },
  });
  if (opened) state.offered = true;
  return opened;
}

/**
 * Fueled Spellfire: окно выбора костей хитов после попадания/спасброска, но до
 * броска урона. Кости добавляются к выражению урона (`+ 1d8radiant`), поэтому
 * входят в один бросок, а не кидаются отдельно.
 */
function withSpellfireDamage(
  run: AutomationRun,
  expression: string,
  resume: (expr: string) => void
): boolean {
  if (!run.spellfire || run.healing || run.spellfireOffered) return false;
  run.spellfireOffered = true;
  return offerSpellfire({
    ctx: run.ctx,
    room: run.room,
    mapId: run.mapId,
    caster: run.caster,
    def: run.def,
    variant: run.variant,
    onResolve: (dice) => resume(dice ? `${expression} + ${dice}` : expression),
  });
}

/** Атака заклинанием (лучи/снаряды): попадание, урон, эффекты на попадании. `true` — бросок атаки состоялся. */
function runWeaponAttacks(run: AutomationRun, stats: SpellStats): boolean {
  const { ctx, room, def, caster, mapId, targets, author, abilities, expression, subject, damageType, adv, count } = run;
  if (!def.attack) return false;
  const { rangeType, advantageInZone } = def.attack;
  const castMap = ctx.manager.findMap(room, mapId);
  const gridSize = castMap ? gridSizeOfMap(castMap) : 50;
  const leap = run.leap;
  /** Цель, на уроне которой выпали совпавшие d8 (Chromatic Orb), — ждёт отскок. */
  let leapFrom: Token | null = null;
  const penalty = exhaustionRollPenalty(caster.conditions);
  // Число атак: у целевых заклинаний (Steel Wind Strike, `def.targets`) — одна атака
  // на выбранную цель; у снарядов (Eldritch Blast) — `count`, как раньше.
  const rays = def.targets ? Math.min(count, Math.max(1, targets.length)) : count;
  // Высоко ↔ земля: melee-атаки заклинанием невозможны.
  if (rangeType === 'melee' && targets.some((target) => altitudeDiffers(caster, target))) {
    fail(ctx, 'attackOutOfReach', { feet: 15 });
    return false;
  }

  /** Конец последовательности: телепорт после атак (Steel Wind Strike). */
  let finished = false;
  /** Был ли хотя бы один бросок атаки (для действий, привязанных к выстрелу: луч Wall of Light). */
  let rolled = false;
  const casterSheet = sheetOfToken(room, caster).sheet;
  const sorcererSpell = !!casterSheet && spellClassFor(casterSheet, def.key) === 'sorcerer';
  const attackerEffects = sorcererSpell
    ? caster.effects
    : caster.effects.filter((effect) => effect.sourceKey !== INNATE_SORCERY_ID);
  const finishSequence = () => {
    if (finished) return;
    finished = true;
    const after = () => {
      if (run.teleportTo) executeTeleport(ctx, room, mapId, caster, run.teleportTo);
    };
    // Отскок Chromatic Orb: спрашиваем цель после урона, только пока есть бюджет.
    const from = leapFrom;
    if (from && leap && leap.used < leap.budget) {
      leapFrom = null;
      const opened = offerLeap(ctx, {
        room,
        mapId,
        caster,
        from,
        spellKey: def.key,
        spellName: def.name,
        leapsLeft: leap.budget - leap.used,
        feet: leap.feet,
        hitIds: leap.hitIds,
        resume: (target) => {
          if (!target) {
            after();
            return;
          }
          leap.used += 1;
          leap.hitIds.add(target.id);
          const nextRun: AutomationRun = {
            ...run,
            targets: [target],
            count: 1,
            subject: `${run.subject} · отскок`,
          };
          // Метамагия оплачена/выбрана на каст один раз. Если Empowered/Seeking
          // ещё НЕ использованы, разрешаем предложить их на отскоке снова.
          if (nextRun.empowered && !nextRun.empowered.used) {
            nextRun.empowered = { ...nextRun.empowered, offered: false };
          }
          if (nextRun.seeking && !nextRun.seekingUsed) nextRun.seekingOffered = false;
          runWeaponAttacks(nextRun, stats);
        },
      });
      if (opened) return;
    }
    after();
  };

  /**
   * Каждый луч/снаряд бьёт свою цель (если задана), иначе — последнюю/первую.
   * Окна реакций приостанавливают резолв, поэтому лучи — рекурсивная
   * последовательность: следующий запускается из resume окна.
   */
  const resolveRay = (i: number, forcedTarget?: Token): void => {
    if (i >= rays) return finishSequence();
    const target = forcedTarget ?? targets[i] ?? targets[targets.length - 1] ?? targets[0];
    if (!target) return resolveRay(i + 1);
    // Цель считается выбранной этой раздачей даже при промахе: повторный отскок на неё нельзя.
    if (leap) leap.hitIds.add(target.id);
    const label = rays > 1 ? `${subject} (${i + 1}/${rays})` : subject;
    const effectCtx = {
      rangeType,
      attackType: rangeType,
      attackerType: creatureTypeOf(room, caster),
      targetType: creatureTypeOf(room, target),
      // Эффекты с filter.targetId (Vex и подобные) — против конкретной цели.
      targetId: target.id,
      // Отвлекающий удар: преимущество только от атак не-источника.
      attackerId: caster.id,
      // Заклинательные атаки — не оружие (Innate Sorcery: преимущество только им).
      weapon: false,
    } as const;
    const effectParts = attackRollParts(caster.effects, target.effects, effectCtx, abilities);
    // Состояния/невидимость и авто-крит — как в оружейной атаке (общие ядра attackResolve).
    const unseen = castMap ? attackUnseen(room, caster, target, castMap) : undefined;
    const distance = castMap
      ? distanceWithAltitude(gridDistanceFeet(caster, target, gridSize), caster, target)
      : 0;
    // Дальнобойная атака заклинанием в упор: враг в соседней клетке — помеха (как у оружия).
    const adjacentEnemy =
      !!castMap &&
      castMap.tokens.some(
        (t) =>
          t.id !== caster.id &&
          hostileTokens(caster, t) &&
          distanceWithAltitude(gridDistanceFeet(caster, t, gridSize), caster, t) <= 5
      );
    // Опциональное правило «Окружение»: преимущество смежным врагам окружённой цели.
    const surrounded =
      !!castMap &&
      room.optionalRules.surrounded &&
      distance <= 5 &&
      hostileTokens(caster, target) &&
      isSurrounded({
        target,
        tokens: castMap.tokens,
        grid: { size: gridSize, offsetX: castMap.grid.offsetX, offsetY: castMap.grid.offsetY },
        walls: castMap.walls,
        bounds: { width: castMap.width, height: castMap.height },
      });
    const sources = collectAttackSources({
      explicit: adv,
      attackerConditions: caster.conditions,
      targetConditions: target.conditions,
      rangeType,
      forcedDisadvantage: rangeType === 'ranged' && adjacentEnemy,
      forcedDisadvantageCode: 'adjacent',
      effectMode: effectParts.mode,
      attackerEffects,
      targetEffects: target.effects,
      effectContext: effectCtx,
      abilities,
      includeTarget: true,
      attackerHigh: isHigh(caster),
      targetHigh: isHigh(target),
      unseenTarget: unseen?.unseenTarget,
      unseenAttacker: unseen?.unseenAttacker,
      surrounded,
      attackerSeesInvisible: seesInvisible(caster.effects),
      targetSeesInvisible: seesInvisible(target.effects),
      attackerSeesHidden: seesHidden(caster, distance),
      targetSeesHidden: seesHidden(target, distance),
    });
    // Storm Sphere: цель внутри сферы-источника действия — преимущество броска атаки.
    if (advantageInZone && run.zoneId && castMap) {
      const zone = castMap.zones?.find((z) => z.id === run.zoneId);
      const areaGrid = { size: gridSize, offsetX: castMap.grid.offsetX, offsetY: castMap.grid.offsetY };
      if (zone && areaContainsPoint(zone.area, zone.origin, zone.direction ?? null, target, areaGrid)) {
        sources.push({ side: 'advantage', kind: 'rule', key: 'insideZone' });
      }
    }
    const { advantage, disadvantage } = sourcesCounts(sources);
    const attackCtx = { rangeType, attackType: rangeType, weapon: false } as const;
    const ac = ctx.manager.acForToken(room, target, attackCtx);
    const rollHit = () =>
      attackHitRoll({
        attackExpr: withRollParts(d20Expr(stats.attack), { flat: effectParts.flat, dice: effectParts.dice }),
        advCount: advantage,
        disCount: disadvantage,
        penalty,
        critMin: 20,
        targetAc: ac,
        autoCrit: autoCrit(target.conditions, distance, rangeType),
      });
    let hit = rollHit();
    rolled = true;
    pushRollMessage(ctx, room, {
      author,
      roll: hit.hitRoll,
      kind: 'attack',
      params: {
        subject: label,
        hit: hit.hitSuccess ? 'hit' : 'miss',
        penalty: penalty || undefined,
        sources: sources.length ? sources : undefined,
      },
      crit: hit.crit,
    });
    // Природные/оружейные способности монстров: анимация удара с исходом броска.
    if (castMap && isStrikeAutomation(def)) {
      emitWeaponAttackFx(ctx, {
        mapId,
        attacker: caster,
        target,
        name: def.name,
        rangeType,
        ...(damageType ? { damageType } : {}),
        outcome: hit.hitSuccess ? (hit.crit ? 'crit' : 'hit') : 'miss',
      });
    }
    // Seeking Spell: переброс не автоматический — после промаха спрашиваем в окне решения ниже.
    // Лучи/снаряды: анимируем d20 только для первого, иначе анимации перебивают друга.
    if (rays === 1 || i === 0) maybeRollAnim(ctx, hit.hitRoll);
    // Отвлекающий удар: следующая чужая атака по цели потратила преимущество.
    consumeIncomingAttackEffects(ctx, room, mapId, target, caster);
    // Одноразовые эффекты «следующая атака» (Sap/Vex/Zephyr/хук 15) сгорают и на заклинательной атаке.
    const consumed = consumeAttackRollEffects(ctx, room, mapId, caster, target);
    const consumedEffects = consumed.effects;
    const consumedRider = consumed.rider;

    const windowPlan = { attacker: caster, attackerMapId: mapId, target, targetMapId: mapId, damageType, rangeType };
    const nextRay = () => resolveRay(i + 1);
    /** После броска луча: взрыв осколка (Ice Knife) — и следующий луч. */
    const afterRay = (hit: boolean, primaryDamage?: number, rayTarget: Token = target) => {
      if (def.burst && (!def.burst.onHitOnly || hit)) {
        runBurst(ctx, room, mapId, caster, rayTarget, def, def.burst, stats, author, primaryDamage);
      }
      nextRay();
    };
    const afterHitFor = (rayTarget: Token) => (primaryDamage?: number) => afterRay(true, primaryDamage, rayTarget);
    /** Промах: Melf's Acid Arrow брызжет половиной первичного урона. */
    const afterMissFor = (rayTarget: Token = target) => () => {
      if (def.halfOnMiss && expression) {
        applyResult(run, rayTarget, rollDice(expression), { halve: true, subject: label });
      }
      afterRay(false, undefined, rayTarget);
    };

    /** Урон и эффекты луча; выполняется после окон и возможного Empowered Spell. */
    const applyRayHit = (
      mods: WeaponDamageMods,
      done: (primaryDamage?: number) => void,
      rayTarget: Token = target
    ) => {
      // Реакция предмета «принять удар на себя»: урон/эффекты идут носителю-защитнику.
      const taken = mods.takeHit ? ctx.manager.findToken(room, mods.takeHit.mapId, mods.takeHit.tokenId) : undefined;
      const hitTarget = taken ?? rayTarget;
      const hitMapId = taken && mods.takeHit ? mods.takeHit.mapId : mapId;
      const effectiveCrit = hit.crit && !mods.negateCrit;
      // Mirror Image: попадание может принять образ вместо цели.
      if (misdirectCheck(ctx, room, hitMapId, hitTarget, caster)) return done();
      // Событие hitByAttack: ответные эффекты цели (Магия проклятия) — до урона.
      fireHitByAttack(ctx, room, hitMapId, caster, hitTarget, (input) => applyDamage(ctx, input));
      const damageParts = expression
        ? combineRollParts([
            damageRollParts(
              // Потраченные на этот бросок одноразовые эффекты ещё участвуют в уроне этой атаки.
              [...caster.effects, ...consumedEffects],
              {
                rangeType,
                attackType: rangeType,
                damageType,
                targetId: hitTarget.id,
                weapon: false,
                attackerType: creatureTypeOf(room, caster),
                targetType: creatureTypeOf(room, hitTarget),
              },
              abilities
            ),
            // Доп. урон по цели от атак кастера (Spirit Shroud: цель под аурой).
            takenDamageParts(hitTarget.effects, caster.id),
            ...(consumedRider
              ? [{ flat: 0, dice: [`${consumedRider.dice}${consumedRider.damageType}`] }]
              : []),
          ])
        : undefined;
      const finishHit = (finalRoll: DiceRollResult | undefined) => {
        const applied = finalRoll
          ? applyResult(run, hitTarget, finalRoll, { subject: label, crit: effectiveCrit, mods })
          : undefined;
        // Отражение атак: удар полностью погашен — окно перенаправления.
        if (finalRoll && mods.redirect && finalRoll.total <= (mods.flatReduction ?? 0)) {
          openRedirectWindow(
            ctx,
            room,
            hitMapId,
            { attacker: caster, attack: { rangeType, damageType } },
            mods.redirect,
            { onDone: done }
          );
          return;
        }
        if (applied?.applied) {
          offerDamageReactions(ctx, room, hitMapId, hitTarget, caster, { amount: applied.amount, damageType });
        }
        const continueAfterSave = (saved: boolean) => {
          if (saved) return done();
          applyTargetEffects(run, hitTarget, stats);
          if (def.force) applyForcedMovement(ctx, room, hitMapId, caster, hitTarget, def.force);

          // Chromatic Orb: совпадение граней d8 на всех кубах заклинания (включая апкаст).
          if (
            finalRoll &&
            leap &&
            leap.used < leap.budget &&
            duplicateSpellDice(finalRoll, expression, leap.diceSides)
          ) {
            leapFrom = hitTarget;
          }
          done(finalRoll?.total);
        };
        if (def.save && (def.effects?.length || def.force) && stats) {
          resolveSaveWithReactions(
            ctx,
            room,
            hitMapId,
            {
              target: hitTarget,
              ability: def.save.ability,
              dc: stats.dc,
              opts: {
                conditionsAutoFail: true,
                condition: def.effects?.[0]?.conditions?.[0],
                magical: true,
                ...(run.heightened === true && hitTarget.id === targets[0]?.id ? { disadvantage: true } : {}),
              },
              author,
              subject: `${def.name} · ${hitTarget.name}`,
              damageExpected: false,
            },
            (save) => continueAfterSave(save.success)
          );
          return;
        }
        continueAfterSave(false);
      };
      const rollAndContinue = (expr: string | null) => {
        const damageRoll = expr ? attackDamageRoll(expr, damageParts, effectiveCrit) : undefined;
        // Empowered Spell: переброс кубов заклинания до применения урона и проверки отскока.
        if (expr && withEmpoweredDamage(run, damageRoll, expr, finishHit)) return;
        finishHit(damageRoll);
      };
      // Fueled Spellfire: кости хитов входят в тот же бросок урона, что и заклинание.
      if (expression && withSpellfireDamage(run, expression, rollAndContinue)) return;
      rollAndContinue(expression);
    };

    /**
     * Окна после броска: попадание → защитные реакции → урон; Щит превратил
     * попадание в промах → окно промаха (+10/вдохновение) → снова попадание.
     * Специфика заклинания (Seeking, Empowered, лучи, отскок) — в колбэках.
     */
    /** Бонус окна промаха уже превращал промах в попадание в этой цепочке. */
    let bonusGranted = false;
    /**
     * Конец промаха: рикошет (Brittle Bone) — выбор другого враждебного существа
     * в 15 фт от исходной цели и новая атака; иначе прежнее поведение.
     */
    const finishMiss = (naturalMiss: boolean, missTarget: Token = target) => {
      const fallback = () => (naturalMiss ? afterMissFor(missTarget)() : afterRay(false, undefined, missTarget));
      const attack = def.attack;
      const redirect = attack?.redirectOnMiss;
      if (!attack || !redirect || run.redirectOffered || rays !== 1) {
        fallback();
        return;
      }
      run.redirectOffered = true;
      const opened = offerLeap(ctx, {
        room,
        mapId,
        caster,
        from: missTarget,
        spellKey: def.key,
        spellName: def.name,
        leapsLeft: 1,
        feet: redirect.feet,
        hitIds: new Set<string>(),
        reason: 'miss',
        hostileOnly: true,
        resume: (next) => {
          if (!next) {
            fallback();
            return;
          }
          const redirectDef: AutomationDef = {
            key: def.key,
            name: def.name,
            resolution: 'attack',
            attack: { rangeType: attack.rangeType },
            damage: { dice: redirect.dice, types: [redirect.damageType] },
          };
          runWeaponAttacks(
            {
              ...run,
              def: redirectDef,
              targets: [next],
              count: 1,
              subject: `${subject} · рикошет`,
              expression: redirect.dice,
              damageType: redirect.damageType,
              leap: undefined,
              teleportTo: undefined,
              // Seeking — один раз за каст и не на рикошет (решение владельца).
              seeking: undefined,
              seekingOffered: true,
            },
            stats
          );
        },
      });
      if (!opened) fallback();
    };
    const chain = createAttackWindowChain({
      ctx,
      room,
      plan: windowPlan,
      crit: () => hit.crit,
      fumble: () => isCriticalFail(hit.hitRoll),
      ac: (targetNow) => ctx.manager.acForToken(room, targetNow, attackCtx),
      recheckAc: (mods, targetNow) => acAfterMods(ctx.manager.acForToken(room, targetNow, attackCtx), mods),
      canOpenHitWindows: () => !!castMap,
      onMissBonus: () => {
        bonusGranted = true;
      },
      reroll: (spec, rerollTarget) => {
        const bonus = Math.max(0, Math.round(spec.bonus ?? 0));
        const next = attackHitRoll({
          attackExpr: withRollParts(d20Expr(stats.attack), { flat: effectParts.flat, dice: effectParts.dice }),
          advCount: advantage + (spec.advantage ? 1 : 0),
          disCount: disadvantage,
          penalty: penalty + bonus,
          critMin: 20,
          targetAc: ctx.manager.acForToken(room, rerollTarget, attackCtx),
          autoCrit: autoCrit(rerollTarget.conditions, distance, rangeType),
        });
        hit = next;
        pushRollMessage(ctx, room, {
          author,
          roll: next.hitRoll,
          kind: 'attack',
          params: {
            subject: `${label} · переброс`,
            hit: next.hitSuccess ? 'hit' : 'miss',
            penalty: penalty + bonus || undefined,
            sources: sources.length ? sources : undefined,
          },
          crit: next.crit,
        });
        if (rays === 1 || i === 0) maybeRollAnim(ctx, next.hitRoll);
        return {
          total: next.hitRoll.total + penalty + bonus,
          crit: next.crit,
          fumble: isCriticalFail(next.hitRoll),
          hit: next.hitSuccess === true,
        };
      },
      onHit: (mods, hitTarget) => {
        if (hitTarget) applyRayHit(mods, afterHitFor(hitTarget), hitTarget);
      },
      onMiss: (miss, missTarget) => {
        // Melf's Acid Arrow: половина урона при промахе; Щит, погасивший исходное
        // попадание без окна промаха, урона не даёт (прежнее поведение).
        finishMiss(miss.windowOpened || !miss.negatedByHitWindow || bonusGranted, missTarget ?? target);
      },
    });

    // Промах: сначала решение Seeking Spell (переброс d20 за 1 ОЧ), затем окно реакций.
    if (hit.hitSuccess === false) {
      if (run.seeking && !run.seekingOffered && !run.seekingUsed) {
        const opened = offerSeekingReroll(ctx, {
          room,
          mapId,
          caster,
          spellName: def.name,
          targetName: target.name,
          attackTotal: hit.hitRoll.total + penalty,
          targetAc: ac,
          resume: (use) => {
            if (!ctx.getRoom()) return;
            if (use) {
              run.seekingUsed = true;
              hit = rollHit();
              pushRollMessage(ctx, room, {
                author,
                roll: hit.hitRoll,
                kind: 'attack',
                params: {
                  subject: `${label} · Наводящееся заклинание`,
                  hit: hit.hitSuccess ? 'hit' : 'miss',
                  penalty: penalty || undefined,
                  sources: sources.length ? sources : undefined,
                },
                crit: hit.crit,
              });
              if (rays === 1 || i === 0) maybeRollAnim(ctx, hit.hitRoll);
              if (hit.hitSuccess) {
                chain.hit(hit.hitRoll.total + penalty);
                return;
              }
            }
            chain.miss(hit.hitRoll.total + penalty, ac);
          },
        });
        if (opened) {
          run.seekingOffered = true;
          return;
        }
      }
      chain.miss(hit.hitRoll.total + penalty, ac);
      return;
    }

    // Попадание: окно защитных реакций цели и защитников-союзников.
    chain.hit(hit.hitRoll.total + penalty);
  };

  resolveRay(0);
  return rolled;
}

/** Перемещение цели способностью без броска (нет атаки/сейва): сразу. */
function applyAutoForce(run: AutomationRun, target: Token): void {
  if (run.def.force) applyForcedMovement(run.ctx, run.room, run.mapId, run.caster, target, run.def.force);
}

/** Способность без атаки и сейва: урон и эффекты срабатывают сразу. */
function runAutoAbility(run: AutomationRun, stats: SpellStats | null): void {
  const { targets, expression } = run;
  if (!expression) {
    for (const target of targets) {
      applyTargetEffects(run, target, stats);
      applyAutoForce(run, target);
    }
    return;
  }
  const rollAll = (expr: string) => {
    const jobs = targets.map((target, i) => ({ target, roll: rollDice(i === 0 ? expr : expression) }));
    const applyAll = () => {
      for (const job of jobs) {
        applyResult(run, job.target, job.roll);
        applyTargetEffects(run, job.target, stats);
        applyAutoForce(run, job.target);
      }
    };
    const first = jobs[0];
    if (first && withEmpoweredDamage(run, first.roll, expr, (next) => {
      if (next) first.roll = next;
      applyAll();
    })) return;
    applyAll();
  };
  if (targets.length && withSpellfireDamage(run, expression, rollAll)) return;
  rollAll(expression);
}

/** Божественная искра: союзник лечится, враждебная цель — спасбросок и урон (половина при успехе). */
function runHealOrDamage(run: AutomationRun, stats: SpellStats): void {
  const { def, caster, targets, abilities, proficiency } = run;
  if (!def.save || !def.heal || !def.damage) return;
  const healExpr = resolveDiceExpression(def.heal, abilities, proficiency);
  const damageExpr = resolveDiceExpression(def.damage, abilities, proficiency);
  const process = (index: number): void => {
    const target = targets[index];
    if (!target) return;
    const hostile = hostileTokens(caster, target);
    const targetExpr = hostile ? damageExpr : healExpr;
    if (!targetExpr) {
      process(index + 1);
      return;
    }
    const roll = rollDice(targetExpr);
    const finish = (saved = false, damageBearer?: { token: Token }): void => {
      if (hostile && saved && (!def.save!.half || saveNoDamage(target.effects))) {
        process(index + 1);
        return;
      }
      const halve = hostile ? saved && !saveNoDamage(target.effects) : undefined;
      const damageTarget = hostile && !saved && damageBearer ? damageBearer.token : target;
      applyResult(run, damageTarget, roll, {
        kind: hostile ? 'damage' : 'heal',
        ...(halve !== undefined && { halve }),
      });
      process(index + 1);
    };
    if (hostile) {
      resolveSaveWithReactions(
        run.ctx,
        run.room,
        run.mapId,
        {
          target,
          ability: def.save!.ability,
          dc: stats.dc,
          opts: {
            conditionsAutoFail: true,
            condition: def.effects?.[0]?.conditions?.[0],
            magical: true,
          },
          author: run.author,
          subject: `${def.name} · ${target.name}`,
          damageExpected: true,
        },
        (save) => finish(save.success, save.damageBearer)
      );
      return;
    }
    finish();
  };
  process(0);
}

/** Life Transference: кастер получает неуменьшаемый урон, цель лечится на долю от него. */
function runLifeTransfer(run: AutomationRun): void {
  const { ctx, room, def, caster, mapId, targets, expression, author } = run;
  if (!expression) return;
  const factor = def.lifeTransfer?.factor ?? 2;
  const roll = rollDice(expression);
  pushRollMessage(ctx, room, {
    author,
    roll,
    kind: 'damage',
    params: { subject: `${def.name}: ${caster.name}`, damageType: run.damageType },
  });
  const self = applyDamage(ctx, {
    target: caster,
    mapId,
    amount: roll.total,
    damageType: run.damageType,
    unreducible: true,
  });
  const heal = Math.max(0, Math.round(self.amount * factor));
  for (const target of targets) {
    if (heal <= 0) continue;
    // Лечение — обычной картой в чате (не системной строкой).
    applyDamage(ctx, {
      target,
      mapId,
      amount: heal,
      kind: 'heal',
      roll: rollDice(String(heal)),
      author,
      params: { subject: `${def.name}: ${caster.name} → ${target.name}` },
    });
  }
}

/** Спасбросок по площади: один бросок урона, половина при успехе; эффекты — при провале. */
function runSave(run: AutomationRun, stats: SpellStats): void {
  const { ctx, room, def, caster, targets, abilities, expression } = run;
  if (!def.save) return;
  // Enervation: успех — отдельный бросок `successDamage` (не половина общего).
  const successExpr = def.successDamage ? resolveDiceExpression(def.successDamage, abilities, run.proficiency) : null;
  const rollParts = damageRollParts(caster.effects, { damageType: run.damageType, weapon: false }, abilities);
  // Один бросок урона на всё заклинание (5e: AoE кидает урон один раз). При
  // `successDamage` бросок свой на каждую цель: успех и провал — разные кости.
  // Бросок делаем до спасбросков (прежний порядок), но показываем/предлагаем
  // Empowered только если урон кому-то реально пойдёт (см. `damageRelevant`).
  let damageRoll: DiceRollResult | null = null;
  let damageExpr = expression ?? '';
  if (!run.spellfire && expression && !successExpr && targets.length > 0) {
    damageRoll = rollDice(withRollParts(expression, rollParts));
  }
  // Negative Energy Flood: нежить спас не бросает — вместо урона получает половину броска врем. хитами.
  const undeadIds = def.undeadTempHp
    ? new Set(targets.filter((t) => creatureTypeOf(room, t) === 'undead').map((t) => t.id))
    : new Set<string>();
  const saves: TargetSave[] = [];
  const half = def.save.half;
  const combatAdvantage = !!def.saveAdvantageInCombat && ctx.manager.combatOf(room, run.mapId)?.active === true;
  const careful = new Set(run.carefulIds ?? []);
  for (const target of targets) {
    if (undeadIds.has(target.id)) continue;
    // Careful Spell: защищённое существо автоматически проходит спасбросок и не получает урон.
    if (careful.has(target.id)) continue;
    const save = rollTargetSaveFor(
      run.ctx,
      run.room,
      def,
      run.author,
      target,
      stats,
      def.save.ability,
      combatAdvantage,
      run.heightened === true && saves.length === 0
    );
    saves.push(save);
  }
  const applyAll = () => {
    let shaped = false;
    if (damageRoll && undeadIds.size) {
      for (const target of targets) {
        if (!undeadIds.has(target.id)) continue;
        const amount = Math.floor(damageRoll.total / 2);
        if (amount <= 0) continue;
        run.ctx.manager.grantTempHp(run.room, target, amount);
        const cid = run.ctx.manager.controllerOfToken(run.room, target);
        if (cid) run.ctx.emitResources(run.room, cid);
        run.ctx.emitToken(run.room, 'token:update', run.mapId, target);
        run.ctx.systemMessage(run.room, {
          code: 'automation.tempHp',
          params: { name: run.caster.name, feature: def.name, targets: `${target.name} +${amount} врем. HP` },
        });
      }
    }
    for (const save of saves) {
      // Dispel Evil and Good: провал — существо уходит на родной план (без возврата).
      if (run.def.banishOnFail && !save.success) {
        ctx.systemMessage(room, { code: 'automation.banishHome', params: { name: save.target.name } });
        removeTokenCompletely(run.ctx, run.room, run.mapId, save.target);
        continue;
      }
      if (!save.success) applyTargetEffects(run, save.target, stats);
      // Polymorph: провалившийся сейв превращается в выбранного зверя (концентрация — до конца).
      if (run.def.shape && !save.success) {
        shaped = applyPolymorphForm(run.ctx, run.room, run.mapId, run.caster, save.target, run.shapeForm, run.def.key) || shaped;
      }
      if (run.def.force && !save.success) {
        applyForcedMovement(run.ctx, run.room, run.mapId, run.caster, save.target, run.def.force);
      }
      if (!damageRoll && !successExpr) continue;
      if (save.success && saveNoDamage(save.target.effects)) continue;
      const damageBearer = !save.success && save.damageBearer ? save.damageBearer.token : undefined;
      const damageTarget = damageBearer ?? save.target;
      if (successExpr) {
        const expr = save.success ? successExpr : expression;
        if (!expr) continue;
        const roll = rollDice(withRollParts(expr, rollParts));
        pushRollMessage(ctx, room, {
          author: run.author,
          roll,
          kind: 'damage',
          params: { subject: `${run.subject} · ${save.target.name}`, damageType: run.damageType },
        });
        applyResult(run, damageTarget, roll, { silent: true });
        continue;
      }
      if (save.success && !half) continue;
      applyResult(run, damageTarget, damageRoll!, {
        halve: save.success,
        silent: true,
        onResolved: (result) => {
          // Harm: провал спасброска снижает максимум HP на фактически полученный урон.
          if (def.maxHpFromDamage && !save.success && result.applied && result.amount > 0) {
            applyMaxHpFromDamage(run, damageTarget, result.amount);
          }
        },
      });
    }
    // Вспышка вокруг каждой цели (ветка спасброска): независимо от исхода её сейва.
    if (run.def.burst) {
      for (const target of targets) {
        runBurst(run.ctx, run.room, run.mapId, run.caster, target, run.def, run.def.burst, stats, run.author);
      }
    }
    // Self-эффекты «только при провале» (Enervation: повтор действием).
    const failed = saves.some((save) => !save.success);
    const onFailSelf = (def.effects ?? []).filter((e) => e.to === 'self' && e.selfOnFail);
    if (failed && onFailSelf.length) {
      for (const effectDef of onFailSelf) {
        applyEffectLight(run.ctx, run.room, run.mapId, {
          sourceKey: def.key,
          sourceId: caster.id,
          mapId: run.mapId,
          effectDef,
          target: caster,
          maxRounds: def.maxRounds,
          untilSaveDc: stats.dc,
          escapeDc: stats.dc,
        });
      }
      if (def.concentration) anchorConcentration(run.ctx, run.room, caster, run.mapId, def);
    }
    // Форма — не эффект: якорь концентрации на кастере нужен для проверки уроном и снятия.
    if (run.def.concentration && shaped) anchorConcentration(run.ctx, run.room, run.caster, run.mapId, run.def);
  };
  /** Показывать бросок урона и предлагать Empowered: урон кому-то реально пойдёт. */
  let damageRelevant = false;
  const applyWithReroll = () => {
    if (damageRelevant && damageRoll && withEmpoweredDamage(run, damageRoll, damageExpr, (next) => {
      if (next) damageRoll = next;
      if (damageRoll) {
        pushRollMessage(ctx, room, {
          author: run.author,
          roll: damageRoll,
          kind: run.healing ? 'heal' : 'damage',
          params: { subject: run.subject, damageType: run.damageType },
        });
      }
      applyAll();
    })) return;
    if (damageRelevant && damageRoll) {
      pushRollMessage(ctx, room, {
        author: run.author,
        roll: damageRoll,
        kind: run.healing ? 'heal' : 'damage',
        params: { subject: run.subject, damageType: run.damageType },
      });
    }
    applyAll();
  };
  // Fueled Spellfire спрашиваем после спасбросков (и вдохновения), но до броска урона:
  // игрок уже видит, кто провалил спас, и кости хитов входят в общий бросок.
  const afterSaves = () => {
    const needsDamage = !!expression && !successExpr && targets.length > 0;
    const willDamage = saves.some((save) => !save.success || (half && !saveNoDamage(save.target.effects)));
    // Negative Energy Flood: нежить не бросает спас и получает половину броска
    // временными хитами — бросок нужен, даже если никто не получает урон.
    damageRelevant = needsDamage && (willDamage || undeadIds.size > 0);
    const rollAndApply = (expr: string) => {
      // Без Spellfire урон уже брошен заранее; здесь докатываем только его вариант.
      if (needsDamage && run.spellfire && damageRelevant) {
        damageExpr = expr;
        damageRoll = rollDice(withRollParts(expr, rollParts));
      }
      applyWithReroll();
    };
    if (needsDamage && willDamage && withSpellfireDamage(run, expression!, rollAndApply)) return;
    rollAndApply(expression ?? '');
  };
  if (openSaveWindow(ctx, room, run.mapId, stats.dc, def.name, saves, afterSaves)) return;
  afterSaves();
}

/** Массовая цель без области (Mass Healing Word): каждая выбранная цель — один раз. */
function runMultiTarget(run: AutomationRun): void {
  const { def, targets, expression } = run;
  if (!def.targets || !expression) return;
  const chosen = targets.slice(0, Math.max(1, def.targets));
  const rollAll = (firstExpr: string) => {
    const jobs = chosen.map((target, i) => ({ target, roll: rollDice(i === 0 ? firstExpr : expression) }));
    const applyAll = () => {
      for (const job of jobs) {
        applyResult(run, job.target, job.roll);
        applyAutoForce(run, job.target);
      }
    };
    const first = jobs[0];
    if (first && withEmpoweredDamage(run, first.roll, firstExpr, (next) => {
      if (next) first.roll = next;
      applyAll();
    })) return;
    applyAll();
  };
  if (chosen.length && withSpellfireDamage(run, expression, rollAll)) return;
  rollAll(expression);
}

/** Одиночная цель (или повтор той же): по броску урона/лечения на цель. */
function runSingleTargets(run: AutomationRun): void {
  const { targets, subject, expression, count } = run;
  if (!expression) return;
  const rollAll = (firstExpr: string) => {
    const jobs: { target: Token; label: string; roll: DiceRollResult }[] = [];
    for (let i = 0; i < count; i++) {
      const target = targets[i] ?? targets[targets.length - 1] ?? targets[0];
      if (!target) continue;
      const label = count > 1 ? `${subject} (${i + 1}/${count})` : subject;
      jobs.push({ target, label, roll: rollDice(i === 0 ? firstExpr : expression) });
    }
    const applyAll = () => {
      for (const job of jobs) {
        applyResult(run, job.target, job.roll, { subject: job.label });
        applyAutoForce(run, job.target);
      }
    };
    const first = jobs[0];
    if (first && withEmpoweredDamage(run, first.roll, firstExpr, (next) => {
      if (next) first.roll = next;
      applyAll();
    })) return;
    applyAll();
  };
  if (targets.length && withSpellfireDamage(run, expression, rollAll)) return;
  rollAll(expression);
}

export function executeAutomation(ctx: ConnCtx, input: AutomationInput): { attackRolled?: boolean } | undefined {
  const room = ctx.getRoom();
  if (!room) return;
  const { caster, def, mapId, stats, author } = input;
  // Черты без выбора целей (Изгнание нежити): цели собираются по радиусу от кастера.
  const rawTargets = def.autoTargets
    ? tokensAround(
        ctx,
        room,
        mapId,
        caster,
        def.autoTargets.feet,
        def.autoTargets.side,
        def.autoTargets.includeSelf === true
      )
    : input.targets;
  // Фильтр по отношению к кастеру (Conjure Woodland Beings: только враги).
  const sided = def.side ? rawTargets.filter((t) => sideMatches(caster, t, def.side!)) : rawTargets;
  // Состояния-исключения автоцелей (Драконий клич: оглохшие не слышат).
  const excluded = def.autoTargets?.excludeConditions;
  const audible = excluded?.length
    ? sided.filter((t) => !excluded.some((condition) => hasCondition(t.conditions, condition)))
    : sided;
  // Типы-исключения (Command: нежить) — такие цели пропускаются, каст может уйти впустую.
  const targets = def.excludeCreatureTypes?.length
    ? audible.filter((t) => !def.excludeCreatureTypes!.includes(creatureTypeOf(room, t) ?? ''))
    : audible;

  const abilities = ctx.manager.abilitiesForToken(room, caster);
  const proficiency = proficiencyFor(ctx, room, caster);
  const expression = withSpellAbilityMod(resolveDiceExpression(def.damage ?? def.heal, abilities, proficiency), def, stats);
  const kind = dispatchKind(def, { hasStats: !!stats, hasExpression: !!expression });

  if (kind === 'utility') {
    // Utility-концентрация (Far Step и подобные) тоже снимает прошлую концентрацию.
    if (def.concentration) dropConcentration(ctx, room, caster);
    // Thunder Step: вспышка в покинутой точке — сразу после телепорта кастера/пассажира.
    const leavingBurst = def.utility?.kind === 'teleport' ? def.utility.fromBurst : undefined;
    const departure = leavingBurst ? { x: caster.x, y: caster.y, w: caster.w, h: caster.h } : null;
    applyUtility(ctx, { ...input, targets });
    // Far Step: телепорт при касте + выданное бонусное действие (эффект на кастера).
    if (def.effects?.length) applyDefEffects(ctx, { ...input, targets });
    if (leavingBurst && departure) applyLeavingBurst(ctx, room, input, leavingBurst, departure);
    return;
  }

  // Фамильяр (Find Familiar) не атакует без Pact of the Chain — ни оружием, ни способностью.
  if (def.attack && familiarCannotAttack(caster)) {
    fail(ctx, 'familiarNoAttack', { name: caster.name });
    return;
  }

  // Косметический эффект применения: клиент рисует по этому событию (в т.ч. зоны/ауры).
  emitSpellFx(
    ctx,
    {
      caster,
      mapId,
      def,
      origin: input.origin ?? null,
      direction: input.direction ?? null,
      area: input.area ?? def.area ?? null,
    },
    targets
  );

  // Новая концентрация: прошлые эффекты и зоны снимаются до создания новой зоны.
  if (def.concentration) dropConcentration(ctx, room, caster);

  // Призыв: спавн токенов по шаблону каталога (скейл круга/кастера, владелец-контролёр).
  if (kind === 'summon' && def.summon) {
    runSummon(ctx, {
      caster,
      mapId,
      level: def.summon.level ?? input.manual?.castLevel ?? 1,
      def: def.summon,
      stats,
      origin: input.origin ?? null,
      ...(input.summonKey ? { summonKey: input.summonKey } : {}),
      spellKey: def.key,
    });
    if (def.concentration) anchorConcentration(ctx, room, caster, mapId, def);
    return;
  }

  // Зона создаётся независимо от мгновенного payload'а (спас/урон/эффекты — сразу).
  // Для ауры на источнике и зон «в своей клетке» (Cordon) точка берётся с кастера.
  const zoneOrigin =
    input.origin ??
    (def.zone?.anchor === 'source' || def.zone?.origin === 'self' ? { x: caster.x, y: caster.y } : null);
  // Тонкая стена при появлении выталкивает разрезанных существ на выбранную сторону (до зоны).
  if (def.zone?.wall && zoneOrigin) {
    applyWallPush(ctx, room, caster, mapId, def.zone, {
      path: input.path,
      origin: input.origin,
      direction: input.direction,
      side: input.pushSide ?? undefined,
    });
  }
  if (def.zone && zoneOrigin) {
    createZoneFromDef(ctx, { caster, mapId, def, stats, origin: zoneOrigin, direction: input.direction, path: input.path });
  }

  if (kind === 'effect') {
    applyDefEffects(ctx, { ...input, targets });
    // Снятие состояний при касте (Protection from Poison): независимо от эффекта.
    if (def.endConditions?.length) {
      for (const target of targets) removeConditionInstances(ctx, room, mapId, target, def.endConditions);
    }
    return;
  }

  // Self-эффекты не-effect резолвов (Vampiric Touch, Sunbeam, Conjure Woodland Beings):
  // один раз на кастера + якорь концентрации (зоны/эффекты живут до её снятия).
  // `selfOnFail` (Enervation) — отложены до провала спасброска в runSave.
  const selfEffects = (def.effects ?? []).filter((e) => e.to === 'self' && !e.selfOnFail);
  if (selfEffects.length) {
    for (const effectDef of selfEffects) {
      applyEffectLight(ctx, room, mapId, {
        sourceKey: def.key,
        sourceId: caster.id,
        mapId,
        effectDef,
        target: caster,
        maxRounds: def.maxRounds,
        untilSaveDc: stats?.dc,
        escapeDc: stats?.dc,
      });
    }
    if (def.concentration) anchorConcentration(ctx, room, caster, mapId, def);
  }

  // Зонная концентрация: якорь на кастере, если его ещё нет (self-эффекты ставят выше).
  // Без этого зона с целевыми эффектами (Web, Wall of Light) гасла при первом движении.
  if (def.zone && def.concentration && !caster.effects.some((e) => e.concentration && e.sourceKey === def.key)) {
    anchorConcentration(ctx, room, caster, mapId, def);
  }

  const leapSpec = def.attack ? spellLeap(def.key) : undefined;
  const casterSheet = sheetOfToken(room, caster).sheet;
  const empowered =
    input.manual?.castLevel !== undefined &&
    !!casterSheet &&
    knownMetamagic(casterSheet.choices).includes(EMPOWERED_SPELL_KEY);
  // Seeking Spell — не выбор до каста, а окно при промахе: предлагаем его
  // автоматически любому sorcerer'у, который знает метамагию и имеет ОЧ.
  const seeking =
    input.seeking === true ||
    (input.manual?.castLevel !== undefined &&
      !!def.attack &&
      !!casterSheet &&
      knownMetamagic(casterSheet.choices).includes(SEEKING_SPELL_KEY));
  const run: AutomationRun = {
    ctx,
    room,
    caster,
    def,
    mapId,
    targets,
    author,
    abilities,
    stats,
    proficiency,
    // Ученик жизни / Целитель-благословенный: бонус к лечению заклинанием с ячейкой.
    healing: !!def.heal,
    healMods: lifeHealing(room, caster, def, input.manual?.castLevel),
    expression,
    subject: `${caster.name} — ${def.name}`,
    adv: input.advantage === 'a' || input.advantage === 'd' ? input.advantage : undefined,
    damageType: singleDamageType(def.damage?.types),
    count: Math.max(1, def.count ?? 1),
    ...(input.summonKey ? { shapeForm: input.summonKey } : {}),
    ...(input.bonusDamages?.length ? { bonusDamages: input.bonusDamages } : {}),
    ...(input.variant ? { variant: input.variant } : {}),
    // Fueled Spellfire — только для кастов заклинаний (у классовых способностей castLevel нет).
    ...(input.manual?.castLevel !== undefined &&
    !!expression &&
    !def.heal &&
    !!spellfireOptions(room, mapId, caster, def, input.variant)
      ? { spellfire: true }
      : {}),
    ...(seeking ? { seeking: true } : {}),
    ...(input.carefulIds?.length ? { carefulIds: [...input.carefulIds] } : {}),
    ...(input.heightened ? { heightened: true } : {}),
    ...(input.zoneId ? { zoneId: input.zoneId } : {}),
    ...(def.teleportAfter && input.origin ? { teleportTo: input.origin } : {}),
    ...(leapSpec
      ? {
          leap: {
            budget: Math.max(1, input.manual?.castLevel ?? 1),
            used: 0,
            hitIds: new Set(targets.map((t) => t.id)),
            feet: leapSpec.feet,
            diceSides: leapSpec.diceSides,
          },
        }
      : {}),
    ...(empowered ? { empowered: { offered: false, used: false } } : {}),
  };

  if (kind === 'lifeTransfer') {
    runLifeTransfer(run);
    return;
  }
  if (kind === 'attack') return { attackRolled: runWeaponAttacks(run, stats!) };
  if (kind === 'healOrDamage') {
    runHealOrDamage(run, stats!);
    return;
  }
  if (kind === 'save') {
    runSave(run, stats!);
    return;
  }
  if (kind === 'auto') {
    runAutoAbility(run, stats);
    return;
  }

  if (kind === 'manual') {
    // Ручные спеллы «ведёт мастер» (Charm Monster/Compulsion): каст вешает плашку;
    // действия направления — скрытым эффектом на кастере (концентрация — на нём же).
    if (def.byDesign && targets.length) {
      const chipEffect: AutomationEffect = {
        name: def.name,
        duration: def.concentration ? { type: 'concentration' } : { type: 'permanent' },
        ...(def.concentration ? { concentration: true } : {}),
        to: 'targets',
        modifiers: [],
        ...(def.chip ? { conditions: [def.chip] } : {}),
      };
      for (const target of targets) {
        applyEffectLight(ctx, room, mapId, {
          sourceKey: def.key,
          sourceId: caster.id,
          mapId,
          effectDef: chipEffect,
          target,
        });
      }
      let anchorId: string | undefined;
      if (def.chipActions?.length) {
        anchorId = applyEffectLight(ctx, room, mapId, {
          sourceKey: def.key,
          sourceId: caster.id,
          mapId,
          effectDef: {
            name: def.name,
            duration: def.concentration ? { type: 'concentration' } : { type: 'permanent' },
            ...(def.concentration ? { concentration: true } : {}),
            to: 'self',
            modifiers: [],
            actions: def.chipActions,
            hidden: true,
          },
          target: caster,
        });
      }
      if (def.concentration) {
        if (anchorId) ctx.manager.setConcentration(room, mapId, caster, anchorId);
        else anchorConcentration(ctx, room, caster, mapId, def);
      }
    }
    if (def.zone) return; // зона уже создана; отдельного сообщения не нужно
    const level = input.manual?.level;
    const detail = input.manual?.description?.[0] ? `\n${input.manual.description[0]}` : '';
    const params = { name: caster.name, feature: def.name, detail };
    if (level === undefined) ctx.systemMessage(room, { code: 'automation.manual', params });
    else if (level === 0) ctx.systemMessage(room, { code: 'automation.manualCantrip', params });
    else
      ctx.systemMessage(room, {
        code: 'automation.manualLevel',
        params: { ...params, level: input.manual?.castLevel ?? level },
      });
    return;
  }

  if (kind === 'multi') {
    runMultiTarget(run);
    return;
  }
  runSingleTargets(run);
}
