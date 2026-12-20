import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet, type AttackEntry, type CharacterSheet } from 'shared';
import { hasFreeHand, rightGrip } from 'shared/rules';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom as makeRoom, makeResources, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { registerActionHandlers } from './actions';
import { resolveWeaponAttack } from './attackResolve';
import { pendingOffers, registerReactionHandlers } from './reactions';
import { registerSheetHandlers } from './sheet';

const longsword: AttackEntry = {
  id: 'ls',
  name: 'Longsword',
  hit: 'd20+5',
  damage: '1d8+3',
  damageType: 'slashing',
  rangeType: 'melee',
  rangeNormal: 5,
  rangeLong: 0,
  weaponKey: 'XPHB:Longsword',
};

const bow: AttackEntry = {
  name: 'Shortbow',
  hit: 'd20+10',
  damage: '1d8+3',
  damageType: 'piercing',
  rangeType: 'ranged',
  rangeNormal: 80,
  rangeLong: 320,
  weaponKey: 'XPHB:Shortbow',
};

function sheetWith(inventory: unknown[], extra: Partial<CharacterSheet> = {}): CharacterSheet {
  return normalizeSheet({
    name: 'Иван',
    acManual: false,
    abilities: { str: 16, dex: 10, con: 12, int: 10, wis: 10, cha: 10 },
    classes: [{ className: 'fighter', level: 5 }],
    ...extra,
    inventory: inventory as never,
  });
}

const lastError = (f: ReturnType<typeof makeConnCtx>) =>
  (f.selfEvents('chat:error').at(-1)?.payload as { code?: string } | undefined)?.code;

describe('сложные щиты, партия 6', () => {
  it('Animated Shield: бонус-действие анимирует щит — AC щита остаётся, руки свободны; снятие и раздетость снимают эффект', () => {
    const token = makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '40', hpCurrent: 40 });
    const room = makeRoom([token], { p1: 'lib1' });
    room.sheets.p1 = sheetWith([{ id: 'sh', key: 'XDMG:Animated Shield', equipped: true, hand: 'left' }], {
      attacks: [longsword],
      hands: { right: 'ls' },
    });
    room.resources.p1 = makeResources();
    const f = makeConnCtx(room, { playerId: 'p1' });
    registerSheetHandlers(f.ctx);
    registerActionHandlers(f.ctx);
    f.invoke('sheet:update', room.sheets.p1);
    const ac = () => f.ctx.manager.acForToken(room, token);

    expect(ac()).toBe(12); // 10 + Лов 0 + щит 2
    expect(hasFreeHand(room.sheets.p1, token.effects)).toBe(false);
    expect(rightGrip(room.sheets.p1.attacks, room.sheets.p1.hands, room.sheets.p1.inventory, token.effects)).toBe('1h');

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:sh:animate' });
    expect(lastError(f)).toBeUndefined();
    const effect = token.effects.find((e) => e.sourceKey === 'item:sh:animate');
    expect(effect?.freesHand).toBe(true);
    expect(effect?.endsOnConditions).toEqual(['incapacitated', 'dead']);
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 10 });
    expect(ac()).toBe(12); // AC щита сохраняется, пока он парит
    expect(hasFreeHand(room.sheets.p1, token.effects)).toBe(true);
    expect(rightGrip(room.sheets.p1.attacks, room.sheets.p1.hands, room.sheets.p1.inventory, token.effects)).toBe('2h');
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);

    // Повторная анимация, пока эффект активен, отклоняется.
    combatOf(room).turns.e1!.bonusActionUsed = false;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:sh:animate' });
    expect(lastError(f)).toBe('itemUnavailable');

    const errorsAfterReject = f.selfEvents('chat:error').length;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:sh:end-animate' });
    expect(f.selfEvents('chat:error').length).toBe(errorsAfterReject);
    expect(token.effects.some((e) => e.sourceKey === 'item:sh:animate')).toBe(false);
    expect(hasFreeHand(room.sheets.p1, token.effects)).toBe(false);

    // Повторная анимация и снятие предмета удаляют эффект вместе с предметом.
    combatOf(room).turns.e1!.bonusActionUsed = false;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:sh:animate' });
    expect(token.effects.some((e) => e.sourceKey === 'item:sh:animate')).toBe(true);
    f.invoke('sheet:update', {
      ...room.sheets.p1,
      inventory: [{ id: 'sh', key: 'XDMG:Animated Shield' }],
    });
    expect(token.effects.some((e) => e.sourceKey === 'item:sh:animate')).toBe(false);
  });

  it('Arrow-Catching Shield: +2 AC против ranged; реакция после попадания принимает удар на носителя щита', () => {
    const attacker = makeToken('t1', { attacks: [bow], x: 100, y: 100, hpMax: '50', hpCurrent: 50, faction: 'enemy' });
    const ally = makeToken('t2', { x: 150, y: 100, hpMax: '50', hpCurrent: 50, faction: 'ally' });
    const bearer = makeToken('t3', {
      libraryItemId: 'lib3',
      x: 150,
      y: 150,
      hpMax: '50',
      hpCurrent: 50,
      faction: 'ally',
    });
    const room = makeRoom([attacker, ally, bearer], { p2: 'lib3' });
    const map = room.scene.maps[0]!;
    map.width = 1000;
    map.height = 1000;
    map.combat.entries.push({ id: 'e3', tokenId: 't3', name: 'B', imageUrl: '', initiative: 5, bonus: '' });
    room.sheets.p2 = sheetWith([{ id: 'ash', key: 'XDMG:Arrow-Catching Shield', equipped: true, hand: 'left' }]);
    room.resources.p2 = makeResources();
    const dm = makeConnCtx(room, { dm: true });
    registerActionHandlers(dm.ctx);
    registerReactionHandlers(dm.ctx);
    const p2 = makeConnCtx(room, { playerId: 'p2' });
    registerSheetHandlers(p2.ctx);
    registerReactionHandlers(p2.ctx);
    p2.invoke('sheet:update', room.sheets.p2);
    const bearerHp = () => room.resources.p2!.hp.current;
    const bearerBefore = bearerHp();

    // AC: 10 + щит 2 = 12; против дальнобойных атак +2 = 14.
    expect(dm.ctx.manager.acForToken(room, bearer)).toBe(12);
    expect(dm.ctx.manager.acForToken(room, bearer, { attackType: 'ranged', rangeType: 'ranged' })).toBe(14);
    expect(dm.ctx.manager.acForToken(room, bearer, { attackType: 'melee', rangeType: 'melee' })).toBe(12);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.75);
    dm.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'attack', attackIndex: 0, targetIds: ['t2'] });
    const offer = pendingOffers('TEST').find((o) =>
      o.options.some((op) => op.id === 'item:reaction:ash:intercept')
    );
    expect(offer).toBeDefined();
    expect(offer!.tokenId).toBe('t3');
    const option = offer!.options.find((op) => op.id === 'item:reaction:ash:intercept')!;
    p2.invoke('reaction:respond', { id: offer!.id, optionId: option.id });
    rand.mockRestore();

    expect(ally.hpCurrent).toBe(50);
    expect(bearerHp()).toBeLessThan(bearerBefore);
    expect(combatOf(room).turns.e3!.reactionUsed).toBe(true);
  });

  it('Shield of Missile Attraction: сопротивление урону от дальнобойного оружия, но не от ближнего боя', () => {
    const attacker = makeToken('t1', { x: 100, y: 100 });
    const target = makeToken('t2', { libraryItemId: 'lib3', x: 150, y: 100, hpMax: '50', hpCurrent: 50 });
    const room = makeRoom([attacker, target], { p2: 'lib3' });
    room.sheets.p2 = sheetWith([{ id: 'msh', key: 'XDMG:Shield of Missile Attraction', equipped: true, hand: 'left' }]);
    room.resources.p2 = makeResources();
    const f = makeConnCtx(room, { dm: true });
    const p2 = makeConnCtx(room, { playerId: 'p2' });
    registerSheetHandlers(p2.ctx);
    p2.invoke('sheet:update', room.sheets.p2);
    room.resources.p2!.hp = { current: 50, max: 50, temp: 0, deathSuccesses: 0, deathFailures: 0 };
    const hp = () => room.resources.p2!.hp.current;

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.75);
    const start = hp();
    resolveWeaponAttack(f.ctx, {
      attacker,
      attackerMapId: 'm1',
      target,
      targetMapId: 'm1',
      attack: bow,
      prefix: 'A',
      author: 'A',
    });
    const rangedDamage = start - hp();
    expect(rangedDamage).toBe(5); // 1d8+3 = 10, сопротивление ranged-оружию — половина
    const beforeMelee = hp();
    resolveWeaponAttack(f.ctx, {
      attacker,
      attackerMapId: 'm1',
      target,
      targetMapId: 'm1',
      attack: { ...longsword, hit: 'd20+10' },
      prefix: 'A',
      author: 'A',
    });
    rand.mockRestore();
    expect(beforeMelee - hp()).toBe(10); // ближний бой — без сопротивления
  });

  it('Shield of the Cavalier: +2 AC; Forceful Bash — бонус владения+Сила, 2d6+2+Сила, толчок 10 фт и prone по размеру', () => {
    const target = makeToken('t2', { x: 150, y: 100, hpMax: '100', hpCurrent: 100, faction: 'enemy' });
    const caster = makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '40', hpCurrent: 40 });
    const room = makeRoom([caster, target], { p1: 'lib1' });
    const map = room.scene.maps[0]!;
    map.width = 1000;
    map.height = 1000;
    room.sheets.p1 = sheetWith([{ id: 'cav', key: 'XDMG:Shield of the Cavalier', equipped: true, hand: 'left' }]);
    room.resources.p1 = makeResources();
    const f = makeConnCtx(room, { playerId: 'p1' });
    registerSheetHandlers(f.ctx);
    registerActionHandlers(f.ctx);
    f.invoke('sheet:update', room.sheets.p1);
    expect(f.ctx.manager.acForToken(room, caster)).toBe(14); // 10 + щит 2 + Cavalier 2

    // d20: 0.55 → 12 (+6: владение 3 + Сила 3 = 18 — попадание); d6: 0.55 → 4 (2d6 = 8).
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.55);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:cav:forceful-bash', targetIds: ['t2'] });
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(target.hpCurrent).toBe(100 - (8 + 2 + 3)); // 2d6 + 2 + мод Силы
    expect(target.x).toBe(250); // толчок на 10 фт (2 клетки по 50 px)
    expect(target.conditions.some((c) => c.key === 'prone')).toBe(true);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(true);

    // Цель крупнее носителя: отталкивается, но не сбивается с ног.
    const huge = makeToken('t3', { x: 150, y: 100, hpMax: '100', hpCurrent: 100, faction: 'enemy', cells: 3 });
    const second = makeRoom(
      [makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, hpMax: '40', hpCurrent: 40 }), huge],
      { p1: 'lib1' }
    );
    second.scene.maps[0]!.width = 1000;
    second.scene.maps[0]!.height = 1000;
    second.sheets.p1 = sheetWith([{ id: 'cav', key: 'XDMG:Shield of the Cavalier', equipped: true, hand: 'left' }]);
    second.resources.p1 = makeResources();
    const f2 = makeConnCtx(second, { playerId: 'p1' });
    registerSheetHandlers(f2.ctx);
    registerActionHandlers(f2.ctx);
    f2.invoke('sheet:update', second.sheets.p1);
    const rand2 = vi.spyOn(Math, 'random').mockReturnValue(0.55);
    f2.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:cav:forceful-bash', targetIds: ['t3'] });
    rand2.mockRestore();
    expect(lastError(f2)).toBeUndefined();
    expect(huge.x).toBe(250);
    expect(huge.conditions.some((c) => c.key === 'prone')).toBe(false);
  });
});
