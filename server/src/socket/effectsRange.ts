import { gridOfMap, type Token } from 'shared/domain';
import { gridDistanceFeet } from 'shared/rules';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';

/**
 * Снимает эффекты с `breakRange`, если носитель и источник разошлись дальше
 * допустимого (Buzzing Bee, Warding Bond). Вызывается после перемещения любой
 * стороны; отсутствие источника/другая карта — тоже разрыв.
 */
export function breakOutOfRangeEffects(ctx: ConnCtx, room: Room, moved: Token): void {
  const candidates = new Set<Token>([moved]);
  for (const map of room.scene.maps) {
    for (const token of map.tokens) {
      if (token.effects.some((effect) => effect.breakRange && effect.sourceId === moved.id)) {
        candidates.add(token);
      }
    }
  }

  for (const token of candidates) {
    const map = room.scene.maps.find((candidate) => candidate.tokens.includes(token));
    if (!map) continue;
    const grid = gridOfMap(map, room.scene.grid);
    for (const effect of [...token.effects]) {
      const range = effect.breakRange;
      if (!range) continue;
      const source = effect.sourceId ? ctx.manager.locateToken(room, effect.sourceId) : null;
      const broken =
        !source || source.mapId !== map.id || gridDistanceFeet(source.token, token, grid.size) > range.feet;
      if (!broken) continue;
      ctx.manager.removeEffect(room, token, effect.id);
      ctx.emitToken(room, 'token:update', map.id, token);
      ctx.systemMessage(room, {
        code: 'spells.rangeBroken',
        params: { name: token.name, spell: effect.name },
      });
    }
  }
}
