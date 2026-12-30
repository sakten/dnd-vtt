import type { AutomationDef, AutomationEffect, GrantedAction } from './automation';
import type {
  AbilityTriggerKind,
  MonsterAbilityEffect,
  MonsterAbilityForce,
} from './actions';
import type { ActionCost, AreaSpec, ConditionKey, EffectDuration } from './base';
import type { AbilityKey } from './core';
import type { Modifier, TriggerInstance } from './effects';

/** Слоты экипировки: ring — два кольца; held — две руки; armor/shield — броня и щит (левая рука). */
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
  | 'trinket'
  | 'armor'
  | 'shield';

/** Категория брони для расчёта AC (лёгкая/средняя/тяжёлая) и щит. */
export type ArmorCategory = 'light' | 'medium' | 'heavy' | 'shield';

/** Паспортные данные доспеха/щита: базовый AC, потолок Ловкости, помеха Скрытности. */
export interface ItemArmorDef {
  category: ArmorCategory;
  /** Базовый AC доспеха или бонус щита к AC. */
  baseAc: number;
  /** Потолок модификатора Ловкости (средняя броня: 2). */
  dexMax?: number;
  /** Требование Силы (справочно, без автоматизации). */
  strength?: number;
  /** Помеха проверкам Ловкости (Скрытность), пока доспех надет. */
  stealthDisadvantage?: boolean;
}

export type ItemRarity = 'common' | 'uncommon' | 'rare' | 'very rare' | 'legendary' | 'artifact';

/** Модификатор предмета без id (id присваивает сервер при наложении эффекта). */
export type ItemModifierDef = Omit<Modifier, 'id'>;

export interface ItemAbilityBonusDef {
  /** Прибавка к характеристике (Иунский камень: +2). */
  value: number;
  /** Потолок характеристики (Иунский камень: 20). */
  max?: number;
}

/**
 * Эффект предмета в общем рантайм-формате `AutomationEffect` (тот же, что у заклинаний):
 * модификаторы, чувства, иммунитеты, триггеры и т.п. Имя/длительность по умолчанию —
 * имя предмета и «постоянно»; `hidden` пассивных эффектов выставляет движок.
 */
export type ItemEffectDef = Omit<AutomationEffect, 'name' | 'duration' | 'modifiers'> & {
  name?: string;
  duration?: EffectDuration;
  modifiers?: Omit<Modifier, 'id'>[];
};

/** Предмет — магическое оружие (посох как Quarterstaff): база оружия и бонусы к нему. */
export interface ItemWeaponDef {
  /** Ключ оружия справочника (`XPHB:Quarterstaff`). */
  weaponKey: string;
  /** Бонус к броскам атаки и урона этим оружием. */
  bonus?: number;
  /** Атаки этим оружием считаются магическими (магический тип урона: `magicalSlashing` и т.п.). */
  magic?: boolean;
  /** Дистанции броска (футы): обычная/дальняя; есть — оружие можно метнуть. */
  thrown?: { normal: number; long: number };
  /** После броска оружие возвращается в руку. */
  returning?: boolean;
  /** Порог критического попадания этим оружием (19 — крит на 19–20). */
  critThreshold?: number;
  /** Атака и урон этим оружием считаются от этой характеристики (вместо Силы/Ловкости). */
  attackAbility?: AbilityKey;
  /** Вариант иконки оружия из библиотеки типа (1–3). */
  icon?: 1 | 2 | 3;
  /** Дополнительный урон при попадании этим оружием (формула с типом, `1d8thunder`). */
  extraDamage?: string;
}

/** Именованное использование предмета с восстановлением на отдыхе (`1/рассвет`). */
export interface ItemUseSlotDef {
  id: string;
  name?: string;
  /** Максимум использований (по умолчанию 1). */
  max?: number;
  /** Сброс: долгий отдых (по умолчанию) или короткий. */
  reset?: 'short' | 'long';
}

/** Спасбросок при попадании предметом и эффект при провале. */
export interface ItemOnHitSaveDef {
  ability: AbilityKey;
  dc: number;
  /** Эффект на цель при провале (формат `AutomationEffect`). */
  onFail: ItemEffectDef;
}

/** Условия срабатывания райдера попадания предмета (пусто — на любом попадании). */
export interface ItemOnHitConditionDef {
  /** Только при крите: `any` — любой крит, `nat20` — только натуральная 20. */
  crit?: 'any' | 'nat20';
  /** Только по целям указанных типов существ (undead, fiend, giant…). */
  targetTypes?: string[];
  /** Не срабатывает на целях указанных типов существ. */
  excludeTargetTypes?: string[];
  /** Только по цели с HP не выше половины максимума (bloodied). */
  bloodied?: boolean;
}

/** Райдер попадания предметом (Staff of Striking/Withering/Thunder and Lightning). */
export interface ItemOnHitDef {
  id: string;
  /** Подпись варианта (по умолчанию имя предмета). */
  name?: string;
  /** Допустимые траты зарядов предмета (1–3); пусто — без зарядов. */
  charges?: number[];
  /** Ссылка на использование из `ItemDef.uses` (1/рассвет). */
  use?: string;
  /** Условия срабатывания (крит, тип цели, bloodied); пусто — всегда. */
  condition?: ItemOnHitConditionDef;
  /** Доп. урон; `perCharge` — за каждый потраченный заряд. */
  damage?: { dice: string; damageType: string; perCharge?: boolean };
  /** Спасбросок после попадания. */
  save?: ItemOnHitSaveDef;
  /** Лечение носителя (формула, `2d6`). */
  heal?: string;
  /** Оттолкнуть цель на `pushFeet` футов (только одно направление с `pullFeet`). */
  pushFeet?: number;
  /** Притянуть цель на `pullFeet` футов (только одно направление с `pushFeet`). */
  pullFeet?: number;
  /** Требует бонусное действие (Thunder and Lightning). */
  bonusAction?: boolean;
}

/** Хук реакции предмета: событие, на которое срабатывает реакция. */
export type ItemReactionHook =
  /** Попала атака по носителю предмета (после броска попадания, до урона). */
  | { kind: 'hitByAttack' }
  /** Попала атака по союзнику в радиусе `radiusFeet` от носителя. */
  | { kind: 'allyHitByAttack'; radiusFeet: number }
  /** Носитель получает урон (сумма/тип определены, до применения HP). */
  | { kind: 'damaged' }
  /** Союзник в радиусе `radiusFeet` получает урон (до применения HP). */
  | { kind: 'allyDamaged'; radiusFeet: number }
  /** Носитель получает критическое попадание (до броска/применения урона). */
  | { kind: 'critReceived' }
  /** Носитель попал атакой (после подтверждения попадания, до урона). */
  | { kind: 'hitWithAttack' }
  /** Носитель промахнулся атакой (окно промаха). */
  | { kind: 'missWithAttack' }
  /** По носителю промахнулись атакой (окно промаха). */
  | { kind: 'missedByAttack' }
  /** Носитель нанёс критический удар (после подтверждения попадания, до урона). */
  | { kind: 'critDealt' }
  /** Носитель провалил спасбросок (опц. фильтр по характеристике). */
  | { kind: 'saveFailed'; ability?: AbilityKey }
  /** Союзник в радиусе `radiusFeet` провалил спасбросок. */
  | { kind: 'allySaveFailed'; radiusFeet: number; ability?: AbilityKey }
  /** Противник в радиусе `radiusFeet` прошёл спасбросок. */
  | { kind: 'enemySavePassed'; radiusFeet: number; ability?: AbilityKey }
  /** Противник в радиусе `radiusFeet` (видимый) накладывает заклинание. */
  | { kind: 'enemySpellCast'; radiusFeet: number }
  /** Противник выкинул 1 на d20 при атаке по носителю (натуральный промах). */
  | { kind: 'enemyFumbled' }
  /** Противник выходит из зоны контроля носителя (досягаемость ближних атак). */
  | { kind: 'enemyLeavesReach' }
  /** Противник умирает в радиусе `radiusFeet` от носителя. */
  | { kind: 'enemyDied'; radiusFeet: number }
  /** Союзник в радиусе `radiusFeet` падает до 0 HP (урон перехватывается). */
  | { kind: 'allyDowned'; radiusFeet: number };

/** Длительность эффекта реакции: обычная или «только против вызвавшей атаки». */
export type ItemReactionDuration = EffectDuration | { type: 'attack' };

/** Эффект реакции над существом/целью: состояния и/или модификаторы на длительность. */
export interface ItemReactionStatusDef {
  conditions?: ConditionKey[];
  modifiers?: ItemModifierDef[];
  duration?: ItemReactionDuration;
}

/** Ответ атакующему/источнику: урон и/или состояние/эффект, опциональный спасбросок. */
export interface ItemReactionAttackResponseDef extends ItemReactionStatusDef {
  damage?: { dice: string; damageType: string };
  save?: { ability: AbilityKey; dc: number; halfDamage?: boolean };
}

/** Воздействие на цель атаки; для хука hitWithAttack доступно притягивание цели. */
export interface ItemReactionTargetEffectDef extends ItemReactionAttackResponseDef {
  pullFeet?: number;
}

export type ItemReactionMoveKind = 'push' | 'pull' | 'prone';

/** Что делает реакция после срабатывания хука. */
export type ItemReactionEffect =
  /** Снижение урона на число/формулу, вдвое или до нуля (опц. фильтр типа урона). */
  | { kind: 'reduceDamage'; value?: number | string; halve?: boolean; zero?: boolean; damageType?: string }
  /** Сопротивление/иммунитет к типу урона (пусто — ко всему урону) на длительность. */
  | { kind: 'resistDamage'; mode: 'resistance' | 'immunity'; damageType?: string; duration?: EffectDuration }
  /** Принять попадание на себя вместо союзника (хук allyHitByAttack). */
  | { kind: 'takeHit' }
  /** Принять урон на себя вместо союзника (хук allyDamaged). */
  | { kind: 'takeDamage' }
  /** Временные HP союзнику (хук allyDamaged). */
  | { kind: 'tempHp'; amount: number }
  /** Погасить критический удар: считать обычным попаданием (хук critReceived). */
  | { kind: 'negateCrit' }
  /** Защита от урона критического удара: снижение и/или сопротивление/иммунитет с длительностью. */
  | {
      kind: 'critProtection';
      reduce?: { value?: number | string; halve?: boolean; zero?: boolean };
      resist?: { mode: 'resistance' | 'immunity'; damageType?: string; duration?: EffectDuration };
    }
  /** Ответ атакующему/источнику: урон и/или состояние/эффект, опционально спасбросок. */
  | ({ kind: 'attackResponse' } & ItemReactionAttackResponseDef)
  /** Наложить состояние/модификатор на себя или союзника (по хуку). */
  | ({ kind: 'applyEffect' } & ItemReactionStatusDef)
  /** Контратака по атакующему/источнику (атака/способность носителя). */
  | { kind: 'counterAttack' }
  /** Воздействие на цель атаки (доп. урон/состояние/эффект/притянуть, опц. спасбросок). */
  | ({ kind: 'targetEffect' } & ItemReactionTargetEffectDef)
  /** Перемещение цели: отбросить/притянуть/сбить с ног, опциональный спасбросок. */
  | {
      kind: 'moveTarget';
      move: ItemReactionMoveKind;
      feet?: number;
      save?: { ability: AbilityKey; dc: number };
    }
  /** Переброс промахнувшейся атаки (опционально бонус/преимущество). */
  | { kind: 'rerollAttack'; bonus?: number; advantage?: boolean }
  /** Добавить +N/кость к броску промахнувшейся атаки. */
  | { kind: 'addAttackBonus'; value: number | string }
  /** Перенаправить промахнувшуюся атаку на другую цель в радиусе `radiusFeet`. */
  | { kind: 'redirectAttack'; radiusFeet: number }
  /** Лечение носителя. */
  | { kind: 'heal'; amount: number | string }
  /** Восстановить 1 заряд пула или 1 именованное использование предмета. */
  | { kind: 'restoreResource'; resource: 'charges' | 'use'; use?: string }
  /** Перебросить спасбросок (с теми же модификаторами). */
  | { kind: 'rerollSave' }
  /** Бонус к спасброску (число или формула). */
  | { kind: 'saveBonus'; value: number | string }
  /** Штраф к спасброску противника (число или формула). */
  | { kind: 'savePenalty'; value: number | string }
  /** Успех вместо провала спасброска. */
  | { kind: 'saveSuccess' }
  /** Провал вместо успеха спасброска. */
  | { kind: 'saveFailure' }
  /** Прервать заклинание: кастер проверяет свою характеристику против СЛ; провал отменяет каст. */
  | { kind: 'interruptSpell'; dc: number }
  /** Поглотить заклинание (отменяет его): восстановить заряд/использование или получить временные HP. */
  | { kind: 'absorbSpell'; restore?: 'charges' | 'use'; use?: string; tempHp?: number }
  /** Остановить перемещение цели: при провале спаса (если задан) — у границы зоны и скорость 0. */
  | { kind: 'stopMovement'; save?: { ability: AbilityKey; dc: number } }
  /** Волна урона по другим противникам вокруг павшего врага; состояния — при провале спаса. */
  | {
      kind: 'burst';
      radiusFeet: number;
      damage: { dice: string; damageType: string };
      save?: { ability: AbilityKey; dc: number; halfDamage?: boolean };
      conditions?: ConditionKey[];
      duration?: EffectDuration;
    }
  /** Призвать существо из библиотеки комнаты рядом с телом павшего врага. */
  | { kind: 'summon'; libraryItemId: string }
  /** Усилить следующую атаку носителя: доп. урон, бонус к броску и/или преимущество; сгорает при атаке. */
  | {
      kind: 'empowerNextAttack';
      damage?: { dice: string; damageType: string };
      attackBonus?: number | string;
      advantage?: boolean;
    }
  /** Остаться на 1 HP (в сознании) вместо падения до 0 HP. */
  | { kind: 'stayAtOneHp' }
  /** Притянуть союзника к носителю (без спасброска). */
  | { kind: 'moveAlly' };

/** Новая декларативная реакция предмета: хук + эффект(ы) + стоимость. */
export interface ItemHookReactionDef {
  id: string;
  name: string;
  hook: ItemReactionHook;
  /** Одиночный эффект (каноническая форма старых реакций и реакций с одним эффектом). */
  effect?: ItemReactionEffect;
  /** Несколько эффектов одной реакции (комбинируются, стоимость одна). */
  effects?: ItemReactionEffect[];
  /** Стоимость в зарядах пула предмета (0/пусто — бесплатно). */
  chargeCost?: number;
  /** Ссылка на именованное использование из `ItemDef.uses` вместо зарядов. */
  use?: string;
}

/** Эффекты реакции (новый список `effects` или легаси-одиночный `effect`). */
export function reactionEffects(
  reaction: Pick<ItemHookReactionDef, 'effect' | 'effects'>
): ItemReactionEffect[] {
  if (reaction.effects?.length) return reaction.effects;
  return reaction.effect ? [reaction.effect] : [];
}

/** Автосрабатывающий триггер предмета (как триггерная способность босса). */
export interface ItemTriggerDef {
  id: string;
  /** Подпись триггера (по умолчанию имя предмета). */
  name?: string;
  trigger: AbilityTriggerKind;
  /** Фильтр по характеристике спасброска для trigger='saveFailed'. */
  triggerAbility?: AbilityKey;
  /** Радиус авто-целей вокруг носителя, футы. */
  radiusFeet: number;
  /** Сторона авто-целей: все / враги / союзники. */
  side: 'any' | 'hostile' | 'ally';
  /** Стоимость в зарядах пула предмета (0/пусто — бесплатно). */
  chargeCost?: number;
  /** Не чаще раза за ход. */
  oncePerTurn?: boolean;
  save?: { ability: AbilityKey };
  dc?: number;
  damage?: { dice: string; types?: string[] };
  /** Состояния на цели (при попадании/провале сейва). */
  effects?: MonsterAbilityEffect[];
  /** Состояния на себя (без сейва). */
  selfEffects?: MonsterAbilityEffect[];
  /** Временные HP себе формулой (`1d6` или число). */
  tempHp?: string;
  force?: MonsterAbilityForce;
}

export interface ItemMechanicsDef {
  /** Пассивные эффекты предмета, пока он надет (скрытые `item:<id>#<n>`). */
  effects?: ItemEffectDef[];
  /** Прибавка к характеристике с потолком (Иунские камни: +2, максимум 20). */
  abilityBonus?: Partial<Record<AbilityKey, ItemAbilityBonusDef>>;
  /** Реакции предмета (хук → эффект, пока надет). */
  reactions?: ItemHookReactionDef[];
  /** Автосрабатывающие триггеры (без окна реакции, как способности босса). */
  triggers?: ItemTriggerDef[];
}

/** Призыв-превращение предмета (Staff of the Python): бросить посох → существо из бестиария. */
export interface ItemSummonDef {
  /** Ключ существа в бестиарии (`XMM:Giant Constrictor Snake`). */
  creature: string;
  /** Дальность броска, футы (по умолчанию 10). */
  rangeFeet?: number;
  /** Кулдаун после возврата в форму предмета, раунды (1 час = 600). */
  cooldownRounds?: number;
}

/** Встроенная автоматизация активного действия предмета: `AutomationDef` без key/name. */
export interface ItemActionAutomationDef extends Omit<AutomationDef, 'key' | 'name'> {
  /** Кости урона умножаются на потраченные заряды (Кольцо барана: 2d10 × заряд). */
  damagePerCharge?: boolean;
  /** Толчок (`force.feet`) умножается на потраченные заряды. */
  forceFeetPerCharge?: boolean;
  /** Оружейная атака предмета от характеристики (Сила): бонус атаки = владение + мод (Forceful Bash). */
  attackAbility?: AbilityKey;
}

/** Действие активного предмета (жезл/кольцо): заклинание, эффект на себя или автоматизация. */
export interface ItemActiveActionDef {
  id: string;
  /** Своё имя действия (кастомные предметы); иначе — заклинание или `labelKey`. */
  name?: string;
  /** Ключ подписи действия в i18n (`ui.item.action.<labelKey>`), пусто — имя заклинания/предмета. */
  labelKey?: string;
  /** Ключ заклинания каталога; пусто — встроенный эффект/автоматизация. */
  spellKey?: string;
  /** Использование раз в отдых из `ItemDef.uses` вместо зарядов. */
  use?: string;
  cost: Extract<ActionCost, 'action' | 'bonus' | 'free'>;
  /** Допустимые траты зарядов (например [1, 2, 3] — апкаст); пусто — без зарядов. */
  charges?: number[];
  /** Сколько зарядов стоит базовый (не апкаст) вариант; по умолчанию 1. */
  baseCharges?: number;
  /** Заклинание накладывается только на носителя (Кольцо прыжков и т.п.). */
  selfOnly?: boolean;
  /** Область заклинания, отличная от данных (Жезл страха: «Испуг» — конус 60 футов). */
  area?: AreaSpec;
  /** Фиксированная СЛ предмета; пусто — СЛ персонажа. */
  dc?: number;
  /** Фиксированный бонус атаки предмета (заклинания/автоматизации); пусто — персонажа. */
  attack?: number;
  /** Наложить эффект на носителя (`item:<id>:<actionId>`); повторно, пока активен, нельзя. */
  applyEffect?: ItemEffectDef;
  /** Снять эффект другого действия этого же предмета (id действия-источника). */
  endAction?: string;
  /** Встроенная атака/автоматизация (Кольцо барана); цель — по `targeting`. */
  automation?: ItemActionAutomationDef;
  /** Служебное действие без цели (Rod of the Pact Keeper: вернуть одну ячейку заклинаний). */
  utility?: 'restoreSpellSlot';
  /** Действие-текст по решению владельца (Tree Form: тратит действие/заряд, эффект ведёт DM). */
  byDesign?: true;
  /** Бросить предмет и призвать существо (Staff of the Python). */
  summon?: ItemSummonDef;
  /** Вернуть существо, призванное действием с этим id (бонус-действие). */
  revertSummon?: string;
}

/** Вид расходуемого предмета (зелья/гранаты — в будущем). */
export type ItemConsumableKind = 'potion' | 'grenade';

/** Длительный эффект расходника на выпившего/использовавшего. */
export interface ItemUseEffectDef {
  /** Длительность в раундах (600 = 1 час); пусто — до снятия. */
  durationRounds?: number;
  modifiers?: ItemModifierDef[];
  conditions?: ConditionKey[];
  conditionImmunities?: ConditionKey[];
  endsOnConditions?: ConditionKey[];
  /** Временные HP при наложении (Heroism: 10 на 1 час). */
  tempHp?: number;
  /** Установка характеристики не ниже значения (Giant Strength: str: 21..29). */
  abilitySet?: Partial<Record<AbilityKey, number>>;
  /** Триггеры эффекта (Invisibility: обрыв по атаке/заклинанию/урону). */
  triggers?: TriggerInstance[];
  /** Выданные действия (Fire Breath: выдох огнём). */
  actions?: GrantedAction[];
  /** Заряды выданных действий (Fire Breath: 3 использования). */
  charges?: { count: number; on?: 'rangedWeaponAttack' };
  /** Фиксированная СЛ спасброска выданных действий. */
  fixedDc?: number;
  /** Потраченные кости хитов лечат по максимуму (Potion of Vitality). */
  maximizeHitDice?: boolean;
}

/** Спасбросок при употреблении расходника и эффект при провале (Potion of Poison). */
export interface ItemUseSaveDef {
  ability: AbilityKey;
  dc: number;
  /** Эффект на выпившего при провале спасброска. */
  onFail?: ItemUseEffectDef;
}

/** Ссылка на эффект существующего заклинания для расходника (без концентрации). */
export interface ItemSpellEffectDef {
  spellKey: string;
  /** Длительность в раундах (перекрывает длительность эффекта заклинания). */
  durationRounds?: number;
  /** Убрать `onEnd` эффекта (Potion of Speed: Haste без вялости). */
  stripOnEnd?: boolean;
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
  /** Общая длительность зелья конструктора в раундах (общая для всех его эффектов). */
  durationRounds?: number;
  /** Формула лечения выпившего (`2d4 + 2`). */
  heal?: string;
  /** Снять перечисленные состояния при употреблении (Elixir of Health, Vitality). */
  endsConditions?: ConditionKey[];
  /** Урон при употреблении (Potion of Poison: 4d6 ядом). */
  damage?: { dice: string; damageType: string };
  /** Спасбросок при употреблении; `onFail` накладывается при провале. */
  save?: ItemUseSaveDef;
  effect?: ItemUseEffectDef;
  /** Составное зелье конструктора: несколько эффектов на выпившего/цель. */
  effects?: ItemUseEffectDef[];
  /** Эффект существующего заклинания без концентрации (Speed = Haste, Fly, Greater Invisibility). */
  spellEffect?: ItemSpellEffectDef;
  /** Несколько эффектов-заклинаний без концентрации (конструктор зелий). */
  spellEffects?: ItemSpellEffectDef[];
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
  /** Сброс зарядов на отдыхе: `short` — короткий, по умолчанию долгий. */
  chargesReset?: 'short' | 'long';
  /** Активные действия предмета (жезлы, кольца с заклинаниями). */
  activeActions?: ItemActiveActionDef[];
  /** Именованные использования 1/отдых (Staff of Thunder and Lightning и подобные). */
  uses?: ItemUseSlotDef[];
  /** Предмет как оружие (посохи: Quarterstaff с бонусом/магией). */
  weapon?: ItemWeaponDef;
  /** Райдеры попадания этим оружием (трата зарядов/использований). */
  onHit?: ItemOnHitDef[];
  /** Применение расходника. */
  use?: ItemUseDef;
  /** Цвет жидкости зелья конструктора (`#rrggbb`). */
  color?: string;
  /** Ручная механика по решению владельца: автоматизации нет, только описание (Кольцо регенерации). */
  byDesign?: boolean;
  /** Паспорт доспеха/щита (стандартная броня и магические доспехи/щиты). */
  armor?: ItemArmorDef;
  /** Стандартная (немагическая) броня из XPHB. */
  standard?: boolean;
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
  /** Рука для предметов слотов `held`/`shield` (щит всегда `left`). */
  hand?: 'right' | 'left';
}

export const MAX_INVENTORY_ITEMS = 100;
export const MAX_ITEM_STACK = 999;

/** Инвентарь сундука: сетка 4×4 ячейки, в каждой — стопка (расходники) или один предмет. */
export const CHEST_GRID = 4;
export const CHEST_SLOTS = CHEST_GRID * CHEST_GRID;
export const MAX_CHESTS_PER_MAP = 200;

export interface ChestSlotItem {
  id: string;
  key: string;
  qty?: number;
}

/** Ячейки сундука фиксированной длины `CHEST_SLOTS`; `null` — пустая ячейка. */
export type ChestContents = (ChestSlotItem | null)[];

/** Точечное изменение инвентаря (передача предмета): для вливания в открытый черновик листа. */
export interface InventoryDelta {
  /** Изменилось количество существующей стопки. */
  updated: { id: string; qty: number }[];
  /** Добавленные стопки/предметы. */
  added: InventoryItem[];
  /** Удалённые id. */
  removed: string[];
}
