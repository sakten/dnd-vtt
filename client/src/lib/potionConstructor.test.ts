import { describe, expect, it } from 'vitest';
import {
  blankComponent,
  blankPotionDraft,
  draftToItem,
  itemToDraft,
  validatePotionDraft,
  type PotionDraft,
} from './potionConstructor';

describe('конструктор зелий: сериализация', () => {
  it('произвольная комбинация эффектов собирается в кастомное зелье', () => {
    const draft: PotionDraft = {
      ...blankPotionDraft(),
      name: 'Огненный спринт',
      description: 'Моё зелье',
      color: '#ff7a3c',
      durationMin: 60,
      heal: '1d4',
      components: [
        { kind: 'defense', mode: 'resistance', damageType: 'fire' },
        { kind: 'abilitySet', ability: 'str', value: 21 },
        { kind: 'tempHp', amount: 5 },
        { kind: 'condition', condition: 'invisible', breakOn: ['attack', 'damage'] },
        { kind: 'modifier', target: 'ac', mode: 'add', value: '2' },
        {
          kind: 'action',
          name: 'Выдох',
          cost: 'bonus',
          rangeFeet: 30,
          save: 'dex',
          half: true,
          dc: 13,
          dice: '2d6',
          damageType: 'fire',
          charges: 2,
        },
        { kind: 'spell', spellKey: 'XPHB:Haste', stripOnEnd: true },
      ],
    };
    const item = draftToItem(draft);
    expect(item).toMatchObject({
      key: 'CUSTOM:Огненный спринт',
      name: 'Огненный спринт',
      source: 'CUSTOM',
      consumable: 'potion',
      color: '#ff7a3c',
      use: { cost: 'bonus', durationRounds: 600, heal: '1d4' },
    });
    expect(item.use?.effects).toHaveLength(6);
    expect(item.use?.effects?.every((effect) => effect.durationRounds === 600)).toBe(true);
    expect(item.use?.effects?.[0]?.modifiers).toEqual([
      { target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } },
    ]);
    expect(item.use?.effects?.[1]?.abilitySet).toEqual({ str: 21 });
    expect(item.use?.effects?.[2]?.tempHp).toBe(5);
    expect(item.use?.effects?.[3]).toMatchObject({
      conditions: ['invisible'],
      triggers: [
        { on: 'ownAttackRoll', endEffect: true },
        { on: 'ownDamageDealt', endEffect: true },
      ],
    });
    expect(item.use?.effects?.[4]?.modifiers).toEqual([{ target: 'ac', mode: 'add', value: 2 }]);
    expect(item.use?.effects?.[5]).toMatchObject({
      durationRounds: 600,
      charges: { count: 2 },
      fixedDc: 13,
      actions: [
        {
          id: 'action',
          name: 'Выдох',
          cost: 'bonus',
          def: {
            resolution: 'save',
            save: { ability: 'dex', half: true },
            damage: { dice: '2d6', types: ['fire'] },
            targeting: { kind: 'creature', range: 30 },
          },
        },
      ],
    });
    expect(item.use?.spellEffects).toEqual([
      { spellKey: 'XPHB:Haste', durationRounds: 600, stripOnEnd: true },
    ]);

    const back = itemToDraft(item);
    expect(back.components.map((component) => component.kind)).toEqual([
      'defense',
      'abilitySet',
      'tempHp',
      'condition',
      'modifier',
      'action',
      'spell',
    ]);
    expect(back.key).toBe(item.key);
    expect(back.heal).toBe('1d4');
    expect(back.durationMin).toBe(60);
  });

  it('защита от урона: сопротивления, иммунитеты и уязвимости (в т.ч. все типы)', () => {
    const item = draftToItem({
      ...blankPotionDraft(),
      name: 'Защиты',
      components: [
        { kind: 'defense', mode: 'immunity', damageType: 'fire' },
        { kind: 'defense', mode: 'vulnerability', damageType: '' },
      ],
    });
    expect(item.use?.effects?.[0]?.modifiers).toEqual([
      { target: 'damage', mode: 'immunity', filter: { damageType: 'fire' } },
    ]);
    expect(item.use?.effects?.[1]?.modifiers).toEqual([{ target: 'damage', mode: 'vulnerability' }]);
    expect(itemToDraft(item).components).toEqual([
      { kind: 'defense', mode: 'immunity', damageType: 'fire' },
      { kind: 'defense', mode: 'vulnerability', damageType: '' },
    ]);
  });

  it('конструктор читает массивы effects/spellEffects, текст ДМ и общую длительность', () => {
    const item = draftToItem({ ...blankPotionDraft(), name: 'Зелье', description: 'Текст ДМ', durationMin: 15 });
    item.use = {
      cost: 'bonus',
      durationRounds: 150,
      effects: [
        { durationRounds: 150, tempHp: 5 },
        { durationRounds: 150, abilitySet: { str: 21 } },
      ],
      spellEffects: [{ spellKey: 'XPHB:Haste', durationRounds: 150, stripOnEnd: true }],
    };
    const draft = itemToDraft(item);
    expect(draft.durationMin).toBe(15);
    expect(draft.description).toBe('Текст ДМ');
    expect(draft.components.map((component) => component.kind)).toEqual(['tempHp', 'abilitySet', 'spell']);
    const resaved = draftToItem({ ...draft, durationMin: 30 });
    expect(resaved.use?.durationRounds).toBe(300);
    expect(resaved.use?.effects?.map((effect) => effect.durationRounds)).toEqual([300, 300]);
    expect(resaved.use?.spellEffects?.[0]?.durationRounds).toBe(300);
  });

  it('описание ДМ хранится отдельно от авто-блока (пустое допустимо)', () => {
    const item = draftToItem({ ...blankPotionDraft(), name: 'Пустое описание' });
    expect(item.description).toBe('');
  });

  it('валидация: имя, пустое зелье, формула лечения и параметры эффектов', () => {
    expect(validatePotionDraft(blankPotionDraft())).toBe('name');
    expect(validatePotionDraft({ ...blankPotionDraft(), name: 'Пустое' })).toBe('empty');
    expect(validatePotionDraft({ ...blankPotionDraft(), name: 'Тест', heal: 'abc' })).toBe('heal');
    expect(validatePotionDraft({ ...blankPotionDraft(), name: 'Тест', durationMin: 0 })).toBe('component');
    const brokenAction = {
      ...blankPotionDraft(),
      name: 'Тест',
      components: [{ ...blankComponent('action'), dice: 'abc' }],
    };
    expect(validatePotionDraft(brokenAction)).toBe('component');
    expect(
      validatePotionDraft({
        ...blankPotionDraft(),
        name: 'Ок',
        components: [blankComponent('spell')],
      })
    ).toBeNull();
  });
});
