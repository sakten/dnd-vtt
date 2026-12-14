import { describe, expect, it } from 'vitest';
import spellsRaw from '../data/spells.json';
import type { AutomationEffect } from '../domain/automation';
import type { TriggerEvent } from '../domain/effects';
import { automationForSpell } from './automation';
import { materializeSpell } from '../automation';
import type { SpellDef } from './automation';
import type { Spell as SpellMeta } from './spells';

/**
 * Поведенческий замок спеков (R16): проверяет не равенство билдерам, а правильность
 * механики на реальных данных через боевой путь `automationForSpell` (канонические
 * записи: meta + automation). Ожидания — RAW, а не текущий код.
 */
const SPELLS: SpellDef[] = (spellsRaw as unknown as { spells: SpellMeta[] }).spells.map((spell) =>
  materializeSpell(spell)
);
const find = (key: string): SpellDef => {
  const spell = SPELLS.find((s) => s.key === key);
  if (!spell) throw new Error(`нет заклинания ${key}`);
  return spell;
};
const trigger = (e: AutomationEffect | undefined, on: TriggerEvent) => (e?.triggers ?? []).find((t) => t.on === on);

describe('поведение спеков (RAW, реальные данные)', () => {
  it('Command: halt — скорость 0 и запрет действий; grovel — ещё и prone; approach — без обоих', () => {
    const spell = find('XPHB:Command');
    const halt = automationForSpell(spell, { variant: 'halt' });
    const haltEffect = halt.effects?.[0];
    expect(halt.save).toEqual({ ability: 'wis' });
    expect(halt.excludeCreatureTypes).toEqual(['undead']);
    expect(haltEffect?.targets).toBe(1);
    expect(haltEffect?.duration).toEqual({ type: 'endOfTurn', of: 'target' });
    expect(haltEffect?.restrictions).toEqual({ noActions: true, noBonus: true });
    expect(haltEffect?.modifiers).toEqual([{ target: 'speed', mode: 'multiply', value: 0 }]);
    expect(haltEffect?.conditions).toBeUndefined();

    const grovel = automationForSpell(spell, { variant: 'grovel' }).effects?.[0];
    expect(grovel?.conditions).toEqual(['prone']);
    expect(grovel?.modifiers).toHaveLength(1);

    const approach = automationForSpell(spell, { variant: 'approach' }).effects?.[0];
    expect(approach?.modifiers).toEqual([]);
    expect(approach?.conditions).toBeUndefined();
  });

  it("Dragon's Breath: действие-выдох — спас DEX, область из данных, тип из выбора", () => {
    const spell = find("XPHB:Dragon's Breath");
    const def = automationForSpell(spell, { castLevel: 2, variant: 'cold' });
    const action = def.effects?.[0]?.actions?.[0];
    expect(def.effects?.[0]?.variant).toBe('cold');
    expect(action).toMatchObject({ cost: 'action' });
    expect(action?.def?.resolution).toBe('save');
    expect(action?.def?.save).toEqual({ ability: 'dex', half: true });
    expect(action?.def?.area).toEqual({ shape: 'cone', size: 15 });
    expect(action?.def?.targeting).toEqual({ kind: 'area', area: { shape: 'cone', size: 15 }, range: 15 });
    expect(action?.def?.damage?.types).toEqual(['cold']);
    expect(action?.def?.damage?.dice).toMatch(/^\d+d\d+$/);
  });

  it('Fire Shield: warm — сопротивление холоду и ответ огнём; chill — наоборот', () => {
    const spell = find('XPHB:Fire Shield');
    const warm = automationForSpell(spell, { variant: 'warm' }).effects?.[0];
    expect(warm?.modifiers).toEqual([
      { target: 'damage', mode: 'resistance', value: 0, filter: { damageType: 'cold' } },
    ]);
    expect(trigger(warm, 'damaged')?.damage).toEqual({
      to: 'source',
      damageType: 'fire',
      dice: '2d8',
      meleeOnly: true,
    });

    const chill = automationForSpell(spell, { variant: 'chill' }).effects?.[0];
    expect(chill?.modifiers).toEqual([
      { target: 'damage', mode: 'resistance', value: 0, filter: { damageType: 'fire' } },
    ]);
    expect(trigger(chill, 'damaged')?.damage).toEqual({
      to: 'source',
      damageType: 'cold',
      dice: '2d8',
      meleeOnly: true,
    });
  });

  it('Protection from Energy: сопротивление выбранному типу, концентрация', () => {
    const spell = find('XPHB:Protection from Energy');
    const def = automationForSpell(spell, { variant: 'thunder' });
    expect(def.concentration).toBe(true);
    expect(def.effects?.[0]?.variant).toBe('thunder');
    expect(def.effects?.[0]?.modifiers).toEqual([
      { target: 'damage', mode: 'resistance', value: 0, filter: { damageType: 'thunder' } },
    ]);
  });

  it('Spirit Shroud: аура 10 фт — −10 скорости и шаг типа с апкастом каждые 2 круга', () => {
    const spell = find('TCE:Spirit Shroud');
    const base = automationForSpell(spell, { castLevel: 3, variant: 'necrotic' });
    expect(base.zone?.area).toEqual({ shape: 'sphere', size: 10 });
    expect(base.zone?.origin).toBe('self');
    expect(base.zone?.anchor).toBe('source');
    expect(base.zone?.side).toBe('hostile');
    const aura = base.zone?.aura?.effects?.[0];
    expect(aura?.modifiers).toEqual([{ target: 'speed', mode: 'add', value: -10 }]);
    expect(trigger(aura, 'damaged')?.extraDamage).toEqual({ dice: '1d8', damageType: 'necrotic', from: 'source' });

    // Апкаст: выше 3 круга каждые два уровня +1к8 (5 → 2d8, 7 → 3d8).
    expect(
      trigger(automationForSpell(spell, { castLevel: 5, variant: 'radiant' }).zone?.aura?.effects?.[0], 'damaged')?.extraDamage
    ).toEqual({ dice: '2d8', damageType: 'radiant', from: 'source' });
    expect(
      trigger(automationForSpell(spell, { castLevel: 7 }).zone?.aura?.effects?.[0], 'damaged')?.extraDamage?.dice
    ).toBe('3d8');
    // Без выбора — первый тип варианта.
    expect(automationForSpell(spell, { castLevel: 3 }).zone?.aura?.effects?.[0]?.variant).toBe('cold');
  });

  it('Spirit Guardians: выбор урона (излучение/некротика) во всех частях', () => {
    const spell = find('XPHB:Spirit Guardians');
    // Без выбора — излучение (добрый/нейтральный кастер).
    expect(automationForSpell(spell).damage?.types).toEqual(['radiant']);
    const necrotic = automationForSpell(spell, { variant: 'necrotic' });
    expect(necrotic.damage?.types).toEqual(['necrotic']);
    expect(necrotic.zone?.triggers?.enter?.damage?.types).toEqual(['necrotic']);
    expect(necrotic.zone?.triggers?.startOfTurn?.damage?.types).toEqual(['necrotic']);
  });

  it('Destructive Wave: составной урон (гром + тип выбора), prone при провале', () => {
    const spell = find('XPHB:Destructive Wave');
    const radiant = automationForSpell(spell, { variant: 'radiant' });
    expect(radiant.save).toEqual({ ability: 'con', half: true });
    expect(radiant.damage).toEqual({ dice: '5d6thunder + 5d6radiant', types: ['thunder', 'radiant'] });
    expect(radiant.effects?.[0]?.conditions).toEqual(['prone']);
    expect(automationForSpell(spell, { variant: 'necrotic' }).damage).toEqual({
      dice: '5d6thunder + 5d6necrotic',
      types: ['thunder', 'necrotic'],
    });
    // Без выбора — тип по умолчанию (излучение).
    expect(automationForSpell(spell).damage?.types).toEqual(['thunder', 'radiant']);
  });

  it('Wall of Fire: полоса 60×10 / кольцо r10, 5d8 огнём (+1d8/круг), мгла и триггеры', () => {
    const spell = find('XPHB:Wall of Fire');
    const vertical = automationForSpell(spell, { variant: 'vertical' });
    expect(vertical.zone?.area).toEqual({ shape: 'line', size: 60, width: 10 });
    expect(vertical.zone?.origin).toBe('point');
    expect(vertical.zone?.enterOncePerTurn).toBe(true);
    expect(vertical.damage).toEqual({ dice: '5d8fire', types: ['fire'] });
    expect(vertical.zone?.triggers?.enter?.save).toEqual({ ability: 'dex', half: true });
    expect(vertical.zone?.triggers?.enter?.damage).toEqual({ dice: '5d8fire', types: ['fire'] });
    expect(vertical.zone?.triggers?.endOfTurn?.damage).toEqual({ dice: '5d8fire', types: ['fire'] });
    expect(vertical.zone?.flags).toEqual({ obscured: 'heavy' });
    // Кольцо: внешний радиус 10, свободная середина 5; апкаст +1d8/круг.
    expect(automationForSpell(spell, { variant: 'ring' }).zone?.area).toEqual({ shape: 'ring', size: 10, inner: 5 });
    expect(automationForSpell(spell, { castLevel: 6, variant: 'vertical' }).damage?.dice).toBe('7d8fire');
  });

  it('Wall of Sand: слепота и ×3 движение в мгле, вариант — подпись при выборе', () => {
    const spell = find('XGE:Wall of Sand');
    const horizontal = automationForSpell(spell, { variant: 'horizontal' });
    expect(horizontal.zone?.area).toEqual({ shape: 'line', size: 30, width: 10 });
    expect(horizontal.zone?.flags).toEqual({ obscured: 'heavy', movementCost: 3 });
    expect(horizontal.zone?.aura?.effects?.[0]?.conditions).toEqual(['blinded']);
    expect(horizontal.zone?.aura?.effects?.[0]?.variant).toBe('horizontal');
    expect(automationForSpell(spell).zone?.aura?.effects?.[0]?.variant).toBeUndefined();
  });

  it('Wall of Ice: секции с HP, лист холода и литеральные шаги апкаста (+2к6/+1к6)', () => {
    const spell = find('XPHB:Wall of Ice');
    const def = automationForSpell(spell, { variant: 'wall' });
    expect(def.zone?.wall?.hp).toBe(30);
    expect(def.zone?.wall?.ac).toBe(12);
    expect(def.zone?.wall?.immunities).toEqual(['cold', 'poison', 'psychic']);
    expect(def.zone?.wall?.vulnerabilities).toEqual(['fire']);
    expect(def.zone?.wall?.breach?.save).toEqual({ ability: 'con', half: true });
    expect(def.damage).toEqual({ dice: '10d6cold', types: ['cold'] });
    expect(def.zone?.wall?.breach?.damage).toEqual({ dice: '5d6cold', types: ['cold'] });
    const up = automationForSpell(spell, { castLevel: 8, variant: 'wall' });
    expect(up.damage?.dice).toBe('14d6cold');
    expect(up.zone?.wall?.breach?.damage?.dice).toBe('7d6cold');
    expect(automationForSpell(spell, { variant: 'ring' }).zone?.area).toEqual({ shape: 'ring', size: 10, inner: 9 });
  });

  it('Wall of Light: полоса 60×5, свет 120, урон конца хода и луч с сокращением', () => {
    const spell = find('XGE:Wall of Light');
    const def = automationForSpell(spell, { variant: 'vertical' });
    expect(def.zone?.area).toEqual({ shape: 'line', size: 60, width: 5 });
    expect(def.zone?.light).toEqual({ bright: 120, dim: 120 });
    expect(def.zone?.flags).toEqual({ blocksLineOfSight: true });
    expect(def.effects?.[0]?.conditions).toEqual(['blinded']);
    expect(def.effects?.[0]?.duration).toEqual({ type: 'untilSave', ability: 'con', dc: 0, timing: 'end' });
    expect(def.zone?.triggers?.endOfTurn?.damage).toEqual({ dice: '4d8radiant', types: ['radiant'] });
    const beam = def.zone?.actions?.[0];
    expect(beam?.shrinkFeet).toBe(10);
    expect(beam?.def?.name).toBe('Луч света');
    expect(beam?.def?.count).toBe(1);
    expect(beam?.def?.attack).toEqual({ rangeType: 'ranged' });
    expect(beam?.def?.targeting).toEqual({ kind: 'creature', range: 60, from: 'origin' });
    expect(beam?.def?.damage).toEqual({ dice: '4d8radiant', types: ['radiant'] });
    // Апкаст +1d8 всем частям: появление, конец хода, луч.
    const up = automationForSpell(spell, { castLevel: 7, variant: 'vertical' });
    expect(up.damage?.dice).toBe('6d8radiant');
    expect(up.zone?.triggers?.endOfTurn?.damage?.dice).toBe('6d8radiant');
    expect(up.zone?.actions?.[0]?.def?.damage?.dice).toBe('6d8radiant');
  });

  it('Eyebite: три действия на выбор, метка спасшимся, сон снимается уроном', () => {
    const spell = find('XPHB:Eyebite');
    const def = automationForSpell(spell, { variant: 'sickened' });
    expect(def.save).toEqual({ ability: 'wis' });
    expect(def.targeting).toEqual({ kind: 'creature', range: 60 });
    const carrier = def.effects?.[0];
    expect(carrier?.to).toBe('self');
    expect(carrier?.actions?.map((a) => a.id)).toEqual(['eyebite:asleep', 'eyebite:panicked', 'eyebite:sickened']);
    const asleep = carrier?.actions?.[0]?.def;
    expect(asleep?.save).toEqual({ ability: 'wis' });
    expect(asleep?.effects?.[0]?.conditions).toEqual(['unconscious']);
    expect(trigger(asleep?.effects?.[0], 'damaged')?.endEffect).toBe(true);
    const mark = def.effects?.[1];
    expect(mark?.conditions).toEqual(['poisoned']);
    expect(mark?.markSaved).toBe(true);
    expect(mark?.triggers).toBeUndefined();
    const asleepDef = automationForSpell(spell, { variant: 'asleep' });
    expect(asleepDef.effects?.[1]?.conditions).toEqual(['unconscious']);
    expect(trigger(asleepDef.effects?.[1], 'damaged')?.endEffect).toBe(true);
  });

  it('Bestow Curse: режимы и длительность по кругу (10 раундов / 100 / постоянно)', () => {
    const spell = find('XPHB:Bestow Curse');
    const base = automationForSpell(spell, { castLevel: 3, variant: 'checks-dex' });
    expect(base.concentration).toBe(true);
    expect(base.maxRounds).toBe(10);
    expect(base.effects?.[0]?.duration).toEqual({ type: 'concentration' });
    expect(base.effects?.[0]?.modifiers).toEqual([
      { target: 'check', mode: 'disadvantage', filter: { ability: 'dex' } },
      { target: 'save', mode: 'disadvantage', filter: { ability: 'dex' } },
    ]);
    const lvl4 = automationForSpell(spell, { castLevel: 4, variant: 'attacks' });
    expect(lvl4.maxRounds).toBe(100);
    expect(lvl4.effects?.[0]?.modifiers).toEqual([
      { target: 'attack', mode: 'disadvantage', filter: { direction: 'against' } },
    ]);
    const lvl5 = automationForSpell(spell, { castLevel: 5, variant: 'dodge' });
    expect(lvl5.concentration).toBeUndefined();
    expect(lvl5.maxRounds).toBeNull();
    expect(lvl5.effects?.[0]?.duration).toEqual({ type: 'permanent' });
    expect(lvl5.effects?.[0]?.turnDodge).toEqual({ ability: 'wis' });
    expect(trigger(automationForSpell(spell, { castLevel: 3, variant: 'necrotic' }).effects?.[0], 'damaged')?.extraDamage).toEqual({
      dice: '1d8',
      damageType: 'necrotic',
      from: 'source',
    });
    // Без выбора — проверки Силы.
    expect(automationForSpell(spell, { castLevel: 3 }).effects?.[0]?.modifiers?.[0]).toEqual({
      target: 'check',
      mode: 'disadvantage',
      filter: { ability: 'str' },
    });
  });

  it('Armor of Agathys: врем. HP и ответный холод растут на +5 за круг', () => {
    const spell = find('XPHB:Armor of Agathys');
    const base = automationForSpell(spell, { castLevel: 1 }).effects?.[0];
    expect(base?.tempHp).toBe(5);
    expect(trigger(base, 'damaged')?.damage).toEqual({
      to: 'source',
      damageType: 'cold',
      amount: 5,
      meleeOnly: true,
      requiresTempHp: true,
    });
    const up = automationForSpell(spell, { castLevel: 3 }).effects?.[0];
    expect(up?.tempHp).toBe(15);
    expect(trigger(up, 'damaged')?.damage).toEqual({
      to: 'source',
      damageType: 'cold',
      amount: 15,
      meleeOnly: true,
      requiresTempHp: true,
    });
  });

  it('Invisibility: цели по кругу, обрыв атакой/кастом; Greater — без обрыва', () => {
    const spell = find('XPHB:Invisibility');
    const base = automationForSpell(spell, { castLevel: 2 });
    expect(base.concentration).toBe(true);
    expect(base.effects?.[0]?.targets).toBe(1);
    expect(base.effects?.[0]?.conditions).toEqual(['invisible']);
    expect(trigger(base.effects?.[0], 'ownAttackRoll')?.endEffect).toBe(true);
    expect(trigger(base.effects?.[0], 'ownSpellCast')?.endEffect).toBe(true);
    expect(automationForSpell(spell, { castLevel: 4 }).effects?.[0]?.targets).toBe(3);
    const greater = automationForSpell(find('XPHB:Greater Invisibility'));
    expect(greater.effects?.[0]?.targets).toBe(1);
    expect(greater.effects?.[0]?.triggers).toBeUndefined();
  });

  it('Death Ward и Shadow of Moil: страховка от смерти и ответная тьма', () => {
    const ward = automationForSpell(find('XPHB:Death Ward')).effects?.[0];
    expect(trigger(ward, 'hpReachedZero')?.survive).toEqual({ hp: 1 });
    expect(ward?.to).toBe('targets');
    const moil = automationForSpell(find('XGE:Shadow of Moil')).effects?.[0];
    expect(trigger(moil, 'hitByAttack')?.damage).toEqual({ to: 'source', damageType: 'necrotic', dice: '2d8' });
    expect(moil?.modifiers).toEqual([
      { target: 'attack', mode: 'disadvantage', filter: { direction: 'against' } },
      { target: 'damage', mode: 'resistance', value: 0, filter: { damageType: 'radiant' } },
    ]);
  });

  it('Misty Step / Dimension Door: телепорт 30 и 500 (пассажир, сквозь стены, урон провала)', () => {
    const misty = automationForSpell(find('XPHB:Misty Step'));
    expect(misty.utility).toEqual({ kind: 'teleport', amount: 30 });
    expect(misty.targeting).toEqual({ kind: 'point', range: 30 });
    const dd = automationForSpell(find('XPHB:Dimension Door'));
    expect(dd.utility).toMatchObject({
      kind: 'teleport',
      amount: 500,
      passenger: { feet: 5, destFeet: 5 },
      ignoreSight: true,
    });
    expect(dd.utility?.blockedDamage).toEqual({ dice: '4d6', types: ['force'] });
    expect(dd.targeting).toEqual({ kind: 'point', range: 500 });
  });

  it('Thunder Step: 90 фт, вспышка 3d10 (+1d10/круг) в покинутой точке', () => {
    const spell = find('XGE:Thunder Step');
    const base = automationForSpell(spell, { castLevel: 3 });
    expect(base.utility).toMatchObject({ kind: 'teleport', amount: 90, passenger: { maxSize: true } });
    expect(base.utility?.fromBurst?.save).toEqual({ ability: 'con', half: true });
    expect(base.utility?.fromBurst?.damage).toEqual({ dice: '3d10', types: ['thunder'] });
    expect(automationForSpell(spell, { castLevel: 5 }).utility?.fromBurst?.damage?.dice).toBe('5d10');
  });

  it('Steel Wind Strike: 5 атак, апкаста нет, телепорт 5 фт после', () => {
    const spell = find('XPHB:Steel Wind Strike');
    const def = automationForSpell(spell, { castLevel: 7 });
    expect(def.targets).toBe(5);
    expect(def.count).toBe(5);
    expect(def.damage).toEqual({ dice: '6d10', types: ['force'] });
    expect(def.teleportAfter).toEqual({ feet: 5 });
  });

  it('Far Step: телепорт 60 при касте и бонусным действием под концентрацией', () => {
    const def = automationForSpell(find('XGE:Far Step'));
    expect(def.concentration).toBe(true);
    expect(def.utility).toEqual({ kind: 'teleport', amount: 60 });
    const action = def.effects?.[0]?.actions?.[0];
    expect(action).toMatchObject({ id: 'farStep', name: 'Прыжок', cost: 'bonus' });
    expect(action?.def?.utility).toEqual({ kind: 'teleport', amount: 60 });
    expect(action?.def?.targeting).toEqual({ kind: 'point', range: 60 });
  });

  it('Chain Lightning: первая цель + 3 скачка (+1/круг), 10d8 электричеством', () => {
    const spell = find('XPHB:Chain Lightning');
    const base = automationForSpell(spell, { castLevel: 6 });
    expect(base.save).toEqual({ ability: 'dex', half: true });
    expect(base.damage).toEqual({ dice: '10d8', types: ['lightning'] });
    expect(base.chain).toEqual({ jumps: 3, feet: 30 });
    expect(automationForSpell(spell, { castLevel: 8 }).chain?.jumps).toBe(5);
  });

  it('Ice Knife: атака 1d10 колющим, взрыв 2d6 холодом (+1d6/круг) и по основной цели', () => {
    const spell = find('XPHB:Ice Knife');
    const base = automationForSpell(spell, { castLevel: 1 });
    expect(base.attack).toEqual({ rangeType: 'ranged' });
    expect(base.damage).toEqual({ dice: '1d10piercing', types: ['piercing'] });
    expect(base.burst).toEqual({
      rangeFeet: 5,
      damageType: 'cold',
      dice: '2d6cold',
      save: { ability: 'dex', half: false },
      includePrimary: true,
    });
    expect(automationForSpell(spell, { castLevel: 3 }).burst?.dice).toBe('4d6cold');
  });

  it('Light/Continual Flame: источник света 20/20 на цель, без концентрации', () => {
    for (const key of ['XPHB:Light', 'XPHB:Continual Flame']) {
      const def = automationForSpell(find(key));
      expect(def.resolution).toBe('effect');
      expect(def.concentration).toBeUndefined();
      const effect = def.effects?.[0];
      expect(effect?.to).toBe('targets');
      expect(effect?.duration).toEqual({ type: 'permanent' });
      expect(effect?.light).toEqual({ bright: 20, dim: 20 });
    }
  });

  it('Darkvision: тёмное зрение 150 фт на 8 часов (4800 раундов) на цель', () => {
    const def = automationForSpell(find('XPHB:Darkvision'));
    const effect = def.effects?.[0];
    expect(effect?.duration).toEqual({ type: 'rounds', rounds: 4800 });
    expect(effect?.senses).toEqual([{ type: 'darkvision', range: 150 }]);
  });

  it('See Invisibility: носитель видит невидимых (без концентрации)', () => {
    const def = automationForSpell(find('XPHB:See Invisibility'));
    const effect = def.effects?.[0];
    expect(effect?.to).toBe('self');
    expect(effect?.duration).toEqual({ type: 'permanent' });
    expect(effect?.seesInvisible).toBe(true);
  });

  it('Pass without Trace: аура 30 фт от кастера, +10 к Скрытности только союзникам, концентрация', () => {
    const def = automationForSpell(find('XPHB:Pass without Trace'));
    expect(def.concentration).toBe(true);
    expect(def.zone).toMatchObject({
      origin: 'self',
      anchor: 'source',
      area: { shape: 'sphere', size: 30 },
      duration: { type: 'concentration' },
      side: 'ally',
    });
    expect(def.zone?.aura?.effects?.[0]?.modifiers).toEqual([
      { target: 'check', mode: 'add', value: 10, filter: { skill: 'stealth' } },
    ]);
  });

  it('Silence: зона только целиком внутри, немагическая тишина и глухота в ауре', () => {
    const def = automationForSpell(find('XPHB:Silence'));
    expect(def.zone).toMatchObject({
      area: { shape: 'sphere', size: 20 },
      containment: 'fullyWithin',
      flags: { silence: true },
    });
    const aura = def.zone?.aura?.effects?.[0];
    expect(aura?.conditions).toEqual(['deafened']);
    expect(aura?.modifiers).toEqual([
      { target: 'damage', mode: 'immunity', value: 0, filter: { damageType: 'thunder' } },
    ]);
  });

  it('Darkness/Fog Cloud: флаги зон — магическая тьма и сильное заслонение', () => {
    const darkness = automationForSpell(find('XPHB:Darkness'));
    expect(darkness.zone).toMatchObject({
      area: { shape: 'sphere', size: 15 },
      flags: { blocksLight: true },
    });
    expect(darkness.concentration).toBe(true);

    const fog = automationForSpell(find('XPHB:Fog Cloud'));
    expect(fog.zone).toMatchObject({
      area: { shape: 'sphere', size: 20 },
      flags: { obscured: 'heavy' },
    });
  });

  it('Батч Б4: auto-зоны (Stinking Cloud, Sleet Storm, Hunger of Hadar, Cloudkill)', () => {
    const stinking = automationForSpell(find('XPHB:Stinking Cloud')).zone;
    expect(stinking?.flags).toEqual({ obscured: 'heavy' });
    const poisoned = stinking?.triggers?.startOfTurn?.effects?.[0];
    expect(poisoned?.conditions).toEqual(['poisoned']);
    expect(poisoned?.restrictions).toEqual({ noActions: true, noBonus: true });

    const sleet = automationForSpell(find('XPHB:Sleet Storm')).zone;
    expect(sleet?.area).toEqual({ shape: 'cylinder', size: 20 });
    expect(sleet?.flags).toEqual({ difficultTerrain: true, obscured: 'heavy' });
    expect(sleet?.triggers?.enter?.effects?.[0]?.conditions).toEqual(['prone']);

    const hunger = automationForSpell(find('XPHB:Hunger of Hadar')).zone;
    expect(hunger?.aura?.effects?.[0]?.conditions).toEqual(['blinded']);
    expect(hunger?.triggers?.startOfTurn?.containment).toBe('anyCell');
    expect(hunger?.triggers?.endOfTurn?.damage?.types).toEqual(['acid']);
    expect(hunger?.flags).toEqual({ difficultTerrain: true, blocksLight: true });
    // Апкаст (+1к6 к обеим частям за круг выше 3-го) — из данных, а не литералом.
    const hungerUp = automationForSpell(find('XPHB:Hunger of Hadar'), { castLevel: 4 }).zone;
    expect(hungerUp?.triggers?.startOfTurn?.damage?.dice).toBe('3d6');
    expect(hungerUp?.triggers?.endOfTurn?.damage?.dice).toBe('3d6');

    const cloudkill = automationForSpell(find('XPHB:Cloudkill'));
    expect(cloudkill.zone?.movable).toBe(true);
    expect(cloudkill.zone?.triggers?.enter?.damage?.dice).toBe('5d8');
    const upcast = automationForSpell(find('XPHB:Cloudkill'), { castLevel: 6 });
    expect(upcast.zone?.triggers?.startOfTurn?.damage?.dice).toBe('5d8 + 1d8');
  });

  it('Батч Б3: Grease и аурные зоны (Circle of Power, Aura of Life/Purity)', () => {
    const grease = automationForSpell(find('XPHB:Grease'));
    expect(grease.zone?.area).toEqual({ shape: 'cube', size: 10 });
    expect(grease.zone?.duration).toEqual({ type: 'rounds', rounds: 10 });
    expect(grease.zone?.flags).toEqual({ difficultTerrain: true });
    expect(grease.zone?.triggers?.enter?.effects?.[0]?.conditions).toEqual(['prone']);
    expect(grease.zone?.triggers?.endOfTurn?.save).toEqual({ ability: 'dex' });

    const power = automationForSpell(find('XPHB:Circle of Power')).zone;
    expect(power?.side).toBe('ally');
    expect(power?.aura?.effects?.[0]?.modifiers).toEqual([
      { target: 'save', mode: 'advantage', filter: { magical: true } },
    ]);
    expect(trigger(power?.aura?.effects?.[0], 'saveSucceeded')?.noDamageOnSuccess).toBe(true);

    const life = automationForSpell(find('XPHB:Aura of Life')).zone;
    expect(life?.triggers?.startOfTurn).toEqual({ healTo: 1 });
    expect(life?.aura?.effects?.[0]?.modifiers).toEqual([
      { target: 'damage', mode: 'resistance', value: 0, filter: { damageType: 'necrotic' } },
    ]);

    const purity = automationForSpell(find('XPHB:Aura of Purity')).zone;
    expect(purity?.aura?.effects?.[0]?.conditionImmunities).toEqual(['poisoned']);
  });

  it('Батч Б2: Revivify/Spare the Dying/Dispel Magic — утилиты с таргетингом', () => {
    const revive = automationForSpell(find('XPHB:Revivify'));
    expect(revive.resolution).toBe('utility');
    expect(revive.utility).toEqual({ kind: 'revive' });
    expect(revive.targeting).toEqual({ kind: 'creature', range: 5 });

    const spare = automationForSpell(find('XPHB:Spare the Dying'));
    expect(spare.utility).toEqual({ kind: 'stabilize' });
    expect(spare.targeting).toEqual({ kind: 'creature', range: 15 });

    const dispel = automationForSpell(find('XPHB:Dispel Magic'));
    expect(dispel.utility).toEqual({ kind: 'dispel' });
    expect(dispel.targeting).toEqual({ kind: 'creature', range: 120 });
  });

  it('Батч Б1 каталога: Banishment, Hypnotic Pattern, Sanctuary, Warding Bond', () => {
    const banish = automationForSpell(find('XPHB:Banishment')).effects?.[0];
    expect(banish?.banish).toBe(true);
    expect(banish?.duration).toEqual({ type: 'rounds', rounds: 10 });
    expect(banish?.conditions).toEqual(['incapacitated']);

    const hypnotic = automationForSpell(find('XPHB:Hypnotic Pattern')).effects?.[0];
    expect(hypnotic?.conditions).toEqual(['charmed', 'incapacitated']);
    expect(hypnotic?.modifiers).toEqual([{ target: 'speed', mode: 'multiply', value: 0 }]);
    expect(trigger(hypnotic, 'damaged')?.endEffect).toBe(true);

    const sanctuary = automationForSpell(find('XPHB:Sanctuary'));
    expect(sanctuary.targeting).toEqual({ kind: 'creature', range: 30 });
    expect(trigger(sanctuary.effects?.[0], 'targetedByAttack')?.save).toEqual({ ability: 'wis' });
    expect(trigger(sanctuary.effects?.[0], 'ownAttackRoll')?.endEffect).toBe(true);
    expect(trigger(sanctuary.effects?.[0], 'ownSpellCast')?.endEffect).toBe(true);
    expect(trigger(sanctuary.effects?.[0], 'ownDamageDealt')?.endEffect).toBe(true);

    const bond = automationForSpell(find('XPHB:Warding Bond')).effects?.[0];
    expect(trigger(bond, 'damaged')?.redirect).toBe('linked');
    expect(bond?.modifiers.slice(0, 2)).toEqual([
      { target: 'ac', mode: 'add', value: 1 },
      { target: 'save', mode: 'add', value: 1 },
    ]);
    expect(bond?.modifiers.filter((m) => m.mode === 'resistance')).toHaveLength(16);
  });

  it('Батч A2 каталога: Haste, Hold Person, Slow, Divine Favor', () => {
    const haste = automationForSpell(find('XPHB:Haste'));
    expect(haste.concentration).toBe(true);
    expect(haste.effects?.[0]?.modifiers).toEqual([
      { target: 'ac', mode: 'add', value: 2 },
      { target: 'speed', mode: 'multiply', value: 2 },
      { target: 'extraActions', mode: 'add', value: 1 },
      { target: 'save', mode: 'advantage', filter: { ability: 'dex' } },
    ]);
    // Вялость при спаде: rounds: 2, скорость 0, запрет действий/бонусных/реакций.
    const lethargy = haste.effects?.[0]?.onEnd;
    expect(lethargy?.name).toBe('Вялость');
    expect(lethargy?.duration).toEqual({ type: 'rounds', rounds: 2 });
    expect(lethargy?.modifiers).toEqual([{ target: 'speed', mode: 'multiply', value: 0 }]);
    expect(lethargy?.restrictions).toEqual({ noActions: true, noBonus: true, noReactions: true });

    const hold = automationForSpell(find('XPHB:Hold Person'));
    expect(hold.save).toEqual({ ability: 'wis' });
    expect(hold.effects?.[0]?.conditions).toEqual(['paralyzed']);
    expect(hold.effects?.[0]?.duration).toEqual({ type: 'untilSave', ability: 'wis', dc: 0, timing: 'end' });

    const slow = automationForSpell(find('XPHB:Slow'));
    expect(slow.effects?.[0]?.targets).toBe(6);
    expect(slow.effects?.[0]?.restrictions).toEqual({
      noReactions: true,
      actionOrBonusOnly: true,
      oneAttackOnly: true,
      spellFailureChance: 25,
    });

    const favor = automationForSpell(find('XPHB:Divine Favor')).effects?.[0];
    expect(favor?.to).toBe('self');
    expect(favor?.modifiers).toEqual([
      { target: 'damage', mode: 'add', value: '1d4radiant', filter: { weapon: true, unarmed: false } },
    ]);
  });

  it('Батч A каталога: Shield, Mage Armor, Barkskin, Longstrider, Blur', () => {
    const shield = automationForSpell(find('XPHB:Shield')).effects?.[0];
    expect(shield?.to).toBe('self');
    expect(shield?.duration).toEqual({ type: 'endOfTurn', of: 'source' });
    expect(shield?.modifiers).toEqual([{ target: 'ac', mode: 'add', value: 5 }]);

    const mageArmor = automationForSpell(find('XPHB:Mage Armor')).effects?.[0];
    expect(mageArmor?.duration).toEqual({ type: 'permanent' });
    expect(mageArmor?.modifiers).toEqual([{ target: 'ac', mode: 'set', value: '13+dex' }]);

    const barkskin = automationForSpell(find('XPHB:Barkskin')).effects?.[0];
    expect(barkskin?.modifiers).toEqual([{ target: 'ac', mode: 'set', value: 17 }]);

    const longstrider = automationForSpell(find('XPHB:Longstrider')).effects?.[0];
    expect(longstrider?.modifiers).toEqual([{ target: 'speed', mode: 'add', value: 10 }]);

    const blur = automationForSpell(find('XPHB:Blur'));
    expect(blur.concentration).toBe(true);
    expect(blur.maxRounds).toBe(10);
    expect(blur.effects?.[0]?.modifiers).toEqual([{ target: 'attack', mode: 'disadvantage' }]);
  });

  it("Батч В: зоны-локации (Moonbeam, Flaming Sphere, Faithful Hound, Daylight, Crusader's Mantle, Holy Weapon)", () => {
    const moon = automationForSpell(find('XPHB:Moonbeam'), { castLevel: 2 });
    expect(moon.resolution).toBe('save');
    expect(moon.save).toEqual({ ability: 'con', half: true });
    expect(moon.damage).toMatchObject({ dice: '2d10', types: ['radiant'] });
    expect(moon.zone?.area).toEqual({ shape: 'sphere', size: 5 });
    expect(moon.zone?.light).toEqual({ bright: 0, dim: 5 });
    expect(moon.zone?.triggers?.enter?.damage?.dice).toBe('2d10');
    expect(moon.zone?.triggers?.endOfTurn?.save).toEqual({ ability: 'con', half: true });
    expect(moon.zone?.actions?.[0]).toMatchObject({ id: 'move', cost: 'action' });
    expect(moon.zone?.actions?.[0]?.def).toMatchObject({
      key: 'zone:move',
      utility: { kind: 'moveZone', amount: 60 },
    });
    // Апкаст: +1d10 в каждом броске (при касте, входе и в конце хода).
    const moonUp = automationForSpell(find('XPHB:Moonbeam'), { castLevel: 3 });
    expect(moonUp.damage?.dice).toBe('2d10 + 1d10');
    expect(moonUp.zone?.triggers?.enter?.damage?.dice).toBe('2d10 + 1d10');

    const sphere = automationForSpell(find('XPHB:Flaming Sphere'));
    expect(sphere.zone?.triggers?.enter).toMatchObject({
      save: { ability: 'dex', half: true },
      damage: { dice: '2d6', types: ['fire'] },
    });
    expect(sphere.zone?.light).toEqual({ bright: 20, dim: 20 });
    expect(sphere.zone?.actions?.[0]).toMatchObject({ cost: 'bonus' });
    expect(sphere.zone?.actions?.[0]?.def?.utility).toMatchObject({ kind: 'moveZone', amount: 30 });

    const hound = automationForSpell(find("XPHB:Mordenkainen's Faithful Hound"));
    expect(hound.side).toBe('hostile');
    expect(hound.concentration).toBeUndefined();
    expect(hound.zone?.duration).toEqual({ type: 'permanent' });
    expect(hound.zone?.side).toBe('hostile');
    expect(hound.zone?.triggers?.endOfTurn).toMatchObject({
      save: { ability: 'dex' },
      damage: { dice: '4d8', types: ['force'] },
    });

    const daylight = automationForSpell(find('XPHB:Daylight'));
    expect(daylight.zone).toMatchObject({
      area: { shape: 'sphere', size: 60 },
      duration: { type: 'permanent' },
      light: { bright: 60, dim: 60, sunlight: true },
    });

    const mantle = automationForSpell(find("XPHB:Crusader's Mantle"));
    expect(mantle.zone?.side).toBe('ally');
    expect(mantle.zone?.aura?.effects?.[0]?.modifiers).toEqual([
      { target: 'damage', mode: 'add', value: '1d4radiant', filter: { weapon: true } },
    ]);

    const holy = automationForSpell(find('XGE:Holy Weapon'));
    expect(holy.targeting).toEqual({ kind: 'creature', range: 5 });
    const weapon = holy.effects?.[0];
    expect(weapon?.duration).toEqual({ type: 'concentration' });
    expect(weapon?.modifiers).toEqual([
      { target: 'damage', mode: 'add', value: '2d8radiant', filter: { weapon: true, unarmed: false } },
    ]);
    expect(weapon?.light).toEqual({ bright: 30, dim: 30 });
    const burst = weapon?.actions?.[0];
    expect(burst).toMatchObject({ id: 'burst', cost: 'bonus', endsEffect: true });
    expect(burst?.def).toMatchObject({
      key: 'XGE:Holy Weapon:burst',
      resolution: 'save',
      save: { ability: 'con', half: true },
      area: { shape: 'sphere', size: 30 },
      damage: { dice: '4d8', types: ['radiant'] },
    });
    expect(burst?.def?.effects?.[0]).toMatchObject({
      duration: { type: 'endOfTurn', of: 'source' },
      conditions: ['blinded'],
    });
  });

  it('Create Bonfire: зона-костёр 5 фт с сейвом DEX при касте, входе и в конце хода', () => {
    const bonfire = automationForSpell(find('XGE:Create Bonfire'), { characterLevel: 5 });
    expect(bonfire.resolution).toBe('save');
    expect(bonfire.concentration).toBe(true);
    expect(bonfire.save).toEqual({ ability: 'dex' });
    expect(bonfire.damage).toMatchObject({ dice: '2d8', types: ['fire'] });
    expect(bonfire.zone?.area).toEqual({ shape: 'cube', size: 5 });
    expect(bonfire.zone?.duration).toEqual({ type: 'concentration' });
    expect(bonfire.zone?.enterOncePerTurn).toBe(true);
    expect(bonfire.zone?.triggers?.enter).toMatchObject({
      save: { ability: 'dex' },
      damage: { dice: '2d8', types: ['fire'] },
    });
    expect(bonfire.zone?.triggers?.endOfTurn).toMatchObject({
      save: { ability: 'dex' },
      damage: { dice: '2d8', types: ['fire'] },
    });
  });

  it('Батч Г: Web — выпутывание STR/Athletics; Sleep — эскалация в без сознания', () => {
    const web = automationForSpell(find('XPHB:Web'));
    expect(web.concentration).toBe(true);
    expect(web.save).toEqual({ ability: 'dex' });
    const restrained = web.effects?.[0];
    expect(restrained?.conditions).toEqual(['restrained']);
    expect(restrained?.escape).toEqual({ ability: 'str', skill: 'athletics' });
    expect(restrained?.duration).toEqual({ type: 'permanent' });
    // Выпутывание доступно и в триггерах зоны (вход и начало хода).
    expect(web.zone?.triggers?.enter?.effects?.[0]?.escape).toEqual({ ability: 'str', skill: 'athletics' });
    expect(web.zone?.triggers?.startOfTurn?.effects?.[0]?.escape).toEqual({ ability: 'str', skill: 'athletics' });
    expect(web.zone?.flags).toEqual({ difficultTerrain: true });

    const sleep = automationForSpell(find('XPHB:Sleep'));
    expect(sleep.save).toEqual({ ability: 'wis' });
    const nap = sleep.effects?.[0];
    expect(nap?.concentration).toBe(true);
    expect(nap?.duration).toEqual({ type: 'untilSave', ability: 'wis', dc: 0, timing: 'end' });
    expect(nap?.conditions).toEqual(['incapacitated']);
    expect(nap?.escalate).toEqual({ condition: 'unconscious', duration: { type: 'concentration' } });
    expect(trigger(nap, 'damaged')?.endEffect).toBe(true);
  });

  it('Батч Д: endConditions — Protection from Poison и Lesser Restoration', () => {
    const pfp = automationForSpell(find('XPHB:Protection from Poison'));
    expect(pfp.endConditions).toEqual(['poisoned']);
    const ward = pfp.effects?.[0];
    expect(ward?.duration).toEqual({ type: 'permanent' });
    expect(ward?.modifiers).toEqual([
      { target: 'save', mode: 'advantage', filter: { conditions: ['poisoned'] } },
      { target: 'damage', mode: 'resistance', value: 0, filter: { damageType: 'poison' } },
    ]);

    const lesser = automationForSpell(find('XPHB:Lesser Restoration'));
    expect(lesser.resolution).toBe('utility');
    expect(lesser.utility).toEqual({ kind: 'endCondition' });
    expect(lesser.endConditions).toEqual(['blinded', 'deafened', 'paralyzed', 'poisoned']);
    expect(lesser.targeting).toEqual({ kind: 'creature', range: 5 });
  });

  it('Невидимость гасится: Shining Smite и Faerie Fire дают conditionImmunities', () => {
    const shine = automationForSpell(find('XPHB:Shining Smite')).effects?.[0];
    expect(shine?.conditionImmunities).toEqual(['invisible']);

    const faerie = automationForSpell(find('XPHB:Faerie Fire')).effects?.[0];
    expect(faerie?.conditionImmunities).toEqual(['invisible']);
    expect(faerie?.modifiers).toEqual([{ target: 'attack', mode: 'advantage' }]);
    expect(faerie?.light).toEqual({ bright: 0, dim: 10 });
  });

  it('Батч Е: Polymorph, Freedom of Movement, Protection from Evil and Good, Otto, Primordial Ward, Fount of Moonlight', () => {
    const poly = automationForSpell(find('XPHB:Polymorph'));
    expect(poly.resolution).toBe('save');
    expect(poly.save).toEqual({ ability: 'wis' });
    expect(poly.concentration).toBe(true);
    expect(poly.shape).toEqual({ kind: 'polymorph', crByTarget: true });

    const fom = automationForSpell(find('XPHB:Freedom of Movement')).effects?.[0];
    expect(fom?.duration).toEqual({ type: 'rounds', rounds: 600 });
    expect(fom?.conditionImmunities).toEqual(['paralyzed', 'restrained']);
    expect(fom?.immuneToSpeedReduction).toBe(true);
    expect(fom?.ignoresDifficultTerrain).toBe(true);

    const peg = automationForSpell(find('XPHB:Protection from Evil and Good'));
    expect(peg.targeting).toEqual({ kind: 'creature', range: 5 });
    expect(peg.effects?.[0]?.conditionImmunitiesFrom).toEqual({
      conditions: ['charmed', 'frightened'],
      types: ['aberration', 'celestial', 'elemental', 'fey', 'fiend', 'undead'],
    });

    const otto = automationForSpell(find("XPHB:Otto's Irresistible Dance"));
    expect(otto.saveSuccess?.[0]).toMatchObject({
      duration: { type: 'endOfTurn', of: 'target' },
      modifiers: [{ target: 'speed', mode: 'multiply', value: 0 }],
    });
    expect(otto.effects?.[0]?.escape).toMatchObject({ kind: 'save', ability: 'wis', dc: 10, label: 'Собраться' });

    const prim = automationForSpell(find('XGE:Primordial Ward')).effects?.[0];
    expect(trigger(prim, 'damaged')?.reaction).toEqual({ kind: 'ward', types: ['acid', 'cold', 'fire', 'lightning', 'thunder'] });
    expect(prim?.modifiers).toHaveLength(5);

    const fount = automationForSpell(find('XPHB:Fount of Moonlight')).effects?.[0];
    expect(fount?.light).toEqual({ bright: 20, dim: 20 });
    expect(trigger(fount, 'damaged')?.reaction).toEqual({ kind: 'saveCondition', ability: 'con', feet: 60, condition: 'blinded' });
  });

  it('Батч Ж: поток HP — Vampiric Touch, Life Transference, False Life', () => {
    const vamp = automationForSpell(find('XPHB:Vampiric Touch'), { castLevel: 3 });
    expect(vamp.resolution).toBe('attack');
    expect(vamp.lifesteal).toBe(true);
    expect(vamp.damage).toMatchObject({ dice: '3d6', types: ['necrotic'] });
    expect(vamp.effects?.[0]?.actions?.[0]?.def).toMatchObject({
      lifesteal: true,
      attack: { rangeType: 'melee' },
      targeting: { kind: 'creature', range: 5 },
    });
    // Апкаст: +1d6 в узоре и у повторного касания.
    const vampUp = automationForSpell(find('XPHB:Vampiric Touch'), { castLevel: 4 });
    expect(vampUp.damage?.dice).toBe('3d6 + 1d6');
    expect(vampUp.effects?.[0]?.actions?.[0]?.def?.damage?.dice).toBe('3d6 + 1d6');

    const transfer = automationForSpell(find('XGE:Life Transference'), { castLevel: 3 });
    expect(transfer.lifeTransfer).toEqual({ factor: 2 });
    expect(transfer.damage).toMatchObject({ dice: '4d8', types: ['necrotic'] });
    expect(transfer.targeting).toEqual({ kind: 'creature', range: 30 });

    const falseLife = automationForSpell(find('XPHB:False Life'), { castLevel: 1 });
    expect(falseLife.utility).toEqual({ kind: 'tempHp', dice: '2d4 + 4' });
    const falseLifeUp = automationForSpell(find('XPHB:False Life'), { castLevel: 3 });
    expect(falseLifeUp.utility?.dice).toBe('2d4 + 4 + 10');
  });

  it('Батч З: лучи/повторы, духи-зоны, составной урон и Aid', () => {
    const sun = automationForSpell(find('XPHB:Sunbeam'));
    expect(sun.area).toEqual({ shape: 'line', size: 60, width: 5 });
    expect(sun.effects?.[1]?.actions?.[0]?.def).toMatchObject({
      resolution: 'save',
      area: { shape: 'line', size: 60, width: 5 },
      targeting: { kind: 'area', range: 60 },
    });

    const heat = automationForSpell(find('XPHB:Heat Metal'), { castLevel: 3 });
    expect(heat.resolution).toBe('auto');
    expect(heat.damage?.dice).toBe('2d8 + 1d8');
    expect(heat.effects?.[1]?.actions?.[0]?.def?.damage?.dice).toBe('2d8 + 1d8');

    const witch = automationForSpell(find('XPHB:Witch Bolt'), { castLevel: 2 });
    expect(witch.damage).toMatchObject({ dice: '3d12lightning', types: ['lightning'] });
    expect(witch.effects?.[0]?.actions?.[0]?.def?.damage?.dice).toBe('1d12');

    const call = automationForSpell(find('XPHB:Call Lightning'), { castLevel: 4 });
    expect(call.zone?.area).toEqual({ shape: 'cylinder', size: 60 });
    expect(call.zone?.actions?.[0]?.def?.damage?.dice).toBe('3d10 + 1d10');

    const meteors = automationForSpell(find("XGE:Melf's Minute Meteors"), { castLevel: 4 });
    expect(meteors.effects?.[0]?.charges).toEqual({ count: 8 });

    const immo = automationForSpell(find('XGE:Immolation'));
    expect(immo.effects?.[0]?.duration).toMatchObject({ type: 'untilSave', ability: 'dex', timing: 'end' });
    expect(immo.effects?.[0]?.light).toEqual({ bright: 30, dim: 30 });

    const aid = automationForSpell(find('XPHB:Aid'), { castLevel: 3 }).effects?.[0];
    expect(aid?.targets).toBe(3);
    expect(aid?.modifiers[0]?.value).toBe(10);

    const weapon = automationForSpell(find('XPHB:Spiritual Weapon'), { castLevel: 3 });
    const strike = weapon.zone?.actions?.find((a) => a.id === 'strike');
    expect(strike?.def?.damage).toMatchObject({ dice: '2d8', types: ['force'], abilityMod: true });
    expect(strike?.def?.targeting).toEqual({ kind: 'creature', range: 5, from: 'origin' });

    const fey = automationForSpell(find('XPHB:Conjure Fey'), { castLevel: 7 });
    const feyStrike = fey.zone?.actions?.find((a) => a.id === 'strike');
    expect(feyStrike?.def?.damage?.dice).toBe('3d12 + 1d12');
    expect(feyStrike?.def?.effects?.[0]?.conditions).toEqual(['frightened']);

    const storm = automationForSpell(find('XGE:Storm Sphere'), { castLevel: 5 });
    expect(storm.zone?.onCreate?.damage?.dice).toBe('3d6');
    expect(storm.zone?.actions?.[0]?.def?.attack).toEqual({ rangeType: 'ranged', advantageInZone: true });

    const flame = automationForSpell(find('XPHB:Flame Strike'), { castLevel: 6 });
    expect(flame.damage).toMatchObject({ dice: '6d6fire + 6d6radiant', types: ['fire', 'radiant'] });

    const ice = automationForSpell(find('XPHB:Ice Storm'), { castLevel: 5 });
    expect(ice.damage).toMatchObject({ dice: '3d10bludgeoning + 4d6cold' });
    expect(ice.zone?.duration).toEqual({ type: 'rounds', rounds: 2 });

    const jallarzi = automationForSpell(find("XPHB:Jallarzi's Storm of Radiance"), { castLevel: 6 });
    expect(jallarzi.damage).toMatchObject({ dice: '3d10radiant + 3d10thunder' });
    expect(jallarzi.zone?.aura?.effects?.[0]?.conditions).toEqual(['blinded', 'deafened']);
    expect(jallarzi.zone?.triggers?.endOfTurn?.damage?.dice).toBe('3d10radiant + 3d10thunder');
  });

  it('Батч И: триггеры эффектов, успех/нежить, лечение и «Изгнание»', () => {
    const melf = automationForSpell(find("XPHB:Melf's Acid Arrow"), { castLevel: 3 });
    expect(melf.halfOnMiss).toBe(true);
    expect(melf.damage?.dice).toBe('5d4acid');
    expect(trigger(melf.effects?.[0], 'endOfTurn')?.turn?.damage?.dice).toBe('3d4acid');

    const searing = automationForSpell(find('XPHB:Searing Smite'));
    expect(searing.effects?.[0]?.duration).toMatchObject({ type: 'untilSave', ability: 'con', timing: 'start' });
    expect(trigger(searing.effects?.[0], 'startOfTurn')?.turn?.damage?.dice).toBe('1d6');

    const snare = automationForSpell(find('XPHB:Ensnaring Strike')).effects?.[0];
    expect(snare?.conditions).toEqual(['restrained']);
    expect(snare?.escape).toEqual({ ability: 'str', skill: 'athletics' });
    expect(trigger(snare, 'startOfTurn')?.turn?.damage?.types).toEqual(['piercing']);

    const vitriolic = automationForSpell(find('XPHB:Vitriolic Sphere'), { castLevel: 5 });
    expect(vitriolic.damage?.dice).toBe('12d4acid');
    expect(trigger(vitriolic.effects?.[0], 'endOfTurn')?.turn?.damage?.dice).toBe('5d4acid');

    const heroism = automationForSpell(find('XPHB:Heroism'), { spellMod: 3 }).effects?.[0];
    expect(heroism?.conditionImmunities).toEqual(['frightened']);
    expect(trigger(heroism, 'startOfTurn')?.turn?.tempHp).toBe(3);
    // Без модификатора триггер временных HP не создаётся.
    expect(automationForSpell(find('XPHB:Heroism')).effects?.[0]?.triggers).toBeUndefined();

    const enervation = automationForSpell(find('XGE:Enervation'));
    expect(enervation.save).toEqual({ ability: 'dex' });
    expect(enervation.damage?.dice).toBe('4d8necrotic');
    expect(enervation.successDamage?.dice).toBe('2d8necrotic');
    const drain = enervation.effects?.[0];
    expect(drain?.selfOnFail).toBe(true);
    expect(drain?.actions?.[0]?.def).toMatchObject({ lifesteal: true, targeting: { kind: 'creature', range: 60 } });

    const flood = automationForSpell(find('XGE:Negative Energy Flood'));
    expect(flood.undeadTempHp).toBe(true);
    expect(flood.damage?.dice).toBe('5d12necrotic');

    const heal = automationForSpell(find('XPHB:Heal'), { castLevel: 7 });
    expect(heal.heal).toEqual({ dice: '80' });
    expect(heal.endConditions).toEqual(['blinded', 'deafened', 'poisoned']);

    const feast = automationForSpell(find("XPHB:Heroes' Feast")).effects?.[0];
    expect(feast?.targets).toBe(12);
    expect(feast?.conditionImmunities).toEqual(['frightened', 'poisoned']);
    expect(feast?.maxHpBonus).toEqual({ dice: '2d10' });

    const banish = automationForSpell(find('XPHB:Dispel Evil and Good')).effects?.[0]?.actions?.[0]?.def;
    expect(banish).toMatchObject({ banishOnFail: true, save: { ability: 'cha' } });
    expect(banish?.requiresCreatureTypes).toEqual(['celestial', 'elemental', 'fey', 'fiend', 'undead']);
  });

  it('апкаст: каждый `upcast.dice` данных отражается в записи (кроме manual)', () => {
    const bad: string[] = [];
    for (const spell of SPELLS) {
      const up = spell.upcast;
      if (!up?.dice || spell.automation.primary === 'manual') continue;
      const above = Math.max(spell.level, up.above ?? spell.level);
      const level = above + Math.max(1, up.every ?? 1);
      const base = automationForSpell(spell, { castLevel: Math.max(1, spell.level), characterLevel: 17 });
      const upcast = automationForSpell(spell, { castLevel: level, characterLevel: 17 });
      if (JSON.stringify(base) === JSON.stringify(upcast)) bad.push(spell.key);
    }
    expect(bad).toEqual([]);
  });
});
