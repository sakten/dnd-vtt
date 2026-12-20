import {
  type AttackEntry,
  type AutomationDef,
  type AutomationEffect,
  type CharacterSheet,
  type Spell,
  type Token,
} from 'shared/domain';
import {
  actionSlotAvailable,
  automationForSpell,
  characterLevel,
  grantedSpells,
  maxCastableLevel,
  SMITE_ON_MISS,
  SMITE_RANGE,
  SMITE_SPELLS,
} from 'shared/rules';
import { controllerIdOfToken } from '../rooms';
import { creatureTypeOf } from '../room/actor';
import type { Room } from '../roomTypes';
import { findSpell } from '../spells';
import type { ConnCtx } from './context';
import { anchorConcentration, dropConcentration, runBurst } from './automation';
import { applyEffectTo } from './effectsApply';
import { applyForcedMovement } from './force';
import { casterStatsFor } from './spellStats';
import { resolveSaveWithReactions } from './saveReactions';

function knowsSmite(sheet: Pick<CharacterSheet, 'spells' | 'classes'>, key: string): boolean {
  if ((sheet.spells ?? []).some((s) => s.key === key)) return true;
  return grantedSpells(sheet.classes).some((g) => g.key === key);
}

export interface SmiteOption {
  /** `smite:<ключ>@<круг ячейки>` — базовый круг; выше — по `levels`. */
  id: string;
  spellKey: string;
  name: string;
  level: number;
  /** Все доступные круги ячейки (в окне — один пункт с выбором круга). */
  levels: number[];
}

/** Divine Smite: доп. 1d8 излучением против этих типов существ (XPHB 2024). */
const DIVINE_EXTRA_TYPES = new Set(['fiend', 'undead']);

/** Banishing Smite: изгнание — только если после урона осталось не больше HP. */
const BANISH_HP = 50;

/** Разбор id опции смайта; undefined — не смайт/битый id. */
export function parseSmiteOption(id: string): { spellKey: string; level: number } | undefined {
  if (!id.startsWith('smite:')) return undefined;
  const body = id.slice('smite:'.length);
  const at = body.lastIndexOf('@');
  if (at <= 0) return undefined;
  const level = Number(body.slice(at + 1));
  if (!Number.isFinite(level) || level < 1 || level > 9) return undefined;
  return { spellKey: body.slice(0, at), level };
}

/** Типизирует кости выражения урона (`1d6 + 1d6` → `1d6fire + 1d6fire`), числа не трогает. */
export function typedDice(expr: string, type: string): string {
  return expr
    .split('+')
    .map((term) => {
      const t = term.trim();
      if (!t) return t;
      return /\d*d\d+/i.test(t) ? `${t}${type}` : t;
    })
    .join(' + ');
}

/**
 * Смайты, доступные атакующему после попадания: заклинание подготовлено, свободно
 * бонусное действие, есть ячейка; вид оружия — по `SMITE_RANGE` (Searing/Divine/…
 * только ближний бой, Ensnaring — только дальний).
 */
export function availableSmites(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  attacker: Token,
  attack: AttackEntry | undefined,
  melee: boolean,
  opts: { onMiss?: boolean } = {}
): SmiteOption[] {
  const cid = controllerIdOfToken(room, attacker);
  const sheet = cid ? room.sheets[cid] : undefined;
  if (!cid || !sheet || !attack) return [];
  const turn = ctx.manager.turnForToken(room, mapId, attacker);
  if (turn && !actionSlotAvailable(turn, 'bonus')) return [];
  const resources = room.resources[cid] ?? null;
  const wanted = melee ? 'melee' : 'ranged';
  const out: SmiteOption[] = [];
  for (const key of SMITE_SPELLS) {
    if (SMITE_RANGE[key] !== wanted) continue;
    // После промаха доступны только смайты «после попадания или промаха» (Lightning Arrow).
    if (opts.onMiss && !SMITE_ON_MISS.has(key)) continue;
    if (!knowsSmite(sheet, key)) continue;
    const spell = findSpell(key, room);
    if (!spell) continue;
    const max = maxCastableLevel(spell, resources, undefined);
    const levels: number[] = [];
    for (let level = spell.level; level <= max; level++) levels.push(level);
    if (!levels.length) continue;
    out.push({ id: `smite:${key}@${levels[0]}`, spellKey: key, name: spell.name, level: levels[0]!, levels });
  }
  return out;
}

export interface SmiteResult {
  /** Доп. кости урона с типом (`1d6fire + 1d6fire`); '' — у смайта нет мгновенного урона. */
  dice: string;
  note: string;
  /** Отложенное после урона атаки (Banishing: изгнание при остатке ≤ 50 HP). */
  afterDamage?: () => void;
  /** Lightning Arrow: урон оружия заменяется этими костями (промах — половина). */
  replaceDamage?: { expr: string; damageType: string; half: boolean };
}

/**
 * Применяет смайт при попадании (Lightning Arrow — и при промахе): бонусное действие +
 * ячейка, доп. кости и эффект. Спас при попадании (Ensnaring/Wrathful/…): успех — эффекта
 * нет (ячейка тратится). Затяжные смайты ведут концентрацию кастера; Hail of Thorns и
 * Lightning Arrow бьют спасом по области вокруг цели.
 */
export function applySmiteChoice(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  attacker: Token,
  target: Token,
  optionId: string,
  opts: { onMiss?: boolean } = {}
): SmiteResult | undefined {
  const parsed = parseSmiteOption(optionId);
  if (!parsed) return undefined;
  const { spellKey, level } = parsed;
  const cid = controllerIdOfToken(room, attacker);
  const sheet = cid ? room.sheets[cid] : undefined;
  if (!cid || !sheet || !knowsSmite(sheet, spellKey)) return undefined;
  const spell = findSpell(spellKey, room);
  if (!spell) return undefined;

  if (!ctx.manager.spendSpellSlot(room, cid, level)) return undefined;
  ctx.emitResources(room, cid);
  ctx.manager.spendSlot(room, mapId, attacker, 'bonus');
  ctx.syncCombat(room, mapId);

  const stats = casterStatsFor(room, attacker, spellKey);
  const characterLvl = characterLevel(sheet.classes);
  const def = automationForSpell(spell, { castLevel: level, characterLevel: characterLvl, spellMod: stats?.mod });
  const dc = stats?.dc ?? 10;
  const effectDef = def.effects?.[0];
  const author = room.players.find((p) => p.id === cid)?.name ?? attacker.name;
  const result: SmiteResult = { dice: '', note: `${attacker.name}: ${spell.name} (${level})` };

  const finish = (resisted: boolean): SmiteResult => {
    ctx.systemMessage(room, {
      code: resisted ? 'spells.smiteResisted' : 'spells.smite',
      params: { name: attacker.name, spell: spell.name, level, target: target.name },
    });
    return result;
  };

  // Hail of Thorns / Lightning Arrow: спас всех существ вокруг цели после урона атаки.
  const secondary = def.weaponAttack?.secondary;
  if (secondary?.save) {
    result.afterDamage = () =>
      runBurst(ctx, room, mapId, attacker, target, spell, secondary, stats, author);
    // Lightning Arrow: кости заменяют урон оружия; при промахе — половина.
    if (def.weaponAttack?.replace && def.damage) {
      const type = def.damage.types?.[0] ?? 'lightning';
      result.replaceDamage = { expr: typedDice(def.damage.dice, type), damageType: type, half: opts.onMiss === true };
    }
    return finish(false);
  }

  if (def.concentration) dropConcentration(ctx, room, attacker);

  let dice = def.damage ? typedDice(def.damage.dice, def.damage.types?.[0] ?? '') : '';
  if (spellKey === 'XPHB:Divine Smite' && DIVINE_EXTRA_TYPES.has(creatureTypeOf(room, target) ?? '')) {
    dice = dice ? `${dice} + 1d8radiant` : '1d8radiant';
  }
  result.dice = dice;

  let failed = true;
  let resisted = false;
  // Banishing Smite: спас CHA — только после урона атаки и лишь при остатке ≤ 50 HP
  // (`applyBanishing`); общий блок спасброска для него не бросается вообще.
  if (effectDef && def.save && !effectDef.banish) {
    const saveAbility = def.save.ability;
    resolveSaveWithReactions(
      ctx,
      room,
      mapId,
      {
        target,
        ability: saveAbility,
        dc,
        opts: {
          conditionsAutoFail: true,
          condition: effectDef.conditions?.[0],
          // Ensnaring Strike: Large или больше имеет преимущество на спас Силы (XPHB 2024).
          ...(spellKey === 'XPHB:Ensnaring Strike' && target.cells > 1 ? { advantage: true } : {}),
        },
        author: attacker.name,
        subject: `${spell.name} · ${target.name}`,
        damageExpected: false,
      },
      (save) => {
        failed = !save.success;
        resisted = save.success;
        if (failed) {
          applyEffectTo(ctx, room, {
            sourceKey: spellKey,
            sourceId: attacker.id,
            mapId,
            effectDef,
            target,
            maxRounds: def.maxRounds,
            untilSaveDc: dc,
            escapeDc: dc,
          });
          if (def.concentration) anchorConcentration(ctx, room, attacker, mapId, def);
          if (def.force) applyForcedMovement(ctx, room, mapId, attacker, target, def.force);
        }
        finish(resisted);
      }
    );
    return result;
  }

  if (effectDef) {
    if (effectDef.banish) {
      // Banishing Smite: спас CHA и изгнание — только если после урона осталось ≤ 50 HP.
      result.afterDamage = () => applyBanishing(ctx, room, mapId, attacker, target, spell, effectDef, def, dc);
    } else {
      applyEffectTo(ctx, room, {
        sourceKey: spellKey,
        sourceId: attacker.id,
        mapId,
        effectDef,
        target,
        maxRounds: def.maxRounds,
        untilSaveDc: dc,
        escapeDc: dc,
      });
      if (def.concentration) anchorConcentration(ctx, room, attacker, mapId, def);
    }
  }
  if (def.force && failed) applyForcedMovement(ctx, room, mapId, attacker, target, def.force);

  return finish(resisted);
}

/** Banishing Smite: после урона атаки — спас CHA цели при остатке ≤ 50 HP; провал — изгнание. */
function applyBanishing(
  ctx: ConnCtx,
  room: Room,
  mapId: string,
  attacker: Token,
  target: Token,
  spell: Spell,
  effectDef: AutomationEffect,
  def: AutomationDef,
  dc: number
): void {
  if (target.hpCurrent > BANISH_HP) return;
  resolveSaveWithReactions(
    ctx,
    room,
    mapId,
    {
      target,
      ability: 'cha',
      dc,
      author: attacker.name,
      subject: `${spell.name} · ${target.name}`,
      damageExpected: false,
    },
    (save) => {
      if (save.success) return;
      applyEffectTo(ctx, room, {
        sourceKey: spell.key,
        sourceId: attacker.id,
        mapId,
        effectDef,
        target,
        maxRounds: def.maxRounds,
        untilSaveDc: dc,
        escapeDc: dc,
      });
      anchorConcentration(ctx, room, attacker, mapId, def);
    }
  );
}
