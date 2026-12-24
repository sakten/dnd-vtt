import { describe, expect, it, vi } from 'vitest';
import { emptyTurnState, type CharacterSheet } from 'shared/domain';
import { makeCombatRoom as makeRoom, makeResources, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { pushTextMessage } from './messages';
import { pendingOffers } from './reactions/queue';
import { registerUndoHandlers } from './undo';

const undoStates = (emitted: { event: string; payload: unknown }[]) =>
  emitted.filter((e) => e.event === 'undo:state').map((e) => (e.payload as { count: number }).count);

const errors = (emitted: { event: string; payload: unknown }[]) =>
  emitted
    .filter((e) => e.event === 'chat:error')
    .map((e) => (e.payload as { code?: string })?.code);

describe('откат боевых действий', () => {
  it('действие из истории откатывает состояние и помечает чат отменённым', () => {
    const room = makeRoom([makeToken('t1')]);
    const f = makeConnCtx(room, { dm: true });
    registerUndoHandlers(f.ctx);
    f.ctx.on('action:use', ({ mapId, tokenId, actionId }) => {
      if (actionId !== 'test') return;
      const token = f.ctx.manager.findToken(room, mapId, tokenId);
      if (!token) return;
      token.x += 100;
      pushTextMessage(f.ctx, room, 'boom');
    });

    const x0 = room.scene.maps[0]!.tokens[0]!.x;
    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'test' });
    expect(room.scene.maps[0]!.tokens[0]!.x).toBe(x0 + 100);
    expect(room.chat).toHaveLength(1);
    expect(undoStates(f.emitted)).toEqual([1]);

    f.invoke('combat:undo', { mapId: 'm1' });
    expect(room.scene.maps[0]!.tokens[0]!.x).toBe(x0);
    expect(room.chat[0]!.cancelled).toBe(true);
    expect(undoStates(f.emitted)).toEqual([1, 0]);
    expect(f.emitted.some((e) => e.event === 'chat:cancelled')).toBe(true);
    expect(f.emitted.some((e) => e.event === 'maps:sync')).toBe(true);
  });

  it('движение (шаги + setMovement) — один откат; ручной урон/хил не считается', () => {
    const room = makeRoom([makeToken('t1')]);
    const f = makeConnCtx(room, { dm: true, all: true });
    const token = room.scene.maps[0]!.tokens[0]!;
    const x0 = token.x;
    const y0 = token.y;

    f.invoke('token:step', { mapId: 'm1', id: 't1', x: x0 + 50, y: y0 });
    f.invoke('token:move', { mapId: 'm1', id: 't1', x: x0 + 100, y: y0 });
    f.invoke('token:lock', { mapId: 'm1', id: 't1', lock: false });
    f.invoke('combat:setMovement', {
      mapId: 'm1',
      tokenId: 't1',
      used: 10,
      diagonals: 0,
      path: [
        { x: x0, y: y0 },
        { x: x0 + 100, y: y0 },
      ],
    });
    expect(room.scene.maps[0]!.tokens[0]!.x).toBe(x0 + 100);
    expect(room.scene.maps[0]!.combat.turns.e1!.movementUsed).toBe(10);
    expect(undoStates(f.emitted)).toEqual([1]);

    // Ручной урон не добавляет запись и не увеличивает счётчик.
    f.emitted.length = 0;
    f.invoke('token:hp', { mapId: 'm1', id: 't1', delta: -5 });
    expect(undoStates(f.emitted)).toEqual([]);

    f.invoke('combat:undo', { mapId: 'm1' });
    expect(room.scene.maps[0]!.tokens[0]!.x).toBe(x0);
    expect(room.scene.maps[0]!.combat.turns.e1!.movementUsed).toBe(0);
    expect(undoStates(f.emitted)).toEqual([0]);
  });

  it('хранит максимум 3 действия и возвращает ход/раунд', () => {
    const room = makeRoom([makeToken('t1')]);
    const f = makeConnCtx(room, { dm: true, all: true });
    for (let i = 0; i < 4; i += 1) f.invoke('combat:endTurn', { mapId: 'm1' });
    expect(room.scene.maps[0]!.combat.round).toBe(5);
    expect(undoStates(f.emitted).at(-1)).toBe(3);

    f.emitted.length = 0;
    f.invoke('combat:undo', { mapId: 'm1' });
    expect(room.scene.maps[0]!.combat.round).toBe(4);
    f.invoke('combat:undo', { mapId: 'm1' });
    expect(room.scene.maps[0]!.combat.round).toBe(3);
    f.invoke('combat:undo', { mapId: 'm1' });
    expect(room.scene.maps[0]!.combat.round).toBe(2);
    expect(undoStates(f.emitted)).toEqual([2, 1, 0]);

    f.invoke('combat:undo', { mapId: 'm1' });
    expect(errors(f.emitted)).toContain('undoEmpty');
  });

  it('маг с Щитом идёт мимо двух монстров: первый OA бьёт, второй блокируется Щитом, откат возвращает всё', () => {
    const claw = {
      name: 'Коготь',
      hit: 'd20+5',
      damage: '1d4+2',
      rangeType: 'melee' as const,
      rangeNormal: 5,
      rangeLong: 0,
      damageType: 'slashing',
    };
    const mageToken = makeToken('t1', {
      libraryItemId: 'lib1',
      name: 'Маг',
      x: 150,
      y: 100,
      faction: 'ally',
      isPlayerToken: true,
    });
    const monster1 = makeToken('t2', {
      name: 'Монстр 1',
      x: 100,
      y: 100,
      faction: 'enemy',
      ac: '12',
      hpMax: '30',
      hpCurrent: 30,
      attacks: [claw],
    });
    const monster2 = makeToken('t3', {
      name: 'Монстр 2',
      x: 150,
      y: 150,
      faction: 'enemy',
      ac: '12',
      hpMax: '30',
      hpCurrent: 30,
      attacks: [claw],
    });
    const room = makeRoom([mageToken, monster1, monster2], { p1: 'lib1' });
    room.players.push({ id: 'p1', name: 'Игрок мага', role: 'player', isConnected: true, socketId: null });
    room.sheets.p1 = {
      name: 'Маг',
      abilities: { str: 10, dex: 14, con: 12, int: 16, wis: 10, cha: 10 },
      proficiencyBonus: '3',
      saves: {},
      skills: {},
      attacks: [],
      classes: [{ className: 'wizard', level: 5 }],
      spells: [{ key: 'XPHB:Shield', className: 'wizard' }],
      hpMax: '20',
      ac: '12',
      speed: 30,
      senses: [],
      damageDefenses: [],
    } as CharacterSheet;
    room.resources.p1 = makeResources({
      hp: { current: 20, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 0 },
      spellSlots: [{ level: 1, current: 2, max: 2 }],
    });
    const combat = room.scene.maps[0]!.combat;
    combat.entries.push(
      { id: 'e2', tokenId: 't2', name: 'Монстр 1', imageUrl: '', initiative: 20, bonus: '' },
      { id: 'e3', tokenId: 't3', name: 'Монстр 2', imageUrl: '', initiative: 10, bonus: '' }
    );
    combat.turns.e2 = emptyTurnState(30);
    combat.turns.e3 = emptyTurnState(30);

    const f = makeConnCtx(room, { dm: true, all: true });
    // d20 = 11: 11 + 5 = 16 — попадает по AC 12, но Щит (+5 → AC 17) блокирует.
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      f.invoke('token:move', { mapId: 'm1', id: 't1', x: 450, y: 100 });
      f.invoke('token:lock', { mapId: 'm1', id: 't1', lock: false });
      f.invoke('combat:setMovement', {
        mapId: 'm1',
        tokenId: 't1',
        used: 10,
        diagonals: 0,
        path: [
          { x: 150, y: 100 },
          { x: 450, y: 100 },
        ],
      });

      // OA у монстров с единственной melee-атакой срабатывают автоматически; открывается окно Щита.
      // Первый OA: попадание 16 по AC 12 — предлагается Щит; отклоняем, урон проходит.
      const shield1 = pendingOffers(room.code)[0]!;
      expect(shield1.trigger).toBe('attackHit');
      expect(shield1.tokenName).toBe('Маг');
      expect(shield1.options.map((o) => o.id)).toContain('spell:XPHB:Shield');
      f.invoke('reaction:respond', { id: shield1.id, optionId: null });
      expect(room.resources.p1!.hp.current).toBeLessThan(20);
      const hpAfterFirst = room.resources.p1!.hp.current;
      expect(room.resources.p1!.spellSlots[0]!.current).toBe(2);

      // Второй OA: снова попадание 16 — включаем Щит (+5 AC → 17), атака блокируется.
      const shield2 = pendingOffers(room.code)[0]!;
      expect(shield2.trigger).toBe('attackHit');
      expect(shield2.tokenName).toBe('Маг');
      expect(shield2.options.map((o) => o.id)).toContain('spell:XPHB:Shield');
      f.invoke('reaction:respond', { id: shield2.id, optionId: 'spell:XPHB:Shield' });
      expect(pendingOffers(room.code)).toHaveLength(0);

      const map = room.scene.maps[0]!;
      const mage = map.tokens.find((t) => t.id === 't1')!;
      expect(mage.x).toBe(450);
      expect(room.resources.p1!.hp.current).toBe(hpAfterFirst);
      expect(room.resources.p1!.spellSlots[0]!.current).toBe(1);
      expect(mage.effects.some((e) => e.sourceKey === 'XPHB:Shield')).toBe(true);
      expect(map.combat.turns.e2!.reactionUsed).toBe(true);
      expect(map.combat.turns.e3!.reactionUsed).toBe(true);
      expect(map.combat.turns.e1!.reactionUsed).toBe(true);
      expect(map.combat.turns.e1!.movementUsed).toBe(10);
      const opportunityMessages = room.chat.filter(
        (m) => m.kind === 'text' && m.system?.code === 'reactions.opportunity'
      );
      expect(opportunityMessages).toHaveLength(2);
      expect(opportunityMessages.map((m) => m.kind === 'text' && m.system?.params?.name)).toEqual([
        'Монстр 1',
        'Монстр 2',
      ]);

      // Откат одного движения (все шаги + обе OA-реакции — одна запись).
      expect(undoStates(f.emitted).at(-1)).toBe(1);
      f.invoke('combat:undo', { mapId: 'm1' });

      const restored = room.scene.maps[0]!;
      const restoredMage = restored.tokens.find((t) => t.id === 't1')!;
      expect(restoredMage.x).toBe(150);
      expect(restoredMage.y).toBe(100);
      expect(room.resources.p1!.hp.current).toBe(20);
      expect(room.resources.p1!.spellSlots[0]!.current).toBe(2);
      expect(restoredMage.effects.some((e) => e.sourceKey === 'XPHB:Shield')).toBe(false);
      expect(restored.combat.turns.e1!.movementUsed).toBe(0);
      expect(restored.combat.turns.e1!.reactionUsed).toBe(false);
      expect(restored.combat.turns.e2!.reactionUsed).toBe(false);
      expect(restored.combat.turns.e3!.reactionUsed).toBe(false);
      expect(room.chat.some((m) => m.kind === 'roll' && m.cancelled === true)).toBe(true);
      expect(room.chat.every((m) => m.cancelled === true)).toBe(true);
      expect(undoStates(f.emitted).at(-1)).toBe(0);
    } finally {
      rand.mockRestore();
    }
  });

  it('помечает отменённые сообщения и при переполненном чате (лимит 300)', () => {
    const room = makeRoom([makeToken('t1')]);
    room.chat = Array.from({ length: 300 }, (_, i) => ({
      id: `old-${i}`,
      kind: 'text' as const,
      author: 'Система',
      text: `old ${i}`,
      ts: 1,
    }));
    const f = makeConnCtx(room, { dm: true });
    registerUndoHandlers(f.ctx);
    f.ctx.on('action:use', ({ mapId, tokenId, actionId }) => {
      if (actionId !== 'chat-cap') return;
      const token = f.ctx.manager.findToken(room, mapId, tokenId);
      if (token) token.x += 10;
      pushTextMessage(f.ctx, room, 'новое сообщение');
    });

    f.invoke('action:use', { mapId: 'm1', tokenId: 't1', actionId: 'chat-cap' });
    expect(room.chat).toHaveLength(300);
    expect(room.chat.at(-1)?.cancelled).toBeUndefined();

    f.invoke('combat:undo', { mapId: 'm1' });
    expect(room.chat).toHaveLength(300);
    expect(room.chat[0]!.id).toBe('old-1');
    expect(room.chat.at(-1)?.cancelled).toBe(true);
    expect(room.chat.filter((m) => m.cancelled).length).toBe(1);
    expect(f.emitted.some((e) => e.event === 'chat:cancelled')).toBe(true);
  });

  it('только DM; при окончании боя история очищается', () => {
    const room = makeRoom([makeToken('t1')]);
    const player = makeConnCtx(room, { playerId: 'p1', all: true });
    player.invoke('combat:undo', { mapId: 'm1' });
    expect(errors(player.emitted)).toContain('dmOnly');

    const dm = makeConnCtx(room, { dm: true, all: true });
    dm.invoke('combat:endTurn', { mapId: 'm1' });
    expect(undoStates(dm.emitted).at(-1)).toBe(1);
    dm.invoke('combat:end', { mapId: 'm1' });
    expect(undoStates(dm.emitted).at(-1)).toBe(0);
    dm.invoke('combat:undo', { mapId: 'm1' });
    expect(errors(dm.emitted)).toContain('undoEmpty');
  });
});
