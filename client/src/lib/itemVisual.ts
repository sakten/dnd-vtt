import type { ItemDef } from 'shared/domain';

/** Арты предметов: зелья/гранаты и магические предметы (SVG в `client/public/items`). */
const ITEM_ART: Record<string, string> = {
  'XDMG:Potion of Healing': '/items/potions/potion-of-healing.svg',
  'XDMG:Potion of Greater Healing': '/items/potions/potion-of-greater-healing.svg',
  'XDMG:Potion of Superior Healing': '/items/potions/potion-of-superior-healing.svg',
  'XDMG:Potion of Supreme Healing': '/items/potions/potion-of-supreme-healing.svg',
  'XDMG:Potion of Acid Resistance': '/items/potions/potion-of-acid-resistance.svg',
  'XDMG:Potion of Cold Resistance': '/items/potions/potion-of-cold-resistance.svg',
  'XDMG:Potion of Fire Resistance': '/items/potions/potion-of-fire-resistance.svg',
  'XDMG:Potion of Force Resistance': '/items/potions/potion-of-force-resistance.svg',
  'XDMG:Potion of Lightning Resistance': '/items/potions/potion-of-lightning-resistance.svg',
  'XDMG:Potion of Necrotic Resistance': '/items/potions/potion-of-necrotic-resistance.svg',
  'XDMG:Potion of Poison Resistance': '/items/potions/potion-of-poison-resistance.svg',
  'XDMG:Potion of Psychic Resistance': '/items/potions/potion-of-psychic-resistance.svg',
  'XDMG:Potion of Radiant Resistance': '/items/potions/potion-of-radiant-resistance.svg',
  'XDMG:Potion of Thunder Resistance': '/items/potions/potion-of-thunder-resistance.svg',
  'XDMG:Potion of Hill Giant Strength': '/items/potions/potion-of-hill-giant-strength.svg',
  'XDMG:Potion of Frost Giant Strength': '/items/potions/potion-of-frost-giant-strength.svg',
  'XDMG:Potion of Stone Giant Strength': '/items/potions/potion-of-stone-giant-strength.svg',
  'XDMG:Potion of Fire Giant Strength': '/items/potions/potion-of-fire-giant-strength.svg',
  'XDMG:Potion of Cloud Giant Strength': '/items/potions/potion-of-cloud-giant-strength.svg',
  'XDMG:Potion of Storm Giant Strength': '/items/potions/potion-of-storm-giant-strength.svg',
  'XDMG:Potion of Speed': '/items/potions/potion-of-speed.svg',
  'XDMG:Potion of Flying': '/items/potions/potion-of-flying.svg',
  'XDMG:Potion of Invisibility': '/items/potions/potion-of-invisibility.svg',
  'XDMG:Potion of Greater Invisibility': '/items/potions/potion-of-greater-invisibility.svg',
  'XDMG:Potion of Heroism': '/items/potions/potion-of-heroism.svg',
  'XDMG:Potion of Invulnerability': '/items/potions/potion-of-invulnerability.svg',
  'XDMG:Potion of Pugilism': '/items/potions/potion-of-pugilism.svg',
  'XDMG:Potion of Fire Breath': '/items/potions/potion-of-fire-breath.svg',
  'XDMG:Elixir of Health': '/items/potions/elixir-of-health.svg',
  'XDMG:Potion of Poison': '/items/potions/potion-of-poison.svg',
  'XDMG:Potion of Vitality': '/items/potions/potion-of-vitality.svg',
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
  'XDMG:Black Dragon Scale Mail': '/items/magic/black-dragon-scale-mail.svg',
  'XDMG:Blue Dragon Scale Mail': '/items/magic/blue-dragon-scale-mail.svg',
  'XDMG:Brass Dragon Scale Mail': '/items/magic/brass-dragon-scale-mail.svg',
  'XDMG:Bronze Dragon Scale Mail': '/items/magic/bronze-dragon-scale-mail.svg',
  'XDMG:Copper Dragon Scale Mail': '/items/magic/copper-dragon-scale-mail.svg',
  'XDMG:Gold Dragon Scale Mail': '/items/magic/gold-dragon-scale-mail.svg',
  'XDMG:Green Dragon Scale Mail': '/items/magic/green-dragon-scale-mail.svg',
  'XDMG:Red Dragon Scale Mail': '/items/magic/red-dragon-scale-mail.svg',
  'XDMG:Silver Dragon Scale Mail': '/items/magic/silver-dragon-scale-mail.svg',
  'XDMG:White Dragon Scale Mail': '/items/magic/white-dragon-scale-mail.svg',
  'XDMG:Glamoured Studded Leather': '/items/magic/glamoured-studded-leather.svg',
  'XDMG:Armor of Invulnerability': '/items/magic/armor-of-invulnerability.svg',
  'XDMG:Animated Shield': '/items/magic/animated-shield.svg',
  'XDMG:Arrow-Catching Shield': '/items/magic/arrow-catching-shield.svg',
  'XDMG:Shield of Missile Attraction': '/items/magic/shield-of-missile-attraction.svg',
  'XDMG:Shield of the Cavalier': '/items/magic/shield-of-the-cavalier.svg',
  'XDMG:+1 Rod of the Pact Keeper': '/items/magic/rod-of-the-pact-keeper-1.svg',
  'XDMG:+2 Rod of the Pact Keeper': '/items/magic/rod-of-the-pact-keeper-2.svg',
  'XDMG:+3 Rod of the Pact Keeper': '/items/magic/rod-of-the-pact-keeper-3.svg',
  'XDMG:Wand of Paralysis': '/items/magic/wand-of-paralysis.svg',
  'XDMG:Staff of Striking': '/items/magic/staff-of-striking.svg',
  'XDMG:Staff of Withering': '/items/magic/staff-of-withering.svg',
  'XDMG:Staff of the Python': '/items/magic/staff-of-the-python.svg',
  'XDMG:Staff of the Woodlands': '/items/magic/staff-of-the-woodlands.svg',
  'XDMG:Staff of Thunder and Lightning': '/items/magic/staff-of-thunder-and-lightning.svg',
  'XPHB:Padded Armor': '/items/magic/padded-armor.svg',
  'XPHB:Leather Armor': '/items/magic/leather-armor.svg',
  'XPHB:Studded Leather Armor': '/items/magic/studded-leather-armor.svg',
  'XPHB:Hide Armor': '/items/magic/hide-armor.svg',
  'XPHB:Chain Shirt': '/items/magic/chain-shirt.svg',
  'XPHB:Scale Mail': '/items/magic/scale-mail.svg',
  'XPHB:Breastplate': '/items/magic/breastplate.svg',
  'XPHB:Half Plate Armor': '/items/magic/half-plate-armor.svg',
  'XPHB:Ring Mail': '/items/magic/ring-mail.svg',
  'XPHB:Chain Mail': '/items/magic/chain-mail.svg',
  'XPHB:Splint Armor': '/items/magic/splint-armor.svg',
  'XPHB:Plate Armor': '/items/magic/plate-armor.svg',
  'XPHB:Shield': '/items/magic/shield.svg',
};

/** Slug базового оружия для библиотеки иконок: `XPHB:War Pick` → `war-pick`. */
export function weaponArtSlug(weaponKey: string): string {
  return weaponKey
    .split(':')
    .pop()!
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Версия библиотеки иконок (сбрасывает кэш браузера после правок SVG). */
const WEAPON_ART_VERSION = 2;

/** Иконка оружия из библиотеки типа (3 варианта, разные модели): `/items/weapons/<slug>-<n>.svg`. */
export function weaponArtUrl(weaponKey: string, icon?: number): string {
  const variant = icon === 2 || icon === 3 ? icon : 1;
  return `/items/weapons/${weaponArtSlug(weaponKey)}-${variant}.svg?v=${WEAPON_ART_VERSION}`;
}

export function itemArtUrl(item: Pick<ItemDef, 'key' | 'weapon'>): string | undefined {
  const canon = ITEM_ART[item.key];
  if (canon) return canon;
  // Кастомное/каноническое оружие: иконка из библиотеки типа (канону без своего арта — вариант 1).
  if (item.weapon?.weaponKey) return weaponArtUrl(item.weapon.weaponKey, item.weapon.icon);
  return undefined;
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
