import { describe, expect, it } from 'vitest';
import { type LibraryItem } from 'shared/domain';
import { normalizeTokenFields } from 'shared';
import { makeRoom } from '../test/fixtures';
import { addToken, clearCharacterStats } from './tokens';

const deps = { saveSoon: () => void 0 };

const item = (over: Partial<LibraryItem> = {}): LibraryItem => ({
  ...normalizeTokenFields({
    name: 'Гоблин',
    ac: '15',
    hpMax: '7',
    attacks: [{ name: 'Скимитар', hit: '+4', damage: '1d6+2', rangeType: 'melee', rangeNormal: 5, rangeLong: 0 }],
  }),
  id: 'l1',
  ...over,
});

describe('clearCharacterStats', () => {
  it('обнуляет все производные поля', () => {
    const room = makeRoom();
    const token = addToken(deps, room, 'm1', item(), 0, 0, '')!;
    clearCharacterStats(token);
    expect(token).toMatchObject({
      ac: '',
      hpMax: '',
      hpCurrent: 0,
      hpTemp: 0,
      attacks: [],
      damageDefenses: [],
      initiativeBonus: '',
    });
  });
});

describe('addToken: состояния шаблона', () => {
  it('копирует состояния шаблона каждому токену отдельным набором', () => {
    const room = makeRoom();
    const template = item({
      conditions: [
        { key: 'hidden', name: 'Скрытый', rounds: null },
        { key: 'stunned', name: 'Ошеломлён', rounds: 2 },
      ],
    });
    const a = addToken(deps, room, 'm1', template, 0, 0, '')!;
    const b = addToken(deps, room, 'm1', template, 100, 0, '')!;
    expect(a.conditions).toEqual(template.conditions);
    expect(b.conditions).toEqual(template.conditions);
    expect(a.conditions[0]).not.toBe(template.conditions![0]);
    a.conditions[0]!.rounds = 5;
    expect(template.conditions![0]!.rounds).toBeNull();
    expect(b.conditions[0]!.rounds).toBeNull();
  });
});

describe('addToken: статы персонажа и монстра', () => {
  it('монстру восприятие и высота из шаблона, персонажу senses — пустые', () => {
    const senses = [{ type: 'darkvision' as const, range: 60 }];
    const monster = addToken(deps, makeRoom(), 'm1', item({ senses, elevation: 30 }), 0, 0, '')!;
    expect(monster.senses).toEqual(senses);
    expect(monster.elevation).toBe(30);

    const character = addToken(
      deps,
      makeRoom({ controllers: { p1: 'l1' } }),
      'm1',
      item({ isPlayerToken: true, senses }),
      0,
      0,
      ''
    )!;
    expect(character.senses).toEqual([]);
  });

  it('монстру статы из предмета, персонажу — пустые (истина в листе)', () => {
    const monsterRoom = makeRoom();
    const monster = addToken(deps, monsterRoom, 'm1', item(), 0, 0, '')!;
    expect(monster).toMatchObject({ ac: '15', hpMax: '7', hpCurrent: 7 });
    expect(monster.attacks).toHaveLength(1);

    const charRoom = makeRoom({ controllers: { p1: 'l1' } });
    const character = addToken(deps, charRoom, 'm1', item({ isPlayerToken: true }), 0, 0, '')!;
    expect(character).toMatchObject({
      ac: '',
      hpMax: '',
      hpCurrent: 0,
      attacks: [],
      damageDefenses: [],
      initiativeBonus: '',
    });
  });
});
