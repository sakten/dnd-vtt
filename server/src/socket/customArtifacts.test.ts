import { describe, expect, it } from 'vitest';
import { normalizeSheet, type CharacterSheet } from 'shared';
import { modifiedValue } from 'shared/rules';
import { hydrateRoom } from '../roomNormalize';
import { toPersistedRoom } from '../room/state';
import { makeConnCtx } from '../test/ctx';
import { makeResources, makeRoom, makeToken } from '../test/fixtures';
import { registerCustomHandlers } from './custom';
import { registerSheetHandlers } from './sheet';

const ARTIFACT_JSON = {
  key: 'CUSTOM:Кольцо точности',
  name: 'Кольцо точности',
  source: 'CUSTOM',
  rarity: 'artifact',
  slot: 'ring',
  description: 'Дар мастера.',
  mechanics: {
    effects: [
      {
        modifiers: [
          { target: 'ac', mode: 'add', value: 1 },
          { target: 'save', mode: 'add', value: 2, filter: { ability: 'wis' } },
          { target: 'attack', mode: 'add', value: 2, filter: { weapon: false, attackType: 'ranged' } },
          { target: 'attack', mode: 'advantage', filter: { weapon: true, attackType: 'melee' } },
          { target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } },
        ],
      },
    ],
  },
};

function dmSetup() {
  const room = makeRoom();
  const f = makeConnCtx(room, { dm: true });
  registerCustomHandlers(f.ctx);
  return { room, f };
}

const lastError = (f: ReturnType<typeof dmSetup>['f']) =>
  (f.selfEvents('chat:error').at(-1)?.payload as { code?: string } | undefined)?.code;

describe('кастомные предметы (артефакты): импорт, валидация, эффекты', () => {
  it('DM импортирует предмет с пассивными модификаторами, фильтры и редкость artifact сохраняются', () => {
    const { room, f } = dmSetup();
    f.invoke('customItem:import', { json: JSON.stringify(ARTIFACT_JSON) });
    expect(room.customItems).toHaveLength(1);
    const item = room.customItems[0]!;
    expect(item).toMatchObject({
      key: 'CUSTOM:Кольцо точности',
      name: 'Кольцо точности',
      source: 'CUSTOM',
      rarity: 'artifact',
      slot: 'ring',
      description: 'Дар мастера.',
    });
    expect(item.consumable).toBeUndefined();
    expect(item.mechanics.effects?.[0]?.modifiers).toEqual([
      { target: 'ac', mode: 'add', value: 1 },
      { target: 'save', mode: 'add', value: 2, filter: { ability: 'wis' } },
      { target: 'attack', mode: 'add', value: 2, filter: { attackType: 'ranged', weapon: false } },
      { target: 'attack', mode: 'advantage', filter: { attackType: 'melee', weapon: true } },
      { target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } },
    ]);
    expect(f.emitted.some((event) => event.event === 'room:customItems')).toBe(true);

    const restored = hydrateRoom(toPersistedRoom(room));
    expect(restored.customItems).toEqual(room.customItems);
  });

  it('битые артефакты и импорт не-DM отклоняются', () => {
    const { room, f } = dmSetup();
    const bad = (patch: Record<string, unknown>) => {
      f.invoke('customItem:import', { json: JSON.stringify({ ...ARTIFACT_JSON, ...patch }) });
      expect(lastError(f)).toBe('customInvalid');
    };
    bad({ slot: 'pocket' });
    bad({ mechanics: { effects: [] } });
    bad({ mechanics: { effects: [{ modifiers: [] }] } });
    bad({ mechanics: { effects: [{ modifiers: [{ target: 'attack', mode: 'add', value: 1, filter: { attackType: 'far' } }] }] } });
    bad({ mechanics: { effects: [{ modifiers: [{ target: 'spellAttack', mode: 'add', value: 1 }] }] } });
    bad({ consumable: 'potion' });
    expect(room.customItems).toHaveLength(0);

    const room2 = makeRoom();
    const player = makeConnCtx(room2, { playerId: 'p1' });
    registerCustomHandlers(player.ctx);
    player.invoke('customItem:import', { json: JSON.stringify(ARTIFACT_JSON) });
    expect(room2.customItems).toHaveLength(0);
  });

  it('надетый кастомный артефакт накладывает скрытые эффекты на токен и снимается при снятии', () => {
    const room = makeRoom({ controllers: { p1: 'lib1' } });
    const token = makeToken('t1', { libraryItemId: 'lib1', ac: '15' });
    room.scene.maps[0]!.tokens.push(token);
    room.sheets.p1 = normalizeSheet({ name: 'Иван', ac: '15', classes: [{ className: 'fighter', level: 5 }] });
    room.resources.p1 = makeResources();
    const dm = makeConnCtx(room, { dm: true });
    registerCustomHandlers(dm.ctx);
    dm.invoke('customItem:import', { json: JSON.stringify(ARTIFACT_JSON) });
    expect(room.customItems).toHaveLength(1);
    const key = room.customItems[0]!.key;

    const f = makeConnCtx(room, { playerId: 'p1' });
    registerSheetHandlers(f.ctx);

    const sheetWith = (equipped: boolean) =>
      normalizeSheet(
        {
          name: 'Иван',
          ac: '15',
          classes: [{ className: 'fighter', level: 5 }],
          inventory: [{ id: 'ring', key, equipped }],
        } as Partial<CharacterSheet>,
        { customItems: room.customItems }
      );
    f.invoke('sheet:update', sheetWith(true));

    const itemEffects = token.effects.filter((effect) => effect.sourceKey?.startsWith('item:'));
    expect(itemEffects).toHaveLength(1);
    expect(itemEffects[0]!.hidden).toBe(true);
    expect(modifiedValue(15, token.effects, 'ac')).toBe(16);
    expect(
      itemEffects[0]!.modifiers.find((mod) => mod.target === 'attack' && mod.mode === 'add')?.filter
    ).toEqual({ attackType: 'ranged', weapon: false });

    // Правка кастомного предмета DM сразу обновляет эффект на надетом предмете.
    dm.invoke('customItem:import', {
      json: JSON.stringify({
        ...ARTIFACT_JSON,
        mechanics: { effects: [{ modifiers: [{ target: 'ac', mode: 'add', value: 3 }] }] },
      }),
    });
    expect(modifiedValue(15, token.effects, 'ac')).toBe(18);

    dm.invoke('customItem:remove', key);
    expect(token.effects.some((effect) => effect.sourceKey?.startsWith('item:'))).toBe(false);

    f.invoke('sheet:update', sheetWith(false));
    expect(token.effects.some((effect) => effect.sourceKey?.startsWith('item:'))).toBe(false);
  });
});
