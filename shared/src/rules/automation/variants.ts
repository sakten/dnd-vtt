import type { MaterializedAutomation, SpellAuto } from '../../domain/spell';
import type { ChoiceSpec } from './spec';
import type { SpellVariantDef } from './types';

/** Отображение параметра выбора спека в параметр UI-варианта (mode/condition — к эффекту). */
const VARIANT_PARAM: Record<ChoiceSpec['param'], SpellVariantDef['param']> = {
  damageType: 'damageType',
  ability: 'ability',
  skill: 'skill',
  command: 'command',
  condition: 'effect',
  mode: 'effect',
  effect: 'effect',
};

/** Источник выбора: каноническая запись/спек-носитель или сам спек (импорт/тесты). */
export type VariantSource = SpellAuto | { automation?: MaterializedAutomation; choices?: ChoiceSpec[] };

/**
 * Варианты каста заклинания (undefined — выбора нет): источник — `choices` канонической
 * записи (`spell.automation`); для спеков/копий (`resolveSpec` при импорте) — сам спек.
 * Показывается первый выбор; мультивыбор — задел конструктора (см. `AUTOMATION.md` §3.5).
 */
export function spellVariantDef(source: VariantSource): SpellVariantDef | undefined {
  const choice = source.automation?.choices?.[0] ?? ('choices' in source ? source.choices?.[0] : undefined);
  return choice ? { param: VARIANT_PARAM[choice.param], options: [...choice.options] } : undefined;
}
