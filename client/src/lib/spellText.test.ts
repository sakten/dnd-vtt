import { describe, expect, it } from 'vitest';
import spellsData from 'shared/spellsData';
import type { Spell } from 'shared/domain';
import { setLocale } from '../i18n';
import { spellLevelLabel, spellMechanics, spellSchoolLabel } from './spellText';

const fireball = spellsData.spells.find((s) => s.key === 'XPHB:Fireball') as Spell;
const swordBurst = spellsData.spells.find((s) => s.key === 'TCE:Sword Burst') as Spell;
const shillelagh = spellsData.spells.find((s) => s.key === 'XPHB:Shillelagh') as Spell;
const healingWord = spellsData.spells.find((s) => s.key === 'XPHB:Healing Word') as Spell;

describe('spellText', () => {
  it('битая автоматизация кастома — подсказка вместо падения', () => {
    setLocale('ru');
    const broken = {
      ...fireball,
      key: 'CUSTOM:Broken',
      name: 'Broken',
      automation: {
        primary: 'save',
        save: { ability: 'dex' },
        effects: [
          {
            id: 'e',
            name: 'Broken',
            duration: { type: 'permanent' },
            to: 'targets',
            modifiers: [{ target: 'ac', mode: 'immunity', value: -2 }],
            conditions: [],
          },
        ],
      },
    } as unknown as Spell;
    expect(() => spellMechanics(broken)).not.toThrow();
    expect(spellMechanics(broken).join(' ')).toContain('повреждена');
  });

  it('RU: сводка локализована, нотация «к», школа и круг по-русски', () => {
    setLocale('ru');
    const lines = spellMechanics(fireball).join(' | ');
    expect(lines).toContain('Действие: 1 действие');
    expect(lines).toContain('Дистанция: 150 фт');
    expect(lines).toContain('Область: сфера (20 фт)');
    expect(lines).toContain('Длительность: мгновенно');
    expect(lines).toContain('Спасбросок: Ловкость');
    expect(lines).toContain('Урон: 8к6 огонь');
    expect(lines).toContain('при успехе — половина');
    expect(lines).toContain('Компоненты: В, С, М');
    expect(lines).not.toMatch(/\b(Action|Range|Duration|Damage)\b/);
    expect(spellSchoolLabel('Evocation')).toBe('Воплощение');
    expect(spellLevelLabel(3)).toBe('3 круг');
    expect(spellLevelLabel(0)).toBe('Фокусы');
  });

  it('EN: сводка без кириллицы, официальные термины', () => {
    setLocale('en');
    const lines = spellMechanics(fireball).join(' | ');
    expect(lines).not.toMatch(/[А-Яа-яЁё]/);
    expect(lines).toContain('Action: 1 Action');
    expect(lines).toContain('Range: 150 ft.');
    expect(lines).toContain('Area: sphere (20 ft.)');
    expect(lines).toContain('Duration: Instantaneous');
    expect(lines).toContain('Save: Dexterity');
    expect(lines).toContain('Damage: 8d6 fire');
    expect(lines).toContain('half on success');
    expect(spellSchoolLabel('Evocation')).toBe('Evocation');
    expect(spellSchoolLabel('Unknown')).toBe('Unknown');
    expect(spellLevelLabel(3)).toBe('Level 3');
    expect(spellLevelLabel(0)).toBe('Cantrips');
  });

  it('EN: Sword Burst — целиком английский (регресс смешанного RU/EN тултипа)', () => {
    setLocale('en');
    const lines = spellMechanics(swordBurst).join(' | ');
    expect(lines).not.toMatch(/[А-Яа-яЁё]/);
    expect(lines).toContain('Action: 1 Action');
    expect(lines).toContain('Range: 5 ft.');
    expect(lines).toContain('Save: Dexterity');
    expect(lines).toContain('Damage: 1d6, 2d6, 3d6, 4d6 force');
    expect(lines).toContain('Components: V');
  });

  it('RU: Shillelagh — кость оружия не выдаётся за урон заклинания', () => {
    setLocale('ru');
    const lines = spellMechanics(shillelagh).join(' | ');
    expect(lines).not.toContain('Урон:');
    expect(lines).not.toContain('2к6');
    expect(lines).toContain('Длительность: 1 мин');
  });

  it('Healing Word — «Лечение», а не «Урон»', () => {
    setLocale('ru');
    const ru = spellMechanics(healingWord).join(' | ');
    expect(ru).toContain('Лечение: 2к4');
    expect(ru).not.toContain('Урон:');
    setLocale('en');
    const en = spellMechanics(healingWord).join(' | ');
    expect(en).toContain('Healing: 2d4');
    expect(en).not.toContain('Damage:');
  });

  it('RU: Sword Burst — целиком русский', () => {
    setLocale('ru');
    const lines = spellMechanics(swordBurst).join(' | ');
    expect(lines).toContain('Спасбросок: Ловкость');
    expect(lines).toContain('Урон: 1к6, 2к6, 3к6, 4к6 силовой');
    expect(lines).toContain('Компоненты: В');
    expect(spellSchoolLabel('Conjuration')).toBe('Вызов');
  });
});
