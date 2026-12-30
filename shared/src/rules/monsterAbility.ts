import {
  actionTargeting,
  type ActionDef,
  type MonsterAbilityDef,
  type MonsterAbilityEffect,
} from '../domain/actions';
import type { AutomationDef, AutomationEffect, AutomationResolution } from '../domain/automation';
import type { ItemTriggerDef } from '../domain/items';
import type { TokenStatblock } from '../domain/token';
import type { SpellStats } from './spellCast';

function abilityEffectsToAutomation(
  name: string,
  effects: MonsterAbilityEffect[] | undefined,
  to: 'targets' | 'self',
  saveAbility?: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha'
): AutomationEffect[] {
  return (effects ?? []).map(
    (e): AutomationEffect => ({
      name,
      duration:
        e.duration.type === 'untilSave' && saveAbility
          ? { ...e.duration, ability: saveAbility }
          : e.duration,
      to,
      modifiers: [],
      conditions: [e.condition],
    })
  );
}

/** Триггер предмета → AutomationDef (авто-цели в радиусе вокруг носителя). */
export function itemTriggerAutomation(itemId: string, trigger: ItemTriggerDef, itemName: string): AutomationDef {
  const name = trigger.name?.trim() || itemName;
  const hasTargets = !!(trigger.damage || trigger.effects?.length || trigger.force);
  const resolution: AutomationResolution = trigger.save && hasTargets ? 'save' : 'auto';
  const saveAbility = trigger.save?.ability;
  const def: AutomationDef = {
    key: `itemTrigger:${itemId}:${trigger.id}`,
    name,
    resolution,
    autoTargets: { feet: trigger.radiusFeet, side: trigger.side },
  };
  if (trigger.save && hasTargets) {
    def.save = { ability: trigger.save.ability, half: !!trigger.damage };
  }
  if (hasTargets) {
    if (trigger.damage) {
      def.damage = { dice: trigger.damage.dice, ...(trigger.damage.types?.length ? { types: trigger.damage.types } : {}) };
    }
    if (trigger.force) def.force = { ...trigger.force };
    const effects = [
      ...abilityEffectsToAutomation(name, trigger.effects, 'targets', saveAbility),
      ...abilityEffectsToAutomation(name, trigger.selfEffects, 'self', saveAbility),
    ];
    if (effects.length) def.effects = effects;
  } else if (trigger.selfEffects?.length) {
    def.effects = abilityEffectsToAutomation(name, trigger.selfEffects, 'self', saveAbility);
  }
  return def;
}

export function legendaryOnly(action: ActionDef): boolean {
  return !!action.legendaryCost && action.costs.length === 0;
}

/** Триггерная (авто) способность: не показывается в панели, срабатывает на событие. */
export function isTriggeredAbility(action: ActionDef): boolean {
  return !!action.ability?.trigger;
}

export function minLegendaryCost(actions: ActionDef[] | undefined): number {
  let min = Infinity;
  for (const action of actions ?? []) {
    if (!legendaryOnly(action)) continue;
    min = Math.min(min, action.legendaryCost ?? 1);
  }
  return min;
}

export function monsterAbilityAutomation(action: ActionDef): AutomationDef | undefined {
  const ability = action.ability;
  if (!ability) return undefined;
  const targeting = actionTargeting(action);
  // Призыв из библиотеки — отдельный тип: точка в пределах дистанции (по умолчанию 60 фт).
  if (ability.summon) {
    return {
      key: `statblock:${action.id}`,
      name: action.name,
      resolution: 'summon',
      targeting: { kind: 'point', range: targeting?.range ?? 60 },
      summon: {
        libraryItemId: ability.summon.libraryItemId,
        duration: { type: 'permanent' },
        initiative: 'own',
      },
    };
  }
  const hasTargetPayload = !!(ability.damage || ability.effects?.length || ability.force);
  const resolution: AutomationResolution = ability.attack
    ? 'attack'
    : ability.save && hasTargetPayload
      ? 'save'
      : 'auto';
  const def: AutomationDef = { key: `statblock:${action.id}`, name: action.name, resolution };
  if (ability.force) def.force = { ...ability.force };
  if (targeting) {
    def.targeting = {
      ...targeting,
      range: targeting.range ?? (ability.attack?.rangeType === 'melee' ? 5 : 30),
    };
  }
  if (ability.attack) {
    def.attack = { rangeType: ability.attack.rangeType };
    if (ability.attack.damage) def.damage = { dice: ability.attack.damage, types: ability.attack.types };
    const targets = targeting?.targets ?? 1;
    if (targets > 1) def.count = targets;
  } else if (ability.damage) {
    def.damage = { dice: ability.damage.dice, types: ability.damage.types };
  }
  if (ability.save && hasTargetPayload) def.save = { ability: ability.save.ability, half: !ability.attack && !!ability.damage };
  // Триггерная способность сама собирает цели в радиусе от монстра (при смерти/уроне).
  if (ability.trigger) {
    def.autoTargets = { feet: ability.radius && ability.radius > 0 ? ability.radius : 5, side: ability.side ?? 'any' };
  }
  const effects = [
    ...abilityEffectsToAutomation(action.name, ability.effects, 'targets', ability.save?.ability),
    ...abilityEffectsToAutomation(action.name, ability.selfEffects, 'self', ability.save?.ability),
  ];
  if (effects.length) def.effects = effects;
  return def;
}

export function monsterStats(statblock: TokenStatblock | undefined, ability: MonsterAbilityDef | undefined): SpellStats {
  const bonusText = (ability?.attack?.bonus ?? statblock?.attackBonus ?? '').trim();
  const parsed = bonusText ? Number(bonusText) : Number.NaN;
  return {
    ability: statblock?.spellcasting?.ability ?? 'str',
    mod: 0,
    dc: ability?.dc ?? statblock?.saveDc ?? 10,
    attack: Number.isFinite(parsed) ? parsed : 3,
  };
}
