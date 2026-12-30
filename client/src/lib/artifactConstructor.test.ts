import { describe, expect, it } from 'vitest';
import type { ItemDef } from 'shared/domain';
import {
  ARTIFACT_MODIFIER_TARGETS,
  actionToTrigger,
  artifactModesFor,
  blankArtifactAction,
  blankArtifactDraft,
  blankArtifactModifier,
  blankArtifactOnHit,
  blankArtifactReaction,
  blankArtifactReactionEffect,
  draftToItem,
  draftToModifier,
  itemToDraft,
  nextArtifactActionId,
  nextArtifactReactionId,
  reactionDraftEffects,
  reactionEffectTarget,
  triggerToAction,
  validateArtifactDraft,
  withReactionEffects,
} from './artifactConstructor';

describe('конструктор кастомных предметов', () => {
  it('собирает ItemDef с пассивными модификаторами и фильтрами', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Кольцо мастера';
    draft.rarity = 'very rare';
    draft.slot = 'ring';
    draft.description = 'Описание';
    draft.modifiers = [
      { ...blankArtifactModifier(), target: 'save', mode: 'add', value: '2', saveAbility: 'dex' },
      {
        ...blankArtifactModifier(),
        target: 'attack',
        mode: 'add',
        value: '1',
        attackKind: 'weapon',
        attackRange: 'ranged',
      },
      {
        ...blankArtifactModifier(),
        target: 'attack',
        mode: 'advantage',
        value: '',
        attackKind: 'spell',
        attackRange: 'melee',
      },
      { ...blankArtifactModifier(), target: 'damageDefense', mode: 'resistance', value: '', damageType: 'fire' },
      {
        ...blankArtifactModifier(),
        target: 'damageBonus',
        mode: 'add',
        value: '1d6',
        attackKind: 'spell',
        damageType: 'fire',
      },
    ];
    const item = draftToItem(draft);
    expect(item).toMatchObject({
      key: 'CUSTOM:Кольцо мастера',
      name: 'Кольцо мастера',
      source: 'CUSTOM',
      rarity: 'very rare',
      slot: 'ring',
      description: 'Описание',
    });
    expect(item.consumable).toBeUndefined();
    expect(item.use).toBeUndefined();
    expect(item.mechanics.effects?.[0]?.modifiers).toEqual([
      { target: 'save', mode: 'add', value: 2, filter: { ability: 'dex' } },
      { target: 'attack', mode: 'add', value: 1, filter: { weapon: true, attackType: 'ranged' } },
      { target: 'attack', mode: 'advantage', filter: { attackType: 'melee', weapon: false } },
      { target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } },
      { target: 'damage', mode: 'add', value: '1d6fire', filter: { weapon: false } },
    ]);
  });

  it('бонус ко всем спасброскам и преимущество без фильтра', () => {
    const all = draftToModifier({ ...blankArtifactModifier(), target: 'save', mode: 'add', value: '3' });
    expect(all).toEqual({ target: 'save', mode: 'add', value: 3 });
    const adv = draftToModifier({ ...blankArtifactModifier(), target: 'save', mode: 'advantage', value: '' });
    expect(adv).toEqual({ target: 'save', mode: 'advantage' });
  });

  it('валидирует черновик: название, пустой список, значения, фильтры', () => {
    const draft = blankArtifactDraft();
    expect(validateArtifactDraft(draft)).toBe('name');
    draft.name = 'Тест';
    expect(validateArtifactDraft(draft)).toBe('empty');
    draft.modifiers = [{ ...blankArtifactModifier(), target: 'attack', mode: 'add', value: 'abc' }];
    expect(validateArtifactDraft(draft)).toBe('modifier');
    draft.modifiers = [{ ...blankArtifactModifier(), target: 'ac', mode: 'add', value: '1d4' }];
    expect(validateArtifactDraft(draft)).toBeNull();
    draft.modifiers = [{ ...blankArtifactModifier(), target: 'check', mode: 'add', value: '1', checkKind: 'skill', checkSkill: '' }];
    expect(validateArtifactDraft(draft)).toBe('modifier');
    draft.modifiers = [
      { ...blankArtifactModifier(), target: 'check', mode: 'add', value: '1', checkKind: 'skill', checkSkill: 'stealth' },
    ];
    expect(validateArtifactDraft(draft)).toBeNull();
    draft.modifiers = Array.from({ length: 9 }, () => blankArtifactModifier());
    expect(validateArtifactDraft(draft)).toBe('modifier');
  });

  it('режимы по целям: броски — add/adv/disadv, защита и доп. урон раздельно, spellAttack нет', () => {
    expect(artifactModesFor('attack')).toEqual(['add', 'advantage', 'disadvantage']);
    expect(artifactModesFor('save')).toEqual(['add', 'advantage', 'disadvantage']);
    expect(artifactModesFor('damageDefense')).toEqual(['resistance', 'immunity', 'vulnerability']);
    expect(artifactModesFor('damageBonus')).toEqual(['add', 'multiply', 'set']);
    expect(artifactModesFor('ac')).toEqual(['add', 'multiply', 'set']);
    expect(ARTIFACT_MODIFIER_TARGETS).not.toContain('spellAttack');
    expect(ARTIFACT_MODIFIER_TARGETS).not.toContain('damage');
    expect(ARTIFACT_MODIFIER_TARGETS).toContain('damageBonus');
    expect(ARTIFACT_MODIFIER_TARGETS).toContain('damageDefense');
    expect(ARTIFACT_MODIFIER_TARGETS).toContain('attack');
  });

  it('дополнительный урон: тип урона, spells / non-spell attacks и плоский урон', () => {
    const spellFire = draftToModifier({
      ...blankArtifactModifier(),
      target: 'damageBonus',
      mode: 'add',
      value: '1d6',
      attackKind: 'spell',
      damageType: 'fire',
    });
    expect(spellFire).toEqual({ target: 'damage', mode: 'add', value: '1d6fire', filter: { weapon: false } });
    const weaponSlashing = draftToModifier({
      ...blankArtifactModifier(),
      target: 'damageBonus',
      mode: 'add',
      value: '2',
      attackKind: 'weapon',
      damageType: 'slashing',
    });
    expect(weaponSlashing).toEqual({ target: 'damage', mode: 'add', value: '2slashing', filter: { weapon: true } });
    const anyTypeCold = draftToModifier({
      ...blankArtifactModifier(),
      target: 'damageBonus',
      mode: 'add',
      value: '1d4',
      damageType: 'cold',
    });
    expect(anyTypeCold).toEqual({ target: 'damage', mode: 'add', value: '1d4cold' });
    const inherit = draftToModifier({
      ...blankArtifactModifier(),
      target: 'damageBonus',
      mode: 'add',
      value: '2',
    });
    expect(inherit).toEqual({ target: 'damage', mode: 'add', value: 2 });
  });

  it('доспех и щит: паспорт armor, roundtrip и валидация', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Панцирь мастера';
    draft.slot = 'armor';
    draft.armorCategory = 'medium';
    draft.armorBaseAc = 15;
    draft.armorDexMax = 1;
    draft.armorStealthDisadvantage = true;
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.armor).toEqual({ category: 'medium', baseAc: 15, dexMax: 1, stealthDisadvantage: true });
    expect(item.mechanics).toEqual({});
    expect(itemToDraft(item)).toMatchObject({
      slot: 'armor',
      armorCategory: 'medium',
      armorBaseAc: 15,
      armorDexMax: 1,
      armorStealthDisadvantage: true,
    });

    draft.armorCategory = 'light';
    expect(draftToItem(draft).armor).toEqual({ category: 'light', baseAc: 15, stealthDisadvantage: true });
    draft.armorCategory = 'medium';
    draft.armorDexMax = 11;
    expect(validateArtifactDraft(draft)).toBe('armor');
    draft.armorDexMax = 2;
    draft.armorBaseAc = 0;
    expect(validateArtifactDraft(draft)).toBe('armor');

    const shield = blankArtifactDraft();
    shield.name = 'Щит стража';
    shield.slot = 'shield';
    shield.shieldBaseAc = 3;
    expect(validateArtifactDraft(shield)).toBeNull();
    expect(draftToItem(shield).armor).toEqual({ category: 'shield', baseAc: 3 });
    expect(itemToDraft(draftToItem(shield)).shieldBaseAc).toBe(3);
  });

  it('активные действия: заклинание за заряды, спасбросок-область со своим использованием, без модификаторов', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Жезл пламени';
    draft.charges = 3;
    draft.chargesReset = 'short';
    draft.actions = [
      {
        ...blankArtifactAction('spell-1'),
        name: 'Огненный шар',
        cost: 'action',
        kind: 'spell',
        usage: 'charges',
        chargesCost: 1,
        spellKey: 'XPHB:Fireball',
        dc: '15',
      },
      {
        ...blankArtifactAction('nova'),
        name: 'Нова',
        cost: 'bonus',
        kind: 'save',
        usage: 'use',
        useMax: 2,
        useReset: 'short',
        saveAbility: 'con',
        dc: '14',
        targetMode: 'area',
        areaShape: 'cone',
        areaSize: 30,
        dice: '3d6',
        damageType: 'thunder',
        half: true,
        saveConditions: ['poisoned'],
        saveConditionDurationKey: 'round1',
      },
      {
        ...blankArtifactAction('line'),
        name: 'Луч',
        kind: 'save',
        dc: '13',
        targetMode: 'area',
        areaShape: 'line',
        areaSize: 60,
        areaWidth: 5,
        rangeFeet: 60,
        dice: '4d6',
        damageType: 'fire',
        half: false,
      },
    ];
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.charges).toBe(3);
    expect(item.chargesReset).toBe('short');
    expect(item.mechanics).toEqual({});
    expect(item.uses).toEqual([{ id: 'nova', name: 'Нова', max: 2, reset: 'short' }]);
    expect(item.activeActions).toEqual([
      {
        id: 'spell-1',
        name: 'Огненный шар',
        cost: 'action',
        charges: [1],
        baseCharges: 1,
        spellKey: 'XPHB:Fireball',
        dc: 15,
      },
      {
        id: 'nova',
        name: 'Нова',
        cost: 'bonus',
        use: 'nova',
        dc: 14,
        automation: {
          resolution: 'save',
          save: { ability: 'con', half: true },
          damage: { dice: '3d6', types: ['thunder'] },
          targeting: { kind: 'area', area: { shape: 'cone', size: 30 } },
          effects: [
            {
              name: 'Нова',
              duration: { type: 'rounds', rounds: 1 },
              to: 'targets',
              modifiers: [],
              conditions: ['poisoned'],
            },
          ],
        },
      },
      {
        id: 'line',
        name: 'Луч',
        cost: 'action',
        dc: 13,
        automation: {
          resolution: 'save',
          save: { ability: 'dex' },
          damage: { dice: '4d6', types: ['fire'] },
          targeting: { kind: 'area', area: { shape: 'line', size: 60, width: 5 } },
        },
      },
    ]);
    const back = itemToDraft(item);
    expect(back.charges).toBe(3);
    expect(back.chargesReset).toBe('short');
    expect(back.actions[0]).toMatchObject({ usage: 'charges', chargesCost: 1, spellKey: 'XPHB:Fireball', dc: '15' });
    expect(back.actions[1]).toMatchObject({
      usage: 'use',
      useMax: 2,
      useReset: 'short',
      targetMode: 'area',
      areaShape: 'cone',
      saveConditions: ['poisoned'],
      saveConditionDurationKey: 'round1',
    });
    expect(back.actions[2]).toMatchObject({ targetMode: 'area', areaShape: 'line', areaSize: 60, areaWidth: 5, half: false });
    expect(draftToItem(back)).toEqual(item);
  });

  it('действие-спасбросок: состояния при провале, длительность до спасброска с нужной характеристикой', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Жезл яда';
    draft.actions = [
      {
        ...blankArtifactAction('venom'),
        name: 'Яд',
        saveAbility: 'dex',
        dc: '14',
        saveConditions: ['poisoned', 'blinded'],
        saveConditionDurationKey: 'untilSaveEnd',
      },
    ];
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.activeActions?.[0]?.automation?.effects).toEqual([
      {
        name: 'Яд',
        duration: { type: 'untilSave', ability: 'dex', dc: 0, timing: 'end' },
        to: 'targets',
        modifiers: [],
        conditions: ['poisoned', 'blinded'],
      },
    ]);
    const back = itemToDraft(item);
    expect(back.actions[0]).toMatchObject({
      saveConditions: ['poisoned', 'blinded'],
      saveConditionDurationKey: 'untilSaveEnd',
    });
    expect(draftToItem(back)).toEqual(item);
  });

  it('валидация действий: id, имя, цена, заряды/использования, СЛ, кости и область', () => {
    const base = () => {
      const draft = blankArtifactDraft();
      draft.name = 'Тест';
      draft.actions = [{ ...blankArtifactAction('action-1'), name: 'Пламя' }];
      return draft;
    };
    expect(validateArtifactDraft(base())).toBeNull();
    expect(nextArtifactActionId(base().actions)).toBe('action-2');
    expect(nextArtifactActionId([...base().actions, { ...blankArtifactAction('action-2') }])).toBe('action-3');

    const chargesWithoutPool = base();
    chargesWithoutPool.actions[0]!.usage = 'charges';
    expect(validateArtifactDraft(chargesWithoutPool)).toBe('action');
    chargesWithoutPool.charges = 2;
    chargesWithoutPool.actions[0]!.chargesCost = 3;
    expect(validateArtifactDraft(chargesWithoutPool)).toBe('action');
    chargesWithoutPool.actions[0]!.chargesCost = 2;
    expect(validateArtifactDraft(chargesWithoutPool)).toBeNull();

    const badUse = base();
    badUse.actions[0]!.usage = 'use';
    badUse.actions[0]!.useMax = 0;
    expect(validateArtifactDraft(badUse)).toBe('action');
    badUse.actions[0]!.useMax = 1;
    expect(validateArtifactDraft(badUse)).toBeNull();

    const badName = base();
    badName.actions[0]!.name = ' ';
    expect(validateArtifactDraft(badName)).toBe('action');

    const badDc = base();
    badDc.actions[0]!.dc = '99';
    expect(validateArtifactDraft(badDc)).toBe('action');

    const badDice = base();
    badDice.actions[0]!.dice = 'xyz';
    expect(validateArtifactDraft(badDice)).toBe('action');

    const badCondition = base();
    badCondition.actions[0]!.saveConditions = ['dead'];
    expect(validateArtifactDraft(badCondition)).toBe('action');
    badCondition.actions[0]!.saveConditions = ['poisoned', 'poisoned'];
    expect(validateArtifactDraft(badCondition)).toBe('action');
    badCondition.actions[0]!.saveConditions = ['poisoned'];
    badCondition.actions[0]!.saveConditionDurationKey = 'attack';
    expect(validateArtifactDraft(badCondition)).toBe('action');
    badCondition.actions[0]!.saveConditionDurationKey = 'untilSaveStart';
    expect(validateArtifactDraft(badCondition)).toBeNull();

    const badArea = base();
    badArea.actions[0]!.targetMode = 'area';
    badArea.actions[0]!.areaSize = 1;
    expect(validateArtifactDraft(badArea)).toBe('action');
    badArea.actions[0]!.areaSize = 30;
    badArea.actions[0]!.areaShape = 'line';
    badArea.actions[0]!.areaWidth = 2;
    expect(validateArtifactDraft(badArea)).toBe('action');
    badArea.actions[0]!.areaWidth = 5;
    expect(validateArtifactDraft(badArea)).toBeNull();

    const badSpell = base();
    badSpell.actions[0] = { ...badSpell.actions[0]!, kind: 'spell', spellKey: '' };
    expect(validateArtifactDraft(badSpell)).toBe('action');
    badSpell.actions[0]!.spellKey = 'XPHB:Fireball';
    badSpell.actions[0]!.dc = '';
    expect(validateArtifactDraft(badSpell)).toBeNull();
    badSpell.actions[0]!.dc = '0';
    expect(validateArtifactDraft(badSpell)).toBe('action');

    const duplicate = base();
    duplicate.actions = [duplicate.actions[0]!, { ...duplicate.actions[0]!, name: 'Дубль' }];
    expect(validateArtifactDraft(duplicate)).toBe('action');

    const tooMany = base();
    tooMany.actions = Array.from({ length: 7 }, (_, index) => ({
      ...blankArtifactAction(`action-${index + 1}`),
      name: `Действие ${index + 1}`,
    }));
    expect(validateArtifactDraft(tooMany)).toBe('action');
  });

  it('реакции: хук, эффекты, стоимость зарядами и своим использованием, roundtrip', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Щит стража';
    draft.slot = 'shield';
    draft.charges = 3;
    draft.reactions = [
      {
        ...blankArtifactReaction('reaction-1'),
        name: 'Щит',
        effectKind: 'applyEffect',
        modifiers: [{ target: 'ac', mode: 'add', value: '5' }],
        durationKey: 'attack',
        usage: 'charges',
        chargeCost: 1,
      },
      {
        ...blankArtifactReaction('reaction-2'),
        name: 'Принять удар',
        hook: 'allyHitByAttack',
        radiusFeet: 5,
        effectKind: 'takeHit',
        usage: 'use',
        useMax: 2,
        useReset: 'short',
      },
      {
        ...blankArtifactReaction('reaction-3'),
        name: 'Кара',
        effectKind: 'attackResponse',
        hasDamage: true,
        damageDice: '1d6',
        damageType: 'fire',
        saveEnabled: true,
        saveAbility: 'dex',
        saveDc: '13',
        saveHalf: true,
        conditions: ['poisoned'],
        modifiers: [{ target: 'ac', mode: 'add', value: '-1' }],
        durationKey: 'round1',
      },
      {
        ...blankArtifactReaction('reaction-4'),
        name: 'Невидимость',
        effectKind: 'applyEffect',
        conditions: ['invisible'],
        durationKey: 'turnTarget',
      },
      {
        ...blankArtifactReaction('reaction-5'),
        name: 'Смягчение',
        effectKind: 'reduceDamage',
        reduceMode: 'half',
      },
    ];
    expect(validateArtifactDraft(draft)).toBeNull();
    expect(nextArtifactReactionId(draft.reactions, ['action-1'])).toBe('reaction-6');
    const item = draftToItem(draft);
    expect(item.mechanics).toEqual({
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
          hook: { kind: 'allyHitByAttack', radiusFeet: 5 },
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
        {
          id: 'reaction-5',
          name: 'Смягчение',
          hook: { kind: 'hitByAttack' },
          effect: { kind: 'reduceDamage', halve: true },
        },
      ],
    });
    expect(item.uses).toEqual([{ id: 'reaction-2', name: 'Принять удар', max: 2, reset: 'short' }]);
    const back = itemToDraft(item);
    expect(back.reactions[0]).toMatchObject({
      hook: 'hitByAttack',
      effectKind: 'applyEffect',
      modifiers: [{ target: 'ac', mode: 'add', value: '5' }],
      durationKey: 'attack',
      usage: 'charges',
    });
    expect(back.reactions[1]).toMatchObject({
      hook: 'allyHitByAttack',
      radiusFeet: 5,
      effectKind: 'takeHit',
      usage: 'use',
      useMax: 2,
      useReset: 'short',
    });
    expect(back.reactions[2]).toMatchObject({
      effectKind: 'attackResponse',
      hasDamage: true,
      damageDice: '1d6',
      saveEnabled: true,
      saveDc: '13',
      conditions: ['poisoned'],
      modifiers: [{ target: 'ac', mode: 'add', value: '-1' }],
      durationKey: 'round1',
    });
    expect(draftToItem(back)).toEqual(item);
  });

  it('реакции: хуки урона и крита, защита/сопротивление/временные HP, roundtrip', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Щит стихий';
    draft.slot = 'shield';
    draft.reactions = [
      {
        ...blankArtifactReaction('reaction-1'),
        name: 'Пламя',
        hook: 'damaged',
        effectKind: 'reduceDamage',
        reduceMode: 'zero',
        reduceDamageType: 'fire',
      },
      {
        ...blankArtifactReaction('reaction-2'),
        name: 'Мороз',
        hook: 'damaged',
        effectKind: 'resistDamage',
        resistMode: 'immunity',
        resistDamageType: 'cold',
        durationKey: 'minute',
      },
      {
        ...blankArtifactReaction('reaction-3'),
        name: 'Щит',
        hook: 'allyDamaged',
        radiusFeet: 10,
        effectKind: 'takeDamage',
      },
      {
        ...blankArtifactReaction('reaction-4'),
        name: 'Оберег',
        hook: 'allyDamaged',
        radiusFeet: 10,
        effectKind: 'tempHp',
        tempHp: 7,
      },
      {
        ...blankArtifactReaction('reaction-5'),
        name: 'Стойкость',
        hook: 'critReceived',
        effectKind: 'negateCrit',
      },
      {
        ...blankArtifactReaction('reaction-6'),
        name: 'Панцирь',
        hook: 'critReceived',
        effectKind: 'critProtection',
        critReduceEnabled: true,
        critReduceMode: 'half',
        critResistEnabled: true,
        critResistMode: 'resistance',
        critResistDamageType: 'slashing',
        durationKey: 'turnTarget',
      },
    ];
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.mechanics.reactions).toEqual([
      { id: 'reaction-1', name: 'Пламя', hook: { kind: 'damaged' }, effect: { kind: 'reduceDamage', zero: true, damageType: 'fire' } },
      {
        id: 'reaction-2',
        name: 'Мороз',
        hook: { kind: 'damaged' },
        effect: { kind: 'resistDamage', mode: 'immunity', damageType: 'cold', duration: { type: 'rounds', rounds: 10 } },
      },
      { id: 'reaction-3', name: 'Щит', hook: { kind: 'allyDamaged', radiusFeet: 10 }, effect: { kind: 'takeDamage' } },
      { id: 'reaction-4', name: 'Оберег', hook: { kind: 'allyDamaged', radiusFeet: 10 }, effect: { kind: 'tempHp', amount: 7 } },
      { id: 'reaction-5', name: 'Стойкость', hook: { kind: 'critReceived' }, effect: { kind: 'negateCrit' } },
      {
        id: 'reaction-6',
        name: 'Панцирь',
        hook: { kind: 'critReceived' },
        effect: {
          kind: 'critProtection',
          reduce: { halve: true },
          resist: { mode: 'resistance', damageType: 'slashing', duration: { type: 'endOfTurn', of: 'target' } },
        },
      },
    ]);
    const back = itemToDraft(item);
    expect(back.reactions[0]).toMatchObject({ hook: 'damaged', effectKind: 'reduceDamage', reduceMode: 'zero', reduceDamageType: 'fire' });
    expect(back.reactions[1]).toMatchObject({ hook: 'damaged', effectKind: 'resistDamage', resistMode: 'immunity', durationKey: 'minute' });
    expect(back.reactions[2]).toMatchObject({ hook: 'allyDamaged', radiusFeet: 10, effectKind: 'takeDamage' });
    expect(back.reactions[3]).toMatchObject({ hook: 'allyDamaged', radiusFeet: 10, effectKind: 'tempHp', tempHp: 7 });
    expect(back.reactions[4]).toMatchObject({ hook: 'critReceived', effectKind: 'negateCrit' });
    expect(back.reactions[5]).toMatchObject({
      hook: 'critReceived',
      effectKind: 'critProtection',
      critReduceMode: 'half',
      critResistEnabled: true,
      critResistMode: 'resistance',
      critResistDamageType: 'slashing',
      durationKey: 'turnTarget',
    });
    expect(draftToItem(back)).toEqual(item);
  });

  it('валидация реакций: хук/эффект, радиус, стоимость, значения', () => {
    const base = () => {
      const draft = blankArtifactDraft();
      draft.name = 'Тест';
      draft.reactions = [
        {
          ...blankArtifactReaction('reaction-1'),
          name: 'Щит',
          effectKind: 'applyEffect',
          modifiers: [{ target: 'ac', mode: 'add', value: '5' }],
          durationKey: 'round1',
        },
      ];
      return draft;
    };
    expect(validateArtifactDraft(base())).toBeNull();

    const badAttackOnly = base();
    badAttackOnly.reactions[0] = {
      ...badAttackOnly.reactions[0]!,
      durationKey: 'attack',
      modifiers: [{ target: 'ac', mode: 'add', value: '1d4' }],
    };
    expect(validateArtifactDraft(badAttackOnly)).toBe('reaction');
    badAttackOnly.reactions[0] = {
      ...badAttackOnly.reactions[0]!,
      durationKey: 'attack',
      modifiers: [{ target: 'ac', mode: 'add', value: '5' }],
      conditions: ['blinded'],
    };
    expect(validateArtifactDraft(badAttackOnly)).toBe('reaction');
    badAttackOnly.reactions[0] = {
      ...badAttackOnly.reactions[0]!,
      effectKind: 'reduceDamage',
      reduceMode: 'half',
      conditions: [],
    };
    expect(validateArtifactDraft(badAttackOnly)).toBe('reaction');

    const timed = base();
    timed.reactions[0] = {
      ...timed.reactions[0]!,
      conditions: [],
      modifiers: [{ target: 'ac', mode: 'add', value: '5' }],
      durationKey: 'turnSource',
    };
    expect(validateArtifactDraft(timed)).toBeNull();
    const timedItem = draftToItem(timed);
    expect(timedItem.mechanics?.reactions?.[0]?.effect).toEqual({
      kind: 'applyEffect',
      modifiers: [{ target: 'ac', mode: 'add', value: 5 }],
      duration: { type: 'endOfTurn', of: 'source' },
    });
    expect(itemToDraft(timedItem).reactions[0]).toMatchObject({
      effectKind: 'applyEffect',
      durationKey: 'turnSource',
    });

    const badRadius = base();
    badRadius.reactions[0] = { ...badRadius.reactions[0]!, hook: 'allyHitByAttack', radiusFeet: 1 };
    expect(validateArtifactDraft(badRadius)).toBe('reaction');

    const wrongEffect = base();
    wrongEffect.reactions[0] = { ...wrongEffect.reactions[0]!, effectKind: 'takeHit' };
    expect(validateArtifactDraft(wrongEffect)).toBe('reaction');

    const noPool = base();
    noPool.reactions[0] = { ...noPool.reactions[0]!, usage: 'charges', chargeCost: 1 };
    expect(validateArtifactDraft(noPool)).toBe('reaction');
    noPool.charges = 1;
    expect(validateArtifactDraft(noPool)).toBeNull();
    noPool.reactions[0] = { ...noPool.reactions[0]!, chargeCost: 2 };
    expect(validateArtifactDraft(noPool)).toBe('reaction');

    const emptyResponse = base();
    emptyResponse.reactions[0] = { ...emptyResponse.reactions[0]!, effectKind: 'attackResponse', modifiers: [] };
    expect(validateArtifactDraft(emptyResponse)).toBe('reaction');
    emptyResponse.reactions[0] = {
      ...emptyResponse.reactions[0]!,
      hasDamage: true,
      damageDice: 'abc',
    };
    expect(validateArtifactDraft(emptyResponse)).toBe('reaction');
    emptyResponse.reactions[0] = { ...emptyResponse.reactions[0]!, damageDice: '1d6', damageType: 'fire' };
    expect(validateArtifactDraft(emptyResponse)).toBeNull();

    const badApply = base();
    badApply.reactions[0] = { ...badApply.reactions[0]!, effectKind: 'applyEffect', modifiers: [] };
    expect(validateArtifactDraft(badApply)).toBe('reaction');
    badApply.reactions[0] = {
      ...badApply.reactions[0]!,
      modifiers: [{ target: 'ac', mode: 'add', value: 'xyz' }],
    };
    expect(validateArtifactDraft(badApply)).toBe('reaction');
    badApply.reactions[0] = {
      ...badApply.reactions[0]!,
      modifiers: [{ target: 'ac', mode: 'add', value: '2' }],
    };
    expect(validateArtifactDraft(badApply)).toBeNull();

    const duplicate = base();
    duplicate.actions = [{ ...blankArtifactAction('reaction-1'), name: 'Действие' }];
    expect(validateArtifactDraft(duplicate)).toBe('reaction');

    const badAllyDamage = base();
    badAllyDamage.reactions[0] = {
      ...badAllyDamage.reactions[0]!,
      hook: 'allyDamaged',
      radiusFeet: 1,
      effectKind: 'takeDamage',
    };
    expect(validateArtifactDraft(badAllyDamage)).toBe('reaction');
    badAllyDamage.reactions[0] = { ...badAllyDamage.reactions[0]!, radiusFeet: 5, effectKind: 'tempHp', tempHp: 0 };
    expect(validateArtifactDraft(badAllyDamage)).toBe('reaction');
    badAllyDamage.reactions[0] = { ...badAllyDamage.reactions[0]!, effectKind: 'resistDamage', resistMode: 'immunity' };
    expect(validateArtifactDraft(badAllyDamage)).toBeNull();
    badAllyDamage.reactions[0] = {
      ...badAllyDamage.reactions[0]!,
      effectKind: 'reduceDamage',
      reduceMode: 'formula',
      reduceValue: 'abc',
    };
    expect(validateArtifactDraft(badAllyDamage)).toBe('reaction');

    const badCrit = base();
    badCrit.reactions[0] = { ...badCrit.reactions[0]!, hook: 'critReceived', effectKind: 'critProtection', critReduceEnabled: false, critResistEnabled: false };
    expect(validateArtifactDraft(badCrit)).toBe('reaction');
    badCrit.reactions[0] = { ...badCrit.reactions[0]!, hook: 'hitByAttack', effectKind: 'negateCrit' };
    expect(validateArtifactDraft(badCrit)).toBe('reaction');
  });

  it('реакции атак и крита: воздействие, перемещение, переброс, бонус, roundtrip', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Клинок охотника';
    draft.slot = 'ring';
    draft.reactions = [
      {
        ...blankArtifactReaction('reaction-1'),
        name: 'Ожог',
        hook: 'hitWithAttack',
        effectKind: 'targetEffect',
        hasDamage: true,
        damageDice: '1d6',
        damageType: 'fire',
        conditions: ['poisoned'],
        durationKey: 'round1',
        pullEnabled: true,
        pullFeet: 10,
      },
      {
        ...blankArtifactReaction('reaction-2'),
        name: 'Толчок',
        hook: 'hitWithAttack',
        effectKind: 'moveTarget',
        moveKind: 'push',
        moveFeet: 10,
        saveEnabled: true,
        saveAbility: 'str',
        saveDc: '14',
      },
      {
        ...blankArtifactReaction('reaction-3'),
        name: 'Второй шанс',
        hook: 'missWithAttack',
        effectKind: 'rerollAttack',
        rerollBonus: 2,
        rerollAdvantage: true,
      },
      {
        ...blankArtifactReaction('reaction-4'),
        name: 'Прицел',
        hook: 'missWithAttack',
        effectKind: 'addAttackBonus',
        attackBonus: '1d6',
      },
      {
        ...blankArtifactReaction('reaction-5'),
        name: 'Ответ',
        hook: 'missedByAttack',
        effectKind: 'attackResponse',
        hasDamage: true,
        damageDice: '1d6',
        damageType: 'fire',
      },
      {
        ...blankArtifactReaction('reaction-6'),
        name: 'Кара',
        hook: 'critDealt',
        effectKind: 'targetEffect',
        hasDamage: true,
        damageDice: '1d6',
        damageType: 'fire',
        saveEnabled: true,
        saveAbility: 'con',
        saveDc: '14',
        saveHalf: true,
      },
    ];
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.mechanics.reactions).toEqual([
      {
        id: 'reaction-1',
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
        id: 'reaction-2',
        name: 'Толчок',
        hook: { kind: 'hitWithAttack' },
        effect: { kind: 'moveTarget', move: 'push', feet: 10, save: { ability: 'str', dc: 14 } },
      },
      {
        id: 'reaction-3',
        name: 'Второй шанс',
        hook: { kind: 'missWithAttack' },
        effect: { kind: 'rerollAttack', bonus: 2, advantage: true },
      },
      {
        id: 'reaction-4',
        name: 'Прицел',
        hook: { kind: 'missWithAttack' },
        effect: { kind: 'addAttackBonus', value: '1d6' },
      },
      {
        id: 'reaction-5',
        name: 'Ответ',
        hook: { kind: 'missedByAttack' },
        effect: { kind: 'attackResponse', damage: { dice: '1d6', damageType: 'fire' } },
      },
      {
        id: 'reaction-6',
        name: 'Кара',
        hook: { kind: 'critDealt' },
        effect: {
          kind: 'targetEffect',
          damage: { dice: '1d6', damageType: 'fire' },
          save: { ability: 'con', dc: 14, halfDamage: true },
        },
      },
    ]);
    const back = itemToDraft(item);
    expect(back.reactions[0]).toMatchObject({
      hook: 'hitWithAttack',
      effectKind: 'targetEffect',
      pullEnabled: true,
      pullFeet: 10,
    });
    expect(back.reactions[1]).toMatchObject({
      hook: 'hitWithAttack',
      effectKind: 'moveTarget',
      moveKind: 'push',
      moveFeet: 10,
      saveEnabled: true,
      saveDc: '14',
    });
    expect(back.reactions[2]).toMatchObject({
      hook: 'missWithAttack',
      effectKind: 'rerollAttack',
      rerollBonus: 2,
      rerollAdvantage: true,
    });
    expect(back.reactions[3]).toMatchObject({
      hook: 'missWithAttack',
      effectKind: 'addAttackBonus',
      attackBonus: '1d6',
    });
    expect(back.reactions[4]).toMatchObject({
      hook: 'missedByAttack',
      effectKind: 'attackResponse',
    });
    expect(back.reactions[5]).toMatchObject({
      hook: 'critDealt',
      effectKind: 'targetEffect',
      saveHalf: true,
    });
    expect(draftToItem(back)).toEqual(item);
  });

  it('реакции промаха и крита: перенаправление, перемещение, лечение, восстановление, roundtrip', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Амулет крита';
    draft.slot = 'neck';
    draft.charges = 2;
    draft.actions = [
      {
        ...blankArtifactAction('action-1'),
        name: 'Залп',
        kind: 'spell',
        usage: 'use',
        useMax: 1,
        useReset: 'long',
        spellKey: 'XPHB:Fireball',
      },
    ];
    draft.reactions = [
      {
        ...blankArtifactReaction('reaction-1'),
        name: 'Рикошет',
        hook: 'missWithAttack',
        effectKind: 'redirectAttack',
        redirectRadius: 15,
      },
      {
        ...blankArtifactReaction('reaction-2'),
        name: 'Рывок',
        hook: 'critDealt',
        effectKind: 'moveTarget',
        moveKind: 'pull',
        moveFeet: 15,
        saveEnabled: true,
        saveAbility: 'dex',
        saveDc: '13',
      },
      {
        ...blankArtifactReaction('reaction-3'),
        name: 'Исцеление',
        hook: 'critDealt',
        effectKind: 'heal',
        healAmount: '2d8',
      },
      {
        ...blankArtifactReaction('reaction-4'),
        name: 'Щит',
        hook: 'critDealt',
        effectKind: 'tempHp',
        tempHp: 7,
      },
      {
        ...blankArtifactReaction('reaction-5'),
        name: 'Заряд',
        hook: 'critDealt',
        effectKind: 'restoreResource',
        restoreResource: 'charges',
      },
      {
        ...blankArtifactReaction('reaction-6'),
        name: 'Использование',
        hook: 'critDealt',
        effectKind: 'restoreResource',
        restoreResource: 'use',
        restoreUse: 'action-1',
      },
    ];
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.mechanics.reactions).toEqual([
      {
        id: 'reaction-1',
        name: 'Рикошет',
        hook: { kind: 'missWithAttack' },
        effect: { kind: 'redirectAttack', radiusFeet: 15 },
      },
      {
        id: 'reaction-2',
        name: 'Рывок',
        hook: { kind: 'critDealt' },
        effect: { kind: 'moveTarget', move: 'pull', feet: 15, save: { ability: 'dex', dc: 13 } },
      },
      {
        id: 'reaction-3',
        name: 'Исцеление',
        hook: { kind: 'critDealt' },
        effect: { kind: 'heal', amount: '2d8' },
      },
      { id: 'reaction-4', name: 'Щит', hook: { kind: 'critDealt' }, effect: { kind: 'tempHp', amount: 7 } },
      {
        id: 'reaction-5',
        name: 'Заряд',
        hook: { kind: 'critDealt' },
        effect: { kind: 'restoreResource', resource: 'charges' },
      },
      {
        id: 'reaction-6',
        name: 'Использование',
        hook: { kind: 'critDealt' },
        effect: { kind: 'restoreResource', resource: 'use', use: 'action-1' },
      },
    ]);
    const back = itemToDraft(item);
    expect(back.reactions[0]).toMatchObject({ effectKind: 'redirectAttack', redirectRadius: 15 });
    expect(back.reactions[1]).toMatchObject({ effectKind: 'moveTarget', moveKind: 'pull', moveFeet: 15 });
    expect(back.reactions[2]).toMatchObject({ effectKind: 'heal', healAmount: '2d8' });
    expect(back.reactions[4]).toMatchObject({ effectKind: 'restoreResource', restoreResource: 'charges' });
    expect(back.reactions[5]).toMatchObject({
      effectKind: 'restoreResource',
      restoreResource: 'use',
      restoreUse: 'action-1',
    });
    expect(draftToItem(back)).toEqual(item);
  });

  it('реакции на спасброски: хуки 10–12, переброс/бонус/штраф/успех/провал, roundtrip', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Кольцо спасбросков';
    draft.slot = 'ring';
    draft.charges = 2;
    draft.reactions = [
      {
        ...blankArtifactReaction('reaction-1'),
        name: 'Стойкость',
        hook: 'saveFailed',
        hookAbility: 'dex',
        effectKind: 'rerollSave',
        usage: 'charges',
        chargeCost: 1,
      },
      {
        ...blankArtifactReaction('reaction-2'),
        name: 'Поддержка',
        hook: 'saveFailed',
        effectKind: 'saveBonus',
        saveModifier: '1d4',
      },
      {
        ...blankArtifactReaction('reaction-3'),
        name: 'Уклонение',
        hook: 'saveFailed',
        hookAbility: 'dex',
        effectKind: 'saveSuccess',
      },
      {
        ...blankArtifactReaction('reaction-4'),
        name: 'Щит',
        hook: 'allySaveFailed',
        radiusFeet: 10,
        hookAbility: 'dex',
        effectKind: 'takeDamage',
      },
      {
        ...blankArtifactReaction('reaction-5'),
        name: 'Помеха',
        hook: 'enemySavePassed',
        radiusFeet: 30,
        effectKind: 'savePenalty',
        saveModifier: '2',
      },
      {
        ...blankArtifactReaction('reaction-6'),
        name: 'Провал',
        hook: 'enemySavePassed',
        radiusFeet: 10,
        effectKind: 'saveFailure',
      },
    ];
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.mechanics.reactions).toEqual([
      {
        id: 'reaction-1',
        name: 'Стойкость',
        hook: { kind: 'saveFailed', ability: 'dex' },
        effect: { kind: 'rerollSave' },
        chargeCost: 1,
      },
      {
        id: 'reaction-2',
        name: 'Поддержка',
        hook: { kind: 'saveFailed' },
        effect: { kind: 'saveBonus', value: '1d4' },
      },
      {
        id: 'reaction-3',
        name: 'Уклонение',
        hook: { kind: 'saveFailed', ability: 'dex' },
        effect: { kind: 'saveSuccess' },
      },
      {
        id: 'reaction-4',
        name: 'Щит',
        hook: { kind: 'allySaveFailed', radiusFeet: 10, ability: 'dex' },
        effect: { kind: 'takeDamage' },
      },
      {
        id: 'reaction-5',
        name: 'Помеха',
        hook: { kind: 'enemySavePassed', radiusFeet: 30 },
        effect: { kind: 'savePenalty', value: 2 },
      },
      {
        id: 'reaction-6',
        name: 'Провал',
        hook: { kind: 'enemySavePassed', radiusFeet: 10 },
        effect: { kind: 'saveFailure' },
      },
    ]);
    const back = itemToDraft(item);
    expect(back.reactions[0]).toMatchObject({
      hook: 'saveFailed',
      hookAbility: 'dex',
      effectKind: 'rerollSave',
      usage: 'charges',
      chargeCost: 1,
    });
    expect(back.reactions[1]).toMatchObject({ hook: 'saveFailed', effectKind: 'saveBonus', saveModifier: '1d4' });
    expect(back.reactions[3]).toMatchObject({
      hook: 'allySaveFailed',
      radiusFeet: 10,
      hookAbility: 'dex',
      effectKind: 'takeDamage',
    });
    expect(back.reactions[4]).toMatchObject({
      hook: 'enemySavePassed',
      radiusFeet: 30,
      effectKind: 'savePenalty',
      saveModifier: '2',
    });
    expect(draftToItem(back)).toEqual(item);
  });

  it('реакции хуков 13–16: каст, зона контроля, смерть врага, падение союзника', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Кольцо хуков 13-16';
    draft.charges = 2;
    draft.reactions = [
      {
        ...blankArtifactReaction('reaction-1'),
        name: 'Разрыв',
        hook: 'enemySpellCast',
        radiusFeet: 60,
        effectKind: 'interruptSpell',
        saveDc: '15',
      },
      {
        ...blankArtifactReaction('reaction-2'),
        name: 'Поглощение',
        hook: 'enemySpellCast',
        radiusFeet: 30,
        effectKind: 'absorbSpell',
        absorbMode: 'restore',
        restoreResource: 'charges',
        usage: 'charges',
        chargeCost: 1,
      },
      {
        ...blankArtifactReaction('reaction-3'),
        name: 'Корни',
        hook: 'enemyLeavesReach',
        effectKind: 'stopMovement',
        saveEnabled: true,
        saveAbility: 'str',
        saveDc: '14',
      },
      {
        ...blankArtifactReaction('reaction-4'),
        name: 'Рывок',
        hook: 'enemyLeavesReach',
        effectKind: 'moveTarget',
        moveKind: 'pull',
      },
      {
        ...blankArtifactReaction('reaction-5'),
        name: 'Взрыв',
        hook: 'enemyDied',
        radiusFeet: 30,
        effectKind: 'burst',
        burstRadius: 15,
        damageDice: '2d6',
        damageType: 'fire',
        saveEnabled: true,
        saveAbility: 'dex',
        saveDc: '15',
        saveHalf: true,
        conditions: ['prone'],
        durationKey: 'round1',
      },
      {
        ...blankArtifactReaction('reaction-6'),
        name: 'Последний шанс',
        hook: 'allyDowned',
        radiusFeet: 30,
        effectKind: 'stayAtOneHp',
      },
    ];
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.mechanics.reactions).toEqual([
      {
        id: 'reaction-1',
        name: 'Разрыв',
        hook: { kind: 'enemySpellCast', radiusFeet: 60 },
        effect: { kind: 'interruptSpell', dc: 15 },
      },
      {
        id: 'reaction-2',
        name: 'Поглощение',
        hook: { kind: 'enemySpellCast', radiusFeet: 30 },
        effect: { kind: 'absorbSpell', restore: 'charges' },
        chargeCost: 1,
      },
      {
        id: 'reaction-3',
        name: 'Корни',
        hook: { kind: 'enemyLeavesReach' },
        effect: { kind: 'stopMovement', save: { ability: 'str', dc: 14 } },
      },
      {
        id: 'reaction-4',
        name: 'Рывок',
        hook: { kind: 'enemyLeavesReach' },
        effect: { kind: 'moveTarget', move: 'pull' },
      },
      {
        id: 'reaction-5',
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
        id: 'reaction-6',
        name: 'Последний шанс',
        hook: { kind: 'allyDowned', radiusFeet: 30 },
        effect: { kind: 'stayAtOneHp' },
      },
    ]);
    const back = itemToDraft(item);
    expect(back.reactions[0]).toMatchObject({
      hook: 'enemySpellCast',
      radiusFeet: 60,
      effectKind: 'interruptSpell',
      saveDc: '15',
    });
    expect(back.reactions[1]).toMatchObject({
      effectKind: 'absorbSpell',
      absorbMode: 'restore',
      restoreResource: 'charges',
      usage: 'charges',
      chargeCost: 1,
    });
    expect(back.reactions[3]).toMatchObject({
      hook: 'enemyLeavesReach',
      effectKind: 'moveTarget',
      moveKind: 'pull',
    });
    expect(back.reactions[4]).toMatchObject({
      hook: 'enemyDied',
      effectKind: 'burst',
      burstRadius: 15,
      damageDice: '2d6',
      conditions: ['prone'],
      saveHalf: true,
    });
    expect(draftToItem(back)).toEqual(item);

    const second = blankArtifactDraft();
    second.name = 'Кольцо хуков 15-16';
    second.reactions = [
      {
        ...blankArtifactReaction('reaction-1'),
        name: 'Поглощение',
        hook: 'enemySpellCast',
        radiusFeet: 30,
        effectKind: 'absorbSpell',
        absorbMode: 'tempHp',
        tempHp: 10,
      },
      {
        ...blankArtifactReaction('reaction-2'),
        name: 'Грань',
        hook: 'enemyDied',
        radiusFeet: 20,
        effectKind: 'empowerNextAttack',
        hasDamage: true,
        damageDice: '1d6',
        damageType: 'fire',
        powerAttackBonus: '1d4',
        powerAdvantage: true,
      },
      {
        ...blankArtifactReaction('reaction-3'),
        name: 'Поднять',
        hook: 'enemyDied',
        radiusFeet: 20,
        effectKind: 'summon',
        summonLibraryItemId: 'lib-wolf',
      },
      {
        ...blankArtifactReaction('reaction-4'),
        name: 'Спасение',
        hook: 'allyDowned',
        radiusFeet: 30,
        effectKind: 'heal',
        healAmount: '2d4',
      },
      {
        ...blankArtifactReaction('reaction-5'),
        name: 'Рывок',
        hook: 'allyDowned',
        radiusFeet: 30,
        effectKind: 'moveAlly',
      },
    ];
    expect(validateArtifactDraft(second)).toBeNull();
    const secondItem = draftToItem(second);
    expect(secondItem.mechanics.reactions?.[1]?.effect).toEqual({
      kind: 'empowerNextAttack',
      damage: { dice: '1d6', damageType: 'fire' },
      attackBonus: '1d4',
      advantage: true,
    });
    expect(draftToItem(itemToDraft(secondItem))).toEqual(secondItem);
  });

  it('валидация новых реакций: ДС, поглощение, волна, призыв, усиление', () => {
    const base = (
      hook: ReturnType<typeof blankArtifactReaction>['hook'],
      patch: Partial<ReturnType<typeof blankArtifactReaction>>
    ) => {
      const draft = blankArtifactDraft();
      draft.name = 'Тест';
      draft.reactions = [{ ...blankArtifactReaction('reaction-1'), name: 'Реакция', hook, ...patch }];
      return draft;
    };
    expect(validateArtifactDraft(base('enemySpellCast', { radiusFeet: 1, effectKind: 'interruptSpell' }))).toBe('reaction');
    expect(validateArtifactDraft(base('enemySpellCast', { effectKind: 'interruptSpell', saveDc: '31' }))).toBe('reaction');
    expect(
      validateArtifactDraft(base('enemySpellCast', { effectKind: 'absorbSpell', absorbMode: 'tempHp', tempHp: 0 }))
    ).toBe('reaction');
    expect(
      validateArtifactDraft(base('enemyLeavesReach', { effectKind: 'stopMovement', saveEnabled: true, saveDc: '99' }))
    ).toBe('reaction');
    expect(
      validateArtifactDraft(base('enemyLeavesReach', { effectKind: 'moveTarget', moveKind: 'push', moveFeet: 4 }))
    ).toBe('reaction');
    expect(validateArtifactDraft(base('enemyLeavesReach', { effectKind: 'moveTarget', moveKind: 'pull' }))).toBeNull();
    expect(
      validateArtifactDraft(base('enemyDied', { effectKind: 'burst', burstRadius: 10, damageDice: 'abc' }))
    ).toBe('reaction');
    expect(
      validateArtifactDraft(base('enemyDied', { effectKind: 'summon', summonLibraryItemId: '' }))
    ).toBe('reaction');
    expect(validateArtifactDraft(base('enemyDied', { effectKind: 'summon', summonLibraryItemId: 'lib-wolf' }))).toBeNull();
    expect(validateArtifactDraft(base('enemyDied', { effectKind: 'empowerNextAttack' }))).toBe('reaction');
    expect(
      validateArtifactDraft(
        base('enemyDied', { effectKind: 'empowerNextAttack', hasDamage: true, damageDice: '1d6', damageType: 'fire' })
      )
    ).toBeNull();
    expect(validateArtifactDraft(base('allyDowned', { effectKind: 'stayAtOneHp', radiusFeet: 1 }))).toBe('reaction');
    expect(validateArtifactDraft(base('allyDowned', { effectKind: 'moveAlly' }))).toBeNull();
  });

  it('валидация реакций атак и крита: значения и ограничения эффектов', () => {
    const base = (
      hook: ReturnType<typeof blankArtifactReaction>['hook'],
      patch: Partial<ReturnType<typeof blankArtifactReaction>>
    ) => {
      const draft = blankArtifactDraft();
      draft.name = 'Тест';
      draft.reactions = [
        {
          ...blankArtifactReaction('reaction-1'),
          name: 'Реакция',
          hook,
          ...patch,
        },
      ];
      return draft;
    };
    expect(
      validateArtifactDraft(base('hitWithAttack', { effectKind: 'targetEffect', hasDamage: true, damageDice: '1d6', damageType: 'fire' }))
    ).toBeNull();
    expect(validateArtifactDraft(base('hitWithAttack', { effectKind: 'targetEffect' }))).toBe('reaction');
    expect(
      validateArtifactDraft(
        base('hitWithAttack', {
          effectKind: 'targetEffect',
          hasDamage: true,
          damageDice: '1d6',
          damageType: 'fire',
          pullEnabled: true,
          pullFeet: 1,
        })
      )
    ).toBe('reaction');
    expect(
      validateArtifactDraft(
        base('critDealt', {
          effectKind: 'targetEffect',
          hasDamage: true,
          damageDice: '1d6',
          damageType: 'fire',
          pullEnabled: true,
        })
      )
    ).toBe('reaction');
    expect(validateArtifactDraft(base('hitWithAttack', { effectKind: 'moveTarget', moveKind: 'pull' }))).toBe('reaction');
    expect(validateArtifactDraft(base('hitWithAttack', { effectKind: 'moveTarget', moveKind: 'push', moveFeet: 4 }))).toBe('reaction');
    expect(validateArtifactDraft(base('missWithAttack', { effectKind: 'rerollAttack', rerollBonus: 31 }))).toBe('reaction');
    expect(validateArtifactDraft(base('missWithAttack', { effectKind: 'rerollAttack', rerollBonus: 0 }))).toBeNull();
    expect(validateArtifactDraft(base('missWithAttack', { effectKind: 'addAttackBonus', attackBonus: 'abc' }))).toBe('reaction');
    expect(validateArtifactDraft(base('missWithAttack', { effectKind: 'addAttackBonus', attackBonus: '0' }))).toBe('reaction');
    expect(validateArtifactDraft(base('missWithAttack', { effectKind: 'addAttackBonus', attackBonus: '5' }))).toBeNull();
    expect(validateArtifactDraft(base('missWithAttack', { effectKind: 'redirectAttack', redirectRadius: 1 }))).toBe('reaction');
    expect(validateArtifactDraft(base('critDealt', { effectKind: 'heal', healAmount: 'abc' }))).toBe('reaction');
    expect(validateArtifactDraft(base('critDealt', { effectKind: 'heal', healAmount: '1d8' }))).toBeNull();
    expect(validateArtifactDraft(base('critDealt', { effectKind: 'restoreResource', restoreResource: 'charges' }))).toBe('reaction');
    const withCharges = base('critDealt', { effectKind: 'restoreResource', restoreResource: 'charges' });
    withCharges.charges = 2;
    expect(validateArtifactDraft(withCharges)).toBeNull();
    expect(
      validateArtifactDraft(base('critDealt', { effectKind: 'restoreResource', restoreResource: 'use', restoreUse: '' }))
    ).toBe('reaction');

    expect(validateArtifactDraft(base('saveFailed', { effectKind: 'rerollSave', hookAbility: 'dex' }))).toBeNull();
    expect(validateArtifactDraft(base('saveFailed', { effectKind: 'saveBonus', saveModifier: '1d4' }))).toBeNull();
    expect(validateArtifactDraft(base('saveFailed', { effectKind: 'saveBonus', saveModifier: '0' }))).toBe('reaction');
    expect(validateArtifactDraft(base('saveFailed', { effectKind: 'saveSuccess' }))).toBeNull();
    expect(validateArtifactDraft(base('allySaveFailed', { effectKind: 'takeDamage', radiusFeet: 5 }))).toBeNull();
    expect(validateArtifactDraft(base('allySaveFailed', { effectKind: 'takeDamage', radiusFeet: 1 }))).toBe('reaction');
    expect(validateArtifactDraft(base('enemySavePassed', { effectKind: 'savePenalty', saveModifier: 'abc' }))).toBe('reaction');
    expect(validateArtifactDraft(base('enemySavePassed', { effectKind: 'saveFailure' }))).toBeNull();
    expect(validateArtifactDraft(base('enemySavePassed', { effectKind: 'saveSuccess' }))).toBe('reaction');
    expect(validateArtifactDraft(base('saveFailed', { effectKind: 'takeDamage' }))).toBe('reaction');
  });

  it('редактирование: itemToDraft сохраняет ключ и восстанавливает фильтры', () => {
    const item: ItemDef = {
      key: 'CUSTOM:Старый',
      name: 'Старый',
      source: 'CUSTOM',
      rarity: 'rare',
      slot: 'head',
      description: 'Описание',
      mechanics: {
        effects: [
          {
            modifiers: [
              { target: 'save', mode: 'add', value: 2, filter: { ability: 'wis' } },
              { target: 'attack', mode: 'add', value: 1, filter: { weapon: true, attackType: 'melee' } },
              { target: 'check', mode: 'advantage', filter: { skill: 'perception' } },
              { target: 'damage', mode: 'immunity', filter: { damageType: 'poison' } },
              { target: 'damage', mode: 'add', value: '1d6fire', filter: { weapon: false } },
              { target: 'damage', mode: 'add', value: '2slashing', filter: { weapon: true } },
              { target: 'damage', mode: 'add', value: '1d4' },
            ],
          },
        ],
      },
    };
    const draft = itemToDraft(item);
    expect(draft.key).toBe('CUSTOM:Старый');
    expect(draft.slot).toBe('head');
    expect(draft.modifiers[0]).toMatchObject({ target: 'save', saveAbility: 'wis', value: '2' });
    expect(draft.modifiers[1]).toMatchObject({ target: 'attack', attackKind: 'weapon', attackRange: 'melee' });
    expect(draft.modifiers[2]).toMatchObject({ target: 'check', checkKind: 'skill', checkSkill: 'perception' });
    expect(draft.modifiers[3]).toMatchObject({ target: 'damageDefense', mode: 'immunity', damageType: 'poison' });
    expect(draft.modifiers[4]).toMatchObject({
      target: 'damageBonus',
      mode: 'add',
      value: '1d6',
      damageType: 'fire',
      attackKind: 'spell',
    });
    expect(draft.modifiers[5]).toMatchObject({
      target: 'damageBonus',
      mode: 'add',
      value: '2',
      damageType: 'slashing',
      attackKind: 'weapon',
    });
    expect(draft.modifiers[6]).toMatchObject({ target: 'damageBonus', mode: 'add', value: '1d4', damageType: '' });
    expect(draftToItem(draft)).toEqual(item);
  });

  it('реакция комбинирует несколько эффектов: на себя и на атакующего', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Шляпа-комбо';
    const selfEffect = {
      ...blankArtifactReactionEffect('hitByAttack', 'applyEffect'),
      modifiers: [{ target: 'ac' as const, mode: 'add' as const, value: '5' }],
      durationKey: 'attack',
    };
    const attackerEffect = {
      ...blankArtifactReactionEffect('hitByAttack', 'attackResponse'),
      hasDamage: true,
      damageDice: '1d6',
      damageType: 'fire',
      conditions: ['blinded' as const],
      durationKey: 'round1',
    };
    draft.reactions = [
      {
        ...blankArtifactReaction('reaction-1'),
        name: 'Комбо',
        ...withReactionEffects([selfEffect, attackerEffect]),
      },
    ];
    expect(reactionEffectTarget('hitByAttack', 'applyEffect')).toBe('self');
    expect(reactionEffectTarget('hitByAttack', 'attackResponse')).toBe('attacker');
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.mechanics.reactions?.[0]?.effects).toEqual([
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
    ]);
    expect(item.mechanics.reactions?.[0]?.effect).toBeUndefined();
    const back = itemToDraft(item);
    expect(reactionDraftEffects(back.reactions[0]!).map((effect) => effect.effectKind)).toEqual([
      'applyEffect',
      'attackResponse',
    ]);
    expect(draftToItem(back)).toEqual(item);

    const tooMany = {
      ...blankArtifactReaction('reaction-1'),
      name: 'Много',
      ...withReactionEffects([selfEffect, attackerEffect, selfEffect, attackerEffect, attackerEffect]),
    };
    expect(validateArtifactDraft({ ...draft, reactions: [tooMany] })).toBe('reaction');
  });
});

describe('кастомное оружие в конструкторе', () => {
  it('меч +2: оружие, бонус, магия и порог крита переживают draft ↔ item', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Меч +2';
    draft.slot = 'held';
    draft.weaponKey = 'XPHB:Longsword';
    draft.weaponBonus = 2;
    draft.weaponMagic = true;
    draft.weaponCritThreshold = 19;
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.slot).toBe('held');
    expect(item.weapon).toEqual({ weaponKey: 'XPHB:Longsword', bonus: 2, magic: true, critThreshold: 19 });
    const back = itemToDraft(item);
    expect(back.weaponKey).toBe('XPHB:Longsword');
    expect(back.weaponBonus).toBe(2);
    expect(back.weaponMagic).toBe(true);
    expect(back.weaponCritThreshold).toBe(19);
  });

  it('бросковый режим/возврат и оружейные фильтры модификаторов (тип цели, крит)', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Молот гигантов';
    draft.slot = 'held';
    draft.weaponKey = 'XPHB:Warhammer';
    draft.weaponBonus = 3;
    draft.weaponThrownNormal = 20;
    draft.weaponThrownLong = 60;
    draft.weaponReturning = true;
    draft.modifiers = [
      {
        ...blankArtifactModifier(),
        target: 'damageBonus',
        mode: 'add',
        value: '2d8',
        damageType: 'force',
        attackKind: 'weapon',
        attackRange: 'ranged',
        targetTypeMode: 'only',
        targetTypes: ['giant'],
      },
      {
        ...blankArtifactModifier(),
        target: 'damageBonus',
        mode: 'add',
        value: '14',
        damageType: 'bludgeoning',
        critMode: 'nat20',
        targetTypeMode: 'only',
        targetTypes: ['construct'],
      },
    ];
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.weapon).toEqual({
      weaponKey: 'XPHB:Warhammer',
      bonus: 3,
      magic: true,
      thrown: { normal: 20, long: 60 },
      returning: true,
    });
    expect(item.mechanics.effects?.[0]?.modifiers).toEqual([
      {
        target: 'damage',
        mode: 'add',
        value: '2d8force',
        filter: { weapon: true, weaponKey: 'XPHB:Warhammer', attackType: 'ranged', targetTypes: ['giant'] },
      },
      {
        target: 'damage',
        mode: 'add',
        value: '14bludgeoning',
        filter: { weapon: true, weaponKey: 'XPHB:Warhammer', targetTypes: ['construct'], nat20: true },
      },
    ]);
    const back = itemToDraft(item);
    expect(back.modifiers[0]?.targetTypeMode).toBe('only');
    expect(back.modifiers[0]?.targetTypes).toEqual(['giant']);
    expect(back.modifiers[1]?.critMode).toBe('nat20');
    expect(back.weaponThrownNormal).toBe(20);
    expect(back.weaponReturning).toBe(true);
    expect(draftToItem(back)).toEqual(item);
  });

  it('оружие требует слот held, а оружейные фильтры без оружия запрещены', () => {
    const ring = blankArtifactDraft();
    ring.name = 'Кольцо';
    ring.slot = 'ring';
    ring.weaponKey = 'XPHB:Longsword';
    expect(validateArtifactDraft(ring)).toBe('weapon');

    const critRing = blankArtifactDraft();
    critRing.name = 'Кольцо';
    critRing.slot = 'ring';
    critRing.modifiers = [
      { ...blankArtifactModifier(), target: 'damageBonus', mode: 'add', value: '1', critMode: 'crit' },
    ];
    expect(validateArtifactDraft(critRing)).toBe('modifier');

    const returningWithoutThrown = blankArtifactDraft();
    returningWithoutThrown.name = 'Молот';
    returningWithoutThrown.slot = 'held';
    returningWithoutThrown.weaponKey = 'XPHB:Warhammer';
    returningWithoutThrown.weaponReturning = true;
    expect(validateArtifactDraft(returningWithoutThrown)).toBe('weapon');
  });

  it('пустой черновик с одним оружием валиден', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Меч';
    draft.slot = 'held';
    draft.weaponKey = 'XPHB:Longsword';
    expect(validateArtifactDraft(draft)).toBeNull();
  });

  it('свет и характеристика оружия переживают draft ↔ item; валидация света', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Меч мудреца';
    draft.slot = 'held';
    draft.weaponKey = 'XPHB:Longsword';
    draft.weaponAttackAbility = 'int';
    draft.lightBright = 20;
    draft.lightDim = 20;
    draft.lightSunlight = true;
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.weapon?.attackAbility).toBe('int');
    expect(item.mechanics.effects?.[0]?.light).toEqual({ bright: 20, dim: 20, sunlight: true });
    const back = itemToDraft(item);
    expect(back.weaponAttackAbility).toBe('int');
    expect(back.lightBright).toBe(20);
    expect(back.lightDim).toBe(20);
    expect(back.lightSunlight).toBe(true);
    expect(draftToItem(back)).toEqual(item);

    // Тусклый свет без яркого радиуса — ошибка; предмет только со светом не пустой.
    expect(validateArtifactDraft({ ...draft, lightBright: 0, lightDim: 10 })).toBe('light');
    const lamp = blankArtifactDraft();
    lamp.name = 'Фонарь';
    lamp.lightBright = 20;
    lamp.lightDim = 20;
    expect(validateArtifactDraft(lamp)).toBeNull();
    expect(draftToItem(lamp).mechanics.effects?.[0]?.light).toEqual({ bright: 20, dim: 20 });
  });

  it('иконка оружия и доп. урон формулой переживают draft ↔ item; битые значения отклоняются', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Громовой меч';
    draft.slot = 'held';
    draft.weaponKey = 'XPHB:Longsword';
    draft.weaponIcon = 2;
    draft.weaponExtraDamage = '1d8thunder';
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.weapon?.icon).toBe(2);
    expect(item.weapon?.extraDamage).toBe('1d8thunder');
    const back = itemToDraft(item);
    expect(back.weaponIcon).toBe(2);
    expect(back.weaponExtraDamage).toBe('1d8thunder');
    expect(draftToItem(back)).toEqual(item);

    expect(validateArtifactDraft({ ...draft, weaponExtraDamage: 'bad' })).toBe('weapon');
    expect(validateArtifactDraft({ ...draft, weaponIcon: 4 as 1 | 2 | 3 })).toBe('weapon');
  });

  it('магические атаки включаются чекбоксом (magic) и не зависят от бонуса +N', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Меч +2';
    draft.slot = 'held';
    draft.weaponKey = 'XPHB:Longsword';
    draft.weaponBonus = 2;
    draft.weaponMagic = false;
    const plain = draftToItem(draft);
    expect(plain.weapon?.bonus).toBe(2);
    expect(plain.weapon?.magic).toBeUndefined();
    expect(itemToDraft(plain).weaponMagic).toBe(false);

    draft.weaponMagic = true;
    const magic = draftToItem(draft);
    expect(magic.weapon?.magic).toBe(true);
    expect(itemToDraft(magic).weaponMagic).toBe(true);
  });

  it('on-hit райдеры: условия крит/тип цели/bloodied и эффекты переживают draft ↔ item', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Клинок охотника';
    draft.slot = 'held';
    draft.weaponKey = 'XPHB:Longsword';
    draft.charges = 3;
    draft.onHit = [
      {
        ...blankArtifactOnHit('onhit-1'),
        name: 'Кровавый крит',
        critMode: 'nat20',
        bloodied: true,
        charges: 1,
        heal: '2d6',
        pushFeet: 10,
        damageDice: '1d8',
        damageType: 'thunder',
      },
      {
        ...blankArtifactOnHit('onhit-2'),
        name: 'Кара нежити',
        targetTypeMode: 'only',
        targetTypes: ['undead'],
        saveEnabled: true,
        saveAbility: 'wis',
        saveDc: 15,
        saveConditions: ['frightened'],
        saveDurationRounds: 10,
      },
    ];
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.onHit?.[0]).toMatchObject({
      id: 'onhit-1',
      name: 'Кровавый крит',
      charges: [1],
      condition: { crit: 'nat20', bloodied: true },
      heal: '2d6',
      pushFeet: 10,
      damage: { dice: '1d8', damageType: 'thunder' },
    });
    expect(item.onHit?.[1]).toMatchObject({
      id: 'onhit-2',
      condition: { targetTypes: ['undead'] },
      save: {
        ability: 'wis',
        dc: 15,
        onFail: { duration: { type: 'rounds', rounds: 10 }, conditions: ['frightened'] },
      },
    });
    const back = itemToDraft(item);
    expect(back.onHit[0]).toMatchObject({
      name: 'Кровавый крит',
      critMode: 'nat20',
      bloodied: true,
      charges: 1,
      heal: '2d6',
      pushFeet: 10,
      damageDice: '1d8',
      damageType: 'thunder',
    });
    expect(back.onHit[1]).toMatchObject({
      targetTypeMode: 'only',
      targetTypes: ['undead'],
      saveEnabled: true,
      saveAbility: 'wis',
      saveDc: 15,
      saveConditions: ['frightened'],
      saveDurationRounds: 10,
    });
    expect(draftToItem(back)).toEqual(item);
  });

  it('on-hit райдеры требуют оружие; заряды — не больше пула; эффект обязателен', () => {
    const ring = blankArtifactDraft();
    ring.name = 'Кольцо';
    ring.slot = 'ring';
    ring.onHit = [{ ...blankArtifactOnHit('onhit-1'), heal: '1d6' }];
    expect(validateArtifactDraft(ring)).toBe('onHit');

    const sword = blankArtifactDraft();
    sword.name = 'Меч';
    sword.slot = 'held';
    sword.weaponKey = 'XPHB:Longsword';
    sword.onHit = [{ ...blankArtifactOnHit('onhit-1'), heal: '1d6', charges: 1 }];
    expect(validateArtifactDraft(sword)).toBe('onHit');
    sword.charges = 1;
    expect(validateArtifactDraft(sword)).toBeNull();

    sword.onHit = [{ ...blankArtifactOnHit('onhit-1'), damageDice: '' }];
    expect(validateArtifactDraft(sword)).toBe('onHit');
    sword.onHit = [{ ...blankArtifactOnHit('onhit-1'), heal: 'bad' }];
    expect(validateArtifactDraft(sword)).toBe('onHit');

    sword.onHit = [{ ...blankArtifactOnHit('onhit-1'), pullFeet: 15 }];
    expect(validateArtifactDraft(sword)).toBeNull();
    const pulled = draftToItem(sword);
    expect(pulled.onHit?.[0]).toMatchObject({ pullFeet: 15 });
    expect(itemToDraft(pulled).onHit[0]?.pullFeet).toBe(15);
    sword.onHit = [{ ...blankArtifactOnHit('onhit-1'), pullFeet: 15, pushFeet: 10 }];
    expect(validateArtifactDraft(sword)).toBe('onHit');
  });

  it('триггеры предмета: draft ↔ item, адаптеры редактора и валидация', () => {
    const draft = blankArtifactDraft();
    draft.name = 'Кольцо триггеров';
    draft.slot = 'ring';
    draft.charges = 3;
    const trigger = {
      id: 't1',
      name: 'Кара',
      trigger: 'saveFailed' as const,
      triggerAbility: 'dex' as const,
      radiusFeet: 10,
      side: 'hostile' as const,
      chargeCost: 1,
      oncePerTurn: true,
      save: { ability: 'con' as const },
      dc: 13,
      damage: { dice: '2d6', types: ['fire'] },
      effects: [{ condition: 'poisoned' as const, duration: { type: 'rounds' as const, rounds: 2 } }],
      selfEffects: [{ condition: 'invisible' as const, duration: { type: 'rounds' as const, rounds: 1 } }],
      tempHp: '1d6',
      force: { kind: 'push' as const, feet: 10 },
    };
    draft.triggers = [trigger];
    expect(validateArtifactDraft(draft)).toBeNull();
    const item = draftToItem(draft);
    expect(item.mechanics.triggers).toEqual([trigger]);
    const back = itemToDraft(item);
    expect(back.triggers).toEqual([trigger]);
    const action = triggerToAction(trigger);
    expect(action.ability).toMatchObject({
      trigger: 'saveFailed',
      triggerAbility: 'dex',
      radius: 10,
      side: 'hostile',
      chargeCost: 1,
      oncePerTurn: true,
      tempHp: '1d6',
    });
    expect(actionToTrigger(action)).toEqual(trigger);

    draft.triggers = [{ ...trigger, chargeCost: 5 }];
    expect(validateArtifactDraft(draft)).toBe('trigger');
    draft.triggers = [{ ...trigger, damage: undefined, effects: undefined, selfEffects: undefined, tempHp: undefined, force: undefined }];
    expect(validateArtifactDraft(draft)).toBe('trigger');
    draft.triggers = [{ ...trigger, triggerAbility: 'wis', trigger: 'takeDamage' }];
    expect(validateArtifactDraft(draft)).toBe('trigger');
  });
});
