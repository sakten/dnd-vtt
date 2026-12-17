import type {
  AbilityKey,
  GrantedAction,
  ItemDef,
  ItemModifierDef,
  ItemUseEffectDef,
  ModifierTarget,
} from 'shared/domain';
import { getLocale, t, type MessageKey } from '../i18n';
import { abilityName, conditionLabel } from '../i18n/domain';
import { spellDisplayName } from '../i18n/names';
import { potionDurationRounds } from './potionConstructor';

const DEFAULT_DURATION_ROUNDS = 600;

type CountForm = 'one' | 'few' | 'many';

/** Категория множественного числа текущего языка → форма i18n-ключа. */
function countForm(n: number): CountForm {
  const category = new Intl.PluralRules(getLocale()).select(n);
  if (category === 'one') return 'one';
  if (category === 'few') return 'few';
  return 'many';
}

function countUnit(n: number, unit: 'round' | 'minute' | 'hour'): string {
  return `${n} ${t(`ui.potion.desc.unit.${unit}.${countForm(n)}` as MessageKey)}`;
}

/** Длительность зелья (раунды) → «1 час», «1 час 30 минут», «5 раундов». */
export function formatPotionDuration(rounds: number): string {
  const value = Math.max(1, Math.round(rounds));
  if (value % 10 === 0) {
    const totalMinutes = value / 10;
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    const parts: string[] = [];
    if (hours) parts.push(countUnit(hours, 'hour'));
    if (mins) parts.push(countUnit(mins, 'minute'));
    if (parts.length) return parts.join(' ');
  }
  return countUnit(value, 'round');
}

function localizeDice(formula: string): string {
  if (getLocale() !== 'ru') return formula;
  return formula.replace(/(\d*)d(\d+)/gi, (_match, count: string, die: string) => `${count}к${die}`);
}

function costLabel(cost: string): string {
  const key = `ui.potion.cost.${cost}` as MessageKey;
  const label = t(key);
  return label === key ? cost : label.toLowerCase();
}

function targetLabel(target: ModifierTarget): string {
  if (target === 'ac') return t('ui.potion.desc.ac');
  return t(`ui.potion.modTarget.${target}` as MessageKey);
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

function modifierLine(mod: ItemModifierDef): string {
  if (mod.target === 'damage' && (mod.mode === 'resistance' || mod.mode === 'immunity' || mod.mode === 'vulnerability')) {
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
  const target = targetLabel(mod.target);
  if (mod.mode === 'advantage') return t('ui.potion.desc.modAdv', { target });
  if (mod.mode === 'disadvantage') return t('ui.potion.desc.modDisadv', { target });
  if (mod.mode === 'multiply') return t('ui.potion.desc.modMultiply', { target, value: rawValueText(mod.value) });
  if (mod.mode === 'set') return t('ui.potion.desc.modSet', { target, value: rawValueText(mod.value) });
  const value = signedValue(mod.value);
  if (mod.target === 'extraActions' || mod.target === 'extraBonusActions') {
    const abs = numericAbs(mod.value);
    const form = abs === undefined ? 'many' : countForm(abs);
    const key = mod.target === 'extraActions' ? 'ui.potion.desc.extraAction' : 'ui.potion.desc.extraBonusAction';
    return t(`${key}.${form}` as MessageKey, { value });
  }
  if (mod.target === 'speed' || mod.target === 'reach') {
    return t('ui.potion.desc.modAddFeet', { target, value });
  }
  return t('ui.potion.desc.modAdd', { target, value });
}

function potionConditionLabel(key: string): string {
  if (key === 'invisible') return t('ui.potion.desc.condition.invisible');
  return conditionLabel(key);
}

function joinOr(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} ${t('ui.potion.desc.or')} ${items[items.length - 1]}`;
}

function breakAfter(effect: ItemUseEffectDef): string[] {
  const triggers = effect.triggers ?? [];
  const entries: Array<[string, MessageKey]> = [
    ['ownAttackRoll', 'ui.potion.desc.break.attack'],
    ['ownSpellCast', 'ui.potion.desc.break.spell'],
    ['ownDamageDealt', 'ui.potion.desc.break.damage'],
  ];
  const out: string[] = [];
  for (const [on, key] of entries) {
    if (triggers.some((trigger) => trigger.on === on && trigger.endEffect === true)) out.push(t(key));
  }
  return out;
}

function actionCostLabel(cost: GrantedAction['cost']): string {
  const key = `ui.potion.cost.${cost}` as MessageKey;
  const label = t(key);
  return label === key ? cost : label.toLowerCase();
}

function actionLines(action: GrantedAction, effect: ItemUseEffectDef): string[] {
  const lines: string[] = [];
  const cost = actionCostLabel(action.cost);
  const charges = effect.charges?.count;
  if (typeof charges === 'number' && charges > 0) {
    const uses = `${charges} ${t(`ui.potion.desc.use.${countForm(charges)}` as MessageKey)}`;
    lines.push(t('ui.potion.desc.actionTitle', { name: action.name, cost, uses }));
  } else {
    lines.push(t('ui.potion.desc.actionTitleSingle', { name: action.name, cost }));
  }
  const def = action.def;
  const range = def?.targeting?.kind === 'creature' ? def.targeting.range : undefined;
  const saveAbility = def?.save?.ability;
  const dc = effect.fixedDc;
  if (typeof range === 'number' && saveAbility && typeof dc === 'number') {
    lines.push(
      t('ui.potion.desc.actionSave', {
        range: Math.round(range),
        ability: t(`ui.potion.desc.ability.${saveAbility}` as MessageKey),
        dc,
        half: def?.save?.half === true ? t('ui.potion.desc.halfOnSave') : '',
      })
    );
  } else if (typeof range === 'number') {
    lines.push(t('ui.potion.desc.actionRange', { range: Math.round(range) }));
  } else if (saveAbility && typeof dc === 'number') {
    lines.push(
      t('ui.potion.desc.actionSaveOnly', {
        ability: t(`ui.potion.desc.ability.${saveAbility}` as MessageKey),
        dc,
        half: def?.save?.half === true ? t('ui.potion.desc.halfOnSave') : '',
      })
    );
  }
  const dice = def?.damage?.dice;
  if (dice) {
    const types = (def?.damage?.types ?? []).map((type) => t(`ui.potion.desc.damageType.${type}` as MessageKey));
    if (types.length) {
      lines.push(t('ui.potion.desc.actionDamage', { dice: localizeDice(dice), damageType: types.join(', ') }));
    }
  }
  return lines;
}

function effectLines(effect: ItemUseEffectDef): string[] {
  const lines: string[] = [];
  const breaks = breakAfter(effect);
  if (effect.conditions?.length) {
    const conditions = effect.conditions.map(potionConditionLabel).join(', ');
    let line = t('ui.potion.desc.givesCondition', { conditions });
    if (breaks.length) line += ` ${t('ui.potion.desc.endsAfter', { list: joinOr(breaks) })}`;
    lines.push(line);
  } else if (breaks.length) {
    lines.push(t('ui.potion.desc.endsAfter', { list: joinOr(breaks) }));
  }
  if (effect.abilitySet) {
    for (const [ability, value] of Object.entries(effect.abilitySet)) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        lines.push(
          t('ui.potion.desc.abilitySet', {
            ability: abilityName(ability as AbilityKey),
            value: Math.round(value),
          })
        );
      }
    }
  }
  if (typeof effect.tempHp === 'number' && effect.tempHp > 0) {
    const amount = Math.round(effect.tempHp);
    lines.push(t(`ui.potion.desc.tempHp.${countForm(amount)}` as MessageKey, { n: amount }));
  }
  for (const mod of effect.modifiers ?? []) lines.push(modifierLine(mod));
  for (const action of effect.actions ?? []) lines.push(...actionLines(action, effect));
  return lines;
}

function spellLine(spellKey: string, stripOnEnd?: boolean): string {
  const fallback = spellKey.split(':').pop() ?? spellKey;
  const name = spellDisplayName({ key: spellKey, name: fallback });
  return t('ui.potion.desc.spell', { spell: name }) + (stripOnEnd ? t('ui.potion.desc.spellStripOnEnd') : '');
}

/** Части авто-блока: шапка (название/редкость/длительность/стоимость) и тело эффектов. */
export function potionGeneratedParts(
  item: Pick<ItemDef, 'name' | 'rarity' | 'use'>,
  opts: { includeName?: boolean } = {}
): { header: string[]; body: string[] } {
  const use = item.use;
  const name = item.name.trim() || t('ui.potion.unnamed');
  const duration = formatPotionDuration(potionDurationRounds(use) ?? DEFAULT_DURATION_ROUNDS);
  const header: string[] = [];
  if (opts.includeName !== false) header.push(name);
  header.push(
    t('ui.potion.desc.rarity', { rarity: t(`ui.inventory.rarity.${item.rarity}` as MessageKey).toLowerCase() }),
    t('ui.potion.desc.duration', { duration }),
    t('ui.potion.desc.cost', { cost: use ? costLabel(use.cost) : '' })
  );
  const body: string[] = [];
  if (use?.heal?.trim()) body.push(t('ui.potion.desc.heal', { dice: localizeDice(use.heal.trim()) }));
  const effects = [...(use?.effect ? [use.effect] : []), ...(use?.effects ?? [])];
  for (const effect of effects) body.push(...effectLines(effect));
  const spellEffects = [...(use?.spellEffect ? [use.spellEffect] : []), ...(use?.spellEffects ?? [])];
  for (const spell of spellEffects) body.push(spellLine(spell.spellKey, spell.stripOnEnd === true));
  return { header, body };
}

/** Авто-блок описания кастомного зелья: шапка + лечение + эффекты + заклинания. */
export function potionGeneratedDescription(
  item: Pick<ItemDef, 'name' | 'rarity' | 'use'>,
  opts: { includeName?: boolean } = {}
): string {
  const { header, body } = potionGeneratedParts(item, opts);
  return [header.join('\n'), body.join('\n')].filter(Boolean).join('\n\n');
}
