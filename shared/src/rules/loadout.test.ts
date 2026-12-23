import { describe, expect, it } from 'vitest';
import type { CharacterSheet } from '../domain/sheet';
import type { EffectInstance } from '../domain/effects';
import type { ItemDef } from '../domain/items';
import type { AttackEntry } from '../domain/token';
import { HANDS_SHIELD } from './hands';
import {
  applyAttackAbilityOverride,
  applyWeaponOverrides,
  handOf,
  itemWeaponAttacks,
  loadoutOf,
  weaponContextOf,
} from './loadout';

const sword: AttackEntry = {
  id: 'sw',
  name: 'Меч',
  hit: 'd20+str',
  damage: '1d8+str',
  rangeType: 'melee',
  rangeNormal: 5,
  rangeLong: 0,
};
const knife: AttackEntry = {
  id: 'kn',
  name: 'Кинжал',
  hit: 'd20+dex',
  damage: '1d4+dex',
  rangeType: 'melee',
  rangeNormal: 5,
  rangeLong: 0,
};

describe('loadoutOf', () => {
  it('без эффектов возвращает исходный список и руки (fast path)', () => {
    const attacks = [sword, knife];
    const hands = { right: 'sw', left: 'kn' };
    const loadout = loadoutOf({ attacks, hands });
    expect(loadout.attacks).toBe(attacks);
    expect(loadout.hands).toBe(hands);
  });

  it('пустой ввод — пустой список', () => {
    expect(loadoutOf({}).attacks).toEqual([]);
    expect(loadoutOf({}).hands).toBeUndefined();
  });
});

describe('Shillelagh (weaponOverride)', () => {
  const club: AttackEntry = {
    id: 'club',
    name: 'Палица',
    hit: 'd20+2',
    damage: '1d4',
    damageType: 'bludgeoning',
    rangeType: 'melee',
    rangeNormal: 5,
    rangeLong: 0,
    weaponKey: 'XPHB:Club',
  };
  const shillelagh: EffectInstance = {
    id: 'sh',
    name: 'Shillelagh',
    sourceKey: 'XPHB:Shillelagh',
    duration: { type: 'permanent' },
    modifiers: [],
    weaponOverride: { weapons: ['XPHB:Club', 'XPHB:Quarterstaff'], dice: '1d12', damageType: 'force', abilityMod: 4 },
  };
  const ctx = { abilities: {}, classes: [{ className: 'druid', level: 5 }] };

  it('меняет кость, тип и характеристику клуба (ПБ + заклинательная)', () => {
    const loadout = loadoutOf({ attacks: [club, sword], effects: [shillelagh], ...ctx });
    expect(loadout.attacks[0]).toMatchObject({ hit: 'd20+7', damage: '1d12+4', damageType: 'force' });
    expect(loadout.attacks[1]).toBe(sword);
  });

  it('другое оружие и безоружный удар не трогает', () => {
    expect(applyWeaponOverrides(sword, [shillelagh], ctx)).toBe(sword);
    const unarmed: AttackEntry = { ...sword, weaponKey: undefined, kind: 'unarmed' };
    expect(applyWeaponOverrides(unarmed, [shillelagh], ctx)).toBe(unarmed);
  });

  it('вторая рука — урон без модификатора', () => {
    expect(applyWeaponOverrides(club, [shillelagh], ctx, { offhand: true }).damage).toBe('1d12');
  });

  it('бонус владения-кость из листа попадает в формулу атаки', () => {
    const dieCtx = { ...ctx, proficiency: 'd6' };
    expect(applyWeaponOverrides(club, [shillelagh], dieCtx).hit).toBe('d20+d6+4');
  });
});

describe('itemWeaponAttacks: бросковое оружие предмета', () => {
  const ctx = { abilities: { str: 16, dex: 12 }, classes: [{ className: 'fighter' as const, level: 5 }] };

  it('создаёт ближнюю и бросковую записи, возврат помечен', () => {
    const item = {
      name: 'Dwarven Thrower',
      weapon: {
        weaponKey: 'XPHB:Warhammer',
        bonus: 3,
        magic: true,
        thrown: { normal: 20, long: 60 },
        returning: true,
      },
    };
    const [melee, thrown] = itemWeaponAttacks(item, 'it1', ctx);
    expect(melee).toMatchObject({ id: 'item-weapon:it1', rangeType: 'melee', weaponKey: 'XPHB:Warhammer' });
    expect(thrown).toMatchObject({
      id: 'item-weapon:it1:thrown',
      name: 'Dwarven Thrower (метание)',
      rangeType: 'ranged',
      rangeNormal: 20,
      rangeLong: 60,
      returning: true,
      weaponKey: 'XPHB:Warhammer',
    });
    expect(thrown?.damage).toBe(melee?.damage);
  });

  it('без броска — одна запись; метательная база даёт бросок из справочника', () => {
    expect(itemWeaponAttacks({ name: 'Меч', weapon: { weaponKey: 'XPHB:Longsword' } }, 'x', ctx)).toHaveLength(1);
    const javelin = itemWeaponAttacks(
      { name: 'Javelin of Lightning', weapon: { weaponKey: 'XPHB:Javelin' } },
      'j',
      ctx
    );
    expect(javelin.map((a) => a.rangeType)).toEqual(['melee', 'ranged']);
    expect(javelin[1]).toMatchObject({ rangeNormal: 30, rangeLong: 120 });
    expect(javelin[1]?.returning).toBeUndefined();
  });
});

describe('Пение клинка (attackAbility)', () => {
  const bladesong: EffectInstance = {
    id: 'bs',
    name: 'Пение клинка',
    duration: { type: 'rounds', rounds: 10 },
    modifiers: [],
    attackAbility: 'int',
  };
  const rapier: AttackEntry = {
    id: 'rap',
    name: 'Рапира',
    hit: 'd20+6',
    damage: '1d8+3',
    damageType: 'piercing',
    rangeType: 'melee',
    rangeNormal: 5,
    rangeLong: 0,
    weaponKey: 'XPHB:Rapier',
  };
  const ctx = {
    abilities: { str: 10, dex: 16, int: 18 },
    classes: [{ className: 'wizard', subclass: 'bladesinging', level: 5 }],
  };

  it('попадание и урон — от Интеллекта (Bladework 2024)', () => {
    const attack = loadoutOf({ attacks: [rapier], effects: [bladesong], ...ctx }).attacks[0]!;
    expect(attack.hit).toBe('d20+7');
    expect(attack.damage).toBe('1d8+4');
  });

  it('формулы с переменной характеристики тоже переводятся на Интеллект', () => {
    const custom: AttackEntry = { ...rapier, hit: 'd20+dex+pb', damage: '1d8+dex' };
    const attack = loadoutOf({ attacks: [custom], effects: [bladesong], ...ctx }).attacks[0]!;
    expect(attack.hit).toBe('d20+4+pb');
    expect(attack.damage).toBe('1d8+4');
  });

  it('attackAbilityWeapons ограничивает подмену своим оружием', () => {
    const scoped: EffectInstance = { ...bladesong, attackAbilityWeapons: ['XPHB:Rapier'] };
    const longsword: AttackEntry = { ...rapier, id: 'ls', weaponKey: 'XPHB:Longsword' };
    const loadout = loadoutOf({ attacks: [rapier, longsword], effects: [scoped], ...ctx });
    expect(loadout.attacks[0]!.hit).toBe('d20+7');
    expect(loadout.attacks[1]!.hit).toBe('d20+6');
    expect(loadout.attacks[1]!.damage).toBe('1d8+3');
  });

  it('вторая рука: попадание от Интеллекта, урон без положительного модификатора', () => {
    const offhand: AttackEntry = { ...rapier, hit: 'd20+6', damage: '1d8' };
    const attack = applyAttackAbilityOverride(offhand, [bladesong], ctx, { offhand: true });
    expect(attack.hit).toBe('d20+7');
    expect(attack.damage).toBe('1d8');
  });

  it('авто-атака обновляет профишенси-бонус из листа до подмены на Интеллект', () => {
    // Формула сохранена со старым ПБ (+2); в листе уже +4.
    const auto: AttackEntry = { ...rapier, hit: 'd20+5', damage: '1d8+2', manualHit: false, manualDamage: false };
    const attack = loadoutOf({
      attacks: [auto],
      effects: [bladesong],
      ...ctx,
      proficiency: '4',
    }).attacks[0]!;
    // base: d20+dex+pb(+7), урон 1d8+dex; затем Bladesong: +7 - dex + int = d20+8.
    expect(attack.hit).toBe('d20+8');
    expect(attack.damage).toBe('1d8+4');
  });

  it('ручная формула не сбрасывается авто-обновлением ПБ', () => {
    const manual: AttackEntry = { ...rapier, hit: 'd20+9', damage: '1d8+5', manualHit: true, manualDamage: true };
    const attack = loadoutOf({
      attacks: [manual],
      effects: [bladesong],
      ...ctx,
      proficiency: '4',
    }).attacks[0]!;
    // Ручные +9/+5 сохраняют магический бонус; Bladesong меняет только мод характеристики.
    expect(attack.hit).toBe('d20+10');
    expect(attack.damage).toBe('1d8+6');
  });
});

describe('Shadow Blade (shadowBlade)', () => {
  const blade: EffectInstance = {
    id: 'sb',
    name: 'Shadow Blade',
    sourceKey: 'XGE:Shadow Blade',
    duration: { type: 'concentration' },
    concentration: true,
    modifiers: [],
    shadowBlade: { dice: '3d8', inHand: true },
  };
  const ctx = { abilities: { str: 10, dex: 18 }, classes: [{ className: 'wizard', level: 5 }] };

  it('в руке — синтетические атаки: ближняя 5 фт и метание 20/60, психический', () => {
    const loadout = loadoutOf({ attacks: [sword], hands: { right: 'sw', left: 'kn' }, effects: [blade], ...ctx });
    expect(loadout.attacks).toHaveLength(3);
    const melee = loadout.attacks[1]!;
    expect(melee).toMatchObject({
      id: 'shadow:sb',
      name: 'Клинок тени',
      hit: 'd20+7',
      damage: '3d8+4',
      damageType: 'psychic',
      rangeType: 'melee',
      rangeNormal: 5,
    });
    expect(loadout.attacks[2]).toMatchObject({
      id: 'shadow:sb:thrown',
      name: 'Клинок тени (метание)',
      rangeType: 'ranged',
      rangeNormal: 20,
      rangeLong: 60,
    });
    expect(loadout.attacks[0]).toBe(sword);
    // Клинок занимает правую руку; левая рука (кинжал) остаётся.
    expect(loadout.hands).toEqual({ right: 'shadow:sb', left: 'kn' });
  });

  it('брошен (inHand: false) — атак нет, руки возвращаются', () => {
    const thrown: EffectInstance = { ...blade, shadowBlade: { dice: '3d8', inHand: false } };
    const attacks = [sword];
    const hands = { right: 'sw', left: 'kn' };
    const loadout = loadoutOf({ attacks, hands, effects: [thrown], ...ctx });
    expect(loadout.attacks).toBe(attacks);
    expect(loadout.hands).toBe(hands);
  });
});

describe('handOf', () => {
  it('оружие правой и левой руки; щит — не оружие', () => {
    const loadout = loadoutOf({ attacks: [sword, knife], hands: { right: 'sw', left: HANDS_SHIELD } });
    expect(handOf(loadout, 'right')?.id).toBe('sw');
    expect(handOf(loadout, 'left')).toBeUndefined();
  });

  it('без рук — пусто', () => {
    const loadout = loadoutOf({ attacks: [sword] });
    expect(handOf(loadout, 'right')).toBeUndefined();
  });
});

describe('weaponContextOf', () => {
  it('берёт характеристики, классы и выборы из листа', () => {
    expect(weaponContextOf(null)).toEqual({ abilities: {}, classes: [] });
    const sheet = {
      abilities: { str: 16 },
      classes: [{ className: 'fighter', level: 3 }],
      choices: [{ kind: 'feat', key: 'XPHB:tavernBrawler' }],
    } as unknown as CharacterSheet;
    const ctx = weaponContextOf(sheet);
    expect(ctx.abilities.str).toBe(16);
    expect(ctx.classes[0]?.className).toBe('fighter');
    expect(ctx.choices?.[0]?.key).toBe('XPHB:tavernBrawler');
  });
});

describe('оружие монаха (Martial Arts)', () => {
  /** Канон для монаха 5 ур., Сила 10 / Лов 16: попадание d20+6, кость кинжала 1d4+3. */
  const dagger: AttackEntry = {
    id: 'dg',
    name: 'Кинжал',
    hit: 'd20+6',
    damage: '1d4+3',
    damageType: 'piercing',
    rangeType: 'melee',
    rangeNormal: 5,
    rangeLong: 0,
    weaponKey: 'XPHB:Dagger',
    manualHit: false,
    manualDamage: false,
  };

  it('5 уровень: кость боевых искусств d8 и лучшая из Сила/Ловкость', () => {
    const loadout = loadoutOf({
      attacks: [dagger],
      hands: { right: 'dg' },
      abilities: { str: 10, dex: 16 },
      classes: [{ className: 'monk', level: 5 }],
    });
    expect(loadout.attacks[0]).toMatchObject({ hit: 'd20+6', damage: '1d8+3' });
  });

  it('1 уровень: кинжал d6 вместо d4, попадание от Силы при её превосходстве', () => {
    const loadout = loadoutOf({
      attacks: [{ ...dagger, hit: 'd20+5' }],
      hands: { right: 'dg' },
      abilities: { str: 16, dex: 10 },
      classes: [{ className: 'monk', level: 1 }],
    });
    expect(loadout.attacks[0]).toMatchObject({ hit: 'd20+5', damage: '1d6+3' });
  });

  it('ручные формулы (manualHit/manualDamage) не перетираются', () => {
    const loadout = loadoutOf({
      attacks: [{ ...dagger, manualHit: true, manualDamage: true, hit: 'd20+9', damage: '1d4+5' }],
      hands: { right: 'dg' },
      abilities: { str: 10, dex: 16 },
      classes: [{ className: 'monk', level: 5 }],
    });
    expect(loadout.attacks[0]).toMatchObject({ hit: 'd20+9', damage: '1d4+5' });
  });

  it('не-монах, дальнее и тяжёлое воинское оружие — без подмены', () => {
    const bow: AttackEntry = {
      ...dagger,
      id: 'bw',
      weaponKey: 'XPHB:Shortbow',
      rangeType: 'ranged',
      rangeNormal: 80,
      rangeLong: 320,
      manualHit: true,
      manualDamage: true,
    };
    const greatsword: AttackEntry = {
      ...dagger,
      id: 'gs',
      weaponKey: 'XPHB:Greatsword',
      damage: '2d6+str',
      manualHit: true,
      manualDamage: true,
    };
    const loadout = loadoutOf({
      attacks: [bow, greatsword],
      abilities: { str: 16, dex: 10 },
      classes: [{ className: 'monk', level: 5 }],
    });
    expect(loadout.attacks[0]!.damage).toBe('1d4+3');
    expect(loadout.attacks[1]!.damage).toBe('2d6+str');
    expect(
      loadoutOf({ attacks: [dagger], hands: { right: 'dg' }, abilities: { str: 16 }, classes: [{ className: 'fighter', level: 5 }] })
        .attacks[0]!.damage
    ).toBe('1d4+3');
  });
});

describe('кастомное оружие в loadoutOf', () => {
  const custom: ItemDef = {
    key: 'CUSTOM:Меч +2',
    name: 'Меч +2',
    source: 'CUSTOM',
    rarity: 'rare',
    slot: 'held',
    description: '',
    mechanics: {},
    weapon: { weaponKey: 'XPHB:Longsword', bonus: 2, magic: true },
  };
  const inventory = [{ id: 'w', key: custom.key, equipped: true, hand: 'right' as const }];
  const ctx = { abilities: { str: 16 }, classes: [{ className: 'fighter' as const, level: 5 }] };

  it('находит оружие в customItems комнаты и добавляет синтетическую атаку', () => {
    const withCustom = loadoutOf({ inventory, customItems: [custom], ...ctx });
    expect(withCustom.attacks).toHaveLength(1);
    expect(withCustom.attacks[0]).toMatchObject({
      id: 'item-weapon:w',
      name: 'Меч +2',
      weaponKey: 'XPHB:Longsword',
      rangeType: 'melee',
    });
    // Без customItems ключ не из каталога — атаки нет.
    expect(loadoutOf({ inventory, ...ctx }).attacks).toEqual([]);
  });

  it('бросковый режим кастомного оружия даёт вторую ranged-атаку', () => {
    const javelin: ItemDef = {
      ...custom,
      key: 'CUSTOM:Копьё',
      name: 'Копьё',
      weapon: { weaponKey: 'XPHB:Javelin' },
    };
    const loadout = loadoutOf({
      inventory: [{ id: 'j', key: javelin.key, equipped: true, hand: 'right' }],
      customItems: [javelin],
      ...ctx,
    });
    expect(loadout.attacks.map((attack) => attack.id)).toEqual(['item-weapon:j', 'item-weapon:j:thrown']);
    expect(loadout.attacks[1]).toMatchObject({ rangeType: 'ranged', rangeNormal: 30, rangeLong: 120 });
  });
});
