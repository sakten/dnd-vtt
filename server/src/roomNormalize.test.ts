import { describe, expect, it } from 'vitest';
import { DEFAULT_GRID, DEFAULT_SPEED, defaultFog, emptyCombatState } from 'shared/domain';
import type { CharacterSheet, Scene } from 'shared/domain';
import type { PersistedRoom } from './room/state';
import { toPersistedRoom } from './room/state';
import { hydrateRoom } from './roomNormalize';

function base(overrides: Partial<PersistedRoom> = {}): PersistedRoom {
  return {
    code: 'ABCD1234',
    scene: { maps: [], activeMapId: null, grid: { ...DEFAULT_GRID } },
    library: [],
    sheets: {},
    chat: [],
    players: [],
    nextZ: 0,
    ...overrides,
  } as PersistedRoom;
}

function sceneWithMap(extra: Record<string, unknown> = {}): Scene {
  return {
    maps: [
      {
        id: 'm1',
        name: 'Карта',
        url: '/uploads/map.png',
        width: 100,
        height: 200,
        tokens: [],
        fog: defaultFog(DEFAULT_GRID),
        combat: emptyCombatState(),
        ...extra,
      },
    ] as unknown as Scene['maps'],
    activeMapId: 'm1',
    grid: { ...DEFAULT_GRID },
  };
}

describe('hydrateRoom', () => {
  it('добирает дефолты карты и токенов', () => {
    const scene = {
      maps: [{ id: 'm1', name: 'X', url: '', width: 0, height: 0, tokens: [{ id: 't1' }] }],
      activeMapId: 'm1',
      grid: { ...DEFAULT_GRID },
    } as unknown as Scene;

    const room = hydrateRoom(base({ scene }));
    const map = room.scene.maps[0]!;
    const token = map.tokens[0]!;

    expect(map.combat).toEqual(emptyCombatState());
    expect(map.fog.hidden).toEqual([]);
    expect(token.name).toBe('');
    expect(token.imageUrl).toBe('');
    expect(token.cells).toBe(1);
    expect(token.round).toBe(false);
    expect(token.description).toBe('');
    expect(token.isPlayerToken).toBe(false);
    expect(token.owner).toBe('');
    expect(token.libraryItemId).toBe('');
    expect(token.attacks).toHaveLength(1);
    expect(token.ac).toBe('');
    expect(token.hpMax).toBe('');
    expect(token.hpCurrent).toBe(0);
    expect(token.showStats).toBe(false);
    expect(token.hpTemp).toBe(0);
    expect(token.faction).toBe('neutral');
    expect(token.speed).toBe(DEFAULT_SPEED);
    expect(token.conditions).toEqual([]);
    expect(token.effects).toEqual([]);
    expect(token.statblock).toBeUndefined();
  });

  it('снимает состояния без живого эффекта-источника', () => {
    const scene = sceneWithMap({
      tokens: [
        {
          id: 't1',
          name: 'X',
          conditions: [
            { key: 'flying', name: 'Полёт', rounds: null, effectId: 'gone' },
            { key: 'flying', name: 'Полёт', rounds: null, effectId: 'live' },
            { key: 'prone', name: 'Лежит', rounds: null },
          ],
          effects: [
            {
              id: 'live',
              name: 'Fly',
              duration: { type: 'concentration' },
              concentration: true,
              modifiers: [],
            },
          ],
        },
      ],
    });

    const token = hydrateRoom(base({ scene })).scene.maps[0]!.tokens[0]!;
    expect(token.conditions.map((c) => c.key)).toEqual(['flying', 'prone']);
    expect(token.conditions[0]!.effectId).toBe('live');
  });

  it('нормализует боевые поля токена (условия, эффекты, статблок)', () => {
    const scene = {
      maps: [
        {
          id: 'm1',
          name: 'X',
          url: '',
          width: 0,
          height: 0,
          tokens: [
            {
              id: 't1',
              hpTemp: -3,
              faction: 'enemy',
              speed: 'abc',
              conditions: [{ key: 'prone', name: 'Сбит с ног', rounds: 2 }, null, 'x'],
              effects: [
                {
                  id: 'ef1',
                  name: 'Bless',
                  duration: { type: 'rounds', rounds: 10 },
                  modifiers: [{ target: 'attack', mode: 'add', value: '1d4' }, { target: 'bogus', mode: 'add', value: 1 }],
                },
                { id: 'ef2', duration: { type: 'weird' } },
              ],
              statblock: { abilities: { str: 15 }, saves: { str: 5 }, actions: [{ name: 'Bite', cost: 'action' }] },
            },
          ],
        },
      ],
      activeMapId: 'm1',
      grid: { ...DEFAULT_GRID },
    } as unknown as Scene;

    const room = hydrateRoom(base({ scene }));
    const token = room.scene.maps[0]!.tokens[0]!;

    expect(token.hpTemp).toBe(0);
    expect(token.faction).toBe('enemy');
    expect(token.speed).toBe(DEFAULT_SPEED);
    expect(token.conditions).toEqual([{ key: 'prone', name: 'Сбит с ног', rounds: 2 }]);
    expect(token.effects).toHaveLength(1);
    expect(token.effects[0]!.modifiers).toHaveLength(1);
    expect(token.effects[0]!.modifiers[0]!.value).toBe('1d4');
    expect(token.statblock?.abilities.str).toBe(15);
    expect(token.statblock?.saves?.str).toBe(5);
    expect(token.statblock?.actions?.[0]?.name).toBe('Bite');
  });

  it('hpCurrent выводится из hpMax, если не задан', () => {
    const scene = {
      maps: [{ id: 'm1', name: 'X', url: '', width: 0, height: 0, tokens: [{ id: 't1', ac: '10', hpMax: '17' }] }],
      activeMapId: 'm1',
      grid: { ...DEFAULT_GRID },
    } as unknown as Scene;

    const room = hydrateRoom(base({ scene }));

    expect(room.scene.maps[0]!.tokens[0]!.hpCurrent).toBe(17);
  });

  it('имя комнаты: дефолт, trim и обрезка', () => {
    expect(hydrateRoom(base()).name).toBe('Игра ABCD12');
    expect(hydrateRoom(base({ name: '   ' })).name).toBe('Игра ABCD12');
    expect(hydrateRoom(base({ name: '  Моя игра  ' })).name).toBe('Моя игра');
    expect(hydrateRoom(base({ name: 'x'.repeat(80) })).name).toHaveLength(60);
  });

  it('санитайзит контроллеров', () => {
    const room = hydrateRoom(
      base({ controllers: { p1: 'l1', p2: 123, p3: '' } as unknown as Record<string, string> })
    );

    expect(room.controllers).toEqual({ p1: 'l1' });
  });

  it('игроки становятся отключёнными без socketId, clientId сохраняется', () => {
    const room = hydrateRoom(
      base({ players: [{ id: 'p1', name: 'A', role: 'player', clientId: 'c1' }] })
    );

    expect(room.players[0]).toMatchObject({
      id: 'p1',
      name: 'A',
      role: 'player',
      clientId: 'c1',
      isConnected: false,
      socketId: null,
    });
    // clientId — durable-связь браузера: переживает сохранение и перезагрузку.
    expect(hydrateRoom(toPersistedRoom(room)).players[0]!.clientId).toBe('c1');
  });

  it('resources по умолчанию пусты', () => {
    expect(hydrateRoom(base()).resources).toEqual({});
  });

  it('режим тестов по умолчанию выключен и сохраняется при round-trip', () => {
    expect(hydrateRoom(base()).testMode).toBe(false);
    const room = hydrateRoom(base({ testMode: true }));
    expect(room.testMode).toBe(true);
    expect(hydrateRoom(toPersistedRoom(room)).testMode).toBe(true);
  });

  it('маркер тестовой комнаты сохраняется при round-trip', () => {
    expect(hydrateRoom(base()).test).toBeUndefined();
    const room = hydrateRoom(base({ test: true }));
    expect(room.test).toBe(true);
    expect(hydrateRoom(toPersistedRoom(room)).test).toBe(true);
  });

  it('нормализует листы персонажей', () => {
    const room = hydrateRoom(
      base({ sheets: { p1: { name: 'Герой' } as unknown as PersistedRoom['sheets'][string] } })
    );

    expect(room.sheets.p1!.name).toBe('Герой');
    expect(room.sheets.p1!.abilities.str).toBe(10);
    expect(room.sheets.p1!.proficiencyBonus).toBe('2');
  });

  it('сносит зоны концентрации без живого якоря, живые оставляет', () => {
    const zone = (id: string, sourceId: string) => ({
      id,
      name: 'Spirit Guardians',
      sourceKey: 'XPHB:Spirit Guardians',
      sourceId,
      origin: { x: 0, y: 0 },
      area: { shape: 'sphere', size: 15 },
      duration: { type: 'concentration' },
      concentration: true,
    });
    const scene = {
      maps: [
        { id: 'm1', name: 'A', url: '', width: 0, height: 0, tokens: [], zones: [zone('z1', 't1')] },
        {
          id: 'm2',
          name: 'B',
          url: '',
          width: 0,
          height: 0,
          zones: [zone('z2', 't2')],
          tokens: [
            {
              id: 't2',
              effects: [
                {
                  id: 'a1',
                  name: 'Spirit Guardians',
                  sourceId: 't2',
                  concentration: true,
                  anchor: true,
                  duration: { type: 'concentration' },
                  modifiers: [],
                },
              ],
            },
          ],
        },
      ],
      activeMapId: 'm1',
      grid: { ...DEFAULT_GRID },
    } as unknown as Scene;

    const room = hydrateRoom(base({ scene }));

    expect(room.scene.maps[0]!.zones).toHaveLength(0);
    expect(room.scene.maps[1]!.zones).toHaveLength(1);
  });

  it('сносит аура-эффекты без живой зоны, легаси-ауру привязывает к живой зоне', () => {
    const aura = (id: string, name: string, sourceKey: string, extra: Record<string, unknown> = {}) => ({
      id,
      name,
      sourceKey,
      sourceId: 't1',
      duration: { type: 'permanent' },
      modifiers: [],
      ...extra,
    });
    const scene = {
      maps: [
        {
          id: 'm1',
          name: 'A',
          url: '',
          width: 0,
          height: 0,
          zones: [
            {
              id: 'z1',
              name: 'Hunger of Hadar',
              sourceKey: 'XPHB:Hunger of Hadar',
              sourceId: 't1',
              origin: { x: 0, y: 0 },
              area: { shape: 'sphere', size: 20 },
              duration: { type: 'concentration' },
              concentration: true,
            },
          ],
          tokens: [
            {
              id: 't1',
              effects: [
                {
                  id: 'anchor',
                  name: 'Hunger of Hadar',
                  sourceKey: 'XPHB:Hunger of Hadar',
                  sourceId: 't1',
                  concentration: true,
                  anchor: true,
                  duration: { type: 'concentration' },
                  modifiers: [],
                },
              ],
            },
            {
              id: 'bat',
              conditions: [{ key: 'blinded', name: 'Ослеплён', rounds: null, effectId: 'orphan' }],
              effects: [
                // Живой аура-эффект с zoneId — остаётся.
                aura('live', 'Hunger of Hadar', 'XPHB:Hunger of Hadar', { zoneId: 'z1' }),
                // zoneId на исчезнувшую зону — сносится вместе с состоянием.
                aura('orphan', 'Spirit Shroud', 'TCE:Spirit Shroud', { zoneId: 'zz' }),
                // Легаси без zoneId, зоны того же источника нет — сносится.
                aura('legacyGone', 'Spirit Shroud', 'TCE:Spirit Shroud'),
                // Легаси без zoneId, зона жива — остаётся и привязывается.
                aura('legacyLive', 'Hunger of Hadar', 'XPHB:Hunger of Hadar'),
                // Обычный эффект без зоны — не трогаем.
                aura('bless', 'Bless', 'XPHB:Bless'),
              ],
            },
          ],
        },
      ],
      activeMapId: 'm1',
      grid: { ...DEFAULT_GRID },
    } as unknown as Scene;

    const room = hydrateRoom(base({ scene }));
    const bat = room.scene.maps[0]!.tokens.find((t) => t.id === 'bat')!;

    expect(bat.effects.map((e) => e.id)).toEqual(['live', 'legacyLive', 'bless']);
    expect(bat.effects.find((e) => e.id === 'live')!.zoneId).toBe('z1');
    expect(bat.effects.find((e) => e.id === 'legacyLive')!.zoneId).toBe('z1');
    expect(bat.conditions).toEqual([]);
  });

  it('не мутирует вход (гидратация собирает новые объекты)', () => {
    const fixture = base({
      scene: sceneWithMap({ tokens: [{ id: 't1', name: '  A  ' }] }),
      library: [{ id: 'l1', name: 'X', url: '/uploads/g.png' }] as unknown as PersistedRoom['library'],
    });
    const before = structuredClone(fixture);

    hydrateRoom(fixture);

    expect(fixture).toEqual(before);
  });

  it('toPersistedRoom — снапшот, не зависящий от дальнейших мутаций', () => {
    const room = hydrateRoom(
      base({
        scene: sceneWithMap({ tokens: [{ id: 't1', name: 'A' }] }),
        library: [{ id: 'l1', name: 'Гоблин' }] as unknown as PersistedRoom['library'],
        controllers: { p1: 'l1' },
      })
    );
    const snapshot = toPersistedRoom(room);

    room.scene.maps[0]!.tokens[0]!.name = 'B';
    room.library[0]!.name = 'Орк';
    room.controllers.p1 = 'l2';

    expect(snapshot.scene.maps[0]!.tokens[0]!.name).toBe('A');
    expect(snapshot.library[0]!.name).toBe('Гоблин');
    expect(snapshot.controllers!.p1).toBe('l1');
  });

  it('round-trip toPersisted → hydrate идемпотентен', () => {
    const fixture = base({
      name: 'Сессия',
      scene: sceneWithMap({ tokens: [{ id: 't1', name: 'A', hpMax: '10' }] }),
      library: [
        { id: 'l1', name: 'Гоблин', imageUrl: '/uploads/g.png' },
      ] as unknown as PersistedRoom['library'],
      players: [{ id: 'p1', name: 'Игрок', role: 'player' }],
      resources: {
        p1: {
          hp: { current: 5, max: 10, temp: 0, deathSuccesses: 0, deathFailures: 0 },
          hitDice: [],
          spellSlots: [],
          pact: { current: 0, max: 0, level: 0 },
          resources: [],
          notes: '',
        },
      },
      controllers: { p1: 'l1' },
    });

    const once = hydrateRoom(structuredClone(fixture));
    const twice = hydrateRoom(structuredClone(toPersistedRoom(once)));

    expect(twice).toEqual(once);
  });
});

describe('hydrateRoom: зеркала статов персонажа', () => {
  it('чистит статы у токена персонажа с листом, монстра не трогает', () => {
    const fixture = base({
      scene: sceneWithMap({
        tokens: [
          {
            id: 't1',
            libraryItemId: 'l1',
            name: 'Токен',
            ac: '16',
            hpMax: '20',
            hpCurrent: 12,
            hpTemp: 2,
            speed: 25,
            senses: [{ type: 'darkvision', range: 60 }],
            attacks: [{ name: 'Меч' }],
            damageDefenses: [{ id: 'd1', type: 'resistance', damageType: 'fire' }],
            initiativeBonus: '+9',
          },
          {
            id: 't2',
            libraryItemId: 'l2',
            name: 'Гоблин',
            ac: '15',
            hpMax: '7',
            hpCurrent: 7,
          },
        ],
      }),
      sheets: { p1: {} as unknown as CharacterSheet },
      controllers: { p1: 'l1' },
    });

    const room = hydrateRoom(structuredClone(fixture));
    const [charToken, monsterToken] = room.scene.maps[0]!.tokens;

    expect(charToken).toMatchObject({
      ac: '',
      hpMax: '',
      hpCurrent: 0,
      hpTemp: 0,
      speed: DEFAULT_SPEED,
      senses: [],
      attacks: [],
      damageDefenses: [],
      initiativeBonus: '',
    });
    expect(monsterToken).toMatchObject({ ac: '15', hpMax: '7', hpCurrent: 7 });
  });

  it('токен без листа у контролёра чистится — как при спавне', () => {
    const fixture = base({
      scene: sceneWithMap({
        tokens: [{ id: 't1', libraryItemId: 'l1', name: 'Токен', ac: '16', hpMax: '20', hpCurrent: 12 }],
      }),
      sheets: {},
      controllers: { p1: 'l1' },
    });

    const room = hydrateRoom(structuredClone(fixture));

    expect(room.scene.maps[0]!.tokens[0]).toMatchObject({ ac: '', hpMax: '', hpCurrent: 0 });
  });
});
