import type { ItemDef } from 'shared/domain';

/** Арты зелий лечения (SVG в `client/public/items/potions`). */
const POTION_ART: Record<string, string> = {
  'XDMG:Potion of Healing': '/items/potions/potion-of-healing.svg',
  'XDMG:Potion of Greater Healing': '/items/potions/potion-of-greater-healing.svg',
  'XDMG:Potion of Superior Healing': '/items/potions/potion-of-superior-healing.svg',
  'XDMG:Potion of Supreme Healing': '/items/potions/potion-of-supreme-healing.svg',
  'XDMG:Fragmentation Grenade': '/items/grenades/fragmentation-grenade.svg',
  'XDMG:Smoke Grenade': '/items/grenades/smoke-grenade.svg',
};

export function itemArtUrl(item: Pick<ItemDef, 'key'>): string | undefined {
  return POTION_ART[item.key];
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
};

/** Цвет жидкости зелья: зелья конструктора, именные, сопротивления (по типу урона), по умолчанию — красный. */
export function potionLiquidColor(item: Pick<ItemDef, 'key' | 'use' | 'color'>): string {
  if (item.color) return item.color;
  const named = POTION_COLORS[item.key];
  if (named) return named;
  const damageType = item.use?.effect?.modifiers?.find((mod) => mod.filter?.damageType)?.filter?.damageType;
  return (damageType && LIQUID_COLORS[damageType]) || '#ff5c6c';
}
