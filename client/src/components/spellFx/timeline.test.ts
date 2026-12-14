import { describe, expect, it } from 'vitest';
import type { SpellFxPayload } from 'shared/domain';
import { buildFxPlan, damageColor, type FxGrid } from './timeline';

const GRID: FxGrid = { size: 50, offsetX: 0, offsetY: 0 };

const fx = (patch: Partial<SpellFxPayload> = {}): SpellFxPayload => ({
  id: 'f1',
  mapId: 'm1',
  casterId: 't1',
  key: 'XPHB:Fireball',
  name: 'Fireball',
  resolution: 'save',
  mode: 'damage',
  area: { shape: 'sphere', size: 20 },
  origin: { x: 300, y: 100 },
  direction: null,
  targets: ['t2', 't3'],
  types: ['fire'],
  count: 1,
  ...patch,
});

describe('палитра эффектов', () => {
  it('по типу урона, иначе арканный', () => {
    expect(damageColor(['fire'])).toBe('#ff8a2b');
    expect(damageColor(['cold'])).toBe('#7fd4ff');
    expect(damageColor(['unknown'])).toBe('#8fb7ff');
    expect(damageColor([])).toBe('#8fb7ff');
  });
});

describe('таймлайн эффекта', () => {
  it('Fireball: отдельный B2-визуал с летящим шаром и радиусом области', () => {
    const plan = buildFxPlan(fx(), GRID);
    expect(plan.phases).toHaveLength(1);
    const phase = plan.phases[0]!;
    expect(phase.kind).toBe('fireball');
    expect(phase.from).toEqual({ tokenId: 't1' });
    expect(phase.to).toEqual({ point: { x: 300, y: 100 } });
    // 20 фт радиуса = 4 клетки по 50 px.
    expect(phase.radius).toBe(200);
    expect(phase.color).toBe('#ff8a2b');
    expect(plan.duration).toBe(1600);
  });

  it('Shield: одноразовый каст не нужен — аура живёт по эффекту на токене', () => {
    const plan = buildFxPlan(
      fx({
        key: 'XPHB:Shield',
        name: 'Shield',
        resolution: 'effect',
        mode: 'buff',
        area: undefined,
        origin: null,
        targets: [],
        toSelf: true,
        types: [],
      }),
      GRID
    );
    expect(plan.phases).toHaveLength(0);
    expect(plan.duration).toBe(0);
  });

  it('атака оружием/природным оружием: одна фаза weapon с архетипом и исходом', () => {
    const plan = buildFxPlan(
      fx({
        key: 'attack:Claw',
        name: 'Claws',
        resolution: 'attack',
        attack: 'melee',
        area: undefined,
        types: ['slashing'],
        targets: ['t2'],
        weaponAttack: { outcome: 'crit' },
      }),
      GRID
    );
    expect(plan.phases).toHaveLength(1);
    const phase = plan.phases[0]!;
    expect(phase.kind).toBe('weapon');
    expect(phase.archetype).toBe('claw');
    expect(phase.outcome).toBe('crit');
    expect(phase.from).toEqual({ tokenId: 't1' });
    expect(phase.to).toEqual({ tokenId: 't2' });
    expect(plan.duration).toBe(phase.dur);
  });

  it('укус без оружия по имени распознаётся как bite', () => {
    const plan = buildFxPlan(
      fx({
        key: 'statblock:xmm:dire-wolf:bite',
        name: 'Bite',
        resolution: 'attack',
        attack: 'melee',
        area: undefined,
        types: ['piercing'],
        targets: ['t2'],
        weaponAttack: { outcome: 'miss' },
      }),
      GRID
    );
    expect(plan.phases[0]!.kind).toBe('weapon');
    expect(plan.phases[0]!.archetype).toBe('bite');
    expect(plan.phases[0]!.outcome).toBe('miss');
  });

  it('атака заклинанием: снаряд на каждую цель со сдвигом', () => {
    const plan = buildFxPlan(
      fx({ resolution: 'attack', attack: 'ranged', area: undefined, types: ['force'], targets: ['t2', 't3'] }),
      GRID
    );
    const travels = plan.phases.filter((p) => p.kind === 'travel');
    expect(travels).toHaveLength(2);
    expect(travels[1]!.at).toBeGreaterThan(travels[0]!.at);
    expect(plan.phases.filter((p) => p.kind === 'impact')).toHaveLength(2);
  });

  it('бафф на себя: только аура на кастере', () => {
    const plan = buildFxPlan(
      fx({ resolution: 'effect', mode: 'buff', area: undefined, types: [], toSelf: true, targets: [] }),
      GRID
    );
    expect(plan.phases.map((p) => p.kind)).toEqual(['aura']);
    expect(plan.phases[0]!.to).toEqual({ tokenId: 't1' });
    expect(plan.phases[0]!.color).toBe('#ffd98a');
  });

  it('лечение: зелёная аура на цели', () => {
    const plan = buildFxPlan(
      fx({ resolution: 'save', mode: 'heal', area: undefined, types: [], targets: ['t2'] }),
      GRID
    );
    expect(plan.phases[0]!.kind).toBe('aura');
    expect(plan.phases[0]!.color).toBe('#7dffa8');
    expect(plan.phases[0]!.to).toEqual({ tokenId: 't2' });
  });

  it('заклинание игрока без оверрайда получает тему по типу урона', () => {
    const plan = buildFxPlan(
      fx({
        key: 'XPHB:Fire Bolt',
        name: 'Fire Bolt',
        resolution: 'attack',
        attack: 'ranged',
        area: undefined,
        types: ['fire'],
        targets: ['t2'],
      }),
      GRID
    );
    const travel = plan.phases.find((p) => p.kind === 'travel');
    const impact = plan.phases.find((p) => p.kind === 'impact');
    expect(travel?.damageType).toBe('fire');
    expect(impact?.damageType).toBe('fire');
  });

  it('способность монстра AcidHell (сфера 20 фт) масштабирует всплеск по сетке', () => {
    const plan = buildFxPlan(
      fx({
        key: 'statblock:acidhell',
        name: 'AcidHell',
        resolution: 'auto',
        mode: 'damage',
        attack: undefined,
        area: { shape: 'sphere', size: 20 },
        origin: { x: 1611, y: 1751 },
        targets: ['t2'],
        types: ['acid'],
      }),
      { size: 139.9, offsetX: 0, offsetY: 0 }
    );
    const burst = plan.phases.find((p) => p.kind === 'burst');
    expect(burst?.radius).toBeCloseTo(4 * 139.9);
    expect(burst?.damageType).toBe('acid');
  });

  it('способность монстра с областью получает тему на снаряде, всплеске и попаданиях', () => {
    const plan = buildFxPlan(
      fx({
        key: 'statblock:acid-spray',
        name: 'Acid Spray',
        resolution: 'save',
        mode: 'damage',
        area: { shape: 'sphere', size: 10 },
        origin: { x: 200, y: 100 },
        types: ['acid'],
        targets: ['t2'],
      }),
      GRID
    );
    expect(plan.phases.filter((p) => p.kind === 'travel' || p.kind === 'burst' || p.kind === 'impact')
      .every((p) => p.damageType === 'acid')).toBe(true);
  });

  it('заклинания с явным FX_STYLES сохраняют свой визуал без темы', () => {
    const plan = buildFxPlan(
      fx({ key: 'XPHB:Magic Missile', resolution: 'auto', mode: 'damage', area: undefined, targets: ['t2'], types: ['force'], count: 2 }),
      GRID
    );
    expect(plan.phases.every((p) => p.damageType === undefined)).toBe(true);
  });
});

describe('настоящие формы области (Ф2)', () => {
  it('конус: вспышка у вершины и форма в сторону прицела', () => {
    const plan = buildFxPlan(
      fx({ area: { shape: 'cone', size: 15 }, direction: { x: 400, y: 100 }, targets: [] }),
      GRID
    );
    expect(plan.phases.map((p) => p.kind)).toEqual(['impact', 'shape']);
    const shape = plan.phases[1]!;
    expect(shape.shape).toBe('cone');
    expect(shape.radius).toBe(150); // 15 фт
    expect(shape.dir).toEqual({ point: { x: 400, y: 100 } });
    // Вершина привязана к центру клетки точки применения.
    expect(shape.to).toEqual({ point: { x: 325, y: 125 } });
  });

  it('конус от себя: вершина у кастера, а не в центре клетки', () => {
    const plan = buildFxPlan(
      fx({ area: { shape: 'cone', size: 15 }, selfArea: true, direction: { x: 400, y: 100 }, targets: [] }),
      GRID
    );
    const shape = plan.phases.find((p) => p.kind === 'shape')!;
    expect(shape.to).toEqual({ tokenId: 't1' });
  });

  it('линия: длина и ширина в мировых px', () => {
    const plan = buildFxPlan(fx({ area: { shape: 'line', size: 30, width: 5 }, direction: { x: 400, y: 100 } }), GRID);
    const shape = plan.phases.find((p) => p.kind === 'shape')!;
    expect(shape.shape).toBe('line');
    expect(shape.radius).toBe(300);
    expect(shape.width).toBe(50);
  });

  it('куб от себя: квадратный взрыв сразу, без снаряда', () => {
    const plan = buildFxPlan(fx({ area: { shape: 'cube', size: 15 }, selfArea: true }), GRID);
    expect(plan.phases.map((p) => p.kind)).toEqual(['burst', 'impact', 'impact']);
    const burst = plan.phases[0]!;
    expect(burst.shape).toBe('cube');
    expect(burst.radius).toBe(75);
    expect(burst.at).toBe(0);
  });
});

describe('оверрайды заклинаний (Ф3)', () => {
  it('Волшебные стрелы: дротик на каждую стрелу, фиолетовые', () => {
    const plan = buildFxPlan(
      fx({ key: 'XPHB:Magic Missile', resolution: 'auto', mode: 'damage', area: undefined, targets: ['t2'], types: ['force'], count: 3 }),
      GRID
    );
    const travels = plan.phases.filter((p) => p.kind === 'travel');
    expect(travels).toHaveLength(3);
    expect(plan.phases.filter((p) => p.kind === 'impact')).toHaveLength(3);
    expect(travels[0]!.color).toBe('#c9b8ff');
    expect(travels[1]!.at).toBeGreaterThan(travels[0]!.at);
  });

  it('Мистический заряд: 2 луча без изгиба', () => {
    const plan = buildFxPlan(
      fx({ key: 'XPHB:Eldritch Blast', resolution: 'attack', attack: 'ranged', area: undefined, targets: ['t2'], types: ['force'], count: 2 }),
      GRID
    );
    const travels = plan.phases.filter((p) => p.kind === 'travel');
    expect(travels).toHaveLength(2);
    expect(travels[0]!.arc).toBe(0);
    expect(travels[0]!.color).toBe('#b48aff');
  });


});
