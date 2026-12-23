import { describe, expect, it } from 'vitest';
import { DEFAULT_ABILITIES, type AbilityKey } from '../domain/core';
import type { AttackEntry, EffectInstance } from '../domain';
import type { InventoryItem, ItemDef, ItemSlot } from '../domain/items';
import { normalizeInventory, normalizeSheet } from '../normalize';
import { attackRollParts } from './effects';
import { hasFreeHand } from './hands';
import { loadoutOf, weaponContextOf } from './loadout';
import {
  effectiveAbilities,
  effectiveTokenAbilities,
  equippedItemEffects,
  equippedSlotCounts,
  inventoryDelta,
  itemActionEffectKey,
  itemByKey,
  itemEffectOwner,
  itemSlotCapacity,
  scaleItemDiceByCharges,
  takeInventoryItemForGive,
  itemUseEffectDef,
  ITEMS,
  POTION_SPELL_EFFECTS,
} from './items';
import spellsData from '../spellsData';
import { automationForSpell } from './automation';
import {
  applyRest,
  autoResourceDefs,
  emptyResources,
  itemResourceDefs,
  syncResources,
  syncTokenItemResources,
} from './resources';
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

describe('передача предметов', () => {
  it('takeInventoryItemForGive: делит стопку, удаляет предмет, запрещает экипированное/пояс и плохое qty', () => {
    const potion = ITEMS.find((item) => item.consumable === 'potion')!;
    const gear = ITEMS.find((item) => !item.consumable)!;
    const inv: InventoryItem[] = [
      { id: 'pot', key: potion.key, qty: 5 },
      { id: 'belt', key: potion.key, qty: 2, beltSlot: 1 },
      { id: 'eq', key: gear.key, equipped: true },
      { id: 'back', key: gear.key },
    ];
    const part = takeInventoryItemForGive(inv, 'pot', 2);
    expect(part).toMatchObject({ ok: true, key: potion.key, qty: 2 });
    if (part.ok) expect(part.inventory[0]).toMatchObject({ id: 'pot', qty: 3 });
    const all = takeInventoryItemForGive(inv, 'pot', 5);
    expect(all.ok && all.inventory.some((i) => i.id === 'pot')).toBe(false);
    const single = takeInventoryItemForGive(inv, 'back', 1);
    expect(single.ok && single.inventory.some((i) => i.id === 'back')).toBe(false);
    expect(takeInventoryItemForGive(inv, 'belt', 1)).toEqual({ ok: false, issue: 'notInBackpack' });
    expect(takeInventoryItemForGive(inv, 'eq', 1)).toEqual({ ok: false, issue: 'notInBackpack' });
    expect(takeInventoryItemForGive(inv, 'back', 2)).toEqual({ ok: false, issue: 'badQty' });
    expect(takeInventoryItemForGive(inv, 'pot', 0)).toEqual({ ok: false, issue: 'badQty' });
    expect(takeInventoryItemForGive(inv, 'pot', 1.5)).toEqual({ ok: false, issue: 'badQty' });
    expect(takeInventoryItemForGive(inv, 'missing', 1)).toEqual({ ok: false, issue: 'notFound' });
  });

  it('inventoryDelta показывает добавленные, изменённые и удалённые позиции', () => {
    const potion = ITEMS.find((item) => item.consumable === 'potion')!;
    const gear = ITEMS.find((item) => !item.consumable)!;
    const before: InventoryItem[] = [
      { id: 'a', key: potion.key, qty: 5 },
      { id: 'b', key: gear.key },
    ];
    const after: InventoryItem[] = [
      { id: 'a', key: potion.key, qty: 3 },
      { id: 'c', key: potion.key, qty: 2 },
    ];
    expect(inventoryDelta(before, after)).toEqual({
      updated: [{ id: 'a', qty: 3 }],
      added: [{ id: 'c', key: potion.key, qty: 2 }],
      removed: ['b'],
    });
  });
});

describe('каталог предметов', () => {
  it('140 предметов: 94 магических + 13 стандартной брони + 31 зелье + 2 гранаты, уникальные ключи и механика', () => {
    expect(ITEMS).toHaveLength(140);
    expect(new Set(ITEMS.map((item) => item.key)).size).toBe(140);
    const slots: ItemSlot[] = [
      'head',
      'eyes',
      'neck',
      'cloak',
      'hands',
      'feet',
      'belt',
      'ring',
      'held',
      'trinket',
      'armor',
      'shield',
    ];
    const potions = ITEMS.filter((item) => item.consumable === 'potion');
    expect(potions).toHaveLength(31);
    expect(ITEMS.filter((item) => item.standard)).toHaveLength(13);
    expect(ITEMS.filter((item) => !item.consumable && !item.standard)).toHaveLength(94);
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
      expect(item.key).toMatch(item.standard ? /^XPHB:/ : /^XDMG:/);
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
        expect(
          item.use?.heal ||
            item.use?.effect ||
            item.use?.spellEffect ||
            (item.use?.endsConditions?.length ?? 0) > 0 ||
            item.use?.damage ||
            item.use?.save
        ).toBeTruthy();
        continue;
      }
      expect(slots).toContain(item.slot);
      const mechanics = item.mechanics;
      const hasEffect =
        (mechanics.effects?.length ?? 0) > 0 ||
        Object.keys(mechanics.abilityBonus ?? {}).length > 0 ||
        (mechanics.reactions?.length ?? 0) > 0 ||
        (item.activeActions?.length ?? 0) > 0 ||
        !!item.armor ||
        !!item.weapon ||
        (item.onHit?.length ?? 0) > 0 ||
        (item.uses?.length ?? 0) > 0 ||
        item.byDesign === true;
      expect(hasEffect, item.key).toBe(true);
    }
    expect(itemByKey('XDMG:Cloak of Protection')?.slot).toBe('cloak');
    expect(itemByKey('XDMG:Belt of Storm Giant Strength')?.mechanics.effects?.[0]?.abilitySet).toEqual({ str: 29 });
    expect(itemByKey('XDMG:Gloves of Thievery')?.mechanics.effects?.[0]?.modifiers).toContainEqual({
      target: 'check',
      mode: 'add',
      value: 5,
      filter: { skill: 'sleightOfHand' },
    });
    expect(itemByKey('XDMG:+2 Wand of the War Mage')?.mechanics.effects?.[0]?.modifiers).toContainEqual({
      target: 'spellAttack',
      mode: 'add',
      value: 2,
    });
    expect(itemByKey('XDMG:Wand of Lightning Bolts')?.activeActions?.[0]).toMatchObject({
      spellKey: 'XPHB:Lightning Bolt',
      charges: [1, 2, 3],
      dc: 15,
    });
    expect(itemByKey('XDMG:Wand of Lightning Bolts')?.charges).toBe(7);
    expect(itemByKey('XDMG:Hat of Disguise')?.activeActions?.[0]).toMatchObject({
      spellKey: 'XPHB:Disguise Self',
      cost: 'action',
    });
    expect(itemByKey('XDMG:Hat of Disguise')?.activeActions?.[0]?.charges).toBeUndefined();
    // Партия 2: бонусы характеристик Иунских камней, стоимость базовых зарядов, self-only и область.
    expect(itemByKey('XDMG:Ioun Stone, Agility')?.mechanics.abilityBonus).toEqual({
      dex: { value: 2, max: 20 },
    });
    expect(itemByKey('XDMG:Ioun Stone, Strength')?.mechanics.abilityBonus).toEqual({
      str: { value: 2, max: 20 },
    });
    expect(itemByKey('XDMG:Ioun Stone, Agility')?.slot).toBe('trinket');
    expect(itemByKey('XDMG:Wand of Binding')?.activeActions).toEqual([
      { id: 'hold-person', spellKey: 'XPHB:Hold Person', cost: 'action', charges: [2], baseCharges: 2, dc: 17 },
      { id: 'hold-monster', spellKey: 'XPHB:Hold Monster', cost: 'action', charges: [5], baseCharges: 5, dc: 17 },
    ]);
    expect(itemByKey('XDMG:Wand of Fear')?.activeActions?.[1]).toMatchObject({
      spellKey: 'XPHB:Fear',
      charges: [3],
      baseCharges: 3,
      area: { shape: 'cone', size: 60 },
      dc: 15,
    });
    expect(itemByKey('XDMG:Staff of Healing')?.charges).toBe(10);
    expect(itemByKey('XDMG:Staff of Healing')?.activeActions).toEqual([
      { id: 'cure-wounds', spellKey: 'XPHB:Cure Wounds', cost: 'action', charges: [1, 2, 3, 4], baseCharges: 1 },
      { id: 'lesser-restoration', spellKey: 'XPHB:Lesser Restoration', cost: 'bonus', charges: [2], baseCharges: 2 },
      { id: 'mass-cure-wounds', spellKey: 'XPHB:Mass Cure Wounds', cost: 'action', charges: [5], baseCharges: 5 },
    ]);
    expect(itemByKey('XDMG:Staff of Fire')?.mechanics.effects?.[0]?.modifiers).toContainEqual({
      target: 'damage',
      mode: 'resistance',
      filter: { damageType: 'fire' },
    });
    expect(itemByKey('XDMG:Staff of Frost')?.mechanics.effects?.[0]?.modifiers).toContainEqual({
      target: 'damage',
      mode: 'resistance',
      filter: { damageType: 'cold' },
    });
    expect(itemByKey('XDMG:Staff of Frost')?.activeActions).toHaveLength(4);
    expect(itemByKey('XDMG:Ring of Jumping')?.activeActions).toEqual([
      { id: 'jump', spellKey: 'XPHB:Jump', cost: 'bonus', selfOnly: true },
    ]);
    expect(itemByKey('XDMG:Ring of Water Walking')?.activeActions?.[0]).toMatchObject({ selfOnly: true });
    expect(itemByKey('XDMG:Boots of Levitation')?.activeActions?.[0]).toMatchObject({
      spellKey: 'XPHB:Levitate',
      selfOnly: true,
    });
    expect(itemByKey('XDMG:Ring of Telekinesis')?.activeActions?.[0]).toMatchObject({
      spellKey: 'XPHB:Telekinesis',
      cost: 'action',
    });
    // Партия 3 (кольца): снижение урона, свобода действий, реакция уклонения, баранизация, регенерация.
    expect(itemByKey('XDMG:Ring of Warmth')?.mechanics.effects?.[0]?.triggers).toEqual([
      { on: 'damaged', reduce: { dice: '2d8', types: ['cold'] } },
    ]);
    expect(itemByKey('XDMG:Ring of Free Action')?.mechanics.effects?.[0]).toMatchObject({
      conditionImmunities: ['paralyzed', 'restrained'],
      immuneToSpeedReduction: true,
      ignoresDifficultTerrain: true,
    });
    expect(itemByKey('XDMG:Ring of Evasion')?.charges).toBe(3);
    expect(itemByKey('XDMG:Ring of Evasion')?.mechanics.reactions).toEqual([
      {
        id: 'evasion',
        name: 'Evasion',
        hook: { kind: 'saveFailed', ability: 'dex' },
        effect: { kind: 'saveSuccess' },
        chargeCost: 1,
      },
    ]);
    expect(itemByKey('XDMG:Ring of Regeneration')?.byDesign).toBe(true);
    expect(itemByKey('XDMG:Ring of Invisibility')?.activeActions).toEqual([
      { id: 'invisibility', labelKey: 'invisibility', cost: 'action', applyEffect: { conditions: ['invisible'] } },
      { id: 'end-invisibility', labelKey: 'endInvisibility', cost: 'bonus', endAction: 'invisibility' },
    ]);
    expect(itemByKey('XDMG:Ring of the Ram')?.charges).toBe(3);
    expect(itemByKey('XDMG:Ring of the Ram')?.activeActions).toEqual([
      {
        id: 'ram',
        labelKey: 'ram',
        cost: 'action',
        charges: [1, 2, 3],
        attack: 7,
        automation: {
          resolution: 'attack',
          attack: { rangeType: 'ranged' },
          damage: { dice: '2d10', types: ['force'] },
          force: { kind: 'push', feet: 5 },
          targeting: { kind: 'creature', range: 60 },
          damagePerCharge: true,
          forceFeetPerCharge: true,
        },
      },
    ]);
    // Стандартная броня XPHB: слоты armor/shield и паспорт AC.
    expect(itemByKey('XPHB:Leather Armor')?.armor).toEqual({ category: 'light', baseAc: 11 });
    expect(itemByKey('XPHB:Half Plate Armor')?.armor).toEqual({
      category: 'medium',
      baseAc: 15,
      dexMax: 2,
      stealthDisadvantage: true,
    });
    expect(itemByKey('XPHB:Plate Armor')?.armor).toEqual({
      category: 'heavy',
      baseAc: 18,
      strength: 15,
      stealthDisadvantage: true,
    });
    expect(itemByKey('XPHB:Shield')).toMatchObject({
      slot: 'shield',
      standard: true,
      armor: { category: 'shield', baseAc: 2 },
    });
    // Магические доспехи/щиты (партия 5): паспорт armor из raw, бонусы и сопротивления.
    expect(itemByKey('XDMG:Black Dragon Scale Mail')?.armor).toEqual({
      category: 'medium',
      baseAc: 14,
      dexMax: 2,
      stealthDisadvantage: true,
    });
    expect(itemByKey('XDMG:Black Dragon Scale Mail')?.mechanics.effects?.[0]?.modifiers).toEqual(
      expect.arrayContaining([
        { target: 'ac', mode: 'add', value: 1 },
        { target: 'damage', mode: 'resistance', filter: { damageType: 'acid' } },
      ])
    );
    expect(itemByKey('XDMG:Sentinel Shield')?.mechanics.effects?.[0]?.modifiers).toEqual(
      expect.arrayContaining([
        { target: 'initiative', mode: 'advantage' },
        { target: 'check', mode: 'advantage', filter: { skill: 'perception' } },
      ])
    );
    expect(itemByKey('XDMG:Spellguard Shield')?.mechanics.effects?.[0]?.modifiers).toEqual(
      expect.arrayContaining([
        { target: 'save', mode: 'advantage', filter: { magical: true } },
        { target: 'attack', mode: 'disadvantage', filter: { direction: 'against', weapon: false } },
      ])
    );
    expect(itemByKey('XDMG:Glamoured Studded Leather')).toMatchObject({
      slot: 'armor',
      armor: { category: 'light', baseAc: 12 },
      mechanics: { effects: [{ modifiers: [{ target: 'ac', mode: 'add', value: 1 }] }] },
    });
    // Armor of Invulnerability: постоянное сопротивление B/P/S, без ложного иммунитета из raw.immune.
    const invuln = itemByKey('XDMG:Armor of Invulnerability');
    expect(invuln?.armor).toEqual({
      category: 'heavy',
      baseAc: 18,
      strength: 15,
      stealthDisadvantage: true,
    });
    expect(invuln?.mechanics.effects?.[0]?.modifiers?.filter((m) => m.mode === 'immunity')).toEqual([]);
    expect(invuln?.mechanics.effects?.[0]?.modifiers?.filter((m) => m.mode === 'resistance')).toHaveLength(3);
    expect(invuln?.charges).toBe(1);
    expect(invuln?.activeActions).toEqual([
      {
        id: 'metal-shell',
        labelKey: 'invulnerability',
        cost: 'action',
        charges: [1],
        applyEffect: {
          duration: { type: 'rounds', rounds: 100 },
          modifiers: [
            { target: 'damage', mode: 'immunity', filter: { damageType: 'bludgeoning' } },
            { target: 'damage', mode: 'immunity', filter: { damageType: 'piercing' } },
            { target: 'damage', mode: 'immunity', filter: { damageType: 'slashing' } },
          ],
        },
      },
    ]);
    expect(itemByKey('XDMG:Shield of Expression')).toMatchObject({
      slot: 'shield',
      armor: { category: 'shield', baseAc: 2 },
    });
    // Партия 6: сложные щиты — активный эффект, условный AC, условное сопротивление, реакция, автоматизация.
    expect(itemByKey('XDMG:Animated Shield')).toMatchObject({
      slot: 'shield',
      armor: { category: 'shield', baseAc: 2 },
      activeActions: [
        {
          id: 'animate',
          labelKey: 'animateShield',
          cost: 'bonus',
          applyEffect: {
            duration: { type: 'rounds', rounds: 10 },
            endsOnConditions: ['incapacitated', 'dead'],
            freesHand: true,
          },
        },
        { id: 'end-animate', labelKey: 'endAnimateShield', cost: 'bonus', endAction: 'animate' },
      ],
    });
    expect(itemByKey('XDMG:Arrow-Catching Shield')).toMatchObject({
      slot: 'shield',
      armor: { category: 'shield', baseAc: 2 },
      mechanics: {
        effects: [{ modifiers: [{ target: 'ac', mode: 'add', value: 2, filter: { attackType: 'ranged' } }] }],
        reactions: [
          {
            id: 'intercept',
            name: 'Intercept Attack',
            hook: { kind: 'allyHitByAttack', radiusFeet: 5 },
            effect: { kind: 'takeHit' },
          },
        ],
      },
    });
    expect(itemByKey('XDMG:Shield of Missile Attraction')?.mechanics).toEqual({
      effects: [
        { modifiers: [{ target: 'damage', mode: 'resistance', filter: { attackType: 'ranged', weapon: true } }] },
      ],
    });
    expect(itemByKey('XDMG:Shield of the Cavalier')).toMatchObject({
      slot: 'shield',
      armor: { category: 'shield', baseAc: 2 },
      mechanics: { effects: [{ modifiers: [{ target: 'ac', mode: 'add', value: 2 }] }] },
    });
    expect(itemByKey('XDMG:Shield of the Cavalier')?.activeActions?.[0]).toMatchObject({
      id: 'forceful-bash',
      automation: {
        resolution: 'attack',
        attackAbility: 'str',
        damage: { dice: '2d6+2', types: ['force'], abilityMod: true },
        force: { kind: 'push', feet: 10, proneIfSizeAtMostSource: true },
      },
    });
    // Партия 7: жезлы-скипетры и жезл паралича.
    for (const n of [1, 2, 3]) {
      const rod = itemByKey(`XDMG:+${n} Rod of the Pact Keeper`);
      expect(rod?.charges).toBe(1);
      expect(rod?.mechanics.effects?.[0]?.modifiers).toEqual([
        { target: 'spellAttack', mode: 'add', value: n },
        { target: 'spellDc', mode: 'add', value: n },
      ]);
      expect(rod?.activeActions).toEqual([
        { id: 'regain-slot', labelKey: 'regainSlot', cost: 'action', charges: [1], utility: 'restoreSpellSlot' },
      ]);
    }
    const woodlands = itemByKey('XDMG:Staff of the Woodlands');
    expect(woodlands?.charges).toBe(6);
    expect(woodlands?.weapon).toEqual({ weaponKey: 'XPHB:Quarterstaff', bonus: 2, magic: true });
    expect(woodlands?.mechanics.effects?.[0]?.modifiers).toEqual([{ target: 'spellAttack', mode: 'add', value: 2 }]);
    expect(woodlands?.activeActions?.map((action) => action.id)).toEqual([
      'animal-friendship',
      'speak-with-animals',
      'barkskin',
      'locate-animals-or-plants',
      'pass-without-trace',
      'speak-with-plants',
      'awaken',
      'wall-of-thorns',
      'tree-form',
    ]);
    expect(woodlands?.activeActions?.at(-1)).toEqual({
      id: 'tree-form',
      labelKey: 'treeForm',
      cost: 'action',
      charges: [1],
      byDesign: true,
    });
    expect(itemByKey('XDMG:Staff of the Python')?.activeActions).toEqual([
      {
        id: 'summon',
        labelKey: 'throwStaff',
        cost: 'action',
        summon: { creature: 'XMM:Giant Constrictor Snake', rangeFeet: 10, cooldownRounds: 600 },
      },
      { id: 'revert', labelKey: 'revertStaff', cost: 'bonus', revertSummon: 'summon' },
    ]);
    expect(itemByKey('XDMG:Wand of Paralysis')?.charges).toBe(7);
    expect(itemByKey('XDMG:Wand of Paralysis')?.activeActions?.[0]).toMatchObject({
      id: 'paralyze',
      cost: 'action',
      charges: [1],
      dc: 15,
      automation: {
        resolution: 'save',
        save: { ability: 'con' },
        effects: [
          {
            name: 'Wand of Paralysis',
            duration: { type: 'untilSave', ability: 'con', timing: 'end' },
            conditions: ['paralyzed'],
            to: 'targets',
          },
        ],
      },
    });
    expect(itemByKey('XDMG:Ring of Force Resistance')?.mechanics.effects?.[0]?.modifiers).toContainEqual({
      target: 'damage',
      mode: 'resistance',
      filter: { damageType: 'force' },
    });
    expect(itemByKey('XDMG:Potion of Healing')?.use?.heal).toBe('2d4 + 2');
    expect(itemByKey('XDMG:Elixir of Health')?.use).toEqual({
      cost: 'bonus',
      endsConditions: ['blinded', 'deafened', 'paralyzed', 'poisoned'],
    });
    expect(itemByKey('XDMG:Potion of Poison')?.use).toEqual({
      cost: 'bonus',
      damage: { dice: '4d6', damageType: 'poison' },
      save: {
        ability: 'con',
        dc: 13,
        onFail: { durationRounds: 600, conditions: ['poisoned'] },
      },
    });
    expect(itemByKey('XDMG:Potion of Vitality')?.use).toEqual({
      cost: 'bonus',
      endsConditions: ['exhaustion', 'poisoned'],
      effect: { durationRounds: 14400, modifiers: [], maximizeHitDice: true },
    });
    expect(itemUseEffectDef(itemByKey('XDMG:Potion of Vitality')!)).toMatchObject({
      duration: { type: 'rounds', rounds: 14400 },
      modifiers: [],
      maximizeHitDice: true,
    });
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

  it('посохи-оружие: бонус weaponKey, магия, синтетическая атака и именованные использования', () => {
    const specs = equippedItemEffects([{ id: 'st', key: 'XDMG:Staff of Striking', equipped: true, hand: 'right' }]);
    expect(specs[0]!.effectDef.modifiers).toEqual(
      expect.arrayContaining([
        { target: 'attack', mode: 'add', value: 3, filter: { weapon: true, weaponKey: 'XPHB:Quarterstaff' } },
        { target: 'damage', mode: 'add', value: 3, filter: { weapon: true, weaponKey: 'XPHB:Quarterstaff' } },
      ])
    );
    expect(specs[0]!.effectDef.magicWeaponKeys).toEqual(['XPHB:Quarterstaff']);
    const wither = equippedItemEffects([{ id: 'w', key: 'XDMG:Staff of Withering', equipped: true }])[0]!;
    expect(wither.effectDef.magicWeaponKeys).toEqual(['XPHB:Quarterstaff']);
    expect(wither.effectDef.modifiers ?? []).toEqual([]);

    const sheet = normalizeSheet({
      classes: [{ className: 'fighter', level: 5 }],
      inventory: [{ id: 'st', key: 'XDMG:Staff of Striking', equipped: true }],
    });
    const loadout = loadoutOf({
      attacks: sheet.attacks,
      hands: sheet.hands,
      inventory: sheet.inventory,
      ...weaponContextOf(sheet),
    });
    expect(loadout.attacks.at(-1)).toMatchObject({
      id: 'item-weapon:st',
      name: 'Staff of Striking',
      weaponKey: 'XPHB:Quarterstaff',
      rangeType: 'melee',
    });
    // Если атака Quarterstaff уже есть в листе — синтетическая запись не добавляется.
    const withQ = loadoutOf({
      attacks: [weapon('q', 'XPHB:Quarterstaff')],
      inventory: sheet.inventory,
      ...weaponContextOf(sheet),
    });
    expect(withQ.attacks).toHaveLength(1);

    const uses = autoResourceDefs([], mods(), undefined, undefined, [
      { id: 'tl', key: 'XDMG:Staff of Thunder and Lightning', equipped: true },
    ]).filter((d) => d.key.startsWith('item:tl:use:'));
    expect(uses.map((d) => d.key)).toEqual([
      'item:tl:use:lightning',
      'item:tl:use:thunder',
      'item:tl:use:thunder-lightning',
      'item:tl:use:lightning-strike',
      'item:tl:use:thunderclap',
    ]);
    expect(
      autoResourceDefs([], mods(), undefined, undefined, [{ id: 'tl', key: 'XDMG:Staff of Thunder and Lightning' }])
    ).toEqual([]);
  });

  it('Dwarven Thrower: +3, бросковое 20/60 с возвратом, +1d8/2d8 force по гигантам', () => {
    const def = itemByKey('XDMG:Dwarven Thrower')!;
    expect(def.weapon).toEqual({
      weaponKey: 'XPHB:Warhammer',
      bonus: 3,
      magic: true,
      thrown: { normal: 20, long: 60 },
      returning: true,
    });
    expect(def.mechanics.effects?.[0]?.modifiers).toEqual(
      expect.arrayContaining([
        {
          target: 'damage',
          mode: 'add',
          value: '2d8force',
          filter: { weapon: true, weaponKey: 'XPHB:Warhammer', attackType: 'ranged', targetTypes: ['giant'] },
        },
        {
          target: 'damage',
          mode: 'add',
          value: '1d8force',
          filter: { weapon: true, weaponKey: 'XPHB:Warhammer', attackType: 'ranged', excludeTargetTypes: ['giant'] },
        },
      ])
    );
  });

  it('порог крита оружия предмета переносится в эффект (Sword of Kas: 19–20)', () => {
    const def: ItemDef = {
      key: 'custom:kas',
      name: 'Тестовый клинок',
      source: 'custom',
      rarity: 'artifact',
      description: '',
      mechanics: {},
      weapon: { weaponKey: 'XPHB:Longsword', bonus: 3, magic: true, critThreshold: 19 },
    };
    const specs = equippedItemEffects([{ id: 'k', key: def.key, equipped: true }], [def]);
    expect(specs[0]!.effectDef.critThreshold).toBe(19);
    expect(specs[0]!.effectDef.critThresholdWeapons).toEqual(['XPHB:Longsword']);
    expect(specs[0]!.effectDef.magicWeaponKeys).toEqual(['XPHB:Longsword']);
  });

  it('замена характеристики оружия предмета переносится в эффект и ограничивается этим оружием', () => {
    const def: ItemDef = {
      key: 'custom:lute',
      name: 'Лютня',
      source: 'custom',
      rarity: 'rare',
      description: '',
      mechanics: {},
      weapon: { weaponKey: 'XPHB:Club', attackAbility: 'cha', magic: true },
    };
    const specs = equippedItemEffects([{ id: 'l', key: def.key, equipped: true }], [def]);
    expect(specs[0]!.effectDef.attackAbility).toBe('cha');
    expect(specs[0]!.effectDef.attackAbilityWeapons).toEqual(['XPHB:Club']);
  });

  it('магические атаки оружия: чекбокс magic даёт magicWeaponKeys, без него — обычный тип', () => {
    const magic: ItemDef = {
      key: 'custom:plus2',
      name: 'Меч +2',
      source: 'custom',
      rarity: 'rare',
      description: '',
      mechanics: {},
      weapon: { weaponKey: 'XPHB:Longsword', bonus: 2, magic: true },
    };
    expect(equippedItemEffects([{ id: 'p', key: magic.key, equipped: true }], [magic])[0]!.effectDef.magicWeaponKeys).toEqual(
      ['XPHB:Longsword']
    );
    const plain: ItemDef = {
      ...magic,
      key: 'custom:plain',
      weapon: { weaponKey: 'XPHB:Longsword', bonus: 2 },
    };
    expect(
      equippedItemEffects([{ id: 'q', key: plain.key, equipped: true }], [plain])[0]!.effectDef.magicWeaponKeys
    ).toBeUndefined();
  });

  it('доп. урон оружия (extraDamage) переносится в модификатор урона этого оружия', () => {
    const def: ItemDef = {
      key: 'custom:storm',
      name: 'Громовой меч',
      source: 'custom',
      rarity: 'rare',
      description: '',
      mechanics: {},
      weapon: { weaponKey: 'XPHB:Longsword', bonus: 1, magic: true, extraDamage: '1d8thunder' },
    };
    const specs = equippedItemEffects([{ id: 's', key: def.key, equipped: true }], [def]);
    expect(specs[0]!.effectDef.modifiers).toEqual(
      expect.arrayContaining([
        {
          target: 'damage',
          mode: 'add',
          value: '1d8thunder',
          filter: { weapon: true, weaponKey: 'XPHB:Longsword' },
        },
      ])
    );
  });

  it('ключи эффектов предметов и масштаб костей зарядами', () => {
    expect(itemActionEffectKey('r1', 'invisibility')).toBe('item:r1:invisibility');
    expect(itemEffectOwner('item:r1:invisibility')).toEqual({ itemId: 'r1', passive: false });
    expect(itemEffectOwner('item:r1#0')).toEqual({ itemId: 'r1', passive: true });
    expect(itemEffectOwner('item-potion:p1')).toBeUndefined();
    expect(itemEffectOwner('item:')).toBeUndefined();
    expect(scaleItemDiceByCharges('2d10', 2)).toBe('4d10');
    expect(scaleItemDiceByCharges('1d6+1d4', 3)).toBe('3d6+3d4');
    expect(scaleItemDiceByCharges('2d10', 1)).toBe('2d10');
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
    const gloves = equippedItemEffects([{ id: 'gl', key: 'XDMG:Gloves of Thievery', equipped: true }])[0]!;
    expect(gloves.effectDef.modifiers).toEqual([
      { target: 'check', mode: 'add', value: 5, filter: { skill: 'sleightOfHand' } },
    ]);
    const wand = equippedItemEffects([{ id: 'wm', key: 'XDMG:+1 Wand of the War Mage', equipped: true }])[0]!;
    expect(wand.effectDef.modifiers).toEqual([{ target: 'spellAttack', mode: 'add', value: 1 }]);
  });

  it('Кольцо тепла даёт триггер снижения урона холодом, Кольцо свободы действий — иммунитеты и флаги движения', () => {
    const warmth = equippedItemEffects([
      { id: 'warm', key: 'XDMG:Ring of Warmth', equipped: true },
    ])[0]!;
    expect(warmth.effectDef.triggers).toEqual([
      { on: 'damaged', reduce: { dice: '2d8', types: ['cold'] } },
    ]);
    expect(warmth.effectDef.hidden).toBe(true);

    const free = equippedItemEffects([
      { id: 'free', key: 'XDMG:Ring of Free Action', equipped: true },
    ])[0]!;
    expect(free.effectDef.conditionImmunities).toEqual(['paralyzed', 'restrained']);
    expect(free.effectDef.immuneToSpeedReduction).toBe(true);
    expect(free.effectDef.ignoresDifficultTerrain).toBe(true);

    // Кольцо регенерации и уклонения не вешают пассивных эффектов (регенерация — текстом, уклонение — реакцией).
    expect(
      equippedItemEffects([
        { id: 'regen', key: 'XDMG:Ring of Regeneration', equipped: true },
        { id: 'eva', key: 'XDMG:Ring of Evasion', equipped: true },
      ])
    ).toEqual([]);
  });

  it('броня с помехой Скрытности даёт disadvantage на проверки Ловкости (Скрытность)', () => {
    const specs = equippedItemEffects([{ id: 'plate', key: 'XPHB:Plate Armor', equipped: true }]);
    expect(specs).toHaveLength(1);
    expect(specs[0]!.effectDef.modifiers).toEqual([
      { target: 'check', mode: 'disadvantage', filter: { skill: 'stealth' } },
    ]);
  });

  it('магические доспехи/щиты: Dragon Scale Mail, Spellguard Shield, Armor of Invulnerability', () => {
    const dsm = equippedItemEffects([
      { id: 'dsm', key: 'XDMG:Red Dragon Scale Mail', equipped: true },
    ])[0]!;
    expect(dsm.effectDef.modifiers).toEqual(
      expect.arrayContaining([
        { target: 'ac', mode: 'add', value: 1 },
        { target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } },
        { target: 'check', mode: 'disadvantage', filter: { skill: 'stealth' } },
      ])
    );

    const sg = equippedItemEffects([{ id: 'sg', key: 'XDMG:Spellguard Shield', equipped: true }])[0]!;
    const sgEffect = {
      id: 'sg-eff',
      name: 'Spellguard Shield',
      duration: { type: 'permanent' },
      modifiers: sg.effectDef.modifiers.map((m, i) => ({ ...m, id: `m${i}` })),
    } as EffectInstance;
    // Помеха броскам атак заклинаниями по носителю, но не оружейным атакам.
    expect(attackRollParts([], [sgEffect], { rangeType: 'ranged', weapon: false }).mode).toBe('d');
    expect(attackRollParts([], [sgEffect], { rangeType: 'melee', weapon: true }).mode).toBeUndefined();

    // Armor of Invulnerability: только сопротивление, без постоянного иммунитета.
    const inv = equippedItemEffects([
      { id: 'inv', key: 'XDMG:Armor of Invulnerability', equipped: true },
    ])[0]!;
    expect(inv.effectDef.modifiers.filter((m) => m.mode === 'immunity')).toEqual([]);
    expect(inv.effectDef.modifiers.filter((m) => m.mode === 'resistance')).toHaveLength(3);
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

  it('эффективные характеристики монстра: abilitySet и abilityBonus надетых предметов', () => {
    const base = { ...DEFAULT_ABILITIES, str: 10, int: 10 };
    const token = {
      statblock: { abilities: base },
      effects: [],
      inventory: [
        { id: 'stone', key: 'XDMG:Ioun Stone, Strength', equipped: true },
        { id: 'head', key: 'XDMG:Headband of Intellect', equipped: true },
      ],
    };
    expect(effectiveTokenAbilities(token)?.str).toBe(12);
    expect(effectiveTokenAbilities(token)?.int).toBe(19);
    expect(
      effectiveTokenAbilities({ ...token, inventory: [{ id: 'stone', key: 'XDMG:Ioun Stone, Strength' }] })?.str
    ).toBe(10);
  });

  it('itemResourceDefs/syncTokenItemResources: заряды и использования монстра', () => {
    const inventory: InventoryItem[] = [
      { id: 'w', key: 'XDMG:Wand of Magic Missiles', equipped: true },
      { id: 'off', key: 'XDMG:Wand of Web' },
      { id: 's', key: 'XDMG:Staff of Thunder and Lightning', equipped: true },
    ];
    expect(itemResourceDefs(inventory).map((def) => [def.key, def.max])).toEqual([
      ['item:w', 7],
      ['item:s:use:lightning', 1],
      ['item:s:use:thunder', 1],
      ['item:s:use:thunder-lightning', 1],
      ['item:s:use:lightning-strike', 1],
      ['item:s:use:thunderclap', 1],
    ]);
    const token: { inventory: InventoryItem[]; itemResources?: Record<string, number> } = { inventory };
    syncTokenItemResources(token);
    expect(token.itemResources?.['item:w']).toBe(7);
    expect(token.itemResources?.['item:off']).toBeUndefined();
    expect(token.itemResources?.['item:s:use:lightning-strike']).toBe(1);
    token.itemResources!['item:w'] = 2;
    syncTokenItemResources(token);
    expect(token.itemResources?.['item:w']).toBe(2);
    syncTokenItemResources(token, undefined, 'full');
    expect(token.itemResources?.['item:w']).toBe(7);
    token.inventory = [];
    syncTokenItemResources(token);
    expect(token.itemResources).toBeUndefined();
  });

  it('abilityBonus: Иунский камень даёт +2 с потолком 20, выше потолка не понижает', () => {
    const cases: [string, AbilityKey, number, number][] = [
      ['XDMG:Ioun Stone, Strength', 'str', 10, 12],
      ['XDMG:Ioun Stone, Agility', 'dex', 19, 20],
      ['XDMG:Ioun Stone, Fortitude', 'con', 22, 22],
      ['XDMG:Ioun Stone, Intellect', 'int', 20, 20],
      ['XDMG:Ioun Stone, Insight', 'wis', 10, 12],
      ['XDMG:Ioun Stone, Leadership', 'cha', 8, 10],
    ];
    for (const [key, ability, base, expected] of cases) {
      const sheet = normalizeSheet({
        abilities: { ...DEFAULT_ABILITIES, [ability]: base },
        inventory: [{ id: 's', key, equipped: true }],
      });
      expect(effectiveAbilities(sheet)[ability], key).toBe(expected);
      expect(effectiveAbilities({ ...sheet, inventory: [{ id: 's', key }] })[ability], key).toBe(base);
    }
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
