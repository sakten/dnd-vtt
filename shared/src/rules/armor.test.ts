import { describe, expect, it } from 'vitest';
import { normalizeSheet } from '../normalize';
import type { AttackEntry, InventoryItem, ItemDef } from '../domain';
import { hasFreeHand, rightGrip } from './hands';
import { isManualAc, sheetBaseAc } from './armor';

const attack = (id: string, name: string, weaponKey?: string): AttackEntry => ({
  id,
  name,
  hit: 'd20+3',
  damage: '1d8+1',
  rangeType: 'melee',
  rangeNormal: 5,
  rangeLong: 0,
  ...(weaponKey ? { weaponKey } : {}),
});

const equipped = (id: string, key: string, extra: Partial<InventoryItem> = {}): InventoryItem => ({
  id,
  key,
  equipped: true,
  ...extra,
});

describe('AC по правилам: ручной режим и броня/щит', () => {
  it('acManual=true — ручной AC; без поля и acManual=false считают 10 + Ловкость', () => {
    const manual = normalizeSheet({
      ac: '15',
      acManual: true,
      abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 },
    });
    expect(isManualAc(manual)).toBe(true);
    expect(sheetBaseAc(manual)).toBe(15);

    const auto = normalizeSheet({ ac: '15', abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 } });
    expect(isManualAc(auto)).toBe(false);
    expect(sheetBaseAc(auto)).toBe(12);

    const explicitAuto = normalizeSheet({
      ac: '15',
      acManual: false,
      abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 },
    });
    expect(isManualAc(explicitAuto)).toBe(false);
    expect(sheetBaseAc(explicitAuto)).toBe(12);
  });

  it('лёгкая броня: базовый AC + полная Ловкость; щит в левой руке добавляет +2', () => {
    const sheet = normalizeSheet({
      acManual: false,
      abilities: { str: 10, dex: 16, con: 10, int: 10, wis: 10, cha: 10 },
      inventory: [
        equipped('armor', 'XPHB:Leather Armor'),
        equipped('shield', 'XPHB:Shield', { hand: 'left' }),
      ],
    });
    expect(sheet.inventory?.find((i) => i.id === 'shield')).toMatchObject({ equipped: true, hand: 'left' });
    expect(sheetBaseAc(sheet)).toBe(16); // 11 + 3 + 2
  });

  it('средняя броня: Ловкость не выше 2; отрицательная Ловкость учитывается', () => {
    const strong = normalizeSheet({
      acManual: false,
      abilities: { str: 10, dex: 20, con: 10, int: 10, wis: 10, cha: 10 },
      inventory: [equipped('armor', 'XPHB:Scale Mail')],
    });
    expect(sheetBaseAc(strong)).toBe(16); // 14 + 2
    const clumsy = normalizeSheet({
      acManual: false,
      abilities: { str: 10, dex: 6, con: 10, int: 10, wis: 10, cha: 10 },
      inventory: [equipped('armor', 'XPHB:Scale Mail')],
    });
    expect(sheetBaseAc(clumsy)).toBe(12); // 14 − 2
  });

  it('тяжёлая броня: без Ловкости; ручной AC игнорирует броню', () => {
    const plate = normalizeSheet({
      acManual: false,
      ac: '12',
      abilities: { str: 15, dex: 20, con: 10, int: 10, wis: 10, cha: 10 },
      inventory: [
        equipped('armor', 'XPHB:Plate Armor'),
        equipped('shield', 'XPHB:Shield', { hand: 'left' }),
      ],
    });
    expect(sheetBaseAc(plate)).toBe(20); // 18 + 2
    expect(sheetBaseAc({ ...plate, acManual: true, ac: '12' })).toBe(12);
  });

  it('кастомные доспехи и щит: паспорт armor работает и в расчёте AC, и в нормализации', () => {
    const customItems: ItemDef[] = [
      {
        key: 'CUSTOM:Панцирь',
        name: 'Панцирь',
        source: 'CUSTOM',
        rarity: 'rare',
        slot: 'armor',
        description: '',
        mechanics: {},
        armor: { category: 'medium', baseAc: 15, dexMax: 1, stealthDisadvantage: true },
      },
      {
        key: 'CUSTOM:Щит',
        name: 'Щит',
        source: 'CUSTOM',
        rarity: 'rare',
        slot: 'shield',
        description: '',
        mechanics: {},
        armor: { category: 'shield', baseAc: 3 },
      },
    ];
    const abilities = { str: 10, dex: 20, con: 10, int: 10, wis: 10, cha: 10 };
    const normal = normalizeSheet(
      {
        acManual: false,
        abilities,
        inventory: [equipped('a', 'CUSTOM:Панцирь'), equipped('s', 'CUSTOM:Щит', { hand: 'left' })],
      },
      { customItems }
    );
    expect(normal.inventory?.find((item) => item.id === 's')).toMatchObject({ equipped: true, hand: 'left' });
    expect(sheetBaseAc(normal, undefined, customItems)).toBe(19); // 15 + dexMax 1 + щит 3

    const light = normalizeSheet(
      { acManual: false, abilities, inventory: [equipped('a', 'CUSTOM:Панцирь')] },
      { customItems: [{ ...customItems[0]!, armor: { category: 'light', baseAc: 12 } }] }
    );
    expect(sheetBaseAc(light, undefined, [{ ...customItems[0]!, armor: { category: 'light', baseAc: 12 } }])).toBe(17);

    const heavy = normalizeSheet(
      { acManual: false, abilities, inventory: [equipped('a', 'CUSTOM:Панцирь')] },
      { customItems: [{ ...customItems[0]!, armor: { category: 'heavy', baseAc: 18 } }] }
    );
    expect(sheetBaseAc(heavy, undefined, [{ ...customItems[0]!, armor: { category: 'heavy', baseAc: 18 } }])).toBe(18);
  });
});

describe('руки инвентаря: щит только слева, held — в свободную руку', () => {
  it('щит всегда в левой; два held занимают правую и левую; третий не надевается', () => {
    const sheet = normalizeSheet({
      inventory: [
        { id: 's', key: 'XPHB:Shield', equipped: true, hand: 'right' as never },
        { id: 'w1', key: 'XDMG:Wand of Web', equipped: true },
        { id: 'w2', key: 'XDMG:Wand of Fireballs', equipped: true },
        { id: 'w3', key: 'XDMG:Wand of Magic Missiles', equipped: true },
      ],
    });
    expect(sheet.inventory).toEqual([
      { id: 's', key: 'XPHB:Shield', equipped: true, hand: 'left' },
      { id: 'w1', key: 'XDMG:Wand of Web', equipped: true, hand: 'right' },
      { id: 'w2', key: 'XDMG:Wand of Fireballs' },
      { id: 'w3', key: 'XDMG:Wand of Magic Missiles' },
    ]);
  });

  it('двуручное оружие в правой снимает предметы из обеих рук; оружие в левой вытесняет щит', () => {
    const greatsword = attack('gs', 'Greatsword', 'XPHB:Greatsword');
    const twoHanded = normalizeSheet({
      attacks: [greatsword],
      hands: { right: 'gs' },
      inventory: [
        equipped('shield', 'XPHB:Shield', { hand: 'left' }),
        equipped('wand', 'XDMG:Wand of Web', { hand: 'right' }),
      ],
    });
    expect(twoHanded.inventory?.filter((i) => i.equipped)).toEqual([]);
    expect(twoHanded.hands).toEqual({ right: 'gs' });

    // Оружие в левой руке: щит снять, held переносится в свободную правую.
    const knife = attack('kn', 'Кинжал', 'XPHB:Dagger');
    const leftWeapon = normalizeSheet({
      attacks: [knife],
      hands: { left: 'kn' },
      inventory: [
        equipped('shield', 'XPHB:Shield', { hand: 'left' }),
        equipped('wand', 'XDMG:Wand of Web', { hand: 'left' }),
      ],
    });
    expect(leftWeapon.inventory?.find((i) => i.id === 'shield')?.equipped).toBeUndefined();
    expect(leftWeapon.inventory?.find((i) => i.id === 'wand')).toMatchObject({ equipped: true, hand: 'right' });
  });

  it('легаси-метка hands.left=shield не сбрасывает щит-предмет из левой руки при сохранении', () => {
    const longsword = attack('ls', 'Longsword', 'XPHB:Longsword');
    const saved = normalizeSheet({
      attacks: [longsword],
      hands: { right: 'ls', left: 'shield' },
      inventory: [equipped('shield', 'XPHB:Shield', { hand: 'left' })],
    });
    expect(saved.inventory?.find((i) => i.id === 'shield')).toMatchObject({ equipped: true, hand: 'left' });
    expect(saved.hands).toEqual({ right: 'ls' });

    const onlyShield = normalizeSheet({
      hands: { left: 'shield' },
      inventory: [equipped('shield', 'XPHB:Shield', { hand: 'left' })],
    });
    expect(onlyShield.inventory?.find((i) => i.id === 'shield')).toMatchObject({ equipped: true, hand: 'left' });
    expect(onlyShield.hands).toBeUndefined();

    // Без щита-предмета старая метка сохраняется (совместимость старых листов).
    const legacy = normalizeSheet({ attacks: [longsword], hands: { right: 'ls', left: 'shield' } });
    expect(legacy.hands).toEqual({ right: 'ls', left: 'shield' });
  });

  it('hand-правила: щит в левой занимает руку и блокирует двуручный хват универсального', () => {
    const longsword = attack('ls', 'Longsword', 'XPHB:Longsword');
    const sheet = normalizeSheet({
      attacks: [longsword],
      hands: { right: 'ls' },
      inventory: [equipped('shield', 'XPHB:Shield', { hand: 'left' })],
    });
    expect(rightGrip(sheet.attacks, sheet.hands, sheet.inventory)).toBe('1h');
    expect(hasFreeHand(sheet)).toBe(false); // правая — оружие, левая — щит
    expect(rightGrip(sheet.attacks, sheet.hands)).toBe('2h'); // без инвентаря — старая логика

    const noWeapon = normalizeSheet({
      inventory: [equipped('shield', 'XPHB:Shield', { hand: 'left' })],
    });
    expect(hasFreeHand(noWeapon)).toBe(true); // щит в левой, правая свободна
  });
});
