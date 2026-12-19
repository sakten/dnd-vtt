import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ItemDef } from 'shared/domain';
import { loadNames } from 'shared/rules';
import { setLocale } from '../i18n';
import { customItemDisplayParts, itemDisplayDescription } from '../i18n/items';
import { artifactGeneratedDescription, artifactGeneratedParts, artifactSlotLabel } from './artifactDescription';

const sample = (overrides: Partial<ItemDef> = {}): ItemDef => ({
  key: 'CUSTOM:Кольцо',
  name: 'Кольцо',
  source: 'CUSTOM',
  rarity: 'rare',
  slot: 'ring',
  description: 'Дар мастера.',
  mechanics: {
    effects: [
      {
        modifiers: [
          { target: 'ac', mode: 'add', value: 2 },
          { target: 'save', mode: 'add', value: 2, filter: { ability: 'dex' } },
          { target: 'save', mode: 'advantage' },
          { target: 'attack', mode: 'add', value: 1, filter: { weapon: true, attackType: 'ranged' } },
          { target: 'attack', mode: 'advantage', filter: { weapon: false, attackType: 'melee' } },
          { target: 'check', mode: 'add', value: 2, filter: { skill: 'stealth' } },
          { target: 'check', mode: 'disadvantage', filter: { ability: 'str' } },
          { target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } },
          { target: 'damage', mode: 'immunity' },
          { target: 'damage', mode: 'vulnerability', filter: { damageType: 'cold' } },
          { target: 'speed', mode: 'add', value: 10 },
          { target: 'extraActions', mode: 'add', value: 1 },
          { target: 'spellDc', mode: 'add', value: 1 },
          { target: 'maxHp', mode: 'add', value: 5 },
          { target: 'initiative', mode: 'add', value: 1 },
          { target: 'reach', mode: 'add', value: 5 },
        ],
      },
    ],
  },
  ...overrides,
});

beforeAll(async () => {
  await loadNames('ru');
  await loadNames('en');
});

afterEach(() => {
  setLocale('ru');
});

describe('авто-описание кастомного предмета', () => {
  it('RU: шапка, фильтры спасбросков/атак/проверок и модификаторы', () => {
    setLocale('ru');
    expect(artifactSlotLabel('ring')).toBe('Кольцо');
    expect(artifactGeneratedDescription(sample()).split('\n')).toEqual([
      'Кольцо',
      'Редкость: редкий',
      'Слот: Кольцо',
      '',
      'КЗ +2',
      'Спасброски (Ловкость) +2',
      'Спасброски: преимущество',
      'Броски атаки оружием (дальние) +1',
      'Броски атаки заклинаниями (ближние): преимущество',
      'Проверки: Скрытность +2',
      'Проверки (Сила): помеха',
      'Сопротивление урону огнём',
      'Иммунитет ко всем типам урона',
      'Уязвимость к урону холодом',
      'Скорость +10 фт',
      '+1 доп. действие',
      'СЛ заклинаний +1',
      'Максимум хитов +5',
      'Инициатива +1',
      'Досягаемость +5 фт',
    ]);
  });

  it('EN: шапка и строки с фильтрами', () => {
    setLocale('en');
    const item = sample({ key: 'CUSTOM:Ring', name: 'Ring' });
    expect(artifactGeneratedDescription(item).split('\n')).toEqual([
      'Ring',
      'Rarity: rare',
      `Slot: ${artifactSlotLabel('ring')}`,
      '',
      'AC +2',
      'Saving throws (Dexterity) +2',
      'Saving throws: advantage',
      'Weapon attack rolls (ranged) +1',
      'Spell attack rolls (melee): advantage',
      'Checks: Stealth +2',
      'Checks (Strength): disadvantage',
      'Resistance to fire damage',
      'Immunity to all damage types',
      'Vulnerability to cold damage',
      'Speed +10 ft',
      '+1 extra action',
      'Spell save DC +1',
      'Max HP +5',
      'Initiative +1',
      'Reach +5 ft',
    ]);
  });

  it('дополнительный урон: тип, spells / non-spell attacks, плоский и костяной', () => {
    setLocale('ru');
    const item = sample();
    item.mechanics = {
      effects: [
        {
          modifiers: [
            { target: 'damage', mode: 'add', value: '1d6fire', filter: { weapon: false } },
            { target: 'damage', mode: 'add', value: '2slashing', filter: { weapon: true } },
            { target: 'damage', mode: 'add', value: '1d4' },
          ],
        },
      ],
    };
    expect(artifactGeneratedDescription(item).split('\n').slice(4)).toEqual([
      'Дополнительный урон заклинаниями (огонь) +1к6',
      'Дополнительный урон не-заклинательными атаками (режущий) +2',
      'Дополнительный урон +1к4',
    ]);
    setLocale('en');
    expect(artifactGeneratedDescription(item).split('\n').slice(4)).toEqual([
      'Bonus spell damage (fire) +1d6',
      'Bonus non-spell attack damage (slashing) +2',
      'Bonus damage +1d4',
    ]);
  });

  it('режимы multiply/set и все варианты атак/проверок', () => {
    setLocale('ru');
    const item = sample();
    item.mechanics = {
      effects: [
        {
          modifiers: [
            { target: 'ac', mode: 'multiply', value: 2 },
            { target: 'attack', mode: 'set', value: 5 },
            { target: 'attack', mode: 'disadvantage', filter: { weapon: false, attackType: 'ranged' } },
            { target: 'attack', mode: 'add', value: 1 },
            { target: 'check', mode: 'advantage' },
            { target: 'check', mode: 'add', value: 1, filter: { ability: 'wis' } },
          ],
        },
      ],
    };
    expect(artifactGeneratedDescription(item).split('\n').slice(4)).toEqual([
      'КЗ ×2',
      'Броски атаки = 5',
      'Броски атаки заклинаниями (дальние): помеха',
      'Броски атаки +1',
      'Проверки: преимущество',
      'Проверки (Мудрость) +1',
    ]);
  });

  it('itemDisplayDescription и структурированные части подмешивают описание DM', () => {
    setLocale('ru');
    const item = sample();
    const display = itemDisplayDescription(item);
    expect(display.startsWith('Дар мастера.\n\nКольцо\nРедкость: редкий\nСлот: Кольцо\n\nКЗ +2')).toBe(true);
    const withoutName = artifactGeneratedParts(item, { includeName: false });
    expect(withoutName.header[0]).toBe('Редкость: редкий');
    expect(withoutName.header[1]).toBe('Слот: Кольцо');
    expect(withoutName.body[0]).toBe('КЗ +2');

    const parts = customItemDisplayParts(item);
    expect(parts?.dm).toBe('Дар мастера.');
    expect(parts?.header[0]).toBe('Кольцо');
    expect(parts?.header[1]).toBe('Редкость: редкий');
    expect(parts?.body).toContain('КЗ +2');
    const noName = customItemDisplayParts(item, { omitHeaderName: true });
    expect(noName?.header[0]).toBe('Редкость: редкий');
    expect(noName?.header).not.toContain('Кольцо');

    const long = sample({ description: 'а'.repeat(1000) });
    expect(customItemDisplayParts(long)).toBeUndefined();
  });
});
