import type { ItemDef, ItemSlot } from 'shared/domain';

const SLOT_GLYPH: Record<ItemSlot, string> = {
  head: 'helm',
  eyes: 'goggles',
  neck: 'amulet',
  cloak: 'cloak',
  hands: 'gauntlet',
  feet: 'boot',
  belt: 'belt',
  ring: 'ring',
  held: 'wand',
  trinket: 'trinket',
  armor: 'armor',
  shield: 'shield',
};

/** Универсальный глиф предмета: силуэт по слоту + рамка/цвет по редкости. */
export default function ItemGlyph({
  def,
  className,
}: {
  def: Pick<ItemDef, 'slot' | 'rarity'>;
  className?: string;
}) {
  const slot = def.slot;
  if (!slot) return null;
  const glyph = SLOT_GLYPH[slot] ?? 'trinket';
  const rarity = def.rarity.replace(/\s+/g, '-');
  return (
    <span
      className={`item-glyph rarity-${rarity}${className ? ` ${className}` : ''}`}
      data-testid="item-glyph"
      data-slot={slot}
      data-rarity={def.rarity}
      aria-hidden="true"
    >
      <span
        className="item-glyph-mark"
        style={{ ['--item-glyph' as string]: `url(/items/slots/outline/${glyph}.svg)` }}
      />
    </span>
  );
}
