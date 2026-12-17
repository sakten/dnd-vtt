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
      heal: '1d4',
      components: [
        { kind: 'resistance', damageType: 'fire', durationMin: 60 },
        { kind: 'abilitySet', ability: 'str', value: 21, durationMin: 60 },
        { kind: 'tempHp', amount: 5, durationMin: 60 },
        { kind: 'condition', condition: 'invisible', breakOn: ['attack', 'damage'], durationMin: 60 },
        { kind: 'modifier', target: 'ac', mode: 'add', value: '2', durationMin: 10 },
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
          durationMin: 60,
        },
        { kind: 'spell', spellKey: 'XPHB:Haste', stripOnEnd: true, durationMin: 10 },
      ],
    };
    const item = draftToItem(draft);
    expect(item).toMatchObject({
      key: 'CUSTOM:Огненный спринт',
      name: 'Огненный спринт',
      source: 'CUSTOM',
      consumable: 'potion',
      color: '#ff7a3c',
      use: { cost: 'bonus', heal: '1d4' },
    });
    expect(item.use?.effects).toHaveLength(6);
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
      { spellKey: 'XPHB:Haste', durationRounds: 100, stripOnEnd: true },
    ]);

    const back = itemToDraft(item);
    expect(back.components.map((component) => component.kind)).toEqual([
      'resistance',
      'abilitySet',
      'tempHp',
      'condition',
      'modifier',
      'action',
      'spell',
    ]);
    expect(back.key).toBe(item.key);
    expect(back.heal).toBe('1d4');
  });

  it('валидация: имя, пустое зелье, формула лечения и параметры эффектов', () => {
    expect(validatePotionDraft(blankPotionDraft())).toBe('name');
    expect(validatePotionDraft({ ...blankPotionDraft(), name: 'Пустое' })).toBe('empty');
    expect(validatePotionDraft({ ...blankPotionDraft(), name: 'Тест', heal: 'abc' })).toBe('heal');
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
