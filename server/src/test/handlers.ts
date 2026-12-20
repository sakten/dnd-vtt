import type { AutomationDef, CharacterSheet, PlayerResources } from 'shared/domain';
import type { Room } from '../roomTypes';
import { makeResources } from './fixtures';

/** Боевое состояние активной карты комнаты. */
export const combatOf = (room: Room) => room.scene.maps[0]!.combat;

/** Синтетическая зона с эффектом на входе (Web-подобная). */
export const enterZoneDef: AutomationDef = {
  key: 'TEST:Enter',
  name: 'Вход',
  resolution: 'auto',
  zone: {
    area: { shape: 'sphere', size: 20 },
    origin: 'point',
    duration: { type: 'rounds', rounds: 10 },
    triggers: {
      enter: {
        effects: [
          { name: 'Вход', duration: { type: 'permanent' }, to: 'targets', modifiers: [], conditions: ['restrained'] },
        ],
      },
    },
  },
};

/** Лист волшебника 5 уровня с Fireball — база для каст-тестов. */
export function casterSheet(): CharacterSheet {
  return {
    name: 'Волшебник',
    senses: [],
    abilities: { str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 10 },
    proficiencyBonus: '3',
    saves: {},
    skills: {},
    attacks: [],
    classes: [{ className: 'wizard', level: 5 }],
    spells: [{ key: 'XPHB:Fireball', className: 'wizard' }],
    hpMax: '30',
    ac: '12',
    acManual: true,
    speed: 30,
    damageDefenses: [],
  };
}

/** Ресурсы кастера под `casterSheet`: 30 HP и одна ячейка 3 уровня. */
export function casterResources(): PlayerResources {
  return makeResources({
    hp: { current: 30, max: 30, temp: 0, deathSuccesses: 0, deathFailures: 0 },
    spellSlots: [{ level: 3, current: 1, max: 1 }],
  });
}
