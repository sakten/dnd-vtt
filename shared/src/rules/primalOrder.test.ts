import { describe, expect, it } from 'vitest';
import type { FeatureChoice } from '../domain/feature';
import type { EffectInstance } from '../domain/effects';
import { checkRollParts } from './effects';
import { passiveFeatures } from './featureAutomation';
import {
  PRIMAL_ORDER_KEY,
  primalOrderAvailable,
  primalOrderCantripBonus,
  primalOrderOf,
} from './primalOrder';

const order = (list: string): FeatureChoice[] => [{ kind: 'featureOption', key: PRIMAL_ORDER_KEY, list }];
const druid = [{ className: 'druid', level: 1 }];

/** Эффекты пассивной черты в виде инстансов для `checkRollParts`. */
function effectsOf(choices: FeatureChoice[]): EffectInstance[] {
  const passive = passiveFeatures(druid, choices).find((f) => f.key === PRIMAL_ORDER_KEY);
  if (!passive) return [];
  return passive.effects.map((def) => ({
    id: 'e',
    name: def.name,
    duration: def.duration,
    modifiers: def.modifiers.map((m, i) => ({ ...m, id: `m${i}` })),
  })) as EffectInstance[];
}

describe('Природный орден друида', () => {
  it('выбор читается и доступен только друиду', () => {
    expect(primalOrderOf(order('magician'))).toBe('magician');
    expect(primalOrderOf(order('warden'))).toBe('warden');
    expect(primalOrderOf(order('unknown'))).toBeUndefined();
    expect(primalOrderAvailable(druid)).toBe(true);
    expect(primalOrderAvailable([{ className: 'wizard', level: 1 }])).toBe(false);
  });

  it('Маг: +1 заговор друида', () => {
    expect(primalOrderCantripBonus(order('magician'), 'druid')).toBe(1);
    expect(primalOrderCantripBonus(order('warden'), 'druid')).toBe(0);
    expect(primalOrderCantripBonus(order('magician'), 'wizard')).toBe(0);
    expect(primalOrderCantripBonus([], 'druid')).toBe(0);
  });

  it('Маг: бонус Мудрости (минимум +1) к Аркане и Природе', () => {
    const passive = passiveFeatures(druid, order('magician')).find((f) => f.key === PRIMAL_ORDER_KEY);
    expect(passive?.effects[0]?.modifiers).toEqual([
      { target: 'check', mode: 'add', value: 'wis', min: 1, filter: { skill: 'arcana' } },
      { target: 'check', mode: 'add', value: 'wis', min: 1, filter: { skill: 'nature' } },
    ]);
    const effects = effectsOf(order('magician'));
    const wise = { str: 10, dex: 10, con: 10, int: 10, wis: 16, cha: 10 };
    expect(checkRollParts(effects, { ability: 'int', skill: 'arcana' }, wise).flat).toBe(3);
    expect(checkRollParts(effects, { ability: 'int', skill: 'nature' }, wise).flat).toBe(3);
    expect(checkRollParts(effects, { ability: 'dex', skill: 'stealth' }, wise).flat).toBe(0);
    // Низкая Мудрость: минимум +1.
    expect(checkRollParts(effects, { ability: 'int', skill: 'arcana' }, { ...wise, wis: 8 }).flat).toBe(1);
  });

  it('Хранитель и чужой класс не дают эффектов', () => {
    expect(passiveFeatures(druid, order('warden')).some((f) => f.key === PRIMAL_ORDER_KEY)).toBe(false);
    expect(passiveFeatures([{ className: 'wizard', level: 1 }], order('magician')).some((f) => f.key === PRIMAL_ORDER_KEY)).toBe(false);
    expect(passiveFeatures(druid).some((f) => f.key === PRIMAL_ORDER_KEY)).toBe(false);
  });
});
