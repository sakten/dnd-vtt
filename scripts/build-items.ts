import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ItemUseDef } from 'shared/domain';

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

interface ActiveAction {
  id: string;
  spellKey?: string;
  cost: 'action' | 'bonus' | 'free';
  charges?: number[];
  dc?: number;
  attack?: number;
  effect?: 'invisibility' | 'endInvisibility';
}

interface CuratedItem {
  name: string;
  slot?: string;
  consumable?: 'potion' | 'grenade';
  use?: ItemUseDef;
  extra?: {
    modifiers?: ItemModifier[];
    senseBonus?: { type: string; range: number }[];
  };
  description?: string;
  charges?: number;
  activeActions?: ActiveAction[];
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
  { name: 'Ring of Lightning Resistance', slot: 'ring' },
  { name: 'Ring of Acid Resistance', slot: 'ring' },
  { name: 'Ring of Thunder Resistance', slot: 'ring' },
  { name: 'Ring of Psychic Resistance', slot: 'ring' },
  { name: 'Ring of Necrotic Resistance', slot: 'ring' },
  { name: 'Ring of Radiant Resistance', slot: 'ring' },
  { name: 'Headband of Intellect', slot: 'head' },
  { name: 'Amulet of Health', slot: 'neck' },
  { name: 'Gauntlets of Ogre Power', slot: 'hands' },
  { name: 'Belt of Hill Giant Strength', slot: 'belt' },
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
      { id: 'invisibility', cost: 'action', effect: 'invisibility' },
      { id: 'end-invisibility', cost: 'bonus', effect: 'endInvisibility' },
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
  ...GRENADES,
];

const RARITIES = new Set(['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact']);

interface RawItem {
  name?: string;
  source?: string;
  rarity?: string;
  bonusAc?: string;
  bonusSavingThrow?: string;
  bonusAbilityCheck?: string;
  resist?: string[];
  immune?: string[];
  conditionImmune?: string[];
  charges?: number;
  ability?: { static?: Record<string, number> };
  entries?: unknown[];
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
  const ac = bonus(raw.bonusAc);
  if (ac !== undefined) modifiers.push({ target: 'ac', mode: 'add', value: ac });
  const save = bonus(raw.bonusSavingThrow);
  if (save !== undefined) modifiers.push({ target: 'save', mode: 'add', value: save });
  const check = bonus(raw.bonusAbilityCheck);
  if (check !== undefined) modifiers.push({ target: 'check', mode: 'add', value: check });
  for (const type of raw.resist ?? []) {
    modifiers.push({ target: 'damage', mode: 'resistance', filter: { damageType: type } });
  }
  for (const type of raw.immune ?? []) {
    modifiers.push({ target: 'damage', mode: 'immunity', filter: { damageType: type } });
  }
  for (const mod of curated.extra?.modifiers ?? []) modifiers.push(structuredClone(mod));
  const mechanics: Record<string, unknown> = {};
  if (modifiers.length) mechanics.modifiers = modifiers;
  const abilitySet: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw.ability?.static ?? {})) {
    if (['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(key) && Number.isFinite(value)) {
      abilitySet[key] = Math.round(value);
    }
  }
  if (Object.keys(abilitySet).length) mechanics.abilitySet = abilitySet;
  if (raw.conditionImmune?.length) mechanics.conditionImmunities = [...raw.conditionImmune];
  if (curated.extra?.senseBonus?.length) mechanics.senseBonus = structuredClone(curated.extra.senseBonus);
  const charges = raw.charges ?? curated.charges;
  return {
    key: `${SOURCE}:${name}`,
    name,
    source: SOURCE,
    rarity: raw.rarity && RARITIES.has(raw.rarity) ? raw.rarity : 'uncommon',
    ...(curated.slot ? { slot: curated.slot } : {}),
    ...(curated.consumable ? { consumable: curated.consumable } : {}),
    description: describe(raw, curated),
    mechanics,
    ...(charges ? { charges } : {}),
    ...(curated.activeActions?.length ? { activeActions: structuredClone(curated.activeActions) } : {}),
    ...(curated.use ? { use: structuredClone(curated.use) } : {}),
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

  const output = {
    attribution:
      'SRD 5.2 content © Wizards of the Coast LLC, licensed under CC-BY-4.0. ' +
      'Starter catalog of magic items (XDMG): passive items, charged item actions, potions and grenades.',
    count: items.length,
    items,
  };

  const dir = dirname(fileURLToPath(import.meta.url));
  const outPath = resolve(dir, '../shared/src/data/items.json');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(output));
  console.log(`Записано ${items.length} предметов → ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
