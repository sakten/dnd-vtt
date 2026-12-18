import type { ItemDef } from 'shared/domain';

/** Арты предметов: зелья/гранаты и магические предметы (SVG в `client/public/items`). */
const ITEM_ART: Record<string, string> = {
  'XDMG:Potion of Healing': '/items/potions/potion-of-healing.svg',
  'XDMG:Potion of Greater Healing': '/items/potions/potion-of-greater-healing.svg',
  'XDMG:Potion of Superior Healing': '/items/potions/potion-of-superior-healing.svg',
  'XDMG:Potion of Supreme Healing': '/items/potions/potion-of-supreme-healing.svg',
  'XDMG:Fragmentation Grenade': '/items/grenades/fragmentation-grenade.svg',
  'XDMG:Smoke Grenade': '/items/grenades/smoke-grenade.svg',
  'XDMG:Cloak of Protection': '/items/magic/cloak-of-protection.svg',
  'XDMG:Ring of Protection': '/items/magic/ring-of-protection.svg',
  'XDMG:Stone of Good Luck': '/items/magic/stone-of-good-luck.svg',
  'XDMG:Boots of Elvenkind': '/items/magic/boots-of-elvenkind.svg',
  'XDMG:Eyes of the Eagle': '/items/magic/eyes-of-the-eagle.svg',
  'XDMG:Periapt of Proof against Poison': '/items/magic/periapt-of-proof-against-poison.svg',
  'XDMG:Mantle of Spell Resistance': '/items/magic/mantle-of-spell-resistance.svg',
  'XDMG:Ring of Fire Resistance': '/items/magic/ring-of-fire-resistance.svg',
  'XDMG:Ring of Cold Resistance': '/items/magic/ring-of-cold-resistance.svg',
  'XDMG:Ring of Lightning Resistance': '/items/magic/ring-of-lightning-resistance.svg',
  'XDMG:Ring of Acid Resistance': '/items/magic/ring-of-acid-resistance.svg',
  'XDMG:Ring of Thunder Resistance': '/items/magic/ring-of-thunder-resistance.svg',
  'XDMG:Ring of Psychic Resistance': '/items/magic/ring-of-psychic-resistance.svg',
  'XDMG:Ring of Necrotic Resistance': '/items/magic/ring-of-necrotic-resistance.svg',
  'XDMG:Ring of Radiant Resistance': '/items/magic/ring-of-radiant-resistance.svg',
  'XDMG:Headband of Intellect': '/items/magic/headband-of-intellect.svg',
  'XDMG:Amulet of Health': '/items/magic/amulet-of-health.svg',
  'XDMG:Gauntlets of Ogre Power': '/items/magic/gauntlets-of-ogre-power.svg',
  'XDMG:Belt of Hill Giant Strength': '/items/magic/belt-of-hill-giant-strength.svg',
  'XDMG:Goggles of Night': '/items/magic/goggles-of-night.svg',
  'XDMG:Wand of Magic Missiles': '/items/magic/wand-of-magic-missiles.svg',
  'XDMG:Wand of Web': '/items/magic/wand-of-web.svg',
  'XDMG:Wand of Fireballs': '/items/magic/wand-of-fireballs.svg',
  'XDMG:Ring of Animal Influence': '/items/magic/ring-of-animal-influence.svg',
  'XDMG:Ring of Invisibility': '/items/magic/ring-of-invisibility.svg',
  'XDMG:Belt of Frost Giant Strength': '/items/magic/belt-of-frost-giant-strength.svg',
  'XDMG:Belt of Stone Giant Strength': '/items/magic/belt-of-stone-giant-strength.svg',
  'XDMG:Belt of Fire Giant Strength': '/items/magic/belt-of-fire-giant-strength.svg',
  'XDMG:Belt of Cloud Giant Strength': '/items/magic/belt-of-cloud-giant-strength.svg',
  'XDMG:Belt of Storm Giant Strength': '/items/magic/belt-of-storm-giant-strength.svg',
  'XDMG:Ioun Stone, Protection': '/items/magic/ioun-stone-of-protection.svg',
  'XDMG:Gloves of Thievery': '/items/magic/gloves-of-thievery.svg',
  'XDMG:Ring of Force Resistance': '/items/magic/ring-of-force-resistance.svg',
  'XDMG:Ring of Poison Resistance': '/items/magic/ring-of-poison-resistance.svg',
  'XDMG:+1 Wand of the War Mage': '/items/magic/wand-of-the-war-mage-1.svg',
  'XDMG:+2 Wand of the War Mage': '/items/magic/wand-of-the-war-mage-2.svg',
  'XDMG:+3 Wand of the War Mage': '/items/magic/wand-of-the-war-mage-3.svg',
  'XDMG:Wand of Lightning Bolts': '/items/magic/wand-of-lightning-bolts.svg',
  'XDMG:Wand of Magic Detection': '/items/magic/wand-of-magic-detection.svg',
  'XDMG:Wand of Polymorph': '/items/magic/wand-of-polymorph.svg',
  'XDMG:Circlet of Blasting': '/items/magic/circlet-of-blasting.svg',
  'XDMG:Eyes of Charming': '/items/magic/eyes-of-charming.svg',
  'XDMG:Medallion of Thoughts': '/items/magic/medallion-of-thoughts.svg',
  'XDMG:Hat of Disguise': '/items/magic/hat-of-disguise.svg',
  'XDMG:Helm of Comprehending Languages': '/items/magic/helm-of-comprehending-languages.svg',
  'XDMG:Ioun Stone, Agility': '/items/magic/ioun-stone-of-agility.svg',
  'XDMG:Ioun Stone, Fortitude': '/items/magic/ioun-stone-of-fortitude.svg',
  'XDMG:Ioun Stone, Insight': '/items/magic/ioun-stone-of-insight.svg',
  'XDMG:Ioun Stone, Intellect': '/items/magic/ioun-stone-of-intellect.svg',
  'XDMG:Ioun Stone, Leadership': '/items/magic/ioun-stone-of-leadership.svg',
  'XDMG:Ioun Stone, Strength': '/items/magic/ioun-stone-of-strength.svg',
  'XDMG:Wand of Binding': '/items/magic/wand-of-binding.svg',
  'XDMG:Wand of Fear': '/items/magic/wand-of-fear.svg',
  'XDMG:Staff of Healing': '/items/magic/staff-of-healing.svg',
  'XDMG:Staff of Fire': '/items/magic/staff-of-fire.svg',
  'XDMG:Staff of Frost': '/items/magic/staff-of-frost.svg',
  'XDMG:Ring of Jumping': '/items/magic/ring-of-jumping.svg',
  'XDMG:Ring of Water Walking': '/items/magic/ring-of-water-walking.svg',
  'XDMG:Boots of Levitation': '/items/magic/boots-of-levitation.svg',
  'XDMG:Ring of Telekinesis': '/items/magic/ring-of-telekinesis.svg',
  'XDMG:Ring of Warmth': '/items/magic/ring-of-warmth.svg',
  'XDMG:Ring of Free Action': '/items/magic/ring-of-free-action.svg',
  'XDMG:Ring of Evasion': '/items/magic/ring-of-evasion.svg',
  'XDMG:Ring of Regeneration': '/items/magic/ring-of-regeneration.svg',
  'XDMG:Ring of the Ram': '/items/magic/ring-of-the-ram.svg',
  'XDMG:Sentinel Shield': '/items/magic/sentinel-shield.svg',
  'XDMG:Spellguard Shield': '/items/magic/spellguard-shield.svg',
  'XDMG:Shield of Expression': '/items/magic/shield-of-expression.svg',
};

export function itemArtUrl(item: Pick<ItemDef, 'key'>): string | undefined {
  return ITEM_ART[item.key];
}

const LIQUID_COLORS: Record<string, string> = {
  acid: '#8bd450',
  cold: '#7fd6ff',
  fire: '#ff7a3c',
  force: '#9b8cff',
  lightning: '#ffe45c',
  necrotic: '#7fa86a',
  poison: '#4fd16a',
  psychic: '#ff7ad9',
  radiant: '#ffe08a',
  thunder: '#b39cff',
};

/** Цвета жидкости именных зелий XDMG (вне сопротивлений). */
const POTION_COLORS: Record<string, string> = {
  'XDMG:Potion of Hill Giant Strength': '#c98a5a',
  'XDMG:Potion of Frost Giant Strength': '#9fe0ff',
  'XDMG:Potion of Stone Giant Strength': '#b0a89c',
  'XDMG:Potion of Fire Giant Strength': '#ff6b4a',
  'XDMG:Potion of Cloud Giant Strength': '#d6e1f2',
  'XDMG:Potion of Storm Giant Strength': '#b39cff',
  'XDMG:Potion of Speed': '#f2d24b',
  'XDMG:Potion of Flying': '#e8f4ff',
  'XDMG:Potion of Invisibility': '#cbd5e1',
  'XDMG:Potion of Greater Invisibility': '#aebce0',
  'XDMG:Potion of Heroism': '#4a9eff',
  'XDMG:Potion of Invulnerability': '#8b8f98',
  'XDMG:Potion of Pugilism': '#8bd450',
  'XDMG:Potion of Fire Breath': '#ff7a3c',
  'XDMG:Elixir of Health': '#e8455f',
  'XDMG:Potion of Poison': '#69c26b',
  'XDMG:Potion of Vitality': '#c2183f',
};

/** Цвет жидкости зелья: зелья конструктора, именные, сопротивления (по типу урона), по умолчанию — красный. */
export function potionLiquidColor(item: Pick<ItemDef, 'key' | 'use' | 'color'>): string {
  if (item.color) return item.color;
  const named = POTION_COLORS[item.key];
  if (named) return named;
  const damageType = item.use?.effect?.modifiers?.find((mod) => mod.filter?.damageType)?.filter?.damageType;
  return (damageType && LIQUID_COLORS[damageType]) || '#ff5c6c';
}
