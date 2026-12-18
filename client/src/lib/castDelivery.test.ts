import { describe, expect, it } from 'vitest';
import type { Spell } from 'shared/domain';
import { CAT_SPRING_KEY } from 'shared/rules';
import type { SpellCastInfo } from './actionRules';
import {
  pickCastDelivery,
  type CastDeliveryInput,
  type CastFacts,
} from './castDelivery';

const spell = (patch: Partial<Spell> = {}): Spell => ({
  key: 'TEST:Spell',
  name: 'Spell',
  source: 'CUSTOM',
  level: 3,
  school: 'Evocation',
  time: [{ number: 1, unit: 'action' }],
  range: { type: 'point', distance: { type: 'feet', amount: 150 } },
  components: { v: true, s: true },
  duration: [{ type: 'instant' }],
  classes: ['wizard'],
  description: ['test'],
  area: ['S'],
  areaSpec: { shape: 'sphere', size: 20 },
  ...patch,
});

const info = (patch: Partial<SpellCastInfo> = {}): SpellCastInfo => ({
  isCantrip: false,
  maxLevel: 3,
  canCast: true,
  levels: [3],
  area: false,
  self: false,
  autoTargets: false,
  projectiles: 1,
  effectTargetCount: 0,
  multi: false,
  multiCount: 1,
  multiKind: 'targets',
  attacky: false,
  expression: null,
  damageText: null,
  slotLevel: 3,
  ...patch,
});

const facts = (patch: Partial<CastFacts> = {}): CastFacts => ({
  summon: false,
  needForm: false,
  targetCreature: false,
  shape: false,
  needBeast: false,
  dispel: false,
  selfOnlyAtWill: false,
  twinnedExtra: 0,
  twinnedMulti: false,
  ...patch,
});

const input = (patch: Partial<CastDeliveryInput> = {}): CastDeliveryInput => ({
  spell: spell(),
  tokenId: 't1',
  info: info(),
  mode: 'a',
  variant: '',
  form: '',
  label: 'Label',
  metamagicPayload: {},
  flexPayload: {},
  facts: facts(),
  ...patch,
});

describe('pickCastDelivery', () => {
  it('предметное заклинание: actionId, slot и itemCharges доходят до прицела/цели/себя', () => {
    const abilityAction = { id: 'item:w1:fireball', slot: 'action' as const, itemCharges: 2 };
    expect(
      pickCastDelivery(input({ info: info({ area: true }), abilityAction }))
    ).toMatchObject({ type: 'aim', payload: { actionId: 'item:w1:fireball', slot: 'action', itemCharges: 2 } });
    expect(
      pickCastDelivery(
        input({ info: info({ multi: true, multiCount: 4, projectiles: 4 }), abilityAction })
      )
    ).toMatchObject({ type: 'multi', payload: { actionId: 'item:w1:fireball', slot: 'action', itemCharges: 2, count: 4 } });
    expect(
      pickCastDelivery(input({ facts: facts({ targetCreature: true }), abilityAction }))
    ).toMatchObject({
      type: 'target',
      payload: { kind: 'action', actionId: 'item:w1:fireball', slot: 'action', itemCharges: 2 },
    });
    expect(
      pickCastDelivery(input({ info: info({ self: true }), abilityAction }))
    ).toEqual({
      type: 'runAction',
      tokenId: 't1',
      actionId: 'item:w1:fireball',
      slot: 'action',
      itemCharges: 2,
    });
  });

  it('предметный Telekinesis: scatter несёт actionId/slot/itemCharges; выбор состояния — в цели', () => {
    const abilityAction = { id: 'item:r1:telekinesis', slot: 'action' as const, itemCharges: 1 };
    expect(
      pickCastDelivery(
        input({ facts: facts({ scatter: { kind: 'telekinesis', amount: 30 } }), abilityAction })
      )
    ).toMatchObject({
      type: 'scatter',
      payload: {
        actionId: 'item:r1:telekinesis',
        slot: 'action',
        itemCharges: 1,
        maxTargets: 1,
        kind: 'telekinesis',
        destFeet: 30,
      },
    });
    expect(
      pickCastDelivery(
        input({
          facts: facts({ targetCreature: true, endConditions: ['poisoned', 'blinded'] }),
          abilityAction: { id: 'item:s1:lesser-restoration', slot: 'bonus', itemCharges: 2 },
        })
      )
    ).toMatchObject({
      type: 'target',
      payload: {
        kind: 'action',
        actionId: 'item:s1:lesser-restoration',
        slot: 'bonus',
        itemCharges: 2,
        endConditionKeys: ['poisoned', 'blinded'],
      },
    });
  });

  it('область предмета перекрывает область заклинания (Жезл страха: конус 60 футов)', () => {
    expect(
      pickCastDelivery(
        input({
          info: info({ area: true }),
          facts: facts({ area: { shape: 'cone', size: 60 } }),
        })
      )
    ).toMatchObject({
      type: 'aim',
      payload: { spec: { shape: 'cone', size: 60 } },
    });
  });

  it('блокирует каст без слота, но пропускает legendary ability', () => {
    expect(pickCastDelivery(input({ info: info({ canCast: false }) }))).toEqual({
      type: 'blocked',
      reason: 'noSlot',
    });
    expect(
      pickCastDelivery(
        input({
          info: info({ canCast: false }),
          abilityAction: { id: 'legendary', slot: 'legendary' },
        })
      )
    ).toMatchObject({
      type: 'target',
      payload: { kind: 'action', actionId: 'legendary', slot: 'legendary' },
    });
  });

  it('ведёт область в aim с геометрией и метамагией', () => {
    const delivery = pickCastDelivery(
      input({
        info: info({ area: true }),
        metamagicPayload: { metamagic: { key: 'XPHB:Distant Spell' } },
        flexPayload: { flex: 'upcast' },
      })
    );
    expect(delivery).toMatchObject({
      type: 'aim',
      payload: {
        tokenId: 't1',
        spellKey: 'TEST:Spell',
        slotLevel: 3,
        advantage: 'a',
        spec: { shape: 'sphere', size: 20 },
        originKind: 'point',
        flex: 'upcast',
      },
    });
    expect((delivery as { payload: { rangeFeet: number } }).payload.rangeFeet).toBeGreaterThanOrEqual(150);
  });

  it('добавляет цепочку панелей для тонкой стены', () => {
    const delivery = pickCastDelivery(
      input({
        spell: spell({ key: 'XPHB:Wall of Ice', area: [], areaSpec: undefined }),
        info: info({ area: true }),
      })
    );
    expect(delivery).toMatchObject({
      type: 'aim',
      payload: { chain: true, wallMax: 10, spec: { shape: 'line', size: 100, width: 1 } },
    });
  });

  it('выбирает multi-цели с Twin-добавкой и телепортом после', () => {
    const delivery = pickCastDelivery(
      input({
        info: info({ multi: true, multiCount: 3, multiKind: 'targets' }),
        facts: facts({ twinnedExtra: 1, twinnedMulti: true, strikeTeleport: { feet: 5 } }),
      })
    );
    expect(delivery).toMatchObject({
      type: 'multi',
      payload: { count: 4, distinct: true, thenAim: { rangeFeet: null, feet: 5 } },
    });
  });

  it('собирает авто-цели сразу кастом', () => {
    expect(
      pickCastDelivery(input({ info: info({ autoTargets: true }) }))
    ).toMatchObject({ type: 'cast', payload: { spellKey: 'TEST:Spell', slotLevel: 3 } });
  });

  it('телепорт ведёт в aim с пассажиром и ignoreSight', () => {
    expect(
      pickCastDelivery(
        input({
          facts: facts({
            teleport: { kind: 'teleport', amount: 30, passenger: { feet: 5, destFeet: 5 }, ignoreSight: true },
          }),
        })
      )
    ).toMatchObject({
      type: 'aim',
      payload: {
        spec: { shape: 'sphere', size: 0 },
        rangeFeet: 30,
        summon: true,
        passenger: { feet: 5, destFeet: 5 },
        ignoreSight: true,
      },
    });
  });

  it('telekinesis идёт через scatter с одной целью', () => {
    expect(
      pickCastDelivery(input({ facts: facts({ scatter: { kind: 'telekinesis', amount: 30 } }) }))
    ).toMatchObject({
      type: 'scatter',
      payload: { maxTargets: 1, kind: 'telekinesis', destFeet: 30 },
    });
  });

  it('self-цель-существо требует клик по цели', () => {
    expect(
      pickCastDelivery(input({ info: info({ self: true }), facts: facts({ targetCreature: true }) }))
    ).toMatchObject({ type: 'target', payload: { kind: 'spell', label: 'Label' } });
  });

  it('self и at-will на себя кастуются сразу', () => {
    expect(
      pickCastDelivery(input({ info: info({ self: true }) }))
    ).toMatchObject({ type: 'cast', payload: { spellKey: 'TEST:Spell' } });
    expect(
      pickCastDelivery(input({ facts: facts({ selfOnlyAtWill: true }) }))
    ).toMatchObject({ type: 'cast', payload: { targetIds: ['t1'] } });
  });

  it('призыв без формы блокируется, с формой ведёт в aim', () => {
    const summon = facts({ summon: true, needForm: true });
    expect(pickCastDelivery(input({ facts: summon }))).toEqual({ type: 'blocked', reason: 'needForm' });
    expect(
      pickCastDelivery(input({ facts: summon, form: 'XPHB:Owl' }))
    ).toMatchObject({ type: 'aim', payload: { summon: true, summonKey: 'XPHB:Owl' } });
  });

  it('зона self кастуется, зона point ведёт в aim', () => {
    const zone = { area: { shape: 'sphere' as const, size: 10 }, origin: 'self' as const, duration: { type: 'rounds' as const, rounds: 3 } };
    expect(
      pickCastDelivery(input({ facts: facts({ zone }) }))
    ).toMatchObject({ type: 'cast', payload: { spellKey: 'TEST:Spell' } });
    expect(
      pickCastDelivery(input({ facts: facts({ zone: { ...zone, origin: 'point' } }) }))
    ).toMatchObject({ type: 'aim', payload: { spec: { shape: 'sphere', size: 10 }, originKind: 'point' } });
  });

  it('форма-зверь требует выбор и ведёт в target', () => {
    const shape = facts({ shape: true, needBeast: true });
    expect(pickCastDelivery(input({ facts: shape }))).toEqual({ type: 'blocked', reason: 'needForm' });
    expect(
      pickCastDelivery(input({ facts: shape, form: 'XPHB:Wolf' }))
    ).toMatchObject({ type: 'target', payload: { kind: 'spell', summonKey: 'XPHB:Wolf' } });
  });

  it('fallback target передаёт состояния и dispel-зону', () => {
    expect(
      pickCastDelivery(
        input({
          facts: facts({ endConditions: ['charmed', 'frightened'], dispel: true }),
        })
      )
    ).toMatchObject({
      type: 'target',
      payload: { kind: 'spell', endConditionKeys: ['charmed', 'frightened'], zones: true },
    });
  });

  it('Cat’s Spring идёт через scatter', () => {
    expect(
      pickCastDelivery(input({ spell: spell({ key: CAT_SPRING_KEY }) }))
    ).toMatchObject({
      type: 'scatter',
      payload: { kind: 'catSpring', maxTargets: 1, destFeet: 10 },
    });
  });
});
