import type {
  ActionCost,
  AreaSpec,
  AutomationDef,
  AutomationUtility,
  ConditionKey,
  FlexCastMode,
  MetamagicCast,
  Spell,
} from 'shared/domain';
import {
  CAT_SPRING_KEY,
  isThinWallSpell,
  metamagicRangeFeet,
  spellAreaOrigin,
  spellCastAreaOverride,
  wallArea,
  wallMaxPanels,
} from 'shared/rules';
import type {
  AimState,
  MultiTargetState,
  ScatterState,
  SpellCastPayload,
  TargetingState,
} from '../domain/interaction';
import type { SpellCastInfo } from './actionRules';

type ZoneDef = NonNullable<AutomationDef['zone']>;
export type CastTeleport = AutomationUtility & { kind: 'teleport' };
export type CastScatter = AutomationUtility & { kind: 'scatter' | 'telekinesis' };
export type CastAimPayload = Omit<AimState, 'origin' | 'direction'>;
export type CastMultiPayload = Omit<MultiTargetState, 'targets'>;
export type CastScatterPayload = Omit<ScatterState, 'phase' | 'targets' | 'placements'>;

/** Факты спелла, один раз выведенные из `AutomationDef`; нужны и рендеру, и доставке каста. */
export interface CastFacts {
  summon: boolean;
  needForm: boolean;
  teleport?: CastTeleport;
  scatter?: CastScatter;
  targetCreature: boolean;
  shape: boolean;
  needBeast: boolean;
  zone?: ZoneDef;
  /** Область заклинания-источника предмета, отличная от данных (Жезл страха). */
  area?: AreaSpec;
  endConditions?: ConditionKey[];
  dispel: boolean;
  selfOnlyAtWill: boolean;
  strikeTeleport?: { feet: number };
  twinnedExtra: number;
  twinnedMulti: boolean;
}

export interface CastDeliveryInput {
  spell: Spell;
  tokenId: string;
  info: SpellCastInfo;
  mode?: 'a' | 'd';
  variant: string;
  form: string;
  label: string;
  abilityAction?: { id: string; slot: ActionCost; itemCharges?: number };
  metamagicPayload: { metamagic?: MetamagicCast };
  flexPayload: { flex?: FlexCastMode };
  facts: CastFacts;
}

export type CastDelivery =
  | { type: 'cast'; payload: SpellCastPayload }
  | { type: 'aim'; payload: CastAimPayload }
  | { type: 'multi'; payload: CastMultiPayload }
  | { type: 'scatter'; payload: CastScatterPayload }
  | { type: 'target'; payload: TargetingState }
  | { type: 'runAction'; tokenId: string; actionId: string; slot: ActionCost; itemCharges?: number }
  | { type: 'blocked'; reason: 'noSlot' | 'needForm' };

/** Область каста: стена (вариант формы), оверрайд, зона, затем данные заклинания. */
export function castAreaForSpell(spell: Spell, variant: string, zone?: ZoneDef): AreaSpec | undefined {
  return wallArea(spell.key, variant) ?? spellCastAreaOverride(spell) ?? zone?.area ?? spell.areaSpec;
}

/**
 * Куда вести каст: чистый выбор без store-вызовов.
 * Порядок веток — неявный контракт, при правках сохранять порядок и payload.
 */
export function pickCastDelivery(input: CastDeliveryInput): CastDelivery {
  const {
    spell,
    tokenId,
    info,
    mode,
    variant,
    form,
    label,
    abilityAction,
    metamagicPayload,
    flexPayload,
    facts,
  } = input;

  if (!abilityAction && !info.canCast) return { type: 'blocked', reason: 'noSlot' };

  const common = abilityAction
    ? {
        actionId: abilityAction.id,
        slot: abilityAction.slot,
        ...(abilityAction.itemCharges !== undefined ? { itemCharges: abilityAction.itemCharges } : {}),
      }
    : { spellKey: spell.key, slotLevel: info.slotLevel, ...flexPayload };
  const chainWall = isThinWallSpell(spell.key) && variant !== 'ring';
  const castArea = facts.area ?? castAreaForSpell(spell, variant, facts.zone);
  const metamagicKey = metamagicPayload.metamagic?.key || undefined;
  const aimRange = () => metamagicRangeFeet(spell, undefined, metamagicKey);

  // Cat's Spring (CBT): сначала цель, затем клетка прыжка; точка и цель — в placements.
  if (spell.key === CAT_SPRING_KEY && !abilityAction) {
    return {
      type: 'scatter',
      payload: {
        tokenId,
        spellKey: spell.key,
        slotLevel: info.slotLevel,
        advantage: mode,
        maxTargets: 1,
        kind: 'catSpring',
        destFeet: 10,
        ...(variant ? { variant } : {}),
        ...flexPayload,
      },
    };
  }

  if (info.area && castArea) {
    return {
      type: 'aim',
      payload: {
        tokenId,
        ...common,
        advantage: mode,
        spec: castArea,
        originKind: spellAreaOrigin(spell),
        rangeFeet: aimRange(),
        ...(variant ? { variant } : {}),
        ...metamagicPayload,
        ...flexPayload,
        ...(chainWall ? { chain: true, wallMax: wallMaxPanels(spell.key) } : {}),
      },
    };
  }

  if (info.multi || facts.twinnedMulti) {
    return {
      type: 'multi',
      payload: {
        tokenId,
        ...common,
        advantage: mode,
        count: info.multiCount + facts.twinnedExtra,
        distinct: info.multiKind === 'targets' || facts.twinnedMulti,
        ...(variant ? { variant } : {}),
        ...metamagicPayload,
        ...flexPayload,
        ...(facts.strikeTeleport ? { thenAim: { rangeFeet: null, feet: facts.strikeTeleport.feet } } : {}),
      },
    };
  }

  if (info.autoTargets) {
    // Цели собирает сервер по радиусу (Beacon of Hope): клик по цели не нужен.
    return {
      type: 'cast',
      payload: {
        tokenId,
        spellKey: spell.key,
        slotLevel: info.slotLevel,
        advantage: mode,
        ...(variant ? { variant } : {}),
        ...metamagicPayload,
        ...flexPayload,
      },
    };
  }

  if (facts.teleport) {
    return {
      type: 'aim',
      payload: {
        tokenId,
        ...common,
        advantage: mode,
        spec: { shape: 'sphere', size: 0 },
        originKind: 'point',
        rangeFeet: facts.teleport.amount ?? 30,
        summon: true,
        ...(facts.teleport.passenger ? { passenger: facts.teleport.passenger } : {}),
        ...(facts.teleport.ignoreSight ? { ignoreSight: true } : {}),
        ...metamagicPayload,
        ...flexPayload,
      },
    };
  }

  if (facts.scatter) {
    const telekinesis = facts.scatter.kind === 'telekinesis';
    return {
      type: 'scatter',
      payload: {
        tokenId,
        ...common,
        advantage: mode,
        maxTargets: telekinesis ? 1 : facts.scatter.targets ?? 5,
        ...(telekinesis ? { kind: 'telekinesis', destFeet: facts.scatter.amount ?? 30 } : {}),
      },
    };
  }

  if (info.self && facts.targetCreature) {
    return {
      type: 'target',
      payload: {
        kind: 'spell',
        tokenId,
        spellKey: spell.key,
        slotLevel: info.slotLevel,
        advantage: mode,
        label,
        ...(variant ? { variant } : {}),
        ...metamagicPayload,
        ...flexPayload,
      },
    };
  }

  if (info.self || facts.selfOnlyAtWill) {
    if (abilityAction) {
      return {
        type: 'runAction',
        tokenId,
        actionId: abilityAction.id,
        slot: abilityAction.slot,
        ...(abilityAction.itemCharges !== undefined ? { itemCharges: abilityAction.itemCharges } : {}),
      };
    }
    return {
      type: 'cast',
      payload: {
        tokenId,
        spellKey: spell.key,
        slotLevel: info.slotLevel,
        advantage: mode,
        ...(variant ? { variant } : {}),
        ...(facts.selfOnlyAtWill && !info.self ? { targetIds: [tokenId] } : {}),
        ...metamagicPayload,
        ...flexPayload,
      },
    };
  }

  if (facts.summon) {
    if (facts.needForm && !form) return { type: 'blocked', reason: 'needForm' };
    return {
      type: 'aim',
      payload: {
        tokenId,
        ...common,
        advantage: mode,
        spec: { shape: 'sphere', size: 0 },
        originKind: 'point',
        rangeFeet: aimRange(),
        summon: true,
        ...(facts.needForm && form ? { summonKey: form } : {}),
        ...metamagicPayload,
        ...flexPayload,
      },
    };
  }

  if (facts.zone && facts.zone.origin === 'self') {
    // Зона «в своей клетке» без прицела (Cordon of Arrows): каст сразу.
    return {
      type: 'cast',
      payload: {
        tokenId,
        spellKey: spell.key,
        slotLevel: info.slotLevel,
        advantage: mode,
        ...(variant ? { variant } : {}),
        ...metamagicPayload,
        ...flexPayload,
      },
    };
  }

  if (facts.zone && facts.zone.origin === 'point') {
    // Зона от точки без режима области (Faithful Hound): прицел от кастера, радиус — зона.
    return {
      type: 'aim',
      payload: {
        tokenId,
        ...common,
        advantage: mode,
        spec: facts.zone.area,
        originKind: 'point',
        rangeFeet: aimRange(),
        ...(variant ? { variant } : {}),
        ...metamagicPayload,
        ...flexPayload,
      },
    };
  }

  if (facts.shape) {
    if (facts.needBeast && !form) return { type: 'blocked', reason: 'needForm' };
    return {
      type: 'target',
      payload: {
        kind: 'spell',
        tokenId,
        spellKey: spell.key,
        slotLevel: info.slotLevel,
        advantage: mode,
        label,
        ...(form ? { summonKey: form } : {}),
        ...metamagicPayload,
        ...flexPayload,
      },
    };
  }

  if (abilityAction) {
    return {
      type: 'target',
      payload: {
        kind: 'action',
        tokenId,
        actionId: abilityAction.id,
        slot: abilityAction.slot,
        label,
        ...(facts.endConditions ? { endConditionKeys: facts.endConditions } : {}),
        ...(abilityAction.itemCharges !== undefined ? { itemCharges: abilityAction.itemCharges } : {}),
      },
    };
  }

  return {
    type: 'target',
    payload: {
      kind: 'spell',
      tokenId,
      spellKey: spell.key,
      slotLevel: info.slotLevel,
      advantage: mode,
      label,
      ...(variant ? { variant } : {}),
      ...(facts.endConditions ? { endConditionKeys: facts.endConditions } : {}),
      ...(facts.dispel ? { zones: true } : {}),
      ...metamagicPayload,
      ...flexPayload,
    },
  };
}
