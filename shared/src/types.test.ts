import { describe, expect, it } from 'vitest';
import { emptyCombatState, emptyTurnState } from './domain/combat';
import { DEFAULT_SPEED, MAX_ATTACKS } from './domain/core';
import { applyDamageDefenses } from './domain/damage';
import {
  activeAttacks,
  normalizeActions,
  normalizeAttacks,
  normalizeCombatState,
  normalizeConditions,
  normalizeDamageDefenses,
  normalizeEffects,
  normalizeLibraryItem,
  normalizeSheet,
  normalizeSheetSpells,
  normalizeStatblock,
  normalizeToken,
  normalizeTurnState,
} from './normalize';
import { redactLibraryItem, redactToken } from './fields';

describe('normalizeAttacks', () => {
  it('по умолчанию — одна пустая строка', () => {
    expect(normalizeAttacks(undefined)).toHaveLength(1);
    expect(normalizeAttacks([])).toHaveLength(1);
  });

  it('сохраняет динамическую длину и обрезает пустые строки в конце', () => {
    expect(normalizeAttacks([{ name: 'Меч' }, { name: 'Лук' }])).toHaveLength(2);
    expect(normalizeAttacks([{ name: 'Меч' }, { name: '' }])).toHaveLength(1);
    expect(normalizeAttacks([{ name: '' }, { name: 'Меч' }])).toHaveLength(2);
  });

  it('ограничивает список сверху MAX_ATTACKS', () => {
    const many = Array.from({ length: MAX_ATTACKS + 5 }, (_, i) => ({ name: `A${i}` }));
    expect(normalizeAttacks(many)).toHaveLength(MAX_ATTACKS);
  });

  it('сохраняет ключ оружия и хват, отбрасывает мусор', () => {
    const [kept] = normalizeAttacks([{ name: 'Меч', weaponKey: 'XPHB:Longsword', grip: '2h' }]);
    expect(kept?.weaponKey).toBe('XPHB:Longsword');
    expect(kept?.grip).toBe('2h');
    const [bad] = normalizeAttacks([{ name: 'Меч', weaponKey: 42, grip: 'three' }] as never);
    expect(bad?.weaponKey).toBeUndefined();
    expect(bad?.grip).toBeUndefined();
  });

  it('сохраняет пометки ручных формул (manualHit/manualDamage)', () => {
    const [manual] = normalizeAttacks([{ name: 'Меч', manualHit: true, manualDamage: true }]);
    expect(manual?.manualHit).toBe(true);
    expect(manual?.manualDamage).toBe(true);
    const [auto] = normalizeAttacks([{ name: 'Меч', manualHit: false }]);
    expect(auto?.manualHit).toBe(false);
    const [legacy] = normalizeAttacks([{ name: 'Меч' }]);
    expect(legacy?.manualHit).toBeUndefined();
  });
});

describe('normalizeSheet', () => {
  it('сохраняет список оружия', () => {
    const sheet = normalizeSheet({
      attacks: [
        { name: 'A', hit: 'd20', damage: 'd6', rangeType: 'melee', rangeNormal: 5, rangeLong: 0 },
        { name: 'B', hit: 'd20', damage: 'd4', rangeType: 'ranged', rangeNormal: 80, rangeLong: 320 },
        { name: 'C', hit: '', damage: '', rangeType: 'none', rangeNormal: 0, rangeLong: 0 },
      ],
    });
    expect(sheet.attacks.map((a) => a.name)).toEqual(['A', 'B', 'C']);
  });

  it('нормализует класс брони (AC)', () => {
    expect(normalizeSheet({}).ac).toBe('');
    expect(normalizeSheet({ ac: '18' }).ac).toBe('18');
    expect(normalizeSheet({ ac: 'x'.repeat(20) }).ac).toHaveLength(10);
  });

  it('сохраняет вид и чистит его выборы', () => {
    expect(normalizeSheet({ race: { key: 'XPHB:Elf', choices: { lineage: 'drow', skill: 'perception' } } }).race).toEqual({
      key: 'XPHB:Elf',
      choices: { lineage: 'drow', skill: 'perception' },
    });
    expect(normalizeSheet({ race: { key: '' } }).race).toBeUndefined();
    expect(normalizeSheet({ race: { key: 'XPHB:Elf', choices: { lineage: 42, skill: '  ' } } } as unknown as Parameters<typeof normalizeSheet>[0]).race).toEqual({
      key: 'XPHB:Elf',
    });
  });
});

describe('normalizeSheetSpells', () => {
  it('фильтрует плохие записи и дедуплицирует', () => {
    const spells = normalizeSheetSpells([
      { key: 'XPHB:Fireball', className: 'wizard' },
      { key: 'bad-key', className: 'wizard' },
      { key: 'XPHB:Fireball', className: 'wizard' },
      { key: 'XPHB:Fireball', className: 'sorcerer' },
      { key: 'XGE:Absorb Elements' },
      { key: 42, className: 'wizard' },
    ]);
    expect(spells).toEqual([
      { key: 'XPHB:Fireball', className: 'wizard' },
      { key: 'XPHB:Fireball', className: 'sorcerer' },
    ]);
  });

  it('не-массив — пусто; normalizeSheet всегда ставит spells', () => {
    expect(normalizeSheetSpells(undefined)).toEqual([]);
    expect(normalizeSheet({}).spells).toEqual([]);
  });
});

describe('activeAttacks', () => {  it('отбрасывает пустые и без формул', () => {
    const sheet = normalizeSheet({
      attacks: [
        { name: 'Меч', hit: 'd20+5', damage: 'd8+3', rangeType: 'melee', rangeNormal: 5, rangeLong: 0 },
        { name: 'Только имя', hit: '', damage: '', rangeType: 'melee', rangeNormal: 5, rangeLong: 0 },
        { name: '', hit: '', damage: '', rangeType: 'melee', rangeNormal: 5, rangeLong: 0 },
      ],
    });
    expect(activeAttacks(sheet).map((a) => a.name)).toEqual(['Меч']);
  });
});

describe('normalizeSheet speed', () => {
  it('дефолт и зажим', () => {
    expect(normalizeSheet({}).speed).toBe(DEFAULT_SPEED);
    expect(normalizeSheet({ speed: 25 }).speed).toBe(25);
    expect(normalizeSheet({ speed: -5 }).speed).toBe(0);
    expect(normalizeSheet({ speed: 'abc' } as never).speed).toBe(DEFAULT_SPEED);
  });
});

describe('turn state', () => {
  it('emptyTurnState заполняет поля', () => {
    expect(emptyTurnState()).toEqual({
      actionUsed: false,
      bonusActionUsed: false,
      reactionUsed: false,
      movementUsed: 0,
      diagonalsUsed: 0,
      movementMax: DEFAULT_SPEED,
      extraActions: 0,
      extraBonusActions: 0,
      attacksRemaining: 0,
      flurryAttacks: 0,
      legendaryRemaining: 0,
      legendaryMax: 0,
      disengaged: false,
      movementOnly: false,
      concentrationId: null,
    });
  });

  it('normalizeTurnState чинит мусор', () => {
    const turn = normalizeTurnState({ actionUsed: 1, movementUsed: -10, concentrationId: 42 });
    expect(turn.actionUsed).toBe(false);
    expect(turn.movementUsed).toBe(0);
    expect(turn.concentrationId).toBeNull();
  });

  it('Light/Nick-поля: nickUsed и lastWeaponKey сохраняются, мусор отбрасывается', () => {
    const turn = normalizeTurnState({ nickUsed: true, lastWeaponKey: 'XPHB:Dagger' });
    expect(turn.nickUsed).toBe(true);
    expect(turn.lastWeaponKey).toBe('XPHB:Dagger');
    const bad = normalizeTurnState({ nickUsed: 'yes', lastWeaponKey: 42 });
    expect(bad.nickUsed).toBeUndefined();
    expect(bad.lastWeaponKey).toBeUndefined();
  });
});

describe('normalizeCombatState', () => {
  it('legacy без round/currentIndex/turns получает дефолты', () => {
    const entry = { id: 'e1', tokenId: null, name: 'A', imageUrl: '', initiative: 10, bonus: '' };
    const combat = normalizeCombatState({ active: true, entries: [entry] });
    expect(combat.active).toBe(true);
    expect(combat.entries).toHaveLength(1);
    expect(combat.round).toBe(0);
    expect(combat.currentIndex).toBe(-1);
    expect(combat.turnSeq).toBe(0);
    expect(combat.turns).toEqual({});
  });

  it('сохраняет turnSeq и зажимает мусор', () => {
    expect(normalizeCombatState({ turnSeq: 7 }).turnSeq).toBe(7);
    expect(normalizeCombatState({ turnSeq: -5 }).turnSeq).toBe(0);
    expect(normalizeCombatState({ turnSeq: 'x' }).turnSeq).toBe(0);
  });

  it('нормализует turns и зажимает currentIndex', () => {
    const entry = { id: 'e1', tokenId: null, name: 'A', imageUrl: '', initiative: 10, bonus: '' };
    const combat = normalizeCombatState({
      active: true,
      entries: [entry],
      round: 3,
      currentIndex: 99,
      turns: { e1: { actionUsed: true, movementMax: 30 } },
    });
    expect(combat.currentIndex).toBe(0);
    expect(combat.turns.e1!.actionUsed).toBe(true);
    expect(combat.turns.e1!.movementMax).toBe(30);
  });

  it('пустой/мусорный вход', () => {
    expect(normalizeCombatState(undefined)).toEqual(emptyCombatState());
    expect(normalizeCombatState('x')).toEqual(emptyCombatState());
  });
});

describe('normalizeConditions', () => {
  it('добирает дефолты и уровень истощения', () => {
    const list = normalizeConditions([
      { key: 'prone', name: 'Сбит с ног', rounds: 2 },
      { key: 'exhaustion', level: 9 },
      { key: 'custom' },
      null,
    ]);
    expect(list).toHaveLength(3);
    expect(list[0]).toEqual({ key: 'prone', name: 'Сбит с ног', rounds: 2 });
    expect(list[1]!.level).toBe(6);
    expect(list[2]!.name).toBe('custom');
    expect(list[2]!.rounds).toBeNull();
  });
});

describe('normalizeEffects', () => {
  it('отбрасывает битые эффекты и модификаторы', () => {
    const effects = normalizeEffects([
      {
        id: 'ef1',
        name: 'Bless',
        duration: { type: 'rounds', rounds: 10 },
        modifiers: [
          { target: 'attack', mode: 'add', value: '1d4' },
          { target: 'nope', mode: 'add', value: 1 },
          { target: 'ac', mode: 'nope', value: 1 },
        ],
      },
      { duration: { type: 'bad' } },
    ]);
    expect(effects).toHaveLength(1);
    expect(effects[0]!.modifiers).toHaveLength(1);
    expect(effects[0]!.modifiers[0]!.value).toBe('1d4');
  });
});

describe('normalizeActions', () => {
  it('читает costs и legacy cost, чинит пустые стоимости', () => {
    const list = normalizeActions([
      { name: 'Dash', costs: ['action', 'bonus'] },
      { name: 'Bite', cost: 'action' },
      { name: 'Weird', costs: ['nope'] },
      { name: '', costs: ['action'] },
      null,
    ]);
    expect(list.map((a) => a.name)).toEqual(['Dash', 'Bite', 'Weird']);
    expect(list[0]!.costs).toEqual(['action', 'bonus']);
    expect(list[1]!.costs).toEqual(['action']);
    expect(list[2]!.costs).toEqual(['action']);
  });

  it('способности монстра: стоимость, перезарядка, механика, заклинание', () => {
    const list = normalizeActions([
      {
        name: 'Рёв',
        costs: [],
        legendaryCost: 2,
        recharge: 3,
        source: 'monster',
        targeting: { kind: 'area', range: 60, area: { shape: 'sphere', size: 20 } },
        ability: {
          save: { ability: 'wis' },
          dc: 15,
          damage: { dice: '2d6', types: ['psychic', 'nope'] },
          effects: [{ condition: 'stunned', duration: { type: 'rounds', rounds: 2 } }],
        },
      },
      {
        name: 'Хвост',
        costs: ['action'],
        legendaryCost: 1,
        ability: { attack: { rangeType: 'melee', bonus: '+7', damage: '1d8+4', types: ['bludgeoning'] } },
      },
      { name: 'Искра', costs: [], legendaryCost: 1, spellKey: 'XPHB:Fireball' },
      { name: 'Кривой', costs: [], legendaryCost: 1, ability: { damage: { dice: 'abc' } } },
      { name: 'Пустое', costs: [] },
    ]);
    expect(list[0]!.costs).toEqual([]);
    expect(list[0]!.legendaryCost).toBe(2);
    expect(list[0]!.recharge).toBe(3);
    expect(list[0]!.ability?.save).toEqual({ ability: 'wis' });
    expect(list[0]!.ability?.damage).toEqual({ dice: '2d6', types: ['psychic'] });
    expect(list[0]!.ability?.effects?.[0]!.condition).toBe('stunned');
    expect(list[1]!.ability?.attack).toEqual({
      rangeType: 'melee',
      bonus: '+7',
      damage: '1d8+4',
      types: ['bludgeoning'],
    });
    expect(list[2]!.spellKey).toBe('XPHB:Fireball');
    expect(list[3]!.ability).toBeUndefined();
    expect(list[4]!.costs).toEqual(['action']);
  });
});

describe('normalizeStatblock', () => {
  it('дефолтные характеристики и фильтрация', () => {
    const statblock = normalizeStatblock({ abilities: { str: 15, dex: 99 }, saves: { str: 5 } });
    expect(statblock?.abilities.str).toBe(15);
    expect(statblock?.abilities.dex).toBe(30);
    expect(statblock?.abilities.int).toBe(10);
    expect(statblock?.saves?.str).toBe(5);
    expect(normalizeStatblock(undefined)).toBeUndefined();
  });

  it('бонус атаки и СЛ по умолчанию', () => {
    const statblock = normalizeStatblock({ abilities: {}, attackBonus: '+7', saveDc: 15 });
    expect(statblock?.attackBonus).toBe('+7');
    expect(statblock?.saveDc).toBe(15);
    const empty = normalizeStatblock({ abilities: {}, attackBonus: 'abc', saveDc: 0 });
    expect(empty?.attackBonus).toBeUndefined();
    expect(empty?.saveDc).toBeUndefined();
  });

  it('CR монстра: валидные строки, мусор отбрасывается', () => {
    expect(normalizeStatblock({ abilities: {}, cr: ' 1/2 ' })?.cr).toBe('1/2');
    expect(normalizeStatblock({ abilities: {}, cr: '13' })?.cr).toBe('13');
    expect(normalizeStatblock({ abilities: {}, cr: 'abc' })?.cr).toBeUndefined();
    expect(normalizeStatblock({ abilities: {}, cr: {} })?.cr).toBeUndefined();
  });

  it('ячейки и список заклинаний кастера-монстра', () => {
    const statblock = normalizeStatblock({
      abilities: {},
      spellcasting: {
        ability: 'wis',
        slots: [
          { level: 3, max: 2, current: 5 },
          { level: 1, max: 4, current: 4 },
          { level: 1, max: 9, current: 9 },
          { level: 0, max: 2, current: 2 },
          { level: 2, max: 0, current: 0 },
        ],
        spells: ['XPHB:Shield', 'XPHB:Shield', 'bad', 42, 'XPHB:Fireball'],
      },
    });
    expect(statblock?.spellcasting?.slots).toEqual([
      { level: 1, max: 4, current: 4 },
      { level: 3, max: 2, current: 2 },
    ]);
    expect(statblock?.spellcasting?.spells).toEqual(['XPHB:Shield', 'XPHB:Fireball']);
  });

  it('явный пустой список заклинаний сохраняется (каст запрещён)', () => {
    const statblock = normalizeStatblock({ abilities: {}, spellcasting: { ability: 'int', spells: [] } });
    expect(statblock?.spellcasting?.spells).toEqual([]);
    expect(statblock?.spellcasting?.slots).toBeUndefined();
  });
});

describe('normalizeDamageDefenses', () => {
  it('чистит тип/тип урона и дедуп по паре', () => {
    const list = normalizeDamageDefenses([
      { id: 'a', type: 'resistance', damageType: 'fire' },
      { id: 'b', type: 'resistance', damageType: 'fire' },
      { type: 'nope', damageType: 'cold' },
      { type: 'immunity', damageType: '' },
      { type: 'vulnerability', damageType: 'necrotic' },
    ]);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ id: 'a', type: 'resistance', damageType: 'fire' });
    expect(list[1]).toMatchObject({ type: 'vulnerability', damageType: 'necrotic' });
  });

  it('normalizeSheet прокидывает защиты', () => {
    const sheet = normalizeSheet({ damageDefenses: [{ id: 'd1', type: 'immunity', damageType: 'poison' }] });
    expect(sheet.damageDefenses).toHaveLength(1);
    expect(sheet.damageDefenses[0]!.damageType).toBe('poison');
  });
});

describe('applyDamageDefenses', () => {
  const def = (type: 'resistance' | 'immunity' | 'vulnerability', damageType: string) => ({
    id: `${type}:${damageType}`,
    type,
    damageType,
  });

  it('без типа урона и без совпадений — без изменений', () => {
    expect(applyDamageDefenses(20, undefined, [def('resistance', 'fire')]).amount).toBe(20);
    expect(applyDamageDefenses(20, 'cold', [def('resistance', 'fire')]).amount).toBe(20);
  });

  it('иммунитет → 0, сопротивление → половина, уязвимость → двойной', () => {
    expect(applyDamageDefenses(21, 'fire', [def('immunity', 'fire')])).toEqual({ amount: 0, note: 'immunity' });
    expect(applyDamageDefenses(21, 'fire', [def('resistance', 'fire')])).toEqual({ amount: 10, note: 'resistance' });
    expect(applyDamageDefenses(21, 'fire', [def('vulnerability', 'fire')])).toEqual({
      amount: 42,
      note: 'vulnerability',
    });
  });

  it('сопротивление и уязвимость взаимно гасятся', () => {
    expect(
      applyDamageDefenses(21, 'fire', [def('resistance', 'fire'), def('vulnerability', 'fire')])
    ).toEqual({ amount: 21 });
  });
});

describe('статблок в полях токена/библиотеки', () => {
  it('библиотека хранит статблок, игрокам он скрыт', () => {
    const item = normalizeLibraryItem({
      id: 'l1',
      name: 'Гоблин',
      statblock: { abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 }, multiattack: 2 },
    });
    expect(item.statblock?.multiattack).toBe(2);
    expect(redactLibraryItem(item).statblock).toBeUndefined();
  });

  it('токен получает статблок из библиотеки, игрокам он скрыт', () => {
    const item = normalizeLibraryItem({
      id: 'l1',
      name: 'Гоблин',
      statblock: { abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 }, multiattack: 2 },
    });
    const token = normalizeToken({ ...item, libraryItemId: 'l1' });
    expect(token.statblock?.multiattack).toBe(2);
    expect(redactToken(token).statblock).toBeUndefined();
  });
});
