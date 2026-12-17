import type { ActionCost, AreaSpec, ConditionKey } from './base';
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

/** Вид расходуемого предмета (зелья/гранаты — в будущем). */
export type ItemConsumableKind = 'potion' | 'grenade';

/** Длительный эффект расходника на выпившего/использовавшего. */
export interface ItemUseEffectDef {
  /** Длительность в раундах (600 = 1 час); пусто — до снятия. */
  durationRounds?: number;
  modifiers?: ItemModifierDef[];
  conditions?: ConditionKey[];
}

/** Бросок гранаты: точка в радиусе, область, спасбросок/урон и/или зона. */
export interface ItemThrowDef {
  rangeFeet: number;
  area: AreaSpec;
  save?: { ability: AbilityKey; dc: number; half?: boolean };
  damage?: { dice: string; types: string[] };
  /** Зона после взрыва (дым): длительность в раундах и флаги. */
  zone?: {
    durationRounds: number;
    flags?: { obscured?: 'light' | 'heavy' };
    name?: string;
  };
}

/** Применение расходника (зелье/граната): стоимость, лечение, эффект или бросок. */
export interface ItemUseDef {
  cost: Extract<ActionCost, 'action' | 'bonus' | 'free'>;
  /** Формула лечения выпившего (`2d4 + 2`). */
  heal?: string;
  effect?: ItemUseEffectDef;
  throw?: ItemThrowDef;
}

/** Определение предмета из каталога (снимок `shared/src/data/items.json`). */
export interface ItemDef {
  key: string;
  name: string;
  source: string;
  rarity: ItemRarity;
  /** Слот экипировки; пусто у расходников. */
  slot?: ItemSlot;
  /** Расходуемый предмет (зелье/граната): лежит стопкой в рюкзаке/на поясе. */
  consumable?: ItemConsumableKind;
  description: string;
  mechanics: ItemMechanicsDef;
  /** Максимум зарядов (активный предмет); пусто — без зарядов. */
  charges?: number;
  /** Активные действия предмета (жезлы, кольца с заклинаниями). */
  activeActions?: ItemActiveActionDef[];
  /** Применение расходника. */
  use?: ItemUseDef;
}

/** Быстрый слот на поясе: 1 или 2 (только расходники). */
export type BeltSlot = 1 | 2;

/** Экземпляр предмета в инвентаре персонажа. */
export interface InventoryItem {
  id: string;
  /** Ключ каталога (`XDMG:Cloak of Protection`). */
  key: string;
  /** Надет ли предмет: его пассивные эффекты действуют на персонажа. */
  equipped?: boolean;
  /** Количество в стопке (расходники). */
  qty?: number;
  /** Слот быстрого доступа на поясе (расходники). */
  beltSlot?: BeltSlot;
}

export const MAX_INVENTORY_ITEMS = 100;
export const MAX_ITEM_STACK = 999;
