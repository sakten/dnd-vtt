import type { AbilityKey, SkillLevel } from './core';
import type { DamageDefense } from './damage';
import type { InventoryItem } from './items';
import type { FeatureChoice } from './feature';
import type { RaceSelection } from './race';
import type { Sense } from './sense';
import type { AttackEntry } from './token';

export interface ClassLevel {
  className: string;
  level: number;
  subclass?: string;
}

export type RestType = 'short' | 'long' | 'never';

export interface ResourceItem {
  id: string;
  key?: string;
  name: string;
  current: number;
  max: number;
  reset: RestType;
  auto?: boolean;
}

export interface PlayerResources {
  /** Ревизия серверного состояния: растёт на каждом authoritative-изменении. */
  rev?: number;
  hp: {
    current: number;
    max: number;
    temp: number;
    deathSuccesses: number;
    deathFailures: number;
    /** Стабилен (Spare the Dying/3 успеха): death-сейвы не бросаются, пока не получит урон. */
    stable?: boolean;
  };
  hitDice: { die: number; current: number; max: number }[];
  spellSlots: { level: number; current: number; max: number }[];
  pact: { current: number; max: number; level: number };
  resources: ResourceItem[];
  notes: string;
}

/** Оружие в руках: id записи атаки или `HANDS_SHIELD`. */
export interface SheetHands {
  right?: string;
  left?: string;
}

export interface CharacterSheet {
  name: string;
  abilities: Record<AbilityKey, number>;
  proficiencyBonus: string;
  saves: Partial<Record<AbilityKey, boolean>>;
  skills: Partial<Record<string, SkillLevel>>;
  attacks: AttackEntry[];
  /** Оружие в руках: id атаки из `attacks` или `HANDS_SHIELD` (щит). Правая — основная. */
  hands?: SheetHands;
  classes: ClassLevel[];
  /** Вид персонажа (PHB 2024) и выборы внутри него. */
  race?: RaceSelection;
  /** Выбранные заклинания: ключ `источник:имя` и класс, из чьего списка взято. */
  spells: SheetSpell[];
  /** Переопределение характеристики заклинаний для всех кастов (домашняя опция). */
  spellAbility?: AbilityKey;
  /** Выборы способностей (фиты, инвокации, манёвры, метамагия) — R8.8. */
  choices?: FeatureChoice[];
  /** Выбранные воззвания варлока (ключи `XPHB:…`) — R8.10. */
  invocations?: string[];
  /** Инвентарь персонажа (магические предметы; надетые дают пассивные эффекты). */
  inventory?: InventoryItem[];
  /** Известные формы друида (ключи бестиария) — Wild Shape/Polymorph. */
  wildShape?: { known?: string[] };
  hpMax: string;
  ac: string;
  /**
   * Ручной AC: `true` — использовать `ac` игрока; `false` — считать по правилам
   * (броня + щит + Ловкость). Отсутствие поля (старые листы) — ручной AC.
   */
  acManual?: boolean;
  /** Базовая скорость, футы. */
  speed: number;
  /** Восприятие (тёмное/слепое/дьявольское зрение); зеркалится в токены персонажа. */
  senses: Sense[];
  /** Сопротивления/иммунитеты/уязвимости к типам урона. */
  damageDefenses: DamageDefense[];
}

export interface SheetSpell {
  key: string;
  className: string;
}
