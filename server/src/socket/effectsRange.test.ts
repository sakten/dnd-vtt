import { describe, expect, it } from 'vitest';
import { automationForSpell, checkRollParts, saveRollParts, type SpellStats } from 'shared/rules';
import { makeCombatRoom, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { findSpell } from '../spells';
import { executeAutomation } from './automation';

const stats: SpellStats = { ability: 'wis', mod: 3, dc: 14, attack: 5 };

function setup() {
  const caster = makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' });
  const target = makeToken('t2', { x: 200, y: 100, hpMax: '30', hpCurrent: 30, faction: 'enemy' });
  const room = makeCombatRoom([caster, target], { p1: 'lib1' });
  const f = makeConnCtx(room, { dm: true, all: true });
  return { room, f, caster, target };
}

function cast(
  room: ReturnType<typeof setup>['room'],
  f: ReturnType<typeof setup>['f'],
  caster: ReturnType<typeof setup>['caster'],
  target: ReturnType<typeof setup>['target'],
  key: string
) {
  executeAutomation(f.ctx, {
    caster,
    mapId: 'm1',
    def: automationForSpell(findSpell(key)!),
    targets: [target],
    stats,
    author: 'DM',
  });
}

describe('breakRange: эффекты вне дистанции', () => {
  it('Buzzing Bee снимается, когда цель ушла дальше 120 фт', () => {
    const { room, f, caster, target } = setup();
    cast(room, f, caster, target, 'HB:Buzzing Bee');
    expect(target.effects.some((e) => e.breakRange?.feet === 120)).toBe(true);
    expect(target.effects[0]?.conditionImmunities).toContain('invisible');
    expect(checkRollParts(target.effects, { skill: 'perception' }).mode).toBe('d');
    expect(checkRollParts(target.effects, { skill: 'stealth' }).mode).toBe('d');
    expect(checkRollParts(target.effects, { skill: 'athletics' }).mode).toBeUndefined();
    expect(saveRollParts(target.effects, 'con', undefined, undefined, false, true).mode).toBe('d');

    f.invoke('token:move', { mapId: 'm1', id: 't2', x: 1500, y: 100 });
    expect(target.effects.some((e) => e.breakRange)).toBe(false);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'spells.rangeBroken')).toBe(true);
  });

  it('Buzzing Bee снимается, когда кастер ушёл от цели', () => {
    const { room, f, caster, target } = setup();
    cast(room, f, caster, target, 'HB:Buzzing Bee');
    f.invoke('token:move', { mapId: 'm1', id: 't1', x: 1500, y: 100 });
    expect(target.effects.some((e) => e.breakRange)).toBe(false);
  });

  it('в пределах дистанции эффект остаётся', () => {
    const { room, f, caster, target } = setup();
    cast(room, f, caster, target, 'HB:Buzzing Bee');
    f.invoke('token:move', { mapId: 'm1', id: 't2', x: 300, y: 100 });
    expect(target.effects.some((e) => e.breakRange)).toBe(true);
  });

  it('Warding Bond гаснет при разрыве 60 фт', () => {
    const { room, f, caster, target } = setup();
    cast(room, f, caster, target, 'XPHB:Warding Bond');
    expect(target.effects.some((e) => e.breakRange?.feet === 60)).toBe(true);

    f.invoke('token:move', { mapId: 'm1', id: 't2', x: 800, y: 100 });
    expect(target.effects.some((e) => e.breakRange)).toBe(false);
  });
});
