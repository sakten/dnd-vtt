import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ItemActiveActionDef,
  ItemOnHitDef,
  ItemReactionDef,
  ItemUseDef,
  ItemUseSlotDef,
  ItemWeaponDef,
} from 'shared/domain';

/**
 * Сборка стартового каталога магических предметов
 * `shared/src/data/items.json` из данных 5e.tools (XDMG, SRD 5.2).
 * Пассивные предметы, предметы с активными действиями и зелья лечения/сопротивления.
 * Запуск: `npm run items`.
 */

const BASE = 'https://raw.githubusercontent.com/5etools-mirror-3/5etools-src/main/data';
const SOURCE = 'XDMG';

interface ItemModifier {
  target: string;
  mode: string;
  value?: number | string;
  filter?: Record<string, unknown>;
}

type ActiveAction = ItemActiveActionDef;

interface CuratedItem {
  name: string;
  slot?: string;
  consumable?: 'potion' | 'grenade';
  use?: ItemUseDef;
  extra?: {
    modifiers?: ItemModifier[];
    senseBonus?: { type: string; range: number }[];
    abilityBonus?: Record<string, { value: number; max?: number }>;
    conditionImmunities?: string[];
    damageReduction?: { damageType: string; dice: string }[];
    immuneToSpeedReduction?: boolean;
    ignoresDifficultTerrain?: boolean;
    reactions?: ItemReactionDef[];
    /** Не переносить raw.immune (активный иммунитет вроде Armor of Invulnerability). */
    skipRawImmunity?: boolean;
    /** Не переносить raw.bonusAc (условный бонус вроде Arrow-Catching Shield). */
    skipRawBonusAc?: boolean;
  };
  description?: string;
  charges?: number;
  activeActions?: ActiveAction[];
  /** Именованные использования 1/отдых. */
  uses?: ItemUseSlotDef[];
  /** Предмет как оружие (посох): база + бонус из raw.bonusWeapon, бросок/возврат/крит. */
  weapon?: ItemWeaponDef;
  /** Райдеры попадания оружием предмета. */
  onHit?: ItemOnHitDef[];
  byDesign?: boolean;
}

const CURATED: CuratedItem[] = [
  { name: 'Cloak of Protection', slot: 'cloak' },
  { name: 'Ring of Protection', slot: 'ring' },
  { name: 'Stone of Good Luck', slot: 'trinket' },
  {
    name: 'Boots of Elvenkind',
    slot: 'feet',
    extra: { modifiers: [{ target: 'check', mode: 'advantage', filter: { skill: 'stealth' } }] },
  },
  {
    name: 'Eyes of the Eagle',
    slot: 'eyes',
    extra: { modifiers: [{ target: 'check', mode: 'advantage', filter: { skill: 'perception' } }] },
  },
  { name: 'Periapt of Proof against Poison', slot: 'neck' },
  {
    name: 'Mantle of Spell Resistance',
    slot: 'cloak',
    extra: { modifiers: [{ target: 'save', mode: 'advantage', filter: { magical: true } }] },
  },
  { name: 'Ring of Fire Resistance', slot: 'ring' },
  { name: 'Ring of Cold Resistance', slot: 'ring' },
  { name: 'Ring of Force Resistance', slot: 'ring' },
  { name: 'Ring of Lightning Resistance', slot: 'ring' },
  { name: 'Ring of Acid Resistance', slot: 'ring' },
  { name: 'Ring of Poison Resistance', slot: 'ring' },
  { name: 'Ring of Thunder Resistance', slot: 'ring' },
  { name: 'Ring of Psychic Resistance', slot: 'ring' },
  { name: 'Ring of Necrotic Resistance', slot: 'ring' },
  { name: 'Ring of Radiant Resistance', slot: 'ring' },
  { name: 'Headband of Intellect', slot: 'head' },
  { name: 'Amulet of Health', slot: 'neck' },
  { name: 'Gauntlets of Ogre Power', slot: 'hands' },
  {
    name: 'Gloves of Thievery',
    slot: 'hands',
    extra: { modifiers: [{ target: 'check', mode: 'add', value: 5, filter: { skill: 'sleightOfHand' } }] },
  },
  { name: 'Belt of Hill Giant Strength', slot: 'belt' },
  { name: 'Belt of Frost Giant Strength', slot: 'belt' },
  { name: 'Belt of Stone Giant Strength', slot: 'belt' },
  { name: 'Belt of Fire Giant Strength', slot: 'belt' },
  { name: 'Belt of Cloud Giant Strength', slot: 'belt' },
  { name: 'Belt of Storm Giant Strength', slot: 'belt' },
  { name: 'Ioun Stone, Protection', slot: 'trinket' },
  {
    name: 'Goggles of Night',
    slot: 'eyes',
    extra: { senseBonus: [{ type: 'darkvision', range: 60 }] },
  },
  {
    name: 'Wand of Magic Missiles',
    slot: 'held',
    description:
      'This wand has 7 charges. While holding it, you can expend up to 3 charges to cast Magic Missile ' +
      '(1 charge — level 1; each extra charge raises the spell level by 1). Regains 1d6 + 1 charges at dawn.',
    charges: 7,
    activeActions: [
      { id: 'magic-missile', spellKey: 'XPHB:Magic Missile', cost: 'action', charges: [1, 2, 3] },
    ],
  },
  {
    name: 'Wand of Web',
    slot: 'held',
    description:
      'This wand has 7 charges. While holding it, you can expend 1 charge to cast Web (save DC 13). ' +
      'Regains 1d6 + 1 charges at dawn.',
    charges: 7,
    activeActions: [{ id: 'web', spellKey: 'XPHB:Web', cost: 'action', charges: [1], dc: 13 }],
  },
  {
    name: 'Wand of Fireballs',
    slot: 'held',
    description:
      'This wand has 7 charges. While holding it, you can expend up to 3 charges to cast Fireball (save DC 15; ' +
      '1 charge — level 3, each extra charge raises the spell level by 1). Regains 1d6 + 1 charges at dawn.',
    charges: 7,
    activeActions: [
      { id: 'fireball', spellKey: 'XPHB:Fireball', cost: 'action', charges: [1, 2, 3], dc: 15 },
    ],
  },
  {
    name: 'Ring of Animal Influence',
    slot: 'ring',
    description:
      'This ring has 3 charges. While wearing it, you can expend 1 charge to cast Animal Friendship, Fear ' +
      '(affects Beasts only), or Speak with Animals (save DC 13). Regains 1d3 charges at dawn.',
    charges: 3,
    activeActions: [
      {
        id: 'animal-friendship',
        spellKey: 'XPHB:Animal Friendship',
        cost: 'action',
        charges: [1],
        dc: 13,
      },
      { id: 'fear', spellKey: 'XPHB:Fear', cost: 'action', charges: [1], dc: 13 },
      { id: 'speak-with-animals', spellKey: 'XPHB:Speak with Animals', cost: 'action', charges: [1], dc: 13 },
    ],
  },
  {
    name: 'Ring of Invisibility',
    slot: 'ring',
    description:
      'While wearing this ring, you can take a Magic action to give yourself the Invisible condition. ' +
      'You remain Invisible until the ring is removed or you take a Bonus action to become visible again.',
    activeActions: [
      {
        id: 'invisibility',
        labelKey: 'invisibility',
        cost: 'action',
        applyEffect: { conditions: ['invisible'] },
      },
      { id: 'end-invisibility', labelKey: 'endInvisibility', cost: 'bonus', endAction: 'invisibility' },
    ],
  },
  {
    name: '+1 Wand of the War Mage',
    slot: 'held',
    description:
      'While holding this wand, you gain a +1 bonus to spell attack rolls. ' +
      'In addition, you ignore Half Cover when making a spell attack roll.',
  },
  {
    name: '+2 Wand of the War Mage',
    slot: 'held',
    description:
      'While holding this wand, you gain a +2 bonus to spell attack rolls. ' +
      'In addition, you ignore Half Cover when making a spell attack roll.',
  },
  {
    name: '+3 Wand of the War Mage',
    slot: 'held',
    description:
      'While holding this wand, you gain a +3 bonus to spell attack rolls. ' +
      'In addition, you ignore Half Cover when making a spell attack roll.',
  },
  {
    name: 'Wand of Lightning Bolts',
    slot: 'held',
    description:
      'This wand has 7 charges. While holding it, you can expend up to 3 charges to cast Lightning Bolt ' +
      '(save DC 15; 1 charge — level 3, each extra charge raises the spell level by 1). Regains 1d6 + 1 charges at dawn.',
    charges: 7,
    activeActions: [
      { id: 'lightning-bolt', spellKey: 'XPHB:Lightning Bolt', cost: 'action', charges: [1, 2, 3], dc: 15 },
    ],
  },
  {
    name: 'Wand of Magic Detection',
    slot: 'held',
    activeActions: [{ id: 'detect-magic', spellKey: 'XPHB:Detect Magic', cost: 'action', charges: [1] }],
  },
  {
    name: 'Wand of Polymorph',
    slot: 'held',
    description:
      'This wand has 7 charges. While holding it, you can expend 1 charge to cast Polymorph (save DC 15). ' +
      'Regains 1d6 + 1 charges at dawn. If you expend the wand\'s last charge, roll 1d20; on a 1, the wand crumbles to ashes.',
    charges: 7,
    activeActions: [
      { id: 'polymorph', spellKey: 'XPHB:Polymorph', cost: 'action', charges: [1], dc: 15 },
    ],
  },
  {
    name: 'Circlet of Blasting',
    slot: 'head',
    description:
      'While wearing this circlet, you can cast Scorching Ray with it (+5 to hit). ' +
      'The circlet can\'t cast this spell again until the next dawn.',
    charges: 1,
    activeActions: [
      { id: 'scorching-ray', spellKey: 'XPHB:Scorching Ray', cost: 'action', charges: [1], attack: 5 },
    ],
  },
  {
    name: 'Eyes of Charming',
    slot: 'eyes',
    charges: 3,
    activeActions: [
      { id: 'charm-person', spellKey: 'XPHB:Charm Person', cost: 'action', charges: [1, 2, 3], dc: 13 },
    ],
  },
  {
    name: 'Medallion of Thoughts',
    slot: 'neck',
    activeActions: [
      { id: 'detect-thoughts', spellKey: 'XPHB:Detect Thoughts', cost: 'action', charges: [1], dc: 13 },
    ],
  },
  {
    name: 'Hat of Disguise',
    slot: 'head',
    activeActions: [{ id: 'disguise-self', spellKey: 'XPHB:Disguise Self', cost: 'action' }],
  },
  {
    name: 'Helm of Comprehending Languages',
    slot: 'head',
    activeActions: [{ id: 'comprehend-languages', spellKey: 'XPHB:Comprehend Languages', cost: 'action' }],
  },
  {
    name: 'Ioun Stone, Agility',
    slot: 'trinket',
    extra: { abilityBonus: { dex: { value: 2, max: 20 } } },
  },
  {
    name: 'Ioun Stone, Fortitude',
    slot: 'trinket',
    extra: { abilityBonus: { con: { value: 2, max: 20 } } },
  },
  {
    name: 'Ioun Stone, Insight',
    slot: 'trinket',
    extra: { abilityBonus: { wis: { value: 2, max: 20 } } },
  },
  {
    name: 'Ioun Stone, Intellect',
    slot: 'trinket',
    extra: { abilityBonus: { int: { value: 2, max: 20 } } },
  },
  {
    name: 'Ioun Stone, Leadership',
    slot: 'trinket',
    extra: { abilityBonus: { cha: { value: 2, max: 20 } } },
  },
  {
    name: 'Ioun Stone, Strength',
    slot: 'trinket',
    extra: { abilityBonus: { str: { value: 2, max: 20 } } },
  },
  {
    name: 'Wand of Binding',
    slot: 'held',
    description:
      'This wand has 7 charges. While holding it, you can cast Hold Person (2 charges) or Hold Monster ' +
      '(5 charges) from it (save DC 17). Regains 1d6 + 1 expended charges daily at dawn. If you expend the ' +
      'wand\'s last charge, roll 1d20; on a 1, the wand crumbles into ashes and is destroyed.',
    charges: 7,
    activeActions: [
      {
        id: 'hold-person',
        spellKey: 'XPHB:Hold Person',
        cost: 'action',
        charges: [2],
        baseCharges: 2,
        dc: 17,
      },
      {
        id: 'hold-monster',
        spellKey: 'XPHB:Hold Monster',
        cost: 'action',
        charges: [5],
        baseCharges: 5,
        dc: 17,
      },
    ],
  },
  {
    name: 'Wand of Fear',
    slot: 'held',
    description:
      'This wand has 7 charges. While holding it, you can cast Command (1 charge; "flee" or "grovel" only) ' +
      'or Fear (3 charges; 60-foot Cone) from it (save DC 15). Regains 1d6 + 1 expended charges daily at ' +
      'dawn. If you expend the wand\'s last charge, roll 1d20; on a 1, the wand crumbles into ashes and is destroyed.',
    charges: 7,
    activeActions: [
      { id: 'command', spellKey: 'XPHB:Command', cost: 'action', charges: [1], baseCharges: 1, dc: 15 },
      {
        id: 'fear',
        spellKey: 'XPHB:Fear',
        cost: 'action',
        charges: [3],
        baseCharges: 3,
        area: { shape: 'cone', size: 60 },
        dc: 15,
      },
    ],
  },
  {
    name: 'Staff of Healing',
    slot: 'held',
    description:
      'This staff has 10 charges. While holding it, you can cast Cure Wounds (1 charge per spell level, ' +
      'maximum 4 charges for a level 4 spell), Lesser Restoration (2 charges), or Mass Cure Wounds ' +
      '(5 charges) from it, using your spellcasting ability modifier. Regains 1d6 + 4 expended charges ' +
      'daily at dawn. If you expend the last charge, roll 1d20; on a 1, the staff vanishes in a flash of ' +
      'light, lost forever.',
    charges: 10,
    activeActions: [
      {
        id: 'cure-wounds',
        spellKey: 'XPHB:Cure Wounds',
        cost: 'action',
        charges: [1, 2, 3, 4],
        baseCharges: 1,
      },
      {
        id: 'lesser-restoration',
        spellKey: 'XPHB:Lesser Restoration',
        cost: 'bonus',
        charges: [2],
        baseCharges: 2,
      },
      {
        id: 'mass-cure-wounds',
        spellKey: 'XPHB:Mass Cure Wounds',
        cost: 'action',
        charges: [5],
        baseCharges: 5,
      },
    ],
  },
  {
    name: 'Staff of Fire',
    slot: 'held',
    description:
      'You have Resistance to Fire damage while you hold this staff. The staff has 10 charges. While ' +
      'holding it, you can cast Burning Hands (1 charge), Fireball (3 charges), or Wall of Fire (4 charges) ' +
      'from it, using your spell save DC. Regains 1d6 + 4 expended charges daily at dawn. If you expend ' +
      'the last charge, roll 1d20; on a 1, the staff crumbles to cinders and is destroyed.',
    charges: 10,
    activeActions: [
      {
        id: 'burning-hands',
        spellKey: 'XPHB:Burning Hands',
        cost: 'action',
        charges: [1],
        baseCharges: 1,
      },
      { id: 'fireball', spellKey: 'XPHB:Fireball', cost: 'action', charges: [3], baseCharges: 3 },
      { id: 'wall-of-fire', spellKey: 'XPHB:Wall of Fire', cost: 'action', charges: [4], baseCharges: 4 },
    ],
  },
  {
    name: 'Staff of Frost',
    slot: 'held',
    description:
      'You have Resistance to Cold damage while you hold this staff. The staff has 10 charges. While ' +
      'holding it, you can cast Fog Cloud (1 charge), Ice Storm (4 charges), Wall of Ice (4 charges), or ' +
      'Cone of Cold (5 charges) from it, using your spell save DC. Regains 1d6 + 4 expended charges daily ' +
      'at dawn. If you expend the last charge, roll 1d20; on a 1, the staff turns to water and is destroyed.',
    charges: 10,
    activeActions: [
      { id: 'fog-cloud', spellKey: 'XPHB:Fog Cloud', cost: 'action', charges: [1], baseCharges: 1 },
      { id: 'ice-storm', spellKey: 'XPHB:Ice Storm', cost: 'action', charges: [4], baseCharges: 4 },
      { id: 'wall-of-ice', spellKey: 'XPHB:Wall of Ice', cost: 'action', charges: [4], baseCharges: 4 },
      {
        id: 'cone-of-cold',
        spellKey: 'XPHB:Cone of Cold',
        cost: 'action',
        charges: [5],
        baseCharges: 5,
      },
    ],
  },
  {
    name: 'Ring of Jumping',
    slot: 'ring',
    activeActions: [
      { id: 'jump', spellKey: 'XPHB:Jump', cost: 'bonus', selfOnly: true },
    ],
  },
  {
    name: 'Ring of Water Walking',
    slot: 'ring',
    activeActions: [
      { id: 'water-walk', spellKey: 'XPHB:Water Walk', cost: 'action', selfOnly: true },
    ],
  },
  {
    name: 'Boots of Levitation',
    slot: 'feet',
    activeActions: [
      { id: 'levitate', spellKey: 'XPHB:Levitate', cost: 'action', selfOnly: true },
    ],
  },
  {
    name: 'Ring of Telekinesis',
    slot: 'ring',
    activeActions: [{ id: 'telekinesis', spellKey: 'XPHB:Telekinesis', cost: 'action' }],
  },
  {
    name: 'Ring of Warmth',
    slot: 'ring',
    extra: { damageReduction: [{ damageType: 'cold', dice: '2d8' }] },
  },
  {
    name: 'Ring of Free Action',
    slot: 'ring',
    extra: {
      conditionImmunities: ['paralyzed', 'restrained'],
      immuneToSpeedReduction: true,
      ignoresDifficultTerrain: true,
    },
  },
  {
    name: 'Ring of Evasion',
    slot: 'ring',
    charges: 3,
    extra: {
      reactions: [
        {
          id: 'evasion',
          name: 'Evasion',
          hook: { kind: 'saveFailed', ability: 'dex' },
          effect: { kind: 'saveSuccess' },
          chargeCost: 1,
        },
      ],
    },
  },
  {
    name: 'Ring of Regeneration',
    slot: 'ring',
    byDesign: true,
  },
  {
    name: 'Ring of the Ram',
    slot: 'ring',
    charges: 3,
    activeActions: [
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
    ],
  },
  // Магические доспехи/щиты, партия 5 (простые).
  ...(
    [
      ['Black', 'acid', 'black'],
      ['Blue', 'lightning', 'blue'],
      ['Brass', 'fire', 'brass'],
      ['Bronze', 'lightning', 'bronze'],
      ['Copper', 'acid', 'copper'],
      ['Gold', 'fire', 'gold'],
      ['Green', 'poison', 'green'],
      ['Red', 'fire', 'red'],
      ['Silver', 'cold', 'silver'],
      ['White', 'cold', 'white'],
    ] as const
  ).map(([label, damage, color]) => ({
    name: `${label} Dragon Scale Mail`,
    slot: 'armor',
    description:
      'Dragon scale mail is made of the scales of one kind of dragon. While wearing this armor, you gain a +1 ' +
      `bonus to Armor Class, you have Advantage on saving throws against the Frightful Presence and breath weapons ` +
      `of dragons, and you have Resistance to ${damage} damage. Additionally, you can take a Magic action to ` +
      `magically discern the distance and direction to the closest ${color} dragon within 30 miles of you. This ` +
      'action can\'t be used again until the next dawn.',
  })),
  {
    name: 'Sentinel Shield',
    slot: 'shield',
    extra: {
      modifiers: [
        { target: 'initiative', mode: 'advantage' },
        { target: 'check', mode: 'advantage', filter: { skill: 'perception' } },
      ],
    },
  },
  {
    name: 'Spellguard Shield',
    slot: 'shield',
    extra: {
      modifiers: [
        { target: 'save', mode: 'advantage', filter: { magical: true } },
        { target: 'attack', mode: 'disadvantage', filter: { direction: 'against', weapon: false } },
      ],
    },
  },
  {
    name: 'Glamoured Studded Leather',
    slot: 'armor',
  },
  {
    name: 'Armor of Invulnerability',
    slot: 'armor',
    charges: 1,
    description:
      'You have Resistance to Bludgeoning, Piercing, and Slashing damage while you wear this armor. ' +
      'Metal Shell. You can take a Magic action to give yourself Immunity to Bludgeoning, Piercing, and ' +
      'Slashing damage for 10 minutes or until you are no longer wearing the armor. Once this property is ' +
      'used, it can\'t be used again until the next dawn.',
    activeActions: [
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
    ],
    extra: { skipRawImmunity: true },
  },
  {
    name: 'Shield of Expression',
    slot: 'shield',
  },
  // Партия 6: сложные щиты (пассивки/активные эффекты/реакции — общие подсистемы).
  {
    name: 'Animated Shield',
    slot: 'shield',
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
  },
  {
    name: 'Arrow-Catching Shield',
    slot: 'shield',
    // raw bonusAc +2 — это бонус ПРОТИВ дальнобойных атак, а не безусловный +2 AC.
    extra: {
      skipRawBonusAc: true,
      modifiers: [{ target: 'ac', mode: 'add', value: 2, filter: { attackType: 'ranged' } }],
      reactions: [
        {
          id: 'intercept',
          name: 'Intercept Attack',
          hook: { kind: 'allyHitByAttack', radiusFeet: 5 },
          effect: { kind: 'takeHit' },
        },
      ],
    },
  },
  {
    name: 'Shield of Missile Attraction',
    slot: 'shield',
    description:
      'You have resistance to damage from attacks made with Ranged weapons. Curse. This Shield is cursed. ' +
      'Attuning to it curses you until you are targeted by the Remove Curse spell or similar magic. Removing ' +
      'the Shield fails to end the curse on you. Whenever an attack with a Ranged weapon targets a creature ' +
      'within 10 feet of you, the curse causes you to become the target instead.',
    // Проклятие — текстом (решение владельца); сопротивление работает механикой.
    extra: {
      modifiers: [{ target: 'damage', mode: 'resistance', filter: { attackType: 'ranged', weapon: true } }],
    },
  },
  {
    name: 'Shield of the Cavalier',
    slot: 'shield',
    description:
      'While holding this Shield, you have a +2 bonus to AC. This bonus is in addition to the Shield\'s normal ' +
      'bonus to AC. The Shield has the following additional properties that you can use while holding it. ' +
      'Forceful Bash. When you take the Attack action, you can make one of the attack rolls using the Shield ' +
      'against a target within 5 feet of yourself. Apply your Proficiency Bonus and Strength modifier to the ' +
      'attack roll. On a hit, the Shield deals Force damage to the target equal to 2d6 + 2 plus your Strength ' +
      'modifier, and if the target is a creature, you can push it up to 10 feet directly away from yourself. ' +
      'If the creature is your size or smaller, you can also knock it down, giving it the Prone condition. ' +
      'Protective Field. As a Reaction, when you or an ally you can see within 5 feet of you is targeted by ' +
      'an attack or makes a saving throw against an area of effect, you can use the Shield to create an ' +
      'immobile 5-foot Emanation originating from you. When the Emanation appears, any creatures or objects ' +
      'not fully contained within it are pushed into the nearest unoccupied spaces outside it. The attack or ' +
      'area of effect that triggered the Reaction has no effect on creatures and objects inside the Emanation, ' +
      'which lasts as long as you maintain Concentration, up to 1 minute. Nothing can pass into or out of the ' +
      'Emanation. A creature or object inside the Emanation can\'t be damaged by attacks or effects originating ' +
      'from outside, nor can a creature inside the Emanation damage anything outside it. Once this property is ' +
      'used, it can\'t be used again until the next dawn.',
    activeActions: [
      {
        id: 'forceful-bash',
        labelKey: 'forcefulBash',
        cost: 'action',
        automation: {
          resolution: 'attack',
          attack: { rangeType: 'melee' },
          attackAbility: 'str',
          damage: { dice: '2d6+2', types: ['force'], abilityMod: true },
          force: { kind: 'push', feet: 10, proneIfSizeAtMostSource: true },
          targeting: { kind: 'creature', range: 5 },
        },
      },
    ],
  },
  // Партия 7: жезлы-скипетры и жезл (простые + оружейные посохи).
  ...(['+1 Rod of the Pact Keeper', '+2 Rod of the Pact Keeper', '+3 Rod of the Pact Keeper'] as const).map(
    (name) => ({
      name,
      slot: 'held',
      charges: 1,
      activeActions: [
        {
          id: 'regain-slot',
          labelKey: 'regainSlot',
          cost: 'action',
          charges: [1],
          utility: 'restoreSpellSlot',
        },
      ],
    })
  ),
  {
    name: 'Wand of Paralysis',
    slot: 'held',
    activeActions: [
      {
        id: 'paralyze',
        labelKey: 'paralyze',
        cost: 'action',
        charges: [1],
        dc: 15,
        automation: {
          resolution: 'save',
          save: { ability: 'con' },
          effects: [
            {
              name: 'Wand of Paralysis',
              duration: { type: 'untilSave', ability: 'con', dc: 0, timing: 'end' },
              conditions: ['paralyzed'],
              modifiers: [],
              to: 'targets',
            },
          ],
          targeting: { kind: 'creature', range: 60 },
        },
      },
    ],
  },
  {
    name: 'Dwarven Thrower',
    slot: 'held',
    description:
      'You gain a +3 bonus to attack rolls and damage rolls made with this magic weapon. It has the Thrown property ' +
      'with a normal range of 20 feet and a long range of 60 feet. When you hit with a ranged attack using this ' +
      'weapon, it deals an extra 1d8 Force damage, or an extra 2d8 Force damage if the target is a Giant. Immediately ' +
      'after hitting or missing, the weapon flies back to your hand.',
    // Бросковое 20/60 с возвратом, +3 и магия — из raw (range/Thrown, bonusWeapon, возврат в тексте).
    weapon: { weaponKey: 'XPHB:Warhammer' },
    extra: {
      modifiers: [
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
      ],
    },
  },
  {
    name: 'Staff of Striking',
    slot: 'held',
    weapon: { weaponKey: 'XPHB:Quarterstaff', magic: true },
    onHit: [
      {
        id: 'strike',
        name: 'Staff of Striking',
        charges: [1, 2, 3],
        damage: { dice: '1d6', damageType: 'force', perCharge: true },
      },
    ],
  },
  {
    name: 'Staff of Withering',
    slot: 'held',
    weapon: { weaponKey: 'XPHB:Quarterstaff', magic: true },
    onHit: [
      {
        id: 'wither',
        name: 'Staff of Withering',
        charges: [1],
        damage: { dice: '2d10', damageType: 'necrotic' },
        save: {
          ability: 'con',
          dc: 15,
          onFail: {
            name: 'Staff of Withering',
            duration: { type: 'rounds', rounds: 600 },
            modifiers: [
              { target: 'check', mode: 'disadvantage', filter: { ability: 'str' } },
              { target: 'check', mode: 'disadvantage', filter: { ability: 'con' } },
              { target: 'save', mode: 'disadvantage', filter: { ability: 'str' } },
              { target: 'save', mode: 'disadvantage', filter: { ability: 'con' } },
            ],
          },
        },
      },
    ],
  },
  {
    name: 'Staff of the Python',
    slot: 'held',
    activeActions: [
      {
        id: 'summon',
        labelKey: 'throwStaff',
        cost: 'action',
        summon: { creature: 'XMM:Giant Constrictor Snake', rangeFeet: 10, cooldownRounds: 600 },
      },
      { id: 'revert', labelKey: 'revertStaff', cost: 'bonus', revertSummon: 'summon' },
    ],
  },
  {
    name: 'Staff of the Woodlands',
    slot: 'held',
    description:
      'This staff has 6 charges and can be wielded as a magic Quarterstaff that grants a +2 bonus to attack rolls and ' +
      'damage rolls made with it. While holding it, you have a +2 bonus to spell attack rolls. Spells. While holding ' +
      'the staff, you can cast one of the spells on the following table from it, using your spell save DC: ' +
      'Animal Friendship (1 charge), Speak with Animals (1 charge), Barkskin (2 charges), Locate Animals or Plants ' +
      '(2 charges), Pass without Trace (2 charges), Speak with Plants (3 charges), Awaken (5 charges), Wall of Thorns ' +
      '(6 charges). Tree Form. You can take a Magic action to plant one end of the staff in earth in an unoccupied ' +
      'space and expend 1 charge to transform the staff into a healthy tree. The tree is 60 feet tall and has a ' +
      '5-foot-diameter trunk, and its branches at the top spread out in a 20-foot radius. The tree appears ordinary ' +
      'but radiates a faint aura of Transmutation magic that can be discerned with the Detect Magic spell. While ' +
      'touching the tree and using a Magic action, you return the staff to its normal form. Any creature in the tree ' +
      'falls when the tree reverts to a staff. Regaining Charges. The staff regains 1d6 expended charges daily at ' +
      'dawn. If you expend the last charge, roll 1d20. On a 1, the staff loses its properties and becomes a ' +
      'nonmagical Quarterstaff.',
    weapon: { weaponKey: 'XPHB:Quarterstaff', magic: true },
    activeActions: [
      { id: 'animal-friendship', spellKey: 'XPHB:Animal Friendship', cost: 'action', charges: [1] },
      { id: 'speak-with-animals', spellKey: 'XPHB:Speak with Animals', cost: 'action', charges: [1] },
      { id: 'barkskin', spellKey: 'XPHB:Barkskin', cost: 'action', charges: [2], baseCharges: 2 },
      { id: 'locate-animals-or-plants', spellKey: 'XPHB:Locate Animals or Plants', cost: 'action', charges: [2], baseCharges: 2 },
      { id: 'pass-without-trace', spellKey: 'XPHB:Pass without Trace', cost: 'action', charges: [2], baseCharges: 2 },
      { id: 'speak-with-plants', spellKey: 'XPHB:Speak with Plants', cost: 'action', charges: [3], baseCharges: 3 },
      { id: 'awaken', spellKey: 'XPHB:Awaken', cost: 'action', charges: [5], baseCharges: 5 },
      { id: 'wall-of-thorns', spellKey: 'XPHB:Wall of Thorns', cost: 'action', charges: [6], baseCharges: 6 },
      { id: 'tree-form', labelKey: 'treeForm', cost: 'action', charges: [1], byDesign: true },
    ],
  },
  {
    name: 'Staff of Thunder and Lightning',
    slot: 'held',
    description:
      'This staff can be wielded as a magic Quarterstaff that grants a +2 bonus to attack rolls and damage rolls made ' +
      'with it. It also has the following additional properties. Once one of these properties is used, it can\'t be ' +
      'used again until the next dawn. Lightning. When you hit with a melee attack using the staff, you can cause the ' +
      'target to take an extra 2d6 Lightning damage (no action required). Thunder. When you hit with a melee attack ' +
      'using the staff, you can cause the staff to emit a crack of thunder audible out to 300 feet (no action ' +
      'required). The target you hit must succeed on a 17 Constitution saving throw or have the Stunned condition ' +
      'until the end of your next turn. Thunder and Lightning. Immediately after you hit with a melee attack using ' +
      'the staff, you can take a Bonus Action to use the Lightning and Thunder properties (see above) at the same ' +
      'time. Doing so doesn\'t expend the daily use of those properties, only the use of this one. Lightning Strike. ' +
      'You can take a Magic action to cause a bolt of lightning to leap from the staff\'s tip in a Line that is 5 ' +
      'feet wide and 120 feet long. Each creature in that Line makes a 17 Dexterity saving throw, taking 9d6 ' +
      'Lightning damage on a failed save or half as much damage on a successful one. Thunderclap. You can take a ' +
      'Magic action to cause the staff to produce a thunderclap audible out to 600 feet. Every creature within a ' +
      '60-foot Emanation originating from you makes a 17 Constitution saving throw. On a failed save, a creature ' +
      'takes 2d6 Thunder damage and has the Deafened condition for 1 minute. On a successful save, a creature takes ' +
      'half as much damage only.',
    weapon: { weaponKey: 'XPHB:Quarterstaff', magic: true },
    uses: [
      { id: 'lightning', name: 'Lightning' },
      { id: 'thunder', name: 'Thunder' },
      { id: 'thunder-lightning', name: 'Thunder and Lightning' },
      { id: 'lightning-strike', name: 'Lightning Strike' },
      { id: 'thunderclap', name: 'Thunderclap' },
    ],
    onHit: [
      {
        id: 'lightning',
        name: 'Lightning',
        use: 'lightning',
        damage: { dice: '2d6', damageType: 'lightning' },
      },
      {
        id: 'thunder',
        name: 'Thunder',
        use: 'thunder',
        save: {
          ability: 'con',
          dc: 17,
          onFail: { name: 'Thunder', duration: { type: 'rounds', rounds: 2 }, conditions: ['stunned'] },
        },
      },
      {
        id: 'thunder-lightning',
        name: 'Thunder and Lightning',
        use: 'thunder-lightning',
        bonusAction: true,
        damage: { dice: '2d6', damageType: 'lightning' },
        save: {
          ability: 'con',
          dc: 17,
          onFail: { name: 'Thunder and Lightning', duration: { type: 'rounds', rounds: 2 }, conditions: ['stunned'] },
        },
      },
    ],
    activeActions: [
      {
        id: 'lightning-strike',
        labelKey: 'lightningStrike',
        cost: 'action',
        use: 'lightning-strike',
        dc: 17,
        automation: {
          resolution: 'save',
          save: { ability: 'dex', half: true },
          damage: { dice: '9d6', types: ['lightning'] },
          targeting: {
            kind: 'area',
            range: 120,
            area: { shape: 'line', size: 120, width: 5 },
          },
        },
      },
      {
        id: 'thunderclap',
        labelKey: 'thunderclap',
        cost: 'action',
        use: 'thunderclap',
        dc: 17,
        automation: {
          resolution: 'save',
          save: { ability: 'con', half: true },
          damage: { dice: '2d6', types: ['thunder'] },
          effects: [
            {
              name: 'Thunderclap',
              duration: { type: 'rounds', rounds: 10 },
              conditions: ['deafened'],
              modifiers: [],
              to: 'targets',
            },
          ],
          autoTargets: { feet: 60, side: 'any' },
          targeting: { kind: 'self' },
        },
      },
    ],
  },
];

const HEALING_POTIONS: CuratedItem[] = [
  { name: 'Potion of Healing', consumable: 'potion', use: { cost: 'bonus', heal: '2d4 + 2' } },
  { name: 'Potion of Greater Healing', consumable: 'potion', use: { cost: 'bonus', heal: '4d4 + 4' } },
  { name: 'Potion of Superior Healing', consumable: 'potion', use: { cost: 'bonus', heal: '8d4 + 8' } },
  { name: 'Potion of Supreme Healing', consumable: 'potion', use: { cost: 'bonus', heal: '10d4 + 20' } },
];

const RESISTANCE_POTIONS: CuratedItem[] = [
  ['Acid', 'acid'],
  ['Cold', 'cold'],
  ['Fire', 'fire'],
  ['Force', 'force'],
  ['Lightning', 'lightning'],
  ['Necrotic', 'necrotic'],
  ['Poison', 'poison'],
  ['Psychic', 'psychic'],
  ['Radiant', 'radiant'],
  ['Thunder', 'thunder'],
].map(([label, damageType]) => ({
  name: `Potion of ${label} Resistance`,
  consumable: 'potion',
  description: `When you drink this potion, you have Resistance to ${damageType} damage for 1 hour.`,
  use: {
    cost: 'bonus',
    effect: {
      durationRounds: 600,
      modifiers: [{ target: 'damage', mode: 'resistance', filter: { damageType } }],
    },
  },
}));

const GIANT_STRENGTH_POTIONS: CuratedItem[] = [
  ['Hill', 21],
  ['Frost', 23],
  ['Stone', 23],
  ['Fire', 25],
  ['Cloud', 27],
  ['Storm', 29],
].map(([label, str]) => ({
  name: `Potion of ${label} Giant Strength`,
  consumable: 'potion',
  use: {
    cost: 'bonus',
    effect: {
      durationRounds: 600,
      abilitySet: { str: str as number },
    },
  },
}));

const UTILITY_POTIONS: CuratedItem[] = [
  {
    name: 'Potion of Speed',
    consumable: 'potion',
    use: {
      cost: 'bonus',
      spellEffect: { spellKey: 'XPHB:Haste', durationRounds: 10, stripOnEnd: true },
    },
  },
  {
    name: 'Potion of Flying',
    consumable: 'potion',
    use: {
      cost: 'bonus',
      spellEffect: { spellKey: 'XPHB:Fly', durationRounds: 600 },
    },
  },
  {
    name: 'Potion of Greater Invisibility',
    consumable: 'potion',
    use: {
      cost: 'bonus',
      spellEffect: { spellKey: 'XPHB:Greater Invisibility', durationRounds: 600 },
    },
  },
  {
    name: 'Potion of Invisibility',
    consumable: 'potion',
    use: {
      cost: 'bonus',
      effect: {
        durationRounds: 600,
        conditions: ['invisible'],
        triggers: [
          { on: 'ownAttackRoll', endEffect: true },
          { on: 'ownSpellCast', endEffect: true },
          { on: 'ownDamageDealt', endEffect: true },
        ],
      },
    },
  },
  {
    name: 'Potion of Heroism',
    consumable: 'potion',
    use: {
      cost: 'bonus',
      effect: {
        durationRounds: 600,
        tempHp: 10,
        modifiers: [
          { target: 'attack', mode: 'add', value: '1d4' },
          { target: 'save', mode: 'add', value: '1d4' },
        ],
      },
    },
  },
  {
    name: 'Potion of Invulnerability',
    consumable: 'potion',
    use: {
      cost: 'bonus',
      effect: {
        durationRounds: 10,
        modifiers: [{ target: 'damage', mode: 'resistance' }],
      },
    },
  },
  {
    name: 'Potion of Pugilism',
    consumable: 'potion',
    use: {
      cost: 'bonus',
      effect: {
        durationRounds: 100,
        modifiers: [{ target: 'damage', mode: 'add', value: '1d6force', filter: { unarmed: true } }],
      },
    },
  },
  {
    name: 'Potion of Fire Breath',
    consumable: 'potion',
    use: {
      cost: 'bonus',
      effect: {
        durationRounds: 600,
        charges: { count: 3 },
        fixedDc: 13,
        actions: [
          {
            id: 'breath',
            name: 'Выдох огнём',
            cost: 'bonus',
            def: {
              key: 'XDMG:Potion of Fire Breath:breath',
              name: 'Выдох огнём',
              resolution: 'save',
              save: { ability: 'dex', half: true },
              damage: { dice: '4d6', types: ['fire'] },
              targeting: { kind: 'creature', range: 30 },
            },
          },
        ],
      },
    },
  },
];

const SPECIAL_POTIONS: CuratedItem[] = [
  {
    name: 'Elixir of Health',
    consumable: 'potion',
    use: {
      cost: 'bonus',
      endsConditions: ['blinded', 'deafened', 'paralyzed', 'poisoned'],
    },
  },
  {
    name: 'Potion of Poison',
    consumable: 'potion',
    use: {
      cost: 'bonus',
      damage: { dice: '4d6', damageType: 'poison' },
      save: {
        ability: 'con',
        dc: 13,
        onFail: { durationRounds: 600, conditions: ['poisoned'] },
      },
    },
  },
  {
    name: 'Potion of Vitality',
    consumable: 'potion',
    use: {
      cost: 'bonus',
      endsConditions: ['exhaustion', 'poisoned'],
      effect: { durationRounds: 14400, modifiers: [], maximizeHitDice: true },
    },
  },
];

const GRENADES: CuratedItem[] = [
  {
    name: 'Fragmentation Grenade',
    consumable: 'grenade',
    description:
      'As an action, you can throw a grenade at a point up to 60 feet away. The grenade explodes in a ' +
      '20-foot-radius Sphere. Each creature in the Sphere makes a DC 15 Dexterity saving throw, taking ' +
      '5d6 Piercing damage on a failed save or half as much damage on a successful one.',
    use: {
      cost: 'action',
      throw: {
        rangeFeet: 60,
        area: { shape: 'sphere', size: 20 },
        save: { ability: 'dex', dc: 15, half: true },
        damage: { dice: '5d6', types: ['piercing'] },
      },
    },
  },
  {
    name: 'Smoke Grenade',
    consumable: 'grenade',
    description:
      'As an action, you can throw a grenade at a point up to 60 feet away. The grenade explodes in a ' +
      '20-foot-radius Sphere, creating an area Heavily Obscured by smoke for 1 minute. A strong wind ' +
      'disperses the smoke.',
    use: {
      cost: 'action',
      throw: {
        rangeFeet: 60,
        area: { shape: 'sphere', size: 20 },
        zone: { durationRounds: 10, flags: { obscured: 'heavy' }, name: 'Smoke Grenade' },
      },
    },
  },
];

const CONSUMABLES: CuratedItem[] = [
  ...HEALING_POTIONS,
  ...RESISTANCE_POTIONS,
  ...GIANT_STRENGTH_POTIONS,
  ...UTILITY_POTIONS,
  ...SPECIAL_POTIONS,
  ...GRENADES,
];

const RARITIES = new Set(['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact']);

/** Стандартная (немагическая) броня XPHB: паспорт AC в `armor`, без механик. */
const STANDARD_ARMOR: string[] = [
  'Padded Armor',
  'Leather Armor',
  'Studded Leather Armor',
  'Hide Armor',
  'Chain Shirt',
  'Scale Mail',
  'Breastplate',
  'Half Plate Armor',
  'Ring Mail',
  'Chain Mail',
  'Splint Armor',
  'Plate Armor',
  'Shield',
];

interface RawBaseItem {
  name?: string;
  source?: string;
  type?: string;
  ac?: number;
  strength?: string;
  stealth?: boolean;
  rarity?: string;
}

function standardArmorItem(raw: RawBaseItem) {
  const name = raw.name ?? '';
  const type = (raw.type ?? '').split('|')[0];
  const category =
    type === 'LA' ? 'light' : type === 'MA' ? 'medium' : type === 'HA' ? 'heavy' : type === 'S' ? 'shield' : '';
  if (!category) throw new Error(`Неизвестная категория брони ${name}: ${raw.type}`);
  const baseAc = Number(raw.ac) || 0;
  const dexMax = category === 'medium' ? 2 : undefined;
  const strength = bonus(raw.strength);
  const stealthDisadvantage = raw.stealth === true;
  const armor = {
    category,
    baseAc,
    ...(dexMax !== undefined ? { dexMax } : {}),
    ...(strength !== undefined ? { strength } : {}),
    ...(stealthDisadvantage ? { stealthDisadvantage: true } : {}),
  };
  const label =
    category === 'shield'
      ? `Shield: +${baseAc} bonus to Armor Class while held in one hand.`
      : category === 'light'
        ? `Light armor. Armor Class ${baseAc} + Dexterity modifier.${stealthDisadvantage ? ' Stealth: disadvantage.' : ''}`
        : category === 'medium'
          ? `Medium armor. Armor Class ${baseAc} + Dexterity modifier (maximum 2).${stealthDisadvantage ? ' Stealth: disadvantage.' : ''}`
          : `Heavy armor. Armor Class ${baseAc}.${strength !== undefined ? ` Strength ${strength} required.` : ''}${stealthDisadvantage ? ' Stealth: disadvantage.' : ''}`;
  return {
    key: `XPHB:${name}`,
    name,
    source: 'XPHB',
    rarity: 'common',
    slot: category === 'shield' ? 'shield' : 'armor',
    description: label,
    mechanics: {},
    armor,
    standard: true,
  };
}

interface RawItem {
  name?: string;
  source?: string;
  rarity?: string;
  type?: string;
  ac?: number;
  stealth?: boolean;
  strength?: string;
  bonusAc?: string;
  bonusSavingThrow?: string;
  bonusAbilityCheck?: string;
  bonusSpellAttack?: string;
  bonusSpellSaveDc?: string;
  resist?: string[];
  immune?: string[];
  conditionImmune?: string[];
  charges?: number;
  bonusWeapon?: string;
  range?: string;
  property?: unknown;
  critThreshold?: number;
  ability?: { static?: Record<string, number> };
  entries?: unknown[];
}

/** Паспорт доспеха/щита из типа и полей raw-записи 5e.tools (LA/MA/HA/S). */
function armorFromRaw(raw: RawItem) {
  const type = (raw.type ?? '').split('|')[0];
  const category = type === 'LA' ? 'light' : type === 'MA' ? 'medium' : type === 'HA' ? 'heavy' : type === 'S' ? 'shield' : '';
  if (!category) return undefined;
  const baseAc = Number(raw.ac) || 0;
  const strength = bonus(raw.strength);
  return {
    category,
    baseAc,
    ...(category === 'medium' ? { dexMax: 2 } : {}),
    ...(strength !== undefined ? { strength } : {}),
    ...(raw.stealth === true ? { stealthDisadvantage: true } : {}),
  };
}

function stripTags(value: string): string {
  return value
    .replace(/\{@\w+\s+([^}|]+)(?:\|[^}]*)?\}/g, '$1')
    .replace(/\{#[^}]+\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function entriesText(entries: unknown[] | undefined): string {
  return (entries ?? [])
    .filter((entry): entry is string => typeof entry === 'string')
    .map(stripTags)
    .filter(Boolean)
    .join(' ');
}

/** Все строки записей 5e.tools, включая вложенные `entries`/`items` (для поиска свойств в тексте). */
function collectEntryStrings(entries: unknown[] | undefined, out: string[] = []): string[] {
  for (const entry of entries ?? []) {
    if (typeof entry === 'string') {
      const text = stripTags(entry);
      if (text) out.push(text);
    } else if (Array.isArray(entry)) {
      collectEntryStrings(entry, out);
    } else if (entry && typeof entry === 'object') {
      const obj = entry as { entries?: unknown[]; items?: unknown[] };
      if (Array.isArray(obj.entries)) collectEntryStrings(obj.entries, out);
      if (Array.isArray(obj.items)) collectEntryStrings(obj.items, out);
    }
  }
  return out;
}

/** Дистанции из строки `normal/long` (5e.tools). */
function parseRangePair(value: string | undefined): { normal: number; long: number } | undefined {
  const [normal, long] = (value ?? '').split('/').map((v) => Number(v));
  if (!Number.isFinite(normal) || normal! <= 0) return undefined;
  return {
    normal: Math.round(normal!),
    long: Number.isFinite(long) && long! > 0 ? Math.round(long!) : 0,
  };
}

/** Возврат в руку после броска (Dwarven Thrower, Whelm, Quarterstaff of the Acrobat, …). */
const RETURNING_RE = /\b(?:flies|reappears|returns?)\b[^.]{0,40}\b(?:to|in) your hand/i;

function bonus(value: unknown): number | undefined {
  const match = /^([+-]?\d+)$/.exec(String(value ?? '').trim());
  return match ? Number(match[1]) : undefined;
}

function describe(raw: RawItem, curated: CuratedItem): string {
  if (curated.description) return curated.description;
  const entries = raw.entries ?? [];
  if (entries.length === 1 && typeof entries[0] === 'string' && entries[0].startsWith('{#itemEntry Ring of Resistance')) {
    const type = raw.resist?.[0] ?? 'one chosen';
    return `You have Resistance to ${type} damage while wearing this ring.`;
  }
  return entriesText(entries);
}

function buildItem(raw: RawItem, curated: CuratedItem) {
  const name = raw.name ?? curated.name;
  const modifiers: ItemModifier[] = [];
  const ac = curated.extra?.skipRawBonusAc ? undefined : bonus(raw.bonusAc);
  if (ac !== undefined) modifiers.push({ target: 'ac', mode: 'add', value: ac });
  const save = bonus(raw.bonusSavingThrow);
  if (save !== undefined) modifiers.push({ target: 'save', mode: 'add', value: save });
  const check = bonus(raw.bonusAbilityCheck);
  if (check !== undefined) modifiers.push({ target: 'check', mode: 'add', value: check });
  const spellAttack = bonus(raw.bonusSpellAttack);
  if (spellAttack !== undefined) modifiers.push({ target: 'spellAttack', mode: 'add', value: spellAttack });
  const spellDc = bonus(raw.bonusSpellSaveDc);
  if (spellDc !== undefined) modifiers.push({ target: 'spellDc', mode: 'add', value: spellDc });
  for (const type of raw.resist ?? []) {
    modifiers.push({ target: 'damage', mode: 'resistance', filter: { damageType: type } });
  }
  if (!curated.extra?.skipRawImmunity) {
    for (const type of raw.immune ?? []) {
      modifiers.push({ target: 'damage', mode: 'immunity', filter: { damageType: type } });
    }
  }
  for (const mod of curated.extra?.modifiers ?? []) modifiers.push(structuredClone(mod));
  // Пассивная механика — один декларативный эффект в общем формате (AutomationEffect).
  const effect: Record<string, unknown> = {};
  if (modifiers.length) effect.modifiers = modifiers;
  const abilitySet: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw.ability?.static ?? {})) {
    if (['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(key) && Number.isFinite(value)) {
      abilitySet[key] = Math.round(value);
    }
  }
  if (Object.keys(abilitySet).length) effect.abilitySet = abilitySet;
  const conditionImmunities = [...new Set([...(curated.extra?.conditionImmunities ?? []), ...(raw.conditionImmune ?? [])])];
  if (conditionImmunities.length) effect.conditionImmunities = conditionImmunities;
  if (curated.extra?.senseBonus?.length) effect.senseBonus = structuredClone(curated.extra.senseBonus);
  if (curated.extra?.damageReduction?.length) {
    effect.triggers = curated.extra.damageReduction.map((entry) => ({
      on: 'damaged',
      reduce: { dice: entry.dice, types: [entry.damageType] },
    }));
  }
  if (curated.extra?.immuneToSpeedReduction) effect.immuneToSpeedReduction = true;
  if (curated.extra?.ignoresDifficultTerrain) effect.ignoresDifficultTerrain = true;
  const mechanics: Record<string, unknown> = {};
  if (Object.keys(effect).length) mechanics.effects = [effect];
  if (curated.extra?.abilityBonus) mechanics.abilityBonus = structuredClone(curated.extra.abilityBonus);
  if (curated.extra?.reactions?.length) mechanics.reactions = structuredClone(curated.extra.reactions);
  const charges = raw.charges ?? curated.charges;
  const armor = armorFromRaw(raw);
  const weaponBonus = curated.weapon ? (curated.weapon.bonus ?? bonus(raw.bonusWeapon)) : undefined;
  const thrownRange = curated.weapon ? (curated.weapon.thrown ?? parseRangePair(raw.range)) : undefined;
  const returning =
    curated.weapon?.returning ?? (curated.weapon ? RETURNING_RE.test(collectEntryStrings(raw.entries).join(' ')) : false);
  const critThreshold =
    curated.weapon?.critThreshold ??
    (curated.weapon && typeof raw.critThreshold === 'number' ? raw.critThreshold : undefined);
  const weapon = curated.weapon
    ? {
        weaponKey: curated.weapon.weaponKey,
        ...(weaponBonus !== undefined ? { bonus: weaponBonus } : {}),
        ...(curated.weapon.magic !== false ? { magic: true } : {}),
        ...(thrownRange ? { thrown: thrownRange } : {}),
        ...(returning ? { returning: true } : {}),
        ...(critThreshold !== undefined ? { critThreshold } : {}),
      }
    : undefined;
  return {
    key: `${SOURCE}:${name}`,
    name,
    source: SOURCE,
    rarity: raw.rarity && RARITIES.has(raw.rarity) ? raw.rarity : 'uncommon',
    ...(curated.slot ? { slot: curated.slot } : {}),
    ...(curated.consumable ? { consumable: curated.consumable } : {}),
    description: describe(raw, curated),
    mechanics,
    ...(armor ? { armor } : {}),
    ...(charges ? { charges } : {}),
    ...(weapon ? { weapon } : {}),
    ...(curated.uses?.length ? { uses: structuredClone(curated.uses) } : {}),
    ...(curated.onHit?.length ? { onHit: structuredClone(curated.onHit) } : {}),
    ...(curated.activeActions?.length ? { activeActions: structuredClone(curated.activeActions) } : {}),
    ...(curated.use ? { use: structuredClone(curated.use) } : {}),
    ...(curated.byDesign ? { byDesign: true } : {}),
  };
}

async function main() {
  const url = `${BASE}/items.json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Не удалось скачать ${url}: ${res.status} ${res.statusText}`);
  const data = (await res.json()) as { item?: RawItem[]; itemGroup?: RawItem[] };
  const all = [...(data.item ?? []), ...(data.itemGroup ?? [])];
  const curatedAll = [...CURATED, ...CONSUMABLES];
  const items = curatedAll.map((curated) => {
    const raw = all.find((entry) => entry.name === curated.name && entry.source === SOURCE);
    if (!raw) throw new Error(`В ${url} нет ${SOURCE}:${curated.name}`);
    return buildItem(raw, curated);
  });
  const baseUrl = `${BASE}/items-base.json`;
  const baseRes = await fetch(baseUrl);
  if (!baseRes.ok) throw new Error(`Не удалось скачать ${baseUrl}: ${baseRes.status} ${baseRes.statusText}`);
  const baseData = (await baseRes.json()) as { baseitem?: RawBaseItem[] };
  const standardArmors = STANDARD_ARMOR.map((name) => {
    const raw = (baseData.baseitem ?? []).find((entry) => entry.name === name && entry.source === 'XPHB');
    if (!raw) throw new Error(`В ${baseUrl} нет XPHB:${name}`);
    return standardArmorItem(raw);
  });

  const output = {
    attribution:
      'SRD 5.2 content © Wizards of the Coast LLC, licensed under CC-BY-4.0. ' +
      'Starter catalog of items: XDMG magic items (passive items, charged item actions, potions and grenades) ' +
      'and XPHB standard armor/shield.',
    count: items.length + standardArmors.length,
    items: [...items, ...standardArmors],
  };

  const dir = dirname(fileURLToPath(import.meta.url));
  const outPath = resolve(dir, '../shared/src/data/items.json');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(output));
  console.log(`Записано ${output.count} предметов → ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
