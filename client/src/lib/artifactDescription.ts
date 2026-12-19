import type { ItemDef, ItemModifierDef, ItemSlot } from 'shared/domain';
import { getLocale, t, type MessageKey } from '../i18n';
import { abilityName, damageLabel, skillName } from '../i18n/domain';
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

function artifactModifierLine(mod: ItemModifierDef): string {
  const defense = defenseLine(mod);
  if (defense) return defense;
  const bonus = damageBonusLine(mod);
  if (bonus) return bonus;
  if (mod.target === 'save') return saveLine(mod);
  if (mod.target === 'attack') return attackLine(mod);
  if (mod.target === 'check') return checkLine(mod);
  return modeLine(targetLabel(mod.target), mod);
}

/** Части авто-блока описания кастомного предмета: шапка и модификаторы. */
export function artifactGeneratedParts(
  item: Pick<ItemDef, 'name' | 'rarity' | 'slot' | 'mechanics'>,
  opts: { includeName?: boolean } = {}
): { header: string[]; body: string[] } {
  const name = item.name.trim() || t('ui.potion.unnamed');
  const header: string[] = [];
  if (opts.includeName !== false) header.push(name);
  header.push(
    t('ui.potion.desc.rarity', { rarity: t(`ui.inventory.rarity.${item.rarity}` as MessageKey).toLowerCase() })
  );
  header.push(t('ui.artifact.desc.slot', { slot: artifactSlotLabel(item.slot) }));
  const body: string[] = [];
  for (const effect of item.mechanics?.effects ?? []) {
    for (const mod of effect.modifiers ?? []) body.push(artifactModifierLine(mod));
  }
  return { header, body };
}

/** Авто-блок описания кастомного предмета: шапка + пассивные модификаторы. */
export function artifactGeneratedDescription(
  item: Pick<ItemDef, 'name' | 'rarity' | 'slot' | 'mechanics'>,
  opts: { includeName?: boolean } = {}
): string {
  const { header, body } = artifactGeneratedParts(item, opts);
  return [header.join('\n'), body.join('\n')].filter(Boolean).join('\n\n');
}
