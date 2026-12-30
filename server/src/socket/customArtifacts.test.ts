import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet, type CharacterSheet } from 'shared';
import { modifiedValue, sheetBaseAc } from 'shared/rules';
import { hydrateRoom } from '../roomNormalize';
import { toPersistedRoom } from '../room/state';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom, makeResources, makeRoom, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { registerActionHandlers } from './actions';
import { registerCustomHandlers } from './custom';
import { applyItemOnHitRiders, availableItemOnHitOptions } from './itemOnHit';
import { collectMissedByAttackHookReactions } from './itemHookReactions';
import { registerReactionHandlers } from './reactions';
import { registerResourceHandlers } from './resources';
import { registerSheetHandlers } from './sheet';

const ARTIFACT_JSON = {
  key: 'CUSTOM:Кольцо точности',
  name: 'Кольцо точности',
  source: 'CUSTOM',
  rarity: 'artifact',
  slot: 'ring',
  description: 'Дар мастера.',
  mechanics: {
    effects: [
      {
        modifiers: [
          { target: 'ac', mode: 'add', value: 1 },
          { target: 'save', mode: 'add', value: 2, filter: { ability: 'wis' } },
          { target: 'attack', mode: 'add', value: 2, filter: { weapon: false, attackType: 'ranged' } },
          { target: 'attack', mode: 'advantage', filter: { weapon: true, attackType: 'melee' } },
          { target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } },
        ],
      },
    ],
  },
};

const ACTIVE_ARTIFACT_JSON = {
  key: 'CUSTOM:Жезл пламени',
  name: 'Жезл пламени',
  source: 'CUSTOM',
  rarity: 'rare',
  slot: 'held',
  description: '',
  charges: 3,
  chargesReset: 'short',
  uses: [{ id: 'nova', name: 'Нова', max: 2, reset: 'long' }],
  mechanics: {},
  activeActions: [
    {
      id: 'flame',
      name: 'Пламя',
      cost: 'action',
      charges: [1],
      baseCharges: 1,
      dc: 13,
      automation: {
        resolution: 'save',
        save: { ability: 'dex', half: true },
        damage: { dice: '2d6', types: ['fire'] },
        targeting: { kind: 'creature', range: 30 },
      },
    },
    {
      id: 'nova',
      name: 'Нова',
      cost: 'bonus',
      use: 'nova',
      dc: 12,
      automation: {
        resolution: 'save',
        save: { ability: 'con', half: true },
        damage: { dice: '1d8', types: ['thunder'] },
        targeting: { kind: 'area', area: { shape: 'cone', size: 30 } },
      },
    },
    {
      id: 'missile',
      name: 'Волшебная стрела',
      cost: 'action',
      spellKey: 'XPHB:Magic Missile',
      charges: [1],
      baseCharges: 1,
    },
  ],
};

const REACTION_ARTIFACT_JSON = {
  key: 'CUSTOM:Щит стража',
  name: 'Щит стража',
  source: 'CUSTOM',
  rarity: 'rare',
  slot: 'shield',
  description: '',
  charges: 2,
  mechanics: {
    reactions: [
      {
        id: 'reaction-1',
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
        id: 'reaction-2',
        name: 'Принять удар',
        hook: { kind: 'allyHitByAttack', radiusFeet: 10 },
        effect: { kind: 'takeHit' },
        use: 'reaction-2',
      },
      {
        id: 'reaction-3',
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
        id: 'reaction-4',
        name: 'Невидимость',
        hook: { kind: 'hitByAttack' },
        effect: { kind: 'applyEffect', conditions: ['invisible'], duration: { type: 'endOfTurn', of: 'target' } },
      },
    ],
  },
  uses: [{ id: 'reaction-2', name: 'Принять удар', max: 2, reset: 'short' }],
};

const ARMOR_ARTIFACT_JSON = {
  key: 'CUSTOM:Панцирь мастера',
  name: 'Панцирь мастера',
  source: 'CUSTOM',
  rarity: 'rare',
  slot: 'armor',
  description: '',
  armor: { category: 'medium', baseAc: 15, dexMax: 2, stealthDisadvantage: true },
  mechanics: {},
};

function dmSetup() {
  const room = makeRoom();
  const f = makeConnCtx(room, { dm: true });
  registerCustomHandlers(f.ctx);
  return { room, f };
}

function activeSetup() {
  const caster = makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '40', hpCurrent: 40 });
  const target = makeToken('t2', { x: 120, y: 100, hpMax: '100', hpCurrent: 100, faction: 'enemy' });
  const room = makeCombatRoom([caster, target], { p1: 'lib1' });
  const map = room.scene.maps[0]!;
  map.width = 1000;
  map.height = 1000;
  const dm = makeConnCtx(room, { dm: true });
  registerCustomHandlers(dm.ctx);
  dm.invoke('customItem:import', { json: JSON.stringify(ACTIVE_ARTIFACT_JSON) });
  const key = room.customItems[0]!.key;
  room.sheets.p1 = normalizeSheet(
    {
      name: 'Иван',
      abilities: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 },
      classes: [{ className: 'wizard', level: 5 }],
      inventory: [{ id: 'w', key, equipped: true }],
    } as Partial<CharacterSheet>,
    { customItems: room.customItems }
  );
  room.resources.p1 = makeResources({
    hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const f = makeConnCtx(room, { playerId: 'p1' });
  registerSheetHandlers(f.ctx);
  registerActionHandlers(f.ctx);
  registerResourceHandlers(f.ctx);
  f.invoke('sheet:update', room.sheets.p1!);
  return { room, map, caster, target, f, dm, key };
}

const lastError = (f: ReturnType<typeof dmSetup>['f']) =>
  (f.selfEvents('chat:error').at(-1)?.payload as { code?: string } | undefined)?.code;

describe('кастомные предметы (артефакты): импорт, валидация, эффекты', () => {
  it('DM импортирует предмет с пассивными модификаторами, фильтры и редкость artifact сохраняются', () => {
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(ARTIFACT_JSON) });
    expect(room.customItems).toHaveLength(1);
    const item = room.customItems[0]!;
    expect(item).toMatchObject({
      key: 'CUSTOM:Кольцо точности',
      name: 'Кольцо точности',
      source: 'CUSTOM',
      rarity: 'artifact',
      slot: 'ring',
      description: 'Дар мастера.',
    });
    expect(item.consumable).toBeUndefined();
    expect(item.mechanics.effects?.[0]?.modifiers).toEqual([
      { target: 'ac', mode: 'add', value: 1 },
      { target: 'save', mode: 'add', value: 2, filter: { ability: 'wis' } },
      { target: 'attack', mode: 'add', value: 2, filter: { attackType: 'ranged', weapon: false } },
      { target: 'attack', mode: 'advantage', filter: { attackType: 'melee', weapon: true } },
      { target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } },
    ]);
    expect(f.emitted.some((event) => event.event === 'room:customItems')).toBe(true);

    const restored = hydrateRoom(toPersistedRoom(room));
    expect(restored.customItems).toEqual(room.customItems);
  });

  it('битые артефакты и импорт не-DM отклоняются', () => {
    const { room, f } = dmSetup();
    const bad = (patch: Record<string, unknown>) => {
      f.invoke('customItem:import', { json: JSON.stringify({ ...ARTIFACT_JSON, ...patch }) });
      expect(lastError(f)).toBe('customInvalid');
    };
    bad({ slot: 'pocket' });
    bad({ mechanics: { effects: [] } });
    bad({ mechanics: { effects: [{ modifiers: [] }] } });
    bad({ mechanics: { effects: [{ modifiers: [{ target: 'attack', mode: 'add', value: 1, filter: { attackType: 'far' } }] }] } });
    bad({ mechanics: { effects: [{ modifiers: [{ target: 'spellAttack', mode: 'add', value: 1 }] }] } });
    bad({ consumable: 'potion' });
    expect(room.customItems).toHaveLength(0);

    const room2 = makeRoom();
    const player = makeConnCtx(room2, { playerId: 'p1' });
    registerCustomHandlers(player.ctx);
    player.invoke('customItem:import', { json: JSON.stringify(ARTIFACT_JSON) });
    expect(room2.customItems).toHaveLength(0);
  });

  it('DM импортирует кастомный доспех и щит с паспортом armor; AC считается по типу и dexMax', () => {
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(ARMOR_ARTIFACT_JSON) });
    f.invoke('customItem:import', {
      json: JSON.stringify({
        ...ARMOR_ARTIFACT_JSON,
        key: 'CUSTOM:Щит мастера',
        name: 'Щит мастера',
        slot: 'shield',
        armor: { category: 'shield', baseAc: 3 },
      }),
    });
    expect(room.customItems).toHaveLength(2);
    expect(room.customItems[0]?.armor).toEqual({
      category: 'medium',
      baseAc: 15,
      dexMax: 2,
      stealthDisadvantage: true,
    });
    expect(room.customItems[1]?.armor).toEqual({ category: 'shield', baseAc: 3 });

    const sheet = normalizeSheet(
      {
        acManual: false,
        abilities: { str: 10, dex: 20, con: 10, int: 10, wis: 10, cha: 10 },
        inventory: [
          { id: 'a', key: 'CUSTOM:Панцирь мастера', equipped: true },
          { id: 's', key: 'CUSTOM:Щит мастера', equipped: true, hand: 'left' },
        ],
      },
      { customItems: room.customItems }
    );
    expect(sheetBaseAc(sheet, undefined, room.customItems)).toBe(20); // 15 + 2 + 3

    const restored = hydrateRoom(toPersistedRoom(room));
    expect(restored.customItems).toEqual(room.customItems);
  });

  it('битый паспорт armor отклоняется', () => {
    const { room, f } = dmSetup();
    const bad = (json: Record<string, unknown>) => {
      f.invoke('customItem:import', { json: JSON.stringify(json) });
      expect(lastError(f)).toBe('customInvalid');
    };
    bad({ ...ARMOR_ARTIFACT_JSON, slot: 'ring' });
    bad({ ...ARMOR_ARTIFACT_JSON, armor: { category: 'shield', baseAc: 2 } });
    bad({ ...ARMOR_ARTIFACT_JSON, armor: { category: 'medium', baseAc: 0 } });
    bad({ ...ARMOR_ARTIFACT_JSON, armor: { category: 'light', baseAc: 11, dexMax: 2 } });
    bad({ ...ARMOR_ARTIFACT_JSON, armor: { category: 'medium', baseAc: 15, dexMax: 11 } });
    bad({ ...ARMOR_ARTIFACT_JSON, armor: { category: 'medium', baseAc: 15, stealthDisadvantage: 'yes' } });
    bad({ ...ARMOR_ARTIFACT_JSON, slot: 'shield' });
    bad({ ...ARMOR_ARTIFACT_JSON, slot: 'shield', armor: { category: 'shield', baseAc: 2, dexMax: 2 } });
    expect(room.customItems).toHaveLength(0);
  });

  it('DM импортирует активный предмет: заряды, использования и действия сохраняются и переживают загрузку', () => {
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(ACTIVE_ARTIFACT_JSON) });
    expect(room.customItems).toHaveLength(1);
    const item = room.customItems[0]!;
    expect(item).toMatchObject({
      key: ACTIVE_ARTIFACT_JSON.key,
      charges: 3,
      chargesReset: 'short',
      uses: ACTIVE_ARTIFACT_JSON.uses,
      mechanics: {},
    });
    expect(item.activeActions).toEqual(ACTIVE_ARTIFACT_JSON.activeActions);
    expect(hydrateRoom(toPersistedRoom(room)).customItems).toEqual(room.customItems);
  });

  it('действие-спасбросок с эффектом: состояние при провале сейва и нормализация длительности', () => {
    const effect = {
      name: 'Яд',
      duration: { type: 'untilSave', ability: 'con', dc: 0, timing: 'end' },
      to: 'targets',
      modifiers: [],
      conditions: ['poisoned'],
    };
    const patched = {
      ...ACTIVE_ARTIFACT_JSON,
      activeActions: [
        {
          ...ACTIVE_ARTIFACT_JSON.activeActions[0]!,
          automation: { ...ACTIVE_ARTIFACT_JSON.activeActions[0]!.automation!, effects: [effect] },
        },
      ],
    };
    const { room: importedRoom, f: imported } = dmSetup();
    imported.invoke('customItem:import', { json: JSON.stringify(patched) });
    expect(importedRoom.customItems[0]?.activeActions?.[0]?.automation?.effects?.[0]?.duration).toEqual({
      type: 'untilSave',
      ability: 'dex',
      dc: 0,
      timing: 'end',
    });
    expect(importedRoom.customItems[0]?.activeActions?.[0]?.automation?.effects?.[0]).toMatchObject({
      to: 'targets',
      conditions: ['poisoned'],
    });

    const { dm, f, target } = activeSetup();
    dm.invoke('customItem:import', {
      json: JSON.stringify({
        ...patched,
        activeActions: [
          {
            ...ACTIVE_ARTIFACT_JSON.activeActions[0]!,
            automation: {
              ...ACTIVE_ARTIFACT_JSON.activeActions[0]!.automation!,
              effects: [{ ...effect, duration: { type: 'rounds', rounds: 1 } }],
            },
          },
        ],
      }),
    });
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w:flame',
      targetIds: ['t2'],
    });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(target.conditions.some((condition) => condition.key === 'poisoned')).toBe(true);
    expect(target.effects.some((entry) => entry.conditions?.includes('poisoned'))).toBe(true);

    const success = activeSetup();
    success.dm.invoke('customItem:import', {
      json: JSON.stringify({
        ...patched,
        activeActions: [
          {
            ...ACTIVE_ARTIFACT_JSON.activeActions[0]!,
            automation: {
              ...ACTIVE_ARTIFACT_JSON.activeActions[0]!.automation!,
              effects: [{ ...effect, duration: { type: 'rounds', rounds: 1 } }],
            },
          },
        ],
      }),
    });
    const rand2 = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    success.f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w:flame',
      targetIds: ['t2'],
    });
    rand2.mockRestore();
    expect(lastError(success.f)).toBeUndefined();
    expect(success.target.conditions.some((condition) => condition.key === 'poisoned')).toBe(false);
  });

  it('DM импортирует предмет с реакциями: хуки, эффекты, стоимость и использования сохраняются', () => {
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(REACTION_ARTIFACT_JSON) });
    expect(room.customItems).toHaveLength(1);
    const item = room.customItems[0]!;
    expect(item).toMatchObject({
      key: REACTION_ARTIFACT_JSON.key,
      source: 'CUSTOM',
      charges: 2,
      uses: REACTION_ARTIFACT_JSON.uses,
    });
    expect(item.mechanics.reactions).toEqual(REACTION_ARTIFACT_JSON.mechanics.reactions);
    expect(hydrateRoom(toPersistedRoom(room)).customItems).toEqual(room.customItems);
  });

  it('DM импортирует реакцию с несколькими эффектами (effects)', () => {
    const { room, f } = dmSetup();
    const data = {
      key: 'CUSTOM:Комбо-шляпа',
      name: 'Комбо-шляпа',
      source: 'CUSTOM',
      rarity: 'uncommon',
      slot: 'head',
      description: '',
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
                conditions: ['blinded'],
                duration: { type: 'rounds', rounds: 1 },
              },
            ],
          },
        ],
      },
    };
    f.invoke('customItem:import', { json: JSON.stringify(data) });
    expect(lastError(f)).toBeUndefined();
    const reaction = room.customItems[0]?.mechanics.reactions?.[0];
    expect(reaction?.effects).toEqual(data.mechanics.reactions[0]!.effects);
    expect(reaction?.effect).toBeUndefined();
    expect(hydrateRoom(toPersistedRoom(room)).customItems).toEqual(room.customItems);

    const bad = (patch: (d: typeof data) => void) => {
      const clone = structuredClone(data);
      patch(clone);
      f.invoke('customItem:import', { json: JSON.stringify(clone) });
      expect(lastError(f)).toBe('customInvalid');
    };
    bad((d) => ((d.mechanics.reactions[0] as unknown as { effect?: unknown }).effect = { kind: 'takeHit' }));
    bad((d) => {
      d.mechanics.reactions[0]!.effects.length = 0;
    });
    bad((d) => {
      (d.mechanics.reactions[0]!.effects as unknown[]).push(
        ...Array.from({ length: 4 }, () => ({ kind: 'takeHit' }))
      );
    });
    bad((d) => {
      (d.mechanics.reactions[0]!.effects[0] as unknown as { kind: string }).kind = 'moveTarget';
    });
  });

  it('битые реакции предмета отклоняются', () => {
    const { room, f } = dmSetup();
    interface TestReaction {
      id?: string;
      name?: string;
      hook?: { kind?: string; radiusFeet?: number };
      effect?: Record<string, unknown>;
      chargeCost?: number;
      use?: string;
    }
    interface TestArtifact {
      mechanics: { reactions: TestReaction[] };
    }
    const base = () => structuredClone(REACTION_ARTIFACT_JSON) as unknown as TestArtifact;
    const bad = (patch: (data: TestArtifact) => void) => {
      const data = base();
      patch(data);
      f.invoke('customItem:import', { json: JSON.stringify(data) });
      expect(lastError(f)).toBe('customInvalid');
    };
    bad((d) => d.mechanics.reactions.push({ ...d.mechanics.reactions[0] }));
    bad((d) => (d.mechanics.reactions[0]!.hook = { kind: 'unknown' }));
    bad((d) => {
      d.mechanics.reactions[1]!.hook!.radiusFeet = 1;
    });
    bad((d) => (d.mechanics.reactions[0]!.effect = { kind: 'takeHit' }));
    bad((d) => (d.mechanics.reactions[0]!.chargeCost = 3));
    bad((d) => (d.mechanics.reactions[0]!.use = 'missing'));
    bad((d) => {
      d.mechanics.reactions[0]!.use = 'reaction-2';
      d.mechanics.reactions[0]!.chargeCost = 1;
    });
    bad((d) => (d.mechanics.reactions[2]!.effect = { kind: 'attackResponse' }));
    bad((d) => {
      const effect = d.mechanics.reactions[2]!.effect as { save: { dc: number } };
      effect.save.dc = 0;
    });
    bad((d) => (d.mechanics.reactions[3]!.effect = { kind: 'applyEffect' }));
    bad((d) => {
      d.mechanics.reactions[2]!.effect = {
        ...d.mechanics.reactions[2]!.effect,
        modifiers: [{ target: 'spellAttack', mode: 'add', value: 1 }],
      };
    });
    bad((d) => {
      d.mechanics.reactions[3]!.effect = { kind: 'applyEffect', conditions: ['invisible'], duration: { type: 'rounds', rounds: 0 } };
    });
    bad((d) => (d.mechanics.reactions = []));
    expect(room.customItems).toHaveLength(0);
  });

  it('DM импортирует реакции урона и крита (damaged / allyDamaged / critReceived)', () => {
    const data = {
      key: 'CUSTOM:Амулет стихий',
      name: 'Амулет стихий',
      source: 'CUSTOM',
      rarity: 'legendary',
      slot: 'neck',
      description: '',
      mechanics: {
        reactions: [
          {
            id: 'fire',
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
          { id: 'take', name: 'Щит', hook: { kind: 'allyDamaged', radiusFeet: 10 }, effect: { kind: 'takeDamage' } },
          { id: 'aid', name: 'Оберег', hook: { kind: 'allyDamaged', radiusFeet: 10 }, effect: { kind: 'tempHp', amount: 7 } },
          { id: 'negate', name: 'Стойкость', hook: { kind: 'critReceived' }, effect: { kind: 'negateCrit' } },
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
    };
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(data) });
    expect(room.customItems[0]?.mechanics.reactions).toEqual(data.mechanics.reactions);
    expect(hydrateRoom(toPersistedRoom(room)).customItems).toEqual(room.customItems);

    const bad = (patch: (d: { mechanics: { reactions: Record<string, unknown>[] } }) => void) => {
      const clone = structuredClone(data) as unknown as { mechanics: { reactions: Record<string, unknown>[] } };
      patch(clone);
      f.invoke('customItem:import', { json: JSON.stringify(clone) });
      expect(lastError(f)).toBe('customInvalid');
    };
    bad((d) => (d.mechanics.reactions[0]!.effect = { kind: 'acBonus', amount: 2 }));
    bad((d) => {
      d.mechanics.reactions[0]!.effect = { kind: 'reduceDamage' };
    });
    bad((d) => {
      d.mechanics.reactions[1]!.effect = { kind: 'resistDamage', mode: 'unknown', damageType: 'cold' };
    });
    bad((d) => {
      d.mechanics.reactions[2]!.hook = { kind: 'allyDamaged', radiusFeet: 1 };
    });
    bad((d) => {
      d.mechanics.reactions[3]!.effect = { kind: 'tempHp', amount: 0 };
    });
    bad((d) => {
      d.mechanics.reactions[4]!.effect = { kind: 'critProtection' };
    });
    bad((d) => {
      d.mechanics.reactions[5]!.hook = { kind: 'damaged' };
      d.mechanics.reactions[5]!.effect = { kind: 'critProtection', reduce: { halve: true } };
    });
    expect(room.customItems).toHaveLength(1);
  });

  it('DM импортирует реакции атак и крита (hitWithAttack / missWithAttack / missedByAttack / critDealt)', () => {
    const hunter = {
      key: 'CUSTOM:Клинок охотника',
      name: 'Клинок охотника',
      source: 'CUSTOM',
      rarity: 'rare',
      slot: 'ring',
      description: '',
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
        ],
      },
    };
    const amulet = {
      key: 'CUSTOM:Амулет крита',
      name: 'Амулет крита',
      source: 'CUSTOM',
      rarity: 'rare',
      slot: 'neck',
      description: '',
      charges: 2,
      chargesReset: 'long',
      uses: [{ id: 'blast', name: 'Залп', max: 1, reset: 'long' }],
      mechanics: {
        reactions: [
          {
            id: 'curse',
            name: 'Кара',
            hook: { kind: 'critDealt' },
            effect: {
              kind: 'targetEffect',
              damage: { dice: '1d6', damageType: 'fire' },
              save: { ability: 'con', dc: 14, halfDamage: true },
            },
          },
          {
            id: 'prone',
            name: 'Сбить',
            hook: { kind: 'critDealt' },
            effect: { kind: 'moveTarget', move: 'prone', save: { ability: 'str', dc: 14 } },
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
    };
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(hunter) });
    f.invoke('customItem:import', { json: JSON.stringify(amulet) });
    expect(room.customItems).toHaveLength(2);
    expect(room.customItems[0]?.mechanics.reactions).toEqual(hunter.mechanics.reactions);
    expect(room.customItems[1]?.mechanics.reactions).toEqual(amulet.mechanics.reactions);
    expect(room.customItems[1]?.uses).toEqual(amulet.uses);
    expect(hydrateRoom(toPersistedRoom(room)).customItems).toEqual(room.customItems);

    const bad = (base: Record<string, unknown>, patch: (d: { mechanics: { reactions: Record<string, unknown>[] } }) => void) => {
      const clone = structuredClone(base) as unknown as { mechanics: { reactions: Record<string, unknown>[] } };
      patch(clone);
      f.invoke('customItem:import', { json: JSON.stringify(clone) });
      expect(lastError(f)).toBe('customInvalid');
    };
    bad(hunter, (d) => {
      d.mechanics.reactions[1]!.effect = { kind: 'moveTarget', move: 'pull', feet: 10 };
    });
    bad(hunter, (d) => {
      d.mechanics.reactions[2]!.effect = { kind: 'rerollAttack', bonus: -1 };
    });
    bad(hunter, (d) => {
      d.mechanics.reactions[3]!.effect = { kind: 'addAttackBonus', value: 'abc' };
    });
    bad(hunter, (d) => {
      d.mechanics.reactions[4]!.effect = { kind: 'redirectAttack', radiusFeet: 1 };
    });
    bad(amulet, (d) => {
      d.mechanics.reactions[0]!.effect = {
        kind: 'targetEffect',
        damage: { dice: '1d6', damageType: 'fire' },
        pullFeet: 10,
      };
    });
    bad(amulet, (d) => {
      d.mechanics.reactions[2]!.effect = { kind: 'heal', amount: 0 };
    });
    bad(amulet, (d) => {
      d.mechanics.reactions[3]!.effect = { kind: 'tempHp', amount: 0 };
    });
    bad(amulet, (d) => {
      d.mechanics.reactions[5]!.effect = { kind: 'restoreResource', resource: 'use', use: 'missing' };
    });
    expect(room.customItems).toHaveLength(2);
  });

  it('DM импортирует реакции на спасброски (saveFailed / allySaveFailed / enemySavePassed)', () => {
    const data = {
      key: 'CUSTOM:Кольцо спасбросков',
      name: 'Кольцо спасбросков',
      source: 'CUSTOM',
      rarity: 'rare',
      slot: 'ring',
      description: '',
      charges: 2,
      chargesReset: 'long',
      mechanics: {
        reactions: [
          {
            id: 'self-fail',
            name: 'Стойкость',
            hook: { kind: 'saveFailed', ability: 'dex' },
            effect: { kind: 'rerollSave' },
          },
          {
            id: 'self-bonus',
            name: 'Поддержка',
            hook: { kind: 'saveFailed' },
            effect: { kind: 'saveBonus', value: '1d4' },
          },
          {
            id: 'self-success',
            name: 'Уклонение',
            hook: { kind: 'saveFailed', ability: 'dex' },
            effect: { kind: 'saveSuccess' },
            chargeCost: 1,
          },
          {
            id: 'ally-take',
            name: 'Щит',
            hook: { kind: 'allySaveFailed', radiusFeet: 10, ability: 'dex' },
            effect: { kind: 'takeDamage' },
          },
          {
            id: 'enemy-penalty',
            name: 'Помеха',
            hook: { kind: 'enemySavePassed', radiusFeet: 30 },
            effect: { kind: 'savePenalty', value: 2 },
          },
          {
            id: 'enemy-fail',
            name: 'Провал',
            hook: { kind: 'enemySavePassed', radiusFeet: 10 },
            effect: { kind: 'saveFailure' },
          },
        ],
      },
    };
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(data) });
    expect(room.customItems).toHaveLength(1);
    expect(room.customItems[0]?.mechanics.reactions).toEqual(data.mechanics.reactions);
    expect(hydrateRoom(toPersistedRoom(room)).customItems).toEqual(room.customItems);

    const bad = (patch: (d: { mechanics: { reactions: Record<string, unknown>[] } }) => void) => {
      const clone = structuredClone(data) as unknown as { mechanics: { reactions: Record<string, unknown>[] } };
      patch(clone);
      f.invoke('customItem:import', { json: JSON.stringify(clone) });
      expect(lastError(f)).toBe('customInvalid');
    };
    bad((d) => {
      d.mechanics.reactions[0]!.hook = { kind: 'saveFailed', ability: 'luck' };
    });
    bad((d) => {
      d.mechanics.reactions[3]!.hook = { kind: 'allySaveFailed', radiusFeet: 1 };
    });
    bad((d) => {
      d.mechanics.reactions[4]!.hook = { kind: 'enemySavePassed' };
    });
    bad((d) => {
      d.mechanics.reactions[1]!.effect = { kind: 'saveBonus', value: 0 };
    });
    bad((d) => {
      d.mechanics.reactions[4]!.effect = { kind: 'savePenalty', value: 'abc' };
    });
    bad((d) => {
      d.mechanics.reactions[5]!.effect = { kind: 'saveSuccess' };
    });
    expect(room.customItems).toHaveLength(1);
  });

  it('DM импортирует модификатор КЗ «только эта атака» / до начала хода и отклоняет несовместимые комбинации', () => {
    const data = {
      key: 'CUSTOM:Щит на реакцию',
      name: 'Щит на реакцию',
      source: 'CUSTOM',
      rarity: 'rare',
      slot: 'shield',
      description: '',
      charges: 2,
      chargesReset: 'long',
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
            id: 'ward',
            name: 'Стойкость',
            hook: { kind: 'hitByAttack' },
            effect: {
              kind: 'applyEffect',
              modifiers: [{ target: 'ac', mode: 'add', value: 2 }],
              duration: { type: 'endOfTurn', of: 'source' },
            },
          },
        ],
      },
    };
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(data) });
    expect(room.customItems[0]?.mechanics.reactions).toEqual(data.mechanics.reactions);
    expect(hydrateRoom(toPersistedRoom(room)).customItems).toEqual(room.customItems);

    const bad = (patch: (d: { mechanics: { reactions: Record<string, unknown>[] } }) => void) => {
      const clone = structuredClone(data) as unknown as { mechanics: { reactions: Record<string, unknown>[] } };
      patch(clone);
      f.invoke('customItem:import', { json: JSON.stringify(clone) });
      expect(lastError(f)).toBe('customInvalid');
    };
    bad((d) => {
      (d.mechanics.reactions[0]!.effect as Record<string, unknown>).modifiers = [
        { target: 'ac', mode: 'add', value: '1d4' },
      ];
    });
    bad((d) => {
      (d.mechanics.reactions[0]!.effect as Record<string, unknown>).conditions = ['blinded'];
    });
    bad((d) => {
      (d.mechanics.reactions[0]!.effect as Record<string, unknown>).modifiers = [
        { target: 'speed', mode: 'add', value: 5 },
      ];
    });
    bad((d) => {
      d.mechanics.reactions[0]!.hook = { kind: 'damaged' };
    });
    bad((d) => {
      d.mechanics.reactions[1]!.effect = {
        kind: 'attackResponse',
        modifiers: [{ target: 'ac', mode: 'add', value: 2 }],
        duration: { type: 'attack' },
      };
    });
    expect(room.customItems).toHaveLength(1);
  });

  it('старый acBonus нормализуется в модификатор КЗ на эту атаку (и отклоняется на чужих хуках)', () => {
    const legacy = {
      key: 'CUSTOM:Старый щит',
      name: 'Старый щит',
      source: 'CUSTOM',
      rarity: 'rare',
      slot: 'shield',
      description: '',
      charges: 2,
      chargesReset: 'long',
      mechanics: {
        reactions: [
          {
            id: 'reaction-1',
            name: 'Щит',
            hook: { kind: 'hitByAttack' },
            effect: { kind: 'acBonus', amount: 5 },
            chargeCost: 1,
          },
        ],
      },
    };
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(legacy) });
    expect(room.customItems[0]?.mechanics.reactions?.[0]?.effect).toEqual({
      kind: 'applyEffect',
      modifiers: [{ target: 'ac', mode: 'add', value: 5 }],
      duration: { type: 'attack' },
    });

    const wrongHook = structuredClone(legacy);
    (wrongHook.mechanics.reactions[0]!.hook as { kind: string }) = { kind: 'damaged' };
    f.invoke('customItem:import', { json: JSON.stringify(wrongHook) });
    expect(lastError(f)).toBe('customInvalid');
  });

  it('DM импортирует реакции хуков 13–14 (каст, выход из зоны контроля)', () => {
    const data = {
      key: 'CUSTOM:Кольцо хуков 13-14',
      name: 'Кольцо хуков 13-14',
      source: 'CUSTOM',
      rarity: 'rare',
      slot: 'ring',
      description: '',
      charges: 2,
      chargesReset: 'long',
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
            effect: { kind: 'absorbSpell', restore: 'charges' },
            chargeCost: 1,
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
            id: 'last',
            name: 'Последний шанс',
            hook: { kind: 'allyDowned', radiusFeet: 30 },
            effect: { kind: 'stayAtOneHp' },
          },
        ],
      },
    };
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(data) });
    expect(room.customItems).toHaveLength(1);
    expect(room.customItems[0]?.mechanics.reactions).toEqual(data.mechanics.reactions);
    expect(hydrateRoom(toPersistedRoom(room)).customItems).toEqual(room.customItems);

    const bad = (patch: (d: { mechanics: { reactions: Record<string, unknown>[] } }) => void) => {
      const clone = structuredClone(data) as unknown as { mechanics: { reactions: Record<string, unknown>[] } };
      patch(clone);
      f.invoke('customItem:import', { json: JSON.stringify(clone) });
      expect(lastError(f)).toBe('customInvalid');
    };
    bad((d) => {
      d.mechanics.reactions[0]!.hook = { kind: 'enemySpellCast' };
    });
    bad((d) => {
      d.mechanics.reactions[1]!.effect = { kind: 'absorbSpell', restore: 'charges', tempHp: 5 };
    });
    bad((d) => {
      d.mechanics.reactions[1]!.effect = { kind: 'absorbSpell' };
    });
    bad((d) => {
      d.mechanics.reactions[2]!.effect = { kind: 'stopMovement', save: { ability: 'luck', dc: 14 } };
    });
    bad((d) => {
      d.mechanics.reactions[3]!.effect = { kind: 'moveTarget', move: 'pull', save: { ability: 'str', dc: 10 } };
    });
    bad((d) => {
      d.mechanics.reactions[4]!.effect = {
        kind: 'burst',
        radiusFeet: 1,
        damage: { dice: '2d6', damageType: 'fire' },
      };
    });
    bad((d) => {
      d.mechanics.reactions[5]!.effect = { kind: 'heal', amount: 5 };
    });
  });

  it('DM импортирует реакции хуков 15–16 (смерть врага, падение союзника)', () => {
    const data = {
      key: 'CUSTOM:Кольцо хуков 15-16',
      name: 'Кольцо хуков 15-16',
      source: 'CUSTOM',
      rarity: 'rare',
      slot: 'ring',
      description: '',
      mechanics: {
        reactions: [
          {
            id: 'absorb-hp',
            name: 'Поглощение',
            hook: { kind: 'enemySpellCast', radiusFeet: 30 },
            effect: { kind: 'absorbSpell', tempHp: 10 },
          },
          {
            id: 'edge',
            name: 'Грань',
            hook: { kind: 'enemyDied', radiusFeet: 20 },
            effect: {
              kind: 'empowerNextAttack',
              damage: { dice: '1d6', damageType: 'fire' },
              attackBonus: '1d4',
              advantage: true,
            },
          },
          {
            id: 'summon',
            name: 'Поднять',
            hook: { kind: 'enemyDied', radiusFeet: 20 },
            effect: { kind: 'summon', libraryItemId: 'lib-wolf' },
          },
          {
            id: 'bless',
            name: 'Благословение',
            hook: { kind: 'enemyDied', radiusFeet: 20 },
            effect: {
              kind: 'applyEffect',
              conditions: ['invisible'],
              modifiers: [{ target: 'ac', mode: 'add', value: 2 }],
              duration: { type: 'rounds', rounds: 1 },
            },
          },
          {
            id: 'heal',
            name: 'Спасение',
            hook: { kind: 'allyDowned', radiusFeet: 30 },
            effect: { kind: 'heal', amount: '2d4' },
          },
          {
            id: 'pull',
            name: 'Рывок',
            hook: { kind: 'allyDowned', radiusFeet: 30 },
            effect: { kind: 'moveAlly' },
          },
        ],
      },
    };
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(data) });
    expect(room.customItems).toHaveLength(1);
    expect(room.customItems[0]?.mechanics.reactions).toEqual(data.mechanics.reactions);
    expect(hydrateRoom(toPersistedRoom(room)).customItems).toEqual(room.customItems);

    const bad = (patch: (d: { mechanics: { reactions: Record<string, unknown>[] } }) => void) => {
      const clone = structuredClone(data) as unknown as { mechanics: { reactions: Record<string, unknown>[] } };
      patch(clone);
      f.invoke('customItem:import', { json: JSON.stringify(clone) });
      expect(lastError(f)).toBe('customInvalid');
    };
    bad((d) => {
      d.mechanics.reactions[1]!.effect = { kind: 'empowerNextAttack' };
    });
    bad((d) => {
      d.mechanics.reactions[2]!.effect = { kind: 'summon', libraryItemId: '' };
    });
    bad((d) => {
      d.mechanics.reactions[3]!.effect = { kind: 'applyEffect', conditions: [] };
    });
    bad((d) => {
      d.mechanics.reactions[4]!.hook = { kind: 'allyDowned' };
    });
    bad((d) => {
      d.mechanics.reactions[5]!.effect = { kind: 'moveTarget', move: 'pull' };
    });
  });

  it('битые активные действия, заряды и использования отклоняются', () => {
    const { room, f } = dmSetup();
    const bad = (patch: Record<string, unknown>) => {
      f.invoke('customItem:import', { json: JSON.stringify({ ...ACTIVE_ARTIFACT_JSON, ...patch }) });
      expect(lastError(f)).toBe('customInvalid');
    };
    expect(ACTIVE_ARTIFACT_JSON.activeActions[0]).toBeTruthy();
    bad({ activeActions: [] });
    bad({ activeActions: [{ id: 'x', name: 'X', cost: 'reaction', spellKey: 'XPHB:Fireball' }] });
    bad({ activeActions: [{ id: 'x', name: 'X', cost: 'action', spellKey: 'XPHB:Not A Spell' }] });
    bad({
      activeActions: [
        {
          id: 'x',
          name: 'X',
          cost: 'action',
          automation: {
            resolution: 'save',
            save: { ability: 'dex' },
            damage: { dice: '2d6', types: ['fire'] },
            targeting: { kind: 'creature', range: 30 },
          },
        },
      ],
    });
    bad({
      activeActions: [
        {
          id: 'x',
          name: 'X',
          cost: 'action',
          dc: 13,
          automation: {
            resolution: 'save',
            save: { ability: 'dex' },
            damage: { dice: '2d6', types: ['fire'] },
            targeting: { kind: 'area', area: { shape: 'sphere', size: 20 } },
          },
        },
      ],
    });
    bad({
      activeActions: [
        {
          id: 'x',
          name: 'X',
          cost: 'action',
          dc: 13,
          automation: {
            resolution: 'save',
            save: { ability: 'dex' },
            damage: { dice: '2d6', types: ['notatype'] },
            targeting: { kind: 'creature', range: 30 },
          },
        },
      ],
    });
    bad({ uses: [{ id: 'nova', name: 'Нова', max: 0, reset: 'long' }] });
    bad({ uses: undefined, activeActions: [{ id: 'x', name: 'X', cost: 'action', use: 'nova', spellKey: 'XPHB:Fireball' }] });
    bad({
      charges: 1,
      activeActions: [
        {
          ...ACTIVE_ARTIFACT_JSON.activeActions[0],
          charges: [2],
          baseCharges: 2,
        },
        ACTIVE_ARTIFACT_JSON.activeActions[1],
      ],
    });
    bad({
      activeActions: [
        {
          ...ACTIVE_ARTIFACT_JSON.activeActions[0],
          use: 'nova',
        },
        ACTIVE_ARTIFACT_JSON.activeActions[1],
      ],
    });
    bad({ chargesReset: 'short', charges: undefined });
    const validEffect = {
      name: 'Пламя',
      duration: { type: 'rounds', rounds: 1 },
      to: 'targets',
      modifiers: [],
      conditions: ['poisoned'],
    };
    const actionWithEffect = (effect: unknown) => ({
      ...ACTIVE_ARTIFACT_JSON.activeActions[0],
      automation: {
        ...ACTIVE_ARTIFACT_JSON.activeActions[0]!.automation,
        effects: [effect],
      },
    });
    bad({ activeActions: [actionWithEffect({ ...validEffect, conditions: [] })] });
    bad({ activeActions: [actionWithEffect({ ...validEffect, duration: { type: 'attack' } })] });
    bad({ activeActions: [actionWithEffect({ ...validEffect, to: 'self' })] });
    bad({ activeActions: [actionWithEffect({ ...validEffect, conditions: ['dead'] })] });
    bad({
      activeActions: [
        actionWithEffect({ ...validEffect, modifiers: [{ target: 'ac', mode: 'add', value: 1 }] }),
      ],
    });
    bad({ activeActions: [actionWithEffect({ ...validEffect, trigger: {} })] });
    expect(room.customItems).toHaveLength(0);
  });

  it('надетый кастомный предмет: заряды и свои использования — авто-ресурсы; действия тратят их и бьют', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { room, target, f, dm, key } = activeSetup();
    const resource = (key: string) => room.resources.p1!.resources.find((r) => r.key === key);
    expect(resource('item:w')).toMatchObject({ current: 3, max: 3, reset: 'short' });
    expect(resource('item:w:use:nova')).toMatchObject({ current: 2, max: 2, reset: 'long' });

    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w:flame',
      targetIds: ['t2'],
    });
    expect(lastError(f)).toBeUndefined();
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);
    expect(resource('item:w')!.current).toBe(2);
    expect(target.hpCurrent).toBeLessThan(100);

    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w:nova',
      slot: 'bonus',
      origin: { x: 100, y: 100 },
      direction: { x: 200, y: 100 },
    });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(resource('item:w:use:nova')!.current).toBe(1);

    f.invoke('resources:rest', { type: 'short' });
    expect(resource('item:w')!.current).toBe(3);
    expect(resource('item:w:use:nova')!.current).toBe(1);
    f.invoke('resources:rest', { type: 'long' });
    expect(resource('item:w:use:nova')!.current).toBe(2);

    // Правка DM обновляет авто-ресурсы надетого предмета; удаление убирает их.
    dm.invoke('customItem:import', {
      json: JSON.stringify({
        ...ACTIVE_ARTIFACT_JSON,
        charges: 5,
        uses: [{ id: 'nova', name: 'Нова', max: 1, reset: 'short' }],
      }),
    });
    expect(resource('item:w')).toMatchObject({ max: 5, reset: 'short' });
    expect(resource('item:w:use:nova')).toMatchObject({ max: 1, reset: 'short', current: 1 });
    dm.invoke('customItem:remove', key);
    expect(resource('item:w')).toBeUndefined();
    expect(resource('item:w:use:nova')).toBeUndefined();
  });

  it('заклинательное действие кастомного предмета тратит заряд и накладывает заклинание', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { room, target, f } = activeSetup();
    const charges = () => room.resources.p1!.resources.find((r) => r.key === 'item:w')?.current;
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:w:missile',
      targetIds: ['t2', 't2', 't2'],
      itemCharges: 1,
    });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(charges()).toBe(2);
    expect(target.hpCurrent).toBeLessThan(100);
  });

  it('надетый кастомный артефакт накладывает скрытые эффекты на токен и снимается при снятии', () => {
    const room = makeRoom({ controllers: { p1: 'lib1' } });
    const token = makeToken('t1', { libraryItemId: 'lib1', ac: '15' });
    room.scene.maps[0]!.tokens.push(token);
    room.sheets.p1 = normalizeSheet({ name: 'Иван', ac: '15', classes: [{ className: 'fighter', level: 5 }] });
    room.resources.p1 = makeResources();
    const dm = makeConnCtx(room, { dm: true });
    registerCustomHandlers(dm.ctx);
    dm.invoke('customItem:import', { json: JSON.stringify(ARTIFACT_JSON) });
    expect(room.customItems).toHaveLength(1);
    const key = room.customItems[0]!.key;

    const f = makeConnCtx(room, { playerId: 'p1' });
    registerSheetHandlers(f.ctx);

    const sheetWith = (equipped: boolean) =>
      normalizeSheet(
        {
          name: 'Иван',
          ac: '15',
          classes: [{ className: 'fighter', level: 5 }],
          inventory: [{ id: 'ring', key, equipped }],
        } as Partial<CharacterSheet>,
        { customItems: room.customItems }
      );
    f.invoke('sheet:update', sheetWith(true));

    const itemEffects = token.effects.filter((effect) => effect.sourceKey?.startsWith('item:'));
    expect(itemEffects).toHaveLength(1);
    expect(itemEffects[0]!.hidden).toBe(true);
    expect(modifiedValue(15, token.effects, 'ac')).toBe(16);
    expect(
      itemEffects[0]!.modifiers.find((mod) => mod.target === 'attack' && mod.mode === 'add')?.filter
    ).toEqual({ attackType: 'ranged', weapon: false });

    // Правка кастомного предмета DM сразу обновляет эффект на надетом предмете.
    dm.invoke('customItem:import', {
      json: JSON.stringify({
        ...ARTIFACT_JSON,
        mechanics: { effects: [{ modifiers: [{ target: 'ac', mode: 'add', value: 3 }] }] },
      }),
    });
    expect(modifiedValue(15, token.effects, 'ac')).toBe(18);

    dm.invoke('customItem:remove', key);
    expect(token.effects.some((effect) => effect.sourceKey?.startsWith('item:'))).toBe(false);

    f.invoke('sheet:update', sheetWith(false));
    expect(token.effects.some((effect) => effect.sourceKey?.startsWith('item:'))).toBe(false);
  });
});

const WEAPON_ARTIFACT_JSON = {
  key: 'CUSTOM:Меч +2',
  name: 'Меч +2',
  source: 'CUSTOM',
  rarity: 'rare',
  slot: 'held',
  description: '',
  weapon: { weaponKey: 'XPHB:Longsword', bonus: 2, magic: true },
  mechanics: {},
};

describe('кастомное оружие', () => {
  it('импортирует оружие с бонусом/магией и отклоняет битые параметры', () => {
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(WEAPON_ARTIFACT_JSON) });
    expect(room.customItems).toHaveLength(1);
    expect(room.customItems[0]?.weapon).toEqual({ weaponKey: 'XPHB:Longsword', bonus: 2, magic: true });

    const bad = (patch: Record<string, unknown>) => {
      f.invoke('customItem:import', { json: JSON.stringify({ ...WEAPON_ARTIFACT_JSON, ...patch }) });
      expect(lastError(f)).toBe('customInvalid');
    };
    bad({ slot: 'ring' });
    bad({ weapon: { weaponKey: 'XPHB:Unarmed Strike' } });
    bad({ weapon: { weaponKey: 'XPHB:Nope' } });
    bad({ weapon: { weaponKey: 'XPHB:Longsword', bonus: 6 } });
    bad({ weapon: { weaponKey: 'XPHB:Longsword', returning: true } });
    bad({ weapon: { weaponKey: 'XPHB:Longsword', thrown: { normal: 60, long: 20 } } });
    bad({
      weapon: { weaponKey: 'XPHB:Longsword' },
      mechanics: {
        effects: [
          {
            modifiers: [
              {
                target: 'damage',
                mode: 'add',
                value: '1d6fire',
                filter: { weapon: true, weaponKey: 'XPHB:Longsword', nat20: true },
              },
            ],
          },
        ],
      },
    });
    expect(room.customItems).toHaveLength(1);
  });

  it('кастомный меч +2: синтетическая атака, бонус к атаке/урону и магические атаки', () => {
    const caster = makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '40', hpCurrent: 40 });
    const target = makeToken('t2', {
      x: 150,
      y: 100,
      ac: '9',
      hpMax: '100',
      hpCurrent: 100,
      faction: 'enemy',
    });
    const room = makeCombatRoom([caster, target], { p1: 'lib1' });
    const map = room.scene.maps[0]!;
    map.width = 1200;
    map.height = 1000;
    const dm = makeConnCtx(room, { dm: true });
    registerCustomHandlers(dm.ctx);
    dm.invoke('customItem:import', { json: JSON.stringify(WEAPON_ARTIFACT_JSON) });
    const key = room.customItems[0]!.key;
    room.sheets.p1 = normalizeSheet(
      {
        name: 'Иван',
        abilities: { str: 16, dex: 10, con: 12, int: 10, wis: 10, cha: 10 },
        classes: [{ className: 'fighter', level: 5 }],
        inventory: [{ id: 'w', key, equipped: true, hand: 'right' }],
      } as Partial<CharacterSheet>,
      { customItems: room.customItems }
    );
    room.resources.p1 = makeResources();
    const f = makeConnCtx(room, { playerId: 'p1' });
    registerSheetHandlers(f.ctx);
    registerActionHandlers(f.ctx);
    registerReactionHandlers(f.ctx);
    f.invoke('sheet:update', room.sheets.p1!);

    expect(caster.effects.find((effect) => effect.sourceKey === 'item:w#0')?.magicWeaponKeys).toEqual([
      'XPHB:Longsword',
    ]);

    // normalizeSheet добавляет пустую атаку (0), синтетическая атака кастомного меча — 1.
    // d20=2 (+PB 2 + Сила 3 + бонус меча 2 = 9 ≥ AC 9), d10=1; урон 1 + 3 + 2 = 6.
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'attack',
      attackIndex: 1,
      targetIds: ['t2'],
    });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(room.chat.some((message) => 'roll' in message && message.roll?.expression === 'd20+5+2')).toBe(true);
    expect(target.hpCurrent).toBe(94);
    // Чекбокс «Магические атаки»: физический урон уходит как magicalSlashing.
    const damageMessage = room.chat.find(
      (message) => 'rollKind' in message && message.rollKind === 'damage'
    ) as { labelParams?: { damageType?: string } } | undefined;
    expect(damageMessage?.labelParams?.damageType).toBe('magicalSlashing');
  });

  it('кастомное оружие: замена характеристики и свет; битые значения отклоняются', () => {
    const { room, f } = dmSetup();
    f.invoke('customItem:import', {
      json: JSON.stringify({
        ...WEAPON_ARTIFACT_JSON,
        key: 'CUSTOM:Меч мудреца',
        name: 'Меч мудреца',
        weapon: {
          weaponKey: 'XPHB:Longsword',
          attackAbility: 'int',
          icon: 2,
          extraDamage: '1d8thunder',
        },
        mechanics: { effects: [{ light: { bright: 20, dim: 20, sunlight: true } }] },
      }),
    });
    expect(room.customItems).toHaveLength(1);
    expect(room.customItems[0]?.weapon?.attackAbility).toBe('int');
    expect(room.customItems[0]?.weapon?.icon).toBe(2);
    expect(room.customItems[0]?.weapon?.extraDamage).toBe('1d8thunder');
    expect(room.customItems[0]?.mechanics.effects?.[0]?.light).toEqual({ bright: 20, dim: 20, sunlight: true });

    const bad = (patch: Record<string, unknown>) => {
      f.invoke('customItem:import', { json: JSON.stringify({ ...WEAPON_ARTIFACT_JSON, ...patch }) });
      expect(lastError(f)).toBe('customInvalid');
    };
    bad({ weapon: { weaponKey: 'XPHB:Longsword', attackAbility: 'nope' } });
    bad({ weapon: { weaponKey: 'XPHB:Longsword', icon: 4 } });
    bad({ weapon: { weaponKey: 'XPHB:Longsword', extraDamage: 'bad' } });

    bad({ mechanics: { effects: [{ light: { bright: 0, dim: 20 } }] } });
    bad({ mechanics: { effects: [{ light: { bright: 20, dim: 20, sunlight: 'yes' } }] } });
    expect(room.customItems).toHaveLength(1);

    // «Магические атаки» — по чекбоксу: без magic тип урона обычный.
    f.invoke('customItem:import', {
      json: JSON.stringify({
        ...WEAPON_ARTIFACT_JSON,
        key: 'CUSTOM:Меч силы',
        name: 'Меч силы',
        weapon: { weaponKey: 'XPHB:Longsword', bonus: 2, magic: false },
      }),
    });
    expect(room.customItems.at(-1)?.weapon?.magic).toBeUndefined();
    expect(room.customItems).toHaveLength(2);
  });

  it('on-hit райдер с условием крита: доступен только на крите, лечит и отталкивает', () => {
    const attacker = makeToken('a1', {
      x: 100,
      y: 100,
      hpMax: '40',
      hpCurrent: 30,
      faction: 'ally',
      inventory: [{ id: 'w', key: 'CUSTOM:Клинок крита', equipped: true, hand: 'right' }],
      itemResources: { 'item:w': 3 },
    });
    const target = makeToken('t1', { x: 150, y: 100, hpMax: '100', hpCurrent: 40, faction: 'enemy' });
    const room = makeCombatRoom([attacker, target]);
    const map = room.scene.maps[0]!;
    map.width = 1200;
    map.height = 1000;
    const dm = makeConnCtx(room, { dm: true });
    registerCustomHandlers(dm.ctx);
    dm.invoke('customItem:import', {
      json: JSON.stringify({
        key: 'CUSTOM:Клинок крита',
        name: 'Клинок крита',
        source: 'CUSTOM',
        rarity: 'rare',
        slot: 'held',
        description: '',
        charges: 3,
        weapon: { weaponKey: 'XPHB:Longsword' },
        onHit: [
          {
            id: 'crit',
            name: 'Кровавый крит',
            charges: [1],
            condition: { crit: 'nat20' },
            heal: '2d6',
            pushFeet: 10,
            damage: { dice: '1d8', damageType: 'thunder' },
          },
        ],
        mechanics: {},
      }),
    });
    const attack = {
      name: 'Меч',
      hit: 'd20+5',
      damage: '1d8',
      rangeType: 'melee' as const,
      rangeNormal: 5,
      rangeLong: 0,
      damageType: 'slashing',
      weaponKey: 'XPHB:Longsword',
    };
    expect(availableItemOnHitOptions(dm.ctx, room, attacker, attack, { target, crit: false, nat20: false })).toEqual(
      []
    );
    const options = availableItemOnHitOptions(dm.ctx, room, attacker, attack, {
      target,
      crit: true,
      nat20: true,
    });
    expect(options).toHaveLength(1);
    expect(options[0]?.id).toBe('irider:w:crit@1');

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const applied = applyItemOnHitRiders(dm.ctx, room, 'm1', attacker, target, [options[0]!.id], {
      target,
      crit: true,
      nat20: true,
    });
    rand.mockRestore();
    expect(applied.parts).toEqual(['1d8thunder']);
    expect(attacker.hpCurrent).toBe(38);
    expect(target.x).toBeGreaterThan(150);
    expect(attacker.itemResources?.['item:w']).toBe(2);
  });

  it('on-hit райдер с притягиванием: доступен рывок к носителю; push+pull вместе отклоняются', () => {
    const attacker = makeToken('a1', {
      x: 100,
      y: 100,
      faction: 'ally',
      inventory: [{ id: 'w', key: 'CUSTOM:Крюк', equipped: true, hand: 'right' }],
    });
    const target = makeToken('t1', { x: 250, y: 100, hpMax: '100', hpCurrent: 40, faction: 'enemy' });
    const room = makeCombatRoom([attacker, target]);
    const map = room.scene.maps[0]!;
    map.width = 1200;
    map.height = 1000;
    const dm = makeConnCtx(room, { dm: true });
    registerCustomHandlers(dm.ctx);
    dm.invoke('customItem:import', {
      json: JSON.stringify({
        key: 'CUSTOM:Крюк',
        name: 'Крюк',
        source: 'CUSTOM',
        rarity: 'rare',
        slot: 'held',
        description: '',
        weapon: { weaponKey: 'XPHB:Longsword' },
        onHit: [{ id: 'hook', name: 'Крюк', pullFeet: 10 }],
        mechanics: {},
      }),
    });
    expect(room.customItems[0]?.onHit?.[0]?.pullFeet).toBe(10);
    const applied = applyItemOnHitRiders(dm.ctx, room, 'm1', attacker, target, ['irider:w:hook'], { target });
    expect(applied.notes.length).toBeGreaterThan(0);
    expect(target.x).toBeLessThan(250);

    dm.invoke('customItem:import', {
      json: JSON.stringify({
        key: 'CUSTOM:Спорный крюк',
        name: 'Спорный крюк',
        source: 'CUSTOM',
        rarity: 'rare',
        slot: 'held',
        description: '',
        weapon: { weaponKey: 'XPHB:Longsword' },
        onHit: [{ id: 'hook', pushFeet: 10, pullFeet: 10 }],
        mechanics: {},
      }),
    });
    expect(lastError(dm)).toBe('customInvalid');
  });

  it('кастомный предмет: триггеры импортируются и валидируются', () => {
    const { room, f } = dmSetup();
    const base = {
      key: 'CUSTOM:Кольцо триггеров',
      name: 'Кольцо триггеров',
      source: 'CUSTOM',
      rarity: 'rare',
      slot: 'ring',
      description: '',
      charges: 2,
    };
    const trigger = {
      id: 't1',
      name: 'Кара',
      trigger: 'takeDamage',
      radiusFeet: 10,
      side: 'hostile',
      chargeCost: 1,
      oncePerTurn: true,
      save: { ability: 'con' },
      dc: 13,
      damage: { dice: '1d6', types: ['fire'] },
      effects: [{ condition: 'poisoned', duration: { type: 'rounds', rounds: 2 } }],
      selfEffects: [{ condition: 'invisible', duration: { type: 'rounds', rounds: 1 } }],
      tempHp: '1d6',
      force: { kind: 'push', feet: 10 },
    };
    f.invoke('customItem:import', {
      json: JSON.stringify({ ...base, mechanics: { triggers: [trigger] } }),
    });
    expect(room.customItems[0]?.mechanics.triggers?.[0]).toMatchObject(trigger);

    f.invoke('customItem:import', {
      json: JSON.stringify({
        ...base,
        mechanics: { triggers: [{ ...trigger, chargeCost: 5 }] },
      }),
    });
    expect(lastError(f)).toBe('customInvalid');

    f.invoke('customItem:import', {
      json: JSON.stringify({
        ...base,
        mechanics: { triggers: [{ ...trigger, damage: undefined, effects: undefined, selfEffects: undefined, tempHp: undefined, force: undefined }] },
      }),
    });
    expect(lastError(f)).toBe('customInvalid');
  });

  it('реакция enemyFumbled: предлагается только при натуральной 1 у атакующего', () => {
    const attacker = makeToken('a1', { x: 100, y: 100, faction: 'enemy' });
    const target = makeToken('t1', {
      x: 150,
      y: 100,
      faction: 'ally',
      inventory: [{ id: 'r', key: 'CUSTOM:Ответчик', equipped: true, hand: 'right' }],
    });
    const room = makeCombatRoom([attacker, target]);
    const map = room.scene.maps[0]!;
    map.width = 1200;
    map.height = 1000;
    const dm = makeConnCtx(room, { dm: true });
    registerCustomHandlers(dm.ctx);
    dm.invoke('customItem:import', {
      json: JSON.stringify({
        key: 'CUSTOM:Ответчик',
        name: 'Ответчик',
        source: 'CUSTOM',
        rarity: 'rare',
        slot: 'held',
        description: '',
        weapon: { weaponKey: 'XPHB:Longsword' },
        mechanics: {
          reactions: [
            { id: 'fumble', name: 'На 1', hook: { kind: 'enemyFumbled' }, effect: { kind: 'counterAttack' } },
          ],
        },
      }),
    });
    expect(collectMissedByAttackHookReactions(dm.ctx, room, 'm1', target, attacker, false)).toHaveLength(0);
    expect(collectMissedByAttackHookReactions(dm.ctx, room, 'm1', target, attacker, true)).toHaveLength(1);
  });
});
