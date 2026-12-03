import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AbilityKey } from 'shared/domain';
import { collectText } from 'shared/rules';

/**
 * Сборка `shared/src/data/feats.json` из данных 5e.tools (R8.8, слой выборов).
 * Источник: XPHB (PHB'24), категории origin/general/fightingStyle; эпические дары (EB) — вне 1–12.
 * Ключ — `XPHB:<camelName>`. Механики — ручной слой `rules/feats.ts`.
 * Запуск: `npm run feats`.
 */

const BASE = 'https://raw.githubusercontent.com/5etools-mirror-3/5etools-src/main/data';

type FeatCategory = 'origin' | 'general' | 'fightingStyle';

/** Дополнительные источники: точечный allowlist (FRHoF и т.п.). */
const EXTRA_SOURCES: Record<string, Set<string>> = {
  FRHoF: new Set(['Spellfire Adept']),
};

/** Ручные требования для дополнительных источников (парсер XPHB не трогаем). */
const EXTRA_PREREQS: Record<string, { levelReq?: number; prereq?: string }> = {
  'FRHoF:Spellfire Adept': {
    levelReq: 4,
    prereq: 'Level 4+, Spellfire Spark or Spellcasting/Pact Magic',
  },
};

/** Текст, которого нет в базовых entries (ASI у FRHoF-фитов). */
const EXTRA_TEXT: Record<string, string> = {
  'FRHoF:Spellfire Adept':
    'Ability Score Increase: Increase your Intelligence, Wisdom, or Charisma by 1, to a maximum of 20.',
};

/** Ручные записи вне 5e.tools (third-party): `npm run feats` их не теряет. */
const EXTRA_FEATS: CatalogFeat[] = [
  {
    key: 'VSS:PP2:flexCaster',
    name: 'Flex Caster',
    category: 'general',
    levelReq: 4,
    prereq: 'Level 4+, Spellcasting feature',
    description:
      'Ability Score Increase: Increase your Intelligence, Wisdom, or Charisma by 1, to a maximum of 20.\n\n' +
      'Upcast: When you cast a spell, such as Magic Missile, that can be cast with a higher-level spell slot for more powerful effects, ' +
      'you can expend any additional spell slot to increase the spell’s effective level by 1, to a maximum of level 9.\n\n' +
      'Downcast: When you cast a spell using a higher-level spell slot, you choose to recycle the excess magical energy instead of improving the spell. ' +
      'The spell is cast at its base level and you regain an expended level 1 spell slot.',
  },
  {
    key: 'VSS:PP2:shadowmoorHexer',
    name: 'Shadowmoor Hexer',
    category: 'origin',
    description:
      'Hex: You always have the Hex spell prepared. Use your primary spellcasting ability for it, or your highest ' +
      'spellcasting ability if you have none. You can cast it without expending a spell slot, and you must finish a ' +
      'Long Rest before you can cast it in this way again. You can also cast it using any spell slots you have.\n\n' +
      'Curse Magic: When a creature you have cursed with Hex hits you with an attack roll, it takes Psychic damage ' +
      'equal to your Proficiency Bonus. A creature can take this damage only once per turn.',
  },
];

const CATEGORIES: Record<string, FeatCategory> = {
  O: 'origin',
  G: 'general',
  FS: 'fightingStyle',
  'FS:P': 'fightingStyle',
  'FS:R': 'fightingStyle',
};

interface RawPrerequisite {
  level?: number;
  ability?: Record<string, number>[];
  spellcasting?: boolean;
  feature?: unknown;
}

interface RawAdditionalSpell {
  name?: string;
  ability?: { choose?: string[] };
  known?: Record<string, unknown>;
}

interface RawFeat {
  name?: string;
  source?: string;
  category?: string;
  prerequisite?: (RawPrerequisite | string)[];
  repeatable?: boolean;
  srd52?: boolean;
  entries?: unknown;
  additionalSpells?: RawAdditionalSpell[];
}

interface CatalogFeat {
  key: string;
  name: string;
  category: FeatCategory;
  levelReq?: number;
  prereq?: string;
  repeatable?: boolean;
  abilityChoose?: AbilityKey[];
  spellLists?: { name: string; className: string }[];
  description: string;
}

function camel(name: string): string {
  const words = name
    .replace(/['’]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  return words
    .map((word, index) => (index === 0 ? word.toLowerCase() : word[0]!.toUpperCase() + word.slice(1).toLowerCase()))
    .join('');
}

async function fetchJson<T>(path: string): Promise<T> {
  const url = `${BASE}/${path}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Не удалось скачать ${url}: ${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

const ABILITY_NAMES: Record<string, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

function prerequisiteOf(raw: RawFeat): { levelReq?: number; prereq?: string } {
  const parts: string[] = [];
  let levelReq: number | undefined;
  for (const item of raw.prerequisite ?? []) {
    if (typeof item === 'string') {
      parts.push(item);
      continue;
    }
    if (item.level) {
      levelReq = levelReq === undefined ? item.level : Math.min(levelReq, item.level);
      if (!parts.some((part) => part.startsWith('Level '))) parts.push(`Level ${item.level}+`);
    }
    if (item.ability?.length) {
      parts.push(
        item.ability
          .flatMap((group) => Object.entries(group).map(([key, value]) => `${ABILITY_NAMES[key] ?? key} ${value}+`))
          .join(' or ')
      );
    }
    if (item.spellcasting) parts.push('Spellcasting');
    if (item.feature) parts.push('class feature');
  }
  return { ...(levelReq !== undefined && { levelReq }), ...(parts.length && { prereq: parts.join(', ') }) };
}

function spellListsOf(raw: RawFeat): CatalogFeat['spellLists'] {
  const lists: NonNullable<CatalogFeat['spellLists']> = [];
  for (const entry of raw.additionalSpells ?? []) {
    if (!entry?.name || !entry.known) continue;
    const name = String(entry.name).replace(/ Spells$/i, '');
    lists.push({ name, className: name.toLowerCase() });
  }
  return lists.length ? lists : undefined;
}

function abilityChooseOf(raw: RawFeat): CatalogFeat['abilityChoose'] {
  const choose = raw.additionalSpells?.[0]?.ability?.choose;
  return choose?.length ? (choose as AbilityKey[]) : undefined;
}

/** Убирает служебные маркеры 5e.tools из имени блока (`{@variantrule X|XPHB}` → `X`). */
function plainName(value: string): string {
  return value.replace(/\{@\w+\s+([^|}]+)(?:\|[^}]*)?\}/g, '$1').trim();
}

/**
 * Тексты фита: блоки с именем («Enhanced Unarmed Strike») склеиваются как «Имя: текст»,
 * вводная строка «You gain the following benefits.» отбрасывается.
 */
function benefitLines(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    // `{@table Skill List; Skills|…}` → «skills», иначе в тексте остаётся служебная часть.
    const cleaned = value.replace(/\{@table\s+[^;|}]+;\s*([^|}]+)[^}]*\}/g, '$1');
    const text = collectText(cleaned).join(' ');
    if (text) out.push(text);
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) benefitLines(item, out);
    return out;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const entries = obj.entries ?? obj.items ?? obj.entry;
    if (typeof obj.name === 'string' && entries) {
      const text = collectText(entries).join(' ');
      if (text) out.push(`${plainName(obj.name)}: ${text}`);
      return out;
    }
    if (entries) benefitLines(entries, out);
  }
  return out;
}

function descriptionOf(raw: RawFeat): string {
  const lines = benefitLines(raw.entries).filter(
    (line) => !/^You gain the following benefits\.?$/i.test(line.trim())
  );
  if (lines.length) return lines.join('\n\n');
  const paragraphs = collectText(raw.entries).filter(Boolean);
  return paragraphs.join('\n\n');
}

async function main() {
  const file = await fetchJson<{ feat?: RawFeat[] }>('feats.json');
  const feats: CatalogFeat[] = [];
  for (const raw of file.feat ?? []) {
    const source = raw.source;
    if (!source) continue;
    const name = String(raw.name ?? '').split('|')[0]!.trim();
    if (!name) continue;
    const allowed = source === 'XPHB' || EXTRA_SOURCES[source]?.has(name);
    if (!allowed) continue;
    const category = CATEGORIES[raw.category ?? ''];
    if (!category) continue;
    const extraPrereq = EXTRA_PREREQS[`${source}:${name}`];
    feats.push({
      key: `${source}:${camel(name)}`,
      name,
      category,
      ...(extraPrereq ?? prerequisiteOf(raw)),
      ...(raw.repeatable ? { repeatable: true } : {}),
      ...(abilityChooseOf(raw) ? { abilityChoose: abilityChooseOf(raw) } : {}),
      ...(spellListsOf(raw) ? { spellLists: spellListsOf(raw) } : {}),
      description: [EXTRA_TEXT[`${source}:${name}`], descriptionOf(raw)].filter(Boolean).join('\n\n'),
    });
  }
  feats.push(...EXTRA_FEATS);
  feats.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

  const byCategory: Record<string, number> = {};
  for (const f of feats) byCategory[f.category] = (byCategory[f.category] ?? 0) + 1;

  const dir = dirname(fileURLToPath(import.meta.url));
  const outPath = resolve(dir, '../shared/src/data/feats.json');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(
    outPath,
    JSON.stringify({
      attribution:
        'SRD 5.2 content © Wizards of the Coast LLC, licensed under CC-BY-4.0. ' +
        'Non-SRD feats include name and mechanics only. Flex Caster, Shadowmoor Hexer — VSS:PP2 (third-party).',
      count: feats.length,
      feats,
    })
  );
  console.log(`Записано ${feats.length} черт → ${outPath}`);
  console.log('По категориям:', JSON.stringify(byCategory));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
