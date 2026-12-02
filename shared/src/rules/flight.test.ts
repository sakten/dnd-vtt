import { describe, expect, it } from 'vitest';
import type { Token } from '../domain/token';
import { altitudeOf, canFly, distanceWithAltitude, FLY_HEIGHT_FEET, isHigh } from './flight';

const base = {
  altitude: 0,
  conditions: [],
} as unknown as Token;

const flying = { ...base, conditions: [{ key: 'flying', name: 'Полёт', rounds: null }] } as unknown as Token;
const monsterFly = { ...base, statblock: { abilities: {}, fly: true } } as unknown as Token;
const high = { ...flying, altitude: 15 } as unknown as Token;
const highMonster = { ...monsterFly, altitude: 15 } as unknown as Token;
const elevated = { ...base, elevation: 30 } as unknown as Token;

describe('полёт: высота и способность', () => {
  it('altitude 0/15 и canFly из condition/statblock', () => {
    expect(isHigh(base)).toBe(false);
    expect(isHigh(high)).toBe(true);
    expect(canFly(base)).toBe(false);
    expect(canFly(flying)).toBe(true);
    expect(canFly(monsterFly)).toBe(true);
    expect(canFly(highMonster)).toBe(true);
  });

  it('distanceWithAltitude: high vs земля +15, high vs high — без добавки', () => {
    expect(distanceWithAltitude(5, high, base)).toBe(20);
    expect(distanceWithAltitude(5, base, high)).toBe(20);
    expect(distanceWithAltitude(5, high, highMonster)).toBe(5);
    expect(distanceWithAltitude(30, base, base)).toBe(30);
  });

  it('заданная высота elevation > 0 тоже считается high', () => {
    expect(isHigh(elevated)).toBe(true);
    expect(altitudeOf(elevated)).toBe(FLY_HEIGHT_FEET);
    expect(distanceWithAltitude(5, elevated, base)).toBe(20);
    expect(distanceWithAltitude(5, elevated, high)).toBe(5);
  });
});
