import {
  type ActionCost,
  type AreaSpec,
  type ConditionKey,
  type FlexCastMode,
  type MetamagicCast,
  type Token,
} from 'shared/domain';
import {
  cellCenter,
  nearestPointOnSegment,
  pointCell,
  snapWallAnchor,
  snapWallJoint,
  spellCastDirection,
  type WallPushSide,
} from 'shared/rules';

/** Точка в мировых координатах карты. */
export interface Point {
  x: number;
  y: number;
}

/** Режим прицеливания заклинания или способности с областью (Ф7). */
export interface AimState {
  tokenId: string;
  spellKey?: string;
  actionId?: string;
  slot?: ActionCost;
  slotLevel?: number;
  advantage?: 'a' | 'd';
  /** Выбранная метамагия при касте. */
  metamagic?: MetamagicCast;
  /** Flex Caster: Upcast/Downcast. */
  flex?: FlexCastMode;
  spec: AreaSpec;
  originKind: 'self' | 'point';
  /** Дистанция накладывания, футы; null — без ограничения (точка не тащится дальше). */
  rangeFeet: number | null;
  /** Якорь клампа для перемещения зон: центр зоны вместо кастера. */
  anchor?: Point;
  origin: Point | null;
  direction: Point | null;
  /** Путь до точки перекрыт стеной/закрытой дверью — применять нельзя. */
  blocked?: boolean;
  /** Призыв: выбранная форма (Find Familiar). */
  summonKey?: string;
  /** Вариант каста (Dragon's Breath: тип урона выдоха). */
  variant?: string;
  /** Призыв: точка под курсором (подсветка одной клетки, без риски origin). */
  summon?: boolean;
  /** Способность монстра «Призыв из библиотеки»: подпись выбора клетки в AimPanel. */
  summonAbility?: boolean;
  /** Активный предмет: сколько зарядов потратить (апкаст жезла). */
  itemCharges?: number;
  /** Цели, выбранные до прицела (Steel Wind Strike): уйдут в каст. */
  targetIds?: string[];
  /** Телепорт после атак: точка должна быть рядом с выбранной целью (подсказка). */
  nearTargets?: boolean;
  /** Предел близости точки телепорта к цели, футы (Steel Wind Strike: 5). */
  nearFeet?: number;
  /** Телепорт с пассажиром (Dimension Door/Thunder Step): после точки — шаг выбора спутника. */
  passenger?: { feet: number; destFeet: number; maxSize?: boolean };
  /** Dimension Door: точка может быть невидимой/за стеной — клиент не блокирует путь. */
  ignoreSight?: boolean;
  /** Тонкая стена цепочкой панелей (Wall of Ice): клики ставят секции, «Готово» завершает. */
  chain?: boolean;
  /** Узлы уже поставленных панелей (первый — якорь); концы панелей — в центрах клеток. */
  wallPath?: Point[];
  /** Лимит панелей. */
  wallMax?: number;
  /** Сторона выталкивания разрезанных существ; нет — сторона кастера (авто). */
  pushSide?: WallPushSide;
}

/** Режим выбора цели на каждый луч/снаряд (Scorching Ray, Eldritch Blast, Magic Missile). */
export interface MultiTargetState {
  tokenId: string;
  /** Заклинание; при `actionId` — классовая черта (Мантия вдохновения). */
  spellKey?: string;
  actionId?: string;
  slot?: ActionCost;
  slotLevel?: number;
  advantage?: 'a' | 'd';
  itemCharges?: number;
  metamagic?: MetamagicCast;
  flex?: FlexCastMode;
  count: number;
  targets: string[];
  /** Вариант применения (черты/предметы). */
  variant?: string;
  /** Существа-цели: без повторов, можно применить, выбрав меньше максимума. */
  distinct?: boolean;
  /** После выбора целей — прицел телепорта (Steel Wind Strike), без команды каста. */
  thenAim?: { rangeFeet: number | null; feet: number };
}

/** Scatter: до N целей, затем точка назначения на каждую (последний клик кастует). */
export interface ScatterState {
  tokenId: string;
  spellKey?: string;
  /** Выданное действие-телекинез вместо каста (actionId из панели действий). */
  actionId?: string;
  slot?: ActionCost;
  slotLevel?: number;
  advantage?: 'a' | 'd';
  itemCharges?: number;
  flex?: FlexCastMode;
  maxTargets: number;
  /** Вид машины: Scatter (каст), Telekinesis (подсветка точек переноса) или Cat's Spring (прыжок + атака). */
  kind?: 'scatter' | 'telekinesis' | 'catSpring';
  /** Выбор типа урона при касте (Cat's Spring). */
  variant?: string;
  /** Предел переноса цели, футы (Telekinesis: 30) — для подсветки клеток. */
  destFeet?: number;
  /** `targets` — набор целей, `places` — по очереди ставим точки назначения. */
  phase: 'targets' | 'places';
  targets: string[];
  placements: { targetId: string; x: number; y: number }[];
}

/** Режим выбора цели: после клика по способности ждём клик по токену на карте. */
export type TargetingState =
  | {
      kind: 'action';
      tokenId: string;
      actionId: string;
      slot: ActionCost;
      attackIndex?: number;
      /** Количество ресурса, выбранное до прицела (Наложение рук). */
      featureAmount?: number;
      advantage?: 'a' | 'd';
      /** Атака второй рукой (Light/Nick). */
      offhand?: boolean;
      /** Прорубающее (Cleave): вторая цель. */
      cleave?: boolean;
      label: string;
      /** Точка действия (Spiritual Weapon): цель выбирается в 5 фт от неё. */
      origin?: Point;
      nearFeet?: number;
      /** Вариант применения черты (Обольщающая магия: «charmed»/«frightened»). */
      variant?: string;
      /** Активный предмет: сколько зарядов потратить. */
      itemCharges?: number;
      /** Lesser/Greater Restoration: снимаемые состояния — выбор после цели. */
      endConditionKeys?: ConditionKey[];
    }
  | {
      kind: 'spell';
      tokenId: string;
      spellKey: string;
      slotLevel?: number;
      advantage?: 'a' | 'd';
      metamagic?: MetamagicCast;
      flex?: FlexCastMode;
      label: string;
      /** Polymorph: выбранная форма-зверь (ключ каталога). */
      summonKey?: string;
      /** Вариант каста (Dragon's Breath: тип выдоха). */
      variant?: string;
      /** Lesser/Greater Restoration: снимаемые состояния — после цели показываем выбор. */
      endConditionKeys?: ConditionKey[];
      /** Dispel Magic: можно выбрать зону на карте (клик по её клеткам). */
      zones?: boolean;
    }
  | {
      kind: 'rollAttack';
      tokenId?: string;
      attackIndex: number;
      advantage?: 'a' | 'd';
      label: string;
    }
  | {
      /** Телепорт с пассажиром: точка уже выбрана, осталось взять существо (или пропустить). */
      kind: 'passenger';
      tokenId: string;
      spellKey: string;
      slotLevel?: number;
      advantage?: 'a' | 'd';
      metamagic?: MetamagicCast;
      flex?: FlexCastMode;
      label: string;
      /** Точка прибытия кастера. */
      origin: Point;
      /** Допуск пассажира: дистанция от кастера и (Thunder Step) размер. */
      plan: { feet: number; destFeet: number; maxSize?: boolean };
    };

/** Выбор одного состояния для снятия (Lesser/Greater Restoration) после клика по цели. */
export interface ConditionChoiceState {
  tokenId: string;
  targetId: string;
  /** Каст заклинания; пусто при выданном действии/активном предмете. */
  spellKey?: string;
  slotLevel?: number;
  /** Выданное действие/активный предмет вместо каста заклинания. */
  actionId?: string;
  slot?: ActionCost;
  advantage?: 'a' | 'd';
  metamagic?: MetamagicCast;
  flex?: FlexCastMode;
  /** Активный предмет: сколько зарядов потратить. */
  itemCharges?: number;
  /** Подходящие состояния цели (из permitted-списка заклинания). */
  options: ConditionKey[];
  label: string;
}

/** Активное взаимодействие с картой: не более одного режима одновременно. */
export type Interaction =
  | { mode: 'target'; target: TargetingState }
  | { mode: 'aim'; aim: AimState }
  | { mode: 'multi'; multi: MultiTargetState }
  | { mode: 'scatter'; scatter: ScatterState }
  | { mode: 'condition'; condition: ConditionChoiceState };

/** Параметры входа в режим области (без вычисленного origin). */
export type StartAimPayload = Omit<AimState, 'origin' | 'direction'>;

/** Параметры накладывания заклинания (после выбора цели/области/снарядов). */
export interface SpellCastPayload {
  tokenId: string;
  spellKey: string;
  slotLevel?: number;
  targetIds?: string[];
  advantage?: 'a' | 'd';
  metamagic?: MetamagicCast;
  flex?: FlexCastMode;
  origin?: Point;
  direction?: Point;
  /** Призыв: выбранная форма (Find Familiar). */
  summonKey?: string;
  /** Вариант каста (Dragon's Breath: тип урона выдоха). */
  variant?: string;
  /** Выбор состояния для снятия (Lesser/Greater Restoration). */
  condition?: string;
  /** Scatter: точка назначения на каждую цель. */
  placements?: { targetId: string; x: number; y: number }[];
  /** Телепорт с пассажиром (Dimension Door, Thunder Step). */
  passengerId?: string;
  /** Тонкая стена цепочкой панелей: узлы пути (панель между соседними). */
  path?: Point[];
}

/** Команда, которую стор исполняет после перехода машины. */
export type InteractionCommand =
  | {
      type: 'runAction';
      tokenId: string;
      actionId: string;
      extra: {
        targetIds: string[];
        attackIndex?: number;
        featureAmount?: number;
        slot: ActionCost;
        origin?: Point;
        direction?: Point;
        advantage?: 'a' | 'd';
        offhand?: boolean;
        cleave?: boolean;
        /** Вариант применения черты (Обольщающая магия). */
        variant?: string;
        /** Активный предмет: сколько зарядов потратить. */
        itemCharges?: number;
        /** Lesser/Greater Restoration: выбранное состояние для снятия. */
        condition?: string;
        /** Telekinesis: точка назначения для цели. */
        placements?: { targetId: string; x: number; y: number }[];
      };
    }
  | { type: 'castSpell'; payload: SpellCastPayload }
  | {
      type: 'rollAttack';
      payload: { tokenId?: string; targetId: string; attackIndex: number; advantage?: 'a' | 'd' };
    };

/** Результат перехода: новое состояние + необязательная команда. */
export interface InteractionResult {
  next: Interaction | null;
  command?: InteractionCommand;
}

export function startTargeting(target: TargetingState): Interaction {
  return { mode: 'target', target };
}

export function startMulti(payload: Omit<MultiTargetState, 'targets'>): Interaction {
  return { mode: 'multi', multi: { ...payload, targets: [] } };
}

/** Scatter: вход в режим выбора целей (до `maxTargets` существ). */
export function startScatter(payload: Omit<ScatterState, 'phase' | 'targets' | 'placements'>): Interaction {
  return { mode: 'scatter', scatter: { ...payload, phase: 'targets', targets: [], placements: [] } };
}

/** Область: self — origin от кастера, point — ждём курсор; direction пуст. */
export function startAim(payload: StartAimPayload, caster: Token | null): Interaction {
  const origin = payload.originKind === 'self' && caster ? { x: caster.x, y: caster.y } : null;
  return { mode: 'aim', aim: { ...payload, origin, direction: null } };
}

/** Ведение области за курсором (с клампом по дистанции накладывания). */
export function aimToCursor(
  interaction: Interaction | null,
  cursor: Point,
  caster: Token | null,
  gridSize: number,
  gridOffset: Point = { x: 0, y: 0 }
): Interaction | null {
  if (interaction?.mode !== 'aim' || !caster) return interaction;
  const aim = interaction.aim;
  const directional = aim.spec.shape === 'cone' || aim.spec.shape === 'line';
  // Точка с клампом по дистанции накладывания от якоря.
  const clampToRange = (point: Point): Point => {
    if (aim.rangeFeet === null) return point;
    const anchor = aim.anchor ?? { x: caster.x, y: caster.y };
    const dx = point.x - anchor.x;
    const dy = point.y - anchor.y;
    const dist = Math.hypot(dx, dy);
    const maxPx = (aim.rangeFeet / 5) * gridSize;
    if (dist <= maxPx || dist === 0) return point;
    return { x: anchor.x + (dx / dist) * maxPx, y: anchor.y + (dy / dist) * maxPx };
  };
  if (aim.originKind === 'self') {
    if (!directional) return { mode: 'aim', aim: { ...aim, direction: null } };
    // Конус/линия: направление от вершины к курсору; вплотную к вершине угол
    // скачет на каждый пиксель — держим последнее устойчивое направление.
    const origin = aim.origin ?? { x: caster.x, y: caster.y };
    if (Math.hypot(cursor.x - origin.x, cursor.y - origin.y) < gridSize) return { mode: 'aim', aim };
    return { mode: 'aim', aim: { ...aim, direction: cursor } };
  }
  // Цепочка панелей тонкой стены: первый клик фиксирует узел-якорь, дальше узел за курсором.
  if (aim.chain) {
    const last = aim.wallPath?.length ? aim.wallPath[aim.wallPath.length - 1]! : null;
    if (!last) {
      const anchor = snapWallAnchor(clampToRange(cursor), gridSize, gridOffset);
      return { mode: 'aim', aim: { ...aim, origin: anchor, direction: null } };
    }
    const joint = snapWallJoint(last, cursor, gridSize);
    const nearest = nearestPointOnSegment(caster, last, joint);
    const panelFeet = (Math.hypot(caster.x - nearest.x, caster.y - nearest.y) / gridSize) * 5;
    const blocked = aim.rangeFeet !== null && panelFeet > aim.rangeFeet + 1e-6;
    return { mode: 'aim', aim: { ...aim, direction: joint, blocked } };
  }
  // Линия от точки (стена): якорь — центр клетки, ось задаёт вариант каста.
  // Сырой курсор как якорь смещал ось на полклетки — стена косила (60 фт уезжали на клетки).
  const raw = clampToRange(cursor);
  const grid = { size: gridSize, offsetX: gridOffset.x, offsetY: gridOffset.y };
  const rawCell = pointCell(raw, grid);
  const snapped = cellCenter(rawCell.cx, rawCell.cy, grid);
  const fixed = directional && aim.spellKey ? spellCastDirection(aim.spellKey, aim.variant, snapped) : null;
  const origin = fixed ? snapped : raw;
  return { mode: 'aim', aim: { ...aim, origin, direction: directional ? fixed : origin } };
}

/** Область-конус/линия всегда исходит от кастера; остальные — от выбранной точки. */
export function aimOriginKind(shape: AreaSpec['shape']): 'self' | 'point' {
  return shape === 'cone' || shape === 'line' ? 'self' : 'point';
}

/** Клик по карте в режиме области: каст или применение способности с origin/direction. */
export function confirmArea(interaction: Interaction | null): InteractionResult {
  if (interaction?.mode !== 'aim') return { next: interaction };
  const aim = interaction.aim;
  if (aim.actionId) {
    return {
      next: null,
      command: {
        type: 'runAction',
        tokenId: aim.tokenId,
        actionId: aim.actionId,
        extra: {
          targetIds: [],
          slot: aim.slot ?? 'action',
          advantage: aim.advantage,
          origin: aim.origin ?? undefined,
          direction: aim.direction ?? undefined,
          ...(aim.variant ? { variant: aim.variant } : {}),
          ...(aim.itemCharges !== undefined ? { itemCharges: aim.itemCharges } : {}),
        },
      },
    };
  }
  return {
    next: null,
    command: {
      type: 'castSpell',
      payload: {
        tokenId: aim.tokenId,
        spellKey: aim.spellKey ?? '',
        slotLevel: aim.slotLevel,
        advantage: aim.advantage,
        origin: aim.origin ?? undefined,
        direction: aim.direction ?? undefined,
        ...(aim.targetIds?.length ? { targetIds: aim.targetIds } : {}),
        ...(aim.summonKey ? { summonKey: aim.summonKey } : {}),
        ...(aim.variant ? { variant: aim.variant } : {}),
        ...(aim.metamagic ? { metamagic: aim.metamagic } : {}),
        ...(aim.flex ? { flex: aim.flex } : {}),
      },
    },
  };
}

/** Клик по токену в режиме выбора цели. */
export function pickTarget(interaction: Interaction | null, targetId: string): InteractionResult {
  if (interaction?.mode !== 'target') return { next: interaction };
  const t = interaction.target;
  // Своё оружие в себя не наводится: клик по своему токену режим не завершает.
  if (
    (t.kind === 'action' && t.attackIndex !== undefined && targetId === t.tokenId) ||
    (t.kind === 'rollAttack' && !!t.tokenId && targetId === t.tokenId)
  ) {
    return { next: interaction };
  }
  if (t.kind === 'action') {
    return {
      next: null,
      command: {
        type: 'runAction',
        tokenId: t.tokenId,
        actionId: t.actionId,
        extra: {
          targetIds: [targetId],
          attackIndex: t.attackIndex,
          slot: t.slot,
          advantage: t.advantage,
          ...(t.featureAmount !== undefined ? { featureAmount: t.featureAmount } : {}),
          ...(t.offhand ? { offhand: true } : {}),
          ...(t.cleave ? { cleave: true } : {}),
          ...(t.variant ? { variant: t.variant } : {}),
          ...(t.itemCharges !== undefined ? { itemCharges: t.itemCharges } : {}),
        },
      },
    };
  }
  if (t.kind === 'spell') {
    return {
      next: null,
      command: {
        type: 'castSpell',
        payload: {
          tokenId: t.tokenId,
          spellKey: t.spellKey,
          slotLevel: t.slotLevel,
          advantage: t.advantage,
          targetIds: [targetId],
          ...(t.summonKey ? { summonKey: t.summonKey } : {}),
          ...(t.variant ? { variant: t.variant } : {}),
          ...(t.metamagic ? { metamagic: t.metamagic } : {}),
          ...(t.flex ? { flex: t.flex } : {}),
        },
      },
    };
  }
  if (t.kind === 'passenger') {
    return {
      next: null,
      command: {
        type: 'castSpell',
        payload: {
          tokenId: t.tokenId,
          spellKey: t.spellKey,
          slotLevel: t.slotLevel,
          advantage: t.advantage,
          origin: t.origin,
          passengerId: targetId,
          ...(t.metamagic ? { metamagic: t.metamagic } : {}),
          ...(t.flex ? { flex: t.flex } : {}),
        },
      },
    };
  }
  return {
    next: null,
    command: {
      type: 'rollAttack',
      payload: { tokenId: t.tokenId, targetId, attackIndex: t.attackIndex, advantage: t.advantage },
    },
  };
}

/** Выбор состояния в режиме `condition`: каст/действие с целью и выбранным состоянием. */
export function pickCondition(interaction: Interaction | null, key: string): InteractionResult {
  if (interaction?.mode !== 'condition') return { next: interaction };
  const c = interaction.condition;
  if (!c.options.includes(key as ConditionKey)) return { next: interaction };
  if (c.actionId) {
    return {
      next: null,
      command: {
        type: 'runAction',
        tokenId: c.tokenId,
        actionId: c.actionId,
        extra: {
          targetIds: [c.targetId],
          slot: c.slot ?? 'action',
          condition: key,
          ...(c.advantage ? { advantage: c.advantage } : {}),
          ...(c.itemCharges !== undefined ? { itemCharges: c.itemCharges } : {}),
        },
      },
    };
  }
  return {
    next: null,
    command: {
      type: 'castSpell',
      payload: {
        tokenId: c.tokenId,
        spellKey: c.spellKey ?? '',
        slotLevel: c.slotLevel,
        advantage: c.advantage,
        targetIds: [c.targetId],
        condition: key,
        ...(c.metamagic ? { metamagic: c.metamagic } : {}),
        ...(c.flex ? { flex: c.flex } : {}),
      },
    },
  };
}

/** Клик по токену в режиме мульти-цели; последний выбор запускает каст (или прицел телепорта). */
export function pickMultiTarget(interaction: Interaction | null, targetId: string): InteractionResult {
  if (interaction?.mode !== 'multi') return { next: interaction };
  const mt = interaction.multi;
  // Существа-цели не дублируются (одно существо — один раз); снаряды могут бить в одну цель.
  if (mt.distinct && mt.targets.includes(targetId)) return { next: interaction };
  const targets = [...mt.targets, targetId];
  if (targets.length >= mt.count) return multiFinish(mt, targets);
  return { next: { mode: 'multi', multi: { ...mt, targets } } };
}

/** Переход от мульти-цели: каст сразу либо прицел телепорта (Steel Wind Strike). */
function multiFinish(mt: MultiTargetState, targets: string[]): InteractionResult {
  if (mt.thenAim) {
    return {
      next: {
        mode: 'aim',
        aim: {
          tokenId: mt.tokenId,
          spellKey: mt.spellKey,
          slotLevel: mt.slotLevel,
          advantage: mt.advantage,
          targetIds: targets,
          ...(mt.metamagic ? { metamagic: mt.metamagic } : {}),
          ...(mt.flex ? { flex: mt.flex } : {}),
          spec: { shape: 'sphere', size: 0 },
          originKind: 'point',
          rangeFeet: mt.thenAim.rangeFeet,
          origin: null,
          direction: null,
          summon: true,
          nearTargets: true,
          nearFeet: mt.thenAim.feet,
        },
      },
    };
  }
  return { next: null, command: multiCommand(mt, targets) };
}

/** Команда применения мульти-цели: заклинание или классовая черта. */
function multiCommand(mt: MultiTargetState, targets: string[]): InteractionCommand {
  if (mt.actionId) {
    return {
      type: 'runAction',
      tokenId: mt.tokenId,
      actionId: mt.actionId,
      extra: {
        targetIds: targets,
        slot: mt.slot ?? 'bonus',
        ...(mt.variant ? { variant: mt.variant } : {}),
        ...(mt.itemCharges !== undefined ? { itemCharges: mt.itemCharges } : {}),
      },
    };
  }
  return {
    type: 'castSpell',
    payload: {
      tokenId: mt.tokenId,
      spellKey: mt.spellKey ?? '',
      slotLevel: mt.slotLevel,
      advantage: mt.advantage,
      targetIds: targets,
      ...(mt.metamagic ? { metamagic: mt.metamagic } : {}),
      ...(mt.flex ? { flex: mt.flex } : {}),
    },
  };
}

/** Досрочное применение мульти-цели: выбранных меньше максимума (Mass Healing Word; Steel Wind Strike — прицел). */
export function finishMulti(interaction: Interaction | null): InteractionResult {
  if (interaction?.mode !== 'multi') return { next: interaction };
  const mt = interaction.multi;
  if (!mt.targets.length) return { next: interaction };
  return multiFinish(mt, mt.targets);
}

/** Клик по токену в фазе целей Scatter: тумблер; на лимите — сразу фаза точек. */
export function toggleScatterTarget(interaction: Interaction | null, targetId: string): Interaction | null {
  if (interaction?.mode !== 'scatter') return interaction;
  const s = interaction.scatter;
  if (s.phase !== 'targets') return interaction;
  const picked = s.targets.includes(targetId)
    ? s.targets.filter((id) => id !== targetId)
    : [...s.targets, targetId].slice(0, s.maxTargets);
  const phase = picked.length >= s.maxTargets ? 'places' : 'targets';
  return { mode: 'scatter', scatter: { ...s, targets: picked, placements: [], phase } };
}

/** «Далее»: от выбора целей к расстановке точек (хотя бы одна цель). */
export function scatterToPlaces(interaction: Interaction | null): Interaction | null {
  if (interaction?.mode !== 'scatter' || interaction.scatter.phase !== 'targets') return interaction;
  if (!interaction.scatter.targets.length) return interaction;
  return { mode: 'scatter', scatter: { ...interaction.scatter, phase: 'places', placements: [] } };
}

/** «Назад»: возврат к выбору целей, расставленные точки сбрасываются. */
export function scatterBack(interaction: Interaction | null): Interaction | null {
  if (interaction?.mode !== 'scatter' || interaction.scatter.phase !== 'places') return interaction;
  return { mode: 'scatter', scatter: { ...interaction.scatter, phase: 'targets', placements: [] } };
}

/** Клик по карте в фазе точек: точка текущей цели; после последней — каст. */
export function placeScatterPoint(interaction: Interaction | null, point: Point): InteractionResult {
  if (interaction?.mode !== 'scatter' || interaction.scatter.phase !== 'places') return { next: interaction };
  const s = interaction.scatter;
  const targetId = s.targets[s.placements.length];
  if (!targetId) return { next: interaction };
  const placements = [...s.placements, { targetId, x: point.x, y: point.y }];
  if (placements.length >= s.targets.length) {
    return { next: null, command: scatterCommand(s, placements) };
  }
  return { next: { mode: 'scatter', scatter: { ...s, placements } } };
}

function scatterCommand(
  s: ScatterState,
  placements: { targetId: string; x: number; y: number }[]
): InteractionCommand {
  // Telekinesis: цель уходит и в targetIds — сервер вешает restrained через `def.effects`.
  // Cat's Spring: цель атаки тоже в targetIds; точка — клетка прыжка.
  const targetIds =
    s.kind === 'telekinesis' || s.kind === 'catSpring' ? s.targets : undefined;
  // Выданное действие вместо каста — команда action:use с точкой.
  if (s.actionId) {
    return {
      type: 'runAction',
      tokenId: s.tokenId,
      actionId: s.actionId,
      extra: {
        targetIds: targetIds ?? [],
        slot: s.slot ?? 'action',
        placements,
        ...(s.itemCharges !== undefined ? { itemCharges: s.itemCharges } : {}),
      },
    };
  }
  return {
    type: 'castSpell',
    payload: {
      tokenId: s.tokenId,
      spellKey: s.spellKey ?? '',
      slotLevel: s.slotLevel,
      advantage: s.advantage,
      placements,
      ...(targetIds?.length ? { targetIds } : {}),
      ...(s.variant ? { variant: s.variant } : {}),
      ...(s.flex ? { flex: s.flex } : {}),
    },
  };
}

/** Токен-владелец активного режима (для сброса UI при удалении токена). */
export function interactionTokenId(interaction: Interaction | null): string | null {
  if (!interaction) return null;
  if (interaction.mode === 'target') return interaction.target.tokenId ?? null;
  if (interaction.mode === 'aim') return interaction.aim.tokenId;
  if (interaction.mode === 'scatter') return interaction.scatter.tokenId;
  if (interaction.mode === 'condition') return interaction.condition.tokenId;
  return interaction.multi.tokenId;
}
