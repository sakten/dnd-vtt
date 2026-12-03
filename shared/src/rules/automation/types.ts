import type { ChoiceSpec } from './spec';

/** Опции компиляции автоматизации: не зависят от компилятора/материализации. */
export interface AutomationOptions {
  /** Модификатор заклинательной характеристики (Heroism: временные HP и т.п.). */
  spellMod?: number;
  /** Круг каста (для апкаста — выше базового круга заклинания). */
  castLevel?: number;
  /** Уровень персонажа (для скейла кантрипов/черт). */
  characterLevel?: number;
  /** Выбранные инвокации (влияют на Eldritch Blast). */
  invocations?: string[];
  /** Выбранный вариант заклинания (Dragon's Breath: тип урона). */
  variant?: string;
}

/** Вариант заклинания, выбираемый в UI (Dragon's Breath: тип урона). */
export interface SpellVariantDef {
  param: 'damageType' | 'ability' | 'effect' | 'skill' | 'command';
  options: string[];
}

/** Параметр варианта, который приходит из ChoiceSpec. */
export type VariantParam = ChoiceSpec['param'];
