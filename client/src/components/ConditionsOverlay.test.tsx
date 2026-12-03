import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LightArea, MapInfo } from 'shared/domain';
import { makeMap, makeScene, makeToken } from '../test/fixtures';
import { useGameStore } from '../store/useGameStore';
import ConditionsOverlay from './ConditionsOverlay';

const area = (kind: LightArea['kind']): LightArea[] => [{ id: 'fog1', kind, x: 0, y: 0, w: 250, h: 150 }];

const enemy = () =>
  makeToken('enemy', {
    name: 'Враг',
    x: 75,
    y: 25,
    effects: [{ id: 'ef1', name: 'Метка охотника', duration: { type: 'permanent' }, modifiers: [] }],
  });
const hero = () => makeToken('hero', { name: 'Герой', isPlayerToken: true, x: 25, y: 25 });

function setup(opts: { fogSight: number; kind?: LightArea['kind']; role?: 'player' | 'dm' }): MapInfo {
  const map = { ...makeMap('m1', [hero(), enemy()]), lightAreas: area(opts.kind ?? 'obscured') };
  useGameStore.setState({
    selfId: 'p1',
    role: opts.role ?? 'player',
    testMode: false,
    scene: makeScene([map]),
    viewMapId: 'm1',
    currentCharacterId: null,
    optionalRules: { surrounded: false, fogSight: opts.fogSight },
  });
  return map;
}

beforeEach(() => {
  localStorage.clear();
});

describe('ConditionsOverlay: чипы на видимых в мгле токенах', () => {
  it('соседний токен в тяжёлой мгле виден по опции «Видимость в мгле»', () => {
    setup({ fogSight: 1 });
    render(<ConditionsOverlay />);
    expect(screen.getByText('Метка охотника')).toBeTruthy();
  });

  it('без опции соседний токен в мгле не виден — чипов нет', () => {
    setup({ fogSight: 0 });
    const { container } = render(<ConditionsOverlay />);
    expect(screen.queryByText('Метка охотника')).toBeNull();
    expect(container.querySelector('.cond-overlay-row')).toBeNull();
  });

  it('магическую тьму опция не пробивает', () => {
    setup({ fogSight: 1, kind: 'magical' });
    render(<ConditionsOverlay />);
    expect(screen.queryByText('Метка охотника')).toBeNull();
  });

  it('DM видит чипы без ограничений обзора', () => {
    setup({ fogSight: 0, role: 'dm' });
    render(<ConditionsOverlay />);
    expect(screen.getByText('Метка охотника')).toBeTruthy();
  });
});
