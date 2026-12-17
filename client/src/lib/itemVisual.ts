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

/** Цвет жидкости зелья сопротивления (по типу урона); по умолчанию — красный. */
export function potionLiquidColor(item: Pick<ItemDef, 'key' | 'use'>): string {
  const damageType = item.use?.effect?.modifiers?.find((mod) => mod.filter?.damageType)?.filter?.damageType;
  return (damageType && LIQUID_COLORS[damageType]) || '#ff5c6c';
}
