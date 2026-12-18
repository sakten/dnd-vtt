import { describe, expect, it, vi } from 'vitest';
import { normalizeSheet, type CharacterSheet, type Token } from 'shared';
import { itemByKey } from 'shared/rules';
import { makeConnCtx } from '../test/ctx';
import { makeCombatRoom, makeResources, makeToken } from '../test/fixtures';
import { combatOf } from '../test/handlers';
import { registerActionHandlers } from './actions';
import { registerResourceHandlers } from './resources';
import { registerSheetHandlers } from './sheet';

function setup(inventory: unknown[], opts: { combat?: boolean; extra?: Token[] } = {}) {
  const caster = makeToken('t1', {
    libraryItemId: 'lib1',
    x: 100,
    y: 100,
    hpMax: '40',
    hpCurrent: 20,
    faction: 'ally',
  });
  const room = makeCombatRoom([caster, ...(opts.extra ?? [])], { p1: 'lib1' });
  const map = room.scene.maps[0]!;
  if (opts.combat === false) map.combat.active = false;
  room.sheets.p1 = normalizeSheet({
    name: 'Иван',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    classes: [{ className: 'fighter', level: 5 }],
    hpMax: '40',
    ac: '12',
    speed: 30,
    inventory: inventory as never,
  } as Partial<CharacterSheet>);
  room.resources.p1 = makeResources({
    hp: { current: 20, max: 40, temp: 0, deathSuccesses: 0, deathFailures: 0 },
  });
  const f = makeConnCtx(room, { playerId: 'p1' });
  registerSheetHandlers(f.ctx);
  registerActionHandlers(f.ctx);
  registerResourceHandlers(f.ctx);
  f.invoke('sheet:update', room.sheets.p1);
  f.emitted.length = 0;
  return { room, map, caster, f };
}

const lastError = (f: ReturnType<typeof setup>['f']) =>
  (f.selfEvents('chat:error').at(-1)?.payload as { code?: string } | undefined)?.code;

const sheetUpdates = (f: ReturnType<typeof setup>['f']) =>
  f.selfEvents('sheet:update').map((e) => (e.payload as { sheet: CharacterSheet }).sheet);

const ally = (x = 150, extra: Partial<Token> = {}) =>
  makeToken('t2', {
    name: 'Союзник',
    x,
    y: 100,
    hpMax: '40',
    hpCurrent: 10,
    faction: 'ally',
    ...extra,
  });

describe('расходники: зелья', () => {
  it('в бою зелье с пояса: бонусное действие, лечение, стопка уменьшается, лист рассылается', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { room, f } = setup([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 },
    ]);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:use' });
    rand.mockRestore();

    expect(lastError(f)).toBeUndefined();
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
    expect(combatOf(room).turns.e1!.actionUsed).toBe(false);
    expect(room.resources.p1!.hp.current).toBeGreaterThan(20);
    expect(room.sheets.p1!.inventory).toEqual([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 1, beltSlot: 1 },
    ]);
    expect(sheetUpdates(f).at(-1)?.inventory).toEqual([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 1, beltSlot: 1 },
    ]);
  });

  it('в бою зелье из рюкзака недоступно: itemNotOnBelt, ничего не тратится', () => {
    const { room, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 3 }]);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:use' });

    expect(lastError(f)).toBe('itemNotOnBelt');
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(false);
    expect(room.resources.p1!.hp.current).toBe(20);
    expect(room.sheets.p1!.inventory).toEqual([{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 3 }]);
  });

  it('вне боя зелье можно выпить из рюкзака; последняя единица исчезает', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { room, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 1 }], { combat: false });
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:use' });
    rand.mockRestore();

    expect(lastError(f)).toBeUndefined();
    expect(room.resources.p1!.hp.current).toBeGreaterThan(20);
    expect(room.sheets.p1!.inventory).toBeUndefined();
    expect(sheetUpdates(f).at(-1)?.inventory).toBeUndefined();
  });

  it('зелье сопротивления огню вешает сопротивление на 600 раундов и тратит стопку', () => {
    const { room, caster, f } = setup([
      { id: 'p2', key: 'XDMG:Potion of Fire Resistance', qty: 1, beltSlot: 2 },
    ]);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p2:use' });

    expect(lastError(f)).toBeUndefined();
    const effect = caster.effects.find((e) => e.sourceKey === 'item-potion:p2');
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 600 });
    expect(effect?.modifiers).toEqual([
      expect.objectContaining({ target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } }),
    ]);
    expect(room.sheets.p1!.inventory).toBeUndefined();
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
  });

  it('бонусное действие уже потрачено — noActions, зелье не тратится', () => {
    const { room, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 1, beltSlot: 1 }]);
    combatOf(room).turns.e1!.bonusActionUsed = true;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:use' });

    expect(lastError(f)).toBe('noActions');
    expect(room.sheets.p1!.inventory).toEqual([{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 1, beltSlot: 1 }]);
  });

  it('повторное питьё из той же стопки обновляет эффект сопротивления, не дублируя его', () => {
    const { room, caster, f } = setup([
      { id: 'p2', key: 'XDMG:Potion of Fire Resistance', qty: 2, beltSlot: 1 },
    ]);
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p2:use' });
    combatOf(room).turns.e1!.bonusActionUsed = false;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p2:use' });
    expect(caster.effects.filter((e) => e.sourceKey === 'item-potion:p2')).toHaveLength(1);
    expect(room.sheets.p1!.inventory).toBeUndefined();
  });

  it('дать зелье соседнему союзнику: бонусное действие, лечит союзника, тратит стопку', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { room, caster, f } = setup(
      [{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 }],
      { extra: [ally()] }
    );
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:p1:give',
      targetIds: ['t2'],
    });
    rand.mockRestore();

    expect(lastError(f)).toBeUndefined();
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
    const target = room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!;
    expect(target.hpCurrent).toBeGreaterThan(10);
    expect(room.resources.p1!.hp.current).toBe(20);
    expect(caster.effects.some((e) => e.sourceKey === 'item-potion:p1')).toBe(false);
    expect(room.sheets.p1!.inventory).toEqual([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 1, beltSlot: 1 },
    ]);
    expect(sheetUpdates(f).at(-1)?.inventory).toEqual([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 1, beltSlot: 1 },
    ]);
  });

  it('дать зелье сопротивления союзнику: эффект получает союзник, не кастер', () => {
    const { room, caster, f } = setup(
      [{ id: 'p2', key: 'XDMG:Potion of Fire Resistance', qty: 2, beltSlot: 2 }],
      { extra: [ally()] }
    );
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:p2:give',
      targetIds: ['t2'],
    });

    expect(lastError(f)).toBeUndefined();
    const target = room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!;
    expect(target.effects.find((e) => e.sourceKey === 'item-potion:p2')?.modifiers).toEqual([
      expect.objectContaining({ target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } }),
    ]);
    expect(caster.effects.some((e) => e.sourceKey === 'item-potion:p2')).toBe(false);
    expect(room.sheets.p1!.inventory?.[0]?.qty).toBe(1);
  });

  it('дать зелье не союзнику / себе / мёртвому / далеко — отказ без траты', () => {
    const extra = [
      makeToken('enemy', { x: 150, y: 100, hpMax: '40', hpCurrent: 10, faction: 'enemy' }),
      ally(300),
      ally(150, { id: 'dead', conditions: [{ key: 'dead', name: 'Мёртв', rounds: null }] }),
    ];
    const { room, f } = setup(
      [{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 }],
      { extra }
    );

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:give', targetIds: ['enemy'] });
    expect(lastError(f)).toBe('itemGiveNotAlly');
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:give', targetIds: ['t1'] });
    expect(lastError(f)).toBe('itemGiveNoTarget');
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:give', targetIds: ['dead'] });
    expect(lastError(f)).toBe('itemGiveDead');
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'item:p1:give', targetIds: ['t2'] });
    expect(lastError(f)).toBe('itemGiveTooFar');

    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(false);
    expect(room.sheets.p1!.inventory).toEqual([
      { id: 'p1', key: 'XDMG:Potion of Healing', qty: 2, beltSlot: 1 },
    ]);
  });

  it('в бою дать зелье из рюкзака нельзя — itemNotOnBelt', () => {
    const { room, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Healing', qty: 1 }], { extra: [ally()] });
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: 't1',
      actionId: 'item:p1:give',
      targetIds: ['t2'],
    });
    expect(lastError(f)).toBe('itemNotOnBelt');
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(false);
  });
});

describe('расходники: зелья автоматизации', () => {
  const use = (
    f: ReturnType<typeof setup>['f'],
    actionId = 'item:p1:use',
    extra: Record<string, unknown> = {}
  ) => f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId, ...extra });

  const refreshBonus = (room: ReturnType<typeof setup>['room']) => {
    combatOf(room).turns.e1!.bonusActionUsed = false;
  };

  it('Potion of Speed: эффект Haste без концентрации и вялости на 10 раундов', () => {
    const { room, caster, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Speed', qty: 1, beltSlot: 1 }]);
    use(f);
    expect(lastError(f)).toBeUndefined();
    const effect = caster.effects.find((e) => e.sourceKey === 'item-potion:p1')!;
    expect(effect.name).toBe('Potion of Speed');
    expect(effect.duration).toEqual({ type: 'rounds', rounds: 10 });
    expect(effect.concentration).toBeUndefined();
    expect(effect.onEnd).toBeUndefined();
    expect(effect.modifiers.map((m) => m.target)).toEqual(
      expect.arrayContaining(['ac', 'speed', 'extraActions', 'save'])
    );
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
  });

  it('Potion of Flying: эффект Fly (flying + скорость 60) на 1 час', () => {
    const { caster, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Flying', qty: 1, beltSlot: 1 }]);
    use(f);
    const effect = caster.effects.find((e) => e.sourceKey === 'item-potion:p1')!;
    expect(effect.duration).toEqual({ type: 'rounds', rounds: 600 });
    expect(effect.conditions).toEqual(['flying']);
    expect(effect.modifiers).toEqual([expect.objectContaining({ target: 'speed', mode: 'set', value: 60 })]);
    expect(caster.conditions.some((c) => c.key === 'flying')).toBe(true);
  });

  it('Potion of Greater Invisibility: невидимость на 1 час без обрыва', () => {
    const { caster, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Greater Invisibility', qty: 1, beltSlot: 1 }]);
    use(f);
    const effect = caster.effects.find((e) => e.sourceKey === 'item-potion:p1')!;
    expect(effect.duration).toEqual({ type: 'rounds', rounds: 600 });
    expect(effect.conditions).toEqual(['invisible']);
    expect(effect.triggers).toBeUndefined();
    expect(caster.conditions.some((c) => c.key === 'invisible')).toBe(true);
  });

  it('Potion of Invisibility: обрывается по атаке, заклинанию и нанесённому урону', () => {
    const { caster, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Invisibility', qty: 1, beltSlot: 1 }]);
    use(f);
    const effect = caster.effects.find((e) => e.sourceKey === 'item-potion:p1')!;
    expect(effect.conditions).toEqual(['invisible']);
    expect(effect.triggers?.map((t) => [t.on, t.endEffect])).toEqual([
      ['ownAttackRoll', true],
      ['ownSpellCast', true],
      ['ownDamageDealt', true],
    ]);
  });

  it('Potion of Heroism: 10 временных HP, +1d4 к атакам и спасброскам; HP снимаются с окончанием', () => {
    const { room, caster, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Heroism', qty: 1, beltSlot: 1 }]);
    use(f);
    const effect = caster.effects.find((e) => e.sourceKey === 'item-potion:p1')!;
    expect(effect.duration).toEqual({ type: 'rounds', rounds: 600 });
    expect(room.resources.p1!.hp.temp).toBe(10);
    expect(effect.tempHpGranted).toBe(10);
    expect(effect.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ target: 'attack', mode: 'add', value: '1d4' }),
        expect.objectContaining({ target: 'save', mode: 'add', value: '1d4' }),
      ])
    );
    f.manager.removeEffect(room, caster, effect.id);
    expect(room.resources.p1!.hp.temp).toBe(0);
  });

  it('Potion of Giant Strength: Сила растёт до значения зелья, не понижает выше и откатывается', () => {
    const { room, caster, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Hill Giant Strength', qty: 1, beltSlot: 1 }]);
    expect(f.manager.abilitiesForToken(room, caster)?.str).toBe(10);
    use(f);
    expect(f.manager.abilitiesForToken(room, caster)?.str).toBe(21);
    const effect = caster.effects.find((e) => e.sourceKey === 'item-potion:p1')!;
    f.manager.removeEffect(room, caster, effect.id);
    expect(f.manager.abilitiesForToken(room, caster)?.str).toBe(10);

    const stronger = setup([{ id: 'p1', key: 'XDMG:Potion of Hill Giant Strength', qty: 1, beltSlot: 1 }]);
    stronger.room.sheets.p1!.abilities.str = 24;
    use(stronger.f);
    expect(stronger.f.manager.abilitiesForToken(stronger.room, stronger.caster)?.str).toBe(24);
  });

  it('Potion of Invulnerability: сопротивление всем типам урона на 1 минуту', () => {
    const { caster, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Invulnerability', qty: 1, beltSlot: 1 }]);
    use(f);
    const effect = caster.effects.find((e) => e.sourceKey === 'item-potion:p1')!;
    expect(effect.duration).toEqual({ type: 'rounds', rounds: 10 });
    expect(effect.modifiers).toEqual([expect.objectContaining({ target: 'damage', mode: 'resistance' })]);
  });

  it('Potion of Pugilism: +1d6 силового урона безоружным ударам 10 минут', () => {
    const { caster, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Pugilism', qty: 1, beltSlot: 1 }]);
    use(f);
    const effect = caster.effects.find((e) => e.sourceKey === 'item-potion:p1')!;
    expect(effect.duration).toEqual({ type: 'rounds', rounds: 100 });
    expect(effect.modifiers).toEqual([
      expect.objectContaining({ target: 'damage', mode: 'add', value: '1d6force', filter: { unarmed: true } }),
    ]);
  });

  it('Potion of Fire Breath: бонусное действие, DC 13, 4d6 огня, 3 выдоха и снятие эффекта', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    const { room, caster, f } = setup(
      [{ id: 'p1', key: 'XDMG:Potion of Fire Breath', qty: 1, beltSlot: 1 }],
      { extra: [makeToken('t2', { x: 150, y: 100, hpMax: '100', hpCurrent: 100, faction: 'enemy' })] }
    );
    use(f);
    expect(lastError(f)).toBeUndefined();
    const effect = caster.effects.find((e) => e.sourceKey === 'item-potion:p1')!;
    expect(effect.duration).toEqual({ type: 'rounds', rounds: 600 });
    expect(effect.charges).toMatchObject({ remaining: 3 });
    expect(effect.fixedDc).toBe(13);
    expect(effect.actions?.[0]?.id).toBe('breath');
    expect(effect.actions?.[0]?.cost).toBe('bonus');

    const target = room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!;
    for (let i = 0; i < 3; i++) {
      refreshBonus(room);
      use(f, `spell:${effect.id}:breath`, { targetIds: ['t2'] });
      expect(lastError(f)).toBeUndefined();
    }
    expect(target.hpCurrent).toBe(100 - 12);
    expect(caster.effects.some((e) => e.id === effect.id)).toBe(false);
    rand.mockRestore();
  });

  it('Elixir of Health: снимает Blinded/Deafened/Poisoned, но не другие состояния', () => {
    const { room, caster, f } = setup([
      { id: 'p1', key: 'XDMG:Elixir of Health', qty: 1, beltSlot: 1 },
    ]);
    caster.conditions = [
      { key: 'blinded', name: 'Ослеплён', rounds: null },
      { key: 'deafened', name: 'Оглох', rounds: null },
      { key: 'poisoned', name: 'Отравлен', rounds: null },
      { key: 'charmed', name: 'Очарован', rounds: null },
    ];
    use(f);
    expect(lastError(f)).toBeUndefined();
    expect(caster.conditions.map((c) => c.key)).toEqual(['charmed']);
    expect(room.sheets.p1!.inventory).toBeUndefined();
    expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(true);
  });

  it('Elixir of Health: парализованному союзнику зелье даёт снять Paralysis', () => {
    const paralyzed = ally(150, {
      conditions: [{ key: 'paralyzed', name: 'Парализован', rounds: null }],
    });
    const { room, f } = setup(
      [{ id: 'p1', key: 'XDMG:Elixir of Health', qty: 1, beltSlot: 1 }],
      { extra: [paralyzed] }
    );
    use(f, 'item:p1:give', { targetIds: ['t2'] });
    expect(lastError(f)).toBeUndefined();
    const target = room.scene.maps[0]!.tokens.find((t) => t.id === 't2')!;
    expect(target.conditions).toEqual([]);
    expect(room.sheets.p1!.inventory).toBeUndefined();
  });

  it('Potion of Poison: 4d6 ядом и спас Телосложения СЛ 13; при провале — Poisoned на 1 час', () => {
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    const { room, caster, f } = setup([
      { id: 'p1', key: 'XDMG:Potion of Poison', qty: 1, beltSlot: 1 },
    ]);
    use(f);
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(room.resources.p1!.hp.current).toBe(16);
    expect(caster.conditions.some((c) => c.key === 'poisoned')).toBe(true);
    const effect = caster.effects.find((e) => e.sourceKey === 'item-potion:p1:save');
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 600 });
    expect(room.sheets.p1!.inventory).toBeUndefined();
  });

  it('Potion of Poison: успешный спас отменяет состояние, но не урон', () => {
    const rand = vi
      .spyOn(Math, 'random')
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValue(0.99);
    const { room, caster, f } = setup([
      { id: 'p1', key: 'XDMG:Potion of Poison', qty: 1, beltSlot: 1 },
    ]);
    use(f);
    rand.mockRestore();
    expect(lastError(f)).toBeUndefined();
    expect(room.resources.p1!.hp.current).toBe(16);
    expect(caster.conditions.some((c) => c.key === 'poisoned')).toBe(false);
    expect(caster.effects.some((e) => e.sourceKey === 'item-potion:p1:save')).toBe(false);
  });

  it('Potion of Vitality: снимает истощение и яд; 24 часа кости хитов лечат по максимуму', () => {
    const { room, caster, f } = setup([
      { id: 'p1', key: 'XDMG:Potion of Vitality', qty: 1, beltSlot: 1 },
    ]);
    caster.conditions = [
      { key: 'exhaustion', name: 'Истощение', level: 3, rounds: null },
      { key: 'poisoned', name: 'Отравлен', rounds: null },
      { key: 'blinded', name: 'Ослеплён', rounds: null },
    ];
    use(f);
    expect(lastError(f)).toBeUndefined();
    expect(caster.conditions.map((c) => c.key)).toEqual(['blinded']);
    const effect = caster.effects.find((e) => e.sourceKey === 'item-potion:p1');
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 14400 });
    expect(effect?.maximizeHitDice).toBe(true);
    expect(room.sheets.p1!.inventory).toBeUndefined();

    room.resources.p1!.hitDice = [{ die: 10, current: 1, max: 1 }];
    room.resources.p1!.hp.current = 20;
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    f.invoke('resources:hitDie', { die: 10 });
    rand.mockRestore();
    expect(room.resources.p1!.hp.current).toBe(30);
    expect(room.resources.p1!.hitDice[0]!.current).toBe(0);
  });

  it('Potion of Speed недоступен, если эффект-заклинание не найден (без траты действия)', () => {
    const { room, f } = setup([{ id: 'p1', key: 'XDMG:Potion of Heroism', qty: 1, beltSlot: 1 }]);
    // Подменяем данные предмета: ссылка на несуществующее заклинание.
    const def = itemByKey('XDMG:Potion of Heroism')!;
    const original = def.use;
    (def as { use?: unknown }).use = { cost: 'bonus', spellEffect: { spellKey: 'XPHB:Missing Spell', durationRounds: 10 } };
    try {
      use(f);
      expect(lastError(f)).toBe('itemUnavailable');
      expect(combatOf(room).turns.e1!.bonusActionUsed).toBe(false);
      expect(room.sheets.p1!.inventory?.[0]?.qty).toBe(1);
    } finally {
      (def as { use?: unknown }).use = original;
    }
  });
});
