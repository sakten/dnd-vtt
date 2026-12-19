import { describe, expect, it } from 'vitest';
import type { EffectInstance, ItemDef } from '../domain';
import {
  attackRollParts,
  checkRollParts,
  damageRollParts,
  effectDefenses,
  modifiedValue,
  saveRollParts,
} from './effects';
import { equippedItemEffects } from './items';
import { applyRest, autoResourceDefs, emptyResources, syncResources } from './resources';

const ARTIFACT: ItemDef = {
  key: 'CUSTOM:Test Ring',
  name: 'Test Ring',
  source: 'CUSTOM',
  rarity: 'rare',
  slot: 'ring',
  description: '',
  mechanics: {
    effects: [
      {
        modifiers: [
          { target: 'ac', mode: 'add', value: 2 },
          { target: 'save', mode: 'add', value: 3, filter: { ability: 'dex' } },
          { target: 'save', mode: 'advantage' },
          { target: 'attack', mode: 'add', value: 1, filter: { weapon: true, attackType: 'ranged' } },
          { target: 'attack', mode: 'advantage', filter: { weapon: false, attackType: 'melee' } },
          { target: 'check', mode: 'add', value: 2, filter: { skill: 'stealth' } },
          { target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } },
        ],
      },
    ],
  },
};

function customEffect(): EffectInstance {
  const spec = equippedItemEffects([{ id: 'ring', key: ARTIFACT.key, equipped: true }], [ARTIFACT])[0]!;
  return {
    id: 'custom-effect',
    name: spec.effectDef.name,
    duration: { type: 'permanent' },
    modifiers: spec.effectDef.modifiers.map((mod, index) => ({ ...mod, id: `m${index}` })),
  } as EffectInstance;
}

describe('кастомные предметы: пассивные модификаторы', () => {
  it('надевание применяет модификаторы только к надетому предмету из customItems', () => {
    expect(equippedItemEffects([{ id: 'ring', key: ARTIFACT.key, equipped: true }], [ARTIFACT])).toHaveLength(1);
    expect(equippedItemEffects([{ id: 'ring', key: ARTIFACT.key }], [ARTIFACT])).toEqual([]);
    expect(equippedItemEffects([{ id: 'ring', key: ARTIFACT.key, equipped: true }])).toEqual([]);
  });

  it('AC, спасброски по характеристике/все, атаки оружием/заклинаниями и ближние/дальние', () => {
    expect(modifiedValue(15, [customEffect()], 'ac')).toBe(17);
    expect(saveRollParts([customEffect()], 'dex')).toMatchObject({ flat: 3, mode: 'a' });
    expect(saveRollParts([customEffect()], 'con')).toMatchObject({ flat: 0, mode: 'a' });

    const meleeWeapon = attackRollParts([customEffect()], [], {
      rangeType: 'melee',
      attackType: 'melee',
      weapon: true,
    });
    const rangedWeapon = attackRollParts([customEffect()], [], {
      rangeType: 'ranged',
      attackType: 'ranged',
      weapon: true,
    });
    const meleeSpell = attackRollParts([customEffect()], [], {
      rangeType: 'melee',
      attackType: 'melee',
      weapon: false,
    });
    const rangedSpell = attackRollParts([customEffect()], [], {
      rangeType: 'ranged',
      attackType: 'ranged',
      weapon: false,
    });
    expect(meleeWeapon.flat).toBe(0);
    expect(rangedWeapon.flat).toBe(1);
    expect(meleeSpell.mode).toBe('a');
    expect(rangedSpell.mode).toBeUndefined();
  });

  it('проверки по навыку и защита от урона', () => {
    expect(checkRollParts([customEffect()], { ability: 'dex', skill: 'stealth' }).flat).toBe(2);
    expect(checkRollParts([customEffect()], { ability: 'dex', skill: 'acrobatics' }).flat).toBe(0);
    expect(effectDefenses([customEffect()], { damageType: 'fire' })).toContainEqual(
      expect.objectContaining({ type: 'resistance', damageType: 'fire' })
    );
  });

  it('дополнительный урон: тип урона и фильтр spells / non-spell attacks', () => {
    const item: ItemDef = {
      ...ARTIFACT,
      key: 'CUSTOM:Test Strike',
      mechanics: {
        effects: [
          {
            modifiers: [
              { target: 'damage', mode: 'add', value: '1d6fire', filter: { weapon: false } },
              { target: 'damage', mode: 'add', value: '2slashing', filter: { weapon: true } },
            ],
          },
        ],
      },
    };
    const spec = equippedItemEffects([{ id: 'r', key: item.key, equipped: true }], [item])[0]!;
    const instance = {
      id: 'dmg-effect',
      name: spec.effectDef.name,
      duration: { type: 'permanent' },
      modifiers: spec.effectDef.modifiers.map((mod, index) => ({ ...mod, id: `d${index}` })),
    } as EffectInstance;
    expect(damageRollParts([instance], { weapon: false }).dice).toEqual(['1d6fire']);
    expect(damageRollParts([instance], { weapon: true }).dice).toEqual(['2slashing']);
    expect(damageRollParts([instance], {}).dice).toEqual([]);
  });

  it('кастомный активный предмет: заряды и свои использования — авто-ресурсы со сбросом short/long', () => {
    const mods = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
    const item: ItemDef = {
      ...ARTIFACT,
      key: 'CUSTOM:Test Wand',
      name: 'Test Wand',
      mechanics: {},
      charges: 3,
      chargesReset: 'short',
      uses: [{ id: 'nova', name: 'Nova', max: 2, reset: 'long' }],
    };
    const inventory = [{ id: 'w', key: item.key, equipped: true }];
    const defs = autoResourceDefs([], mods, undefined, undefined, inventory, [item]);
    expect(defs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'item:w', name: 'Test Wand', reset: 'short', max: 3 }),
        expect.objectContaining({ key: 'item:w:use:nova', reset: 'long', max: 2 }),
      ])
    );
    expect(autoResourceDefs([], mods, undefined, undefined, inventory)).toEqual([]);
    const full = syncResources(emptyResources(), [], mods, 'full', undefined, undefined, inventory, [item]);
    expect(full.resources.find((r) => r.key === 'item:w')).toMatchObject({ current: 3, max: 3, reset: 'short' });
    expect(full.resources.find((r) => r.key === 'item:w:use:nova')).toMatchObject({ current: 2, max: 2, reset: 'long' });
    const spent = {
      ...full,
      resources: full.resources.map((r) =>
        r.key === 'item:w' || r.key === 'item:w:use:nova' ? { ...r, current: 0 } : r
      ),
    };
    const short = applyRest(spent, 'short');
    expect(short.resources.find((r) => r.key === 'item:w')?.current).toBe(3);
    expect(short.resources.find((r) => r.key === 'item:w:use:nova')?.current).toBe(0);
    const long = applyRest(spent, 'long');
    expect(long.resources.find((r) => r.key === 'item:w:use:nova')?.current).toBe(2);
  });
});
