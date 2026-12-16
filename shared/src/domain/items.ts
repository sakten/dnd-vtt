import type { ActionCost, ConditionKey } from './base';
import type { AbilityKey } from './core';
import type { Modifier } from './effects';
import type { Sense } from './sense';

/** Слоты экипировки: ring вмещает два кольца, остальные — по одному предмету. */
export type ItemSlot =
  | 'head'
  | 'eyes'
  | 'neck'
  | 'cloak'
  | 'hands'
  | 'feet'
  | 'belt'
  | 'ring'
  | 'held'
  | 'trinket';

export type ItemRarity = 'common' | 'uncommon' | 'rare' | 'very rare' | 'legendary' | 'artifact';

/** Модификатор предмета без id (id присваивает сервер при наложении эффекта). */
export type ItemModifierDef = Omit<Modifier, 'id'>;

export interface ItemMechanicsDef {
  modifiers?: ItemModifierDef[];
  /** Установка характеристики не ниже значения (Перчатки силы огров: str: 19). */
  abilitySet?: Partial<Record<AbilityKey, number>>;
  /** Обычные чувства эффекта (максимум с базовыми). */
  senses?: Sense[];
  /** Прибавка к дальности чувства (Очки ночного зрения: +60 к тёмному зрению). */
  senseBonus?: Sense[];
  conditionImmunities?: ConditionKey[];
}

/** Действие активного предмета (жезл/кольцо): заклинание или встроенный эффект. */
export interface ItemActiveActionDef {
  id: string;
  /** Ключ заклинания каталога; пусто — встроенный эффект. */
  spellKey?: string;
  cost: Extract<ActionCost, 'action' | 'bonus' | 'free'>;
  /** Допустимые траты зарядов (например [1, 2, 3] — апкаст); пусто — без зарядов. */
  charges?: number[];
  /** Фиксированная СЛ предмета; пусто — СЛ персонажа. */
  dc?: number;
  /** Фиксированный бонус атаки предмета; пусто — бонус атаки персонажа. */
  attack?: number;
  /** Встроенное действие без заклинания. */
  effect?: 'invisibility' | 'endInvisibility';
}

/** Определение предмета из каталога (снимок `shared/src/data/items.json`). */
export interface ItemDef {
  key: string;
  name: string;
  source: string;
  rarity: ItemRarity;
  slot: ItemSlot;
  description: string;
  mechanics: ItemMechanicsDef;
  /** Максимум зарядов (активный предмет); пусто — без зарядов. */
  charges?: number;
  /** Активные действия предмета (жезлы, кольца с заклинаниями). */
  activeActions?: ItemActiveActionDef[];
}

/** Экземпляр предмета в инвентаре персонажа. */
export interface InventoryItem {
  id: string;
  /** Ключ каталога (`XDMG:Cloak of Protection`). */
  key: string;
  /** Надет ли предмет: его пассивные эффекты действуют на персонажа. */
  equipped?: boolean;
}

export const MAX_INVENTORY_ITEMS = 100;
