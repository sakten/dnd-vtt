import { describe, expect, it } from 'vitest';
import { makeToken } from '../test/fixtures';
import { tokenMenuPatch, tokenMenuSnapshot } from './tokenMenuDraft';

describe('tokenMenuDraft', () => {
  const token = makeToken('t1', {
    name: 'Гоблин',
    hpCurrent: 30,
    hpMax: '30',
    elevation: 15,
    conditions: [],
  });

  it('отправляет только изменённое поле, без HP/высоты/условий', () => {
    const base = tokenMenuSnapshot(token);
    const draft = tokenMenuSnapshot(token);
    draft.fields.name = 'Гоблин-2';

    const { patch, hpDelta } = tokenMenuPatch(base, draft, token, { isDm: true, hpManual: false });

    expect(patch).toEqual({ name: 'Гоблин-2' });
    expect(hpDelta).toBe(0);
  });

  it('ручная правка HP считается дельтой от свежего значения', () => {
    const base = tokenMenuSnapshot(token);
    const draft = tokenMenuSnapshot(token);
    draft.hpCurrent = 15;
    const latest = { ...token, hpCurrent: 10 };

    const { hpDelta } = tokenMenuPatch(base, draft, latest, { isDm: true, hpManual: true });
    expect(hpDelta).toBe(5);
  });

  it('быстрые кнопки HP не дублируют дельту при сохранении', () => {
    const base = tokenMenuSnapshot(token);
    const draft = tokenMenuSnapshot(token);
    draft.hpCurrent = 15;

    const { hpDelta } = tokenMenuPatch(base, draft, token, { isDm: true, hpManual: false });
    expect(hpDelta).toBe(0);
  });

  it('условия мержатся с серверными, а не заменяют их', () => {
    const base = tokenMenuSnapshot(token);
    const draft = tokenMenuSnapshot(token);
    draft.conditions = [{ key: 'frightened' as const, name: 'Испуган', rounds: 2 }];
    const latest = {
      ...token,
      conditions: [{ key: 'poisoned' as const, name: 'Отравлен', rounds: null }],
    };

    const { patch } = tokenMenuPatch(base, draft, latest, { isDm: true, hpManual: false });
    expect((patch.conditions ?? []).map((c) => c.key).sort()).toEqual(['frightened', 'poisoned']);
  });

  it('elevation отправляет только DM', () => {
    const base = tokenMenuSnapshot(token);
    const draft = tokenMenuSnapshot(token);
    draft.elevation = 30;

    expect(tokenMenuPatch(base, draft, token, { isDm: false, hpManual: false }).patch).not.toHaveProperty(
      'elevation'
    );
    expect(tokenMenuPatch(base, draft, token, { isDm: true, hpManual: false }).patch.elevation).toBe(30);
  });
});
