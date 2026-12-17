import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ItemDef } from 'shared/domain';
import { loadNames } from 'shared/rules';
import { setLocale } from '../i18n';
import { itemDisplayDescription } from '../i18n/items';
import { formatPotionDuration, potionGeneratedDescription } from './potionDescription';

const sample = (overrides: Partial<ItemDef> = {}): ItemDef => ({
  key: 'CUSTOM:Огненный спринт',
  name: 'Огненный спринт',
  source: 'CUSTOM',
  rarity: 'rare',
  consumable: 'potion',
  description: 'Моё зелье',
  mechanics: {},
  use: {
    cost: 'bonus',
    durationRounds: 600,
    heal: '2d4 + 2',
    effects: [
      { durationRounds: 600, modifiers: [{ target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } }] },
      { durationRounds: 600, abilitySet: { str: 21 } },
      { durationRounds: 600, tempHp: 5 },
      {
        durationRounds: 600,
        conditions: ['invisible'],
        triggers: [
          { on: 'ownAttackRoll', endEffect: true },
          { on: 'ownDamageDealt', endEffect: true },
        ],
      },
      { durationRounds: 600, modifiers: [{ target: 'ac', mode: 'add', value: 2 }] },
      { durationRounds: 600, modifiers: [{ target: 'speed', mode: 'add', value: 10 }] },
      { durationRounds: 600, modifiers: [{ target: 'extraActions', mode: 'add', value: 1 }] },
      {
        durationRounds: 600,
        charges: { count: 3 },
        fixedDc: 13,
        actions: [
          {
            id: 'action',
            name: 'Выдох огнём',
            cost: 'bonus',
            def: {
              key: 'CUSTOM:Огненный спринт:action',
              name: 'Выдох огнём',
              resolution: 'save',
              save: { ability: 'dex', half: true },
              damage: { dice: '4d6', types: ['fire'] },
              targeting: { kind: 'creature', range: 30 },
            },
          },
        ],
      },
    ],
    spellEffects: [{ spellKey: 'XPHB:Haste', durationRounds: 600, stripOnEnd: true }],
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

describe('авто-описание кастомного зелья', () => {
  it('RU: шапка, лечение, эффекты, многстрочное действие и заклинание', () => {
    setLocale('ru');
    const text = potionGeneratedDescription(sample());
    expect(text.split('\n')).toEqual([
      'Огненный спринт',
      'Редкость: редкий',
      'Длительность: 1 час',
      'Стоимость действия: бонусное действие',
      '',
      'Восстанавливает 2к4 + 2 хитов',
      'Сопротивление урону огнём',
      'Сила становится 21, если она ниже',
      '5 временных хитов',
      'Даёт состояние: Невидимость. Эффект заканчивается после броска атаки или нанесения урона.',
      'КЗ +2',
      'Скорость +10 фт',
      '+1 доп. действие',
      '«Выдох огнём» — бонусное действие, 3 использования.',
      'Дистанция 30 фт, спасбросок Ловкости СЛ 13 (половина урона при успехе).',
      'Урон: 4к6 огня.',
      'Эффект заклинания «Ускорение» (без вялости после окончания)',
    ]);
  });

  it('EN: те же строки на английском', () => {
    setLocale('en');
    const text = potionGeneratedDescription(sample({ name: 'Flaming Step', key: 'CUSTOM:Flaming Step' }));
    expect(text.split('\n')).toEqual([
      'Flaming Step',
      'Rarity: rare',
      'Duration: 1 hour',
      'Action cost: bonus action',
      '',
      'Restores 2d4 + 2 hit points',
      'Resistance to fire damage',
      'Strength becomes 21 if it is lower',
      '5 temporary hit points',
      'Gives condition: Invisibility. Effect ends after an attack roll or dealing damage.',
      'AC +2',
      'Speed +10 ft',
      '+1 extra action',
      '“Выдох огнём” — bonus action, 3 uses.',
      'Range 30 ft, Dexterity saving throw DC 13 (half damage on success).',
      'Damage: 4d6 fire damage.',
      'Spell effect: “Haste” (no lethargy after it ends)',
    ]);
  });

  it('длительность: часы и минуты, раунды; сопротивление всем типам', () => {
    setLocale('ru');
    expect(formatPotionDuration(900)).toBe('1 час 30 минут');
    expect(formatPotionDuration(5)).toBe('5 раундов');
    expect(formatPotionDuration(10)).toBe('1 минута');
    setLocale('en');
    expect(formatPotionDuration(900)).toBe('1 hour 30 minutes');
    expect(formatPotionDuration(600)).toBe('1 hour');
    setLocale('ru');
    const item = sample();
    item.use = {
      cost: 'free',
      durationRounds: 900,
      effects: [{ durationRounds: 900, modifiers: [{ target: 'damage', mode: 'resistance' }] }],
    };
    expect(potionGeneratedDescription(item).split('\n')).toEqual([
      'Огненный спринт',
      'Редкость: редкий',
      'Длительность: 1 час 30 минут',
      'Стоимость действия: свободное действие',
      '',
      'Сопротивление всем типам урона',
    ]);
  });

  it('иммунитет и уязвимость в описании (тип и все типы)', () => {
    setLocale('ru');
    const item = sample();
    item.use = {
      cost: 'bonus',
      durationRounds: 600,
      effects: [
        { durationRounds: 600, modifiers: [{ target: 'damage', mode: 'immunity', filter: { damageType: 'fire' } }] },
        { durationRounds: 600, modifiers: [{ target: 'damage', mode: 'immunity' }] },
        { durationRounds: 600, modifiers: [{ target: 'damage', mode: 'vulnerability', filter: { damageType: 'cold' } }] },
        { durationRounds: 600, modifiers: [{ target: 'damage', mode: 'vulnerability' }] },
      ],
    };
    expect(potionGeneratedDescription(item).split('\n').slice(4)).toEqual([
      '',
      'Иммунитет к урону огнём',
      'Иммунитет ко всем типам урона',
      'Уязвимость к урону холодом',
      'Уязвимость ко всем типам урона',
    ]);
    setLocale('en');
    expect(potionGeneratedDescription(item).split('\n').slice(4)).toEqual([
      '',
      'Immunity to fire damage',
      'Immunity to all damage types',
      'Vulnerability to cold damage',
      'Vulnerability to all damage types',
    ]);
  });

  it('описание ДМ идёт перед авто-блоком и обрезается до 1000 символов', () => {
    setLocale('ru');
    const item = sample();
    const display = itemDisplayDescription(item);
    expect(display.startsWith('Моё зелье\n\nОгненный спринт\n')).toBe(true);
    const longItem = sample({ description: 'а'.repeat(990) });
    const clipped = itemDisplayDescription(longItem);
    expect(clipped).toHaveLength(1000);
    expect(clipped.startsWith('а'.repeat(990))).toBe(true);
  });

  it('без описания ДМ сразу идёт авто-блок; пустое лечение не выводится', () => {
    setLocale('ru');
    const item = sample({ description: '' });
    item.use = { cost: 'action', durationRounds: 600, effects: [{ durationRounds: 600, tempHp: 10 }] };
    expect(itemDisplayDescription(item).split('\n')).toEqual([
      'Огненный спринт',
      'Редкость: редкий',
      'Длительность: 1 час',
      'Стоимость действия: действие',
      '',
      '10 временных хитов',
    ]);
  });

  it('старая авто-заглушка не считается текстом ДМ и не дублирует название', () => {
    setLocale('ru');
    const item = sample({ description: 'Зелье «Огненный спринт».' });
    const display = itemDisplayDescription(item);
    expect(display.startsWith('Огненный спринт\nРедкость: редкий\n')).toBe(true);
    expect(display.match(/Огненный спринт/g)).toHaveLength(1);
    expect(itemDisplayDescription(item, { omitHeaderName: true }).startsWith('Редкость: редкий\n')).toBe(true);
  });
});
