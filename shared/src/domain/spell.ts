import type { AreaSpec } from './actions';
import type { AutomationSpec } from './automationSpec';
import type { AbilityKey } from './core';
import type { DamagePartRole } from './damage';
import type { ConditionKey } from './effects';

/**
 * Доменные типы заклинаний: каноническая запись, метаданные и материализованная
 * automation. Не зависят от rules — компилятор и нормализация живут выше.
 */

export type SpellSource = 'XPHB' | 'XGE' | 'TCE' | 'CBT' | 'GHLoE' | 'HB' | 'SGEHPP' | 'CUSTOM';

export type SpellSchool =
  | 'Abjuration'
  | 'Conjuration'
  | 'Divination'
  | 'Enchantment'
  | 'Evocation'
  | 'Illusion'
  | 'Necromancy'
  | 'Transmutation';

export interface SpellTime {
  number: number;
  unit: string;
  condition?: string;
}

export interface SpellDistance {
  type: string;
  amount?: number;
}

export interface SpellRange {
  type: string;
  distance?: SpellDistance;
}

export interface SpellDuration {
  type: string;
  concentration?: boolean;
  duration?: SpellDistance;
  ends?: string[];
}

export interface SpellComponents {
  v?: boolean;
  s?: boolean;
  m?: string | boolean;
}

export interface SpellDamagePart {
  /** Кость урона части (без типа). */
  dice: string;
  /** Типы части из текста (`Radiant or Necrotic` → два — выбор при касте). */
  types: string[];
  /** Роль части — выбирается билдером по роли, не по индексу. */
  role: DamagePartRole;
}

export interface SpellDamage {
  dice: string[];
  types: string[];
  /** Части документа в порядке появления (`{@damage}` + тип рядом); нет — не выражены. */
  parts?: SpellDamagePart[];
}

export interface Spell {
  /** Уникальный ключ `источник:имя`. */
  key: string;
  name: string;
  source: SpellSource;
  level: number;
  school: SpellSchool;
  ritual?: boolean;
  concentration?: boolean;
  time: SpellTime[];
  range: SpellRange;
  components: SpellComponents;
  duration: SpellDuration[];
  /** Классы (наши ключи), у которых заклинание в списке. */
  classes: string[];
  damage?: SpellDamage;
  save?: AbilityKey[];
  spellAttack?: 'melee' | 'ranged';
  /** Лечение: кости есть, а типа урона нет. */
  healing?: boolean;
  /** Успешный спасбросок даёт половину урона (иначе 0). */
  saveHalf?: boolean;
  /** Коды areaTags 5e.tools (ST, S, C, L, MT, …). */
  area?: string[];
  /** Геометрия области (Ф7): форма и размер в футах; у линии — ширина. */
  areaSpec?: AreaSpec;
  /** Накладываемые состояния (ключи каталога). */
  conditions?: ConditionKey[];
  /** SRD 5.2: контент под CC-BY (полный текст правил хранится; галка для фильтрации). */
  srd?: boolean;
  /** SRD — полный текст; не-SRD — одно предложение. */
  description: string[];
  higherLevel?: string[];
  /** Числовой скейл апкаста (механика; не-SRD хранит только его, без текста). */
  upcast?: SpellUpcast;
  /** Скейл кантрипа по уровням персонажа 5/11/17 (механика). */
  cantrip?: SpellUpcastTier[];
  /** Базовое число атак/снарядов (Scorching Ray: 3, Magic Missile: 3), больше 1. */
  attacks?: number;
}

/** Ступень апкаста/кантрипа: действует с круга (или уровня персонажа) `level`. */
export interface SpellUpcastTier {
  level: number;
  dice?: string;
  attack?: number;
  /** Число лучей/снарядов с этой ступени (Eldritch Blast: 2/3/4). */
  count?: number;
}

/**
 * Числовой скейл ячейки выше базовой (без текста — механика). Линейный вид:
 * за каждые `every` кругов выше `above` — +`dice`/`attack`/`flat`/`attacks`/`targets`;
 * либо `tiers` с фиксированных кругов (приоритетнее линейного).
 */
export interface SpellUpcast {
  above?: number;
  every?: number;
  dice?: string;
  attack?: number;
  /** Плоская прибавка за шаг (Armor of Agathys: +5 врем. HP и урона). */
  flat?: number;
  /** Доп. лучи/дротики/снаряды за шаг (Magic Missile, Scorching Ray). */
  attacks?: number;
  targets?: number;
  tiers?: SpellUpcastTier[];
}

/** Материализованная automation: спек без ключа/имени (они приходят из meta заклинания). */
export type MaterializedAutomation = Omit<AutomationSpec, 'key' | 'name'>;

/** Полная запись заклинания: meta + материализованная automation. */
export type SpellDef = Spell & { automation: MaterializedAutomation };

/** Запись с необязательной automation (кастомы/старые данные). */
export type SpellAuto = Spell & { automation?: MaterializedAutomation };
