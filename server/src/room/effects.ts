import {
  abilityMod,
  effectFieldsFromDef,
  gridOfMap,
  snapToGrid,
  statNumber,
  type AbilityKey,
  type ConditionKey,
  type DamageDefense,
  type EffectInstance,
  type MapInfo,
  type Token,
} from 'shared/domain';
import {
  autoFailSave,
  checkRollParts,
  concentrationDc,
  concentratingEffects,
  conditionImmunities,
  conditionName,
  damageReduceTriggers,
  effectiveAbilities,
  effectDefenses,
  elementalBaneTypes,
  endsOn,
  exhaustionRollPenalty,
  hasConcentrationAdvantage,
  hasTrigger,
  immuneFromSource,
  isBanished,
  modifiedValue,
  rectCrossesWalls,
  saveRollParts,
  sheetProficiencyBonus,
  tokenCells,
  wallsWithZones,
  withAdvantage,
  withRollParts,
  type AreaGrid,
  type ModifierContext,
  type RollParts,
} from 'shared/rules';
import { rollDice, type DiceRollResult } from 'shared';
import type { Room } from '../roomTypes';
import { actorStats, creatureTypeOf } from './actor';
import { abilitiesForToken, syncTurnExtraActions, syncTurnSpeed, turnStateFor } from './combat';
import { controllerIdOfToken } from './helpers';
import { syncCharacterMaxHp } from './hp';
import { revertShape, shapeGrid } from './shape';

/** Зависимости домена эффектов: сохранение и зеркалирование HP персонажа в токены. */
export interface EffectsDeps {
  saveSoon(room: Room): void;
  characterTokens(room: Room, playerId: string): { mapId: string; token: Token }[];
}

/** Типы существ, которые при полном сроке Banishment не возвращаются (XPHB). */
const BANISH_GONE_TYPES = new Set(['aberration', 'celestial', 'elemental', 'fey', 'fiend']);

/** Карта, на которой стоит токен (нужна для возврата из изгнания). */
function mapOfToken(room: Room, token: Token): MapInfo | undefined {
  return room.scene.maps.find((map) => map.tokens.some((t) => t.id === token.id));
}

/** Подошва свободна для возврата: в границах карты, без чужих токенов и без стен/закрытых дверей внутри. */
function spotFree(
  spot: { x: number; y: number },
  token: Token,
  map: MapInfo,
  grid: AreaGrid,
  occupied: Set<string>
): boolean {
  const size = grid.size;
  const cols = Math.max(1, Math.floor(map.width / size));
  const rows = Math.max(1, Math.floor(map.height / size));
  if (spot.x - token.w / 2 < grid.offsetX || spot.y - token.h / 2 < grid.offsetY) return false;
  if (spot.x + token.w / 2 > grid.offsetX + cols * size) return false;
  if (spot.y + token.h / 2 > grid.offsetY + rows * size) return false;
  const cells = tokenCells({ x: spot.x, y: spot.y, w: token.w, h: token.h }, grid);
  if (cells.some((key) => occupied.has(key))) return false;
  // Стена/закрытая дверь внутри подошвы не даёт встать; касание краем не мешает (сжатие как в формах).
  const inset = Math.min(4, size * 0.1);
  return !rectCrossesWalls(
    {
      x: spot.x - token.w / 2 + inset,
      y: spot.y - token.h / 2 + inset,
      w: token.w - inset * 2,
      h: token.h - inset * 2,
    },
    wallsWithZones(map.walls ?? [], map.zones, grid),
    'move'
  );
}

/** Ближайшая свободная позиция для подошвы токена (спираль по клеткам от точки). */
function nearestFreeSpot(
  room: Room,
  map: MapInfo,
  token: Token,
  center: { x: number; y: number },
  occupied: Set<string>
): { x: number; y: number } | null {
  const grid = gridOfMap(map, room.scene.grid);
  const size = grid.size;
  for (let ring = 1; ring <= 16; ring++) {
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const spot = { x: center.x + dx * size, y: center.y + dy * size };
        if (spotFree(spot, token, map, grid, occupied)) return spot;
      }
    }
  }
  return null;
}

/**
 * Возврат изгнанного (Banishment): исходная точка или ближайшая свободная
 * позиция, если её заняли или перекрыли стеной/закрытой дверью, пока носитель был скрыт.
 */
function placeReturningToken(room: Room, token: Token, at: { x: number; y: number }): void {
  const map = mapOfToken(room, token);
  if (!map) return;
  const grid = gridOfMap(map, room.scene.grid);
  const occupied = new Set<string>();
  for (const other of map.tokens) {
    if (other.id === token.id || isBanished(other)) continue;
    for (const key of tokenCells(other, grid)) occupied.add(key);
  }
  const spot = spotFree(at, token, map, grid, occupied) ? at : nearestFreeSpot(room, map, token, at, occupied);
  if (spot) {
    token.x = spot.x;
    token.y = spot.y;
    return;
  }
  token.x = at.x;
  token.y = at.y;
}

/**
 * Снимает эффект изгнания: возврат на поле; при естественном истечении срока
 * экстрапланетное существо не возвращается (Banishment XPHB) — попадает в `vanished`.
 * true — существо изгнано навсегда (возврата нет).
 */
function releaseBanishEffect(
  room: Room,
  token: Token,
  effect: EffectInstance,
  opts: { vanished?: { mapId: string; token: Token }[]; natural?: boolean } = {}
): boolean {
  if (!effect.banish) return false;
  if (opts.natural) {
    const creatureType = creatureTypeOf(room, token);
    if (creatureType && BANISH_GONE_TYPES.has(creatureType)) {
      const map = mapOfToken(room, token);
      if (map) opts.vanished?.push({ mapId: map.id, token });
      return true;
    }
  }
  placeReturningToken(room, token, effect.banish);
  return false;
}

/** Защиты токена: у персонажа — из листа, у монстра — из токена, плюс эффекты (с контекстом атаки). */
export function damageDefensesForToken(room: Room, token: Token, ctx?: ModifierContext): DamageDefense[] {
  const base = actorStats(room, token).damageDefenses;
  const extra = effectDefenses(token.effects, ctx);
  const all = extra.length ? [...base, ...extra] : base;
  // Elemental Bane: пока эффект жив, сопротивление выбранному типу не действует.
  const lost = new Set(elementalBaneTypes(token.effects));
  return lost.size ? all.filter((d) => d.type !== 'resistance' || !lost.has(d.damageType)) : all;
}

/** Иммунитеты к состояниям: эффекты носителя + статблок (бестиарий, формы). */
export function tokenConditionImmunities(room: Room, token: Token): Set<ConditionKey> {
  const out = conditionImmunities(token.effects);
  for (const key of actorStats(room, token).statblock?.conditionImmunities ?? []) out.add(key);
  return out;
}

/** Токен-источник по id на любой карте комнаты (для scoped-иммунитетов по типу). */
function findSourceToken(room: Room, sourceId: string | undefined): Token | undefined {
  if (!sourceId) return undefined;
  for (const map of room.scene.maps) {
    const found = map.tokens.find((t) => t.id === sourceId);
    if (found) return found;
  }
  return undefined;
}

/** Части броска проверки характеристики/навыка от эффектов носителя (Enhance Ability и подобные). */
export function checkPartsForToken(room: Room, token: Token, ctx: ModifierContext): RollParts {
  return checkRollParts(token.effects, ctx, abilitiesForToken(room, token));
}

/** Бонус спасброска токена: мод. характеристики (+профишенси у персонажа). */
export function saveBonusForToken(room: Room, token: Token, ability: AbilityKey): number {
  const controllerId = controllerIdOfToken(room, token);
  const sheet = controllerId ? room.sheets[controllerId] : undefined;
  // В форме спасброски — сводные (владения свои, явные бонусы зверя выше своих).
  if (token.shape) {
    const stats = actorStats(room, token);
    const explicit = stats.saves?.[ability];
    if (typeof explicit === 'number') return explicit;
    return abilityMod(stats.abilities?.[ability] ?? 10);
  }
  if (sheet) {
    const mod = abilityMod(effectiveAbilities(sheet, token.effects)[ability] ?? 10);
    return sheet.saves[ability] ? mod + sheetProficiencyBonus(sheet) : mod;
  }
  const sb = token.statblock;
  const explicit = sb?.saves?.[ability];
  if (typeof explicit === 'number') return explicit;
  return abilityMod(sb?.abilities?.[ability] ?? 10);
}

/** Слагаемые/кости/режим спасброска токена: базовый бонус, эффекты, истощение. */
export function savePartsForToken(
  room: Room,
  token: Token,
  ability: AbilityKey,
  condition?: ConditionKey,
  magical?: boolean,
  concentration?: boolean
): RollParts {
  const parts = saveRollParts(
    token.effects,
    ability,
    abilitiesForToken(room, token),
    condition,
    magical,
    concentration
  );
  parts.flat += saveBonusForToken(room, token, ability) + exhaustionRollPenalty(token.conditions);
  return parts;
}

/**
 * Бросок спасброска токена против СЛ. `conditionsAutoFail` — учитывать
 * авто-провал от состояний (парализован и т.п. для Силы/Ловкости).
 */
export interface SaveRollOptions {
  conditionsAutoFail?: boolean;
  advantage?: boolean;
  disadvantage?: boolean;
  condition?: ConditionKey;
  magical?: boolean;
  concentration?: boolean;
}

export interface PreparedSaveRoll {
  /** Готовая формула броска (d20 + модификаторы + преимущество/помеха). */
  expression: string;
  autoFail: boolean;
}

/** Готовит бросок спасброска: формула и авто-провал; одноразовые штрафы сгорают здесь. */
export function prepareSaveRoll(
  room: Room,
  token: Token,
  ability: AbilityKey,
  opts: SaveRollOptions = {}
): PreparedSaveRoll {
  const parts = savePartsForToken(room, token, ability, opts.condition, opts.magical, opts.concentration);
  let mode = parts.mode;
  if (opts.advantage) mode = mode === 'd' ? undefined : 'a';
  if (opts.disadvantage) mode = mode === 'a' ? undefined : 'd';
  const expression = withAdvantage(withRollParts('d20', parts), mode);
  // Одноразовые штрафы к спасброску (Mind Sliver): сгорают после этого броска.
  // Сам эффект не удаляем: спасброски бросаются и в цикле `tickEffects` по effects;
  // снимаем флаг и save-модификаторы — чип доживает до конца длительности без механики.
  for (const effect of token.effects) {
    if (!effect.consumeOnSave) continue;
    delete effect.consumeOnSave;
    effect.modifiers = effect.modifiers.filter((m) => m.target !== 'save');
  }
  const autoFail = opts.conditionsAutoFail === true && autoFailSave(token.conditions, ability);
  return { expression, autoFail };
}

export function rollSave(
  room: Room,
  token: Token,
  ability: AbilityKey,
  dc: number,
  opts: SaveRollOptions = {}
): { roll: DiceRollResult; success: boolean } {
  const prepared = prepareSaveRoll(room, token, ability, opts);
  const roll = rollDice(prepared.expression);
  return { roll, success: !prepared.autoFail && roll.total >= dc };
}

/**
 * Тик состояний в начале/конце хода носителя: повторный спасбросок (start/end)
 * и уменьшение длительности (раунды). Возвращает события для рассылки.
 */
export interface ResolvedSaveRoll {
  roll: DiceRollResult;
  success: boolean;
}

export interface TickSaveRequest {
  name: string;
  ability: AbilityKey;
  dc: number;
  opts: SaveRollOptions;
  subject: string;
}

/** Спасброски состояний, которые `tickConditions` бросит на этой фазе (для окна реакций). */
export function collectConditionSaveRequests(token: Token, phase: 'start' | 'end'): TickSaveRequest[] {
  return token.conditions
    .filter((cond) => cond.save && cond.save.timing === phase)
    .map((cond) => ({
      name: cond.name,
      ability: cond.save!.ability,
      dc: cond.save!.dc,
      opts: { condition: cond.key },
      subject: `${cond.name} · ${token.name}`,
    }));
}

/** Спасброски эффектов (untilSave и Bestow Curse) на этой фазе — в порядке `tickEffects`. */
export function collectEffectSaveRequests(token: Token, phase: 'start' | 'end'): TickSaveRequest[] {
  const out: TickSaveRequest[] = [];
  for (const effect of token.effects) {
    const d = effect.duration;
    if (d.type === 'untilSave' && d.timing === phase) {
      out.push({
        name: effect.name,
        ability: d.ability,
        dc: d.dc,
        opts: { condition: effect.conditions?.[0], magical: true },
        subject: `${effect.name} · ${token.name}`,
      });
    }
    if (phase === 'start' && effect.turnDodge) {
      out.push({
        name: effect.name,
        ability: effect.turnDodge.ability,
        dc: effect.turnDodge.dc,
        opts: { magical: true },
        subject: `${effect.name} · ${token.name}`,
      });
    }
  }
  return out;
}

export function tickConditions(
  m: EffectsDeps,
  room: Room,
  token: Token,
  phase: 'start' | 'end',
  resolved?: readonly ResolvedSaveRoll[]
): {
  changed: boolean;
  saves: { name: string; roll: DiceRollResult; success: boolean }[];
  removed: { key: ConditionKey; name: string }[];
} {
  const saves: { name: string; roll: DiceRollResult; success: boolean }[] = [];
  const removed: { key: ConditionKey; name: string }[] = [];
  let changed = false;
  let saveIndex = 0;
  const takeSave = (ability: AbilityKey, dc: number, opts: SaveRollOptions): ResolvedSaveRoll => {
    const pre = resolved?.[saveIndex];
    saveIndex += 1;
    if (pre) return pre;
    return rollSave(room, token, ability, dc, opts);
  };
  const kept = token.conditions.filter((cond) => {
    let remove = false;
    if (cond.save && cond.save.timing === phase) {
      const { roll, success } = takeSave(cond.save.ability, cond.save.dc, { condition: cond.key });
      saves.push({ name: cond.name, roll, success });
      if (success) remove = true;
    }
    if (!remove && phase === 'start' && cond.rounds != null) {
      cond.rounds -= 1;
      if (cond.rounds <= 0) {
        remove = true;
        removed.push({ key: cond.key, name: cond.name });
      }
    }
    if (remove) changed = true;
    return !remove;
  });
  token.conditions = kept;
  if (changed) m.saveSoon(room);
  return { changed, saves, removed };
}

/** Накладывает эффект на токен и связанные с ним состояния. */
export function applyEffect(m: EffectsDeps, room: Room, token: Token, effect: EffectInstance) {
  token.effects = [...token.effects.filter((e) => e.id !== effect.id), effect];
  changeMaxHp(m, room, token, effect, 1);
  if (effect.conditions?.length) {
    // Иммунитет к состоянию (Freedom of Movement, Heroism, бестиарий): состояние не накладывается, эффект остаётся.
    const immune = tokenConditionImmunities(room, token);
    // Protection from Evil and Good: иммунитет только от существ указанных типов.
    const source = findSourceToken(room, effect.sourceId);
    const sourceType = creatureTypeOf(room, source);
    for (const key of effect.conditions) {
      if (immune.has(key)) continue;
      if (immuneFromSource(token.effects, key, sourceType)) continue;
      if (token.conditions.some((c) => c.effectId === effect.id && c.key === key)) continue;
      token.conditions.push({
        key,
        name: conditionName(key),
        rounds: null,
        sourceId: effect.sourceId,
        sourceKey: effect.sourceKey,
        effectId: effect.id,
      });
    }
  }
  endEffectsOnConditions(m, room, token);
  syncTurnSpeed(m, room, token);
  syncTurnExtraActions(m, room, token);
  m.saveSoon(room);
}

/** Инстанс onEnd-эффекта: id костей — производные от исходного, источник сохраняется. */
function endEffectInstance(def: NonNullable<EffectInstance['onEnd']>, source: EffectInstance): EffectInstance {
  return {
    ...effectFieldsFromDef(def),
    id: `${source.id}:end`,
    name: def.name,
    duration: { ...def.duration },
    modifiers: def.modifiers.map((m, i) => ({ ...m, id: `${source.id}:end:m${i}` })),
    sourceId: source.sourceId,
    sourceKey: source.sourceKey,
  };
}

/** Накладывает `onEnd` снятых эффектов на носителя (сам `onEnd` не рекурсирует). */
function applyEndEffects(m: EffectsDeps, room: Room, token: Token, ending: EffectInstance[]): void {
  for (const effect of ending) {
    if (!effect.onEnd) continue;
    applyEffect(m, room, token, endEffectInstance(effect.onEnd, effect));
  }
}

/**
 * Финализация снятых эффектов: откат maxHp, возврат из изгнания, откат доминирования,
 * чистка связанных состояний и `onEnd`. Эффекты вызывающий сам убирает из `token.effects`
 * (до или после — хелпер их не читает). Возвращает имена вернувшихся из изгнания
 * обычным порядком (для сообщений «эффект спал»); исчезнувших навсегда — в `vanished`.
 */
export function finalizeRemovedEffects(
  m: EffectsDeps,
  room: Room,
  token: Token,
  effects: EffectInstance[],
  opts: { natural?: boolean; vanished?: { mapId: string; token: Token }[]; triggerEnd?: boolean } = {}
): string[] {
  const ended: string[] = [];
  for (const effect of effects) {
    changeMaxHp(m, room, token, effect, -1);
    releaseTempHp(m, room, token, effect);
    releaseDomination(token, effect);
    if (effect.size) {
      const map = room.scene.maps.find((candidate) => candidate.tokens.includes(token));
      const grid = gridOfMap(map, room.scene.grid);
      token.cells = effect.size.previous;
      token.w = token.cells * grid.size;
      token.h = token.cells * grid.size;
      if (grid.snap) {
        token.x = snapToGrid(token.x, grid.offsetX, grid.size, token.cells);
        token.y = snapToGrid(token.y, grid.offsetY, grid.size, token.cells);
      }
    }
    if (effect.banish) {
      const forever = opts.natural
        ? releaseBanishEffect(room, token, effect, { vanished: opts.vanished, natural: true })
        : releaseBanishEffect(room, token, effect);
      if (!forever) ended.push(effect.name);
    }
  }
  const ids = new Set(effects.map((e) => e.id));
  if (ids.size) token.conditions = token.conditions.filter((c) => !(c.effectId && ids.has(c.effectId)));
  if (opts.triggerEnd !== false) applyEndEffects(m, room, token, effects);
  syncTurnSpeed(m, room, token);
  syncTurnExtraActions(m, room, token);
  return ended;
}

/** Снимает эффект и его состояния с токена; false — эффекта не было. `triggerEnd:false` — без onEnd (замена при перекасте). */
export function removeEffect(
  m: EffectsDeps,
  room: Room,
  token: Token,
  effectId: string,
  opts: { triggerEnd?: boolean } = {}
): boolean {
  const effect = token.effects.find((e) => e.id === effectId);
  if (!effect) return false;
  token.effects = token.effects.filter((e) => e.id !== effectId);
  finalizeRemovedEffects(m, room, token, [effect], { triggerEnd: opts.triggerEnd });
  m.saveSoon(room);
  return true;
}

/**
 * Снимает эффекты, которые оканчиваются при получении носителем состояний
 * (`endsOnConditions`, например Bladesong при недееспособности). Возвращает
 * снятые эффекты — вызывающий сам решает, что ещё обновить/разослать.
 */
export function endEffectsOnConditions(
  m: EffectsDeps,
  room: Room,
  token: Token,
  conditions: readonly ConditionKey[] = token.conditions.map((c) => c.key)
): EffectInstance[] {
  const keys = new Set(conditions);
  const ending = token.effects.filter((e) => e.endsOnConditions?.some((key) => keys.has(key)));
  for (const effect of ending) removeEffect(m, room, token, effect.id);
  return ending;
}

/** Dominate: снятие эффекта возвращает цели прежнюю фракцию. */
function releaseDomination(token: Token, effect: EffectInstance): void {
  if (effect.dominates && effect.prevFaction) token.faction = effect.prevFaction;
}

/**
 * Применяет/откатывает бонус к максимуму HP от эффекта (Aid и подобные):
 * у персонажа — в ресурсах (с зеркалом в токены), у монстра — в токене.
 */
export function changeMaxHp(m: EffectsDeps, room: Room, token: Token, effect: EffectInstance, sign: 1 | -1) {
  const bonus = modifiedValue(0, [effect], 'maxHp', {}, abilitiesForToken(room, token));
  if (!bonus) return;
  const controllerId = controllerIdOfToken(room, token);
  const res = controllerId ? room.resources[controllerId] : undefined;
  // У персонажа max HP — производное от листа и всех его maxHp-эффектов:
  // пересчитываем целиком, чтобы один и тот же фит на двух токенах не удваивался.
  if (controllerId && res && room.sheets[controllerId]) {
    syncCharacterMaxHp(room, controllerId, { heal: sign > 0 });
    m.characterTokens(room, controllerId);
    return;
  }
  // Легаси-случай: контролёр без листа (старые/тестовые комнаты) — прежний инкремент.
  if (controllerId && res && res.hp.max > 0) {
    res.hp.max = Math.max(1, res.hp.max + sign * bonus);
    if (sign > 0 && bonus > 0) res.hp.current += bonus;
    else res.hp.current = Math.min(res.hp.current, res.hp.max);
    m.characterTokens(room, controllerId);
  } else {
    const base = statNumber(token.hpMax);
    if (base > 0) token.hpMax = String(Math.max(1, base + sign * bonus));
    if (sign > 0 && bonus > 0) token.hpCurrent += bonus;
    else token.hpCurrent = Math.min(token.hpCurrent, statNumber(token.hpMax));
  }
}

/**
 * Выдаёт временные HP (не складываются: сохраняется большее значение).
 * Персонажу — в ресурсы с зеркалом в токены, монстру — в токен.
 * true — значение увеличило текущие временные HP (ими владеет источник).
 */
export function grantTempHp(m: EffectsDeps, room: Room, token: Token, amount: number): boolean {
  const value = Math.max(0, Math.round(amount));
  if (!value) return false;
  const controllerId = controllerIdOfToken(room, token);
  const res = controllerId ? room.resources[controllerId] : undefined;
  if (controllerId && res) {
    if (value <= res.hp.temp) return false;
    res.hp.temp = value;
    m.saveSoon(room);
    m.characterTokens(room, controllerId);
    return true;
  }
  if (value <= token.hpTemp) return false;
  token.hpTemp = value;
  m.saveSoon(room);
  return true;
}

/** Снимает оставшиеся временные HP, выданные эффектом (Heroism: истечение срока). */
function releaseTempHp(m: EffectsDeps, room: Room, token: Token, effect: EffectInstance): void {
  const amount = effect.tempHpGranted;
  if (!amount || amount <= 0) return;
  const controllerId = controllerIdOfToken(room, token);
  const res = controllerId ? room.resources[controllerId] : undefined;
  if (controllerId && res) {
    if (res.hp.temp <= 0) return;
    res.hp.temp = Math.max(0, res.hp.temp - amount);
    m.saveSoon(room);
    m.characterTokens(room, controllerId);
    return;
  }
  if (token.hpTemp > 0) token.hpTemp = Math.max(0, token.hpTemp - amount);
  m.saveSoon(room);
}

/**
 * Тик эффектов в начале/конце хода носителя: повторные спасброски, раунды,
 * эскалация состояний (Sleep). `endOfTurn` снимаются в начале хода владельца
 * (`of: 'target'`) или источника (`of: 'source'`, в т.ч. с чужих токенов) —
 * это же трактуется как «до начала следующего хода».
 */
export function tickEffects(
  m: EffectsDeps,
  room: Room,
  token: Token,
  phase: 'start' | 'end',
  resolved?: readonly ResolvedSaveRoll[]
): {
  changed: boolean;
  saves: { name: string; roll: DiceRollResult; success: boolean }[];
  removed: string[];
  escalated: { name: string; condition: ConditionKey }[];
  /** Bestow Curse: имена эффектов, вынудивших Уклонение в начале хода. */
  forced: string[];
  /** Провал повторного спаса `untilSave.damage` (Immolation): броски для применения на сокете. */
  saveDamage: { token: Token; name: string; roll: DiceRollResult; damageType?: string }[];
  /** Токены с снятой концентрацией (последняя цель каста ушла). */
  /** Токены других существ, у которых снялись эффекты (нужно разослать обновление). */
  changedTokens: { mapId: string; token: Token }[];
  pruned: { mapId: string; token: Token }[];
  /** Изгнанные навсегда (Banishment истёк: экстрапланетные не возвращаются). */
  vanished: { mapId: string; token: Token }[];
} {
  const saves: { name: string; roll: DiceRollResult; success: boolean }[] = [];
  const saveDamage: { token: Token; name: string; roll: DiceRollResult; damageType?: string }[] = [];
  const removed: string[] = [];
  const escalated: { name: string; condition: ConditionKey }[] = [];
  const removedConcentration: { sourceId: string; sourceKey: string }[] = [];
  const forced: string[] = [];
  const forcedDodges: EffectInstance[] = [];
  const vanished: { mapId: string; token: Token }[] = [];
  const ending: EffectInstance[] = [];
  let changed = false;
  let saveIndex = 0;
  const takeSave = (ability: AbilityKey, dc: number, opts: SaveRollOptions): ResolvedSaveRoll => {
    const pre = resolved?.[saveIndex];
    saveIndex += 1;
    if (pre) return pre;
    return rollSave(room, token, ability, dc, opts);
  };

  const kept = token.effects.filter((effect) => {
    let remove = false;
    const d = effect.duration;
    if (d.type === 'untilSave' && d.timing === phase) {
      const { roll, success } = takeSave(d.ability, d.dc, {
        condition: effect.conditions?.[0],
        magical: true,
      });
      saves.push({ name: effect.name, roll, success });
      if (success) remove = true;
      else if (d.damage) {
        // Immolation: провал повторного спаса — урон, эффект продолжает гореть.
        saveDamage.push({
          token,
          name: effect.name,
          roll: rollDice(d.damage.dice),
          damageType: d.damage.types.length === 1 ? d.damage.types[0] : undefined,
        });
      } else if (effect.escalate) {
        // Провал повторного спасброска: состояние меняется (Sleep → без сознания).
        // Иммунитет к новому состоянию — эскалация пропускается, эффект остаётся как есть.
        const next = effect.escalate;
        const sourceType = effect.sourceId ? creatureTypeOf(room, findSourceToken(room, effect.sourceId)) : undefined;
        if (
          !tokenConditionImmunities(room, token).has(next.condition) &&
          !immuneFromSource(token.effects, next.condition, sourceType)
        ) {
          effect.duration = next.duration ?? effect.duration;
          effect.conditions = [next.condition];
          effect.escalate = undefined;
          for (const cond of token.conditions) {
            if (cond.effectId !== effect.id) continue;
            cond.key = next.condition;
            cond.name = conditionName(next.condition);
          }
          escalated.push({ name: effect.name, condition: next.condition });
          changed = true;
        }
      }
    }
    // Изгнание с истёкшим сроком: имя в `removed` не дублируем — сообщение даёт отдельный путь.
    const expire = (): void => {
      remove = true;
      if (!effect.banish) removed.push(effect.name);
    };
    if (!remove && d.type === 'rounds' && phase === 'start') {
      d.rounds -= 1;
      changed = true;
      if (d.rounds <= 0) expire();
    }
    // Лимит «1 минута» = 10 раундов: гаснет на 10-м ходу носителя, даже если
    // не снят спасом/концентрацией (спас при untilSave обрабатывается выше).
    if (!remove && effect.maxRounds != null && phase === 'start') {
      effect.maxRounds -= 1;
      changed = true;
      if (effect.maxRounds <= 0) expire();
    }
    if (!remove && d.type === 'endOfTurn') {
      const holderEnds =
        d.timing === 'end'
          ? phase === 'end'
          : phase === 'start';
      if (holderEnds && (d.of === 'target' || effect.sourceId === token.id)) expire();
    }
    // Compulsion: направление живёт до конца хода цели (движение ведёт мастер).
    if (phase === 'end' && effect.commandDirection) {
      delete effect.commandDirection;
      changed = true;
    }
    // Resistance: заряд снижения урона обновляется в начале хода носителя («раз в ход»).
    if (
      !remove &&
      phase === 'start' &&
      damageReduceTriggers([effect]).length > 0 &&
      effect.charges &&
      effect.charges.remaining < 1
    ) {
      effect.charges.remaining = 1;
      changed = true;
    }
    // Bestow Curse («Уклонение»): спас в начале хода; провал — Уклонение на этот ход.
    if (!remove && phase === 'start' && effect.turnDodge) {
      const { roll, success } = takeSave(effect.turnDodge.ability, effect.turnDodge.dc, { magical: true });
      saves.push({ name: effect.name, roll, success });
      if (!success) forcedDodges.push(effect);
    } else if (remove && phase === 'start' && effect.turnDodge && resolved) {
      // Спас не требовался (эффект снят раньше в этом же тике), но pre-roll слот есть — пропускаем.
      saveIndex += 1;
    }
    if (remove) {
      ending.push(effect);
      if (effect.concentration && effect.sourceId && effect.sourceKey) {
        removedConcentration.push({ sourceId: effect.sourceId, sourceKey: effect.sourceKey });
      }
      changed = true;
    }
    return !remove;
  });
  token.effects = kept;

  for (const curse of forcedDodges) {
    applyEffect(m, room, token, turnDodgeEffect(curse));
    forced.push(curse.name);
    changed = true;
  }
  removed.push(...finalizeRemovedEffects(m, room, token, ending, { natural: true, vanished }));

  const changedTokens = new Map<string, { mapId: string; token: Token }>();
  for (const map of room.scene.maps) {
    for (const other of map.tokens) {
      if (other === token) continue;
      const endingOther: EffectInstance[] = [];
      const keptOther = other.effects.filter((effect) => {
        const d = effect.duration;
        if (
          d.type === 'endOfTurn' &&
          d.of === 'source' &&
          effect.sourceId === token.id &&
          (d.timing === 'end' ? phase === 'end' : phase === 'start')
        ) {
          endingOther.push(effect);
          removed.push(effect.name);
          if (effect.concentration && effect.sourceId && effect.sourceKey) {
            removedConcentration.push({ sourceId: effect.sourceId, sourceKey: effect.sourceKey });
          }
          changed = true;
          changedTokens.set(other.id, { mapId: map.id, token: other });
          return false;
        }
        return true;
      });
      other.effects = keptOther;
      finalizeRemovedEffects(m, room, other, endingOther);
    }
  }

  const pruned = new Map<string, { mapId: string; token: Token }>();
  const seen = new Set<string>();
  for (const { sourceId, sourceKey } of removedConcentration) {
    const key = `${sourceId}\u0000${sourceKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const c of pruneConcentration(m, room, sourceId, sourceKey)) pruned.set(c.token.id, c);
  }

  if (changed) m.saveSoon(room);
  return { changed, changedTokens: [...changedTokens.values()], saves, removed, escalated, forced, saveDamage, pruned: [...pruned.values()], vanished };
}

/** Принудительное Уклонение от Bestow Curse: помеха атак против, преимущество Лов, запрет действий. */
function turnDodgeEffect(curse: EffectInstance): EffectInstance {
  return {
    id: `${curse.id}:dodge`,
    name: 'Уклонение',
    duration: { type: 'endOfTurn', of: 'target' },
    modifiers: [
      { id: `${curse.id}:dodge-attack`, target: 'attack', mode: 'disadvantage', filter: { direction: 'against' } },
      { id: `${curse.id}:dodge-save`, target: 'save', mode: 'advantage', filter: { ability: 'dex' } },
    ],
    restrictions: { noActions: true },
  };
}

/** Эффекты концентрации существа-источника на всех картах. */
export function concentratingEffectsOf(room: Room, token: Token): EffectInstance[] {
  const out: EffectInstance[] = [];
  for (const map of room.scene.maps) {
    for (const target of map.tokens) {
      out.push(...concentratingEffects(target.effects, token.id));
    }
  }
  return out;
}

/** Служебный якорь концентрации — явный флаг при создании (не эвристика по форме). */
function isConcentrationAnchor(effect: EffectInstance): boolean {
  return effect.anchor === true;
}

/**
 * Концентрация без цели: после снятия эффекта, если у каста (`sourceId` + `sourceKey`)
 * не осталось эффектов-целей и нет зоны — снимает концентрацию с кастера.
 * Области не трогаем: их триггеры живут, пока зона на карте.
 */
export function pruneConcentration(
  m: EffectsDeps,
  room: Room,
  sourceId: string,
  sourceKey: string
): { mapId: string; token: Token }[] {
  if (room.scene.maps.some((map) => map.zones.some((z) => z.sourceId === sourceId && z.sourceKey === sourceKey))) {
    return [];
  }
  for (const map of room.scene.maps) {
    for (const token of map.tokens) {
      const remains = token.effects.some(
        (e) => e.concentration && e.sourceId === sourceId && e.sourceKey === sourceKey && !isConcentrationAnchor(e)
      );
      if (remains) return [];
    }
  }
  return clearConcentration(m, room, sourceId);
}

/** Снимает все эффекты концентрации заклинателя; возвращает изменённые токены. */
export function clearConcentration(m: EffectsDeps, room: Room, sourceId: string): { mapId: string; token: Token }[] {
  const changed: { mapId: string; token: Token }[] = [];
  for (const map of room.scene.maps) {
    for (const token of map.tokens) {
      const removedIds = new Set(
        token.effects.filter((e) => e.concentration && e.sourceId === sourceId).map((e) => e.id)
      );
      if (!removedIds.size) continue;
      const ending = token.effects.filter((e) => removedIds.has(e.id));
      token.effects = token.effects.filter((e) => !removedIds.has(e.id));
      finalizeRemovedEffects(m, room, token, ending);
      changed.push({ mapId: map.id, token });
    }
    for (const entry of map.combat.entries) {
      const turn = map.combat.turns[entry.id];
      if (turn?.concentrationId && entry.tokenId === sourceId) turn.concentrationId = null;
    }
  }
  if (changed.length) m.saveSoon(room);
  return changed;
}

/** Запоминает эффект концентрации в состоянии хода заклинателя. */
export function setConcentration(m: EffectsDeps, room: Room, mapId: string, token: Token, effectId: string) {
  const turn = turnStateFor(room, mapId, token);
  if (!turn) return;
  turn.concentrationId = effectId;
  m.saveSoon(room);
}

/**
 * Долгий отдых: снимает с токенов персонажа все эффекты (с откатом maxHp),
 * их состояния и концентрацию (в т.ч. на других токенах). Возвращает изменения.
 */
export function clearEffectsForPlayer(m: EffectsDeps, room: Room, playerId: string): { mapId: string; token: Token }[] {
  const libId = room.controllers[playerId];
  if (!libId) return [];
  const changed = new Map<string, { mapId: string; token: Token }>();
  for (const map of room.scene.maps) {
    for (const token of map.tokens) {
      if (token.libraryItemId !== libId) continue;
      for (const c of clearConcentration(m, room, token.id)) changed.set(c.token.id, c);
      if (!token.effects.length) continue;
      const ending = [...token.effects];
      token.effects = [];
      finalizeRemovedEffects(m, room, token, ending);
      // Эффекты-цели с концентрацией: если это была последняя цель, концентрация
      // источника должна погаснуть, а не остаться висеть без эффектов.
      for (const effect of ending) {
        if (!effect.concentration || !effect.sourceId || !effect.sourceKey) continue;
        for (const c of pruneConcentration(m, room, effect.sourceId, effect.sourceKey)) {
          changed.set(c.token.id, c);
        }
      }
      changed.set(token.id, { mapId: map.id, token });
    }
  }
  if (changed.size) m.saveSoon(room);
  return [...changed.values()];
}

/**
 * Проверка концентрации при получении урона: СЛ 10 или половина урона.
 * При провале эффекты концентрации снимаются. null — концентрации нет.
 */
export function concentrationSaveInfo(
  room: Room,
  token: Token,
  damage: number
): { dc: number; advantage: boolean; names: string[] } | null {
  const active = concentratingEffectsOf(room, token);
  if (!active.length) return null;
  const dc = concentrationDc(damage);
  // Eldritch Mind / Extended Spell: преимущество на спасброски концентрации.
  const controllerId = controllerIdOfToken(room, token);
  const advantage =
    (!!controllerId && hasConcentrationAdvantage(room.sheets[controllerId] ?? {})) ||
    active.some((effect) => effect.concentrationAdvantage === true);
  const names = [...new Set(active.map((e) => e.name))];
  return { dc, advantage, names };
}

export function concentrationCheck(
  m: EffectsDeps,
  room: Room,
  token: Token,
  damage: number,
  forced?: ResolvedSaveRoll
):
  | {
      dc: number;
      roll: DiceRollResult;
      success: boolean;
      names: string[];
      changed: { mapId: string; token: Token }[];
    }
  | null {
  const info = concentrationSaveInfo(room, token, damage);
  if (!info) return null;
  const { roll, success } = forced ?? rollSave(room, token, 'con', info.dc, {
    advantage: info.advantage,
    concentration: true,
  });
  const changed = success ? [] : clearConcentration(m, room, token.id);
  return { dc: info.dc, roll, success, names: info.names, changed };
}

/** Навешивает «Без сознания»/«Мёртв»/ничего по состоянию HP (прочие состояния сохраняются). */
function applyDownState(m: EffectsDeps, room: Room, token: Token, downed: boolean, dead: boolean) {
  const rest = token.conditions.filter((c) => c.key !== 'unconscious' && c.key !== 'dead');
  if (dead) rest.push({ key: 'dead', name: conditionName('dead'), rounds: null });
  else if (downed) rest.push({ key: 'unconscious', name: conditionName('unconscious'), rounds: null });
  token.conditions = rest;
  if (downed || dead) endEffectsOnConditions(m, room, token);
}

/**
 * Снимает эффекты, привязанные к цели (Vex и подобные одноразовые): цель умерла —
 * держать их больше не на чем. Исключение — переносимые метки (Hex/Hunter's Mark):
 * они остаются на источнике, чтобы сработало «Перенести метку».
 */
function clearEffectsTargeting(
  m: EffectsDeps,
  room: Room,
  targetId: string
): { mapId: string; token: Token }[] {
  const changed: { mapId: string; token: Token }[] = [];
  for (const map of room.scene.maps) {
    for (const token of map.tokens) {
      const ids = token.effects
        .filter(
          (effect) =>
            !effect.actions?.some((action) => action.def?.retarget) &&
            effect.modifiers.some((mod) => mod.filter?.targetId === targetId)
        )
        .map((effect) => effect.id);
      for (const id of ids) {
        if (removeEffect(m, room, token, id) && !changed.some((c) => c.token === token)) {
          changed.push({ mapId: map.id, token });
        }
      }
    }
  }
  return changed;
}

/** Помечает все токены персонажа мёртвыми/живыми (по итогу death-сейвов). */
export function markControlledTokensDead(
  m: EffectsDeps,
  room: Room,
  playerId: string,
  dead: boolean
): { mapId: string; token: Token }[] {
  const libId = room.controllers[playerId];
  if (!libId) return [];
  const changed: { mapId: string; token: Token }[] = [];
  for (const map of room.scene.maps) {
    for (const token of map.tokens) {
      if (token.libraryItemId !== libId) continue;
      applyDownState(m, room, token, !dead, dead);
      changed.push({ mapId: map.id, token });
    }
  }
  if (changed.length) m.saveSoon(room);
  return changed;
}

/**
 * Изменяет HP токена с учётом канона: у персонажа HP живёт в PlayerResources
 * и зеркалится в токены, у монстров — прямо в токене. HP может уходить в минус.
 * Лечение сбрасывает death-сейвы; урон лежачему добавляет провал (крит — 2);
 * HP ≤ 0 → «Без сознания»/«Мёртв». Возвращает изменившиеся токены для рассылки.
 */
/** Урон снимает эффекты с триггером `damaged`/`endEffect` (Sleep, Hypnotic Pattern) вместе с состояниями. */
function wakeOnDamage(m: EffectsDeps, room: Room, token: Token): { mapId: string; token: Token }[] {
  const pruned = new Map<string, { mapId: string; token: Token }>();
  for (const effect of [...token.effects]) {
    if (!endsOn(effect, 'damaged')) continue;
    if (!removeEffect(m, room, token, effect.id)) continue;
    if (!effect.concentration || !effect.sourceId || !effect.sourceKey) continue;
    for (const c of pruneConcentration(m, room, effect.sourceId, effect.sourceKey)) pruned.set(c.token.id, c);
  }
  return [...pruned.values()];
}

/** Снимает Death Ward при падении до 0 HP; true — защита сработала (HP вместо этого = 1). */
function consumeDeathWard(m: EffectsDeps, room: Room, token: Token): boolean {
  const ward = token.effects.find((e) => hasTrigger(e, 'hpReachedZero'));
  if (!ward) return false;
  removeEffect(m, room, token, ward.id);
  return true;
}

/** Склеивает списки изменённых токенов без дублей (по id токена). */
function mergeChanges(
  base: { mapId: string; token: Token }[],
  extra: { mapId: string; token: Token }[]
): { mapId: string; token: Token }[] {
  const seen = new Set(base.map((c) => c.token.id));
  return [...base, ...extra.filter((c) => !seen.has(c.token.id))];
}

export function adjustTokenHp(
  m: EffectsDeps,
  room: Room,
  mapId: string,
  token: Token,
  delta: number,
  opts: { crit?: boolean; /** Событие урона (applyDamage): зажигает hp-триггеры; ручные правки — нет. */ damageEvent?: boolean } = {}
): { mapId: string; token: Token }[] {
  const woken = delta < 0 && opts.damageEvent ? wakeOnDamage(m, room, token) : [];
  // Урон в форме: сначала отдельный пул формы; обнуление — возврат.
  if (delta < 0 && token.shape) {
    const shape = token.shape;
    const absorbed = Math.min(shape.hp, -delta);
    shape.hp -= absorbed;
    delta += absorbed;
    // Polymorph: temp HP зверя обнулились — заклинание оканчивается (XPHB), избыток идёт в свои HP.
    // Wild Shape: форма живёт дальше (XPHB) — урон сверх пула уходит в свои HP, форма не спадает.
    if (shape.hp <= 0 && shape.kind === 'polymorph') revertShape(token, shapeGrid(room, mapId));
  }
  const controllerId = controllerIdOfToken(room, token);
  const res = controllerId ? room.resources[controllerId] : undefined;
  if (controllerId && res && res.hp.max > 0) {
    if (delta < 0 && res.hp.temp > 0) {
      const absorbed = Math.min(res.hp.temp, -delta);
      res.hp.temp -= absorbed;
      delta += absorbed;
    }
    const before = res.hp.current;
    let next = before + delta;
    next = Math.min(res.hp.max, next);
    if (delta < 0 && before > 0 && next <= 0 && opts.damageEvent && consumeDeathWard(m, room, token)) next = 1;
    res.hp.current = next;
    if (delta > 0) {
      // Лечение не оживляет: у мёртвого счётчики и «Мёртв» не сбрасываются (оживляет Revivify/ДМ).
      if (res.hp.deathFailures < 3) {
        res.hp.deathSuccesses = 0;
        res.hp.deathFailures = 0;
        if (next > 0) delete res.hp.stable;
      }
    } else if (delta < 0 && before <= 0) {
      // Урон по лежачему снимает стабильность и начинает death-сейвы заново.
      delete res.hp.stable;
      res.hp.deathSuccesses = 0;
      res.hp.deathFailures = Math.min(3, res.hp.deathFailures + (opts.crit ? 2 : 1));
    }
    m.saveSoon(room);
    const changed = m.characterTokens(room, controllerId);
    const dead = res.hp.deathFailures >= 3;
    for (const c of changed) {
      applyDownState(m, room, c.token, res.hp.current <= 0 && res.hp.deathFailures < 3, dead);
    }
    const cleared = dead ? clearEffectsTargeting(m, room, token.id) : [];
    return mergeChanges(mergeChanges(changed, woken), cleared);
  }
  const max = statNumber(token.hpMax);
  if (delta < 0 && token.hpTemp > 0) {
    const absorbed = Math.min(token.hpTemp, -delta);
    token.hpTemp -= absorbed;
    delta += absorbed;
  }
  let next = token.hpCurrent + delta;
  if (max > 0) next = Math.min(max, next);
  if (delta < 0 && token.hpCurrent > 0 && next <= 0 && opts.damageEvent && consumeDeathWard(m, room, token)) next = 1;
  const wasDead = token.conditions.some((c) => c.key === 'dead');
  token.hpCurrent = next;
  // Монстр мёртв при HP ≤ 0; лечение не оживляет (оживляет Revivify или снятие «Мёртв» ДМом).
  const dead = wasDead || next <= 0;
  applyDownState(m, room, token, !wasDead && next <= 0, dead);
  const cleared = dead ? clearEffectsTargeting(m, room, token.id) : [];
  m.saveSoon(room);
  return mergeChanges(mergeChanges([{ mapId, token }], woken), cleared);
}

/** Оживляет мёртвого (Revivify): HP = 1, death-сейвы и стабильность сброшены. */
export function reviveToken(
  m: EffectsDeps,
  room: Room,
  mapId: string,
  token: Token
): { mapId: string; token: Token }[] {
  const controllerId = controllerIdOfToken(room, token);
  const res = controllerId ? room.resources[controllerId] : undefined;
  if (controllerId && res && res.hp.max > 0) {
    res.hp.current = Math.min(res.hp.max, 1);
    res.hp.deathSuccesses = 0;
    res.hp.deathFailures = 0;
    delete res.hp.stable;
    m.saveSoon(room);
    const changed = m.characterTokens(room, controllerId);
    for (const c of changed) applyDownState(m, room, c.token, false, false);
    return changed;
  }
  const max = statNumber(token.hpMax);
  token.hpCurrent = max > 0 ? Math.min(max, 1) : 1;
  applyDownState(m, room, token, false, false);
  m.saveSoon(room);
  return [{ mapId, token }];
}

/** Стабилизирует существо на 0 HP (Spare the Dying): death-сейвы больше не бросаются. */
export function stabilizeToken(m: EffectsDeps, room: Room, token: Token): { mapId: string; token: Token }[] {
  const controllerId = controllerIdOfToken(room, token);
  const res = controllerId ? room.resources[controllerId] : undefined;
  if (!controllerId || !res || res.hp.max <= 0) return [];
  res.hp.stable = true;
  res.hp.deathFailures = 0;
  m.saveSoon(room);
  return m.characterTokens(room, controllerId);
}

/** Ручное снятие «Мёртв» (ДМ): сбрасывает death-сейвы и стабильность, лежачих — в «Без сознания». */
export function clearDeadState(m: EffectsDeps, room: Room, playerId: string): { mapId: string; token: Token }[] {
  const res = room.resources[playerId];
  if (!res) return [];
  res.hp.deathSuccesses = 0;
  res.hp.deathFailures = 0;
  delete res.hp.stable;
  m.saveSoon(room);
  const changed = m.characterTokens(room, playerId);
  for (const c of changed) applyDownState(m, room, c.token, res.hp.current <= 0, false);
  return changed;
}

