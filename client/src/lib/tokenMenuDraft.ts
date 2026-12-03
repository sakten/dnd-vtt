import {
  DEFAULT_SPEED,
  type ConditionInstance,
  type Faction,
  type Sense,
  type Token,
  type TokenFields,
  type TokenStatblock,
} from 'shared/domain';
import { mergeConditions, valuesEqual } from 'shared/rules';

/** Всё, что TokenMenu держит в локальном черновике. */
export interface TokenMenuSnapshot {
  fields: TokenFields;
  hpCurrent: number;
  hpTemp: number;
  speed: number;
  elevation: number;
  senses: Sense[];
  faction: Faction;
  visible: boolean;
  conditions: ConditionInstance[];
  statblock?: TokenStatblock;
}

/** Поля паспорта в том же нормализованном виде, что и черновик меню. */
export function tokenFieldsOf(token: Token): TokenFields {
  return {
    name: token.name,
    description: token.description,
    imageUrl: token.imageUrl,
    initiativeBonus: token.initiativeBonus ?? '',
    cells: token.cells,
    round: token.round,
    isPlayerToken: token.isPlayerToken,
    owner: token.owner,
    attacks: token.attacks,
    ac: token.ac,
    hpMax: token.hpMax,
    showStats: token.showStats,
    canInteract: token.canInteract ?? false,
    damageDefenses: token.damageDefenses ?? [],
  };
}

export function tokenMenuSnapshot(token: Token): TokenMenuSnapshot {
  return structuredClone({
    fields: tokenFieldsOf(token),
    hpCurrent: token.hpCurrent ?? 0,
    hpTemp: token.hpTemp ?? 0,
    speed: token.speed ?? DEFAULT_SPEED,
    elevation: token.elevation ?? 0,
    senses: token.senses ?? [],
    faction: token.faction ?? 'neutral',
    visible: token.visible !== false,
    conditions: token.conditions ?? [],
    statblock: token.statblock,
  });
}

export interface TokenMenuPatchResult {
  patch: Partial<Token>;
  /** Дельта текущего HP от самого свежего значения; 0 — не отправлять. */
  hpDelta: number;
}

/**
 * Патч формы токена: только поля, изменённые относительно снимка при открытии.
 * Устаревшие HP/высота/условия не попадают в патч, если игрок их не трогал.
 */
export function tokenMenuPatch(
  base: TokenMenuSnapshot,
  draft: TokenMenuSnapshot,
  latest: Token,
  opts: { isDm: boolean; hpManual: boolean }
): TokenMenuPatchResult {
  const patch: Record<string, unknown> = {};
  const draftFields = draft.fields as unknown as Record<string, unknown>;
  const baseFields = base.fields as unknown as Record<string, unknown>;
  for (const key of Object.keys(draftFields)) {
    if (!valuesEqual(draftFields[key], baseFields[key])) patch[key] = draftFields[key];
  }

  if (!valuesEqual(draft.hpTemp, base.hpTemp)) patch.hpTemp = draft.hpTemp;
  if (!valuesEqual(draft.conditions, base.conditions)) {
    patch.conditions = mergeConditions(base.conditions, draft.conditions, latest.conditions ?? []);
  }

  if (opts.isDm) {
    if (!valuesEqual(draft.speed, base.speed)) patch.speed = draft.speed;
    if (!valuesEqual(draft.senses, base.senses)) patch.senses = draft.senses;
    if (draft.faction !== base.faction) patch.faction = draft.faction;
    if (draft.visible !== base.visible) patch.visible = draft.visible;
    // Удаление статблока отдельным null-патчем пока не поддержано; не шлём undefined-ключ.
    if (draft.statblock !== undefined && !valuesEqual(draft.statblock, base.statblock)) {
      patch.statblock = draft.statblock;
    }
    if (!valuesEqual(draft.elevation, base.elevation)) patch.elevation = draft.elevation;
  }

  // Пока персонаж в форме, описание/подошва — витрина зверя.
  if (latest.shape) {
    delete patch.description;
    delete patch.cells;
  }

  const hpDelta =
    opts.hpManual && draft.hpCurrent !== base.hpCurrent
      ? Math.round(draft.hpCurrent) - Math.round(latest.hpCurrent ?? 0)
      : 0;

  return { patch: patch as Partial<Token>, hpDelta };
}
