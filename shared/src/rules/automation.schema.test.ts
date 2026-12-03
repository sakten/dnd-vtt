import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import spellsRaw from '../data/spells.json';
import { TRIGGER_EVENTS } from '../domain/effects';
import { AUTOMATION_SPECS, materializeSpell, validateSpec } from '../automation';
import { AUTOMATION_SPEC_SCHEMA, MATERIALIZED_AUTOMATION_SCHEMA } from './automation/schema';
import type { Spell } from './spells';

/**
 * Замок JSON-Schema (R16 шаг 4, срез 2): структурная валидация спеков реестра
 * и материализованных записей каталога; семантика — `validateSpec` (вызывается
 * `compileSpec`). Дискриминирующие негативы — ниже: схема обязана ловить
 * неизвестные поля, битые значения и лишние `key`/`name` в записи.
 */
const ajv = new Ajv2020({ allErrors: true, strict: false });
const checkSpec = ajv.compile(AUTOMATION_SPEC_SCHEMA);
const checkMaterialized = ajv.compile(MATERIALIZED_AUTOMATION_SCHEMA);

const SPELLS = (spellsRaw as unknown as { spells: Spell[] }).spells;

function specErrors(value: unknown): string[] {
  return checkSpec(value) ? [] : (checkSpec.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`);
}

function materializedErrors(value: unknown): string[] {
  return checkMaterialized(value)
    ? []
    : (checkMaterialized.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`);
}

describe('JSON-Schema AutomationSpec (R16 шаг 4, срез 2)', () => {
  it('все спеки реестра валидны', () => {
    const bad: string[] = [];
    for (const [key, spec] of Object.entries(AUTOMATION_SPECS)) {
      const errors = specErrors(spec);
      if (errors.length) bad.push(`${key}: ${errors.slice(0, 3).join('; ')}`);
    }
    expect(bad).toEqual([]);
  });

  it('все материализованные автоматизации записей валидны', () => {
    const bad: string[] = [];
    let checked = 0;
    for (const spell of SPELLS) {
      const { automation } = materializeSpell(spell);
      if (!automation) continue;
      checked += 1;
      const errors = materializedErrors(automation);
      if (errors.length) bad.push(`${spell.key}: ${errors.slice(0, 3).join('; ')}`);
    }
    expect(checked).toBe(SPELLS.length);
    expect(bad).toEqual([]);
  });

  it('negative: неизвестное поле, битый enum/тип и лишние key/name не проходят', () => {
    const sanctuary = AUTOMATION_SPECS['XPHB:Sanctuary']!;
    expect(specErrors({ ...sanctuary, nope: 1 }).length).toBeGreaterThan(0);
    expect(specErrors({ ...sanctuary, primary: 'nope' }).length).toBeGreaterThan(0);

    const fireballish = {
      key: 'TEST:Bad',
      name: 'Bad',
      primary: 'save',
      save: { ability: 'dex', extra: true },
      damage: { dice: { scale: { dice: '8d6', by: 'upcast' } }, types: ['fire'] },
    };
    expect(specErrors(fireballish).length).toBeGreaterThan(0);

    const badZone = { key: 'TEST:BadZone', name: 'BadZone', primary: 'save', zone: { area: { shape: 'circle', size: 10 } } };
    expect(specErrors(badZone).length).toBeGreaterThan(0);

    const { key, name, ...materialized } = sanctuary;
    expect(name).toBe('Sanctuary');
    expect(materializedErrors(materialized)).toEqual([]);
    expect(materializedErrors({ ...materialized, key })).not.toEqual([]);
    expect(materializedErrors({ ...materialized, name })).not.toEqual([]);
  });

  it('validateSpec: семантические требования primary (utility/shape)', () => {
    expect(validateSpec({ key: 'TEST:NoUtility', name: 'NoUtility', primary: 'utility' })).toContainEqual({
      code: 'utilityWithoutKind',
    });
    expect(validateSpec({ key: 'TEST:NoShape', name: 'NoShape', primary: 'shape', save: { ability: 'wis' } })).toContainEqual(
      { code: 'shapeWithoutShape' }
    );
    expect(
      validateSpec({ key: 'TEST:ShapeBad', name: 'ShapeBad', primary: 'effect', shape: { kind: 'polymorph' } })
    ).toContainEqual({ code: 'shapeOnlyWithSave' });
  });

  it('validateSpec: недопустимые пары «цель × режим» модификаторов', () => {
    const bad = validateSpec({
      key: 'TEST:BadMod',
      name: 'BadMod',
      primary: 'effect',
      effects: [
        {
          id: 'e',
          name: 'Bad',
          duration: { type: 'permanent' },
          to: 'targets',
          modifiers: [{ target: 'ac', mode: 'immunity', value: 2 }],
        },
      ],
    });
    expect(bad).toContainEqual({ code: 'modifierBadMode', params: { target: 'ac', mode: 'immunity' } });

    const ok = validateSpec({
      key: 'TEST:GoodMod',
      name: 'GoodMod',
      primary: 'effect',
      effects: [
        {
          id: 'e',
          name: 'Good',
          duration: { type: 'permanent' },
          to: 'targets',
          modifiers: [
            { target: 'ac', mode: 'set', value: 16 },
            { target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } },
            { target: 'save', mode: 'advantage' },
          ],
        },
      ],
    });
    expect(ok).toEqual([]);
  });

  it('effectTriggers в схеме покрывает весь список TriggerEvent', () => {
    const defs = (AUTOMATION_SPEC_SCHEMA as { $defs: Record<string, { properties?: Record<string, unknown> }> }).$defs;
    expect(Object.keys(defs.effectTriggers?.properties ?? {}).sort()).toEqual([...TRIGGER_EVENTS].sort());
  });
});
