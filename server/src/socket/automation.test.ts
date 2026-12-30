import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type ActionDef,
  type AutomationDef,
  type ChatMessage,
  type Token,
} from 'shared/domain';
import {
  automationForAction,
  automationForSpell,
  effectDefenses,
  findBaseAction,
  gridDistanceFeet,
  hasTrigger,
  KOBOLD_DRACONIC_CRY_ID,
  monsterAbilityAutomation,
  monsterStats,
  raceActionAutomation,
  savedAgainst,
  saveRollParts,
  triggerOn,
} from 'shared/rules';
import { normalizeSheet } from 'shared';
import { makeCombatRoom, makeResources, makeToken } from '../test/fixtures';
import { makeConnCtx } from '../test/ctx';
import { findSpell } from '../spells';
import { executeAutomation } from './automation';
import { applyDamage } from './damage';
import { tickEffectTriggers, tickEndTurnEffectTriggers } from './effects';
import { applyEffectTo, removeBrokenEffects } from './effectsApply';
import { pendingOffers } from './reactions';
import { offerDamageReactions } from './reactions/windows';
import { validateSpellCast } from './spellResolve';
import { gateAttackOnTarget } from './triggers';
import { tickZones } from './zones';
import { checkPartsForToken } from '../room/effects';

const isAttackRoll = (m: ChatMessage): m is Extract<ChatMessage, { kind: 'roll' }> =>
  m.kind === 'roll' && m.rollKind === 'attack';

function setup() {
  const room = makeCombatRoom(
    [
      makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
      makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30 }),
    ],
    { p1: 'lib1' }
  );
  const f = makeConnCtx(room, { dm: true, all: true });
  return { room, f };
}

const stats = { ability: 'wis', mod: 3, dc: 14, attack: 5 } as const;

describe('Life Transference', () => {
  it('неуменьшаемый урон кастеру, цель лечится вдвое', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    // Кастер без контролёра — HP живут в токене; сопротивление некротике не должно резать урон.
    delete room.controllers['p1'];
    caster.hpMax = '40';
    caster.hpCurrent = 40;
    target.hpMax = '100';
    target.hpCurrent = 10;
    caster.damageDefenses = [{ id: 'd1', type: 'resistance', damageType: 'necrotic' }];

    const original = Math.random;
    Math.random = () => 0.5; // d8 = 5 → 4d8 = 20
    try {
      executeAutomation(f.ctx, {
        caster,
        mapId: 'm1',
        def: automationForSpell(findSpell('XGE:Life Transference')!, { castLevel: 3 }),
        targets: [target],
        stats,
        author: 'DM',
      });
    } finally {
      Math.random = original;
    }

    expect(caster.hpCurrent).toBe(20);
    expect(target.hpCurrent).toBe(50);
    // Лечение приходит обычной картой броска (kind heal), а не системной строкой.
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'heal')).toBe(true);
  });
});

describe("Melf's Acid Arrow", () => {
  it('промах наносит половину первичного урона', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    target.ac = '50'; // не попасть
    const original = Math.random;
    Math.random = () => 0.5; // d4 = 3 → 4d4 = 12, половина 6
    try {
      executeAutomation(f.ctx, {
        caster,
        mapId: 'm1',
        def: automationForSpell(findSpell("XPHB:Melf's Acid Arrow")!, { castLevel: 2 }),
        targets: [target],
        stats,
        author: 'DM',
      });
    } finally {
      Math.random = original;
    }
    expect(target.hpCurrent).toBe(24);
  });
});

describe('Chill Touch', () => {
  it('попадание запрещает восстановление HP до конца следующего хода кастера', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    const original = Math.random;
    Math.random = () => 0.5; // d20 = 11 → попадание; d10 = 6
    try {
      executeAutomation(f.ctx, {
        caster,
        mapId: 'm1',
        def: automationForSpell(findSpell('XPHB:Chill Touch')!, { characterLevel: 1 }),
        targets: [target],
        stats,
        author: 'DM',
      });
    } finally {
      Math.random = original;
    }
    expect(target.hpCurrent).toBe(24);
    const effect = target.effects.find((e) => triggerOn(e, 'healReceived')?.preventHeal);
    expect(effect?.duration).toEqual({ type: 'endOfTurn', of: 'source' });

    applyDamage(f.ctx, { target, mapId: 'm1', amount: 15, kind: 'heal' });
    expect(target.hpCurrent).toBe(24);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'automation.healBlocked')).toBe(true);
  });
});

describe('Charm Monster', () => {
  it('ручной каст вешает плашку «Очарован» на цель', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Charm Monster')!),
      targets: [target],
      stats,
      author: 'DM',
    });
    expect(target.conditions.some((c) => c.key === 'charmed')).toBe(true);
    expect(
      target.effects.some((e) => e.sourceKey === 'XPHB:Charm Monster' && e.conditions?.includes('charmed'))
    ).toBe(true);
  });
});

describe('Compulsion', () => {
  it('вешает плашку, выдаёт 4 направления и сбрасывает направление в конце хода цели', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Compulsion')!),
      targets: [target],
      stats,
      author: 'DM',
    });
    const chip = target.effects.find((e) => e.sourceKey === 'XPHB:Compulsion' && e.conditions?.includes('charmed'));
    expect(chip).toBeTruthy();
    const actionEffect = caster.effects.find((e) => e.sourceKey === 'XPHB:Compulsion' && e.actions?.length === 4);
    expect(actionEffect?.hidden).toBe(true);
    expect(actionEffect?.actions?.map((a) => a.id)).toEqual([
      'direction-up',
      'direction-down',
      'direction-left',
      'direction-right',
    ]);

    // Бонусное действие «Вверх»: слот тратится, над целью появляется метка направления.
    f.invoke('action:use', {
      mapId: 'm1',
      tokenId: caster.id,
      actionId: `spell:${actionEffect!.id}:direction-up`,
    });
    expect(chip!.commandDirection).toBe('up');

    // Конец хода цели снимает метку направления.
    f.manager.tickEffects(room, target, 'end');
    expect(chip!.commandDirection).toBeUndefined();
  });
});

describe('Dispel Evil and Good', () => {
  it('«Изгнание»: провал CHA-спаса удаляет существо, успех — оставляет', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    caster.statblock = {
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 16 },
      spellcasting: { ability: 'cha', dc: 15 },
    };
    target.statblock = {
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      creatureType: 'fiend',
    };

    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Dispel Evil and Good')!),
      targets: [],
      stats,
      author: 'DM',
    });
    const effect = caster.effects.find((e) => e.sourceKey === 'XPHB:Dispel Evil and Good' && !!e.actions?.length);
    expect(effect?.actions?.[0]?.id).toBe('banish');
    const actionId = `spell:${effect!.id}:banish`;

    const original = Math.random;
    Math.random = () => 0.99; // d20 = 20 → спас успешен: существо остаётся
    try {
      f.invoke('action:use', { mapId: 'm1', tokenId: caster.id, actionId, targetIds: [target.id] });
    } finally {
      Math.random = original;
    }
    expect(map.tokens.some((t) => t.id === target.id)).toBe(true);

    map.combat.turns.e1!.actionUsed = false;
    Math.random = () => 0; // d20 = 1 → провал: уходит на родной план
    try {
      f.invoke('action:use', { mapId: 'm1', tokenId: caster.id, actionId, targetIds: [target.id] });
    } finally {
      Math.random = original;
    }
    expect(map.tokens.some((t) => t.id === target.id)).toBe(false);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'automation.banishHome')).toBe(true);
  });
});

describe('Telekinesis', () => {
  function setupTk() {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    caster.statblock = {
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 16 },
      spellcasting: { ability: 'cha', dc: 15 },
    };
    return { room, f, map, caster, target };
  }
  const tkDef = () => automationForSpell(findSpell('XPHB:Telekinesis')!);
  const placement = (targetId: string, y: number) => [{ targetId, x: 150, y }];

  it('каст сразу применяется: провал — цель перенесена и restrained, выдано действие', () => {
    const { f, map, caster, target } = setupTk();
    const original = Math.random;
    Math.random = () => 0; // d20 = 1 → спас провален
    try {
      executeAutomation(f.ctx, {
        caster,
        mapId: 'm1',
        def: tkDef(),
        targets: [target],
        stats,
        author: 'DM',
        placements: placement(target.id, 250),
      });
    } finally {
      Math.random = original;
    }
    expect(target.x).toBe(175);
    expect(target.y).toBe(275);
    expect(target.effects.some((e) => e.conditions?.includes('restrained'))).toBe(true);
    const effect = caster.effects.find((e) => e.sourceKey === 'XPHB:Telekinesis' && !!e.actions?.length);
    expect(effect?.actions?.[0]?.id).toBe('grip');
    expect(map.tokens.some((t) => t.id === target.id)).toBe(true);
  });

  it('успех STR-спаса: цель остаётся на месте, restrained не вешается', () => {
    const { f, caster, target } = setupTk();
    const original = Math.random;
    Math.random = () => 0.99; // d20 = 20 → спас успешен
    try {
      executeAutomation(f.ctx, {
        caster,
        mapId: 'm1',
        def: tkDef(),
        targets: [target],
        stats,
        author: 'DM',
        placements: placement(target.id, 250),
      });
    } finally {
      Math.random = original;
    }
    expect(target.x).toBe(150);
    expect(target.y).toBe(100);
    expect(target.effects.some((e) => e.conditions?.includes('restrained'))).toBe(false);
  });

  it('начало следующего хода: restrained снимается, концентрация и действие остаются', () => {
    const { room, f, caster, target } = setupTk();
    const original = Math.random;
    Math.random = () => 0;
    try {
      executeAutomation(f.ctx, {
        caster,
        mapId: 'm1',
        def: tkDef(),
        targets: [target],
        stats,
        author: 'DM',
        placements: placement(target.id, 250),
      });
    } finally {
      Math.random = original;
    }
    expect(target.effects.some((e) => e.conditions?.includes('restrained'))).toBe(true);
    // Следующий ход кастера: временный restrained гаснет, но каст (концентрация + действие) жив.
    f.manager.tickEffects(room, caster, 'start');
    expect(target.effects.some((e) => e.conditions?.includes('restrained'))).toBe(false);
    expect(
      caster.effects.some((e) => e.sourceKey === 'XPHB:Telekinesis' && e.concentration === true && !!e.actions?.length)
    ).toBe(true);
  });

  it('сброс концентрации: действие и restrained снимаются вместе', () => {
    const { room, f, caster, target } = setupTk();
    const original = Math.random;
    Math.random = () => 0;
    try {
      executeAutomation(f.ctx, {
        caster,
        mapId: 'm1',
        def: tkDef(),
        targets: [target],
        stats,
        author: 'DM',
        placements: placement(target.id, 250),
      });
    } finally {
      Math.random = original;
    }
    f.invoke('spell:endConcentration', { mapId: 'm1', tokenId: caster.id });
    expect(caster.effects.some((e) => e.sourceKey === 'XPHB:Telekinesis')).toBe(false);
    expect(target.effects.some((e) => e.conditions?.includes('restrained'))).toBe(false);
    expect(room.scene.maps[0]!.combat.turns.e1!.concentrationId).toBeNull();
  });

  it('провал кон-сейва на удержание: действие и restrained снимаются', () => {
    const { room, f, caster, target } = setupTk();
    const original = Math.random;
    Math.random = () => 0;
    try {
      executeAutomation(f.ctx, {
        caster,
        mapId: 'm1',
        def: tkDef(),
        targets: [target],
        stats,
        author: 'DM',
        placements: placement(target.id, 250),
      });
      // Урон кастеру: d20 = 1 → кон-сейв (СЛ 15) провален.
      f.ctx.applyHp(room, 'm1', caster, -30);
    } finally {
      Math.random = original;
    }
    expect(caster.effects.some((e) => e.sourceKey === 'XPHB:Telekinesis')).toBe(false);
    expect(target.effects.some((e) => e.conditions?.includes('restrained'))).toBe(false);
  });

  it('повтор действием на следующем ходу: снова спас и перенос', () => {
    const { f, map, caster, target } = setupTk();
    const original = Math.random;
    Math.random = () => 0;
    try {
      executeAutomation(f.ctx, {
        caster,
        mapId: 'm1',
        def: tkDef(),
        targets: [target],
        stats,
        author: 'DM',
        placements: placement(target.id, 250),
      });
    } finally {
      Math.random = original;
    }
    const effect = caster.effects.find((e) => e.sourceKey === 'XPHB:Telekinesis' && !!e.actions?.length)!;
    map.combat.turns.e1!.actionUsed = false;
    Math.random = () => 0;
    try {
      f.invoke('action:use', {
        mapId: 'm1',
        tokenId: caster.id,
        actionId: `spell:${effect.id}:grip`,
        targetIds: [target.id],
        placements: placement(target.id, 400),
      });
    } finally {
      Math.random = original;
    }
    expect(target.x).toBe(175);
    expect(target.y).toBe(425);
  });
});

describe('Dispel Magic', () => {
  function setupDispel() {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    caster.statblock = {
      abilities: { str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 10 },
      spellcasting: { ability: 'int', dc: 15 },
    };
    const sourceA = makeToken('t3', { x: 300, y: 300 });
    const sourceB = makeToken('t4', { x: 350, y: 300 });
    map.tokens.push(sourceA, sourceB);
    // Bless (1 круг, концентрация) и Mage Armor (1 круг, без концентрации) от A;
    // Greater Invisibility (4 круг, концентрация) от B.
    target.effects.push(
      {
        id: 'ef-bless',
        name: 'Bless',
        sourceKey: 'XPHB:Bless',
        sourceId: sourceA.id,
        concentration: true,
        duration: { type: 'concentration' },
        modifiers: [],
      },
      {
        id: 'ef-armor',
        name: 'Mage Armor',
        sourceKey: 'XPHB:Mage Armor',
        sourceId: target.id,
        duration: { type: 'permanent' },
        modifiers: [],
      },
      {
        id: 'ef-gi',
        name: 'Greater Invisibility',
        sourceKey: 'XPHB:Greater Invisibility',
        sourceId: sourceB.id,
        concentration: true,
        duration: { type: 'concentration' },
        modifiers: [],
      }
    );
    sourceA.effects.push({
      id: 'anchor-a',
      name: 'Bless',
      sourceKey: 'XPHB:Bless',
      sourceId: sourceA.id,
      concentration: true,
      anchor: true,
      duration: { type: 'concentration' },
      modifiers: [],
    });
    sourceB.effects.push({
      id: 'anchor-b',
      name: 'Greater Invisibility',
      sourceKey: 'XPHB:Greater Invisibility',
      sourceId: sourceB.id,
      concentration: true,
      anchor: true,
      duration: { type: 'concentration' },
      modifiers: [],
    });
    return { room, f, map, caster, target, sourceA, sourceB };
  }
  const castInput = (caster: Token, target: Token, castLevel = 3) => ({
    caster,
    mapId: 'm1',
    def: automationForSpell(findSpell('XPHB:Dispel Magic')!, { castLevel }),
    targets: [target],
    stats,
    author: 'DM',
    manual: { castLevel },
  });

  it('≤3 круга гаснут автоматически, 4+ — проверка характеристики', () => {
    const { f, caster, target, sourceA, sourceB } = setupDispel();
    const original = Math.random;
    Math.random = () => 0; // d20 = 1 → проверка против СЛ 14 провалена
    try {
      executeAutomation(f.ctx, castInput(caster, target, 3));
    } finally {
      Math.random = original;
    }
    expect(target.effects.some((e) => e.sourceKey === 'XPHB:Bless')).toBe(false);
    expect(target.effects.some((e) => e.sourceKey === 'XPHB:Mage Armor')).toBe(false);
    expect(target.effects.some((e) => e.sourceKey === 'XPHB:Greater Invisibility')).toBe(true);
    // Источник Bless снят вместе с концентрацией, источник GI не тронут.
    expect(sourceA.effects.some((e) => e.concentration)).toBe(false);
    expect(sourceB.effects.some((e) => e.concentration)).toBe(true);
  });

  it('апкаст ячейкой 4: заклинание 4 круга гаснет без проверки', () => {
    const { f, caster, target } = setupDispel();
    executeAutomation(f.ctx, castInput(caster, target, 4));
    expect(target.effects.some((e) => e.sourceKey === 'XPHB:Greater Invisibility')).toBe(false);
  });

  it('Jack of All Trades (+2 к проверке) превращает провал в успех', () => {
    const { f, caster, target } = setupDispel();
    // Пассивка барда: модификатор проверки +2 (как кладёт syncFeatureEffects).
    caster.effects.push({
      id: 'joat',
      name: 'Всезнайка',
      duration: { type: 'permanent' },
      modifiers: [{ id: 'joat-mod', target: 'check', mode: 'add', value: 2 }],
    });
    const original = Math.random;
    Math.random = () => 0.4; // d20 = 9: 9 + 3 = 12 < 14, с +2 → 14 = успех
    try {
      executeAutomation(f.ctx, castInput(caster, target, 3));
    } finally {
      Math.random = original;
    }
    expect(target.effects.some((e) => e.sourceKey === 'XPHB:Greater Invisibility')).toBe(false);
  });

  it('цель-зона: Web (2 круг) снимается вместе с концентрацией источника', () => {
    const { f, map, caster, sourceA } = setupDispel();
    map.zones.push({
      id: 'zone-web',
      name: 'Web',
      sourceKey: 'XPHB:Web',
      sourceId: sourceA.id,
      origin: { x: 300, y: 300 },
      area: { shape: 'cube', size: 20 },
      duration: { type: 'concentration' },
      concentration: true,
    });
    executeAutomation(f.ctx, { ...castInput(caster, sourceA, 3), targets: [], dispelZoneId: 'zone-web' });
    expect((map.zones ?? []).some((z) => z.id === 'zone-web')).toBe(false);
    expect(sourceA.effects.some((e) => e.concentration)).toBe(false);
  });

  it('нет снимаемых заклинаний — отказ до списания ячейки', () => {
    const { room, caster } = setupDispel();
    const inert = makeToken('t9', { x: 400, y: 100 });
    room.scene.maps[0]!.tokens.push(inert);
    const invalid = validateSpellCast(room, {
      caster,
      mapId: 'm1',
      spell: findSpell('XPHB:Dispel Magic')!,
      castLevel: 3,
      characterLevel: 5,
      stats,
      targets: [inert],
      author: 'DM',
    });
    expect(invalid).toEqual({ code: 'nothingToDispel' });
  });
});

describe('Harm', () => {
  it('провал спасброска снижает максимум HP на полученный урон; снятие эффекта возвращает', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    target.hpMax = '100';
    target.hpCurrent = 100;
    const original = Math.random;
    Math.random = () => 0; // d20 = 1 → спас провален; d6 = 1 → 14 урона
    try {
      executeAutomation(f.ctx, {
        caster,
        mapId: 'm1',
        def: automationForSpell(findSpell('XPHB:Harm')!, { castLevel: 6 }),
        targets: [target],
        stats,
        author: 'DM',
      });
    } finally {
      Math.random = original;
    }
    expect(target.hpCurrent).toBe(86);
    expect(target.hpMax).toBe('86');
    const penalty = target.effects.find((e) => e.name === 'Harm');
    expect(penalty?.modifiers[0]).toMatchObject({ target: 'maxHp', mode: 'add', value: -14 });

    f.manager.removeEffect(room, target, penalty!.id);
    expect(target.hpMax).toBe('100');
    expect(target.hpCurrent).toBe(86);
  });

  it('успешный спасбросок — половина урона без снижения максимума', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    target.hpMax = '100';
    target.hpCurrent = 100;
    const original = Math.random;
    Math.random = () => 0.99; // d20 = 20 → спас пройден; d6 = 6 → 84, половина 42
    try {
      executeAutomation(f.ctx, {
        caster,
        mapId: 'm1',
        def: automationForSpell(findSpell('XPHB:Harm')!, { castLevel: 6 }),
        targets: [target],
        stats,
        author: 'DM',
      });
    } finally {
      Math.random = original;
    }
    expect(target.hpCurrent).toBe(58);
    expect(target.hpMax).toBe('100');
    expect(target.effects.some((e) => e.name === 'Harm')).toBe(false);
  });
});

describe('Enervation', () => {
  it('повтор действием появляется только при провале спасброска', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    const hasDrain = () => caster.effects.some((e) => e.actions?.some((a) => a.id === 'drain'));

    const original = Math.random;
    Math.random = () => 0.99; // d20 = 20 → успех; d8 = 8 → 2d8 = 16
    try {
      executeAutomation(f.ctx, {
        caster,
        mapId: 'm1',
        def: automationForSpell(findSpell('XGE:Enervation')!, { castLevel: 5 }),
        targets: [target],
        stats,
        author: 'DM',
      });
    } finally {
      Math.random = original;
    }
    expect(target.hpCurrent).toBe(14);
    expect(hasDrain()).toBe(false);

    Math.random = () => 0; // d20 = 1 → провал; d8 = 1 → 4d8 = 4
    try {
      executeAutomation(f.ctx, {
        caster,
        mapId: 'm1',
        def: automationForSpell(findSpell('XGE:Enervation')!, { castLevel: 5 }),
        targets: [target],
        stats,
        author: 'DM',
      });
    } finally {
      Math.random = original;
    }
    expect(target.hpCurrent).toBe(10);
    expect(hasDrain()).toBe(true);
  });
});

describe('концентрация заклинаний с зонами', () => {
  it('новый каст концентрации снимает прежнюю зону и её эффекты', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    // Spirit Guardians бьёт только врагов — иначе аура/урон на нейтрала не сработают.
    caster.faction = 'ally';
    target.faction = 'enemy';

    const sg = findSpell('XPHB:Spirit Guardians')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(sg, { castLevel: 3, characterLevel: 5 }),
      targets: [],
      stats,
      author: 'DM',
    });
    expect(map.zones?.map((z) => z.sourceKey)).toEqual(['XPHB:Spirit Guardians']);
    expect(caster.effects.some((e) => e.concentration && e.sourceKey === 'XPHB:Spirit Guardians')).toBe(true);
    expect(target.effects.some((e) => e.sourceKey === 'XPHB:Spirit Guardians' && !!e.zoneId)).toBe(true);
    expect(caster.effects.some((e) => e.sourceKey === 'XPHB:Spirit Guardians' && !!e.zoneId)).toBe(false);

    const hoh = findSpell('XPHB:Hunger of Hadar')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(hoh, { castLevel: 3, characterLevel: 5 }),
      targets: [target],
      stats,
      author: 'DM',
      origin: { x: target.x, y: target.y },
    });

    expect(map.zones?.map((z) => z.sourceKey)).toEqual(['XPHB:Hunger of Hadar']);
    expect(caster.effects.some((e) => e.sourceKey === 'XPHB:Spirit Guardians')).toBe(false);
    expect(target.effects.some((e) => e.sourceKey === 'XPHB:Spirit Guardians')).toBe(false);
  });

  it('Pass without Trace: аура +10 к Скрытности только союзникам в радиусе', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const ally = map.tokens[1]!;
    caster.faction = 'ally';
    ally.faction = 'ally';
    const enemy = makeToken('t3', { x: 150, y: 150, faction: 'enemy' });
    map.tokens.push(enemy);

    const passTrace = findSpell('XPHB:Pass without Trace')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(passTrace, { castLevel: 2 }),
      targets: [],
      stats,
      author: 'DM',
    });

    expect(map.zones?.map((z) => z.sourceKey)).toEqual(['XPHB:Pass without Trace']);
    expect(ally.effects.some((e) => e.sourceKey === 'XPHB:Pass without Trace' && !!e.zoneId)).toBe(true);
    expect(caster.effects.some((e) => e.sourceKey === 'XPHB:Pass without Trace' && !!e.zoneId)).toBe(true);
    expect(enemy.effects.some((e) => e.sourceKey === 'XPHB:Pass without Trace')).toBe(false);
    expect(checkPartsForToken(room, ally, { ability: 'dex', skill: 'stealth' })).toMatchObject({ flat: 10 });
    expect(checkPartsForToken(room, enemy, { ability: 'dex', skill: 'stealth' }).flat).toBe(0);
  });

  it('Aura of Purity: аура союзникам — сопротивление яду, иммунитет к отравлению, преимущество сейвов', () => {
    const room = makeCombatRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, faction: 'ally' }),
      ],
      { p1: 'lib1' }
    );
    const f = makeConnCtx(room, { dm: true, all: true });
    const [caster, target] = room.scene.maps[0]!.tokens;
    const spell = findSpell('XPHB:Aura of Purity')!;
    executeAutomation(f.ctx, {
      caster: caster!,
      mapId: 'm1',
      def: automationForSpell(spell),
      targets: [],
      stats,
      author: 'DM',
    });

    const aura = target!.effects.find((e) => e.zoneId);
    expect(aura?.conditionImmunities).toEqual(['poisoned']);
    expect(saveRollParts([aura!], 'con', undefined, 'stunned').mode).toBe('a');
    expect(saveRollParts([aura!], 'con', undefined, 'prone').mode).toBeUndefined();
    expect(effectDefenses(target!.effects).some((d) => d.type === 'resistance' && d.damageType === 'poison')).toBe(
      true
    );
    // Иммунитет из ауры: состояние «Отравлен» не накладывается.
    applyEffectTo(f.ctx, room, {
      sourceKey: 'TEST:Poison',
      sourceId: caster!.id,
      mapId: 'm1',
      effectDef: { name: 'Яд', duration: { type: 'permanent' }, to: 'targets', modifiers: [], conditions: ['poisoned'] },
      target: target!,
    });
    expect(target!.conditions.some((c) => c.key === 'poisoned')).toBe(false);
  });

  it('Aura of Life: сопротивление некротике и подъём союзника с HP ≤ 0 до 1 в начале хода', () => {
    const room = makeCombatRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: -5, faction: 'ally' }),
        makeToken('t3', {
          x: 150,
          y: 150,
          hpMax: '30',
          hpCurrent: 0,
          faction: 'ally',
          conditions: [{ key: 'dead', name: 'Мёртв', rounds: null }],
        }),
      ],
      { p1: 'lib1' }
    );
    const f = makeConnCtx(room, { dm: true, all: true });
    const [caster, ally, dead] = room.scene.maps[0]!.tokens;
    const spell = findSpell('XPHB:Aura of Life')!;
    executeAutomation(f.ctx, {
      caster: caster!,
      mapId: 'm1',
      def: automationForSpell(spell),
      targets: [],
      stats,
      author: 'DM',
    });

    expect(effectDefenses(ally!.effects).some((d) => d.type === 'resistance' && d.damageType === 'necrotic')).toBe(
      true
    );
    tickZones(f.ctx, room, 'm1', ally!, 'start');
    expect(ally!.hpCurrent).toBe(1);
    // Мёртвого аура не оживляет.
    tickZones(f.ctx, room, 'm1', dead!, 'start');
    expect(dead!.conditions.some((c) => c.key === 'dead')).toBe(true);
    expect(dead!.hpCurrent).toBe(0);
  });

  it('Beacon of Hope: авто-цели союзников, максимум лечения и death-сейвов', () => {
    const room = makeCombatRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 10, faction: 'ally' }),
        makeToken('t3', { x: 150, y: 150, hpMax: '30', hpCurrent: 10, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    const f = makeConnCtx(room, { dm: true, all: true });
    const [caster, ally, enemy] = room.scene.maps[0]!.tokens;
    const beacon = findSpell('XPHB:Beacon of Hope')!;
    executeAutomation(f.ctx, {
      caster: caster!,
      mapId: 'm1',
      def: automationForSpell(beacon),
      targets: [],
      stats,
      author: 'DM',
    });

    expect(
      caster!.effects.some(
        (e) => triggerOn(e, 'healReceived')?.maximizeHeal && triggerOn(e, 'deathSave')?.rollMode === 'advantage'
      )
    ).toBe(true);
    expect(ally!.effects.some((e) => triggerOn(e, 'healReceived')?.maximizeHeal)).toBe(true);
    expect(enemy!.effects.some((e) => e.sourceKey === 'XPHB:Beacon of Hope')).toBe(false);

    // Максимум лечения: 2d8 при выпавших единицах — 16, а не 2.
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    const healDef: AutomationDef = { key: 'TEST:Heal', name: 'Лечение', resolution: 'auto', heal: { dice: '2d8' } };
    executeAutomation(f.ctx, { caster: caster!, mapId: 'm1', def: healDef, targets: [ally!], stats: null, author: 'DM' });
    rand.mockRestore();

    expect(ally!.hpCurrent).toBe(26);
  });

  it('Spirit Guardians: союзники не попадают под урон и ауру — только враги', () => {
    const room = makeCombatRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, faction: 'ally' }),
        makeToken('t3', { x: 150, y: 150, hpMax: '30', hpCurrent: 30, faction: 'enemy' }),
      ],
      { p1: 'lib1' }
    );
    const f = makeConnCtx(room, { dm: true, all: true });
    const [caster, ally, enemy] = room.scene.maps[0]!.tokens;
    const sg = findSpell('XPHB:Spirit Guardians')!;
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5); // d20 = 11 → спас провален, 3d8 = 15
    executeAutomation(f.ctx, {
      caster: caster!,
      mapId: 'm1',
      def: automationForSpell(sg, { castLevel: 3, characterLevel: 5 }),
      targets: [ally!, enemy!],
      stats,
      author: 'DM',
    });
    rand.mockRestore();

    expect(ally!.hpCurrent).toBe(30);
    expect(enemy!.hpCurrent).toBe(15);
    expect(ally!.effects.some((e) => e.sourceKey === 'XPHB:Spirit Guardians')).toBe(false);
    expect(enemy!.effects.some((e) => e.sourceKey === 'XPHB:Spirit Guardians' && !!e.zoneId)).toBe(true);
  });

  it('Skill Empowerment: экспертиза навыка (ПБ добавляется), у эксперта не дублируется', () => {
    const room = makeCombatRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { libraryItemId: 'lib1', x: 150, y: 100, hpMax: '30', hpCurrent: 30 }),
      ],
      { p1: 'lib1' }
    );
    room.sheets.p1 = normalizeSheet({
      abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 },
      proficiencyBonus: '3',
      skills: { stealth: 1 },
    });
    const f = makeConnCtx(room, { dm: true, all: true });
    const [caster, target] = room.scene.maps[0]!.tokens;
    const spell = findSpell('XGE:Skill Empowerment')!;
    const cast = () =>
      executeAutomation(f.ctx, {
        caster: caster!,
        mapId: 'm1',
        def: automationForSpell(spell, { variant: 'stealth' }),
        targets: [target!],
        stats,
        author: 'DM',
      });

    cast();
    expect(checkPartsForToken(room, target!, { ability: 'dex', skill: 'stealth' }).flat).toBe(3);
    expect(checkPartsForToken(room, target!, { ability: 'dex', skill: 'athletics' }).flat).toBe(0);

    // У цели уже экспертиза — повторный каст бонуса не добавляет.
    room.sheets.p1!.skills.stealth = 2;
    cast();
    expect(checkPartsForToken(room, target!, { ability: 'dex', skill: 'stealth' }).flat).toBe(0);
  });

  it('Circle of Power: преимущество сейвов против магии и полная отмена урона при успехе', () => {
    const room = makeCombatRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100, faction: 'ally' }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, faction: 'ally' }),
      ],
      { p1: 'lib1' }
    );
    const f = makeConnCtx(room, { dm: true, all: true });
    const [caster, ally] = room.scene.maps[0]!.tokens;
    executeAutomation(f.ctx, {
      caster: caster!,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Circle of Power')!),
      targets: [],
      stats,
      author: 'DM',
    });

    expect(saveRollParts(ally!.effects, 'dex', undefined, undefined, true).mode).toBe('a');
    expect(saveRollParts(ally!.effects, 'dex', undefined, undefined, false).mode).toBeUndefined();

    const burst: AutomationDef = {
      key: 'TEST:Burst',
      name: 'Вспышка',
      resolution: 'save',
      save: { ability: 'dex', half: true },
      damage: { dice: '2d6', types: ['fire'] },
    };
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.95); // d20 = 20, 2d6 = 12
    executeAutomation(f.ctx, { caster: caster!, mapId: 'm1', def: burst, targets: [ally!], stats, author: 'DM' });
    // Успех с Circle of Power — урона нет вовсе (иначе была бы половина).
    expect(ally!.hpCurrent).toBe(30);

    ally!.effects = ally!.effects.filter((e) => e.sourceKey !== 'XPHB:Circle of Power');
    executeAutomation(f.ctx, { caster: caster!, mapId: 'm1', def: burst, targets: [ally!], stats, author: 'DM' });
    rand.mockRestore();
    expect(ally!.hpCurrent).toBe(24);
  });

  it('Far Step: телепорт при касте и выданное бонусное действие', () => {
    const { room, f } = setup();
    const caster = room.scene.maps[0]!.tokens[0]!;
    const far = findSpell('XGE:Far Step')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(far),
      targets: [],
      stats,
      author: 'DM',
      origin: { x: caster.x + 100, y: caster.y },
    });

    // Телепорт выравнивает токен по центру клетки (200 → 225).
    expect(caster.x).toBe(225);
    const effect = caster.effects.find((e) => e.sourceKey === 'XGE:Far Step' && !!e.actions?.length);
    expect(effect?.actions?.[0]?.cost).toBe('bonus');
    expect(effect?.actions?.[0]?.def?.utility).toEqual({ kind: 'teleport', amount: 60 });
  });

  it('Dimension Door: пассажир в 5 фт прибывает рядом с точкой кастера', () => {
    const { room, f } = setup();
    const [caster, passenger] = room.scene.maps[0]!.tokens;
    executeAutomation(f.ctx, {
      caster: caster!,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Dimension Door')!),
      targets: [],
      stats,
      author: 'DM',
      origin: { x: 600, y: 100 },
      passengerId: passenger!.id,
    });
    // Телепорт выравнивает по центру клетки (600 → 625), пассажир — в 5 фт.
    expect(caster!.x).toBe(625);
    expect(caster!.y).toBe(125);
    expect(passenger!.x).not.toBe(150);
    expect(gridDistanceFeet(caster!, passenger!, 50)).toBe(5);
  });

  it('Dimension Door: точку за стеной телепорт разрешает (ignoreSight)', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const [caster] = map.tokens;
    map.walls = [{ id: 'w1', x1: 300, y1: -100, x2: 300, y2: 300, kind: 'wall' }];
    executeAutomation(f.ctx, {
      caster: caster!,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Dimension Door')!),
      targets: [],
      stats,
      author: 'DM',
      origin: { x: 600, y: 100 },
    });
    expect(caster!.x).toBe(625);
  });

  it('Dimension Door: занятая точка — телепорт не состоялся, 4к6 силовым кастеру и пассажиру', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const [caster, passenger] = map.tokens;
    delete room.controllers['p1'];
    caster!.hpMax = '40';
    caster!.hpCurrent = 40;
    passenger!.hpMax = '30';
    passenger!.hpCurrent = 30;
    const blocker = makeToken('t3', { x: 600, y: 100, hpMax: '30', hpCurrent: 30 });
    map.tokens.push(blocker);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05); // 4к6 = 4
    executeAutomation(f.ctx, {
      caster: caster!,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Dimension Door')!),
      targets: [],
      stats,
      author: 'DM',
      origin: { x: 600, y: 100 },
      passengerId: passenger!.id,
    });
    rand.mockRestore();
    // Никто не переместился, оба получили 4 силового урона.
    expect(caster!.x).toBe(100);
    expect(passenger!.x).toBe(150);
    expect(caster!.hpCurrent).toBe(36);
    expect(passenger!.hpCurrent).toBe(26);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'automation.teleportFailed')).toBe(true);
  });

  it('Thunder Step: пассажир летит с кастером, гром бьёт у покинутой точки', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const [caster, passenger] = map.tokens;
    const bystander = makeToken('t3', { x: 150, y: 150, hpMax: '30', hpCurrent: 30 });
    map.tokens.push(bystander);
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05); // d20 = 2 (провал), кости = 1
    try {
      executeAutomation(f.ctx, {
        caster: caster!,
        mapId: 'm1',
        def: automationForSpell(findSpell('XGE:Thunder Step')!, { castLevel: 3 }),
        targets: [],
        stats,
        author: 'DM',
        origin: { x: 400, y: 100 },
        passengerId: passenger!.id,
      });
    } finally {
      rand.mockRestore();
    }
    expect(caster!.x).toBe(425);
    expect(gridDistanceFeet(caster!, passenger!, 50)).toBe(5);
    // Свидетель в 5 фт от покинутой точки провалил спас: 3к10 = 3.
    expect(bystander.hpCurrent).toBe(27);
  });

  it('Телепорт с пассажиром: валидация дистанции и размера (Thunder Step)', () => {
    const { room } = setup();
    const map = room.scene.maps[0]!;
    const [caster, passenger] = map.tokens;
    const far = makeToken('t3', { x: 400, y: 100, hpMax: '30', hpCurrent: 30 });
    map.tokens.push(far);
    const input = (passengerId: string) => ({
      caster: caster!,
      mapId: 'm1',
      spell: findSpell('XGE:Thunder Step')!,
      castLevel: 3,
      characterLevel: 5,
      stats,
      targets: [],
      origin: { x: 200, y: 100 },
      passengerId,
      author: 'DM',
    });
    expect(validateSpellCast(room, input(far.id))).toMatchObject({ code: 'outOfRange' });
    const big = { ...passenger!, id: 'big', w: 100, h: 100, x: 150, y: 100 };
    map.tokens.push(big);
    expect(validateSpellCast(room, input('big'))).toMatchObject({ code: 'passengerTooLarge' });
    expect(validateSpellCast(room, input(passenger!.id))).toBeUndefined();
  });

  it('Protection from Evil and Good: charmed от фиенда не проходит, от гуманоида — проходит', () => {
    const abilities = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
    const room = makeCombatRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100, statblock: { abilities, creatureType: 'fiend' } }),
        makeToken('t3', { x: 150, y: 150, statblock: { abilities, creatureType: 'humanoid' } }),
      ],
      { p1: 'lib1' }
    );
    const f = makeConnCtx(room, { dm: true, all: true });
    const [caster, fiend, humanoid] = room.scene.maps[0]!.tokens;
    const charm = (sourceId: string, key: string) => ({
      sourceKey: key,
      sourceId,
      mapId: 'm1',
      effectDef: { name: 'Charm', duration: { type: 'permanent' } as const, to: 'targets' as const, modifiers: [], conditions: ['charmed' as const] },
      target: caster!,
    });

    applyEffectTo(f.ctx, room, {
      sourceKey: 'XPHB:Protection from Evil and Good',
      sourceId: caster!.id,
      mapId: 'm1',
      effectDef: {
        name: 'Protection from Evil and Good',
        duration: { type: 'concentration' },
        concentration: true,
        to: 'targets',
        modifiers: [],
        conditionImmunitiesFrom: { conditions: ['charmed', 'frightened'], types: ['fiend', 'undead'] },
      },
      target: caster!,
    });

    applyEffectTo(f.ctx, room, charm(fiend!.id, 'TEST:CharmFiend'));
    expect(caster!.conditions.some((c) => c.key === 'charmed')).toBe(false);
    applyEffectTo(f.ctx, room, charm(humanoid!.id, 'TEST:CharmHumanoid'));
    expect(caster!.conditions.some((c) => c.key === 'charmed')).toBe(true);
  });

  it('Sanctuary: провал спасa Мдр блокирует атаку, успех — нет', () => {
    const room = makeCombatRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30, statblock: { abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } } }),
      ],
      { p1: 'lib1' }
    );
    const f = makeConnCtx(room, { dm: true, all: true });
    const [attacker, warded] = room.scene.maps[0]!.tokens;
    warded!.effects.push({
      id: 'sanc1',
      name: 'Sanctuary',
      sourceKey: 'XPHB:Sanctuary',
      sourceId: 't3',
      duration: { type: 'permanent' },
      modifiers: [],
      triggers: [{ on: 'targetedByAttack', save: { ability: 'wis', dc: 14 } }],
    });

    const fail = vi.spyOn(Math, 'random').mockReturnValue(0); // d20 = 1 → провал
    expect(gateAttackOnTarget(f.ctx, room, attacker!, warded!)).toBe(true);
    fail.mockRestore();
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'automation.sanctuary')).toBe(true);

    const success = vi.spyOn(Math, 'random').mockReturnValue(0.95); // d20 = 20 → успех
    expect(gateAttackOnTarget(f.ctx, room, attacker!, warded!)).toBe(false);
    success.mockRestore();
  });

  it('Command: нежить получает каст впустую, остальные — приказ', () => {
    const abilities = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
    const room = makeCombatRoom(
      [
        makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
        makeToken('t2', { x: 150, y: 100, statblock: { abilities, creatureType: 'humanoid' } }),
        makeToken('t3', { x: 150, y: 150, statblock: { abilities, creatureType: 'undead' } }),
      ],
      { p1: 'lib1' }
    );
    const f = makeConnCtx(room, { dm: true, all: true });
    const [caster, humanoid, undead] = room.scene.maps[0]!.tokens;
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5); // d20 = 11 → спас провален
    executeAutomation(f.ctx, {
      caster: caster!,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Command')!, { variant: 'halt' }),
      targets: [humanoid!, undead!],
      stats,
      author: 'DM',
    });
    rand.mockRestore();

    expect(undead!.effects.some((e) => e.sourceKey === 'XPHB:Command')).toBe(false);
    const order = humanoid!.effects.find((e) => e.sourceKey === 'XPHB:Command');
    expect(order?.restrictions?.noActions).toBe(true);
    expect(order?.variant).toBe('halt');
  });

  it('Enhance Ability: выбранная характеристика — преимущество проверок цели', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;

    const enhance = findSpell('XPHB:Enhance Ability')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(enhance, { castLevel: 2, variant: 'dex' }),
      targets: [target],
      stats,
      author: 'DM',
    });

    expect(target.effects.some((e) => e.sourceKey === 'XPHB:Enhance Ability')).toBe(true);
    expect(checkPartsForToken(room, target, { ability: 'dex' }).mode).toBe('a');
    expect(checkPartsForToken(room, target, { ability: 'str' }).mode).toBeUndefined();
  });

  it('Protection from Poison: снимает «Отравлен» и вешает эффект', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    target.conditions.push({ key: 'poisoned', name: 'Отравлен', rounds: null });

    const pp = findSpell('XPHB:Protection from Poison')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(pp, { castLevel: 2 }),
      targets: [target],
      stats,
      author: 'DM',
    });

    expect(target.conditions.some((c) => c.key === 'poisoned')).toBe(false);
    expect(target.effects.some((e) => e.sourceKey === 'XPHB:Protection from Poison')).toBe(true);
  });

  it('Invisibility: цель получает условие invisible и эффект с обрывом', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;

    const inv = findSpell('XPHB:Invisibility')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(inv, { castLevel: 2 }),
      targets: [target],
      stats,
      author: 'DM',
    });

    expect(target.conditions.some((c) => c.key === 'invisible')).toBe(true);
    const effect = target.effects.find((e) => e.sourceKey === 'XPHB:Invisibility');
    expect(effect ? (effect.triggers ?? []).filter((t) => t.endEffect).map((t) => t.on) : undefined).toEqual([
      'ownAttackRoll',
      'ownSpellCast',
    ]);
    expect(effect?.concentration).toBe(true);
  });

  it('Primordial Ward: реакция на урон даёт иммунитет и возвращает спровоцировавший урон', () => {
    const room = makeCombatRoom([
      makeToken('m1', { name: 'Маг', hpMax: '40', hpCurrent: 20 }),
      makeToken('e1', { name: 'Гоблин', faction: 'enemy' }),
    ]);
    const f = makeConnCtx(room, { dm: true, all: true });
    const map = room.scene.maps[0]!;
    const target = map.tokens[0]!;
    const source = map.tokens[1]!;
    map.combat.entries.push(
      { id: 'e1', tokenId: 'm1', name: 'Маг', imageUrl: '', initiative: 20, bonus: '' },
      { id: 'e2', tokenId: 'e1', name: 'Гоблин', imageUrl: '', initiative: 10, bonus: '' }
    );
    const ward = findSpell('XGE:Primordial Ward')!;
    applyEffectTo(f.ctx, room, {
      sourceKey: ward.key,
      sourceId: target.id,
      mapId: 'm1',
      effectDef: automationForSpell(ward, { castLevel: 6 }).effects![0]!,
      target,
    });
    expect(triggerOn(target.effects[0]!, 'damaged')?.reaction).toEqual({
      kind: 'ward',
      types: ['acid', 'cold', 'fire', 'lightning', 'thunder'],
    });

    // Уже получил 5 урона огнём (сопротивление = половина от 10) — реакция догоняет.
    offerDamageReactions(f.ctx, room, 'm1', target, source, { amount: 5, damageType: 'fire' });
    const offer = pendingOffers(room.code)[0]!;
    const wardOpt = offer.options.find((o) => o.id.startsWith('ward:'))!;
    expect(wardOpt.kind).toBe('effect');
    f.invoke('reaction:respond', { id: offer.id, optionId: wardOpt.id });

    expect(target.hpCurrent).toBe(25); // спровоцировавший урон возвращён
    const effect = target.effects[0]!;
    expect(effect.concentration).toBe(true);
    expect(effect.duration).toEqual({ type: 'endOfTurn', of: 'target' });
    expect(effect.modifiers).toEqual([
      { id: expect.any(String), target: 'damage', mode: 'immunity', value: 0, filter: { damageType: 'fire' } },
    ]);
    expect(room.chat.some((m) => m.kind === 'text' && m.system?.code === 'spells.wardImmunity')).toBe(true);
    expect(pendingOffers(room.code)).toHaveLength(0);
  });

  it('Fount of Moonlight: реакция на урон ослепляет нанёсшего (CON-спас)', () => {
    const room = makeCombatRoom([
      makeToken('t1', { name: 'Маг', hpMax: '40', hpCurrent: 20 }),
      makeToken('t2', { name: 'Гоблин', faction: 'enemy', x: 150, y: 100 }),
    ]);
    const f = makeConnCtx(room, { dm: true, all: true });
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const source = map.tokens[1]!;

    const fount = findSpell('XPHB:Fount of Moonlight')!;
    applyEffectTo(f.ctx, room, {
      sourceKey: fount.key,
      sourceId: caster.id,
      mapId: 'm1',
      effectDef: automationForSpell(fount).effects![0]!,
      target: caster,
    });
    expect(triggerOn(caster.effects[0]!, 'damaged')?.reaction).toEqual({
      kind: 'saveCondition',
      ability: 'con',
      feet: 60,
      condition: 'blinded',
    });
    expect(caster.effects[0]?.light).toEqual({ bright: 20, dim: 20 });
    expect(effectDefenses(caster.effects).some((d) => d.type === 'resistance' && d.damageType === 'radiant')).toBe(true);

    offerDamageReactions(f.ctx, room, 'm1', caster, source, { amount: 5, damageType: 'slashing' });
    const offer = pendingOffers(room.code)[0]!;
    const opt = offer.options.find((o) => o.id.startsWith('fount:'))!;
    expect(opt.kind).toBe('effect');
    expect(opt.spellKey).toBe('XPHB:Fount of Moonlight');

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0); // CON-спас 1 — провал
    f.invoke('reaction:respond', { id: offer.id, optionId: opt.id });
    rand.mockRestore();

    expect(source.conditions.some((c) => c.key === 'blinded')).toBe(true);
    const blind = source.effects.find((e) => e.conditions?.includes('blinded'))!;
    expect(blind.duration).toEqual({ type: 'endOfTurn', of: 'source' });
    expect(blind.sourceId).toBe(caster.id);
    expect(room.chat.some((m) => m.kind === 'roll' && m.rollKind === 'save')).toBe(true);
    expect(pendingOffers(room.code)).toHaveLength(0);
  });

  it('Fount of Moonlight: реакция не предлагается за пределами 60 фт', () => {
    const room = makeCombatRoom([
      makeToken('t1', { name: 'Маг', hpMax: '40', hpCurrent: 20 }),
      makeToken('t2', { name: 'Гоблин', faction: 'enemy', x: 800, y: 100 }),
    ]);
    const f = makeConnCtx(room, { dm: true, all: true });
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const source = map.tokens[1]!;

    const fount = findSpell('XPHB:Fount of Moonlight')!;
    applyEffectTo(f.ctx, room, {
      sourceKey: fount.key,
      sourceId: caster.id,
      mapId: 'm1',
      effectDef: automationForSpell(fount).effects![0]!,
      target: caster,
    });

    offerDamageReactions(f.ctx, room, 'm1', caster, source, { amount: 5, damageType: 'slashing' });
    expect(pendingOffers(room.code)).toHaveLength(0);
  });

  it('Fount of Moonlight: +2d6 излучением ближним заклинательным атакам, но не дальним', () => {
    const damageDelta = (spellKey: string, withFount: boolean): number => {
      const room = makeCombatRoom(
        [
          makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
          makeToken('t2', { x: 150, y: 100, hpMax: '100', hpCurrent: 100 }),
        ],
        { p1: 'lib1' }
      );
      const f = makeConnCtx(room, { dm: true, all: true });
      const [caster, target] = room.scene.maps[0]!.tokens;
      if (withFount) {
        const fount = findSpell('XPHB:Fount of Moonlight')!;
        applyEffectTo(f.ctx, room, {
          sourceKey: fount.key,
          sourceId: caster!.id,
          mapId: 'm1',
          effectDef: automationForSpell(fount).effects![0]!,
          target: caster!,
        });
      }
      const spell = findSpell(spellKey)!;
      const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5);
      executeAutomation(f.ctx, {
        caster: caster!,
        mapId: 'm1',
        def: automationForSpell(spell, { castLevel: spell.level, characterLevel: 1 }),
        targets: [target!],
        stats,
        author: 'DM',
      });
      rand.mockRestore();
      return 100 - target!.hpCurrent;
    };

    // Shocking Grasp — ближняя заклинательная атака: разница ровно 2d6 (при 0.5 — 8).
    expect(damageDelta('XPHB:Shocking Grasp', true) - damageDelta('XPHB:Shocking Grasp', false)).toBe(8);
    // Eldritch Blast — дальняя: добавки нет.
    expect(damageDelta('XPHB:Eldritch Blast', true) - damageDelta('XPHB:Eldritch Blast', false)).toBe(0);
  });

  it('removeBrokenEffects: снимает эффект с breakOn и его состояние, не трогая прочие', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const token = map.tokens[1]!;
    token.effects = [
      { id: 'keep', name: 'Mage Armor', duration: { type: 'permanent' }, modifiers: [] },
    ];

    const inv = findSpell('XPHB:Invisibility')!;
    applyEffectTo(f.ctx, room, {
      sourceKey: 'XPHB:Invisibility',
      sourceId: map.tokens[0]!.id,
      mapId: 'm1',
      effectDef: automationForSpell(inv, { castLevel: 2 }).effects![0]!,
      target: token,
    });
    expect(token.conditions.some((c) => c.key === 'invisible')).toBe(true);

    const removed = removeBrokenEffects(f.ctx, room, 'm1', token, 'ownAttackRoll');
    expect(removed).toHaveLength(1);
    expect(token.conditions.some((c) => c.key === 'invisible')).toBe(false);
    expect(token.effects.map((e) => e.id)).toContain('keep');
    // Повторное событие — снимать больше нечего.
    expect(removeBrokenEffects(f.ctx, room, 'm1', token, 'ownAttackRoll')).toEqual([]);
  });

  it('removeBrokenEffects: последняя цель гасит концентрацию кастера и рассылает его токен', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    // Якорь концентрации кастера (в игре его ставит executeAutomation).
    f.manager.applyEffect(room, caster, {
      id: 'anchor1',
      name: 'Invisibility',
      concentration: true,
      anchor: true,
      sourceId: caster.id,
      sourceKey: 'XPHB:Invisibility',
      duration: { type: 'concentration' },
      modifiers: [],
    });

    const inv = findSpell('XPHB:Invisibility')!;
    applyEffectTo(f.ctx, room, {
      sourceKey: 'XPHB:Invisibility',
      sourceId: caster.id,
      mapId: 'm1',
      effectDef: automationForSpell(inv, { castLevel: 2 }).effects![0]!,
      target,
    });
    f.emitted.length = 0;

    const removed = removeBrokenEffects(f.ctx, room, 'm1', target, 'ownAttackRoll');
    expect(removed).toHaveLength(1);
    // Целей у каста не осталось — якорь снят, в рассылке оба токена (кастер и цель).
    expect(caster.effects.some((e) => e.concentration)).toBe(false);
    const updated = f.emitted
      .filter((e) => e.event === 'token:update')
      .map((e) => (e.payload as { token: { id: string } }).token.id);
    expect(updated).toEqual([caster.id, target.id]);
  });

  it('Scatter: союзник без сейва, враг с WIS-спасом, точки — в 120 фт от кастера', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const enemy = map.tokens[1]!;
    const ally = makeToken('t3', { x: 150, y: 150 });
    map.tokens.push(ally);
    caster.faction = 'ally';
    ally.faction = 'ally';
    enemy.faction = 'enemy';
    enemy.x = 150;
    enemy.y = 100;

    const def = automationForSpell(findSpell('XGE:Scatter')!);
    const enemyFrom = { x: enemy.x, y: enemy.y };
    const allyFrom = { x: ally.x, y: ally.y };

    const spy = vi.spyOn(Math, 'random').mockReturnValue(0); // враг проваливает сейв
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def,
      targets: [],
      stats,
      author: 'DM',
      placements: [
        { targetId: enemy.id, x: 300, y: 300 },
        { targetId: ally.id, x: 350, y: 300 },
      ],
    });
    spy.mockRestore();

    expect(enemy.x).not.toBe(enemyFrom.x);
    expect(ally.x).not.toBe(allyFrom.x);
    const saves = room.chat.filter(
      (m): m is Extract<ChatMessage, { kind: 'roll' }> => m.kind === 'roll' && m.rollKind === 'save'
    );
    expect(saves.some((m) => m.labelParams?.subject?.includes(enemy.name))).toBe(true);
    expect(saves.some((m) => m.labelParams?.subject?.includes(ally.name))).toBe(false);
  });

  it('Scatter: успешный сейв врага — остаётся на месте', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const enemy = map.tokens[1]!;
    caster.faction = 'ally';
    enemy.faction = 'enemy';
    enemy.x = 150;
    enemy.y = 100;

    const def = automationForSpell(findSpell('XGE:Scatter')!);
    const from = { x: enemy.x, y: enemy.y };
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.999);
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def,
      targets: [],
      stats,
      author: 'DM',
      placements: [{ targetId: enemy.id, x: 300, y: 300 }],
    });
    spy.mockRestore();

    expect(enemy.x).toBe(from.x);
    expect(enemy.y).toBe(from.y);
    const saves = room.chat.filter(
      (m): m is Extract<ChatMessage, { kind: 'roll' }> => m.kind === 'roll' && m.rollKind === 'save'
    );
    expect(saves.some((m) => m.labelParams?.saveOutcome === 'success')).toBe(true);
  });

  it('новая концентрация снимает прежнюю и с другого токена того же персонажа', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const twin = makeToken('t3', { libraryItemId: 'lib1', x: 400, y: 400 });
    map.tokens.push(twin);

    const sg = findSpell('XPHB:Spirit Guardians')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(sg, { castLevel: 3, characterLevel: 5 }),
      targets: [],
      stats,
      author: 'DM',
    });
    expect(map.zones?.map((z) => z.sourceKey)).toEqual(['XPHB:Spirit Guardians']);

    const hoh = findSpell('XPHB:Hunger of Hadar')!;
    executeAutomation(f.ctx, {
      caster: twin,
      mapId: 'm1',
      def: automationForSpell(hoh, { castLevel: 3, characterLevel: 5 }),
      targets: [],
      stats,
      author: 'DM',
      origin: { x: twin.x, y: twin.y },
    });

    expect(map.zones?.map((z) => z.sourceKey)).toEqual(['XPHB:Hunger of Hadar']);
    expect(caster.effects.some((e) => e.sourceKey === 'XPHB:Spirit Guardians')).toBe(false);
  });

  it('Haste на себе в свой ход сразу даёт доп. действие', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const turn = map.combat.turns.e1!;
    expect(turn.extraActions).toBe(0);

    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Haste')!, { castLevel: 3 }),
      targets: [caster],
      stats,
      author: 'DM',
      manual: { castLevel: 3 },
    });
    expect(caster.effects.some((e) => e.sourceKey === 'XPHB:Haste')).toBe(true);
    expect(turn.extraActions).toBe(1);

    f.ctx.manager.clearConcentration(room, caster.id);
    expect(turn.extraActions).toBe(0);
  });

  it('два одинаковых монстра из библиотеки не снимают концентрацию друг другу', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const first = map.tokens[0]!;
    first.libraryItemId = 'mon1';
    const second = makeToken('t3', { libraryItemId: 'mon1', x: 200, y: 100 });
    map.tokens.push(second);
    delete room.controllers['p1']; // монстры из библиотеки — без контролёра-игрока
    const def = automationForSpell(findSpell('XPHB:Haste')!, { castLevel: 3 });

    executeAutomation(f.ctx, { caster: first, mapId: 'm1', def, targets: [first], stats, author: 'DM' });
    executeAutomation(f.ctx, { caster: second, mapId: 'm1', def, targets: [second], stats, author: 'DM' });

    expect(first.effects.some((e) => e.sourceKey === 'XPHB:Haste')).toBe(true);
    expect(second.effects.some((e) => e.sourceKey === 'XPHB:Haste')).toBe(true);
  });
});

describe('AoE-урон в чат', () => {
  afterEach(() => vi.restoreAllMocks());

  it('один бросок урона на весь каст, без дублей по целям', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const t2 = map.tokens[1]!;
    const t3 = makeToken('t3', { x: 200, y: 100, hpMax: '30', hpCurrent: 30 });
    map.tokens.push(t3);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);

    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Fireball')!, { castLevel: 3, characterLevel: 5 }),
      targets: [t2, t3],
      stats,
      author: 'DM',
      origin: { x: 175, y: 100 },
    });

    const damageMsgs = room.chat.filter((m) => m.kind === 'roll' && m.rollKind === 'damage');
    expect(damageMsgs).toHaveLength(1);
  });
});

describe('составной урон (D)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('Flame Strike: защиты применяются к каждой части броска', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    target.damageDefenses = [{ id: 'd1', type: 'resistance', damageType: 'fire' }];
    vi.spyOn(Math, 'random').mockReturnValue(0); // спас провален, все кости — 1

    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Flame Strike')!, { castLevel: 5, characterLevel: 5 }),
      targets: [target],
      stats,
      author: 'DM',
    });

    // 5d6 огнём + 5d6 излучением: сопротивление огню → floor(5/2)=2 + 5 = 7.
    expect(target.hpCurrent).toBe(23);
  });

  it('Destructive Wave: тип второй части из варианта и ничком при провале', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    vi.spyOn(Math, 'random').mockReturnValue(0); // спас провален, все кости — 1

    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Destructive Wave')!, { variant: 'necrotic' }),
      targets: [target],
      stats,
      author: 'DM',
    });

    // 5d6 звуком + 5d6 некротикой = 10; провал — ещё и сбит с ног.
    expect(target.hpCurrent).toBe(20);
    expect(target.conditions.map((c) => c.key)).toContain('prone');
  });
});

describe('Ice Knife (D)', () => {
  afterEach(() => vi.restoreAllMocks());

  const cast = (f: ReturnType<typeof setup>['f'], room: ReturnType<typeof setup>['room'], random: number) => {
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    const neighbor = makeToken('t3', { x: 150, y: 150, hpMax: '30', hpCurrent: 30 });
    map.tokens.push(neighbor);
    vi.spyOn(Math, 'random').mockReturnValue(random);
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Ice Knife')!, { castLevel: 1, characterLevel: 1 }),
      targets: [target],
      stats,
      author: 'DM',
    });
    return { target, neighbor };
  };

  it('попадание: 1к10 колющим + взрыв 2к6 холодом по цели и соседу в 5 фт', () => {
    const { room, f } = setup();
    const { target, neighbor } = cast(f, room, 0.5); // d20 → 16 (попал), кости → 6 и 8
    expect(target.hpCurrent).toBe(16);
    expect(neighbor.hpCurrent).toBe(22);
  });

  it('промах: осколок всё равно взрывается', () => {
    const { room, f } = setup();
    const { target, neighbor } = cast(f, room, 0); // d20 → 6 (промах), кости → 1
    expect(target.hpCurrent).toBe(28);
    expect(neighbor.hpCurrent).toBe(28);
  });
});

describe('Conjure Cannonball (HB)', () => {
  afterEach(() => vi.restoreAllMocks());

  const cast = (rolls: number | number[], resistance = false, neighborSaves = false) => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    target.hpMax = '100';
    target.hpCurrent = 100;
    if (resistance) target.damageDefenses = [{ id: 'd1', type: 'resistance', damageType: 'bludgeoning' }];
    const neighbor = makeToken('t3', {
      x: 150,
      y: 150,
      hpMax: '100',
      hpCurrent: 100,
      ...(neighborSaves
        ? { statblock: { abilities: { str: 10, dex: 20, con: 10, int: 10, wis: 10, cha: 10 } } }
        : {}),
    });
    map.tokens.push(neighbor);
    if (Array.isArray(rolls)) {
      const seq = [...rolls];
      vi.spyOn(Math, 'random').mockImplementation(() => seq.shift() ?? 0.5);
    } else {
      vi.spyOn(Math, 'random').mockReturnValue(rolls);
    }
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(findSpell('HB:Conjure Cannonball')!, { castLevel: 3, characterLevel: 5 }),
      targets: [target],
      stats,
      author: 'DM',
    });
    return { target, neighbor };
  };

  it('попадание: цель 5к10, сосед — половина при провале DEX-спаса', () => {
    const { target, neighbor } = cast(0.5); // d20 11+5 — попадание; 5к10 = 30; спас 11 — провал
    expect(target.hpCurrent).toBe(70);
    expect(neighbor.hpCurrent).toBe(85);
  });

  it('успешный спас соседа — урона нет', () => {
    const { target, neighbor } = cast(0.5, false, true); // спас DEX +5 — успех
    expect(target.hpCurrent).toBe(70);
    expect(neighbor.hpCurrent).toBe(100);
  });

  it('промах — взрыва нет', () => {
    const { target, neighbor } = cast(0); // d20 1+5 — промах
    expect(target.hpCurrent).toBe(100);
    expect(neighbor.hpCurrent).toBe(100);
  });

  it('вспышка — половина чистого броска, защиты цели не влияют', () => {
    const { target, neighbor } = cast(0.5, true); // сопротивление цели: цель 15, сосед 15 (от броска 30)
    expect(target.hpCurrent).toBe(85);
    expect(neighbor.hpCurrent).toBe(85);
  });
});

describe('Burst в ветке спасброска (D)', () => {
  afterEach(() => vi.restoreAllMocks());

  const def: AutomationDef = {
    key: 'TEST:SaveBurst',
    name: 'Сейв со вспышкой',
    resolution: 'save',
    save: { ability: 'dex', half: false },
    damage: { dice: '1d6', types: ['fire'] },
    burst: { rangeFeet: 5, dice: '2d6', damageType: 'lightning', save: { ability: 'dex', half: false } },
  };

  const setupPair = () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    caster.x = 1000; // вне радиуса вспышек
    caster.y = 1000;
    const neighbor = makeToken('t3', { x: 200, y: 100, hpMax: '30', hpCurrent: 30 });
    map.tokens.push(neighbor);
    return { room, f, caster, target: map.tokens[1]!, neighbor };
  };

  it('вспышка вокруг каждой цели; сама цель в свою вспышку не входит', () => {
    const { f, caster, target, neighbor } = setupPair();
    vi.spyOn(Math, 'random').mockReturnValue(0); // все сейвы провалены, все кости — 1
    executeAutomation(f.ctx, { caster, mapId: 'm1', def, targets: [target, neighbor], stats, author: 'DM' });
    // Каждая цель: 1 основного урона + 2 от вспышки соседа (своя вспышка центр не бьёт).
    expect(target.hpCurrent).toBe(27);
    expect(neighbor.hpCurrent).toBe(27);
  });

  it('вспышка срабатывает, даже если центральная цель прошла спас', () => {
    const { f, caster, target, neighbor } = setupPair();
    vi.spyOn(Math, 'random')
      .mockReturnValueOnce(0) // основной урон 1d6 = 1
      .mockReturnValueOnce(0.99) // спас цели — успех
      .mockReturnValueOnce(0) // спас соседа — провал
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0) // вспышка у цели: 2d6 = 2
      .mockReturnValueOnce(0) // спас соседа по вспышке — провал
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0) // вспышка у соседа: 2d6 = 2
      .mockReturnValueOnce(0.99); // спас цели по вспышке — успех, урона нет
    executeAutomation(f.ctx, { caster, mapId: 'm1', def, targets: [target, neighbor], stats, author: 'DM' });
    // Цель: основной спас — 0, своя вспышка центр не бьёт, соседскую отбила спасом.
    expect(target.hpCurrent).toBe(30);
    // Сосед: 1 основной (провал) + 2 вспышка от цели.
    expect(neighbor.hpCurrent).toBe(27);
  });
});

describe('Vitriolic Sphere (D)', () => {
  afterEach(() => vi.restoreAllMocks());

  const cast = (f: ReturnType<typeof setup>['f'], room: ReturnType<typeof setup>['room'], random: number) => {
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    vi.spyOn(Math, 'random').mockReturnValue(random);
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Vitriolic Sphere')!, { castLevel: 4, characterLevel: 5 }),
      targets: [target],
      stats,
      author: 'DM',
    });
    return target;
  };

  it('провал: 10к4 кислотой сразу и 5к4 в конце хода (эффект гаснет)', () => {
    const { room, f } = setup();
    const target = cast(f, room, 0); // спас провален, все кости — 1
    expect(target.hpCurrent).toBe(20); // 10к4 = 10
    expect(target.effects.some((e) => hasTrigger(e, 'endOfTurn'))).toBe(true);

    tickEndTurnEffectTriggers(f.ctx, room, 'm1', target); // 5к4 = 5
    expect(target.hpCurrent).toBe(15);
    expect(target.effects.some((e) => hasTrigger(e, 'endOfTurn'))).toBe(false);
  });

  it('успех: половина первичного урона, отложенного эффекта нет', () => {
    const { room, f } = setup();
    const target = cast(f, room, 0.99); // спас успешен, кости — максимум
    expect(target.hpCurrent).toBe(10); // 10к4 = 40, половина 20
    expect(target.effects.some((e) => hasTrigger(e, 'endOfTurn'))).toBe(false);
  });
});

describe('временные хиты (E)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('False Life: 2к4+4 врем. хитов, апкаст +5 за круг (не складываются)', () => {
    const { room, f } = setup();
    const caster = room.scene.maps[0]!.tokens[0]!;
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // 2к4 = 6
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:False Life')!, { castLevel: 1, characterLevel: 1 }),
      targets: [caster],
      stats,
      author: 'DM',
    });
    expect(caster.hpTemp).toBe(10);

    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:False Life')!, { castLevel: 3, characterLevel: 1 }),
      targets: [caster],
      stats,
      author: 'DM',
    });
    expect(caster.hpTemp).toBe(20); // 6 + 4 + 10, большее значение
  });

  it('Negative Energy Flood: живой получает урон, нежить — половину броска врем. хитами', () => {
    const { room, f } = setup();
    const caster = room.scene.maps[0]!.tokens[0]!;
    const living = room.scene.maps[0]!.tokens[1]!;
    const undead = makeToken('t3', {
      x: 200,
      y: 100,
      hpMax: '30',
      hpCurrent: 30,
      statblock: { creatureType: 'undead', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } },
    });
    room.scene.maps[0]!.tokens.push(undead);
    vi.spyOn(Math, 'random').mockReturnValue(0); // спас провален, 5d12 = 5
    const def = automationForSpell(findSpell('XGE:Negative Energy Flood')!, { castLevel: 5, characterLevel: 5 });

    executeAutomation(f.ctx, { caster, mapId: 'm1', def, targets: [living], stats, author: 'DM' });
    executeAutomation(f.ctx, { caster, mapId: 'm1', def, targets: [undead], stats, author: 'DM' });

    expect(living.hpCurrent).toBe(25);
    expect(living.hpTemp).toBe(0);
    expect(undead.hpCurrent).toBe(30);
    expect(undead.hpTemp).toBe(2); // floor(5/2)
    expect(room.scene.maps[0]!.tokens.some((t) => t.name === 'Zombie')).toBe(false);
  });

  it('Negative Energy Flood: убитый поднимается зомби (враждебный NPC)', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    target.hpMax = '30';
    target.hpCurrent = 3;
    vi.spyOn(Math, 'random').mockReturnValue(0); // 5d12 = 5 → цель умирает
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(findSpell('XGE:Negative Energy Flood')!, { castLevel: 5, characterLevel: 5 }),
      targets: [target],
      stats,
      author: 'DM',
    });

    const zombie = map.tokens.find((t) => t.name === 'Zombie');
    expect(zombie).toBeTruthy();
    expect(zombie!.faction).toBe('enemy');
    expect(zombie!.hpCurrent).toBe(15);
  });
});


describe('Polymorph: якорь концентрации', () => {
  afterEach(() => vi.restoreAllMocks());

  const castPolymorph = (f: ReturnType<typeof setup>['f'], room: ReturnType<typeof setup>['room']) => {
    const map = room.scene.maps[0]!;
    // В фикстурах карта без размеров: зона подошвы формы требует границ.
    map.width = 1000;
    map.height = 800;
    executeAutomation(f.ctx, {
      caster: map.tokens[0]!,
      mapId: 'm1',
      def: automationForSpell(findSpell('XPHB:Polymorph')!, { castLevel: 4, characterLevel: 8 }),
      targets: [map.tokens[1]!],
      stats,
      author: 'DM',
      summonKey: 'XMM:Wolf',
    });
    return map;
  };

  it('провал сейва: форма + якорь концентрации на кастере', () => {
    const { room, f } = setup();
    const caster = room.scene.maps[0]!.tokens[0]!;
    const target = room.scene.maps[0]!.tokens[1]!;
    vi.spyOn(Math, 'random').mockReturnValue(0); // сейв цели провален
    const map = castPolymorph(f, room);

    expect(target.shape?.kind).toBe('polymorph');
    expect(target.shape?.sourceTokenId).toBe(caster.id);
    const anchor = caster.effects.find((e) => e.concentration && e.sourceKey === 'XPHB:Polymorph');
    expect(anchor).toBeTruthy();
    expect(anchor!.anchor).toBe(true);
    expect(map.combat.turns['e1']?.concentrationId).toBe(anchor!.id);
  });

  it('провал спасброска концентрации от урона возвращает цель из формы', () => {
    const { room, f } = setup();
    const caster = room.scene.maps[0]!.tokens[0]!;
    const target = room.scene.maps[0]!.tokens[1]!;
    vi.spyOn(Math, 'random').mockReturnValue(0);
    castPolymorph(f, room);
    expect(target.shape).toBeTruthy();

    f.ctx.applyHp(room, 'm1', caster, -30); // CON-спасбросок с DC 15 провален тем же сидом

    expect(target.shape).toBeUndefined();
    expect(caster.effects.some((e) => e.concentration)).toBe(false);
  });

  it('успешный сейв: формы и якоря нет', () => {
    const { room, f } = setup();
    const caster = room.scene.maps[0]!.tokens[0]!;
    const target = room.scene.maps[0]!.tokens[1]!;
    vi.spyOn(Math, 'random').mockReturnValue(0.99); // сейв цели успешен
    castPolymorph(f, room);

    expect(target.shape).toBeUndefined();
    expect(caster.effects.some((e) => e.concentration && e.sourceKey === 'XPHB:Polymorph')).toBe(false);
  });
});

describe('способности монстров', () => {
  afterEach(() => vi.restoreAllMocks());

  const venom: ActionDef = {
    id: 'venom',
    name: 'Ядовитый укус',
    source: 'monster',
    costs: ['action'],
    ability: {
      attack: { rangeType: 'melee', bonus: '+5', damage: '1d6+3', types: ['piercing'] },
      save: { ability: 'con' },
      effects: [{ condition: 'poisoned', duration: { type: 'rounds', rounds: 2 } }],
    },
  };

  it('атака способности: урон при попадании, состояние — по провалу сейва', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    vi.spyOn(Math, 'random')
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0);
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: monsterAbilityAutomation(venom)!,
      targets: [target],
      stats: monsterStats(undefined, venom.ability),
      author: 'DM',
    });
    expect(target.hpCurrent).toBe(23);
    expect(target.conditions.some((c) => c.key === 'poisoned')).toBe(true);
  });

  it('атака способности по оглушённой цели идёт с преимуществом', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    target.conditions = [{ key: 'stunned', name: 'Ошеломлён' }];
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: monsterAbilityAutomation(venom)!,
      targets: [target],
      stats: monsterStats(undefined, venom.ability),
      author: 'DM',
    });
    const attackMsg = room.chat.find(isAttackRoll);
    expect(attackMsg?.roll.dice[0]?.advantage).toBe('a');
    expect(attackMsg?.roll.dice[0]?.dropped).toHaveLength(1);
  });

  it('полный цикл: рёв оглушает цель, следующая атака идёт с преимуществом', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    target.isPlayerToken = true;
    target.libraryItemId = 'lib2';
    const roar: ActionDef = {
      id: 'roar',
      name: 'Оглушающий рёв',
      source: 'monster',
      costs: [],
      legendaryCost: 1,
      ability: {
        save: { ability: 'wis' },
        dc: 15,
        effects: [{ condition: 'stunned', duration: { type: 'endOfTurn', of: 'target' } }],
      },
    };
    const fail = vi.spyOn(Math, 'random').mockReturnValue(0);
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: monsterAbilityAutomation(roar)!,
      targets: [target],
      stats: monsterStats(undefined, roar.ability),
      author: 'DM',
    });
    fail.mockRestore();
    expect(target.conditions.some((c) => c.key === 'stunned')).toBe(true);

    const hit = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: monsterAbilityAutomation(venom)!,
      targets: [target],
      stats: monsterStats(undefined, venom.ability),
      author: 'DM',
    });
    hit.mockRestore();

    const attacks = room.chat.filter(isAttackRoll);
    expect(attacks[attacks.length - 1]?.roll.dice[0]?.advantage).toBe('a');
  });

  it('атака способности: успешный сейв — урон без состояния', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    vi.spyOn(Math, 'random')
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.99);
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: monsterAbilityAutomation(venom)!,
      targets: [target],
      stats: monsterStats(undefined, venom.ability),
      author: 'DM',
    });
    expect(target.hpCurrent).toBe(23);
    expect(target.conditions.some((c) => c.key === 'poisoned')).toBe(false);
  });

  it('сейв-способность без урона: состояние только при провале', () => {
    const { room, f } = setup();
    const caster = room.scene.maps[0]!.tokens[0]!;
    const target = room.scene.maps[0]!.tokens[1]!;
    const roar: ActionDef = {
      id: 'roar',
      name: 'Оглушающий рёв',
      source: 'monster',
      costs: [],
      legendaryCost: 1,
      ability: {
        save: { ability: 'wis' },
        dc: 15,
        effects: [{ condition: 'stunned', duration: { type: 'endOfTurn', of: 'target' } }],
      },
    };
    vi.spyOn(Math, 'random').mockReturnValue(0);
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: monsterAbilityAutomation(roar)!,
      targets: [target],
      stats: monsterStats(undefined, roar.ability),
      author: 'DM',
    });
    expect(target.conditions.some((c) => c.key === 'stunned')).toBe(true);
  });

  it('сейв-способность с уроном: при успехе половина без состояния', () => {
    const { room, f } = setup();
    const caster = room.scene.maps[0]!.tokens[0]!;
    const target = room.scene.maps[0]!.tokens[1]!;
    const burst: ActionDef = {
      id: 'burst',
      name: 'Вспышка',
      source: 'monster',
      costs: ['action'],
      ability: {
        save: { ability: 'dex' },
        dc: 12,
        damage: { dice: '2d6', types: ['fire'] },
        effects: [{ condition: 'prone', duration: { type: 'endOfTurn', of: 'target' } }],
      },
    };
    vi.spyOn(Math, 'random')
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.99);
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: monsterAbilityAutomation(burst)!,
      targets: [target],
      stats: monsterStats(undefined, burst.ability),
      author: 'DM',
    });
    expect(target.hpCurrent).toBe(29);
    expect(target.conditions.some((c) => c.key === 'prone')).toBe(false);
  });

  it('способность без атаки и сейва: урон и состояние сразу', () => {
    const { room, f } = setup();
    const caster = room.scene.maps[0]!.tokens[0]!;
    const target = room.scene.maps[0]!.tokens[1]!;
    const slam: ActionDef = {
      id: 'slam',
      name: 'Удар',
      source: 'monster',
      costs: ['action'],
      ability: {
        damage: { dice: '1d4', types: ['force'] },
        effects: [{ condition: 'prone', duration: { type: 'endOfTurn', of: 'target' } }],
      },
    };
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: monsterAbilityAutomation(slam)!,
      targets: [target],
      stats: monsterStats(undefined, slam.ability),
      author: 'DM',
    });
    expect(target.hpCurrent).toBe(27);
    expect(target.conditions.some((c) => c.key === 'prone')).toBe(true);
  });

  it('перемещение способности без атаки и сейва: отброс без броска', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    map.width = 1200;
    map.height = 1000;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    const shove: ActionDef = {
      id: 'shove',
      name: 'Волна',
      source: 'monster',
      costs: ['action'],
      ability: { force: { kind: 'push', feet: 10 } },
    };
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: monsterAbilityAutomation(shove)!,
      targets: [target],
      stats: monsterStats(undefined, shove.ability),
      author: 'DM',
    });
    expect(target.x).toBeGreaterThan(150);
  });

  it('перемещение способности с сейвом: притягивание только при провале', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    map.width = 1200;
    map.height = 1000;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    target.x = 250;
    const pull: ActionDef = {
      id: 'pull',
      name: 'Притяжение',
      source: 'monster',
      costs: ['action'],
      ability: { save: { ability: 'dex' }, dc: 12, force: { kind: 'pull', feet: 10 } },
    };
    vi.spyOn(Math, 'random').mockReturnValue(0); // d20 = 1 — провал сейва
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: monsterAbilityAutomation(pull)!,
      targets: [target],
      stats: monsterStats(undefined, pull.ability),
      author: 'DM',
    });
    expect(target.x).toBeLessThan(250);

    // Успешный сейв — не двигает.
    target.x = 250;
    vi.restoreAllMocks();
    vi.spyOn(Math, 'random').mockReturnValue(0.99); // d20 = 20 — успех
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: monsterAbilityAutomation(pull)!,
      targets: [target],
      stats: monsterStats(undefined, pull.ability),
      author: 'DM',
    });
    expect(target.x).toBe(250);
  });

  it('перемещение способности с атакой: отброс при попадании; с сейвом — при провале', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    map.width = 1200;
    map.height = 1000;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    const strike: ActionDef = {
      id: 'strike',
      name: 'Удар',
      source: 'monster',
      costs: ['action'],
      ability: {
        attack: { rangeType: 'melee', damage: '1d4' },
        save: { ability: 'con' },
        dc: 10,
        force: { kind: 'push', feet: 10 },
      },
    };
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // d20 11: попадание и успешный сейв
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: monsterAbilityAutomation(strike)!,
      targets: [target],
      stats: monsterStats(undefined, strike.ability),
      author: 'DM',
    });
    expect(target.x).toBe(150);

    const noSave = { ...strike, ability: { ...strike.ability, save: undefined, dc: undefined } };
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: monsterAbilityAutomation(noSave)!,
      targets: [target],
      stats: monsterStats(undefined, noSave.ability),
      author: 'DM',
    });
    expect(target.x).toBeGreaterThan(150);
  });
});

describe('иммунитеты к состояниям и триггеры эффектов', () => {
  const alive = () =>
    makeResources({ hp: { current: 10, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 0 } });

  it('Heroism: иммунитет к испугу и temp HP в начале хода', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[1]!;
    const target = map.tokens[0]!;
    room.resources.p1 = alive();

    const heroism = findSpell('XPHB:Heroism')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(heroism, { castLevel: 1, characterLevel: 5, spellMod: 3 }),
      targets: [target],
      stats,
      author: 'A',
    });

    const effect = target.effects.find((e) => e.sourceKey === 'XPHB:Heroism');
    expect(effect && triggerOn(effect, 'startOfTurn')?.turn?.tempHp).toBe(3);

    applyEffectTo(f.ctx, room, {
      sourceKey: 'test:fear',
      sourceId: 'x',
      mapId: 'm1',
      target,
      effectDef: { name: 'Fear', duration: { type: 'rounds', rounds: 10 }, modifiers: [], conditions: ['frightened'] },
    });
    expect(target.conditions.some((c) => c.key === 'frightened')).toBe(false);

    tickEffectTriggers(f.ctx, room, 'm1', target);
    expect(room.resources.p1!.hp.temp).toBe(3);
  });

  it('Freedom of Movement: паралич и опутывание не накладываются', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[1]!;
    const target = map.tokens[0]!;
    room.resources.p1 = alive();

    const fom = findSpell('XPHB:Freedom of Movement')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(fom, { castLevel: 4, characterLevel: 9 }),
      targets: [target],
      stats,
      author: 'A',
    });

    applyEffectTo(f.ctx, room, {
      sourceKey: 'test:hold',
      sourceId: 'x',
      mapId: 'm1',
      target,
      effectDef: { name: 'Hold Person', duration: { type: 'rounds', rounds: 10 }, modifiers: [], conditions: ['paralyzed', 'restrained'] },
    });
    expect(target.conditions.map((c) => c.key)).toEqual([]);

    for (const effect of target.effects.filter((e) => e.sourceKey === 'XPHB:Freedom of Movement')) {
      f.ctx.manager.removeEffect(room, target, effect.id);
    }
    applyEffectTo(f.ctx, room, {
      sourceKey: 'test:hold2',
      sourceId: 'x',
      mapId: 'm1',
      target,
      effectDef: { name: 'Hold Person', duration: { type: 'rounds', rounds: 10 }, modifiers: [], conditions: ['paralyzed'] },
    });
    expect(target.conditions.some((c) => c.key === 'paralyzed')).toBe(true);
  });

  it('статблок монстра: иммунитет к состоянию блокирует его, эффект остаётся', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const target = map.tokens[1]!;
    target.statblock = {
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      conditionImmunities: ['charmed', 'frightened'],
    };

    applyEffectTo(f.ctx, room, {
      sourceKey: 'test:charm',
      sourceId: 'x',
      mapId: 'm1',
      target,
      effectDef: { name: 'Charm', duration: { type: 'rounds', rounds: 10 }, modifiers: [], conditions: ['charmed'] },
    });
    expect(target.conditions.some((c) => c.key === 'charmed')).toBe(false);
    expect(target.effects.some((e) => e.sourceKey === 'test:charm')).toBe(true);

    applyEffectTo(f.ctx, room, {
      sourceKey: 'test:hold',
      sourceId: 'x',
      mapId: 'm1',
      target,
      effectDef: { name: 'Hold Person', duration: { type: 'rounds', rounds: 10 }, modifiers: [], conditions: ['paralyzed'] },
    });
    expect(target.conditions.some((c) => c.key === 'paralyzed')).toBe(true);
  });

  it('checkPartsForToken: преимущество и флэт проверок из эффектов носителя', () => {
    const { room } = setup();
    const token = room.scene.maps[0]!.tokens[0]!;
    token.effects = [
      {
        id: 'e1',
        name: 'Enhance Ability',
        duration: { type: 'concentration' },
        modifiers: [{ id: 'm1', target: 'check', mode: 'advantage', filter: { ability: 'str' } }],
      },
      {
        id: 'e2',
        name: 'Pass without Trace',
        duration: { type: 'concentration' },
        modifiers: [{ id: 'm2', target: 'check', mode: 'add', value: 10, filter: { skill: 'stealth' } }],
      },
    ];
    expect(checkPartsForToken(room, token, { ability: 'str' }).mode).toBe('a');
    expect(checkPartsForToken(room, token, { ability: 'dex' }).mode).toBeUndefined();
    expect(checkPartsForToken(room, token, { ability: 'dex', skill: 'stealth' })).toMatchObject({ flat: 10 });
  });

  it('Searing Smite: доп. урон при касте и повторный урон в начале хода', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[1]!;
    const target = map.tokens[0]!;
    room.resources.p1 = alive();
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.5); // d6 = 4

    const searing = findSpell('XPHB:Searing Smite')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(searing, { castLevel: 1, characterLevel: 5 }),
      targets: [target],
      stats,
      author: 'A',
    });
    expect(room.resources.p1!.hp.current).toBe(6);
    const effect = target.effects.find((e) => e.sourceKey === 'XPHB:Searing Smite');
    expect(effect?.duration).toEqual({ type: 'untilSave', ability: 'con', dc: 14, timing: 'start' });

    tickEffectTriggers(f.ctx, room, 'm1', target);
    expect(room.resources.p1!.hp.current).toBe(2);
    rand.mockRestore();
  });
});

describe('лечение, стабильность и оживление', () => {
  const deadResources = () =>
    makeResources({ hp: { current: -5, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 3 } });

  it('Revivify: мёртвый персонаж оживает с 1 HP, «Мёртв» снят', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[1]!;
    const target = map.tokens[0]!;
    room.resources.p1 = deadResources();
    target.conditions = [{ key: 'dead', name: 'Мёртв', rounds: null }];

    const revivify = findSpell('XPHB:Revivify')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(revivify, { castLevel: 3, characterLevel: 5 }),
      targets: [target],
      stats,
      author: 'A',
    });

    expect(room.resources.p1!.hp.current).toBe(1);
    expect(room.resources.p1!.hp.deathFailures).toBe(0);
    expect(target.conditions.some((c) => c.key === 'dead')).toBe(false);
    expect(f.emitted.some((e) => e.event === 'chat:message')).toBe(true);
  });

  it('Spare the Dying: цель на 0 HP становится стабильной', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[1]!;
    const target = map.tokens[0]!;
    room.resources.p1 = makeResources({ hp: { current: 0, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 2 } });
    target.conditions = [{ key: 'unconscious', name: 'Без сознания', rounds: null }];

    const spare = findSpell('XPHB:Spare the Dying')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(spare),
      targets: [target],
      stats,
      author: 'A',
    });

    expect(room.resources.p1!.hp.stable).toBe(true);
    expect(room.resources.p1!.hp.deathFailures).toBe(0);
  });

  it('Death Ward: урон, роняющий до 0, оставляет 1 HP и снимает эффект', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[1]!;
    const target = map.tokens[0]!;
    room.resources.p1 = makeResources({ hp: { current: 10, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 0 } });

    const ward = findSpell('XPHB:Death Ward')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(ward, { castLevel: 4, characterLevel: 5 }),
      targets: [target],
      stats,
      author: 'A',
    });
    expect(target.effects.some((e) => hasTrigger(e, 'hpReachedZero'))).toBe(true);

    applyDamage(f.ctx, { target, mapId: 'm1', amount: 99 });

    expect(room.resources.p1!.hp.current).toBe(1);
    expect(target.effects.some((e) => hasTrigger(e, 'hpReachedZero'))).toBe(false);
    expect(
      f.emitted.some((e) => e.event === 'chat:message' && JSON.stringify(e.payload).includes('automation.deathWard'))
    ).toBe(true);
  });

  it('Heal: лечит 70 и снимает Blinded/Deafened/Poisoned', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[1]!;
    const target = map.tokens[0]!;
    room.resources.p1 = makeResources({ hp: { current: 5, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 0 } });
    target.conditions = [
      { key: 'blinded', name: 'Ослеплён', rounds: null },
      { key: 'poisoned', name: 'Отравлен', rounds: null },
      { key: 'prone', name: 'Сбит с ног', rounds: null },
    ];

    const heal = findSpell('XPHB:Heal')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(heal, { castLevel: 6, characterLevel: 11 }),
      targets: [target],
      stats,
      author: 'A',
    });

    expect(room.resources.p1!.hp.current).toBe(20);
    expect(target.conditions.map((c) => c.key)).toEqual(['prone']);
  });

  it('Cure Wounds: кости + модификатор заклинательной характеристики', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[1]!;
    const target = map.tokens[0]!;
    room.resources.p1 = makeResources({ hp: { current: 5, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 0 } });

    const rand = vi.spyOn(Math, 'random').mockReturnValue(0); // 2d8 → 2
    const cure = findSpell('XPHB:Cure Wounds')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(cure, { castLevel: 1, characterLevel: 5 }),
      targets: [target],
      stats,
      author: 'A',
    });
    rand.mockRestore();

    expect(room.resources.p1!.hp.current).toBe(5 + 2 + stats.mod);
  });

  it('Lesser Restoration: выбор снимает состояние и его эффект-источник', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[1]!;
    const target = map.tokens[0]!;
    room.resources.p1 = makeResources({ hp: { current: 10, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 0 } });
    target.effects = [
      { id: 'ef1', name: 'Яд', duration: { type: 'rounds', rounds: 10 }, modifiers: [], conditions: ['poisoned'] },
    ];
    target.conditions = [
      { key: 'poisoned', name: 'Отравлен', rounds: null, effectId: 'ef1' },
      { key: 'blinded', name: 'Ослеплён', rounds: null },
    ];

    const lesser = findSpell('XPHB:Lesser Restoration')!;
    executeAutomation(f.ctx, {
      caster,
      mapId: 'm1',
      def: automationForSpell(lesser, { castLevel: 2, characterLevel: 5 }),
      targets: [target],
      stats,
      author: 'A',
      choice: 'poisoned',
    });

    expect(target.effects.some((e) => e.id === 'ef1')).toBe(false);
    expect(target.conditions.map((c) => c.key)).toEqual(['blinded']);
    expect(
      f.emitted.some((e) => e.event === 'chat:message' && JSON.stringify(e.payload).includes('automation.restore'))
    ).toBe(true);
  });

  it('валидация: Lesser Restoration без выбора и без состояний отклоняется', () => {
    const { room } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[1]!;
    const target = map.tokens[0]!;
    room.resources.p1 = makeResources({ hp: { current: 10, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 0 } });
    const lesser = findSpell('XPHB:Lesser Restoration')!;
    const base = {
      caster,
      mapId: 'm1',
      spell: lesser,
      castLevel: 2,
      characterLevel: 5,
      stats,
      targets: [target],
      author: 'A',
    };

    expect(validateSpellCast(room, base)).toEqual({ code: 'restoreNoCondition' });

    target.conditions = [
      { key: 'poisoned', name: 'Отравлен', rounds: null },
      { key: 'blinded', name: 'Ослеплён', rounds: null },
    ];
    expect(validateSpellCast(room, base)).toEqual({ code: 'restoreNoChoice' });
    expect(validateSpellCast(room, { ...base, condition: 'blinded' })).toBeUndefined();
    expect(validateSpellCast(room, { ...base, condition: 'paralyzed' })).toEqual({ code: 'restoreNoCondition' });
  });

  it('валидация: цель Revivify/Spare the Dying проверяется до каста', () => {
    const { room } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[1]!;
    const target = map.tokens[0]!;
    const base = {
      caster,
      mapId: 'm1',
      castLevel: 3,
      characterLevel: 5,
      stats,
      targets: [target],
      author: 'A',
    };
    room.resources.p1 = makeResources({ hp: { current: 10, max: 20, temp: 0, deathSuccesses: 0, deathFailures: 0 } });
    target.hpCurrent = 10;

    const revivify = findSpell('XPHB:Revivify')!;
    const spare = findSpell('XPHB:Spare the Dying')!;
    expect(validateSpellCast(room, { ...base, spell: revivify })).toEqual({ code: 'reviveNotDead' });
    expect(validateSpellCast(room, { ...base, castLevel: 0, spell: spare })).toEqual({
      code: 'stabilizeNotDying',
    });

    room.resources.p1!.hp.current = 0;
    target.hpCurrent = 0;
    expect(validateSpellCast(room, { ...base, castLevel: 0, spell: spare })).toBeUndefined();

    room.resources.p1!.hp.deathFailures = 3;
    target.hpCurrent = -5;
    target.conditions = [{ key: 'dead', name: 'Мёртв', rounds: null }];
    expect(validateSpellCast(room, { ...base, spell: revivify })).toBeUndefined();
    expect(validateSpellCast(room, { ...base, castLevel: 0, spell: spare })).toEqual({
      code: 'stabilizeNotDying',
    });
  });
});

describe('Помощь: разбудить союзника', () => {
  const helpDef = () => {
    const action = findBaseAction('help')!;
    return automationForAction(action)!;
  };

  const sleeper = () => {
    const token = makeToken('t2', { x: 150, y: 100 });
    token.effects = [
      {
        id: 'sleep1',
        name: 'Sleep',
        duration: { type: 'rounds', rounds: 10 },
        modifiers: [],
        conditions: ['unconscious'],
        triggers: [{ on: 'damaged', endEffect: true }],
      },
    ];
    token.conditions = [{ key: 'unconscious', name: 'Без сознания', rounds: null, effectId: 'sleep1' }];
    return token;
  };

  it('снимает сонный эффект вместе с состоянием', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = sleeper();
    map.tokens.push(target);

    executeAutomation(f.ctx, { caster, mapId: 'm1', def: helpDef(), targets: [target], stats: null, author: 'A' });

    expect(target.effects).toEqual([]);
    expect(target.conditions).toEqual([]);
  });

  it('нечего будить и враждебная цель — ошибки', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;

    executeAutomation(f.ctx, { caster, mapId: 'm1', def: helpDef(), targets: [target], stats: null, author: 'A' });
    expect(f.selfEvents('chat:error')[0]?.payload).toMatchObject({ code: 'nothingToWake' });

    caster.faction = 'ally';
    target.faction = 'enemy';
    target.effects = [
      { id: 'sleep2', name: 'Sleep', duration: { type: 'rounds', rounds: 10 }, modifiers: [], triggers: [{ on: 'damaged', endEffect: true }] },
    ];
    executeAutomation(f.ctx, { caster, mapId: 'm1', def: helpDef(), targets: [target], stats: null, author: 'A' });
    expect(f.selfEvents('chat:error').at(-1)?.payload).toMatchObject({ code: 'helpHostile' });
  });
});

describe('Eyebite: первичный эффект и метка спасшегося', () => {
  it('провал сейва — состояние; успех — скрытая метка', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    const def = automationForSpell(findSpell('XPHB:Eyebite')!, { castLevel: 6, variant: 'sickened' });

    const fail = vi.spyOn(Math, 'random').mockReturnValue(0);
    executeAutomation(f.ctx, { caster, mapId: 'm1', def, targets: [target], stats, author: 'DM' });
    fail.mockRestore();
    expect(target.conditions.some((c) => c.key === 'poisoned')).toBe(true);
    expect(savedAgainst(target.effects, caster.id, def.key)).toBe(false);

    const pass = vi.spyOn(Math, 'random').mockReturnValue(0.999);
    executeAutomation(f.ctx, { caster, mapId: 'm1', def, targets: [target], stats, author: 'DM' });
    pass.mockRestore();
    expect(savedAgainst(target.effects, caster.id, def.key)).toBe(true);
    expect(target.conditions.some((c) => c.key === 'poisoned')).toBe(false);
  });
});

describe('Irresistible Dance: успех и провал спасброска', () => {
  it('провал — Charmed и танец; успех — короткий танец до конца хода', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    const def = automationForSpell(findSpell("XPHB:Otto's Irresistible Dance")!, { castLevel: 6 });

    const fail = vi.spyOn(Math, 'random').mockReturnValue(0);
    executeAutomation(f.ctx, { caster, mapId: 'm1', def, targets: [target], stats, author: 'DM' });
    fail.mockRestore();
    const dance = target.effects.find((e) => e.sourceKey === def.key);
    expect(dance?.conditions).toBeUndefined();
    expect(dance?.escape).toMatchObject({ kind: 'save', ability: 'wis', label: 'Собраться' });
    expect(f.ctx.manager.tokenSpeed(room, target)).toBe(0);

    const pass = vi.spyOn(Math, 'random').mockReturnValue(0.999);
    executeAutomation(f.ctx, { caster, mapId: 'm1', def, targets: [target], stats, author: 'DM' });
    pass.mockRestore();
    const short = target.effects.find((e) => e.sourceKey === def.key);
    expect(short?.duration).toEqual({ type: 'endOfTurn', of: 'target' });
    expect(f.ctx.manager.tokenSpeed(room, target)).toBe(0);
  });
});

describe('Mind Sliver', () => {
  it('провал спасброска: 1d6 психическим и −1d4 к следующему спасброску (одноразово)', () => {
    const { room, f } = setup();
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const target = map.tokens[1]!;
    target.faction = 'enemy';
    const def = automationForSpell(findSpell('XPHB:Mind Sliver')!, { characterLevel: 1 });

    const fail = vi.spyOn(Math, 'random').mockReturnValue(0);
    executeAutomation(f.ctx, { caster, mapId: 'm1', def, targets: [target], stats, author: 'DM' });
    fail.mockRestore();

    const sliver = target.effects.find((e) => e.sourceKey === 'XPHB:Mind Sliver');
    expect(sliver?.consumeOnSave).toBe(true);
    expect(sliver?.modifiers[0]).toMatchObject({ target: 'save', mode: 'add', value: '-1d4' });
    expect(target.hpCurrent).toBe(29); // 30 − 1d6 (1)

    // Следующий спасбросок: d20 20 − 1d4 4 = 16, штраф сгорает.
    const next = vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const res = f.ctx.manager.rollSave(room, target, 'wis', 15);
    next.mockRestore();
    expect(res.roll.total).toBe(16);
    expect(sliver?.consumeOnSave).toBeUndefined();

    // Дальше спасбросок идёт без штрафа.
    const after = vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const clean = f.ctx.manager.rollSave(room, target, 'wis', 15);
    after.mockRestore();
    expect(clean.roll.total).toBe(20);
  });
});

describe('заклинательные атаки в упор', () => {
  const rangedAttack: AutomationDef = {
    key: 'test:ray',
    name: 'Луч',
    resolution: 'attack',
    attack: { rangeType: 'ranged' },
    damage: { dice: '1d10', types: ['fire'] },
  };

  it('дальнобойная атака заклинанием: враг рядом с кастером — помеха', () => {
    const room = makeCombatRoom([
      makeToken('t1', { x: 100, y: 100, faction: 'ally' }),
      makeToken('t2', { x: 400, y: 100, hpMax: '30', hpCurrent: 30 }),
      makeToken('t3', { x: 150, y: 100, faction: 'enemy' }),
    ]);
    const f = makeConnCtx(room, { dm: true, all: true });
    const caster = room.scene.maps[0]!.tokens[0]!;
    const target = room.scene.maps[0]!.tokens[1]!;

    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    executeAutomation(f.ctx, { caster, mapId: 'm1', def: rangedAttack, targets: [target], stats, author: 'DM' });
    roll.mockRestore();

    const attack = room.chat.filter(isAttackRoll).at(-1);
    expect(attack?.labelParams?.sources).toContainEqual({
      side: 'disadvantage',
      kind: 'range',
      key: 'adjacent',
    });
  });

  it('без врага рядом помехи нет', () => {
    const room = makeCombatRoom([
      makeToken('t1', { x: 100, y: 100, faction: 'ally' }),
      makeToken('t2', { x: 400, y: 100, hpMax: '30', hpCurrent: 30 }),
    ]);
    const f = makeConnCtx(room, { dm: true, all: true });
    const caster = room.scene.maps[0]!.tokens[0]!;
    const target = room.scene.maps[0]!.tokens[1]!;

    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    executeAutomation(f.ctx, { caster, mapId: 'm1', def: rangedAttack, targets: [target], stats, author: 'DM' });
    roll.mockRestore();

    const attack = room.chat.filter(isAttackRoll).at(-1);
    expect(attack?.labelParams?.sources ?? []).not.toContainEqual({
      side: 'disadvantage',
      kind: 'range',
      key: 'adjacent',
    });
  });
});

describe('conditionImmunities гасит активную невидимость (R18)', () => {
  it('Shining Smite: уже невидимая цель становится видимой', () => {
    const room = makeCombatRoom([
      makeToken('t1', { libraryItemId: 'lib1', x: 100, y: 100 }),
      makeToken('t2', { x: 150, y: 100, hpMax: '30', hpCurrent: 30 }),
    ], { p1: 'lib1' });
    const f = makeConnCtx(room, { dm: true, all: true });
    const [caster, target] = room.scene.maps[0]!.tokens;
    // Цель уже невидима (эффект Invisibility на неё).
    applyEffectTo(f.ctx, room, {
      sourceKey: 'XPHB:Invisibility',
      sourceId: caster!.id,
      mapId: 'm1',
      effectDef: {
        name: 'Invisibility',
        duration: { type: 'concentration' },
        concentration: true,
        to: 'targets',
        modifiers: [],
        conditions: ['invisible'],
      },
      target: target!,
    });
    expect(target!.conditions.some((c) => c.key === 'invisible')).toBe(true);

    const shine = automationForSpell(findSpell('XPHB:Shining Smite')!).effects![0]!;
    applyEffectTo(f.ctx, room, {
      sourceKey: 'XPHB:Shining Smite',
      sourceId: caster!.id,
      mapId: 'm1',
      effectDef: shine,
      target: target!,
    });

    expect(target!.conditions.some((c) => c.key === 'invisible')).toBe(false);
    expect(target!.effects.some((e) => e.sourceKey === 'XPHB:Invisibility')).toBe(false);
    expect(target!.effects.some((e) => e.sourceKey === 'XPHB:Shining Smite')).toBe(true);
  });
});

describe('Драконий клич (кобольд MPMM)', () => {
  it('преимущество по слышащим врагам в 10 фт; оглохшие и дальние — без эффекта', () => {
    const room = makeCombatRoom([
      makeToken('t1', { x: 100, y: 100, faction: 'ally' }),
      makeToken('t2', { x: 150, y: 100, faction: 'enemy' }),
      makeToken('t3', {
        x: 100,
        y: 150,
        faction: 'enemy',
        conditions: [{ key: 'deafened', name: 'Оглох', rounds: null }],
      }),
      makeToken('t4', { x: 300, y: 100, faction: 'enemy' }),
    ]);
    const f = makeConnCtx(room, { dm: true, all: true });
    const map = room.scene.maps[0]!;
    const caster = map.tokens[0]!;
    const def = raceActionAutomation(KOBOLD_DRACONIC_CRY_ID, { key: 'MPMM:Kobold' }, [{ level: 5 }]);
    expect(def).toBeTruthy();

    executeAutomation(f.ctx, { caster, mapId: 'm1', def: def!, targets: [], stats: null, author: 'K' });

    const effect = map.tokens[1]!.effects.find((e) => e.name === 'Драконий клич');
    expect(effect?.modifiers[0]).toMatchObject({
      target: 'attack',
      mode: 'advantage',
      filter: { direction: 'against' },
    });
    expect(map.tokens[2]!.effects.some((e) => e.name === 'Драконий клич')).toBe(false);
    expect(map.tokens[3]!.effects.some((e) => e.name === 'Драконий клич')).toBe(false);
    expect(caster.effects.some((e) => e.name === 'Драконий клич')).toBe(false);
  });
});
