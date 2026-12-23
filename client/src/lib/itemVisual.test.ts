import { describe, expect, it } from 'vitest';
import { itemArtUrl, weaponArtSlug, weaponArtUrl } from './itemVisual';

describe('иконки оружия', () => {
  it('slug и путь к 3 вариантам библиотеки', () => {
    expect(weaponArtSlug('XPHB:War Pick')).toBe('war-pick');
    expect(weaponArtSlug('XPHB:Light Hammer')).toBe('light-hammer');
    expect(weaponArtUrl('XPHB:Longsword')).toBe('/items/weapons/longsword-1.svg?v=2');
    expect(weaponArtUrl('XPHB:Longsword', 2)).toBe('/items/weapons/longsword-2.svg?v=2');
    expect(weaponArtUrl('XPHB:Longsword', 3)).toBe('/items/weapons/longsword-3.svg?v=2');
    expect(weaponArtUrl('XPHB:Longsword', 9)).toBe('/items/weapons/longsword-1.svg?v=2');
  });

  it('itemArtUrl: канонический арт приоритетнее, для оружия без арта — библиотека типа', () => {
    expect(
      itemArtUrl({ key: 'XDMG:Staff of Striking', weapon: { weaponKey: 'XPHB:Quarterstaff' } })
    ).toBe('/items/magic/staff-of-striking.svg');
    expect(itemArtUrl({ key: 'CUSTOM:Меч', weapon: { weaponKey: 'XPHB:Longsword', icon: 3 } })).toBe(
      '/items/weapons/longsword-3.svg?v=2'
    );
    expect(itemArtUrl({ key: 'XDMG:Dwarven Thrower', weapon: { weaponKey: 'XPHB:Warhammer' } })).toBe(
      '/items/weapons/warhammer-1.svg?v=2'
    );
    expect(itemArtUrl({ key: 'XDMG:Cloak of Protection' })).toBe('/items/magic/cloak-of-protection.svg');
    expect(itemArtUrl({ key: 'CUSTOM:Кольцо' })).toBeUndefined();
  });
});
