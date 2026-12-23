import { describe, expect, it } from 'vitest';
import { type CharacterSheet, type EffectInstance, type Sense } from 'shared/domain';
import { emptyAttack } from 'shared';
import bestiaryData from 'shared/bestiaryData';
import { makeCombatRoom, makeResources, makeRoom, makeToken } from '../test/fixtures';
import { actorStats, freezeCharacterTokens } from './actor';

function sheet(overrides: Partial<CharacterSheet> = {}): CharacterSheet {
  return {
    name: 'Конан',
    abilities: { str: 16, dex: 14, con: 12, int: 10, wis: 10, cha: 8 },
    proficiencyBonus: '2',
    saves: {},
    skills: {},
    attacks: [{ ...emptyAttack(), name: 'Меч', hit: 'd20+5', damage: 'd8+3' }],
    classes: [],
    spells: [],
    hpMax: '',
    ac: '16',
    acManual: true,
    speed: 25,
    senses: [{ type: 'darkvision', range: 60 }],
    damageDefenses: [{ id: 'd1', type: 'resistance', damageType: 'fire' }],
    ...overrides,
  };
}

describe('actorStats', () => {
  it('персонаж: имя/статы из листа, HP из ресурсов, инициатива от Ловкости', () => {
    const room = makeRoom({
      controllers: { p1: 'lib1' },
      sheets: { p1: sheet() },
      resources: { p1: makeResources({ hp: { current: 12, max: 20, temp: 3, deathSuccesses: 0, deathFailures: 0 } }) },
    });
    const token = makeToken('t1', {
      libraryItemId: 'lib1',
      name: 'Токен',
      initiativeBonus: '+9',
      ac: '10',
      speed: 30,
      senses: [{ type: 'blindsight', range: 10 }],
    });

    const stats = actorStats(room, token);
    expect(stats.character).toBe(true);
    expect(stats.controllerId).toBe('p1');
    expect(stats.name).toBe('Конан');
    expect(stats.ac).toBe(16);
    expect(stats.speed).toBe(25);
    expect(stats.initiativeBonus).toBe('+2');
    expect(stats.hp).toEqual({ max: 20, current: 12, temp: 3 });
    expect(stats.attacks.map((a) => a.name)).toEqual(['Меч']);
    expect(stats.senses).toEqual([{ type: 'darkvision', range: 60 }]);
    expect(stats.damageDefenses).toEqual([{ id: 'd1', type: 'resistance', damageType: 'fire' }]);
    expect(stats.abilities?.str).toBe(16);
    // Вид/заморозка собираются из этих же полей (единый маппинг).
    expect(stats.cells).toBe(1);
    expect(stats.description).toBe('');
    expect(stats.statblock?.abilities.str).toBe(16);
  });

  it('бонусы спасбросков от эффектов/предмета видны в saves и statblock (включая непрофильные)', () => {
    const amulet: EffectInstance = {
      id: 'e-amulet',
      name: 'Amulet of mind shield',
      duration: { type: 'permanent' },
      modifiers: [
        { id: 'm1', target: 'save', mode: 'add', value: 2, filter: { ability: 'int' } },
        { id: 'm2', target: 'save', mode: 'add', value: 2, filter: { ability: 'wis' } },
        { id: 'm3', target: 'save', mode: 'add', value: 2, filter: { ability: 'cha' } },
      ],
    };
    const room = makeRoom({
      controllers: { p1: 'lib1' },
      sheets: {
        p1: sheet({
          abilities: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 8 },
          saves: { int: true, wis: true },
        }),
      },
    });
    const token = makeToken('t1', { libraryItemId: 'lib1', effects: [amulet] });
    const stats = actorStats(room, token);
    // int: 3 + 2(владение) + 2; wis: 0 + 2 + 2; cha: -1 + 2 (без владения, но с бонусом предмета)
    expect(stats.saves).toEqual({ int: 7, wis: 4, cha: 1 });
    expect(stats.statblock?.saves).toEqual({ int: 7, wis: 4, cha: 1 });
  });

  it('персонаж без настроенных ресурсов: HP из полей токена', () => {
    const room = makeRoom({ controllers: { p1: 'lib1' }, sheets: { p1: sheet() } });
    const token = makeToken('t1', { libraryItemId: 'lib1', hpMax: '9', hpCurrent: 4, hpTemp: 1 });

    expect(actorStats(room, token).hp).toEqual({ max: 9, current: 4, temp: 1 });
  });

  it('пустое имя в листе — фолбэк на имя токена', () => {
    const room = makeRoom({ controllers: { p1: 'lib1' }, sheets: { p1: sheet({ name: '  ' }) } });
    const token = makeToken('t1', { libraryItemId: 'lib1', name: 'Странник' });

    expect(actorStats(room, token).name).toBe('Странник');
  });

  it('AC: авто-режим считает по броне и щиту, ручной — берёт значение листа', () => {
    const auto = sheet({
      ac: '10',
      acManual: false,
      abilities: { str: 10, dex: 16, con: 10, int: 10, wis: 10, cha: 10 },
      inventory: [
        { id: 'a', key: 'XPHB:Scale Mail', equipped: true },
        { id: 's', key: 'XPHB:Shield', equipped: true, hand: 'left' },
      ],
    });
    const room = makeRoom({ controllers: { p1: 'lib1' }, sheets: { p1: auto } });
    const token = makeToken('t1', { libraryItemId: 'lib1' });
    expect(actorStats(room, token).ac).toBe(18); // Scale Mail 14 + Dex 2 (потолок) + щит 2

    const manualRoom = makeRoom({
      controllers: { p1: 'lib1' },
      sheets: { p1: { ...auto, acManual: true, ac: '12' } },
    });
    expect(actorStats(manualRoom, token).ac).toBe(12);
  });

  it('монстр/призыв без листа: статы и инициатива из токена', () => {
    const room = makeRoom();
    const senses: Sense[] = [{ type: 'blindsight', range: 30 }];
    const token = makeToken('t1', {
      name: 'Гоблин',
      ac: '15',
      speed: 20,
      hpMax: '12',
      hpCurrent: 7,
      initiativeBonus: '+1',
      senses,
      attacks: [{ ...emptyAttack(), name: 'Кинжал', hit: 'd20+4', damage: 'd4+2' }],
      damageDefenses: [{ id: 'd2', type: 'immunity', damageType: 'poison' }],
      statblock: { abilities: { str: 8, dex: 16, con: 10, int: 10, wis: 8, cha: 8 } },
    });

    const stats = actorStats(room, token);
    expect(stats.character).toBe(false);
    expect(stats.name).toBe('Гоблин');
    expect(stats.ac).toBe(15);
    expect(stats.speed).toBe(20);
    expect(stats.initiativeBonus).toBe('+1');
    expect(stats.hp).toEqual({ max: 12, current: 7, temp: 0 });
    expect(stats.abilities?.dex).toBe(16);
    expect(stats.attacks.map((a) => a.name)).toEqual(['Кинжал']);
    expect(stats.senses).toEqual(senses);
    expect(stats.damageDefenses).toEqual([{ id: 'd2', type: 'immunity', damageType: 'poison' }]);
  });

  it('Wild Shape: физические статы зверя, ментальные свои, владения сохраняются', () => {
    const wolf = bestiaryData.entries.find((e) => e.key === 'XMM:Wolf')!;
    const room = makeRoom({
      controllers: { p1: 'lib1' },
      sheets: { p1: sheet({ abilities: { str: 10, dex: 12, con: 12, int: 10, wis: 10, cha: 8 }, saves: { con: true } }) },
      resources: { p1: makeResources() },
    });
    const token = makeToken('t1', {
      libraryItemId: 'lib1',
      shape: { key: 'XMM:Wolf', name: 'Wolf', kind: 'wildShape', hp: 6, maxHp: 6, ac: 12 },
    });

    const stats = actorStats(room, token);
    expect(stats.abilities?.str).toBe(wolf.abilities.str);
    expect(stats.abilities?.con).toBe(wolf.abilities.con);
    expect(stats.abilities?.int).toBe(10);
    // Своё владение CON: мод +1 + бонус владения 2 = +3 (у зверя явных спасбросков нет).
    expect(stats.saves?.con).toBe(3);
    expect(stats.speed).toBe(wolf.speed);
  });

  it('Polymorph: статы и спасброски целиком из статблока зверя, свои владения не действуют', () => {
    const wolf = bestiaryData.entries.find((e) => e.key === 'XMM:Wolf')!;
    const room = makeRoom({
      controllers: { p1: 'lib1' },
      sheets: { p1: sheet({ abilities: { str: 10, dex: 12, con: 12, int: 10, wis: 10, cha: 8 }, saves: { con: true } }) },
      resources: { p1: makeResources() },
    });
    const token = makeToken('t1', {
      libraryItemId: 'lib1',
      shape: { key: 'XMM:Wolf', name: 'Wolf', kind: 'polymorph', hp: 11, maxHp: 11, ac: 12 },
    });

    const stats = actorStats(room, token);
    expect(stats.abilities).toEqual(wolf.abilities);
    expect(stats.abilities?.int).toBe(wolf.abilities.int);
    // У волка нет явных спасбросков — своё владение CON не подмешивается.
    expect(stats.saves).toBeUndefined();
    expect(stats.senses).toEqual(wolf.senses);
  });

  it('монстр в форме: статы зверя из резолвера, HP — поля токена', () => {
    const wolf = bestiaryData.entries.find((e) => e.key === 'XMM:Wolf')!;
    const room = makeRoom();
    const token = makeToken('t1', {
      name: 'Огр',
      ac: '11',
      hpMax: '30',
      hpCurrent: 30,
      shape: { key: 'XMM:Wolf', name: 'Wolf', kind: 'polymorph', hp: 11, maxHp: 11, ac: 12 },
    });

    const stats = actorStats(room, token);
    expect(stats.character).toBe(false);
    expect(stats.name).toBe('Wolf');
    expect(stats.ac).toBe(12);
    expect(stats.speed).toBe(wolf.speed);
    expect(stats.cells).toBe(1);
    expect(stats.statblock?.cr).toBe('1/4');
    expect(stats.statblock?.actions?.length).toBeGreaterThan(0);
    expect(stats.hp).toEqual({ max: 30, current: 30, temp: 0 });
  });
});

describe('freezeCharacterTokens', () => {
  it('снимает форму и сохраняет свои поля (включая мультиатаку статблока)', () => {
    const token = makeToken('t1', {
      libraryItemId: 'lib1',
      name: 'Токен',
      description: 'своё описание',
      imageUrl: 'own.png',
      cells: 2,
      shape: { key: 'XMM:Wolf', name: 'Wolf', kind: 'wildShape', hp: 6, maxHp: 6, ownCells: 1 },
    });
    const room = makeCombatRoom([token], { p1: 'lib1' });
    room.sheets.p1 = sheet({ classes: [{ className: 'fighter', level: 5 }] });
    room.resources = {
      p1: makeResources({ hp: { current: 10, max: 20, temp: 2, deathSuccesses: 0, deathFailures: 0 } }),
    };

    const changed = freezeCharacterTokens(room, 'p1');
    expect(changed.map((c) => c.token.id)).toEqual(['t1']);
    expect(token.shape).toBeUndefined();
    expect(token.cells).toBe(1);
    expect(token.name).toBe('Конан');
    expect(token.description).toBe('своё описание');
    expect(token.imageUrl).toBe('own.png');
    expect(token.ac).toBe('16');
    expect(token.hpMax).toBe('20');
    expect(token.hpCurrent).toBe(10);
    expect(token.statblock?.multiattack).toBe(2);
  });
});
