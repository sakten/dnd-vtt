import {
  type AutomationDef,
  type ErrorPayload,
  type GridSettings,
  type MapInfo,
  type MetamagicCast,
  type Spell,
  type Token,
} from 'shared/domain';
import { gridOfMap } from 'shared/domain';
import { automationForSpell, type SpellStats } from 'shared/rules';
import type { Room } from '../../../roomTypes';
import { sheetOfToken } from '../../../room/helpers';

/** Полный вход каста; общий для валидации, экономики и резолва. */
export interface SpellCastInput {
  caster: Token;
  mapId: string;
  spell: Spell;
  castLevel: number;
  characterLevel: number;
  /** Боевые характеристики кастера; null — нет заклинательной характеристики. */
  stats: SpellStats | null;
  targets: Token[];
  advantage?: 'a' | 'd';
  /** Выбранная метамагия при касте (эффекты Subtle/Distant/Transmuted уже учтены). */
  metamagic?: MetamagicCast;
  /** Цели собраны из области (origin уже проверен вызывающим). */
  area?: boolean;
  /** Точка/направление каста (для создания зон). */
  origin?: { x: number; y: number } | null;
  direction?: { x: number; y: number } | null;
  /** Тонкая стена цепочкой панелей (Wall of Ice): узлы пути. */
  path?: { x: number; y: number }[];
  /** Тонкая стена: сторона выталкивания разрезанных существ. */
  pushSide?: 'a' | 'b';
  /** Выбранная форма призыва (Find Familiar). */
  summonKey?: string;
  /** Вариант заклинания (Dragon's Breath: тип урона выдоха). */
  variant?: string;
  /** Выбор состояния для снятия (Lesser/Greater Restoration). */
  condition?: string;
  /** Scatter: точки назначения по целям. */
  placements?: { targetId: string; x: number; y: number }[];
  /** Dispel Magic: id зоны-цели (заклинание на карте). */
  dispelZoneId?: string;
  /** Телепорт с пассажиром (Dimension Door, Thunder Step). */
  passengerId?: string;
  /** Доставка заклинания касанием через фамильяра (заполняет валидатор). */
  familiarDelivery?: Token;
  author: string;
}

export interface SpellValidationContext {
  room: Room;
  input: SpellCastInput;
  caster: Token;
  spell: Spell;
  def: AutomationDef;
  targets: Token[];
  invocations: string[] | undefined;
  map: MapInfo | undefined;
  grid: GridSettings;
  hasRoll: boolean;
}

/** Валидатор не нашёл ошибки и передаёт ход следующему. */
export type SpellValidationResult = ErrorPayload | typeof HANDLED | undefined;
export type SpellValidator = (ctx: SpellValidationContext) => SpellValidationResult;

/** Проверка обработала спелл и дальше идти не нужно (аналог раннего `return undefined`). */
export const HANDLED = Symbol('handled');

/** Собирает общий контекст один раз: def, цели, карту, сетку и инвокации. */
export function buildSpellValidationContext(room: Room, input: SpellCastInput): SpellValidationContext {
  const { caster, spell } = input;
  const invocations = sheetOfToken(room, caster).sheet?.invocations;
  const def = automationForSpell(spell, {
    castLevel: input.castLevel,
    characterLevel: input.characterLevel,
    spellMod: input.stats?.mod,
    invocations,
  });
  const map = room.scene.maps.find((m) => m.id === input.mapId);
  const grid = gridOfMap(map, room.scene.grid);
  const targets = input.targets.filter((t) => !!t);
  return {
    room,
    input,
    caster,
    spell,
    def,
    targets,
    invocations,
    map,
    grid,
    hasRoll: !!(def.damage || def.heal),
  };
}
