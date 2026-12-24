import { DEFAULT_SPEED, statNumber } from '../domain/core';
import type { ItemDef } from '../domain/items';
import type { LibraryItem, Token, TokenFields } from '../domain/token';
import { normalizeTokenFields } from '../fields';
import { normalizeConditions, normalizeEffects } from './effects';
import { isRecord } from './guards';
import { normalizeInventory } from './items';
import { normalizeSenses } from './sense';

export interface NormalizeEntityOptions {
  /** Лимит имени: 40 — токен, 60 — предмет библиотеки. */
  nameLimit?: number;
  /** Кастомные предметы комнаты для инвентаря токена (`CUSTOM:`). */
  customItems?: readonly ItemDef[];
}

/**
 * Полная нормализация токена: поля реестра `TokenFields` + боевые поля вне него.
 * Неизвестные поля сохраняются (прямая и обратная совместимость формата).
 */
export function normalizeToken(raw: unknown, opts: NormalizeEntityOptions = {}): Token {
  const source = isRecord(raw) ? raw : {};
  const fields = normalizeTokenFields(source as Partial<TokenFields>, opts.nameLimit ?? 40);
  const token: Token = {
    ...(source as unknown as Token),
    ...fields,
    libraryItemId: typeof source.libraryItemId === 'string' ? source.libraryItemId : '',
    hpCurrent:
      typeof source.hpCurrent === 'number' && Number.isFinite(source.hpCurrent)
        ? source.hpCurrent
        : statNumber(fields.hpMax),
    hpTemp:
      typeof source.hpTemp === 'number' && Number.isFinite(source.hpTemp)
        ? Math.max(0, Math.round(source.hpTemp))
        : 0,
    faction:
      source.faction === 'ally' || source.faction === 'enemy' || source.faction === 'neutral'
        ? source.faction
        : 'neutral',
    speed:
      typeof source.speed === 'number' && Number.isFinite(source.speed)
        ? Math.max(0, Math.round(source.speed))
        : DEFAULT_SPEED,
    altitude: source.altitude === 15 ? 15 : 0,
    senses: normalizeSenses(source.senses),
    conditions: normalizeConditions(source.conditions),
    effects: normalizeEffects(source.effects),
  };
  if (source.inventory !== undefined) {
    const inventory = normalizeInventory(source.inventory, { customItems: opts.customItems });
    if (inventory.length) token.inventory = inventory;
    else delete token.inventory;
  }
  if (isRecord(source.itemResources)) {
    const resources: Record<string, number> = {};
    for (const [key, value] of Object.entries(source.itemResources)) {
      if (!key || typeof value !== 'number' || !Number.isFinite(value)) continue;
      resources[key] = Math.max(0, Math.round(value));
    }
    if (Object.keys(resources).length) token.itemResources = resources;
    else delete token.itemResources;
  } else if (source.itemResources !== undefined) {
    delete token.itemResources;
  }
  if (!token.statblock) delete token.statblock;
  return token;
}

/** Полная нормализация предмета библиотеки. */
export function normalizeLibraryItem(raw: unknown): LibraryItem {
  const source = (isRecord(raw) ? raw : {}) as Record<string, unknown>;
  const fields = normalizeTokenFields(source as Partial<TokenFields>, 60);
  const item: LibraryItem = {
    ...(source as unknown as LibraryItem),
    ...fields,
    id: typeof source.id === 'string' ? source.id : '',
    createdBy: typeof source.createdBy === 'string' ? source.createdBy.slice(0, 64) : '',
  };
  const conditions = normalizeConditions(source.conditions);
  if (conditions.length) item.conditions = conditions;
  else delete item.conditions;
  return item;
}
