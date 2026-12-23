import type { AbilityKey } from '../domain/core';
import { abilityMod } from '../domain/core';
import type { EffectInstance } from '../domain/effects';
import type { FeatureChoice } from '../domain/feature';
import type { InventoryItem, ItemDef } from '../domain/items';
import type { CharacterSheet, ClassLevel, SheetHands } from '../domain/sheet';
import type { AttackEntry } from '../domain/token';
import { proficiencyBonus } from './classes';
import { handAttackOf, handOccupied, isTwoHandedAttack, rightGrip, type HandKey } from './hands';
import { effectiveAbilities, findItemDef } from './items';
import { kenseiWeaponKeyOf } from './kensei';
import { d20Expr, d20WithBonus } from './sheet';
import { sheetProficiencyExpr } from './spellLimits';
import {
  damageExpression,
  isMonkWeapon,
  thrownRange,
  weaponAbilityMod,
  weaponAttackEntry,
  weaponByKey,
  type WeaponContext,
} from './weapons';

/** Контекст оружия из листа персонажа (характеристики, классы, выборы). */
export function weaponContextOf(
  sheet?: CharacterSheet | null,
  effects?: readonly { abilitySet?: Partial<Record<AbilityKey, number>> }[] | null
): WeaponContext {
  return {
    abilities: effectiveAbilities(sheet, effects),
    classes: sheet?.classes ?? [],
    ...(sheet?.choices ? { choices: sheet.choices } : {}),
    ...(sheet ? { proficiency: sheetProficiencyExpr(sheet) } : {}),
  };
}

/** Лоадаут актора: атаки, руки и контекст пересчёта оружия. */
export interface ActorLoadout {
  attacks: AttackEntry[];
  hands?: SheetHands;
  context: WeaponContext;
}

export interface LoadoutInput {
  /** Сохранённые атаки (листа персонажа или токена/формы) — выбирает вызывающий. */
  attacks?: AttackEntry[];
  hands?: SheetHands;
  /** Инвентарь листа: предмет в левой руке (щит/held) блокирует двуручный хват. */
  inventory?: InventoryItem[];
  effects?: EffectInstance[];
  abilities?: Partial<Record<AbilityKey, number>>;
  classes?: ClassLevel[];
  choices?: FeatureChoice[];
  /** Бонус владения из листа: число или кость (`d6`); нет — по уровням классов. */
  proficiency?: string;
  /** Кастомные предметы комнаты: у них тоже бывают `weapon` (кастомное оружие). */
  customItems?: readonly ItemDef[] | null;
}

/** Префикс синтетических id атак Shadow Blade (`shadow:<effectId>[:thrown]`). */
export const SHADOW_BLADE_PREFIX = 'shadow:';

/** id эффекта-клинка тени из синтетической атаки (undefined — обычная запись листа). */
export function shadowBladeEffectIdOf(attack: AttackEntry): string | undefined {
  const id = attack.id;
  if (!id?.startsWith(SHADOW_BLADE_PREFIX)) return undefined;
  return id.slice(SHADOW_BLADE_PREFIX.length).replace(/:thrown$/, '');
}

/** Брошенный клинок тени (дальняя синтетическая атака) — после броска клинок исчезает. */
export function isShadowBladeThrown(attack: AttackEntry): boolean {
  return !!attack.id?.startsWith(SHADOW_BLADE_PREFIX) && !!attack.id.endsWith(':thrown');
}

/** Атаки клинка тени: ближняя 5 фт и метание 20/60 (психический, ловкость/сила). */
function shadowBladeEntries(effect: EffectInstance, context: WeaponContext): AttackEntry[] {
  const blade = effect.shadowBlade;
  if (!blade?.inHand) return [];
  const totalLevel = context.classes.reduce((acc, c) => acc + Math.max(1, c.level), 0);
  const pb = context.proficiency?.trim() || String(proficiencyBonus(totalLevel || 1));
  const mod = Math.max(abilityMod(context.abilities.str ?? 10), abilityMod(context.abilities.dex ?? 10));
  const melee: AttackEntry = {
    id: `${SHADOW_BLADE_PREFIX}${effect.id}`,
    name: 'Клинок тени',
    hit: d20WithBonus(pb, mod),
    damage: damageExpression(blade.dice, mod),
    damageType: 'psychic',
    rangeType: 'melee',
    rangeNormal: 5,
    rangeLong: 0,
  };
  return [
    melee,
    {
      ...melee,
      id: `${melee.id}:thrown`,
      name: 'Клинок тени (метание)',
      rangeType: 'ranged',
      rangeNormal: 20,
      rangeLong: 60,
    },
  ];
}

/**
 * Производный лоадаут: сохранённые атаки/руки + оружие и оверрайды от активных
 * эффектов (Shadow Blade — временный клинок в правой руке, Shillelagh — кость и
 * характеристика клуба/посоха) + оружие монаха (кость боевых искусств и лучшая
 * из Силы/Ловкости). Чистая функция, одинаковая на клиенте и сервере,
 * поэтому порядок и индексы атак совпадают. Без таких эффектов возвращает исходные
 * значения без копирования.
 */
export function loadoutOf(input: LoadoutInput): ActorLoadout {
  const attacks = input.attacks ?? [];
  const context: WeaponContext = {
    abilities: input.abilities ?? {},
    classes: input.classes ?? [],
    ...(input.choices ? { choices: input.choices } : {}),
    ...(input.proficiency ? { proficiency: input.proficiency } : {}),
  };
  const effects = input.effects ?? [];
  const hasOverrides = effects.some((e) => e.weaponOverride);
  const attackAbility = effects.find((e) => e.attackAbility)?.attackAbility;
  const blades = effects.filter((e) => e.shadowBlade);
  // Профишенси-бонус листа мог измениться после добавления оружия: авто-формулы
  // пересобираем из текущего контекста, ручные — не трогаем.
  const refreshAuto = (attack: AttackEntry): AttackEntry =>
    applyAutoWeaponFields(attack, attacks, input.hands, context, input.inventory, effects);
  // Монах: оружие монаха (2024) и кэнсэй-оружие основной руки — max(Сила, Ловкость) и кость боевых искусств.
  const monkLevel = context.classes.find((c) => c.className === 'monk')?.level ?? 0;
  const kenseiKey = kenseiWeaponKeyOf({ attacks, hands: input.hands, classes: input.classes });
  const hasMonk =
    monkLevel > 0 &&
    attacks.some(
      (attack) =>
        !!attack.weaponKey &&
        (attack.weaponKey === kenseiKey || isMonkWeapon(weaponByKey(attack.weaponKey)))
    );
  const hasAuto = attacks.some((a) => a.manualHit === false || a.manualDamage === false);
  // Предмет-оружие в руке (посох как Quarterstaff): своя атака, если в листе нет такой же.
  const itemWeapons = itemWeaponEntries(input, context, attacks, effects);
  if (!hasOverrides && !blades.length && !hasMonk && !attackAbility && !hasAuto && !itemWeapons.length) {
    return { attacks, hands: input.hands, context };
  }
  let mapped = hasAuto ? attacks.map(refreshAuto) : attacks;
  // Монах — после авто-обновления: его кость/характеристика имеют приоритет.
  if (hasMonk) {
    mapped = mapped.map((attack) =>
      applyMonkWeapon(attack, mapped, input.hands, context, kenseiKey, input.inventory, effects)
    );
  }
  if (hasOverrides) mapped = mapped.map((attack) => applyWeaponOverrides(attack, effects, context));
  const extra = blades.flatMap((effect) => shadowBladeEntries(effect, context));
  let result = extra.length ? [...mapped, ...extra] : mapped;
  if (itemWeapons.length) result = [...result, ...itemWeapons];
  // Пение клинка (Bladework): атака и урон оружием — от заклинательной характеристики.
  if (attackAbility) result = result.map((attack) => applyAttackAbilityOverride(attack, effects, context));
  // Клинок тени занимает правую руку вместо оружия; после конца эффекта руки возвращаются.
  const activeBlade = blades.find((e) => e.shadowBlade?.inHand);
  const hands = activeBlade ? { ...input.hands, right: `${SHADOW_BLADE_PREFIX}${activeBlade.id}` } : input.hands;
  return { attacks: result, hands, context };
}

/**
 * Синтетические атаки предмета-оружия: ближняя запись и, если предмет можно метнуть
 * (`ItemWeaponDef.thrown` или свойство Thrown базового оружия), — бросковая запись
 * с теми же формулами (характеристика броскового ближнего боя — Сила/finesse) и
 * пометкой `returning`, если оружие возвращается в руку.
 */
export function itemWeaponAttacks(
  def: Pick<ItemDef, 'name' | 'weapon'>,
  itemId: string,
  context: WeaponContext,
  opts: { grip?: '1h' | '2h'; includeMelee?: boolean; includeThrown?: boolean } = {}
): AttackEntry[] {
  const spec = def.weapon;
  if (!spec) return [];
  const weapon = weaponByKey(spec.weaponKey);
  if (!weapon) return [];
  const out: AttackEntry[] = [];
  if (opts.includeMelee !== false) {
    const base = weaponAttackEntry(weapon, context, opts.grip ? { grip: opts.grip } : {});
    out.push({ ...base, id: `item-weapon:${itemId}`, name: def.name });
  }
  const thrown = opts.includeThrown !== false ? (spec.thrown ?? thrownRange(weapon)) : undefined;
  if (thrown && thrown.normal > 0 && opts.includeThrown !== false) {
    const base = weaponAttackEntry(weapon, context);
    out.push({
      ...base,
      id: `item-weapon:${itemId}:thrown`,
      name: `${def.name} (метание)`,
      rangeType: 'ranged',
      rangeNormal: thrown.normal,
      rangeLong: thrown.long,
      ...(spec.returning ? { returning: true } : {}),
    });
  }
  return out;
}

/**
 * Синтетические атаки предметов-оружий в руке (посох как Quarterstaff). Если в листе
 * уже есть атака с тем же `weaponKey`, она усиливается пассивными модификаторами
 * предмета (атака/урон с `filter.weaponKey`) — отдельная запись не нужна; бросковая
 * запись добавляется, если у предмета есть бросок, а в листе его ещё нет.
 */
function itemWeaponEntries(
  input: LoadoutInput,
  context: WeaponContext,
  attacks: AttackEntry[],
  effects: EffectInstance[]
): AttackEntry[] {
  const out: AttackEntry[] = [];
  for (const item of input.inventory ?? []) {
    if (!item.equipped || !item.hand) continue;
    const def = findItemDef(item.key, input.customItems);
    const spec = def?.weapon;
    if (!def || !spec) continue;
    const weapon = weaponByKey(spec.weaponKey);
    if (!weapon) continue;
    const hasBase = attacks.some((attack) => attack.weaponKey === spec.weaponKey);
    const hasRanged = attacks.some(
      (attack) => attack.weaponKey === spec.weaponKey && attack.rangeType === 'ranged'
    );
    const thrown = spec.thrown ?? thrownRange(weapon);
    if (hasBase && (hasRanged || !thrown)) continue;
    const other: HandKey = item.hand === 'right' ? 'left' : 'right';
    const otherOccupied =
      handOccupied(attacks, input.hands, other, input.inventory, effects) ||
      (other === 'left' && isTwoHandedAttack(handAttackOf(attacks, input.hands, 'right')));
    const versatile = weapon.properties.includes('V');
    const grip = versatile ? (otherOccupied ? '1h' : '2h') : undefined;
    out.push(
      ...itemWeaponAttacks(def, item.id, context, {
        ...(grip ? { grip } : {}),
        includeMelee: !hasBase,
        includeThrown: !!thrown && !hasRanged,
      })
    );
  }
  return out;
}

/**
 * Авто-атака из списка оружия: пересобирает попадание/урон из текущего контекста
 * (актуальный профишенси-бонус/характеристики), не трогая ручные формулы.
 */
function applyAutoWeaponFields(
  attack: AttackEntry,
  attacks: AttackEntry[],
  hands: SheetHands | undefined,
  context: WeaponContext,
  inventory?: InventoryItem[],
  effects?: EffectInstance[]
): AttackEntry {
  if (!attack.weaponKey || (attack.manualHit !== false && attack.manualDamage !== false)) return attack;
  const weapon = weaponByKey(attack.weaponKey);
  if (!weapon) return attack;
  const grip = hands?.right === attack.id ? rightGrip(attacks, hands, inventory, effects) : undefined;
  const base = weaponAttackEntry(weapon, context, grip ? { grip } : {});
  const hit = attack.manualHit === false ? base.hit : attack.hit;
  const damage = attack.manualDamage === false ? base.damage : attack.damage;
  if (hit === attack.hit && damage === attack.damage) return attack;
  return { ...attack, hit, damage };
}

/**
 * Монах: оружие монаха (простое рукопашное/лёгкое воинское) и кэнсэй-оружие
 * основной руки — попадание и урон от лучшей характеристики, кость боевых
 * искусств вместо меньшей кости оружия (XGE «Kensei Weapons» / PHB'24 «Martial Arts»).
 * Имя, тип урона и дистанции остаются из листа.
 */
function applyMonkWeapon(
  attack: AttackEntry,
  attacks: AttackEntry[],
  hands: SheetHands | undefined,
  context: WeaponContext,
  kenseiKey: string | undefined,
  inventory?: InventoryItem[],
  effects?: EffectInstance[]
): AttackEntry {
  if (!attack.weaponKey) return attack;
  const weapon = weaponByKey(attack.weaponKey);
  if (!weapon || weapon.unarmed) return attack;
  const kensei = attack.weaponKey === kenseiKey;
  if (!kensei && !isMonkWeapon(weapon)) return attack;
  const baseOpts = {
    ...(!kensei && hands?.right === attack.id ? { grip: rightGrip(attacks, hands, inventory, effects) } : {}),
  };
  const entry = weaponAttackEntry(weapon, context, { ...baseOpts, monkWeapon: true });
  // Пометка: `false` — явный авторасчёт (добавлено из списка); иначе формула ручная.
  const autoHit = attack.manualHit === false;
  const autoDamage = attack.manualDamage === false;
  const hit = autoHit ? entry.hit : attack.hit;
  const damage = autoDamage ? entry.damage : attack.damage;
  if (hit === attack.hit && damage === attack.damage) return attack;
  return { ...attack, hit, damage };
}

/**
 * Подмена атаки оружия эффектами (Shillelagh): кость, тип урона и характеристика
 * (`abilityMod` зафиксирован при касте). `offhand` — вторая рука: урон без
 * модификатора (как `weaponAttackEntry` с `offhand: true`).
 */
export function applyWeaponOverrides(
  attack: AttackEntry,
  effects: EffectInstance[] | undefined,
  context: WeaponContext,
  opts: { offhand?: boolean } = {}
): AttackEntry {
  if (!attack.weaponKey) return attack;
  let result = attack;
  for (const override of effects ?? []) {
    const o = override.weaponOverride;
    if (!o || !o.weapons.includes(attack.weaponKey)) continue;
    const totalLevel = context.classes.reduce((acc, c) => acc + Math.max(1, c.level), 0);
    const pb = context.proficiency?.trim() || String(proficiencyBonus(totalLevel || 1));
    const mod = opts.offhand ? Math.min(0, o.abilityMod) : o.abilityMod;
    result = {
      ...result,
      hit: d20WithBonus(pb, o.abilityMod),
      damage: damageExpression(o.dice, mod),
      damageType: o.damageType,
    };
  }
  return result;
}

/** Характеристика подмены для конкретной атаки: эффект с `attackAbilityWeapons` — только своё оружие. */
function attackAbilityFor(
  effects: EffectInstance[] | undefined,
  attack: AttackEntry
): EffectInstance['attackAbility'] {
  for (const effect of effects ?? []) {
    if (!effect.attackAbility) continue;
    if (
      effect.attackAbilityWeapons?.length &&
      (!attack.weaponKey || !effect.attackAbilityWeapons.includes(attack.weaponKey))
    ) {
      continue;
    }
    return effect.attackAbility;
  }
  return undefined;
}

/** Характеристика, которой сейчас считается попадание этим оружием (без подмены эффектом). */
function hitAbilityMod(attack: AttackEntry, context: WeaponContext): number | undefined {
  const str = abilityMod(context.abilities.str ?? 10);
  const dex = abilityMod(context.abilities.dex ?? 10);
  if (attack.kind === 'unarmed') {
    const monk = context.classes.some((c) => c.className === 'monk' && c.level > 0);
    return monk ? dex : str;
  }
  const weapon = attack.weaponKey ? weaponByKey(attack.weaponKey) : undefined;
  if (!weapon) {
    // Синтетический клинок тени бьёт лучшей из Силы/Ловкости.
    return attack.id?.startsWith(SHADOW_BLADE_PREFIX) ? Math.max(str, dex) : undefined;
  }
  const monkLevel = context.classes.find((c) => c.className === 'monk')?.level ?? 0;
  if (monkLevel > 0 && weapon.rangeType === 'melee' && isMonkWeapon(weapon)) return Math.max(str, dex);
  return weaponAbilityMod(weapon, context);
}

/** Подстановка числового модификатора вместо переменной str/dex в формуле. */
function substituteAbility(expression: string, mod: number): string | null {
  if (!/\b(?:str|dex)\b/i.test(expression)) return null;
  return expression.replace(/([+-]?)\s*\b(?:str|dex)\b/gi, (_match, sign: string) => {
    const value = sign === '-' ? -mod : mod;
    return `${value >= 0 ? '+' : ''}${value}`;
  });
}

/**
 * Пение клинка: броски атаки и урона оружием — от указанной характеристики
 * (заклинательной для Bladesong) вместо Силы/Ловкости. Ручные/магические бонусы
 * к формулам сохраняются;
 * `offhand` — урон второй рукой (без модификатора, если он положительный).
 */
export function applyAttackAbilityOverride(
  attack: AttackEntry,
  effects: EffectInstance[] | undefined,
  context: WeaponContext,
  opts: { offhand?: boolean } = {}
): AttackEntry {
  const ability = attackAbilityFor(effects, attack);
  if (!ability) return attack;
  const oldMod = hitAbilityMod(attack, context);
  if (oldMod === undefined) return attack;
  const newMod = abilityMod(context.abilities[ability] ?? 10);
  const oldDamageMod = opts.offhand ? Math.min(0, oldMod) : oldMod;
  const newDamageMod = opts.offhand ? Math.min(0, newMod) : newMod;
  let hit = attack.hit.trim();
  let damage = attack.damage.trim();

  // Формулы с переменной характеристики: подставляем числовой модификатор.
  hit = substituteAbility(hit, newMod) ?? hit;
  damage = substituteAbility(damage, newDamageMod) ?? damage;

  // Формулы с готовыми числами: сдвигаем бонус на разницу характеристик.
  if (hit === attack.hit.trim()) {
    const literal = /^d20\s*([+-]\s*\d+)?$/i.exec(hit);
    if (literal) {
      const flat = literal[1] ? Number(literal[1].replace(/\s+/g, '')) : 0;
      hit = d20Expr(flat - oldMod + newMod);
    }
  }
  if (damage === attack.damage.trim()) {
    const literal = /^((?:\d+)?d\d+)\s*([+-]\s*\d+)?$/i.exec(damage);
    if (literal) {
      const flat = literal[2] ? Number(literal[2].replace(/\s+/g, '')) : 0;
      damage = damageExpression(literal[1]!, flat - oldDamageMod + newDamageMod);
    }
  }

  if (hit === attack.hit && damage === attack.damage) return attack;
  return { ...attack, hit, damage };
}

/** Оружие в руке из лоадаута (с учётом производных от эффектов). */
export function handOf(loadout: ActorLoadout, hand: HandKey): AttackEntry | undefined {
  return handAttackOf(loadout.attacks, loadout.hands, hand);
}

/**
 * Оружие правой руки для каста «оружием» с `anyWeapon` (True Strike): если цель
 * дальше ближней дистанции, берём дальнюю (метательную) запись того же оружия
 * из листа — копьё/кинжал. Иначе — обычная рука.
 */
export function spellWeaponEntry(loadout: ActorLoadout, targetFeet: number): AttackEntry | undefined {
  const right = handOf(loadout, 'right');
  if (!right) return undefined;
  if (right.rangeType !== 'melee' || targetFeet <= (right.rangeNormal || 5)) return right;
  const ranged = loadout.attacks.find(
    (attack) =>
      !!attack.weaponKey &&
      attack.weaponKey === right.weaponKey &&
      attack.rangeType !== 'melee' &&
      (attack.rangeLong || attack.rangeNormal || 0) >= targetFeet
  );
  return ranged ?? right;
}
