import {
  gridOfMap,
  sizeAtMost,
  type ErrorPayload,
  type MetamagicCast,
  type Spell,
  type Token,
} from 'shared/domain';
import {
  altitudeDiffers,
  automationDamageTypes,
  automationForSpell,
  CAREFUL_SPELL_KEY,
  CAT_SPRING_KEY,
  cellNearTargetFeet,
  creatureTargetIssue,
  crossesWalls,
  EXTENDED_SPELL_KEY,
  extendAutomation,
  metamagicRangeFeet,
  elementalAffinityBonus,
  HEIGHTENED_SPELL_KEY,
  distanceWithAltitude,
  gridDistanceFeet,
  handOf,
  hasInvocation,
  INVOCATION_PACT_KEYS,
  isThinWallSpell,
  loadoutOf,
  nearestTarget,
  passengerIssue,
  pointCell,
  polymorphFormIssue,
  SEEKING_SPELL_KEY,
  silencedByZones,
  spellCastArea,
  spellIsSelf,
  spellWeaponEntry,
  SUBTLE_SPELL_KEY,
  TRANSMUTED_SPELL_KEY,
  transmuteAutomation,
  tokenVisibleFrom,
  wallPathIssue,
  wallsWithZones,
  weaponContextOf,
  type SpellStats,
} from 'shared/rules';
import type { Room } from '../roomTypes';
import { actorStats, creatureTypeOf } from '../room/actor';
import { sheetOfToken } from '../room/helpers';
import type { ConnCtx } from './context';
import { executeAutomation } from './automation';
import { catSpringIssue } from './catSpringIssue';
import { runBladeCantrip } from './bladeCantrips';
import { summonEntry, summonFormIssue, hasFreeSummonSpot } from './summons';
import { polymorphMaxCr, shapePlacementIssue } from './shapeLifecycle';
import { teleportIssue } from '../room/teleport';
import { dispellableEffects, zoneSpellLevel } from '../room/dispel';

export interface SpellCastInput {
  caster: Token;
  mapId: string;
  spell: Spell;
  castLevel: number;
  characterLevel: number;
  /** Боевые характеристики кастера; null — нет заклинательной характеристики. */
  stats: SpellStats | null;
  targets: Token[];
  advantage?: 'a' | 'd';
  /** Выбранная метамагия при касте (эффекты Subtle/Distant/Transmuted уже учтены). */
  metamagic?: MetamagicCast;
  /** Цели собраны из области (origin уже проверен вызывающим). */
  area?: boolean;
  /** Точка/направление каста (для создания зон). */
  origin?: { x: number; y: number } | null;
  direction?: { x: number; y: number } | null;
  /** Тонкая стена цепочкой панелей (Wall of Ice): узлы пути. */
  path?: { x: number; y: number }[];
  /** Тонкая стена: сторона выталкивания разрезанных существ. */
  pushSide?: 'a' | 'b';
  /** Выбранная форма призыва (Find Familiar). */
  summonKey?: string;
  /** Вариант заклинания (Dragon's Breath: тип урона выдоха). */
  variant?: string;
  /** Выбор состояния для снятия (Lesser/Greater Restoration). */
  condition?: string;
  /** Scatter: точки назначения по целям. */
  placements?: { targetId: string; x: number; y: number }[];
  /** Dispel Magic: id зоны-цели (заклинание на карте). */
  dispelZoneId?: string;
  /** Телепорт с пассажиром (Dimension Door, Thunder Step). */
  passengerId?: string;
  author: string;
}

/** Проверка возможности накладывания (до списания ячейки/слота). */
export function validateSpellCast(room: Room, input: SpellCastInput): ErrorPayload | undefined {
  const { caster, spell } = input;
  // Cat's Spring: цель проверяется от точки прыжка, а не от текущей позиции.
  if (spell.key === CAT_SPRING_KEY) return catSpringIssue(room, input);
  const invocations = sheetOfToken(room, caster).sheet?.invocations;
  const def = automationForSpell(spell, {
    castLevel: input.castLevel,
    characterLevel: input.characterLevel,
    spellMod: input.stats?.mod,
    invocations,
  });
  const targets = input.targets.filter((t) => !!t);
  const hasRoll = !!(def.damage || def.heal);

  // Молчание (Silence, Jallarzi): под зоной нельзя кастовать с вербальным компонентом.
  const silenceMap = room.scene.maps.find((m) => m.id === input.mapId);
  if (
    silenceMap &&
    input.metamagic?.key !== SUBTLE_SPELL_KEY &&
    silencedByZones(spell, caster, silenceMap.zones, gridOfMap(silenceMap, room.scene.grid), silenceMap.walls)
  ) {
    return { code: 'silenced' };
  }

  // Тонкая стена цепочкой (Wall of Ice): непрерывность, 45°, лимит и дистанция каждой панели.
  if (isThinWallSpell(spell.key) && input.path?.length) {
    const map = room.scene.maps.find((m) => m.id === input.mapId);
    const grid = gridOfMap(map, room.scene.grid);
    const issue = wallPathIssue(input.path, spell.key, caster, grid, metamagicRangeFeet(spell, invocations, input.metamagic?.key));
    if (issue?.code === 'outOfRange') return { code: 'outOfRange', params: { feet: issue.feet ?? 0 } };
    if (issue) return { code: 'wallPathBad' };
    return undefined;
  }

  // Зона от точки без режима области (Faithful Hound): точка в пределах дистанции и видна кастеру.
  if (def.zone && def.zone.origin === 'point' && input.origin && !input.area) {
    const map = room.scene.maps.find((m) => m.id === input.mapId);
    const grid = gridOfMap(map, room.scene.grid);
    const feet = (Math.hypot(input.origin.x - caster.x, input.origin.y - caster.y) / grid.size) * 5;
    const range = metamagicRangeFeet(spell, invocations, input.metamagic?.key);
    if (range !== null && feet > range) return { code: 'outOfRange', params: { feet: Math.round(feet) } };
    if (map && crossesWalls(caster, input.origin, wallsWithZones(map.walls, map.zones, grid), 'action')) return { code: 'noClearPath' };
  }

  if (def.effects?.some((d) => d.markTarget) && !targets[0]) {
    return { code: 'spellNoTarget' };
  }

  // Тип цели (Dominate Beast/Person и подобные): только разрешённые типы существ.
  if (def.requiresCreatureTypes?.length) {
    for (const target of targets) {
      if (!def.requiresCreatureTypes.includes(creatureTypeOf(room, target) ?? '')) return { code: 'spellNoTarget' };
    }
  }
  // Dominate: на союзников нельзя (нейтральные — можно).
  if (def.effects?.some((d) => d.dominates)) {
    for (const target of targets) {
      if (target.faction !== 'neutral' && target.faction === caster.faction) return { code: 'spellNoTarget' };
    }
  }

  // Клинок-кантрип (Green-Flame/Booming Blade, True Strike): оружие в правой руке, цель в досягаемости.
  if (def.weaponAttack) {
    const sheet = sheetOfToken(room, caster).sheet;
    const loadout = loadoutOf({
      attacks: sheet?.attacks,
      hands: sheet?.hands,
      effects: caster.effects,
      ...weaponContextOf(sheet),
    });
    const held = sheet ? handOf(loadout, 'right') : undefined;
    if (!held) return { code: 'noHeldWeapon' };
    if (!targets[0]) return { code: 'spellNoTarget' };
    const map = room.scene.maps.find((m) => m.id === input.mapId);
    const grid = gridOfMap(map, room.scene.grid);
    const feet = distanceWithAltitude(gridDistanceFeet(caster, targets[0], grid.size), caster, targets[0]);
    // True Strike: на дальней дистанции — дальняя (метательная) запись того же оружия.
    const used = def.weaponAttack.anyWeapon ? spellWeaponEntry(loadout, feet) ?? held : held;
    // True Strike бьёт и дальним оружием; остальные клинки — только ближним.
    if (!def.weaponAttack.anyWeapon && used.rangeType !== 'melee') return { code: 'noHeldWeapon' };
    if (used.rangeType === 'melee' && altitudeDiffers(caster, targets[0])) {
      return { code: 'attackOutOfReach', params: { feet: Math.round(feet) } };
    }
    // Пустые формулы оружия: атака не состоится — отказ до списания действия.
    if (!used.hit.trim() && !used.damage.trim()) return { code: 'weaponUnusable' };
    const maxFeet = def.weaponAttack.anyWeapon
      ? used.rangeLong || used.rangeNormal || 5
      : used.rangeNormal || 5;
    if (feet > maxFeet) return { code: 'outOfRange', params: { feet: Math.round(feet) } };
    if (map && targets[0].id !== caster.id && !tokenVisibleFrom(caster, targets[0], wallsWithZones(map.walls, map.zones, grid), grid)) {
      return { code: 'noClearPath' };
    }
    return undefined;
  }

  // Бафф оружия (Shillelagh): в руке (или хотя бы в листе) должна быть дубинка/посох.
  const weaponOverride = def.effects?.find((d) => d.weaponOverride)?.weaponOverride;
  if (weaponOverride) {
    const sheet = sheetOfToken(room, caster).sheet;
    const loadout = loadoutOf({
      attacks: sheet?.attacks ?? actorStats(room, caster).attacks,
      hands: sheet?.hands,
      effects: caster.effects,
      ...weaponContextOf(sheet),
    });
    const held = [handOf(loadout, 'right'), handOf(loadout, 'left')].filter((a) => !!a);
    const candidates = held.length ? held : loadout.attacks;
    if (!candidates.some((a) => a.weaponKey && weaponOverride.weapons.includes(a.weaponKey))) {
      return { code: 'noClubOrStaff' };
    }
  }

  if (def.attack && hasRoll) {
    if (!input.stats) return { code: 'spellNoAttack' };
    if (!targets[0]) return { code: 'spellNoTarget' };
  } else if (def.save && hasRoll) {
    if (!input.stats) return { code: 'spellNoDc' };
    if (!targets.length && !input.area) return { code: 'spellNoTarget' };
  }

  // Polymorph: форма-зверь обязательна; CR ≤ CR/уровня цели; место проверяется до списания ячейки.
  if (def.shape?.crByTarget) {
    if (!targets.length) return { code: 'spellNoTarget' };
    const entry = input.summonKey ? summonEntry(input.summonKey) : undefined;
    if (!entry || entry.type !== 'beast') return { code: 'shapeNoForm' };
    for (const target of targets) {
      const maxCr = polymorphMaxCr(room, target);
      if (maxCr !== undefined && polymorphFormIssue(entry, maxCr)) {
        return { code: 'shapeCrTooHigh', params: { max: maxCr } };
      }
      const placement = shapePlacementIssue(room, input.mapId, target, entry.cells);
      if (placement) return placement;
    }
  }

  // Призыв ставится в точку в пределах дистанции с чистым путём (без цели-существа).
  if (def.resolution === 'summon') {
    if (!input.origin) return { code: 'noAreaPoint' };
    // Форма фамильяра: обычная — всегда, особая Pact of the Chain — только с инвокацией.
    const key = input.summonKey ?? def.summon?.creature ?? '';
    if (def.summon?.choices) {
      if (!key) return { code: 'summonNoForm' };
      const chain = hasInvocation(sheetOfToken(room, caster).sheet ?? {}, INVOCATION_PACT_KEYS.chain);
      const issue = summonFormIssue(key, chain);
      if (issue) return { code: issue };
    }
    const entry = key ? summonEntry(key) : undefined;
    if (!entry) return { code: 'summonNoForm' };
    const map = room.scene.maps.find((m) => m.id === input.mapId);
    const grid = gridOfMap(map, room.scene.grid);
    const feet = (Math.hypot(input.origin.x - caster.x, input.origin.y - caster.y) / grid.size) * 5;
    const range = metamagicRangeFeet(spell, invocations, input.metamagic?.key);
    if (range !== null && feet > range) return { code: 'outOfRange', params: { feet: Math.round(feet) } };
    if (map && crossesWalls(caster, input.origin, wallsWithZones(map.walls, map.zones, grid), 'action')) return { code: 'noClearPath' };
    if (!hasFreeSummonSpot(room, input.mapId, entry.cells, input.origin)) return { code: 'summonNoSpace' };
    return undefined;
  }

  // Revivify: цель должна быть мертва; Spare the Dying: цель на 0 HP, не мёртвая и не стабильная.
  if (def.utility?.kind === 'revive' || def.utility?.kind === 'stabilize') {
    if (!targets.length) return { code: 'spellNoTarget' };
    for (const target of targets) {
      const stats = actorStats(room, target);
      const dead = target.conditions.some((c) => c.key === 'dead');
      if (def.utility.kind === 'revive') {
        if (!dead) return { code: 'reviveNotDead' };
        continue;
      }
      if (dead || stats.hp.current > 0) return { code: 'stabilizeNotDying' };
      if (stats.controllerId && room.resources[stats.controllerId]?.hp.stable) return { code: 'alreadyStable' };
    }
  }

  // Lesser/Greater Restoration: у цели есть снимаемое состояние; выбор обязателен, если их 2+.
  if (def.utility?.kind === 'endCondition') {
    if (!targets.length) return { code: 'spellNoTarget' };
    const allowed = def.endConditions ?? [];
    for (const target of targets) {
      const present = allowed.filter((key) => target.conditions.some((c) => c.key === key));
      if (!present.length) return { code: 'restoreNoCondition' };
      if (input.condition) {
        if (!present.includes(input.condition as (typeof present)[number])) return { code: 'restoreNoCondition' };
      } else if (present.length > 1) {
        return { code: 'restoreNoChoice' };
      }
    }
  }

  // Телепорт (Misty Step): точка в пределах дистанции, свободна и видна кастеру.
  // Пассажир (Dimension Door/Thunder Step) — рядом с кастером и (опц.) не крупнее него.
  // Dimension Door (`ignoreSight`): путь/видимость не требуются; занятая точка —
  // не запрет каста, а провал с уроном (ячейка тратится) — разрешаем резолв.
  if (def.utility?.kind === 'teleport') {
    if (!input.origin) return { code: 'noAreaPoint' };
    const issue = teleportIssue(room, input.mapId, caster, input.origin, def.utility.amount ?? 30, undefined, {
      skipSight: !!def.utility.ignoreSight,
    });
    const recoverable = !!def.utility.blockedDamage && issue?.code === 'teleportNoSpace';
    if (issue && !recoverable) return issue;
    const plan = def.utility.passenger;
    if (plan && input.passengerId) {
      if (input.passengerId === caster.id) return { code: 'spellNoTarget' };
      const map = room.scene.maps.find((m) => m.id === input.mapId);
      const grid = gridOfMap(map, room.scene.grid);
      const passenger = map?.tokens.find((t) => t.id === input.passengerId);
      if (!map || !passenger) return { code: 'spellNoTarget' };
      const passengerInvalid = passengerIssue(caster, passenger, grid, plan);
      if (passengerInvalid) return passengerInvalid;
    }
    return undefined;
  }

  // Steel Wind Strike: точка телепорта — рядом с любой из выбранных целей (правила клеток).
  if (def.teleportAfter) {
    if (!input.origin) return { code: 'noAreaPoint' };
    const anchor = nearestTarget(input.origin, targets);
    if (!anchor) return { code: 'spellNoTarget' };
    const map = room.scene.maps.find((m) => m.id === input.mapId);
    const grid = gridOfMap(map, room.scene.grid);
    const cell = pointCell(input.origin, grid);
    const feet = cellNearTargetFeet(cell.cx, cell.cy, anchor, grid);
    if (feet > def.teleportAfter.feet) return { code: 'outOfRange', params: { feet } };
    return teleportIssue(room, input.mapId, caster, input.origin, def.teleportAfter.feet, anchor, {
      skipDistance: true,
    });
  }

  // Scatter: до N целей в 30 фт; каждая — точка назначения в 120 фт от кастера (видна, свободна).
  if (def.utility?.kind === 'scatter') {
    const placements = input.placements ?? [];
    if (!placements.length || placements.length > (def.utility.targets ?? 5)) return { code: 'spellNoTarget' };
    const map = room.scene.maps.find((m) => m.id === input.mapId);
    const grid = gridOfMap(map, room.scene.grid);
    const sourceFeet = metamagicRangeFeet(spell, invocations, input.metamagic?.key) ?? 30;
    const limit = def.utility.destinationFeet ?? 120;
    for (const placement of placements) {
      const target = map?.tokens.find((t) => t.id === placement.targetId);
      if (!target || !map) return { code: 'spellNoTarget' };
      const toTarget = gridDistanceFeet(caster, target, grid.size);
      if (toTarget > sourceFeet) return { code: 'outOfRange', params: { feet: Math.round(toTarget) } };
      if (target.id !== caster.id && !tokenVisibleFrom(caster, target, wallsWithZones(map.walls, map.zones, grid), grid)) {
        return { code: 'noClearPath' };
      }
      const issue = teleportIssue(room, input.mapId, target, { x: placement.x, y: placement.y }, limit, caster);
      if (issue) return issue;
    }
    return undefined;
  }

  // Telekinesis: цель до Huge в 60 фт; точка переноса — до 30 фт от цели (свободна, внутри карты).
  if (def.utility?.kind === 'telekinesis') {
    const placements = input.placements ?? [];
    if (!placements.length) return { code: 'spellNoTarget' };
    const map = room.scene.maps.find((m) => m.id === input.mapId);
    const grid = gridOfMap(map, room.scene.grid);
    const rangeFeet = metamagicRangeFeet(spell, invocations, input.metamagic?.key) ?? def.targeting?.range ?? 60;
    for (const placement of placements) {
      const target = map?.tokens.find((t) => t.id === placement.targetId);
      if (!target || !map) return { code: 'spellNoTarget' };
      if (def.utility.maxSize && !sizeAtMost(target.cells, def.utility.maxSize)) return { code: 'spellNoTarget' };
      const toTarget = gridDistanceFeet(caster, target, grid.size);
      if (toTarget > rangeFeet) return { code: 'outOfRange', params: { feet: Math.round(toTarget) } };
      if (target.id !== caster.id && !tokenVisibleFrom(caster, target, wallsWithZones(map.walls, map.zones, grid), grid)) {
        return { code: 'noClearPath' };
      }
      const issue = teleportIssue(
        room,
        input.mapId,
        target,
        { x: placement.x, y: placement.y },
        def.utility.amount ?? 30,
        undefined,
        { skipSight: true }
      );
      if (issue) return issue;
    }
    return undefined;
  }

  // Dispel Magic: существо с заклинаниями или зона-заклинание; иначе ячейка не тратится.
  if (def.utility?.kind === 'dispel') {
    const map = room.scene.maps.find((m) => m.id === input.mapId);
    const grid = gridOfMap(map, room.scene.grid);
    const range = metamagicRangeFeet(spell, invocations, input.metamagic?.key) ?? 120;
    if (input.dispelZoneId) {
      const zone = map?.zones?.find((z) => z.id === input.dispelZoneId);
      if (!zone) return { code: 'spellNoTarget' };
      if (zoneSpellLevel(room, zone) === undefined) return { code: 'nothingToDispel' };
      const feet = (Math.hypot(zone.origin.x - caster.x, zone.origin.y - caster.y) / grid.size) * 5;
      if (feet > range) return { code: 'outOfRange', params: { feet: Math.round(feet) } };
      return undefined;
    }
    for (const target of targets) {
      if (target.id === caster.id) continue;
      const feet = gridDistanceFeet(caster, target, grid.size);
      if (feet > range) return { code: 'outOfRange', params: { feet: Math.round(feet) } };
    }
    if (!targets.some((t) => dispellableEffects(room, t).length > 0)) return { code: 'nothingToDispel' };
    return undefined;
  }

  if (input.area) return undefined;

  // Creature-таргетинг: от кастера (Eyebite) или от точки каста (сила Spiritual Weapon).
  if (def.targeting?.kind === 'creature') {
    const range = def.targeting.range ?? 5;
    const map = room.scene.maps.find((m) => m.id === input.mapId);
    const grid = gridOfMap(map, room.scene.grid);
    if ((def.targeting.from ?? 'caster') === 'origin') {
      if (!input.origin) return { code: 'noAreaPoint' };
      const cell = pointCell(input.origin, grid);
      for (const target of targets) {
        const feet = cellNearTargetFeet(cell.cx, cell.cy, target, grid);
        if (feet > range) return { code: 'outOfRange', params: { feet } };
      }
      return undefined;
    }
    for (const target of targets) {
      if (target.id === caster.id) continue;
      const feet = distanceWithAltitude(gridDistanceFeet(caster, target, grid.size), caster, target);
      if (feet > range) return { code: 'outOfRange', params: { feet: Math.round(feet) } };
      if (map && !tokenVisibleFrom(caster, target, wallsWithZones(map.walls, map.zones, grid), grid)) return { code: 'noClearPath' };
    }
    return undefined;
  }
  const rangeFeet = metamagicRangeFeet(spell, invocations, input.metamagic?.key);
  if (rangeFeet === null || spellIsSelf(spell)) return undefined;
  const map = room.scene.maps.find((m) => m.id === input.mapId);
  const grid = gridOfMap(map, room.scene.grid);
  for (const target of targets) {
    if (target.id === caster.id) continue;
    const issue = creatureTargetIssue(caster, target, wallsWithZones(map?.walls ?? [], map?.zones, grid), grid, rangeFeet);
    if (issue?.code === 'outOfRange') return { code: 'outOfRange', params: { feet: Math.round(issue.feet) } };
    if (issue) return { code: issue.code };
  }
  return undefined;
}

/**
 * Резолв заклинания через generic-executor. Валидацию и экономику ведёт
 * вызывающий (`spells.ts` — до списания ячейки/слота; реакции — при выборе).
 */
export function resolveSpellCast(ctx: ConnCtx, input: SpellCastInput): { error?: ErrorPayload } {
  const room = ctx.getRoom();
  if (!room) return {};
  let def = automationForSpell(input.spell, {
    castLevel: input.castLevel,
    characterLevel: input.characterLevel,
    spellMod: input.stats?.mod,
    invocations: sheetOfToken(room, input.caster).sheet?.invocations,
    variant: input.variant,
  });
  if (input.metamagic?.key === TRANSMUTED_SPELL_KEY && input.metamagic.damageType) {
    def = transmuteAutomation(def, input.metamagic.damageType);
  }
  if (input.metamagic?.key === EXTENDED_SPELL_KEY) {
    def = extendAutomation(def);
  }
  const multi = (def.count ?? 1) > 1;
  const sheet = sheetOfToken(room, input.caster).sheet;
  const affinity = sheet ? elementalAffinityBonus(sheet) : undefined;
  const affinityOnDamage = !!affinity && !!def.damage?.types?.includes(affinity.damageType);
  const affinityOnWeapon =
    !!affinity && !!def.weaponAttack && automationDamageTypes(def).includes(affinity.damageType);
  const damageFlat = [...(affinityOnDamage ? [String(affinity!.amount)] : [])];
  const damage =
    damageFlat.length && !multi && def.damage?.dice
      ? { ...def.damage, dice: `${def.damage.dice} + ${damageFlat.join(' + ')}` }
      : undefined;
  const riderFlat = [...(affinityOnWeapon ? [`${affinity!.amount}${affinity!.damageType}`] : [])];
  const weaponAttack =
    riderFlat.length && !multi && def.weaponAttack
      ? {
          ...def.weaponAttack,
          riderDice: [def.weaponAttack.riderDice, ...riderFlat].filter(Boolean).join(' + '),
        }
      : undefined;
  const bonusDamages = [
    ...(affinityOnDamage && multi ? [{ amount: affinity!.amount, damageType: affinity!.damageType }] : []),
  ];
  const resolvedDef = {
    ...def,
    ...(damage ? { damage } : {}),
    ...(weaponAttack ? { weaponAttack } : {}),
  };
  // Клинки-кантрипы: атака оружием правой руки, а не заклинательный резолв.
  if (def.weaponAttack) {
    runBladeCantrip(ctx, room, input, resolvedDef);
    return {};
  }
  executeAutomation(ctx, {
    caster: input.caster,
    mapId: input.mapId,
    def: resolvedDef,
    targets: input.targets.filter((t) => !!t),
    stats: input.stats,
    author: input.author,
    advantage: input.advantage,
    origin: input.origin ?? null,
    direction: input.direction ?? null,
    ...(input.path ? { path: input.path } : {}),
    ...(input.pushSide ? { pushSide: input.pushSide } : {}),
    area: spellCastArea(input.spell, input.variant) ?? null,
    ...(input.summonKey ? { summonKey: input.summonKey } : {}),
    ...(input.condition ? { choice: input.condition } : {}),
    ...(input.placements ? { placements: input.placements } : {}),
    ...(input.dispelZoneId ? { dispelZoneId: input.dispelZoneId } : {}),
    ...(input.passengerId ? { passengerId: input.passengerId } : {}),
    ...(input.variant ? { variant: input.variant } : {}),
    ...(bonusDamages.length ? { bonusDamages } : {}),
    ...(input.metamagic?.seeking || input.metamagic?.key === SEEKING_SPELL_KEY ? { seeking: true } : {}),
    ...(input.metamagic?.key === CAREFUL_SPELL_KEY && input.metamagic.careful?.length
      ? { carefulIds: input.metamagic.careful }
      : {}),
    ...(input.metamagic?.key === HEIGHTENED_SPELL_KEY ? { heightened: true } : {}),
    manual: {
      description: input.spell.description,
      level: input.spell.level,
      castLevel: input.castLevel,
    },
  });
  return {};
}
