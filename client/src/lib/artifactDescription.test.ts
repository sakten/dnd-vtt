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

  it('доспех и щит: строки паспорта armor (RU/EN)', () => {
    setLocale('ru');
    const armor = sample({
      key: 'CUSTOM:Панцирь',
      name: 'Панцирь',
      slot: 'armor',
      mechanics: {},
      armor: { category: 'medium', baseAc: 15, dexMax: 2, stealthDisadvantage: true },
    });
    expect(artifactGeneratedDescription(armor).split('\n')).toEqual([
      'Панцирь',
      'Редкость: редкий',
      `Слот: ${artifactSlotLabel('armor')}`,
      '',
      'Средний доспех: AC 15 + Ловкость (не выше 2)',
      'Помеха проверкам Ловкости (Скрытность).',
    ]);
    setLocale('en');
    const shield = sample({
      key: 'CUSTOM:Shield',
      name: 'Shield',
      slot: 'shield',
      mechanics: {},
      armor: { category: 'shield', baseAc: 3 },
    });
    expect(artifactGeneratedDescription(shield).split('\n')).toEqual([
      'Shield',
      'Rarity: rare',
      `Slot: ${artifactSlotLabel('shield')}`,
      '',
      'Shield: +3 AC',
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

  it('активные действия, заряды и области в описании (RU/EN)', () => {
    setLocale('ru');
    const item = sample({
      mechanics: {},
      charges: 3,
      chargesReset: 'short',
      uses: [{ id: 'nova', name: 'Нова', max: 2, reset: 'long' }],
      activeActions: [
        {
          id: 'fireball',
          name: 'Огненный шар',
          cost: 'action',
          charges: [1],
          baseCharges: 1,
          spellKey: 'XPHB:Fireball',
          dc: 15,
        },
        {
          id: 'nova',
          name: 'Нова',
          cost: 'bonus',
          use: 'nova',
          dc: 14,
          automation: {
            resolution: 'save',
            save: { ability: 'con', half: true },
            damage: { dice: '3d6', types: ['thunder'] },
            targeting: { kind: 'area', area: { shape: 'cone', size: 30 } },
          },
        },
        {
          id: 'bolt',
          name: 'Молния',
          cost: 'action',
          use: 'nova',
          dc: 13,
          automation: {
            resolution: 'save',
            save: { ability: 'dex', half: true },
            damage: { dice: '4d6', types: ['lightning'] },
            targeting: { kind: 'area', range: 120, area: { shape: 'line', size: 120, width: 5 } },
          },
        },
        {
          id: 'sphere',
          name: 'Шар',
          cost: 'free',
          dc: 13,
          automation: {
            resolution: 'save',
            save: { ability: 'dex' },
            damage: { dice: '2d6', types: ['fire'] },
            targeting: { kind: 'area', range: 60, area: { shape: 'sphere', size: 20 } },
          },
        },
        {
          id: 'ray',
          name: 'Луч',
          cost: 'bonus',
          dc: 12,
          automation: {
            resolution: 'save',
            save: { ability: 'wis' },
            damage: { dice: '1d8', types: ['radiant'] },
            targeting: { kind: 'creature', range: 60 },
          },
        },
      ],
    });
    expect(artifactGeneratedDescription(item).split('\n')).toEqual([
      'Кольцо',
      'Редкость: редкий',
      'Слот: Кольцо',
      'Заряды: 3 (восстановление: короткий отдых)',
      '',
      '«Огненный шар» — действие, 1 заряд.',
      'Заклинание: «Огненный шар» (СЛ 15).',
      '«Нова» — бонусное действие, 2 использования (длинный отдых).',
      'Область: конус 30 фт.',
      'Спасбросок Телосложения СЛ 14 (половина урона при успехе).',
      'Урон: 3к6 грома.',
      '«Молния» — действие, 2 использования (длинный отдых).',
      'Область: линия 120 фт шириной 5 фт.',
      'Спасбросок Ловкости СЛ 13 (половина урона при успехе).',
      'Урон: 4к6 молнии.',
      '«Шар» — свободное действие.',
      'Область: сфера 20 фт на дистанции 60 фт.',
      'Спасбросок Ловкости СЛ 13.',
      'Урон: 2к6 огня.',
      '«Луч» — бонусное действие.',
      'Дистанция 60 фт, спасбросок Мудрости СЛ 12.',
      'Урон: 1к8 излучения.',
    ]);

    setLocale('en');
    expect(artifactGeneratedDescription(item).split('\n').slice(3, 8)).toEqual([
      'Charges: 3 (recharges on a short rest)',
      '',
      '“Огненный шар” — action, 1 charge.',
      'Spell: “Fireball” (DC 15).',
      '“Нова” — bonus action, 2 uses (a long rest).',
    ]);
  });

  it('действие-спасбросок: состояние при провале сейва в описании (RU/EN)', () => {
    setLocale('ru');
    const item = sample({
      mechanics: {},
      activeActions: [
        {
          id: 'venom',
          name: 'Ядовитый залп',
          cost: 'action',
          dc: 14,
          automation: {
            resolution: 'save',
            save: { ability: 'con', half: true },
            damage: { dice: '3d6', types: ['poison'] },
            targeting: { kind: 'creature', range: 30 },
            effects: [
              {
                name: 'Ядовитый залп',
                duration: { type: 'rounds', rounds: 1 },
                to: 'targets',
                modifiers: [],
                conditions: ['poisoned'],
              },
            ],
          },
        },
      ],
    });
    expect(artifactGeneratedDescription(item).split('\n').slice(4)).toEqual([
      '«Ядовитый залп» — действие.',
      'Дистанция 30 фт, спасбросок Телосложения СЛ 14 (половина урона при успехе).',
      'Урон: 3к6 яда.',
      'При провале спасброска: Отравлен, длительность: 1 раунд.',
    ]);
    setLocale('en');
    expect(artifactGeneratedDescription(item).split('\n').slice(4)).toEqual([
      '“Ядовитый залп” — action.',
      'Range 30 ft, Constitution saving throw DC 14 (half damage on success).',
      'Damage: 3d6 poison damage.',
      'On a failed save: Poisoned, duration: 1 rounds.',
    ]);
  });

  it('реакции: хук, эффекты, стоимость и длительности (RU/EN)', () => {
    setLocale('ru');
    const item = sample({
      mechanics: {
        reactions: [
          {
            id: 'shield',
            name: 'Щит',
            hook: { kind: 'hitByAttack' },
            effect: {
              kind: 'applyEffect',
              modifiers: [{ target: 'ac', mode: 'add', value: 5 }],
              duration: { type: 'attack' },
            },
            chargeCost: 1,
          },
          {
            id: 'guard',
            name: 'Принять удар',
            hook: { kind: 'allyHitByAttack', radiusFeet: 5 },
            effect: { kind: 'takeHit' },
            use: 'guard',
          },
          {
            id: 'curse',
            name: 'Кара',
            hook: { kind: 'hitByAttack' },
            effect: {
              kind: 'attackResponse',
              damage: { dice: '1d6', damageType: 'fire' },
              save: { ability: 'dex', dc: 13, halfDamage: true },
              conditions: ['poisoned'],
              modifiers: [{ target: 'ac', mode: 'add', value: -1 }],
              duration: { type: 'rounds', rounds: 1 },
            },
          },
          {
            id: 'invis',
            name: 'Невидимость',
            hook: { kind: 'hitByAttack' },
            effect: { kind: 'applyEffect', conditions: ['invisible'], duration: { type: 'endOfTurn', of: 'target' } },
          },
          {
            id: 'soft',
            name: 'Смягчение',
            hook: { kind: 'hitByAttack' },
            effect: { kind: 'reduceDamage', value: '1d10+2' },
          },
          {
            id: 'counter',
            name: 'Ответ',
            hook: { kind: 'hitByAttack' },
            effect: { kind: 'counterAttack' },
          },
        ],
      },
      uses: [{ id: 'guard', name: 'Принять удар', max: 2, reset: 'short' }],
    });
    expect(artifactGeneratedDescription(item).split('\n').slice(4)).toEqual([
      'Реакция «Щит» — попадание атакой по тебе: эффект на себя: КЗ +5, только против этой атаки, расход: 1 заряд.',
      'Реакция «Принять удар» — попадание атакой по союзнику в радиусе 5 фт: принять удар на себя, расход: 2 использования (короткий отдых).',
      'Реакция «Кара» — попадание атакой по тебе: ответ атакующему: урон 1к6 (огонь), состояние: Отравлен, КЗ -1, длительность: 1 раунд, спасбросок Ловкости СЛ 13 (половина урона при успехе).',
      'Реакция «Невидимость» — попадание атакой по тебе: эффект на себя: состояние: Невидим, длительность: до конца хода цели.',
      'Реакция «Смягчение» — попадание атакой по тебе: снижение урона на 1к10+2.',
      'Реакция «Ответ» — попадание атакой по тебе: контратака по атакующему.',
    ]);

    setLocale('en');
    expect(artifactGeneratedDescription(item).split('\n').slice(4, 9)).toEqual([
      'Reaction “Щит” — an attack hits you: effect on self: AC +5, against this attack only, cost: 1 charge.',
      'Reaction “Принять удар” — an attack hits an ally within 5 ft: take the hit instead, cost: 2 uses (a short rest).',
      'Reaction “Кара” — an attack hits you: respond to the attacker: damage 1d6 (fire), condition: Poisoned, AC -1, duration: 1 rounds, Dexterity save DC 13 (half damage on success).',
      'Reaction “Невидимость” — an attack hits you: effect on self: condition: Invisible, duration: until end of target turn.',
      'Reaction “Смягчение” — an attack hits you: reduce damage by 1d10+2.',
    ]);
  });

  it('реакции: модификатор КЗ на эту атаку и длительности до начала/конца хода носителя (RU/EN)', () => {
    setLocale('ru');
    const item = sample({
      mechanics: {
        reactions: [
          {
            id: 'shield',
            name: 'Щит',
            hook: { kind: 'hitByAttack' },
            effect: {
              kind: 'applyEffect',
              modifiers: [{ target: 'ac', mode: 'add', value: 5 }],
              duration: { type: 'attack' },
            },
          },
          {
            id: 'ward',
            name: 'Стойкость',
            hook: { kind: 'hitByAttack' },
            effect: {
              kind: 'applyEffect',
              modifiers: [{ target: 'ac', mode: 'add', value: 2 }],
              duration: { type: 'endOfTurn', of: 'source', timing: 'start' },
            },
          },
          {
            id: 'last',
            name: 'Последний',
            hook: { kind: 'hitByAttack' },
            effect: {
              kind: 'applyEffect',
              modifiers: [{ target: 'ac', mode: 'add', value: 2 }],
              duration: { type: 'endOfTurn', of: 'source', timing: 'end' },
            },
          },
        ],
      },
    });
    expect(artifactGeneratedDescription(item).split('\n').slice(4)).toEqual([
      'Реакция «Щит» — попадание атакой по тебе: эффект на себя: КЗ +5, только против этой атаки.',
      'Реакция «Стойкость» — попадание атакой по тебе: эффект на себя: КЗ +2, длительность: до начала след. хода носителя.',
      'Реакция «Последний» — попадание атакой по тебе: эффект на себя: КЗ +2, длительность: до конца след. хода носителя.',
    ]);
    setLocale('en');
    expect(artifactGeneratedDescription(item).split('\n').slice(4, 7)).toEqual([
      'Reaction “Щит” — an attack hits you: effect on self: AC +5, against this attack only.',
      'Reaction “Стойкость” — an attack hits you: effect on self: AC +2, duration: until start of the source’s next turn.',
      'Reaction “Последний” — an attack hits you: effect on self: AC +2, duration: until end of the source’s next turn.',
    ]);
  });

  it('реакции урона и крита в описании (RU/EN)', () => {
    setLocale('ru');
    const item = sample({
      mechanics: {
        reactions: [
          {
            id: 'flame',
            name: 'Пламя',
            hook: { kind: 'damaged' },
            effect: { kind: 'reduceDamage', zero: true, damageType: 'fire' },
          },
          {
            id: 'frost',
            name: 'Мороз',
            hook: { kind: 'damaged' },
            effect: { kind: 'resistDamage', mode: 'immunity', damageType: 'cold', duration: { type: 'rounds', rounds: 10 } },
          },
          {
            id: 'guard',
            name: 'Щит',
            hook: { kind: 'allyDamaged', radiusFeet: 5 },
            effect: { kind: 'takeDamage' },
          },
          {
            id: 'aid',
            name: 'Оберег',
            hook: { kind: 'allyDamaged', radiusFeet: 5 },
            effect: { kind: 'tempHp', amount: 7 },
          },
          {
            id: 'steadfast',
            name: 'Стойкость',
            hook: { kind: 'critReceived' },
            effect: { kind: 'negateCrit' },
          },
          {
            id: 'shell',
            name: 'Панцирь',
            hook: { kind: 'critReceived' },
            effect: {
              kind: 'critProtection',
              reduce: { halve: true },
              resist: { mode: 'resistance', damageType: 'slashing', duration: { type: 'endOfTurn', of: 'target' } },
            },
          },
        ],
      },
    });
    expect(artifactGeneratedDescription(item).split('\n').slice(4)).toEqual([
      'Реакция «Пламя» — ты получил урон: урон сведён к нулю (огонь).',
      'Реакция «Мороз» — ты получил урон: Иммунитет к урону холодом, длительность: 10 раунд.',
      'Реакция «Щит» — союзник в радиусе 5 фт получил урон: принять урон на себя.',
      'Реакция «Оберег» — союзник в радиусе 5 фт получил урон: временные HP союзнику: 7.',
      'Реакция «Стойкость» — получен критический удар: погасить критический удар (считать обычным попаданием).',
      'Реакция «Панцирь» — получен критический удар: защита от урона крита: урон вдвое меньше, Сопротивление режущему урону, длительность: до конца хода цели.',
    ]);
    setLocale('en');
    expect(artifactGeneratedDescription(item).split('\n').slice(4, 8)).toEqual([
      'Reaction “Пламя” — you take damage: reduce damage to zero (fire).',
      'Reaction “Мороз” — you take damage: Immunity to cold damage, duration: 10 rounds.',
      'Reaction “Щит” — an ally within 5 ft takes damage: take the damage instead.',
      'Reaction “Оберег” — an ally within 5 ft takes damage: temporary HP to ally: 7.',
    ]);
  });

  it('реакции атак и крита в описании (RU/EN)', () => {
    setLocale('ru');
    const item = sample({
      uses: [{ id: 'blast', name: 'Залп', max: 1, reset: 'long' }],
      mechanics: {
        reactions: [
          {
            id: 'burn',
            name: 'Ожог',
            hook: { kind: 'hitWithAttack' },
            effect: {
              kind: 'targetEffect',
              damage: { dice: '1d6', damageType: 'fire' },
              conditions: ['poisoned'],
              duration: { type: 'rounds', rounds: 1 },
              pullFeet: 10,
              save: { ability: 'dex', dc: 13, halfDamage: true },
            },
          },
          {
            id: 'push',
            name: 'Толчок',
            hook: { kind: 'hitWithAttack' },
            effect: { kind: 'moveTarget', move: 'push', feet: 10, save: { ability: 'str', dc: 14 } },
          },
          {
            id: 'reroll',
            name: 'Второй шанс',
            hook: { kind: 'missWithAttack' },
            effect: { kind: 'rerollAttack', bonus: 2, advantage: true },
          },
          {
            id: 'bonus',
            name: 'Прицел',
            hook: { kind: 'missWithAttack' },
            effect: { kind: 'addAttackBonus', value: '1d6' },
          },
          {
            id: 'miss',
            name: 'Промах не мимо',
            hook: { kind: 'missWithAttack' },
            effect: { kind: 'targetEffect', damage: { dice: '1d6', damageType: 'fire' } },
          },
          {
            id: 'redirect',
            name: 'Рикошет',
            hook: { kind: 'missWithAttack' },
            effect: { kind: 'redirectAttack', radiusFeet: 10 },
          },
          {
            id: 'reply',
            name: 'Ответ',
            hook: { kind: 'missedByAttack' },
            effect: { kind: 'attackResponse', damage: { dice: '1d6', damageType: 'fire' } },
          },
          {
            id: 'curse',
            name: 'Кара',
            hook: { kind: 'critDealt' },
            effect: { kind: 'targetEffect', damage: { dice: '1d6', damageType: 'fire' } },
          },
          {
            id: 'pull',
            name: 'Рывок',
            hook: { kind: 'critDealt' },
            effect: { kind: 'moveTarget', move: 'pull', feet: 10 },
          },
          { id: 'heal', name: 'Исцеление', hook: { kind: 'critDealt' }, effect: { kind: 'heal', amount: '2d8' } },
          { id: 'temp', name: 'Щит', hook: { kind: 'critDealt' }, effect: { kind: 'tempHp', amount: 5 } },
          {
            id: 'restore',
            name: 'Заряд',
            hook: { kind: 'critDealt' },
            effect: { kind: 'restoreResource', resource: 'charges' },
          },
          {
            id: 'restoreUse',
            name: 'Использование',
            hook: { kind: 'critDealt' },
            effect: { kind: 'restoreResource', resource: 'use', use: 'blast' },
          },
        ],
      },
    });
    expect(artifactGeneratedDescription(item).split('\n').slice(4)).toEqual([
      'Реакция «Ожог» — ты попал атакой: воздействие на цель: урон 1к6 (огонь), состояние: Отравлен, длительность: 1 раунд, притянуть на 10 фт, спасбросок Ловкости СЛ 13 (половина урона при успехе).',
      'Реакция «Толчок» — ты попал атакой: перемещение цели: отбросить на 10 фт, спасбросок Силы СЛ 14.',
      'Реакция «Второй шанс» — ты промахнулся атакой: перебросить атаку (бонус +2 к броску, с преимуществом).',
      'Реакция «Прицел» — ты промахнулся атакой: добавить +1к6 к броску атаки.',
      'Реакция «Промах не мимо» — ты промахнулся атакой: промах не мимо: урон 1к6 (огонь).',
      'Реакция «Рикошет» — ты промахнулся атакой: перенаправить на другую цель в радиусе 10 фт.',
      'Реакция «Ответ» — по тебе промахнулись атакой: ответ атакующему: урон 1к6 (огонь).',
      'Реакция «Кара» — ты нанёс критический удар: воздействие на цель: урон 1к6 (огонь).',
      'Реакция «Рывок» — ты нанёс критический удар: перемещение цели: притянуть на 10 фт.',
      'Реакция «Исцеление» — ты нанёс критический удар: лечение себе: 2к8.',
      'Реакция «Щит» — ты нанёс критический удар: временные HP себе: 5.',
      'Реакция «Заряд» — ты нанёс критический удар: восстановить 1 заряд.',
      'Реакция «Использование» — ты нанёс критический удар: восстановить 1 использование «Залп».',
    ]);
    setLocale('en');
    expect(artifactGeneratedDescription(item).split('\n').slice(4, 13)).toEqual([
      'Reaction “Ожог” — you hit with an attack: effect on target: damage 1d6 (fire), condition: Poisoned, duration: 1 rounds, pull 10 ft, Dexterity save DC 13 (half damage on success).',
      'Reaction “Толчок” — you hit with an attack: move target: push 10 ft, Strength save DC 14.',
      'Reaction “Второй шанс” — you miss with an attack: reroll the attack (attack bonus +2, with advantage).',
      'Reaction “Прицел” — you miss with an attack: add +1d6 to the attack roll.',
      'Reaction “Промах не мимо” — you miss with an attack: miss is not a miss: damage 1d6 (fire).',
      'Reaction “Рикошет” — you miss with an attack: redirect to another target within 10 ft.',
      'Reaction “Ответ” — an attack misses you: respond to the attacker: damage 1d6 (fire).',
      'Reaction “Кара” — you score a critical hit: effect on target: damage 1d6 (fire).',
      'Reaction “Рывок” — you score a critical hit: move target: pull 10 ft.',
    ]);
  });

  it('реакции на спасброски в описании (RU/EN)', () => {
    setLocale('ru');
    const item = sample({
      mechanics: {
        reactions: [
          {
            id: 'reroll',
            name: 'Стойкость',
            hook: { kind: 'saveFailed', ability: 'dex' },
            effect: { kind: 'rerollSave' },
          },
          {
            id: 'bonus',
            name: 'Поддержка',
            hook: { kind: 'allySaveFailed', radiusFeet: 10, ability: 'dex' },
            effect: { kind: 'saveBonus', value: '1d4' },
          },
          {
            id: 'success',
            name: 'Уклонение',
            hook: { kind: 'saveFailed' },
            effect: { kind: 'saveSuccess' },
          },
          {
            id: 'take',
            name: 'Щит',
            hook: { kind: 'allySaveFailed', radiusFeet: 10 },
            effect: { kind: 'takeDamage' },
          },
          {
            id: 'penalty',
            name: 'Помеха',
            hook: { kind: 'enemySavePassed', radiusFeet: 30 },
            effect: { kind: 'savePenalty', value: 2 },
          },
          {
            id: 'failure',
            name: 'Провал',
            hook: { kind: 'enemySavePassed', radiusFeet: 10 },
            effect: { kind: 'saveFailure' },
          },
        ],
      },
    });
    expect(artifactGeneratedDescription(item).split('\n').slice(4)).toEqual([
      'Реакция «Стойкость» — ты провалил спасбросок (Ловкость): перебросить спасбросок.',
      'Реакция «Поддержка» — союзник в радиусе 10 фт провалил спасбросок (Ловкость): добавить +1к4 к спасброску.',
      'Реакция «Уклонение» — ты провалил спасбросок: успех вместо провала.',
      'Реакция «Щит» — союзник в радиусе 10 фт провалил спасбросок: принять урон на себя.',
      'Реакция «Помеха» — противник в радиусе 30 фт прошёл спасбросок: штраф 2 к спасброску.',
      'Реакция «Провал» — противник в радиусе 10 фт прошёл спасбросок: провал вместо успеха.',
    ]);
    setLocale('en');
    expect(artifactGeneratedDescription(item).split('\n').slice(4, 10)).toEqual([
      'Reaction “Стойкость” — you fail a saving throw (Dexterity): reroll the saving throw.',
      'Reaction “Поддержка” — an ally within 10 ft fails a saving throw (Dexterity): add +1d4 to the saving throw.',
      'Reaction “Уклонение” — you fail a saving throw: succeed instead of failing.',
      'Reaction “Щит” — an ally within 10 ft fails a saving throw: take the damage instead.',
      'Reaction “Помеха” — an enemy within 30 ft succeeds on a saving throw: penalty 2 to the saving throw.',
      'Reaction “Провал” — an enemy within 10 ft succeeds on a saving throw: fail instead of succeeding.',
    ]);
  });

  it('реакции хуков 13–16 в описании (RU/EN)', () => {
    setLocale('ru');
    const item = sample({
      uses: [{ id: 'reaction-2', name: 'Залп', max: 1, reset: 'long' }],
      mechanics: {
        reactions: [
          {
            id: 'interrupt',
            name: 'Разрыв',
            hook: { kind: 'enemySpellCast', radiusFeet: 60 },
            effect: { kind: 'interruptSpell', dc: 15 },
          },
          {
            id: 'absorb',
            name: 'Поглощение',
            hook: { kind: 'enemySpellCast', radiusFeet: 30 },
            effect: { kind: 'absorbSpell', restore: 'use', use: 'reaction-2' },
          },
          {
            id: 'root',
            name: 'Корни',
            hook: { kind: 'enemyLeavesReach' },
            effect: { kind: 'stopMovement', save: { ability: 'str', dc: 14 } },
          },
          {
            id: 'yank',
            name: 'Рывок',
            hook: { kind: 'enemyLeavesReach' },
            effect: { kind: 'moveTarget', move: 'pull' },
          },
          {
            id: 'blast',
            name: 'Взрыв',
            hook: { kind: 'enemyDied', radiusFeet: 30 },
            effect: {
              kind: 'burst',
              radiusFeet: 15,
              damage: { dice: '2d6', damageType: 'fire' },
              save: { ability: 'dex', dc: 15, halfDamage: true },
              conditions: ['prone'],
              duration: { type: 'rounds', rounds: 1 },
            },
          },
          {
            id: 'edge',
            name: 'Грань',
            hook: { kind: 'enemyDied', radiusFeet: 20 },
            effect: {
              kind: 'empowerNextAttack',
              damage: { dice: '1d6', damageType: 'fire' },
              attackBonus: 2,
              advantage: true,
            },
          },
          {
            id: 'raise',
            name: 'Поднять',
            hook: { kind: 'enemyDied', radiusFeet: 20 },
            effect: { kind: 'summon', libraryItemId: 'lib-wolf' },
          },
          {
            id: 'last',
            name: 'Последний шанс',
            hook: { kind: 'allyDowned', radiusFeet: 30 },
            effect: { kind: 'stayAtOneHp' },
          },
          {
            id: 'heal',
            name: 'Спасение',
            hook: { kind: 'allyDowned', radiusFeet: 30 },
            effect: { kind: 'heal', amount: '2d4' },
          },
          {
            id: 'move',
            name: 'Рывок',
            hook: { kind: 'allyDowned', radiusFeet: 30 },
            effect: { kind: 'moveAlly' },
          },
        ],
      },
    });
    const ruText = artifactGeneratedDescription(item);
    expect(ruText).toContain(
      'Реакция «Разрыв» — противник в радиусе 60 фт накладывает заклинание: прервать заклинание (проверка кастера против СЛ 15).'
    );
    expect(ruText).toContain(
      'Реакция «Поглощение» — противник в радиусе 30 фт накладывает заклинание: поглотить заклинание и восстановить 1 использование «Залп».'
    );
    expect(ruText).toContain(
      'Реакция «Корни» — противник выходит из зоны контроля: остановить перемещение (спасбросок Силы СЛ 14; при провале скорость 0).'
    );
    expect(ruText).toContain(
      'Реакция «Рывок» — противник выходит из зоны контроля: перемещение цели: притянуть к носителю.'
    );
    expect(ruText).toContain('волна по противникам в радиусе 15 фт: урон 2к6 (огонь)');
    expect(ruText).toContain('состояние: Сбит с ног');
    expect(ruText).toContain('усилить следующую атаку: урон 1к6 (огонь), +2 к броску атаки, с преимуществом');
    expect(ruText).toContain(
      'Реакция «Поднять» — противник умирает в радиусе 20 фт: призвать существо из библиотеки рядом с телом.'
    );
    expect(ruText).toContain(
      'Реакция «Последний шанс» — союзник в радиусе 30 фт падает до 0 HP: остаться на 1 HP (в сознании).'
    );
    expect(ruText).toContain('лечение союзника: 2к4');
    expect(ruText).toContain('притянуть союзника к носителю');

    setLocale('en');
    const enText = artifactGeneratedDescription(item);
    expect(enText).toContain(
      'Reaction “Корни” — an enemy leaves your control zone: stop movement (Strength save DC 14; on failure speed 0).'
    );
    expect(enText).toContain('burst against enemies within 15 ft: damage 2d6 (fire)');
    expect(enText).toContain(
      'Reaction “Грань” — an enemy dies within 20 ft: empower the next attack: damage 1d6 (fire), +2 to the attack roll, with advantage.'
    );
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

  it('описание перечисляет все эффекты реакции с целями', () => {
    setLocale('ru');
    const item = sample({
      mechanics: {
        reactions: [
          {
            id: 'combo',
            name: 'Комбо',
            hook: { kind: 'hitByAttack' },
            effects: [
              {
                kind: 'applyEffect',
                modifiers: [{ target: 'ac', mode: 'add', value: 5 }],
                duration: { type: 'attack' },
              },
              {
                kind: 'attackResponse',
                damage: { dice: '1d6', damageType: 'fire' },
              },
            ],
          },
        ],
      },
    });
    expect(artifactGeneratedDescription(item)).toContain(
      'Реакция «Комбо» — попадание атакой по тебе: эффект на себя: КЗ +5, только против этой атаки; ответ атакующему: урон 1к6 (огонь).'
    );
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

  it('кастомное оружие: строки оружия и оружейные фильтры модификаторов в описании', () => {
    setLocale('ru');
    const item = sample({
      key: 'CUSTOM:Молот гигантов',
      name: 'Молот гигантов',
      slot: 'held',
      weapon: {
        weaponKey: 'XPHB:Warhammer',
        bonus: 3,
        magic: true,
        thrown: { normal: 20, long: 60 },
        returning: true,
        critThreshold: 19,
        attackAbility: 'cha',
        icon: 2,
        extraDamage: '1d8thunder',
      },
      mechanics: {
        effects: [
          {
            light: { bright: 20, dim: 20 },
            modifiers: [
              {
                target: 'damage',
                mode: 'add',
                value: '2d8force',
                filter: { weapon: true, weaponKey: 'XPHB:Warhammer', targetTypes: ['giant'], nat20: true },
              },
            ],
          },
        ],
      },
    });
    const text = artifactGeneratedDescription(item);
    expect(text).toContain('Оружие:');
    expect(text).toContain('+3 к броскам атаки и урона этим оружием.');
    expect(text).toContain('Атаки этим оружием считаются магическими.');
    expect(text).toContain('Метательное: 20/60 фт.');
    expect(text).toContain('Возвращается в руку после броска.');
    expect(text).toContain('Критическое попадание на 19–20.');
    expect(text).toContain('только: Великан');
    expect(text).toContain('только на натуральной 20');
    expect(text).toContain('оружие:');
    expect(text).toContain('Атака и урон — от характеристики: Харизма.');
    expect(text).toContain('Дополнительный урон при попадании: 1к8thunder.');
    expect(text).toContain('Свет: 20/20 фт.');
  });

  it('кастомное оружие: райдеры попадания видны в описании (условия, эффекты, стоимость) (RU/EN)', () => {
    setLocale('ru');
    const item = sample({
      key: 'CUSTOM:Клинок',
      name: 'Клинок',
      slot: 'held',
      weapon: { weaponKey: 'XPHB:Longsword', bonus: 1, magic: true },
      uses: [{ id: 'flame', name: 'Пламя', max: 1, reset: 'long' }],
      onHit: [
        {
          id: 'crit',
          condition: { crit: 'any' },
          damage: { dice: '1d8', damageType: 'fire' },
        },
        {
          id: 'bane',
          name: 'Кара',
          charges: [1, 2, 3],
          bonusAction: true,
          condition: {
            crit: 'nat20',
            targetTypes: ['undead', 'fiend'],
            excludeTargetTypes: ['construct'],
            bloodied: true,
          },
          damage: { dice: '1d6', damageType: 'force', perCharge: true },
          heal: '1d4',
          pushFeet: 10,
          save: {
            ability: 'con',
            dc: 15,
            onFail: {
              duration: { type: 'rounds', rounds: 10 },
              conditions: ['poisoned', 'prone'],
            },
          },
        },
        {
          id: 'flame',
          use: 'flame',
          damage: { dice: '2d6', damageType: 'fire' },
          pullFeet: 15,
        },
      ],
    });
    const text = artifactGeneratedDescription(item);
    expect(text).toContain('При попадании (только при крите): доп. урон 1к8 (огонь).');
    expect(text).toContain(
      '«Кара» — при попадании (только на натуральной 20; только: Нежить, Исчадие; кроме: Конструкт; цель ≤ половины HP): доп. урон 1к6 (силовой) за каждый потраченный заряд; лечение себе: 1к4; отбросить на 10 фт; спасбросок Телосложения СЛ 15; при провале: Отравлен, Сбит с ног, длительность: 10 раунд, расход: 1–3 заряда, требует бонусное действие.'
    );
    expect(text).toContain(
      'При попадании: доп. урон 2к6 (огонь); притянуть на 15 фт, расход: 1 использование (длинный отдых).'
    );

    setLocale('en');
    const en = artifactGeneratedDescription(item);
    expect(en).toContain('On a hit (on critical hit only): extra damage 1d8 (fire).');
    expect(en).toContain(
      '“Кара” — on a hit (on natural 20 only; only: Undead, Fiend; except: Construct; target at half HP or less): extra damage 1d6 (force) per charge spent; heal self: 1d4; push 10 ft; Constitution save DC 15; on a failed save: Poisoned, Prone, duration: 10 rounds, cost: 1–3 charges, requires a bonus action.'
    );
    expect(en).toContain('On a hit: extra damage 2d6 (fire); pull 15 ft, cost: 1 use (a long rest).');
  });

  it('триггеры предмета видны в описании (RU/EN)', () => {
    setLocale('ru');
    const item = sample({
      mechanics: {
        triggers: [
          {
            id: 't1',
            name: 'Кара',
            trigger: 'saveFailed',
            triggerAbility: 'dex',
            radiusFeet: 10,
            side: 'hostile',
            chargeCost: 1,
            oncePerTurn: true,
            save: { ability: 'con' },
            dc: 15,
            damage: { dice: '2d6', types: ['fire'] },
            effects: [{ condition: 'poisoned', duration: { type: 'rounds', rounds: 2 } }],
            selfEffects: [{ condition: 'invisible', duration: { type: 'rounds', rounds: 1 } }],
            tempHp: '1d6',
            force: { kind: 'pull', feet: 10 },
          },
        ],
      },
    });
    expect(artifactGeneratedDescription(item)).toContain(
      'Триггер «Кара» — При провале спасброска (Ловкость) (радиус 10 фт, враги): спасбросок Телосложения СЛ 15 (половина урона при успехе); урон 2к6 (огонь); состояние: Отравлен, длительность: 2 раунд; притянуть на 10 фт; на себя: состояние: Невидим, длительность: 1 раунд; временные HP: 1к6, расход: 1 заряд, не чаще раза в ход.'
    );
    setLocale('en');
    expect(artifactGeneratedDescription(item)).toContain(
      'Trigger “Кара” — On a failed save (Dexterity) (radius 10 ft, enemies): Constitution save DC 15 (half damage on success); damage 2d6 (fire); condition: Poisoned, duration: 2 rounds; pull 10 ft; on self: condition: Invisible, duration: 1 rounds; temporary HP: 1d6, cost: 1 charge, once per turn.'
    );
  });
});
