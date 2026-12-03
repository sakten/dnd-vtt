import {
  type ActionCost,
  type ActionDef,
  type AutomationPayload,
  type CharacterSheet,
  type PlayerResources,
  type Restrictions,
  type Spell,
  type Token,
  type TurnState,
} from 'shared/domain';
import {
  attackAvailable,
  automationForSpell,
  castableLevels,
  characterLevel,
  featSpellGrants,
  isHealingSpell,
  maxCastableLevel,
  slotSpendable,
  spellActionCost,
  spellAttackCount,
  spellAutomated,
  spellByDesign,
  spellDamageExpression,
  spellDamageParts,
  spellExtraTargets,
  spellHasArea,
  spellTargetKind,
} from 'shared/rules';
import { t, type MessageKey } from '../i18n';

/** Секция панели для заклинания; 'other' — свободные/особые. */
export function spellSlotOf(spell: Spell, opts: { actionCast?: boolean } = {}): 'action' | 'bonus' | 'reaction' | 'other' {
  const cost = opts.actionCast ? 'action' : spellActionCost(spell);
  return cost === 'action' || cost === 'bonus' || cost === 'reaction' ? cost : 'other';
}

/** Долгое накладывание (1 минута и больше): в бою заклинание недоступно. */
export function longCastInCombat(
  spell: Spell,
  combatActive: boolean,
  opts: { actionCast?: boolean } = {}
): boolean {
  return combatActive && !opts.actionCast && spellActionCost(spell) === 'special';
}

/** Накладывает ли заклинание эффекты — напрямую или аурой/триггерами зоны. */
export function spellHasEffects(spell: Spell): boolean {
  const payload = (p: AutomationPayload | undefined) => !!p?.effects?.length;
  const def = automationForSpell(spell);
  if (payload(def)) return true;
  const zone = def.zone;
  if (!zone) return false;
  return payload(zone.aura) || Object.values(zone.triggers ?? {}).some(payload);
}

/** Порядок иконок: эффекты → авто-механика → неавтоматизированные (красная точка), внутри — круг и название. */
export function sortPanelSpells(spells: Spell[]): Spell[] {
  const rank = (s: Spell) => (spellAutomated(s) ? (spellHasEffects(s) ? 0 : 1) : 2);
  return [...spells].sort(
    (a, b) => rank(a) - rank(b) || a.level - b.level || a.name.localeCompare(b.name)
  );
}

/**
 * Фильтры панели действий: уровень (0 — фокус, 1–6, 'all'); в бою скрыты долгие
 * касты (1 минута и больше) и заклинания с красной меткой manual (неавтоматизированные;
 * byDesign-плашки остаются). Вне боя показываются все.
 */
export function spellPanelFiltered(
  spell: Spell,
  opts: { combatActive: boolean; level: 'all' | number }
): boolean {
  if (opts.level !== 'all' && spell.level !== opts.level) return false;
  if (!opts.combatActive) return true;
  if (spellActionCost(spell) === 'special') return false;
  return spellAutomated(spell) || spellByDesign(spell);
}

const ACTION_COST_KEYS: Record<ActionCost, MessageKey> = {
  action: 'ui.actionCost.action',
  bonus: 'ui.actionCost.bonus',
  reaction: 'ui.actionCost.reaction',
  movement: 'ui.actionCost.movement',
  legendary: 'ui.actionCost.legendary',
  lair: 'ui.actionCost.lair',
  free: 'ui.actionCost.free',
  special: 'ui.actionCost.special',
};

/** Текст стоимости действия (для попапа заклинания). */
export function actionCostText(cost: ActionCost): string {
  return t(ACTION_COST_KEYS[cost]);
}

/** Кастер заклинания: персонаж (ячейки в ресурсах) или монстр (ячейки статблока). */
export interface CasterInfo {
  isCharacter: boolean;
  resources: PlayerResources | null;
  token: Token | undefined;
  /** Заклинания фитов с доступным бесплатным кастом (Magic Initiate). */
  freeCastKeys?: Set<string>;
  /** Заклинания инвокаций «по желанию» (без ячейки, без ограничения). */
  atWillKeys?: Set<string>;
}

/** Заклинания фитов, доступные к бесплатному касту без ячейки (заряд ещё не потрачен). */
export function featFreeCastKeys(
  sheet: CharacterSheet | null | undefined,
  resources: PlayerResources | null | undefined
): Set<string> {
  const keys = new Set<string>();
  if (!sheet || !resources) return keys;
  for (const grant of featSpellGrants(sheet.choices)) {
    if (grant.level === 0) continue;
    const item = resources.resources.find((r) => r.key === `${grant.className}:freeCast`);
    if (item && item.current > 0) keys.add(grant.key);
  }
  return keys;
}

/** Максимальный доступный круг заклинания для кастера. */
export function maxCastableForSpell(spell: Spell, caster: CasterInfo): number {
  const base = caster.isCharacter
    ? maxCastableLevel(spell, caster.resources ?? null)
    : maxCastableLevel(spell, null, caster.token?.statblock?.spellcasting?.slots);
  if (caster.atWillKeys?.has(spell.key)) return Math.max(base, spell.level);
  return caster.freeCastKeys?.has(spell.key) ? Math.max(base, spell.level) : base;
}

/** Круги ячеек в наличии для апкаста (без пустых промежуточных кругов). */
export function castLevelsForSpell(spell: Spell, caster: CasterInfo): number[] {
  if (caster.atWillKeys?.has(spell.key)) return spell.level > 0 ? [spell.level] : [];
  const levels = caster.isCharacter
    ? castableLevels(spell, caster.resources ?? null)
    : castableLevels(spell, null, caster.token?.statblock?.spellcasting?.slots);
  if (caster.freeCastKeys?.has(spell.key) && spell.level > 0 && !levels.includes(spell.level)) {
    return [...levels, spell.level].sort((a, b) => a - b);
  }
  return levels;
}

/** Контекст хода для проверок экономики действий. */
export interface TurnContext {
  combatActive: boolean;
  isActive: boolean;
  turn: TurnState | null | undefined;
  ownTurn: TurnState | null | undefined;
  incapacitated: boolean;
  controlled: boolean;
  /** Ограничения экономики от условий/эффектов (`restrictionsFor`). */
  restrictions: Restrictions;
}

/** Доступен ли слот для действия (без учёта ресурсов/ячеек). */
export function canSpendSlot(ctx: TurnContext, slot: ActionCost, actionId: string, unarmed = false): boolean {
  if (ctx.incapacitated || !ctx.controlled) return false;
  if (!ctx.combatActive) return true;
  if (!ctx.isActive && slot !== 'reaction') return false;
  const turn = ctx.isActive ? ctx.turn : ctx.ownTurn;
  if (!turn) return ctx.isActive ? false : true;
  if ((actionId === 'attack' || actionId === 'unarmedStrike') && slot === 'action') {
    const isUnarmed = unarmed || actionId === 'unarmedStrike';
    return attackAvailable(turn, ctx.restrictions, { unarmed: isUnarmed });
  }
  return slotSpendable(turn, ctx.restrictions, slot);
}

/** Хватает ли ресурса на классовую черту и доступен ли её слот. */
export function canUseFeature(f: ActionDef, ctx: TurnContext, resourceLeft: number | null): boolean {
  if (ctx.incapacitated || !ctx.controlled) return false;
  const amount = Math.max(1, f.resourceAmount ?? 1);
  if (resourceLeft !== null && resourceLeft < amount) return false;
  if (!ctx.combatActive) return true;
  if (!ctx.isActive && !f.costs.includes('reaction')) return false;
  const turn = ctx.isActive ? ctx.turn : ctx.ownTurn;
  if (!turn) return ctx.isActive ? false : true;
  return f.costs.some((c) => slotSpendable(turn, ctx.restrictions, c));
}

/** Слот для черты: доступный из её cost или первый заявленный. */
export function featureSlot(f: ActionDef, ctx: TurnContext): ActionCost {
  if (!ctx.combatActive) return f.costs[0] ?? 'special';
  if (!ctx.isActive && f.costs.includes('reaction')) return 'reaction';
  const turn = ctx.isActive ? ctx.turn : ctx.ownTurn;
  if (!turn) return f.costs[0] ?? 'special';
  return f.costs.find((c) => slotSpendable(turn, ctx.restrictions, c)) ?? f.costs[0] ?? 'special';
}

/** Данные попапа заклинания: доступный круг, режим цели, урон/лечение. */
export interface SpellCastInfo {
  isCantrip: boolean;
  maxLevel: number;
  canCast: boolean;
  levels: number[];
  area: boolean;
  self: boolean;
  /** Цели собираются сервером по радиусу от кастера (Beacon of Hope) — выбор не нужен. */
  autoTargets: boolean;
  projectiles: number;
  effectTargetCount: number;
  multi: boolean;
  multiCount: number;
  /** Мультивыбор: существа-цели (без повторов) или снаряды. */
  multiKind: 'targets' | 'projectiles';
  attacky: boolean;
  expression: string | null;
  damageText: string | null;
  /** Круг ячейки для накладывания; undefined — фокус. */
  slotLevel: number | undefined;
}

export function spellCastInfo(
  spell: Spell,
  level: number,
  caster: CasterInfo & { classes: CharacterSheet['classes'] | null }
): SpellCastInfo {  const isCantrip = spell.level === 0;
  const maxLevel = maxCastableForSpell(spell, caster);
  const canCast = isCantrip || maxLevel >= spell.level;
  const area = spellHasArea(spell);
  const self = spellTargetKind(spell) === 'self';
  const charLevel = caster.classes ? characterLevel(caster.classes) : 1;
  const def = automationForSpell(spell, { castLevel: level, characterLevel: charLevel });
  // Chain Lightning: скачки добираются авто — клиент выбирает только первую цель.
  const projectiles = def.chain ? 1 : spellAttackCount(spell, level, charLevel);
  const autoTargets = !!def.autoTargets;
  // Shillelagh: кости данных — кость оружия по тирам, отдельного урона у заклинания нет.
  const weaponBuff = def.effects?.some((e) => e.weaponOverride) === true;
  const baseTargets = Math.max(
    def.targets ?? 0,
    def.effects?.reduce((max, d) => Math.max(max, d.to === 'targets' ? d.targets ?? 1 : 0), 0) ?? 0
  );
  // Апкаст на несколько целей (Hold Person: +1 существо за круг выше 2-го).
  const effectTargetCount = baseTargets ? baseTargets + spellExtraTargets(spell, level) : 0;
  const multi = !area && (projectiles > 1 || effectTargetCount > 1);
  const multiCount = effectTargetCount > 1 ? effectTargetCount : projectiles;
  const attacky = !!spell.spellAttack || !!spell.save;
  const expression = weaponBuff ? null : spellDamageExpression(spell, level, charLevel);
  // False Life: временные хиты вместо лечения/урона.
  const tempHp = def.utility?.kind === 'tempHp' ? def.utility.dice : undefined;
  // Составной урон/атака+всплеск (Flame Strike, Ice Knife): части из каталога.
  const parts = spellDamageParts(spell);
  const damageText = tempHp
    ? `${t('ui.actionRules.tempHp')}: ${tempHp}`
    : parts?.length
      ? `${t(isHealingSpell(spell) ? 'ui.actionRules.healing' : 'ui.actionRules.damage')}: ${parts
          .map((part) => `${part.dice}${part.types.length ? ` (${part.types.join(', ')})` : ''}`)
          .join(' + ')}`
      : def.lifeTransfer && expression
        ? `${t('ui.actionRules.selfDamage')}: ${expression} · ${t('ui.spellMech.healing')} ×${def.lifeTransfer.factor}`
        : expression && spell.damage
          ? `${t(isHealingSpell(spell) ? 'ui.actionRules.healing' : 'ui.actionRules.damage')}: ${expression}${
              spell.damage.types.length ? ` (${spell.damage.types.join(', ')})` : ''
            }`
          : null;
  const levels = isCantrip || !canCast ? [] : castLevelsForSpell(spell, caster);
  return {
    isCantrip,
    maxLevel,
    canCast,
    levels,
    area,
    self,
    autoTargets,
    projectiles,
    effectTargetCount,
    multi,
    multiCount,
    multiKind: effectTargetCount > 1 ? 'targets' : 'projectiles',
    attacky,
    expression,
    damageText,
    slotLevel: isCantrip ? undefined : level,
  };
}

/** План быстрого каста «на себя» (Ctrl+клик): круг и нужен ли targetIds. */
export interface SelfCastPlan {
  slotLevel: number | undefined;
  targetSelf: boolean;
}

export function selfCastPlan(
  spell: Spell,
  caster: CasterInfo & { classes: CharacterSheet['classes'] | null }
): SelfCastPlan | null {
  const level = castLevelsForSpell(spell, caster)[0] ?? spell.level;
  const info = spellCastInfo(spell, level, caster);
  if (!info.canCast || info.area || info.multi || info.autoTargets) return null;
  const def = automationForSpell(spell, {
    castLevel: info.slotLevel ?? level,
    characterLevel: caster.classes ? characterLevel(caster.classes) : 1,
  });
  if (def.utility?.kind === 'teleport' || def.utility?.kind === 'scatter' || def.utility?.kind === 'telekinesis') {
    return null;
  }
  if (def.zone || def.summon || def.shape) return null;
  if (info.self) {
    if (def.targeting?.kind === 'creature') return null;
    return { slotLevel: info.slotLevel, targetSelf: false };
  }
  const distance = spell.range.distance?.type;
  if (distance === 'touch' || distance === 'feet') {
    return { slotLevel: info.slotLevel, targetSelf: true };
  }
  return null;
}
