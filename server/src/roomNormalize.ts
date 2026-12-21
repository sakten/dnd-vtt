import type { CharacterSheet, EffectInstance, PlayerResources, Scene } from 'shared/domain';
import { isRecord, normalizeLibraryItem, normalizeScene, normalizeSheet } from 'shared';
import { syncChoiceDamage } from 'shared/automation';
import { normalizeChestContents, syncTokenItemResources } from 'shared/rules';
import type { Room } from './roomTypes';
import type { PersistedRoom } from './room/state';
import { isCustomSpellDef } from './customSpells';
import { normalizeStoredCustomItem } from './customItems';
import { clearCharacterStats } from './room/tokens';

/** Сносит зоны концентрации без живого эффекта-источника (legacy-снимки, сбои). */
function dropOrphanZones(scene: Scene): void {
  const sources = new Set<string>();
  for (const map of scene.maps) {
    for (const token of map.tokens) {
      for (const effect of token.effects) {
        if (effect.concentration && effect.sourceId) sources.add(effect.sourceId);
      }
    }
  }
  for (const map of scene.maps) {
    map.zones = (map.zones ?? []).filter((zone) => !zone.concentration || sources.has(zone.sourceId));
  }
}

/**
 * Сносит аура-эффекты зон, оставшиеся без живой зоны: `zoneId` указывает на
 * исчезнувшую зону — эффект удаляется вместе с состояниями. Без этого Spirit
 * Shroud и подобные ауры навсегда зависают на целях после перезагрузки комнаты.
 */
function dropOrphanZoneEffects(scene: Scene): void {
  const zoneIds = new Set<string>();
  for (const map of scene.maps) {
    for (const zone of map.zones ?? []) zoneIds.add(zone.id);
  }
  for (const map of scene.maps) {
    for (const token of map.tokens) {
      const kept: EffectInstance[] = [];
      for (const effect of token.effects) {
        if (effect.zoneId && !zoneIds.has(effect.zoneId)) continue;
        kept.push(effect);
      }
      if (kept.length === token.effects.length) continue;
      token.effects = kept;
      const alive = new Set(kept.map((e) => e.id));
      token.conditions = token.conditions.filter((c) => !c.effectId || alive.has(c.effectId));
    }
  }
}

function normalizeResourceMap(raw: unknown): Room['resources'] {
  const out: Room['resources'] = {};
  if (!isRecord(raw)) return out;
  for (const [pid, value] of Object.entries(raw)) {
    if (!isRecord(value)) continue;
    const rev = Number(value.rev);
    out[pid] = {
      ...(value as unknown as PlayerResources),
      rev: Number.isFinite(rev) ? Math.max(0, Math.round(rev)) : 0,
    };
  }
  return out;
}

/**
 * Приводит прочитанный с диска PersistedRoom к валидному Room: добирает
 * отсутствующие поля дефолтами, нормализует листы и контроллеров.
 * Вход не мутирует — собирает новую комнату (в т.ч. карты и токены).
 */
export function hydrateRoom(p: PersistedRoom): Room {
  // Кастомные предметы (зелья/предметы конструктора) — до сцены: инвентари хранят ключи `CUSTOM:`.
  const customItems = Array.isArray(p.customItems)
    ? p.customItems.map((item) => normalizeStoredCustomItem(item)).filter((item): item is NonNullable<typeof item> => !!item)
    : [];
  const scene = normalizeScene(p.scene as Scene, { customItems });
  dropOrphanZones(scene);
  dropOrphanZoneEffects(scene);
  // Состояния без живого эффекта-источника — мусор от старых снимков/патчей.
  // Особенно важно для `flying`: иначе токен «летает» без эффекта полёта.
  for (const map of scene.maps) {
    for (const token of map.tokens) {
      const effectIds = new Set(token.effects.map((e) => e.id));
      token.conditions = token.conditions.filter((c) => !c.effectId || effectIds.has(c.effectId));
    }
  }
  const controllers: Record<string, string> = {};
  if (isRecord(p.controllers)) {
    for (const [pid, lid] of Object.entries(p.controllers)) {
      if (typeof lid === 'string' && lid) controllers[pid] = lid;
    }
  }
  const sheets: Record<string, CharacterSheet> = {};
  if (isRecord(p.sheets)) {
    for (const [id, sheet] of Object.entries(p.sheets)) {
      sheets[id] = normalizeSheet(sheet, { customItems });
    }
  }
  // Статы персонажей больше не хранятся в токенах (резолвит actorStats): чистим
  // зеркала у токенов, привязанных к игроку — тем же инвариантом, что и при спавне
  // (`clearCharacterStats`; лист может быть ещё не заполнен).
  const characterLibIds = new Set(Object.values(controllers));
  for (const map of scene.maps) {
    for (const token of map.tokens) {
      if (characterLibIds.has(token.libraryItemId)) {
        clearCharacterStats(token);
        continue;
      }
      if (token.inventory || token.itemResources) syncTokenItemResources(token, customItems);
    }
  }
  // Инвентари сундуков: только для существующих сундуков и с известными предметами.
  const chestItems: Room['chestItems'] = {};
  if (isRecord(p.chestItems)) {
    const alive = new Set<string>();
    for (const map of scene.maps) for (const chest of map.chests) alive.add(`${map.id}:${chest.id}`);
    for (const [key, raw] of Object.entries(p.chestItems)) {
      if (!alive.has(key)) continue;
      chestItems[key] = normalizeChestContents(raw, customItems);
    }
  }
  const room: Room = {
    code: p.code,
    name:
      typeof p.name === 'string' && p.name.trim()
        ? p.name.trim().slice(0, 60)
        : `Игра ${p.code.slice(0, 6)}`,
    scene,
    library: Array.isArray(p.library) ? p.library.map((item) => normalizeLibraryItem(item)) : [],
    sheets,
    chat: p.chat ?? [],
    players: Array.isArray(p.players)
      ? p.players.map((pl) => {
          const chance = Number(pl.rollAnimChance);
          const rawClientId = (pl as unknown as { clientId?: unknown }).clientId;
          const clientId = typeof rawClientId === 'string' ? rawClientId.slice(0, 64) : null;
          return {
            ...pl,
            clientId,
            isConnected: false,
            socketId: null,
            rollAnimChance: Number.isFinite(chance) ? Math.max(0, Math.min(100, Math.round(chance))) : 0,
          };
        })
      : [],
    nextZ: p.nextZ ?? 0,
    resources: normalizeResourceMap(p.resources),
    chestItems,
    controllers,
    customSpecs: Array.isArray(p.customSpecs) ? p.customSpecs.filter(isCustomSpellDef).map(syncChoiceDamage) : [],
    customItems,
    testMode: p.testMode === true,
    ...(p.test === true ? { test: true } : {}),
    optionalRules: {
      surrounded: p.optionalRules?.surrounded === true,
      fogSight: Math.max(0, Math.min(10, Math.round(Number(p.optionalRules?.fogSight) || 0))),
    },
  };
  return room;
}
