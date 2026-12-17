import { describe, expect, it } from 'vitest';
import { DEFAULT_ABILITIES, type AbilityKey } from '../domain/core';
import type { AttackEntry, EffectInstance } from '../domain';
import type { InventoryItem, ItemSlot } from '../domain/items';
import { normalizeInventory, normalizeSheet } from '../normalize';
import { hasFreeHand } from './hands';
import {
  effectiveAbilities,
  equippedItemEffects,
  equippedSlotCounts,
  itemByKey,
  itemSlotCapacity,
  itemUseEffectDef,
  ITEMS,
  POTION_SPELL_EFFECTS,
} from './items';
import spellsData from '../spellsData';
import { automationForSpell } from './automation';
import { applyRest, autoResourceDefs, emptyResources, syncResources } from './resources';
import { tokenSenses } from './vision';

const mods = (abilities: Record<AbilityKey, number> = DEFAULT_ABILITIES) => ({
  str: Math.floor((abilities.str - 10) / 2),
  dex: Math.floor((abilities.dex - 10) / 2),
  con: Math.floor((abilities.con - 10) / 2),
  int: Math.floor((abilities.int - 10) / 2),
  wis: Math.floor((abilities.wis - 10) / 2),
  cha: Math.floor((abilities.cha - 10) / 2),
});

const weapon = (id: string, weaponKey: string): AttackEntry => ({
  id,
  name: id,
  hit: 'd20+5',
  damage: '1d8+3',
  damageType: 'slashing',
  rangeType: 'melee',
  rangeNormal: 5,
  rangeLong: 0,
  weaponKey,
});

describe('каталог предметов', () => {
  it('55 предметов: 25 магических + 28 зелий + 2 гранаты, уникальные ключи и механика', () => {
    expect(ITEMS).toHaveLength(55);
    expect(new Set(ITEMS.map((item) => item.key)).size).toBe(55);
    const slots: ItemSlot[] = ['head', 'eyes', 'neck', 'cloak', 'hands', 'feet', 'belt', 'ring', 'held', 'trinket'];
    const potions = ITEMS.filter((item) => item.consumable === 'potion');
    expect(potions).toHaveLength(28);
    expect(potions.filter((item) => item.use?.heal)).toHaveLength(4);
    expect(
      potions.filter((item) => item.use?.effect?.modifiers?.some((m) => m.mode === 'resistance' && m.filter?.damageType))
    ).toHaveLength(10);
    const grenades = ITEMS.filter((item) => item.consumable === 'grenade');
    expect(grenades).toHaveLength(2);
    expect(grenades.every((item) => item.rarity === 'uncommon' && item.use?.cost === 'action' && item.use?.throw)).toBe(true);
    expect(itemByKey('XDMG:Fragmentation Grenade')?.use?.throw).toMatchObject({
      rangeFeet: 60,
      area: { shape: 'sphere', size: 20 },
      save: { ability: 'dex', dc: 15, half: true },
      damage: { dice: '5d6', types: ['piercing'] },
    });
    expect(itemByKey('XDMG:Smoke Grenade')?.use?.throw?.zone).toEqual({
      durationRounds: 10,
      flags: { obscured: 'heavy' },
      name: 'Smoke Grenade',
    });
    for (const item of ITEMS) {
      expect(item.key).toMatch(/^XDMG:/);
      expect(item.name).toBeTruthy();
      expect(item.description).toBeTruthy();
      if (item.consumable) {
        expect(item.slot).toBeUndefined();
        if (item.consumable === 'grenade') {
          expect(item.use?.throw?.rangeFeet).toBe(60);
          expect(item.use?.throw?.area).toEqual({ shape: 'sphere', size: 20 });
          continue;
        }
        expect(item.use?.cost).toBe('bonus');
        expect(item.use?.heal || item.use?.effect || item.use?.spellEffect).toBeTruthy();
        continue;
      }
      expect(slots).toContain(item.slot);
      const mechanics = item.mechanics;
      const hasEffect =
        (mechanics.modifiers?.length ?? 0) > 0 ||
        (mechanics.senses?.length ?? 0) > 0 ||
        (mechanics.senseBonus?.length ?? 0) > 0 ||
        Object.keys(mechanics.abilitySet ?? {}).length > 0 ||
        (mechanics.conditionImmunities?.length ?? 0) > 0 ||
        (item.activeActions?.length ?? 0) > 0;
      expect(hasEffect, item.key).toBe(true);
    }
    expect(itemByKey('XDMG:Cloak of Protection')?.slot).toBe('cloak');
    expect(itemByKey('XDMG:Potion of Healing')?.use?.heal).toBe('2d4 + 2');
    expect(itemUseEffectDef(itemByKey('XDMG:Potion of Fire Resistance')!)).toMatchObject({
      duration: { type: 'rounds', rounds: 600 },
      modifiers: [{ target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } }],
    });
    expect(itemUseEffectDef(itemByKey('XDMG:Potion of Hill Giant Strength')!)).toMatchObject({
      duration: { type: 'rounds', rounds: 600 },
      abilitySet: { str: 21 },
    });
    expect(itemUseEffectDef(itemByKey('XDMG:Potion of Heroism')!)).toMatchObject({
      duration: { type: 'rounds', rounds: 600 },
      tempHp: 10,
      modifiers: [
        { target: 'attack', mode: 'add', value: '1d4' },
        { target: 'save', mode: 'add', value: '1d4' },
      ],
    });
    expect(itemUseEffectDef(itemByKey('XDMG:Potion of Invisibility')!)).toMatchObject({
      duration: { type: 'rounds', rounds: 600 },
      conditions: ['invisible'],
      triggers: [
        { on: 'ownAttackRoll', endEffect: true },
        { on: 'ownSpellCast', endEffect: true },
        { on: 'ownDamageDealt', endEffect: true },
      ],
    });
    expect(itemUseEffectDef(itemByKey('XDMG:Potion of Invulnerability')!)).toMatchObject({
      duration: { type: 'rounds', rounds: 10 },
      modifiers: [{ target: 'damage', mode: 'resistance' }],
    });
    expect(itemUseEffectDef(itemByKey('XDMG:Potion of Pugilism')!)).toMatchObject({
      duration: { type: 'rounds', rounds: 100 },
      modifiers: [{ target: 'damage', mode: 'add', value: '1d6force', filter: { unarmed: true } }],
    });
    expect(itemUseEffectDef(itemByKey('XDMG:Potion of Fire Breath')!)).toMatchObject({
      duration: { type: 'rounds', rounds: 600 },
      charges: { count: 3 },
      fixedDc: 13,
      actions: [{ id: 'breath', cost: 'bonus' }],
    });
    expect(itemByKey('XDMG:Potion of Speed')?.use?.spellEffect).toEqual({
      spellKey: 'XPHB:Haste',
      durationRounds: 10,
      stripOnEnd: true,
    });
    expect(itemByKey('XDMG:Potion of Flying')?.use?.spellEffect).toEqual({
      spellKey: 'XPHB:Fly',
      durationRounds: 600,
    });
    expect(itemByKey('XDMG:Potion of Greater Invisibility')?.use?.spellEffect).toEqual({
      spellKey: 'XPHB:Greater Invisibility',
      durationRounds: 600,
    });
    expect(itemByKey('missing')).toBeUndefined();
  });

  it('allowlist зелий: все заклинания есть в каталоге и дают эффект автоматизации', () => {
    for (const option of POTION_SPELL_EFFECTS) {
      const spell = spellsData.spells.find((entry) => entry.key === option.key);
      expect(spell, option.key).toBeTruthy();
      expect(automationForSpell(spell!).effects?.[0], option.key).toBeTruthy();
    }
  });

  it('вместимость слотов: два кольца, остальные по одному', () => {
    expect(itemSlotCapacity('ring')).toBe(2);
    expect(itemSlotCapacity('cloak')).toBe(1);
  });
});

describe('нормализация инвентаря', () => {
  it('оставляет известные ключи, чистит неизвестные и дубли id', () => {
    const inventory = normalizeInventory([
      { id: 'i1', key: 'XDMG:Cloak of Protection', equipped: true },
      { id: 'i1', key: 'XDMG:Ring of Protection', equipped: true },
      { id: 'i2', key: 'XDMG:Unknown Item', equipped: true },
      { id: 'i3', key: 'XDMG:Stone of Good Luck', equipped: false },
    ]);
    expect(inventory).toEqual([
      { id: 'i1', key: 'XDMG:Cloak of Protection', equipped: true },
      { id: 'i3', key: 'XDMG:Stone of Good Luck' },
    ]);
  });

  it('лишние надетые предметы слота автоматически снимаются', () => {
    const inventory = normalizeInventory([
      { id: 'c1', key: 'XDMG:Cloak of Protection', equipped: true },
      { id: 'c2', key: 'XDMG:Mantle of Spell Resistance', equipped: true },
      { id: 'r1', key: 'XDMG:Ring of Protection', equipped: true },
      { id: 'r2', key: 'XDMG:Ring of Fire Resistance', equipped: true },
      { id: 'r3', key: 'XDMG:Ring of Cold Resistance', equipped: true },
    ]);
    expect(inventory.filter((item) => item.equipped)).toEqual([
      { id: 'c1', key: 'XDMG:Cloak of Protection', equipped: true },
      { id: 'r1', key: 'XDMG:Ring of Protection', equipped: true },
      { id: 'r2', key: 'XDMG:Ring of Fire Resistance', equipped: true },
    ]);
    expect(equippedSlotCounts(inventory)).toEqual({ cloak: 1, ring: 2 });
  });

  it('normalizeSheet сохраняет инвентарь только в валидном виде', () => {
    const sheet = normalizeSheet({
      name: 'Тест',
      inventory: [{ id: 'i1', key: 'XDMG:Periapt of Proof against Poison', equipped: true }],
    });
    expect(sheet.inventory).toEqual([{ id: 'i1', key: 'XDMG:Periapt of Proof against Poison', equipped: true }]);
    expect(normalizeSheet({ name: 'Тест', inventory: [{ id: 'x', key: 'bad' }] }).inventory).toBeUndefined();
  });

  it('расходники: стопка qty и уникальные слоты пояса; экипировка игнорирует qty/beltSlot', () => {
    const inventory = normalizeInventory([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 3, beltSlot: 1 },
      { id: 'p2', key: 'XDMG:Potion of Greater Healing', qty: 0, beltSlot: 1 },
      { id: 'p3', key: 'XDMG:Potion of Fire Resistance', beltSlot: 2, equipped: true },
      { id: 'c1', key: 'XDMG:Cloak of Protection', qty: 5, beltSlot: 2, equipped: true },
    ]);
    expect(inventory).toEqual([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 3, beltSlot: 1 },
      { id: 'p2', key: 'XDMG:Potion of Greater Healing', qty: 1 },
      { id: 'p3', key: 'XDMG:Potion of Fire Resistance', qty: 1, beltSlot: 2 },
      { id: 'c1', key: 'XDMG:Cloak of Protection', equipped: true },
    ]);
  });
});

describe('эффекты надетых предметов', () => {
  it('только надетые предметы дают скрытые постоянные эффекты с модификаторами каталога', () => {
    const specs = equippedItemEffects([
      { id: 'cloak', key: 'XDMG:Cloak of Protection', equipped: true },
      { id: 'ring', key: 'XDMG:Ring of Fire Resistance' },
      { id: 'boots', key: 'XDMG:Boots of Elvenkind', equipped: true },
      { id: 'periapt', key: 'XDMG:Periapt of Proof against Poison', equipped: true },
    ]);
    expect(specs).toHaveLength(3);
    const cloak = specs.find((spec) => spec.sourceKey === 'item:cloak#0')!;
    expect(cloak.effectDef).toMatchObject({
      name: 'Cloak of Protection',
      duration: { type: 'permanent' },
      hidden: true,
    });
    expect(cloak.effectDef.modifiers).toEqual([
      { target: 'ac', mode: 'add', value: 1 },
      { target: 'save', mode: 'add', value: 1 },
    ]);
    const boots = specs.find((spec) => spec.sourceKey === 'item:boots#0')!;
    expect(boots.effectDef.modifiers).toEqual([
      { target: 'check', mode: 'advantage', filter: { skill: 'stealth' } },
    ]);
    const periapt = specs.find((spec) => spec.sourceKey === 'item:periapt#0')!;
    expect(periapt.effectDef.conditionImmunities).toEqual(['poisoned']);
    expect(periapt.effectDef.modifiers).toEqual([
      { target: 'damage', mode: 'immunity', filter: { damageType: 'poison' } },
    ]);
  });

  it('эффективные характеристики: предметы повышают базу и не понижают её', () => {
    const sheet = normalizeSheet({
      abilities: { str: 8, dex: 10, con: 10, int: 20, wis: 10, cha: 10 },
      inventory: [
        { id: 'g', key: 'XDMG:Gauntlets of Ogre Power', equipped: true },
        { id: 'b', key: 'XDMG:Belt of Hill Giant Strength', equipped: true },
        { id: 'h', key: 'XDMG:Headband of Intellect', equipped: true },
        { id: 'a', key: 'XDMG:Amulet of Health', equipped: true },
        { id: 'off', key: 'XDMG:Amulet of Health' },
      ],
    });
    const eff = effectiveAbilities(sheet);
    expect(eff.str).toBe(21);
    expect(eff.int).toBe(20);
    expect(eff.con).toBe(19);
    expect(eff.dex).toBe(10);
    expect(effectiveAbilities({ ...sheet, inventory: [] }).str).toBe(8);
    // Эффект-зелье Giant Strength: максимум с базой, не понижает выше и откатывается без эффекта.
    expect(effectiveAbilities({ ...sheet, inventory: [] }, [{ abilitySet: { str: 25 } }]).str).toBe(25);
    expect(effectiveAbilities(sheet, [{ abilitySet: { str: 15 } }]).str).toBe(21);
  });

  it('свободная рука: двуручное и щит занимают руки, без оружия обе свободны', () => {
    const longsword = weapon('ls', 'XPHB:Longsword');
    const greatsword = weapon('gs', 'XPHB:Greatsword');
    expect(hasFreeHand(normalizeSheet({}))).toBe(true);
    expect(
      hasFreeHand(normalizeSheet({ attacks: [longsword, greatsword], hands: { right: 'ls' } }))
    ).toBe(true);
    expect(
      hasFreeHand(normalizeSheet({ attacks: [longsword, greatsword], hands: { right: 'gs' } }))
    ).toBe(false);
    expect(
      hasFreeHand(normalizeSheet({ attacks: [longsword], hands: { right: 'ls', left: 'shield' } }))
    ).toBe(false);
    expect(hasFreeHand(normalizeSheet({ attacks: [longsword], hands: { left: 'shield' } }))).toBe(true);
  });

  it('senseBonus: очки ночного зрения дают 60 фт или +60 к уже имеющемуся тёмному зрению', () => {
    const spec = equippedItemEffects([{ id: 'goggles', key: 'XDMG:Goggles of Night', equipped: true }])[0]!;
    expect(spec.effectDef.senseBonus).toEqual([{ type: 'darkvision', range: 60 }]);
    const effect = {
      id: 'e1',
      ...spec.effectDef,
    } as unknown as EffectInstance;
    expect(tokenSenses({ senses: [], effects: [effect] } as never)).toEqual([
      { type: 'darkvision', range: 60 },
    ]);
    expect(
      tokenSenses({ senses: [{ type: 'darkvision', range: 60 }], effects: [effect] } as never)
    ).toEqual([{ type: 'darkvision', range: 120 }]);
  });

  it('заряды надетых предметов — авто-ресурсы и восстанавливаются на длинном отдыхе', () => {
    const inventory: InventoryItem[] = [
      { id: 'w', key: 'XDMG:Wand of Web', equipped: true },
      { id: 'off', key: 'XDMG:Wand of Fireballs' },
    ];
    const defs = autoResourceDefs([], mods(), undefined, undefined, inventory);
    expect(defs.filter((def) => def.key.startsWith('item:'))).toEqual([
      { key: 'item:w', name: 'Wand of Web', reset: 'long', max: 7 },
    ]);
    const synced = syncResources(emptyResources(), [], mods(), 'full', undefined, undefined, inventory);
    const wand = synced.resources.find((resource) => resource.key === 'item:w')!;
    expect(wand).toMatchObject({ current: 7, max: 7, reset: 'long', auto: true });
    wand.current = 2;
    expect(applyRest(synced, 'short').resources.find((resource) => resource.key === 'item:w')?.current).toBe(2);
    expect(applyRest(synced, 'long').resources.find((resource) => resource.key === 'item:w')?.current).toBe(7);
  });
});
