import type { Token } from '../domain/token';

/** Высота «высоко» и стоимость одного перехода (по домашнему правилу). */
export const FLY_HEIGHT_FEET = 15;
export const FLY_STEP_FEET = 15;

type AltitudeHolder = Pick<Token, 'altitude' | 'elevation'>;
type Flyer = Pick<Token, 'conditions' | 'statblock'>;

/** Текущая высота токена: 0 — земля/низко, 15 — высоко. */
export function altitudeOf(token: AltitudeHolder | null | undefined): number {
  return isHigh(token) ? FLY_HEIGHT_FEET : 0;
}

/** Токен сейчас высоко: полёт 15 фт или заданная высота больше нуля. */
export function isHigh(token: AltitudeHolder | null | undefined): boolean {
  return (token?.elevation ?? 0) > 0 || token?.altitude === FLY_HEIGHT_FEET;
}

/** Может ли токен летать: у игрока — condition `flying`, у монстра — statblock.fly. */
export function canFly(token: Flyer | null | undefined): boolean {
  if (!token) return false;
  return token.conditions.some((condition) => condition.key === 'flying') || token.statblock?.fly === true;
}

/** Высоты двух токенов различаются (high ↔ земля). */
export function altitudeDiffers(a: AltitudeHolder | null | undefined, b: AltitudeHolder | null | undefined): boolean {
  return isHigh(a) !== isHigh(b);
}

/**
 * Горизонтальная дистанция с учётом высоты: high vs земля — +15 фт.
 * Для high vs high высота не добавляется.
 */
export function distanceWithAltitude(
  horizontalFeet: number,
  a: AltitudeHolder | null | undefined,
  b: AltitudeHolder | null | undefined
): number {
  return horizontalFeet + (altitudeDiffers(a, b) ? FLY_HEIGHT_FEET : 0);
}
