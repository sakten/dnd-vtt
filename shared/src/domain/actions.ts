import type { AbilityKey } from './core';
import type { ConditionKey, EffectDuration } from './effects';
import type { AutomationUtility } from './automation';

export type ActionCost =
  | 'action'
  | 'bonus'
  | 'reaction'
  | 'free'
  | 'movement'
  | 'legendary'
  | 'lair'
  | 'special';

export interface AreaSpec {
  shape: 'sphere' | 'cone' | 'cube' | 'line' | 'cylinder' | 'ring';
  /** Размер в футах (для кольца — внешний радиус). */
  size: number;
  /** Ширина линии, футы. */
  width?: number;
  /** Кольцо: внутренний радиус безопасной зоны, футы (Wall of Thorns — круг). */
  inner?: number;
}

export interface ActionTargeting {
  kind: 'self' | 'creature' | 'point' | 'area';
  /** Дистанция, футы. */
  range?: number;
  /** Максимум целей. */
  targets?: number;
  area?: AreaSpec;
  /** Точка отсчёта дистанции для `creature`: кастер (по умолчанию) или точка каста (сила). */
  from?: 'caster' | 'origin';
}
export interface MonsterAbilityAttack {
  rangeType: 'melee' | 'ranged';
  /** Бонус к попаданию; пусто — из статблока, затем +3. */
  bonus?: string;
  /** Урон; пусто — без урона. */
  damage?: string;
  /** Типы урона. */
  types?: string[];
}

export interface MonsterAbilityEffect {
  condition: ConditionKey;
  duration: EffectDuration;
}

/** Механика способности монстра: исполняется через AutomationDef. */
export interface MonsterAbilityDef {
  attack?: MonsterAbilityAttack;
  /** Спасбросок цели; пусто — без сейва. */
  save?: { ability: AbilityKey };
  /** СЛ сейва; пусто — из статблока, затем 10. */
  dc?: number;
  /** Урон: без сейва — сразу, с сейвом — при провале; при атаке — при попадании. */
  damage?: { dice: string; types?: string[] };
  effects?: MonsterAbilityEffect[];
  /** Автосрабатывание: при полученном уроне или при смерти (HP до 0); пусто — обычная способность. */
  trigger?: 'takeDamage' | 'death';
  /** Радиус авто-целей триггерной способности, футы (по умолчанию 5). */
  radius?: number;
  /** Сторона авто-целей: все (по умолчанию) / враги / союзники. */
  side?: 'any' | 'hostile' | 'ally';
}

/** Единый каталог действий (базовые/классовые/заклинания/монстровые). */
export interface ActionDef {
  id: string;
  name: string;
  source: 'basic' | 'class' | 'subclass' | 'race' | 'spell' | 'monster';
  /** Допустимые слоты (по приоритету): действие, бонусное и т.д. */
  costs: ActionCost[];
  /** Минимальный уровень/CR для появления в панели. */
  levelReq?: number;
  /** Ключ ресурса в PlayerResources для списания. */
  resourceKey?: string;
  resourceAmount?: number;
  /** Запасной ресурс оплаты, когда основной исчерпан (Знай врага: кость превосходства). */
  fallbackResourceKey?: string;
  targeting?: ActionTargeting;
  description?: string;
  /** Стоимость в легендарных действиях (1–3); пусто — не легендарная. */
  legendaryCost?: number;
  /** Перезарядка в ходах монстра; пусто/0 — без. */
  recharge?: number;
  /** Заклинание-способность (ключ каталога): каст через `action:use` без ячейки. */
  spellKey?: string;
  /** Механика способности монстра. */
  ability?: MonsterAbilityDef;
  /** Ключ записи библиотеки, из которой добавлена способность. */
  libraryId?: string;
  /** id зоны-источника (действия, выданные зоной: перемещение). */
  zoneId?: string;
  /** Лимит перемещения зоны за действие, футы (Spiritual Weapon: 20). */
  moveFeet?: number;
  /** Вид механики выданного действия (Telekinesis: выбор цели и точки на клиенте). */
  utilityKind?: AutomationUtility['kind'];
  /** Лимит механики выданного действия, футы (Telekinesis: 30 — предел переноса). */
  utilityAmount?: number;
  /** Ключ иконки действия (`<ключ заклинания-источника>:<id действия>`); пусто — общий глиф. */
  iconKey?: string;
  /** Активная черта доступна только при активном эффекте с этим sourceKey. */
  requiresEffect?: string;
}

/** Триггер, на который можно потратить реакцию. */
export type ReactionTriggerKind = 'attackRoll' | 'attackHit' | 'attackMiss' | 'damage' | 'leaveReach' | 'spellCast' | 'saveFail';

/** Вариант реакции, предложенный сервером в окне. */
export interface ReactionOption {
  id: string;
  name: string;
  kind: 'spell' | 'feature' | 'opportunity' | 'effect';
  spellKey?: string;
  /** Смайты: один пункт на заклинание, доступные круги ячейки (`smite:<ключ>@<круг>`). */
  levels?: number[];
  actionId?: string;
  resourceKey?: string;
  resourceAmount?: number;
  /** Ключ иконки варианта (FeatureIcon/ActionIcon); пусто — общий глиф. */
  iconKey?: string;
}

/** Окно реакции: одному токену предлагается выбрать вариант или пропустить. */
export interface ReactionOffer {
  id: string;
  mapId: string;
  trigger: ReactionTriggerKind;
  tokenId: string;
  tokenName: string;
  /** Имя спровоцировавшего (атакующий/движущийся). */
  sourceName?: string;
  /** Варианты; пусто у зрителей — окно видно всем, отвечает только реактор и DM. */
  options: ReactionOption[];
  /** true — получатель может отвечать (реактор и DM), false — окно только наблюдается. */
  active: boolean;
  expiresAt: number;
}

/** Окно отскока (Chromatic Orb): выбор следующей цели в пределах дистанции. */
export interface LeapOffer {
  id: string;
  mapId: string;
  casterId: string;
  casterName: string;
  spellKey: string;
  spellName: string;
  /** Цель, от которой считается дистанция отскока. */
  sourceTokenId: string;
  /** Сколько отскоков ещё доступно в этом касте. */
  leapsLeft: number;
  /** Причина выбора цели: отскок Chromatic Orb или рикошет при промахе. */
  reason?: 'leap' | 'miss';
  candidates: { id: string; name: string }[];
  /** true — получатель может отвечать (контролёр кастера и DM). */
  active: boolean;
  expiresAt: number;
}

/** Куб урона, предлагаемый к перебросу (Empowered Spell). */
export interface DamageRerollDie {
  /** Индекс терма в результате броска. */
  term: number;
  /** Индекс значения внутри терма. */
  index: number;
  sides: number;
  value: number;
  damageType?: string;
}

/** Вид применения фита Flex Caster: поднять эффективный круг или переработать избыток. */
export type FlexCastMode = 'upcast' | 'downcast';

/** Окно Seeking Spell: решение после промаха заклинательной атакой — переброс d20 за 1 ОЧ. */
export interface SeekingRerollOffer {
  id: string;
  mapId: string;
  casterId: string;
  casterName: string;
  spellName: string;
  targetName: string;
  /** Итог промахнувшегося броска атаки (с модификаторами). */
  attackTotal: number;
  targetAc: number;
  cost: number;
  /** Текущие очки чародейства у контролёра. */
  points: number;
  active: boolean;
  expiresAt: number;
}

/** Окно Empowered Spell: переброс кубов урона до применения. */
export interface DamageRerollOffer {
  id: string;
  mapId: string;
  casterId: string;
  casterName: string;
  spellName: string;
  dice: DamageRerollDie[];
  /** Максимум перебрасываемых кубов (мод. Харизмы, минимум 1). */
  maxDice: number;
  cost: number;
  /** Текущие очки чародейства у контролёра. */
  points: number;
  active: boolean;
  expiresAt: number;
}

/** Таргетинг действия — единственная точка чтения канона `action.targeting`. */
export function actionTargeting(action: Pick<ActionDef, 'targeting'>): ActionTargeting | undefined {
  return action.targeting;
}

/** Метамагия, применённая к касту (без привязки к конкретному заклинанию). */
export interface MetamagicCast {
  key: string;
  /** Transmuted Spell: новый тип урона. */
  damageType?: string;
  /** Seeking Spell: переброс промаха (можно вместе с другой опцией). */
  seeking?: boolean;
  /** Careful Spell: существа, автоматически проходящие спасбросок. */
  careful?: string[];
}
