import { describe, expect, it } from 'vitest';
import type { ItemDef } from 'shared/domain';
import {
  ARTIFACT_MODIFIER_TARGETS,
  artifactModesFor,
  blankArtifactDraft,
  blankArtifactModifier,
  draftToItem,
  draftToModifier,
  itemToDraft,
  validateArtifactDraft,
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
});
