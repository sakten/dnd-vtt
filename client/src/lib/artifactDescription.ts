import type {
  ConditionKey,
  ItemActiveActionDef,
  ItemDef,
  ItemEffectDef,
  ItemHookReactionDef,
  ItemModifierDef,
  ItemOnHitDef,
  ItemReactionDuration,
  ItemReactionEffect,
  ItemSlot,
  ItemTriggerDef,
  MonsterAbilityEffect,
} from 'shared/domain';
import { reactionEffects } from 'shared/domain';
import { getLocale, t, type MessageKey } from '../i18n';
import {
  abilityName,
  conditionLabel,
  creatureTypeLabel,
  damageLabel,
  effectDurationText,
  skillName,
} from '../i18n/domain';
import { spellDisplayName, weaponDisplayName } from '../i18n/names';
import { splitTypedDamageValue } from './artifactConstructor';

const DEFAULT_SLOT: ItemSlot = 'trinket';

const SLOT_KEYS: Record<ItemSlot, MessageKey> = {
  head: 'ui.inventory.slot.head',
  eyes: 'ui.inventory.slot.eyes',
  neck: 'ui.inventory.slot.neck',
  cloak: 'ui.inventory.slot.cloak',
  hands: 'ui.inventory.slot.hands',
  feet: 'ui.inventory.slot.feet',
  belt: 'ui.inventory.slot.belt',
  ring: 'ui.inventory.slot.ring',
  held: 'ui.inventory.slot.held',
  trinket: 'ui.inventory.slot.trinket',
  armor: 'ui.inventory.slot.armor',
  shield: 'ui.hands.shield',
};

export function artifactSlotLabel(slot: ItemSlot | undefined): string {
  return t(SLOT_KEYS[slot ?? DEFAULT_SLOT] ?? SLOT_KEYS[DEFAULT_SLOT]);
}

type CountForm = 'one' | 'few' | 'many';

function countForm(n: number): CountForm {
  const category = new Intl.PluralRules(getLocale()).select(n);
  if (category === 'one') return 'one';
  if (category === 'few') return 'few';
  return 'many';
}

function localizeDice(formula: string): string {
  if (getLocale() !== 'ru') return formula;
  return formula.replace(/(\d*)d(\d+)/gi, (_match, count: string, die: string) => `${count}к${die}`);
}

function rawValueText(value: number | string | undefined): string {
  if (value === undefined) return '0';
  return typeof value === 'string' ? localizeDice(value.trim()) : String(value);
}

function signedValue(value: number | string | undefined): string {
  if (value === undefined) return '+0';
  if (typeof value === 'number') return value > 0 ? `+${value}` : String(value);
  const raw = localizeDice(value.trim());
  if (!raw) return '+0';
  if (/^[+-]/.test(raw)) return raw;
  return `+${raw}`;
}

function numericAbs(value: number | string | undefined): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.abs(value) : undefined;
  if (typeof value !== 'string') return undefined;
  const raw = value.trim();
  if (!/^[+-]?\d+$/.test(raw)) return undefined;
  return Math.abs(Number(raw));
}

function targetLabel(target: string): string {
  if (target === 'ac') return t('ui.potion.desc.ac');
  return t(`ui.potion.modTarget.${target}` as MessageKey);
}

function modeLine(label: string, mod: ItemModifierDef): string {
  if (mod.mode === 'advantage') return t('ui.potion.desc.modAdv', { target: label });
  if (mod.mode === 'disadvantage') return t('ui.potion.desc.modDisadv', { target: label });
  if (mod.mode === 'multiply') return t('ui.potion.desc.modMultiply', { target: label, value: rawValueText(mod.value) });
  if (mod.mode === 'set') return t('ui.potion.desc.modSet', { target: label, value: rawValueText(mod.value) });
  const value = signedValue(mod.value);
  if (mod.target === 'extraActions' || mod.target === 'extraBonusActions') {
    const abs = numericAbs(mod.value);
    const form = abs === undefined ? 'many' : countForm(abs);
    const key = mod.target === 'extraActions' ? 'ui.potion.desc.extraAction' : 'ui.potion.desc.extraBonusAction';
    return t(`${key}.${form}` as MessageKey, { value });
  }
  if (mod.target === 'speed' || mod.target === 'reach') {
    return t('ui.potion.desc.modAddFeet', { target: label, value });
  }
  return t('ui.potion.desc.modAdd', { target: label, value });
}

function saveLine(mod: ItemModifierDef): string {
  const ability = mod.filter?.ability;
  const base = t('ui.potion.modTarget.save');
  const label = ability ? `${base} (${abilityName(ability)})` : base;
  return modeLine(label, mod);
}

function attackLine(mod: ItemModifierDef): string {
  const kind =
    mod.filter?.weapon === true
      ? t('ui.artifact.desc.attackWeapon')
      : mod.filter?.weapon === false
        ? t('ui.artifact.desc.attackSpell')
        : t('ui.artifact.desc.attackAny');
  const range =
    mod.filter?.attackType === 'melee'
      ? t('ui.artifact.desc.melee')
      : mod.filter?.attackType === 'ranged'
        ? t('ui.artifact.desc.ranged')
        : '';
  return modeLine(`${kind}${range}`, mod);
}

function checkLine(mod: ItemModifierDef): string {
  const f = mod.filter;
  const label = f?.skill
    ? t('ui.artifact.desc.checkSkill', { skill: skillName(f.skill) })
    : f?.ability
      ? t('ui.artifact.desc.checkAbility', { ability: abilityName(f.ability) })
      : t('ui.artifact.desc.checkAny');
  return modeLine(label, mod);
}

function defenseLine(mod: ItemModifierDef): string | undefined {
  if (mod.target !== 'damage') return undefined;
  if (mod.mode !== 'resistance' && mod.mode !== 'immunity' && mod.mode !== 'vulnerability') return undefined;
  const damageType = mod.filter?.damageType;
  const all = !damageType || damageType === '*';
  if (mod.mode === 'resistance') {
    return t('ui.potion.desc.resist', {
      damage: all ? t('ui.potion.desc.allDamage') : t(`ui.potion.desc.resist.${damageType}` as MessageKey),
    });
  }
  if (all) {
    return t(mod.mode === 'immunity' ? 'ui.potion.desc.immunityAll' : 'ui.potion.desc.vulnerabilityAll');
  }
  return t(`ui.potion.desc.${mod.mode}` as MessageKey, {
    damage: t(`ui.potion.desc.resist.${damageType}` as MessageKey),
  });
}

function damageBonusLine(mod: ItemModifierDef): string | undefined {
  if (mod.target !== 'damage' || mod.mode !== 'add' && mod.mode !== 'multiply' && mod.mode !== 'set') return undefined;
  const kind =
    mod.filter?.weapon === false
      ? t('ui.artifact.desc.damageBonusSpells')
      : mod.filter?.weapon === true
        ? t('ui.artifact.desc.damageBonusNonSpell')
        : t('ui.artifact.target.damageBonus');
  const typed =
    mod.mode === 'add'
      ? splitTypedDamageValue(mod.value)
      : { value: mod.value === undefined ? '' : String(mod.value), damageType: '' };
  const label = typed.damageType
    ? `${kind}${t('ui.artifact.desc.damageTypeSuffix', { type: damageLabel(typed.damageType).toLowerCase() })}`
    : kind;
  return modeLine(label, { ...mod, value: typed.value });
}

/** Оружейные фильтры модификатора (тип цели, крит-бонус, конкретное оружие) — суффиксом к строке. */
function weaponFilterSuffix(mod: ItemModifierDef): string {
  const f = mod.filter;
  if (!f) return '';
  const parts: string[] = [];
  if (f.targetTypes?.length) {
    parts.push(
      t('ui.artifact.desc.targetTypesOnly', {
        types: f.targetTypes.map((type) => creatureTypeLabel(type)).join(', '),
      })
    );
  }
  if (f.excludeTargetTypes?.length) {
    parts.push(
      t('ui.artifact.desc.targetTypesExcept', {
        types: f.excludeTargetTypes.map((type) => creatureTypeLabel(type)).join(', '),
      })
    );
  }
  if (f.nat20) parts.push(t('ui.artifact.desc.onNat20'));
  else if (f.crit) parts.push(t('ui.artifact.desc.onCrit'));
  if (f.weaponKey) {
    parts.push(t('ui.artifact.desc.weaponFilter', { weapon: weaponDisplayName(f.weaponKey, f.weaponKey) }));
  }
  return parts.length ? ` (${parts.join('; ')})` : '';
}

function artifactModifierLine(mod: ItemModifierDef): string {
  const defense = defenseLine(mod);
  if (defense) return defense;
  const bonus = damageBonusLine(mod);
  if (bonus) return bonus + weaponFilterSuffix(mod);
  if (mod.target === 'save') return saveLine(mod);
  if (mod.target === 'attack') return attackLine(mod) + weaponFilterSuffix(mod);
  if (mod.target === 'check') return checkLine(mod);
  return modeLine(targetLabel(mod.target), mod);
}

type ArtifactDescriptionSource = Pick<ItemDef, 'name' | 'rarity' | 'slot' | 'mechanics'> &
  Partial<Pick<ItemDef, 'activeActions' | 'charges' | 'chargesReset' | 'uses' | 'armor' | 'weapon' | 'onHit'>>;

function restLabel(reset: 'short' | 'long' | undefined): string {
  return t(reset === 'short' ? 'ui.artifact.rest.short' : 'ui.artifact.rest.long');
}

function weaponLines(weapon: NonNullable<ItemDef['weapon']>): string[] {
  const lines: string[] = [];
  lines.push(t('ui.artifact.desc.weapon', { weapon: weaponDisplayName(weapon.weaponKey, weapon.weaponKey) }));
  if (weapon.bonus) lines.push(t('ui.artifact.desc.weaponBonus', { bonus: weapon.bonus }));
  if (weapon.magic) lines.push(t('ui.artifact.desc.weaponMagic'));
  if (weapon.thrown) {
    lines.push(t('ui.artifact.desc.weaponThrown', { normal: weapon.thrown.normal, long: weapon.thrown.long }));
  }
  if (weapon.returning) lines.push(t('ui.artifact.desc.weaponReturning'));
  if (weapon.critThreshold && weapon.critThreshold < 20) {
    lines.push(t('ui.artifact.desc.weaponCrit', { min: weapon.critThreshold }));
  }
  if (weapon.attackAbility) {
    lines.push(t('ui.artifact.desc.weaponAbility', { ability: abilityName(weapon.attackAbility) }));
  }
  if (weapon.extraDamage) {
    lines.push(t('ui.artifact.desc.weaponExtraDamage', { formula: localizeDice(weapon.extraDamage) }));
  }
  return lines;
}

function onHitConditionSuffix(condition: ItemOnHitDef['condition']): string {
  if (!condition) return '';
  const parts: string[] = [];
  if (condition.crit === 'nat20') parts.push(t('ui.artifact.desc.onNat20'));
  else if (condition.crit === 'any') parts.push(t('ui.artifact.desc.onCrit'));
  if (condition.targetTypes?.length) {
    parts.push(
      t('ui.artifact.desc.targetTypesOnly', {
        types: condition.targetTypes.map((type) => creatureTypeLabel(type)).join(', '),
      })
    );
  }
  if (condition.excludeTargetTypes?.length) {
    parts.push(
      t('ui.artifact.desc.targetTypesExcept', {
        types: condition.excludeTargetTypes.map((type) => creatureTypeLabel(type)).join(', '),
      })
    );
  }
  if (condition.bloodied) parts.push(t('ui.artifact.desc.bloodied'));
  return parts.length ? ` (${parts.join('; ')})` : '';
}

function onHitChargesText(charges: number[]): string {
  const sorted = [...new Set(charges.map((n) => Math.max(1, Math.round(n))))].sort((a, b) => a - b);
  const max = sorted[sorted.length - 1] ?? 1;
  const word = t(`ui.artifact.desc.charge.${countForm(max)}` as MessageKey);
  const consecutive = sorted.every((n, index) => index === 0 || n === sorted[index - 1]! + 1);
  return consecutive && sorted.length > 1 ? `${sorted[0]}–${max} ${word}` : `${sorted.join('/')} ${word}`;
}

function onHitCostText(rider: ItemOnHitDef, source: ArtifactDescriptionSource): string {
  let cost = '';
  if (rider.charges?.length) {
    cost += t('ui.artifact.desc.reactionCost', { cost: onHitChargesText(rider.charges) });
  } else if (rider.use) {
    const useSlot = source.uses?.find((use) => use.id === rider.use);
    const max = Math.max(1, Math.round(useSlot?.max ?? 1));
    const uses = `${max} ${t(`ui.potion.desc.use.${countForm(max)}` as MessageKey)}`;
    cost += t('ui.artifact.desc.reactionCost', {
      cost: useSlot ? `${uses} (${restLabel(useSlot.reset)})` : uses,
    });
  }
  if (rider.bonusAction) cost += `, ${t('ui.artifact.desc.onHitBonusAction')}`;
  return cost;
}

function onHitEffectParts(rider: ItemOnHitDef): string[] {
  const parts: string[] = [];
  if (rider.damage) {
    parts.push(
      t(
        rider.damage.perCharge ? 'ui.artifact.desc.onHitDamagePerCharge' : 'ui.artifact.desc.onHitDamage',
        {
          dice: localizeDice(rider.damage.dice),
          type: damageLabel(rider.damage.damageType).toLowerCase(),
        }
      )
    );
  }
  if (rider.heal) {
    parts.push(t('ui.artifact.desc.reactionEffect.heal', { amount: rawValueText(rider.heal) }));
  }
  if (rider.pushFeet && rider.pushFeet > 0) {
    parts.push(t('ui.artifact.desc.reactionMove.push', { feet: Math.max(5, Math.round(rider.pushFeet)) }));
  }
  if (rider.pullFeet && rider.pullFeet > 0) {
    parts.push(t('ui.artifact.desc.reactionMove.pull', { feet: Math.max(5, Math.round(rider.pullFeet)) }));
  }
  if (rider.save) {
    parts.push(
      t('ui.artifact.desc.reactionSave', {
        ability: t(`ui.potion.desc.ability.${rider.save.ability}` as MessageKey),
        dc: rider.save.dc,
        half: '',
      })
    );
    const onFail = rider.save.onFail;
    if (onFail.conditions?.length) {
      const conditions = onFail.conditions.map((condition) => conditionLabel(condition)).join(', ');
      parts.push(
        onFail.duration
          ? t('ui.artifact.desc.onHitSaveFail', {
              conditions,
              duration: effectDurationText(onFail.duration).replace(/\.$/, ''),
            })
          : t('ui.artifact.desc.onHitSaveFailNoDuration', { conditions })
      );
    }
  }
  return parts;
}

function onHitLines(item: ArtifactDescriptionSource): string[] {
  const lines: string[] = [];
  for (const rider of item.onHit ?? []) {
    const condition = onHitConditionSuffix(rider.condition);
    const effect = onHitEffectParts(rider).join('; ');
    const cost = onHitCostText(rider, item);
    const name = rider.name?.trim();
    lines.push(
      name
        ? t('ui.artifact.desc.onHitNamed', { name, condition, effect, cost })
        : t('ui.artifact.desc.onHit', { condition, effect, cost })
    );
  }
  return lines;
}

function lightLine(light: NonNullable<ItemEffectDef['light']>): string {
  const base = t('ui.artifact.desc.light', { bright: light.bright, dim: light.dim });
  return light.sunlight ? `${base} (${t('ui.artifact.lightSunlight')})` : base;
}

function armorLines(armor: NonNullable<ItemDef['armor']>): string[] {
  const lines: string[] = [];
  if (armor.category === 'shield') {
    lines.push(t('ui.artifact.desc.armor.shield', { bonus: armor.baseAc }));
  } else if (armor.category === 'medium') {
    lines.push(t('ui.artifact.desc.armor.medium', { ac: armor.baseAc, dex: armor.dexMax ?? 2 }));
  } else if (armor.category === 'heavy') {
    lines.push(t('ui.artifact.desc.armor.heavy', { ac: armor.baseAc }));
  } else {
    lines.push(t('ui.artifact.desc.armor.light', { ac: armor.baseAc }));
  }
  if (armor.stealthDisadvantage) lines.push(t('ui.artifact.desc.armor.stealth'));
  return lines;
}

function actionCostLabel(cost: string): string {
  const key = `ui.potion.cost.${cost}` as MessageKey;
  const label = t(key);
  return label === key ? cost : label.toLowerCase();
}

function actionUseText(action: ItemActiveActionDef, source: ArtifactDescriptionSource): string | undefined {
  if (action.charges?.length) {
    const n = Math.max(1, Math.round(action.charges[0]!));
    return `${n} ${t(`ui.artifact.desc.charge.${countForm(n)}` as MessageKey)}`;
  }
  if (action.use) {
    const useSlot = source.uses?.find((use) => use.id === action.use);
    if (useSlot) {
      const max = Math.max(1, Math.round(useSlot.max ?? 1));
      return `${max} ${t(`ui.potion.desc.use.${countForm(max)}` as MessageKey)} (${restLabel(useSlot.reset)})`;
    }
  }
  return undefined;
}

function activeActionLines(action: ItemActiveActionDef, source: ArtifactDescriptionSource): string[] {
  const lines: string[] = [];
  const cost = actionCostLabel(action.cost);
  const uses = actionUseText(action, source);
  lines.push(
    uses
      ? t('ui.potion.desc.actionTitle', { name: action.name ?? t('ui.potion.unnamed'), cost, uses })
      : t('ui.potion.desc.actionTitleSingle', { name: action.name ?? t('ui.potion.unnamed'), cost })
  );
  if (action.spellKey) {
    const fallback = action.spellKey.split(':').pop() ?? action.spellKey;
    const spell = spellDisplayName({ key: action.spellKey, name: fallback });
    lines.push(
      action.dc !== undefined
        ? t('ui.artifact.desc.actionSpellDc', { spell, dc: action.dc })
        : t('ui.artifact.desc.actionSpell', { spell })
    );
    return lines;
  }
  const automation = action.automation;
  if (!automation) return lines;
  const targeting = automation.targeting;
  const area = targeting?.kind === 'area' ? targeting.area : undefined;
  if (area) {
    const size = Math.round(area.size);
    if (area.shape === 'line') {
      lines.push(t('ui.artifact.desc.areaLine', { size, width: Math.round(area.width ?? 5) }));
    } else if (area.shape === 'cone') {
      lines.push(t('ui.artifact.desc.areaCone', { size }));
    } else {
      lines.push(
        t('ui.artifact.desc.areaSphere', { size, range: Math.round(targeting?.range ?? 0) })
      );
    }
  }
  const saveAbility = automation.save?.ability;
  const dc = action.dc;
  const half = automation.save?.half === true ? t('ui.potion.desc.halfOnSave') : '';
  if (saveAbility && typeof dc === 'number') {
    if (area) {
      lines.push(
        t('ui.potion.desc.actionSaveOnly', {
          ability: t(`ui.potion.desc.ability.${saveAbility}` as MessageKey),
          dc,
          half,
        })
      );
    } else {
      const range = targeting?.kind === 'creature' ? targeting.range : undefined;
      lines.push(
        typeof range === 'number'
          ? t('ui.potion.desc.actionSave', {
              range: Math.round(range),
              ability: t(`ui.potion.desc.ability.${saveAbility}` as MessageKey),
              dc,
              half,
            })
          : t('ui.potion.desc.actionSaveOnly', {
              ability: t(`ui.potion.desc.ability.${saveAbility}` as MessageKey),
              dc,
              half,
            })
      );
    }
  } else if (!area && targeting?.kind === 'creature' && typeof targeting.range === 'number') {
    lines.push(t('ui.potion.desc.actionRange', { range: Math.round(targeting.range) }));
  }
  const dice = automation.damage?.dice;
  if (dice) {
    const types = (automation.damage?.types ?? []).map((type) =>
      t(`ui.potion.desc.damageType.${type}` as MessageKey)
    );
    if (types.length) {
      lines.push(t('ui.potion.desc.actionDamage', { dice: localizeDice(dice), damageType: types.join(', ') }));
    }
  }
  const saveEffect = automation.effects?.find((effect) => effect.conditions?.length);
  if (saveEffect?.conditions?.length) {
    const conditions = saveEffect.conditions.map((condition) => conditionLabel(condition)).join(', ');
    const duration = effectDurationText(saveEffect.duration).replace(/\.$/, '');
    lines.push(t('ui.artifact.desc.actionSaveCondition', { conditions, duration }));
  }
  return lines;
}

function triggerEffectList(list: MonsterAbilityEffect[] | undefined): string[] {
  return (list ?? []).map((effect) =>
    t('ui.artifact.desc.triggerCondition', {
      condition: conditionLabel(effect.condition),
      duration: effectDurationText(effect.duration).replace(/\.$/, ''),
    })
  );
}

function triggerLine(trigger: ItemTriggerDef): string {
  const triggerKey: Record<ItemTriggerDef['trigger'], MessageKey> = {
    takeDamage: 'ui.artifact.desc.trigger.takeDamage',
    death: 'ui.artifact.desc.trigger.death',
    hitByAttack: 'ui.artifact.desc.trigger.hitByAttack',
    saveFailed: 'ui.artifact.desc.trigger.saveFailed',
  };
  const baseTrigger = t(triggerKey[trigger.trigger]);
  const triggerText =
    trigger.trigger === 'saveFailed' && trigger.triggerAbility
      ? `${baseTrigger} (${abilityName(trigger.triggerAbility)})`
      : baseTrigger;
  const sideText =
    trigger.side === 'hostile'
      ? t('ui.ability.sideHostile')
      : trigger.side === 'ally'
        ? t('ui.ability.sideAlly')
        : t('ui.ability.sideAny');
  const target = `${triggerText} (${t('ui.artifact.desc.triggerRadius', {
    radius: Math.max(5, Math.round(trigger.radiusFeet)),
    side: sideText,
  })})`;
  const hasTarget = !!(trigger.damage || trigger.effects?.length || trigger.force);
  const parts: string[] = [];
  if (trigger.save && hasTarget) {
    const half = trigger.damage ? t('ui.potion.desc.halfOnSave') : '';
    parts.push(
      t('ui.artifact.desc.reactionSave', {
        ability: t(`ui.potion.desc.ability.${trigger.save.ability}` as MessageKey),
        dc: trigger.dc ?? 10,
        half,
      })
    );
  }
  if (trigger.damage) {
    const types = (trigger.damage.types ?? []).map((type) => damageLabel(type).toLowerCase());
    const type = types.length ? ` (${types.join(', ')})` : '';
    parts.push(t('ui.artifact.desc.triggerDamage', { dice: localizeDice(trigger.damage.dice), type }));
  }
  parts.push(...triggerEffectList(trigger.effects));
  if (trigger.force) {
    parts.push(
      t(
        trigger.force.kind === 'pull' ? 'ui.artifact.desc.reactionMove.pull' : 'ui.artifact.desc.reactionMove.push',
        { feet: Math.max(5, Math.round(trigger.force.feet)) }
      )
    );
  }
  const selfParts = triggerEffectList(trigger.selfEffects).map((part) =>
    t('ui.artifact.desc.triggerSelfEffect', { effect: part })
  );
  parts.push(...selfParts);
  if (trigger.tempHp) {
    parts.push(t('ui.artifact.desc.triggerTempHp', { formula: localizeDice(trigger.tempHp) }));
  }
  let suffix = '';
  if (trigger.chargeCost && trigger.chargeCost > 0) {
    suffix += t('ui.artifact.desc.reactionCost', { cost: onHitChargesText([trigger.chargeCost]) });
  }
  if (trigger.oncePerTurn) suffix += `, ${t('ui.artifact.desc.triggerOncePerTurn')}`;
  const effect = parts.join('; ');
  const name = trigger.name?.trim();
  return name
    ? t('ui.artifact.desc.triggerLineNamed', { name, trigger: target, effect, suffix })
    : t('ui.artifact.desc.triggerLine', { trigger: target, effect, suffix });
}

function reactionStatusParts(status: {
  conditions?: ConditionKey[];
  modifiers?: ItemModifierDef[];
  duration?: ItemReactionDuration;
}): string[] {
  const parts: string[] = [];
  for (const condition of status.conditions ?? []) {
    parts.push(
      t('ui.artifact.desc.reactionCondition', {
        condition: conditionLabel(condition),
      })
    );
  }
  for (const mod of status.modifiers ?? []) parts.push(artifactModifierLine(mod));
  if (status.duration?.type === 'attack') {
    parts.push(t('ui.artifact.desc.reactionDurationAttack'));
  } else if (status.duration && ((status.conditions?.length ?? 0) > 0 || (status.modifiers?.length ?? 0) > 0)) {
    const duration = status.duration;
    const text =
      duration.type === 'endOfTurn' && duration.of === 'source'
        ? t(
            duration.timing === 'end'
              ? 'ui.artifact.desc.reactionDurationUntilEnd'
              : 'ui.artifact.desc.reactionDurationUntilStart'
          )
        : effectDurationText(duration).replace(/\.$/, '');
    parts.push(t('ui.artifact.desc.reactionDuration', { duration: text }));
  }
  return parts;
}

function resistText(mode: 'resistance' | 'immunity', damageType?: string): string {
  const all = !damageType || damageType === '*';
  if (mode === 'resistance') {
    return t('ui.potion.desc.resist', {
      damage: all ? t('ui.potion.desc.allDamage') : t(`ui.potion.desc.resist.${damageType}` as MessageKey),
    });
  }
  if (all) return t('ui.potion.desc.immunityAll');
  return t('ui.potion.desc.immunity', {
    damage: t(`ui.potion.desc.resist.${damageType}` as MessageKey),
  });
}

function reduceDamageText(effect: { value?: number | string; halve?: boolean; zero?: boolean; damageType?: string }): string {
  const typeSuffix = effect.damageType
    ? t('ui.artifact.desc.damageTypeSuffix', { type: damageLabel(effect.damageType).toLowerCase() })
    : '';
  if (effect.zero) return `${t('ui.artifact.desc.reactionEffect.reduceZero')}${typeSuffix}`;
  if (effect.halve) return `${t('ui.artifact.desc.reactionEffect.reduceHalf')}${typeSuffix}`;
  return `${t('ui.artifact.desc.reactionEffect.reduceFormula', { value: rawValueText(effect.value) })}${typeSuffix}`;
}

function reactionEffectText(
  reaction: ItemHookReactionDef,
  effect: ItemReactionEffect,
  source: ArtifactDescriptionSource
): string {
  switch (effect.kind) {
    case 'reduceDamage':
      return reduceDamageText(effect);
    case 'resistDamage': {
      const duration = effect.duration
        ? `, ${t('ui.artifact.desc.reactionDuration', {
            duration: effectDurationText(effect.duration).replace(/\.$/, ''),
          })}`
        : '';
      return `${resistText(effect.mode, effect.damageType)}${duration}`;
    }
    case 'takeHit':
      return t('ui.artifact.desc.reactionEffect.takeHit');
    case 'takeDamage':
      return t('ui.artifact.desc.reactionEffect.takeDamage');
    case 'tempHp':
      return t(
        reaction.hook.kind === 'critDealt' || reaction.hook.kind === 'enemyDied'
          ? 'ui.artifact.desc.reactionEffect.tempHpSelf'
          : 'ui.artifact.desc.reactionEffect.tempHp',
        { amount: effect.amount }
      );
    case 'negateCrit':
      return t('ui.artifact.desc.reactionEffect.negateCrit');
    case 'critProtection': {
      const parts: string[] = [];
      if (effect.reduce) parts.push(reduceDamageText(effect.reduce));
      if (effect.resist) {
        parts.push(resistText(effect.resist.mode, effect.resist.damageType));
        if (effect.resist.duration) {
          parts.push(
            t('ui.artifact.desc.reactionDuration', {
              duration: effectDurationText(effect.resist.duration).replace(/\.$/, ''),
            })
          );
        }
      }
      return t('ui.artifact.desc.reactionEffect.critProtection', { parts: parts.join(', ') });
    }
    case 'counterAttack':
      return t(
        reaction.hook.kind === 'enemyLeavesReach'
          ? 'ui.artifact.desc.reactionEffect.opportunityAttack'
          : 'ui.artifact.desc.reactionEffect.counterAttack'
      );
    case 'attackResponse': {
      const parts: string[] = [];
      if (effect.damage) {
        parts.push(
          t('ui.artifact.desc.reactionDamage', {
            dice: localizeDice(effect.damage.dice),
            type: damageLabel(effect.damage.damageType).toLowerCase(),
          })
        );
      }
      parts.push(...reactionStatusParts(effect));
      if (effect.save) {
        parts.push(
          t('ui.artifact.desc.reactionSave', {
            ability: t(`ui.potion.desc.ability.${effect.save.ability}` as MessageKey),
            dc: effect.save.dc,
            half: effect.save.halfDamage === true ? t('ui.potion.desc.halfOnSave') : '',
          })
        );
      }
      return t(
        reaction.hook.kind === 'enemySpellCast'
          ? 'ui.artifact.desc.reactionEffect.spellResponse'
          : 'ui.artifact.desc.reactionEffect.attackResponse',
        { parts: parts.join(', ') }
      );
    }
    case 'applyEffect': {
      const parts = reactionStatusParts(effect);
      const allyTarget = reaction.hook.kind === 'allyHitByAttack' || reaction.hook.kind === 'allyDamaged';
      return t(
        allyTarget ? 'ui.artifact.desc.reactionEffect.applyAlly' : 'ui.artifact.desc.reactionEffect.applySelf',
        { parts: parts.join(', ') }
      );
    }
    case 'targetEffect': {
      const parts: string[] = [];
      if (effect.damage) {
        parts.push(
          t('ui.artifact.desc.reactionDamage', {
            dice: localizeDice(effect.damage.dice),
            type: damageLabel(effect.damage.damageType).toLowerCase(),
          })
        );
      }
      parts.push(...reactionStatusParts(effect));
      if (effect.pullFeet) {
        parts.push(t('ui.artifact.desc.reactionPull', { feet: Math.round(effect.pullFeet) }));
      }
      if (effect.save) {
        parts.push(
          t('ui.artifact.desc.reactionSave', {
            ability: t(`ui.potion.desc.ability.${effect.save.ability}` as MessageKey),
            dc: effect.save.dc,
            half: effect.save.halfDamage === true ? t('ui.potion.desc.halfOnSave') : '',
          })
        );
      }
      return t(
        reaction.hook.kind === 'missWithAttack'
          ? 'ui.artifact.desc.reactionEffect.missEffect'
          : 'ui.artifact.desc.reactionEffect.targetEffect',
        { parts: parts.join(', ') }
      );
    }
    case 'moveTarget': {
      const parts: string[] = [];
      if (effect.move === 'prone') {
        parts.push(t('ui.artifact.desc.reactionMove.prone'));
      } else if (effect.move === 'pull' && reaction.hook.kind === 'enemyLeavesReach') {
        parts.push(t('ui.artifact.desc.reactionMove.pullToBearer'));
      } else {
        parts.push(
          t(`ui.artifact.desc.reactionMove.${effect.move}` as MessageKey, {
            feet: Math.round(effect.feet ?? 5),
          })
        );
      }
      if (effect.save) {
        parts.push(
          t('ui.artifact.desc.reactionSave', {
            ability: t(`ui.potion.desc.ability.${effect.save.ability}` as MessageKey),
            dc: effect.save.dc,
            half: '',
          })
        );
      }
      return t('ui.artifact.desc.reactionEffect.moveTarget', { parts: parts.join(', ') });
    }
    case 'rerollAttack': {
      const parts: string[] = [];
      if (effect.bonus) parts.push(t('ui.artifact.desc.reactionRerollBonus', { bonus: effect.bonus }));
      if (effect.advantage) parts.push(t('ui.artifact.desc.reactionRerollAdvantage'));
      return t('ui.artifact.desc.reactionEffect.rerollAttack', {
        details: parts.length ? t('ui.artifact.desc.reactionRerollDetails', { parts: parts.join(', ') }) : '',
      });
    }
    case 'addAttackBonus':
      return t('ui.artifact.desc.reactionEffect.addAttackBonus', { value: signedValue(effect.value) });
    case 'redirectAttack':
      return t('ui.artifact.desc.reactionEffect.redirectAttack', { radius: Math.round(effect.radiusFeet) });
    case 'heal':
      return t(
        reaction.hook.kind === 'allyDowned'
          ? 'ui.artifact.desc.reactionEffect.healAlly'
          : 'ui.artifact.desc.reactionEffect.heal',
        { amount: rawValueText(effect.amount) }
      );
    case 'restoreResource': {
      if (effect.resource === 'charges') return t('ui.artifact.desc.reactionEffect.restoreCharge');
      const useSlot = effect.use ? source.uses?.find((use) => use.id === effect.use) : undefined;
      if (useSlot?.name) {
        return t('ui.artifact.desc.reactionEffect.restoreUse', { use: useSlot.name });
      }
      return t('ui.artifact.desc.reactionEffect.restoreUseGeneric');
    }
    case 'rerollSave':
      return t('ui.artifact.desc.reactionEffect.rerollSave');
    case 'saveBonus':
      return t('ui.artifact.desc.reactionEffect.saveBonus', { value: signedValue(effect.value) });
    case 'savePenalty':
      return t('ui.artifact.desc.reactionEffect.savePenalty', { value: rawValueText(effect.value) });
    case 'saveSuccess':
      return t('ui.artifact.desc.reactionEffect.saveSuccess');
    case 'saveFailure':
      return t('ui.artifact.desc.reactionEffect.saveFailure');
    case 'interruptSpell':
      return t('ui.artifact.desc.reactionEffect.interruptSpell', { dc: effect.dc });
    case 'absorbSpell': {
      if (effect.tempHp !== undefined) {
        return t('ui.artifact.desc.reactionEffect.absorbTempHp', { amount: effect.tempHp });
      }
      if (effect.restore === 'charges') {
        return t('ui.artifact.desc.reactionEffect.absorbRestoreCharge');
      }
      const useSlot = effect.use ? source.uses?.find((use) => use.id === effect.use) : undefined;
      if (useSlot?.name) {
        return t('ui.artifact.desc.reactionEffect.absorbRestoreUse', { use: useSlot.name });
      }
      return t('ui.artifact.desc.reactionEffect.absorbRestoreUseGeneric');
    }
    case 'stopMovement':
      return effect.save
        ? t('ui.artifact.desc.reactionEffect.stopMovementWithSave', {
            ability: t(`ui.potion.desc.ability.${effect.save.ability}` as MessageKey),
            dc: effect.save.dc,
          })
        : t('ui.artifact.desc.reactionEffect.stopMovement');
    case 'burst': {
      const parts: string[] = [
        t('ui.artifact.desc.reactionDamage', {
          dice: localizeDice(effect.damage.dice),
          type: damageLabel(effect.damage.damageType).toLowerCase(),
        }),
        ...reactionStatusParts({ conditions: effect.conditions, duration: effect.duration }),
      ];
      if (effect.save) {
        parts.push(
          t('ui.artifact.desc.reactionSave', {
            ability: t(`ui.potion.desc.ability.${effect.save.ability}` as MessageKey),
            dc: effect.save.dc,
            half: effect.save.halfDamage === true ? t('ui.potion.desc.halfOnSave') : '',
          })
        );
      }
      return t('ui.artifact.desc.reactionEffect.burst', {
        radius: Math.round(effect.radiusFeet),
        parts: parts.join(', '),
      });
    }
    case 'summon':
      return t('ui.artifact.desc.reactionEffect.summon');
    case 'empowerNextAttack': {
      const parts: string[] = [];
      if (effect.damage) {
        parts.push(
          t('ui.artifact.desc.reactionDamage', {
            dice: localizeDice(effect.damage.dice),
            type: damageLabel(effect.damage.damageType).toLowerCase(),
          })
        );
      }
      if (effect.attackBonus !== undefined) {
        parts.push(t('ui.artifact.desc.reactionPowerAttackBonus', { value: signedValue(effect.attackBonus) }));
      }
      if (effect.advantage) parts.push(t('ui.artifact.desc.reactionPowerAdvantage'));
      return t('ui.artifact.desc.reactionEffect.empowerNextAttack', { parts: parts.join(', ') });
    }
    case 'stayAtOneHp':
      return t('ui.artifact.desc.reactionEffect.stayAtOneHp');
    case 'moveAlly':
      return t('ui.artifact.desc.reactionEffect.moveAlly');
  }
}

function reactionCostText(reaction: ItemHookReactionDef, source: ArtifactDescriptionSource): string | undefined {
  if (reaction.use) {
    const useSlot = source.uses?.find((use) => use.id === reaction.use);
    if (!useSlot) return undefined;
    const max = Math.max(1, Math.round(useSlot.max ?? 1));
    return `${max} ${t(`ui.potion.desc.use.${countForm(max)}` as MessageKey)} (${restLabel(useSlot.reset)})`;
  }
  const charges = Math.max(0, Math.round(reaction.chargeCost ?? 0));
  if (charges <= 0) return undefined;
  return `${charges} ${t(`ui.artifact.desc.charge.${countForm(charges)}` as MessageKey)}`;
}

function reactionLine(reaction: ItemHookReactionDef, source: ArtifactDescriptionSource): string {
  const hook = reaction.hook;
  let trigger: string;
  switch (hook.kind) {
    case 'allyHitByAttack':
      trigger = t('ui.artifact.desc.reactionHook.allyHitByAttack', { radius: Math.round(hook.radiusFeet) });
      break;
    case 'allyDamaged':
      trigger = t('ui.artifact.desc.reactionHook.allyDamaged', { radius: Math.round(hook.radiusFeet) });
      break;
    case 'damaged':
      trigger = t('ui.artifact.desc.reactionHook.damaged');
      break;
    case 'critReceived':
      trigger = t('ui.artifact.desc.reactionHook.critReceived');
      break;
    case 'hitWithAttack':
      trigger = t('ui.artifact.desc.reactionHook.hitWithAttack');
      break;
    case 'missWithAttack':
      trigger = t('ui.artifact.desc.reactionHook.missWithAttack');
      break;
    case 'missedByAttack':
      trigger = t('ui.artifact.desc.reactionHook.missedByAttack');
      break;
    case 'enemyFumbled':
      trigger = t('ui.artifact.desc.reactionHook.enemyFumbled');
      break;
    case 'critDealt':
      trigger = t('ui.artifact.desc.reactionHook.critDealt');
      break;
    case 'saveFailed': {
      const ability = hook.ability ? ` (${abilityName(hook.ability)})` : '';
      trigger = `${t('ui.artifact.desc.reactionHook.saveFailed')}${ability}`;
      break;
    }
    case 'allySaveFailed': {
      const ability = hook.ability ? ` (${abilityName(hook.ability)})` : '';
      trigger = `${t('ui.artifact.desc.reactionHook.allySaveFailed', { radius: Math.round(hook.radiusFeet) })}${ability}`;
      break;
    }
    case 'enemySavePassed': {
      const ability = hook.ability ? ` (${abilityName(hook.ability)})` : '';
      trigger = `${t('ui.artifact.desc.reactionHook.enemySavePassed', { radius: Math.round(hook.radiusFeet) })}${ability}`;
      break;
    }
    case 'enemySpellCast':
      trigger = t('ui.artifact.desc.reactionHook.enemySpellCast', {
        radius: Math.round(hook.radiusFeet),
      });
      break;
    case 'enemyLeavesReach':
      trigger = t('ui.artifact.desc.reactionHook.enemyLeavesReach');
      break;
    case 'enemyDied':
      trigger = t('ui.artifact.desc.reactionHook.enemyDied', { radius: Math.round(hook.radiusFeet) });
      break;
    case 'allyDowned':
      trigger = t('ui.artifact.desc.reactionHook.allyDowned', { radius: Math.round(hook.radiusFeet) });
      break;
    default:
      trigger = t('ui.artifact.desc.reactionHook.hitByAttack');
      break;
  }
  const effect = reactionEffects(reaction)
    .map((entry) => reactionEffectText(reaction, entry, source))
    .join('; ');
  const costText = reactionCostText(reaction, source);
  const cost = costText ? t('ui.artifact.desc.reactionCost', { cost: costText }) : '';
  return t('ui.artifact.desc.reaction', { name: reaction.name, trigger, effect, cost });
}

/** Части авто-блока описания кастомного предмета: шапка, модификаторы, действия и реакции. */
export function artifactGeneratedParts(
  item: ArtifactDescriptionSource,
  opts: { includeName?: boolean } = {}
): { header: string[]; body: string[] } {
  const name = item.name.trim() || t('ui.potion.unnamed');
  const header: string[] = [];
  if (opts.includeName !== false) header.push(name);
  header.push(
    t('ui.potion.desc.rarity', { rarity: t(`ui.inventory.rarity.${item.rarity}` as MessageKey).toLowerCase() })
  );
  header.push(t('ui.artifact.desc.slot', { slot: artifactSlotLabel(item.slot) }));
  if (item.charges && item.charges > 0) {
    header.push(t('ui.artifact.desc.charges', { n: item.charges, rest: restLabel(item.chargesReset) }));
  }
  const body: string[] = [];
  if (item.armor) body.push(...armorLines(item.armor));
  if (item.weapon) body.push(...weaponLines(item.weapon));
  body.push(...onHitLines(item));
  for (const effect of item.mechanics?.effects ?? []) {
    if (effect.light) body.push(lightLine(effect.light));
    for (const mod of effect.modifiers ?? []) body.push(artifactModifierLine(mod));
  }
  for (const action of item.activeActions ?? []) body.push(...activeActionLines(action, item));
  for (const reaction of item.mechanics?.reactions ?? []) {
    body.push(reactionLine(reaction, item));
  }
  for (const trigger of item.mechanics?.triggers ?? []) {
    body.push(triggerLine(trigger));
  }
  return { header, body };
}

/** Авто-блок описания кастомного предмета: шапка + пассивные модификаторы и активные действия. */
export function artifactGeneratedDescription(
  item: ArtifactDescriptionSource,
  opts: { includeName?: boolean } = {}
): string {
  const { header, body } = artifactGeneratedParts(item, opts);
  return [header.join('\n'), body.join('\n')].filter(Boolean).join('\n\n');
}
