import type { ErrorCode, ItemDef, SystemText } from 'shared/domain';
import { findItemDef } from 'shared/rules';
import { t, type MessageKey } from './index';
import { errorText } from './errors';
import { conditionLabel, damageLabel } from './domain';
import { itemDisplayName } from './items';

/** Текст системного сообщения: структурная метка (`code`+`params`) либо прежняя строка. */
export function systemText(
  message: { system?: SystemText; text?: string },
  opts: { customItems?: readonly ItemDef[] } = {}
): string {
  const system = message.system;
  if (!system) return message.text ?? '';
  const params: Record<string, string | number> = { ...system.params };
  if (params.error !== undefined) {
    params.error = errorText({ code: String(params.error) as ErrorCode, params });
  }
  if (params.condition !== undefined) {
    const fallback = params.label !== undefined ? String(params.label) : undefined;
    params.condition = conditionLabel(String(params.condition), fallback);
  }
  if (params.type !== undefined) params.type = damageLabel(String(params.type));
  if (params.itemKey !== undefined) {
    const key = String(params.itemKey);
    const def = findItemDef(key, opts.customItems);
    params.item = def ? itemDisplayName(def) : key;
  }
  // Списки типов урона (Знай врага) — через запятую в params, локализуем каждый.
  for (const key of ['immunities', 'resistances', 'vulnerabilities'] as const) {
    if (params[key] === undefined) continue;
    const list = String(params[key])
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => damageLabel(item));
    params[key] = list.length ? list.join(', ') : '—';
  }
  return t(`system.${system.code}` as MessageKey, params);
}
