import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterSheet, Spell } from 'shared/domain';
import { PRIMAL_ORDER_KEY } from 'shared/rules';
import { defaultSheet } from '../lib/sheet';
import { useSpells } from '../lib/useSpells';
import SpellsPanel from './SpellsPanel';

vi.mock('../lib/useSpells', () => ({ useSpells: vi.fn(), useSpellByKey: vi.fn() }));
vi.mock('../i18n/useLocalizedText', () => ({ useSpellText: vi.fn() }));
vi.mock('./SpellTooltip', () => ({
  useSpellTooltip: () => ({ handlers: () => ({}), node: null }),
}));

const spell = (key: string, name: string, level: number, extra: Partial<Spell> = {}): Spell => ({
  key,
  name,
  source: 'CUSTOM',
  level,
  school: 'Evocation',
  time: [{ number: 1, unit: 'action' }],
  range: { type: 'point', distance: { type: 'feet', amount: 60 } },
  components: { v: true, s: true },
  duration: [{ type: 'instant' }],
  classes: ['wizard'],
  description: ['test'],
  ...extra,
});

const fireball = spell('CUSTOM:Fireball', 'Огненный шар', 3, { concentration: true });
const light = spell('CUSTOM:Light', 'Свет', 0, { ritual: true });

const onChange = vi.fn();
let sheet: CharacterSheet;

beforeEach(() => {
  onChange.mockClear();
  vi.mocked(useSpells).mockReset();
  sheet = {
    ...defaultSheet(),
    classes: [{ className: 'wizard', level: 5 }],
    abilities: { ...defaultSheet().abilities, int: 16 },
    spellAbility: 'int',
    spells: [{ key: fireball.key, className: 'wizard' }],
  };
});

describe('SpellsPanel', () => {
  it('показывает загрузку и отсутствие кастеров', () => {
    vi.mocked(useSpells).mockReturnValue(null);
    const { rerender } = render(<SpellsPanel sheet={sheet} onChange={onChange} />);
    expect(screen.getByText('Загрузка заклинаний…')).toBeInTheDocument();

    vi.mocked(useSpells).mockReturnValue([]);
    rerender(<SpellsPanel sheet={{ ...sheet, classes: [] }} onChange={onChange} />);
    expect(screen.getByText('Нет заклинательных классов.')).toBeInTheDocument();
  });

  it('рисует класс, ячейки и выбранное заклинание, удаляет его', () => {
    vi.mocked(useSpells).mockReturnValue([fireball]);
    render(<SpellsPanel sheet={sheet} onChange={onChange} />);

    expect(screen.getByText('Волшебник')).toBeInTheDocument();
    expect(screen.getByText('Слоты: кастер 5 ур. (до 3 круга)')).toBeInTheDocument();
    expect(screen.getByText('Огненный шар')).toBeInTheDocument();
    expect(screen.getByTitle('Концентрация')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Убрать'));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('учитывает бонус к СЛ заклинаний от эффектов/предметов', () => {
    vi.mocked(useSpells).mockReturnValue([fireball]);
    const effects = [
      {
        id: 'rod',
        name: 'Жезл',
        duration: { type: 'permanent' as const },
        modifiers: [{ id: 'm1', target: 'spellDc' as const, mode: 'add' as const, value: 2 }],
      },
    ];
    render(<SpellsPanel sheet={sheet} effects={effects as never} onChange={onChange} />);
    // База: 8 + 2 (владение) + 3 (Инт) = 13; предмет даёт +2 к СЛ.
    expect(screen.getByText(/DC 15, атака \+5/)).toBeInTheDocument();
  });

  it('Природный орден (Маг): лимит заговоров друида увеличен на 1', () => {
    const cantrip = spell('CUSTOM:Druidcraft', 'Искусство друидов', 0, { classes: ['druid'] });
    vi.mocked(useSpells).mockReturnValue([cantrip]);
    const druid: CharacterSheet = {
      ...defaultSheet(),
      classes: [{ className: 'druid', level: 1 }],
      abilities: { ...defaultSheet().abilities, wis: 16 },
    };
    const { rerender } = render(<SpellsPanel sheet={druid} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Добавить заклинание' }));
    expect(screen.getByText(/фокусы 0\/2/)).toBeInTheDocument();

    rerender(
      <SpellsPanel
        sheet={{ ...druid, choices: [{ kind: 'featureOption', key: PRIMAL_ORDER_KEY, list: 'magician' }] }}
        onChange={onChange}
      />
    );
    expect(screen.getByText(/фокусы 0\/3/)).toBeInTheDocument();
  });

  it('открывает пикер и добавляет второе заклинание', () => {
    vi.mocked(useSpells).mockReturnValue([fireball, light]);
    render(<SpellsPanel sheet={sheet} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: '+ Добавить заклинание' }));
    expect(screen.getByText('Волшебник: заклинания')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Свет/ }));

    expect(onChange).toHaveBeenCalledWith([
      { key: fireball.key, className: 'wizard' },
      { key: light.key, className: 'wizard' },
    ]);
  });
});
