import { describe, expect, it } from 'vitest';
import type { ActionDef, CharacterSheet } from 'shared/domain';
import { makeCombatRoom as makeRoom, makeResources, makeToken } from '../test/fixtures';
import { makeConnCtx as makeCtx } from '../test/ctx';
import { registerActionHandlers } from './actions';
import { registerSpellHandlers } from './spells';

function saveAbility(): ActionDef {
  return {
    id: 'test:breath',
    name: 'Дыхание',
    source: 'monster',
    costs: ['action'],
    targeting: { kind: 'creature', range: 60 },
    ability: {
      save: { ability: 'dex' },
      dc: 15,
      damage: { dice: '2d6', types: ['fire'] },
    },
  };
}

function monsterWithSave() {
  const token = makeToken('t1', { x: 100, y: 100 });
  token.statblock = {
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    actions: [saveAbility()],
  };
  return token;
}

function druidSheet(): CharacterSheet {
  return {
    name: 'Друид',
    senses: [],
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 18, cha: 10 },
    proficiencyBonus: '3',
    saves: {},
    skills: {},
    attacks: [],
    classes: [{ className: 'druid', level: 5 }],
    spells: [{ key: 'XGE:Magic Stone', className: 'druid' }],
    hpMax: '30',
    ac: '12',
    speed: 30,
    damageDefenses: [],
  };
}

function errorCode(f: ReturnType<typeof makeCtx>): string | undefined {
  return (f.selfEvents('chat:error')[0]?.payload as { code?: string } | undefined)?.code;
}

describe('range/LOS способностей с save', () => {
  it('цель дальше range — outOfRange', () => {
    const room = makeRoom([
      monsterWithSave(),
      makeToken('t2', { x: 750, y: 100, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
    ]);
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'test:breath', targetIds: ['t2'] });

    expect(errorCode(f)).toBe('outOfRange');
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
  });

  it('стена между кастером и целью — noClearPath', () => {
    const room = makeRoom([
      monsterWithSave(),
      makeToken('t2', { x: 200, y: 100, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
    ]);
    room.scene.maps[0]!.walls = [{ id: 'w1', kind: 'wall', x1: 150, y1: 0, x2: 150, y2: 200 }];
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'test:breath', targetIds: ['t2'] });

    expect(errorCode(f)).toBe('noClearPath');
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
  });

  it('цель в пределах и видна — спасбросок проходит', () => {
    const room = makeRoom([
      monsterWithSave(),
      makeToken('t2', { x: 500, y: 100, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
    ]);
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'test:breath', targetIds: ['t2'] });

    expect(errorCode(f)).toBeUndefined();
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'save')).toBe(true);
  });
});

describe('range/LOS выданных действий', () => {
  it('Magic Stone: цель дальше 60 футов — outOfRange, заряд не тратится', () => {
    const room = makeRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 750, y: 100, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = druidSheet();
    room.resources.p1 = makeResources({
      hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    });
    const f = makeCtx(room, { playerId: 'p1' });
    registerSpellHandlers(f.ctx);
    registerActionHandlers(f.ctx);

    f.invoke('spell:cast', { mapId: 'm1', tokenId: 't1', spellKey: 'XGE:Magic Stone' });
    const caster = room.scene.maps[0]!.tokens[0]!;
    const effect = caster.effects.find((e) => e.sourceKey === 'XGE:Magic Stone');
    expect(effect).toBeTruthy();

    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: `spell:${effect!.id}:throw`,
      targetIds: ['t2'],
    });

    expect(errorCode(f)).toBe('outOfRange');
    expect(effect!.charges?.remaining).toBe(3);
    expect(room.scene.maps[0]!.tokens[1]!.hpCurrent).toBe(30);
  });

  it('выданная area-способность: точка дальше range — outOfRange', () => {
    const room = makeRoom([makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 })], { p1: 'lib1' });
    const caster = room.scene.maps[0]!.tokens[0]!;
    caster.effects.push({
      id: 'aura1',
      name: 'Тестовая аура',
      sourceId: 't1',
      duration: { type: 'permanent' },
      modifiers: [],
      actions: [
        {
          id: 'burst',
          name: 'Разряд',
          cost: 'bonus',
          def: {
            key: 'TEST:Burst',
            name: 'Разряд',
            resolution: 'save',
            save: { ability: 'con' },
            damage: { dice: '1d6', types: ['radiant'] },
            targeting: { kind: 'area', area: { shape: 'sphere', size: 30 }, range: 30 },
          },
        },
      ],
    });
    const f = makeCtx(room, { dm: true });
    registerActionHandlers(f.ctx);

    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'spell:aura1:burst',
      origin: { x: 450, y: 100 },
    });

    expect(errorCode(f)).toBe('outOfRange');
  });
});
