/**
 * Compiler/editor API автоматизации (R16): компиляция спеков, материализация
 * канонических записей и валидация. Runtime-потребители используют
 * `automationForSpell`/`automationForAction` из корневого `shared`.
 */

export { compileSpec, formatSpecIssues, resolveSpec, validateSpec } from './rules/automation/compile';
export { generatedAutomation } from './rules/automation/generate';
export { syncChoiceDamage } from './rules/automation/choices';
export { materializeAutomation, materializeSpell } from './rules/automation/materialize';
export { AUTOMATION_SPECS } from './rules/automation/specs';
export type { AutomationOptions, SpellVariantDef } from './rules/automation/variants';
export type * from './domain/automationSpec';
