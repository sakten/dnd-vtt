import type { ErrorPayload } from 'shared/domain';
import {
  automationDamageTypes,
  automationForSpell,
  CAREFUL_SPELL_KEY,
  EXTENDED_SPELL_KEY,
  extendAutomation,
  elementalAffinityBonus,
  HEIGHTENED_SPELL_KEY,
  SEEKING_SPELL_KEY,
  spellCastArea,
  TRANSMUTED_SPELL_KEY,
  transmuteAutomation,
} from 'shared/rules';
import { sheetOfToken } from '../room/helpers';
import type { ConnCtx } from './context';
import { executeAutomation } from './automation';
import { runBladeCantrip } from './bladeCantrips';


import type { SpellCastInput } from './spell/validators';
export { validateSpellCast } from './spell/validators';
export type { SpellCastInput } from './spell/validators';

/**
 * Резолв заклинания через generic-executor. Валидацию и экономику ведёт
 * вызывающий (`spells.ts` — до списания ячейки/слота; реакции — при выборе).
 */
export function resolveSpellCast(ctx: ConnCtx, input: SpellCastInput): { error?: ErrorPayload } {
  const room = ctx.getRoom();
  if (!room) return {};
  let def = automationForSpell(input.spell, {
    castLevel: input.castLevel,
    characterLevel: input.characterLevel,
    spellMod: input.stats?.mod,
    invocations: sheetOfToken(room, input.caster).sheet?.invocations,
    variant: input.variant,
  });
  if (input.metamagic?.key === TRANSMUTED_SPELL_KEY && input.metamagic.damageType) {
    def = transmuteAutomation(def, input.metamagic.damageType);
  }
  if (input.metamagic?.key === EXTENDED_SPELL_KEY) {
    def = extendAutomation(def);
  }
  const multi = (def.count ?? 1) > 1;
  const sheet = sheetOfToken(room, input.caster).sheet;
  const affinity = sheet ? elementalAffinityBonus(sheet) : undefined;
  const affinityOnDamage = !!affinity && !!def.damage?.types?.includes(affinity.damageType);
  const affinityOnWeapon =
    !!affinity && !!def.weaponAttack && automationDamageTypes(def).includes(affinity.damageType);
  const damageFlat = [...(affinityOnDamage ? [String(affinity!.amount)] : [])];
  const damage =
    damageFlat.length && !multi && def.damage?.dice
      ? { ...def.damage, dice: `${def.damage.dice} + ${damageFlat.join(' + ')}` }
      : undefined;
  const riderFlat = [...(affinityOnWeapon ? [`${affinity!.amount}${affinity!.damageType}`] : [])];
  const weaponAttack =
    riderFlat.length && !multi && def.weaponAttack
      ? {
          ...def.weaponAttack,
          riderDice: [def.weaponAttack.riderDice, ...riderFlat].filter(Boolean).join(' + '),
        }
      : undefined;
  const bonusDamages = [
    ...(affinityOnDamage && multi ? [{ amount: affinity!.amount, damageType: affinity!.damageType }] : []),
  ];
  const resolvedDef = {
    ...def,
    ...(damage ? { damage } : {}),
    ...(weaponAttack ? { weaponAttack } : {}),
  };
  // Клинки-кантрипы: атака оружием правой руки, а не заклинательный резолв.
  if (def.weaponAttack) {
    runBladeCantrip(ctx, room, input, resolvedDef);
    return {};
  }
  executeAutomation(ctx, {
    caster: input.caster,
    mapId: input.mapId,
    def: resolvedDef,
    targets: input.targets.filter((t) => !!t),
    stats: input.stats,
    author: input.author,
    advantage: input.advantage,
    origin: input.origin ?? null,
    direction: input.direction ?? null,
    ...(input.path ? { path: input.path } : {}),
    ...(input.pushSide ? { pushSide: input.pushSide } : {}),
    area: spellCastArea(input.spell, input.variant) ?? null,
    ...(input.summonKey ? { summonKey: input.summonKey } : {}),
    ...(input.condition ? { choice: input.condition } : {}),
    ...(input.placements ? { placements: input.placements } : {}),
    ...(input.dispelZoneId ? { dispelZoneId: input.dispelZoneId } : {}),
    ...(input.passengerId ? { passengerId: input.passengerId } : {}),
    ...(input.variant ? { variant: input.variant } : {}),
    ...(bonusDamages.length ? { bonusDamages } : {}),
    ...(input.metamagic?.seeking || input.metamagic?.key === SEEKING_SPELL_KEY ? { seeking: true } : {}),
    ...(input.metamagic?.key === CAREFUL_SPELL_KEY && input.metamagic.careful?.length
      ? { carefulIds: input.metamagic.careful }
      : {}),
    ...(input.metamagic?.key === HEIGHTENED_SPELL_KEY ? { heightened: true } : {}),
    manual: {
      description: input.spell.description,
      level: input.spell.level,
      castLevel: input.castLevel,
    },
  });
  return {};
}
