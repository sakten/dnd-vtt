import { describe, expect, it, vi } from 'vitest';
import { type AttackEntry } from 'shared/domain';
import { registerRoomHandlers } from '../room';
import { registerActionHandlers } from '../actions';
import { registerResourceHandlers } from '../resources';
import { makeCombatRoom as makeRoom, makeResources, makeToken } from '../../test/fixtures';
import { makeConnCtx as makeCtx } from '../../test/ctx';

describe('room:settings (режим тестов)', () => {
  it('игрок не может включить режим, ведущий может', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.players = [
      { id: 'p1', name: 'A', role: 'player', isConnected: true, socketId: null },
      { id: 'dm', name: 'D', role: 'dm', isConnected: true, socketId: null },
    ];

    const player = makeCtx(room, { playerId: 'p1' });
    registerRoomHandlers(player.ctx);
    player.invoke('room:settings:set', { testMode: true });
    expect(room.testMode).toBe(false);

    const dm = makeCtx(room, { playerId: 'dm', dm: true });
    registerRoomHandlers(dm.ctx);
    dm.invoke('room:settings:set', { testMode: true });
    expect(room.testMode).toBe(true);
    expect(room.chat.some((m) => m.kind === 'text')).toBe(true);
  });

  it('опциональное правило «Окружение»: чип, преимущество смежному, снятие', () => {
    const sword: AttackEntry = {
      name: 'Меч',
      hit: 'd20',
      damage: '1d8',
      damageType: 'slashing',
      rangeType: 'melee',
      rangeNormal: 5,
      rangeLong: 0,
    };
    const bow: AttackEntry = {
      name: 'Лук',
      hit: 'd20',
      damage: '1d8',
      damageType: 'piercing',
      rangeType: 'ranged',
      rangeNormal: 120,
      rangeLong: 0,
    };
    const room = makeRoom(
      [
        makeToken('t1', { faction: 'ally', x: 125, y: 125, hpMax: '30', hpCurrent: 30, ac: '10' }),
        makeToken('t2', { faction: 'enemy', x: 75, y: 125, hpMax: '30', hpCurrent: 30, attacks: [sword] }),
        makeToken('t3', { faction: 'enemy', x: 175, y: 125, hpMax: '30', hpCurrent: 30 }),
        makeToken('t4', { faction: 'enemy', x: 425, y: 125, hpMax: '30', hpCurrent: 30, attacks: [bow] }),
      ],
      {}
    );
    room.players = [{ id: 'dm', name: 'D', role: 'dm', isConnected: true, socketId: null }];
    const dm = makeCtx(room, { playerId: 'dm', dm: true });
    registerRoomHandlers(dm.ctx);
    registerActionHandlers(dm.ctx);

    dm.invoke('room:settings:set', { optionalRules: { surrounded: true } });
    const target = room.scene.maps[0]!.tokens[0]!;
    expect(room.optionalRules.surrounded).toBe(true);
    expect(target.conditions.some((c) => c.key === 'surrounded')).toBe(true);

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.8);
    dm.invoke('action:use', { mapId: 'm1', tokenId: 't2', actionId: 'attack', attackIndex: 0, targetIds: ['t1'] });
    dm.invoke('action:use', { mapId: 'm1', tokenId: 't4', actionId: 'attack', attackIndex: 0, targetIds: ['t1'] });
    rand.mockRestore();

    const attacks = room.chat
      .filter((m) => m.kind === 'roll' && m.rollKind === 'attack')
      .map((m) => m as { author: string; roll: { dice: { advantage?: 'a' | 'd' | null }[] }; labelParams?: { sources?: { kind: string; key?: string }[] } });
    expect(attacks).toHaveLength(2);
    expect(attacks[0]!.roll.dice[0]?.advantage).toBe('a');
    expect(attacks[0]!.labelParams?.sources?.some((s) => s.kind === 'rule' && s.key === 'surrounded')).toBe(true);
    expect(attacks[1]!.roll.dice[0]?.advantage).not.toBe('a');

    // Смерть смежного врага убирает окружение (пересчёт из applyHp).
    dm.ctx.applyHp(room, 'm1', room.scene.maps[0]!.tokens[1]!, -30);
    expect(target.conditions.some((c) => c.sourceKey === 'rule:surrounded')).toBe(false);

    dm.invoke('room:settings:set', { optionalRules: { surrounded: false } });
    expect(room.optionalRules.surrounded).toBe(false);
    expect(target.conditions.some((c) => c.sourceKey === 'rule:surrounded')).toBe(false);

    dm.invoke('room:settings:set', { optionalRules: { fogSight: 3 } });
    expect(room.optionalRules.fogSight).toBe(3);
    dm.invoke('room:settings:set', { optionalRules: { fogSight: 99 } });
    expect(room.optionalRules.fogSight).toBe(10);
  });
});

describe('resources:deathSave и стабильность', () => {
  it('стабильный не бросает death-сейв', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.resources.p1 = makeResources({
      hp: { current: 0, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0, stable: true },
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerResourceHandlers(f.ctx);

    f.invoke('resources:deathSave', { expression: 'd20' });

    expect((f.selfEvents('chat:error')[0]?.payload as { code?: string } | undefined)?.code).toBe('alreadyStable');
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'death')).toBe(false);
  });

  it('три успеха делают стабильным и сбрасывают провалы', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.resources.p1 = makeResources({
      hp: { current: 0, max: 30, temp: 0, deathSuccesses: 2, deathFailures: 1 },
    });
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5); // d20 = 11 → успех
    const f = makeCtx(room, { playerId: 'p1' });
    registerResourceHandlers(f.ctx);

    f.invoke('resources:deathSave', { expression: 'd20' });
    rand.mockRestore();

    expect(room.resources.p1!.hp.stable).toBe(true);
    expect(room.resources.p1!.hp.deathSuccesses).toBe(3);
    expect(room.resources.p1!.hp.deathFailures).toBe(0);
  });

  it('Beacon of Hope: эффект даёт преимущество на death-сейв, помеха игрока гасится', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1' })], { p1: 'lib1' });
    room.resources.p1 = makeResources({
      hp: { current: 0, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    room.scene.maps[0]!.tokens[0]!.effects.push({
      id: 'beacon1',
      name: 'Beacon of Hope',
      sourceKey: 'XPHB:Beacon of Hope',
      sourceId: 't2',
      concentration: true,
      duration: { type: 'concentration' },
      modifiers: [],
      triggers: [{ on: 'deathSave', rollMode: 'advantage' }],
    });
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5); // d20 = 11
    const f = makeCtx(room, { playerId: 'p1' });
    registerResourceHandlers(f.ctx);

    f.invoke('resources:deathSave', { expression: 'd20' });
    f.invoke('resources:deathSave', { expression: 'd20d' });
    rand.mockRestore();

    const rolls = room.chat.filter((m) => m.kind === 'roll' && m.rollKind === 'death') as {
      roll: { dice: { advantage: string | null }[] };
    }[];
    expect(rolls[0]?.roll.dice[0]?.advantage).toBe('a');
    expect(rolls[1]?.roll.dice[0]?.advantage).toBeNull();
  });
});
