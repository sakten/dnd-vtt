import { describe, expect, it } from 'vitest';
import { isWeaponStrikeAttack, weaponArchetypeFor } from './weaponAttackVisual';

describe('архетипы анимаций атак', () => {
  it('природные атаки монстров', () => {
    expect(weaponArchetypeFor({ name: 'Bite', damageType: 'piercing' })).toBe('bite');
    expect(weaponArchetypeFor({ name: 'Claws', damageType: 'slashing' })).toBe('claw');
    expect(weaponArchetypeFor({ name: 'Sting', damageType: 'piercing' })).toBe('sting');
    expect(weaponArchetypeFor({ name: 'Slam', damageType: 'bludgeoning' })).toBe('slam');
    expect(weaponArchetypeFor({ name: 'Tail', damageType: 'bludgeoning' })).toBe('slam');
    expect(weaponArchetypeFor({ name: 'Укус', damageType: 'piercing' })).toBe('bite');
  });

  it('оружие по ключу справочника и названию', () => {
    expect(weaponArchetypeFor({ weaponKey: 'XPHB:Longsword' })).toBe('sword');
    expect(weaponArchetypeFor({ weaponKey: 'XPHB:Greatsword' })).toBe('greatsword');
    expect(weaponArchetypeFor({ weaponKey: 'XPHB:Dagger' })).toBe('dagger');
    expect(weaponArchetypeFor({ weaponKey: 'XPHB:Shortbow' })).toBe('bow');
    expect(weaponArchetypeFor({ weaponKey: 'XPHB:Light Crossbow' })).toBe('crossbow');
    expect(weaponArchetypeFor({ weaponKey: 'XPHB:Battleaxe' })).toBe('axe');
    expect(weaponArchetypeFor({ weaponKey: 'XPHB:Mace' })).toBe('mace');
    expect(weaponArchetypeFor({ weaponKey: 'XPHB:Spear' })).toBe('spear');
    expect(weaponArchetypeFor({ weaponKey: 'XPHB:Whip' })).toBe('whip');
    expect(weaponArchetypeFor({ weaponKey: 'XPHB:Dart' })).toBe('thrown');
  });

  it('безоружный удар и запасной вариант по типу урона/дальности', () => {
    expect(weaponArchetypeFor({ kind: 'unarmed' })).toBe('unarmed');
    expect(weaponArchetypeFor({ name: 'Unarmed Strike' })).toBe('unarmed');
    expect(weaponArchetypeFor({ name: 'Rock', damageType: 'bludgeoning', ranged: true })).toBe('thrown');
    expect(weaponArchetypeFor({ damageType: 'slashing' })).toBe('sword');
    expect(weaponArchetypeFor({ damageType: 'piercing' })).toBe('dagger');
  });

  it('удар оружием отличается от заклинательной атаки', () => {
    expect(isWeaponStrikeAttack({ name: 'Bite', damageType: 'piercing' })).toBe(true);
    expect(isWeaponStrikeAttack({ name: 'Rock', damageType: 'bludgeoning' })).toBe(true);
    expect(isWeaponStrikeAttack({ name: 'Claw' })).toBe(true);
    expect(isWeaponStrikeAttack({ name: 'Fire Bolt', damageType: 'fire' })).toBe(false);
    expect(isWeaponStrikeAttack({ name: 'Eldritch Blast', damageType: 'force' })).toBe(false);
  });
});
