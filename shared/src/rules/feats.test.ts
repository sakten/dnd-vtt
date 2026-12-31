import { describe, expect, it } from 'vitest';
import { FEATS, FLEX_CASTER_KEY, SHADOWMOOR_HEXER_KEY, featByKey, featChoiceEffects, featMechanicsImplemented, featSpellGrants, featsByCategory, flexEffectiveLevel, hasFlexCaster, hasShadowmoorHexer, spellHasFlexUpcast } from './feats';
import { automationDamageTypes, damageTypeHooksFor } from './damageHooks';
import { casterStats } from './spellCast';
import type { AutomationDef } from '../domain/automation';

describe('каталог фитов PHB24 (feats.json)', () => {
  it('Magic Initiate: три списка и выбор способности', () => {
    const feat = featByKey('XPHB:magicInitiate');
    expect(feat?.category).toBe('origin');
    expect(feat?.repeatable).toBe(true);
    expect(feat?.abilityChoose).toEqual(['int', 'wis', 'cha']);
    expect(feat?.spellLists?.map((l) => l.className)).toEqual(['cleric', 'druid', 'wizard']);
  });

  it('категории: origin 11, general и fightingStyle непустые', () => {
    expect(featsByCategory('origin')).toHaveLength(11);
    expect(featsByCategory('general').length).toBeGreaterThan(30);
    expect(featsByCategory('fightingStyle').length).toBeGreaterThan(8);
    expect(FEATS.every((f) => f.description)).toBe(true);
  });

  it('метка механик: Tough/Alert/Magic Initiate/Heavy Armor Master реализованы, Actor — нет', () => {
    expect(featMechanicsImplemented('XPHB:tough')).toBe(true);
    expect(featMechanicsImplemented('XPHB:alert')).toBe(true);
    expect(featMechanicsImplemented('XPHB:magicInitiate')).toBe(true);
    expect(featMechanicsImplemented('XPHB:heavyArmorMaster')).toBe(true);
    expect(featMechanicsImplemented('XPHB:actor')).toBe(false);
  });

  it('Flex Caster: general 4 уровня, Upcast/Downcast', () => {
    const feat = featByKey(FLEX_CASTER_KEY);
    expect(feat).toMatchObject({ category: 'general', levelReq: 4, prereq: 'Level 4+, Spellcasting feature' });
    expect(featMechanicsImplemented(FLEX_CASTER_KEY)).toBe(true);
    const flex = [{ kind: 'feat', key: FLEX_CASTER_KEY }] as const;
    const tough = [{ kind: 'feat', key: 'XPHB:tough' }] as const;
    expect(hasFlexCaster(flex)).toBe(true);
    expect(hasFlexCaster(tough)).toBe(false);
    expect(spellHasFlexUpcast(flex, { upcast: { above: 1, dice: '1d6' } })).toBe(true);
    expect(spellHasFlexUpcast(flex, {})).toBe(false);
    expect(spellHasFlexUpcast(tough, { upcast: { above: 1, dice: '1d6' } })).toBe(false);
    expect(flexEffectiveLevel(flex, 3, 3, 'upcast')).toBe(4);
    expect(flexEffectiveLevel(flex, 3, 9, 'upcast')).toBe(9);
    expect(flexEffectiveLevel(flex, 3, 5, 'downcast')).toBe(3);
    expect(flexEffectiveLevel(flex, 3, 5)).toBe(5);
    expect(flexEffectiveLevel(tough, 3, 5, 'upcast')).toBe(5);
  });

  it('Shadowmoor Hexer: origin, Hex всегда подготовлен и магия проклятия', () => {
    const feat = featByKey(SHADOWMOOR_HEXER_KEY);
    expect(feat).toMatchObject({ category: 'origin' });
    expect(feat?.prereq).toBeUndefined();
    expect(featMechanicsImplemented(SHADOWMOOR_HEXER_KEY)).toBe(true);
    expect(hasShadowmoorHexer([{ kind: 'feat', key: SHADOWMOOR_HEXER_KEY }])).toBe(true);
    expect(hasShadowmoorHexer([{ kind: 'feat', key: 'XPHB:tough' }])).toBe(false);
    expect(
      featSpellGrants([{ kind: 'feat', key: SHADOWMOOR_HEXER_KEY }])
    ).toEqual([{ key: 'XPHB:Hex', className: `feat:${SHADOWMOOR_HEXER_KEY}`, level: 1 }]);
    const effect = featChoiceEffects([{ kind: 'feat', key: SHADOWMOOR_HEXER_KEY }], [])[0]?.effects[0];
    expect(effect?.triggers?.[0]).toMatchObject({
      on: 'hitByAttack',
      damage: {
        to: 'source',
        damageType: 'psychic',
        proficiency: true,
        oncePerTurn: true,
        requiresMark: 'XPHB:Hex',
      },
    });
  });

  it('Spellfire Adept: FRHoF, Searing и типизированный хук излучением', () => {
    const feat = featByKey('FRHoF:spellfireAdept');
    expect(feat).toMatchObject({ category: 'general', levelReq: 4 });
    expect(feat?.description).toContain('Fueled Spellfire');
    expect(featMechanicsImplemented('FRHoF:spellfireAdept')).toBe(true);
    const effects = featChoiceEffects([{ kind: 'feat', key: 'FRHoF:spellfireAdept' }], []);
    expect(effects[0]?.effects[0]?.ignoreResistances).toEqual(['radiant']);

    const def: AutomationDef = {
      key: 'XPHB:Sacred Flame',
      name: 'Sacred Flame',
      resolution: 'save',
      damage: { dice: '1d8', types: ['radiant'] },
    };
    expect(automationDamageTypes(def)).toContain('radiant');
    expect(
      damageTypeHooksFor([{ kind: 'feat', key: 'FRHoF:spellfireAdept' }], ['radiant']).map((h) => h.key)
    ).toEqual(['FRHoF:spellfireAdept']);
  });
});

describe('механики фитов из выборов', () => {
  it('Tough: +2 HP за каждый уровень персонажа', () => {
    const effects = featChoiceEffects([{ kind: 'feat', key: 'XPHB:tough' }], [
      { className: 'fighter', level: 4 },
      { className: 'cleric', level: 2 },
    ]);
    expect(effects).toHaveLength(1);
    expect(effects[0]!.effects[0]!.modifiers[0]).toMatchObject({ target: 'maxHp', mode: 'add', value: 12 });
  });

  it('Alert: +бонус владения к инициативе', () => {
    const effects = featChoiceEffects([{ kind: 'feat', key: 'XPHB:alert' }], [{ className: 'monk', level: 5 }]);
    expect(effects[0]!.effects[0]!.modifiers[0]).toMatchObject({ target: 'initiative', mode: 'add', value: 3 });
  });

  it('Heavy Armor Master: B/P/S от попадания в тяжёлом доспехе снижаются на бонус владения', () => {
    const effects = featChoiceEffects([{ kind: 'feat', key: 'XPHB:heavyArmorMaster' }], [
      { className: 'fighter', level: 5 },
    ]);
    expect(effects[0]?.effects[0]?.triggers?.[0]).toEqual({
      on: 'damaged',
      reduce: {
        dice: '3',
        types: [
          'bludgeoning',
          'piercing',
          'slashing',
          'magicalBludgeoning',
          'magicalPiercing',
          'magicalSlashing',
        ],
        attackOnly: true,
        requiresArmor: 'heavy',
      },
    });
  });

  it('не-фиты и неизвестные ключи игнорируются', () => {
    expect(
      featChoiceEffects(
        [
          { kind: 'metamagic', key: 'XPHB:tough' },
          { kind: 'feat', key: 'XPHB:unknownFeat' },
        ],
        [{ className: 'fighter', level: 1 }]
      )
    ).toEqual([]);
  });
});

describe('заклинания фитов', () => {
  it('featSpellGrants: заговоры и заклинание 1 круга — псевдокласс фита', () => {
    const grants = featSpellGrants([
      {
        kind: 'feat',
        key: 'XPHB:magicInitiate',
        list: 'wizard',
        ability: 'int',
        spells: ['XPHB:Fire Bolt'],
        spell: 'XPHB:Shield',
      },
    ]);
    expect(grants).toEqual([
      { key: 'XPHB:Fire Bolt', className: 'feat:XPHB:magicInitiate', level: 0 },
      { key: 'XPHB:Shield', className: 'feat:XPHB:magicInitiate', level: 1 },
    ]);
  });

  it('casterStats фита использует выбранную способность', () => {
    const sheet = {
      abilities: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 },
      proficiencyBonus: '2',
      classes: [],
      choices: [{ kind: 'feat', key: 'XPHB:magicInitiate', list: 'wizard', ability: 'cha' }],
    } as unknown as Parameters<typeof casterStats>[0];
    const stats = casterStats(sheet, 'feat:XPHB:magicInitiate');
    expect(stats).toMatchObject({ ability: 'cha', mod: 0, dc: 10 });
  });
});
