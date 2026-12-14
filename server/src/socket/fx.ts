import { randomUUID } from 'node:crypto';
import type { AreaSpec, AttackFxOutcome, AutomationDef, SpellFxPayload, Token } from 'shared/domain';
import { isWeaponStrikeAttack } from 'shared/rules';
import type { ConnCtx } from './context';

/** Способность монстра с бронёй/оружием (statblock-атака): рисуется анимацией удара. */
export function isStrikeAutomation(def: AutomationDef): boolean {
  return (
    def.key.startsWith('statblock:') &&
    !!def.attack &&
    isWeaponStrikeAttack({
      name: def.name,
      damageType: def.damage?.types?.[0],
    })
  );
}

export interface WeaponAttackFxInput {
  mapId: string;
  attacker: Token;
  target: Token;
  name: string;
  rangeType: 'melee' | 'ranged' | 'none';
  outcome: AttackFxOutcome;
  weaponKey?: string;
  kind?: 'unarmed';
  damageType?: string;
}

/** Рассылает косметический эффект удара оружием/природным оружием (с исходом). */
export function emitWeaponAttackFx(ctx: ConnCtx, input: WeaponAttackFxInput): void {
  const payload: SpellFxPayload = {
    id: randomUUID(),
    mapId: input.mapId,
    casterId: input.attacker.id,
    key: input.weaponKey ?? `attack:${input.name}`,
    name: input.name,
    resolution: 'attack',
    mode: 'damage',
    attack: input.rangeType === 'ranged' ? 'ranged' : 'melee',
    origin: null,
    direction: null,
    targets: [input.target.id],
    types: input.damageType ? [input.damageType] : [],
    count: 1,
    weaponAttack: {
      outcome: input.outcome,
      ...(input.weaponKey ? { weaponKey: input.weaponKey } : {}),
      ...(input.kind ? { kind: input.kind } : {}),
    },
  };
  ctx.broadcastAll('fx:play', payload);
}

/** Данные применения для эффекта: кастер, способность, точка/направление/область. */
export interface FxCastInput {
  caster: Token;
  mapId: string;
  def: AutomationDef;
  origin?: { x: number; y: number } | null;
  direction?: { x: number; y: number } | null;
  area?: AreaSpec | null;
}

/**
 * Рассылает косметический эффект применения. Ничего не блокирует и не хранится:
 * клиент рисует анимацию сам (у кастера — после его d20). `utility`/`manual`
 * без визуального результата пропускаем, чтобы не слать пустые эффекты.
 */
export function emitSpellFx(ctx: ConnCtx, input: FxCastInput, targets: Token[]): void {
  const { def } = input;
  if (def.resolution === 'utility' || def.resolution === 'manual' || def.resolution === 'summon') return;
  if (!def.zone && !def.attack && !def.save && !def.damage && !def.heal && !def.effects?.length) return;
  // Атаки монстров (statblock-способность с броском атаки) получают исход в момент
  // броска — их эффект шлёт `runWeaponAttacks`, а не общий предварительный `emitSpellFx`.
  if (isStrikeAutomation(def)) return;

  const effects = def.effects ?? [];
  const toSelf = def.resolution === 'effect' && effects.length > 0 && effects.every((e) => (e.to ?? 'self') === 'self');
  const mode = def.heal && !def.damage ? 'heal' : def.resolution === 'effect' ? 'buff' : 'damage';
  // Вершина области на кастере (Burning Hands, Thunderwave): снаряд не летит, эффект идёт от себя.
  const selfArea =
    !!input.area &&
    !!input.origin &&
    Math.hypot(input.origin.x - input.caster.x, input.origin.y - input.caster.y) < 1;

  const payload: SpellFxPayload = {
    id: randomUUID(),
    mapId: input.mapId,
    casterId: input.caster.id,
    key: def.key,
    name: def.name,
    resolution: def.resolution,
    mode,
    ...(def.attack && { attack: def.attack.rangeType }),
    ...(input.area && { area: input.area }),
    origin: input.origin ?? null,
    direction: input.direction ?? null,
    targets: toSelf ? [] : targets.map((t) => t.id),
    types: def.damage?.types ?? [],
    count: Math.max(1, def.count ?? 1),
    ...(toSelf && { toSelf }),
    ...(selfArea && { selfArea }),
  };
  ctx.broadcastAll('fx:play', payload);
}
