import { snapToGrid, statNumber, type TokenStatblock } from 'shared/domain';
import {
  isBanished,
  isIncapacitated,
  movementBlocked,
  syncTokenItemResources,
  tokenCells,
} from 'shared/rules';
import {
  isRecord,
  normalizeConditions,
  normalizeEffects,
  normalizeInventory,
  normalizeSenses,
  normalizeStatblock,
  normalizeTokenFieldsPatch,
} from 'shared';
import type { ConnCtx } from './context';
import { fail } from './errors';
import { rejectIfReaction, scopedToken } from './guards';
import { playerScope } from './scope';
import { actorStats } from '../room/actor';
import { syncTurnExtraActions } from '../room/combat';
import { controllerIdOfToken } from '../room/helpers';
import { syncItemEffects } from './itemEffects';
import { endEffectsOnConditions, finalizeRemovedEffects, tokenConditionImmunities } from '../room/effects';
import { endShapeToken } from './shapeLifecycle';
import { endConcentrationOf } from './effects';
import { handleMovementZones } from './zones';
import { handleWillingMoveEffects } from './willingMove';
import { syncSurrounded } from './surrounded';
import { removeTokenCompletely } from './tokenRemove';

/** Производные поля персонажа: в токене не хранятся, в патче игнорируются. */
const CHARACTER_DERIVED_FIELDS = [
  'name',
  'ac',
  'hpMax',
  'speed',
  'senses',
  'attacks',
  'damageDefenses',
  'initiativeBonus',
  'statblock',
] as const;

/** Сигнатура легендарных возможностей статблока (пул и легендарные способности). */
function legendarySignature(statblock: TokenStatblock | undefined): string {
  if (!statblock) return '';
  const abilities = (statblock.actions ?? [])
    .filter((a) => (a.legendaryCost ?? 0) > 0)
    .map((a) => `${a.id}:${a.legendaryCost}:${a.costs.length}`)
    .join(',');
  return `${statblock.legendary?.max ?? 0}|${abilities}`;
}

export function registerTokenHandlers(ctx: ConnCtx) {
  const { manager, isDm, broadcastAll, emitToken, emitChanged, syncCombat } = ctx;
    ctx.on('token:create', (payload) => {
      const scope = playerScope(ctx);
      if (!scope) return;
      if (rejectIfReaction(ctx)) return;
      const { room, playerId } = scope;
      const x = Number(payload?.x);
      const y = Number(payload?.y);
      if (typeof payload?.mapId !== 'string' || typeof payload.libraryItemId !== 'string') return;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const item = room.library.find((i) => i.id === payload.libraryItemId);
      if (!item) return;
      const map = manager.findMap(room, payload.mapId);
      if (!map) return;
      if (!isDm()) {
        const characterId = room.controllers[playerId];
        const characterName = manager.characterName(room, payload.mapId, playerId);
        const ownCharacter = item.isPlayerToken && item.id === characterId;
        const ownSummon = item.isPlayerToken && !!item.owner && item.owner === characterName;
        if (!ownCharacter && !ownSummon) return;
      }
      if (item.isPlayerToken && map.tokens.some((t) => t.libraryItemId === item.id)) return;
      const token = manager.addToken(room, payload.mapId, item, x, y, playerId);
      if (!token) return;
      emitToken(room, 'token:add', payload.mapId, token);
      syncSurrounded(ctx, room, payload.mapId);
      if (manager.combatOf(room, payload.mapId)?.active) {
        manager.addTokenToCombat(room, payload.mapId, token);
        syncCombat(room, payload.mapId);
      }
    });

    ctx.on('token:move', ({ mapId, id, x, y }) => {
      if (rejectIfReaction(ctx, true)) return;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const scope = scopedToken(ctx, mapId, id);
      if (!scope) return;
      const { room, token } = scope;
      if (!isDm() && movementBlocked(token.conditions)) {
        fail(ctx, 'immobile');
        return;
      }
      const fromX = token.x;
      const fromY = token.y;
      token.x = x;
      token.y = y;
      emitToken(room, 'token:update', mapId, token);
      // Перетаскивание (в т.ч. в чужой ход): аура и enter/exit зон тоже срабатывают.
      handleMovementZones(ctx, room, mapId, { token, from: { x: fromX, y: fromY }, to: { x, y } });
      handleWillingMoveEffects(ctx, room, mapId, token, fromX, fromY);
      syncSurrounded(ctx, room, mapId);
    });

    ctx.on('token:walk', ({ mapId, id, path, moveId }) => {
      const scope = scopedToken(ctx, mapId, id);
      if (!scope) return;
      if (!Array.isArray(path) || path.length < 2) return;
      const walkPath = path
        .filter((p) => isRecord(p) && Number.isFinite(p.x) && Number.isFinite(p.y))
        .map((p) => ({ x: Number(p.x), y: Number(p.y) }))
        .slice(0, 400);
      if (walkPath.length < 2) return;
      const walkId = typeof moveId === 'string' && moveId ? moveId.slice(0, 64) : undefined;
      broadcastAll('token:walk', { mapId, id, path: walkPath, ...(walkId ? { moveId: walkId } : {}) });
    });

    ctx.on('token:step', ({ mapId, id, x, y }) => {
      const scope = scopedToken(ctx, mapId, id);
      if (!scope) return;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const { room, token } = scope;
      if (token.x === x && token.y === y) return;
      const fromX = token.x;
      const fromY = token.y;
      token.x = x;
      token.y = y;
      // Вход/выход зон по ходу движения; позицию фиксирует финальный token:move.
      handleMovementZones(ctx, room, mapId, { token, from: { x: fromX, y: fromY }, to: { x, y } });
      handleWillingMoveEffects(ctx, room, mapId, token, fromX, fromY);
      syncSurrounded(ctx, room, mapId);
    });

    ctx.on('token:lock', ({ mapId, id, lock }) => {
      if (typeof lock !== 'boolean') return;
      const scope = scopedToken(ctx, mapId, id);
      if (!scope) return;
      const { room, token } = scope;
      token.lockedBy = lock ? ctx.playerId : null;
      emitToken(room, 'token:update', mapId, token);
    });

    ctx.on('token:patch', ({ mapId, id, patch }) => {
      if (!isRecord(patch)) return;
      if (rejectIfReaction(ctx)) return;
      const scope = scopedToken(ctx, mapId, id);
      if (!scope) return;
      const { room, token } = scope;
      // У токена персонажа статы живут в листе/ресурсах: производные поля патча игнорируем,
      // HP-патч применяем к ресурсам (у монстра — как раньше, прямо в токен).
      const stats = actorStats(room, token);
      const legendaryBefore = legendarySignature(token.statblock);
      const fieldPatch = normalizeTokenFieldsPatch(patch, token);
      // Высота меняется полётом (`token:fly`) или DM-инвариантом; игрок не может
      // вернуть `elevation` устаревшим черновиком меню.
      if (!isDm()) delete fieldPatch.elevation;
      if (stats.character) {
        for (const key of CHARACTER_DERIVED_FIELDS) delete (fieldPatch as Record<string, unknown>)[key];
        // Пока персонаж в форме, её витрина перекрывает эти поля: правки из меню не принимаем.
        if (token.shape) {
          delete (fieldPatch as Record<string, unknown>).description;
          delete (fieldPatch as Record<string, unknown>).cells;
        }
      }
      // Ресайз не должен налезать на чужие подошвы. Проверяем предложенную
      // подошву до применения патча: при пересечении сервер отклоняет изменение,
      // клиент откатывает оптимистичный ресайз.
      const map = ctx.manager.findMap(room, mapId);
      const nextCells = typeof fieldPatch.cells === 'number' ? fieldPatch.cells : undefined;
      if (map && nextCells !== undefined) {
        const size = map.grid.size || 50;
        const w = nextCells * size;
        const h = nextCells * size;
        const x = map.grid.snap ? snapToGrid(token.x, map.grid.offsetX, size, nextCells) : token.x;
        const y = map.grid.snap ? snapToGrid(token.y, map.grid.offsetY, size, nextCells) : token.y;
        const occupied = new Set(
          map.tokens
            .filter((t) => t.id !== token.id && !isBanished(t))
            .flatMap((t) => tokenCells(t, map.grid))
        );
        const footprint = tokenCells({ x, y, w, h }, map.grid);
        if (footprint.some((key) => occupied.has(key))) {
          fail(ctx, 'tokenNoSpace');
          return;
        }
      }
      Object.assign(token, fieldPatch);
      if (nextCells !== undefined) {
        const size = map?.grid.size ?? 50;
        token.w = token.cells * size;
        token.h = token.cells * size;
        // Подошва другого размера центрируется по сетке: чётные размеры — по узлу,
        // нечётные — по центру клетки. От этого зависит origin зрения/аур/FX.
        if (map?.grid.snap) {
          token.x = snapToGrid(token.x, map.grid.offsetX, size, token.cells);
          token.y = snapToGrid(token.y, map.grid.offsetY, size, token.cells);
        }
        // Зоны/ауры с anchor:'source' переезжают за новым центром, состав аур обновляется.
        handleMovementZones(ctx, room, mapId);
        syncSurrounded(ctx, room, mapId);
      }
      if (typeof patch.scale === 'number' && Number.isFinite(patch.scale)) token.scale = patch.scale;
      if (typeof patch.rotation === 'number' && Number.isFinite(patch.rotation)) token.rotation = patch.rotation;
      if (typeof patch.visible === 'boolean') token.visible = patch.visible;
      if (stats.character && stats.controllerId) {
        const res = room.resources[stats.controllerId];
        if (res) {
          if (typeof patch.hpCurrent === 'number' && Number.isFinite(patch.hpCurrent)) {
            const max = res.hp.max > 0 ? res.hp.max : Infinity;
            res.hp.current = Math.max(0, Math.min(max, Math.round(patch.hpCurrent)));
            if (res.hp.current > 0) {
              res.hp.deathSuccesses = 0;
              res.hp.deathFailures = 0;
              delete res.hp.stable;
            }
          }
          if (typeof patch.hpTemp === 'number' && Number.isFinite(patch.hpTemp)) {
            res.hp.temp = Math.max(0, Math.round(patch.hpTemp));
          }
          ctx.emitResources(room, stats.controllerId);
          emitChanged(room, manager.characterTokens(room, stats.controllerId));
        }
      } else {
        if (typeof patch.hpCurrent === 'number' && Number.isFinite(patch.hpCurrent)) {
          token.hpCurrent = Math.max(0, Math.round(patch.hpCurrent));
        }
        if (typeof patch.hpTemp === 'number' && Number.isFinite(patch.hpTemp)) {
          token.hpTemp = Math.max(0, Math.round(patch.hpTemp));
        }
        const maxHp = statNumber(token.hpMax);
        if (maxHp > 0 && token.hpCurrent > maxHp) token.hpCurrent = maxHp;
      }
      if (Array.isArray(patch.conditions)) {
        const hadDead = token.conditions.some((c) => c.key === 'dead');
        // Если эффекты меняются этим же патчем, иммунитет и живые состояния считаем
        // по их новому набору.
        const futureEffects = Array.isArray(patch.effects) ? normalizeEffects(patch.effects) : token.effects;
        // Состояние с effectId обязано ссылаться на живой эффект: иначе устаревший
        // клиентский черновик вернёт `flying` после снятия Fly и полёт не закончится.
        const futureEffectIds = new Set(futureEffects.map((e) => e.id));
        const next = normalizeConditions(patch.conditions).filter(
          (c) => !c.effectId || futureEffectIds.has(c.effectId)
        );
        // Иммунитет к состояниям (Heroism, Freedom of Movement, бестиарий) действует
        // и для ручной правки: новые иммунные состояния не добавляются, снятие — можно.
        const before = new Set(token.conditions.map((c) => c.key));
        const immune = tokenConditionImmunities(room, { ...token, effects: futureEffects });
        token.conditions = next.filter((c) => !immune.has(c.key) || before.has(c.key));
        // Недееспособность с панели условий снимает форму так же, как через эффекты (XPHB).
        if (token.shape && isIncapacitated(token.conditions)) endShapeToken(ctx, room, mapId, token);
        // Ручное снятие «Мёртв» = оживление: death-сейвы сбрасываются, лежачий — «Без сознания».
        if (hadDead && !token.conditions.some((c) => c.key === 'dead') && stats.controllerId) {
          emitChanged(room, manager.clearDeadState(room, stats.controllerId));
          ctx.emitResources(room, stats.controllerId);
        }
      }
      if (Array.isArray(patch.effects)) {
        const next = normalizeEffects(patch.effects);
        const nextIds = new Set(next.map((e) => e.id));
        const removed = token.effects.filter((e) => !nextIds.has(e.id));
        const oldIds = new Set(token.effects.map((e) => e.id));
        token.effects = next;
        for (const effect of next) {
          if (!oldIds.has(effect.id)) manager.changeMaxHp(room, token, effect, 1);
        }
        finalizeRemovedEffects(manager, room, token, removed);
        syncTurnExtraActions(manager, room, token);
        // Ручное снятие якоря концентрации (меню токена): гасим связанные эффекты и зоны.
        if (removed.some((e) => e.concentration && e.sourceId === token.id)) {
          endConcentrationOf(ctx, room, token, { zones: 'all' });
          ctx.systemMessage(room, { code: 'concentration.ended', params: { name: token.name } });
        } else {
          // Снятие эффекта-цели: если это была последняя цель каста — концентрация гаснет.
          let pruned = false;
          for (const old of removed) {
            if (!old.concentration || !old.sourceId || !old.sourceKey) continue;
            emitChanged(room, manager.pruneConcentration(room, old.sourceId, old.sourceKey));
            pruned = true;
          }
          if (pruned) syncCombat(room, mapId);
        }
      }
      let endedConcentration = false;
      for (const effect of endEffectsOnConditions(manager, room, token)) {
        if (!effect.concentration || !effect.sourceId || !effect.sourceKey) continue;
        emitChanged(room, manager.pruneConcentration(room, effect.sourceId, effect.sourceKey));
        endedConcentration = true;
      }
      if (endedConcentration) syncCombat(room, mapId);
      if (isDm()) {
        if (typeof patch.isPlayerToken === 'boolean') token.isPlayerToken = patch.isPlayerToken;
        if (typeof patch.canInteract === 'boolean') token.canInteract = patch.canInteract;
        if (typeof patch.owner === 'string') token.owner = patch.owner.slice(0, 40);
        if (typeof patch.showStats === 'boolean') token.showStats = patch.showStats;
        if (patch.faction === 'ally' || patch.faction === 'enemy' || patch.faction === 'neutral') {
          token.faction = patch.faction;
        }
        if (!stats.character) {
          if (typeof patch.speed === 'number' && Number.isFinite(patch.speed)) {
            token.speed = Math.max(0, Math.round(patch.speed));
          }
          if (Array.isArray(patch.senses)) {
            token.senses = normalizeSenses(patch.senses);
          }
          if ('statblock' in patch) {
            const statblock = normalizeStatblock(patch.statblock);
            if (statblock) token.statblock = statblock;
            else delete token.statblock;
          }
        }
      }
      if (typeof patch.name === 'string' && manager.combatOf(room, mapId)?.active) {
        manager.renameCombatantByToken(room, mapId, id, token.name);
      }
      if (legendarySignature(token.statblock) !== legendaryBefore && manager.combatOf(room, mapId)?.active) {
        manager.redistributeSlots(room, mapId);
      }
      emitToken(room, 'token:update', mapId, token);
      if (manager.combatOf(room, mapId)?.active) syncCombat(room, mapId);
    });

    ctx.on('token:inventory', ({ mapId, id, inventory }) => {
      const scope = scopedToken(ctx, mapId, id, { dmOnly: true });
      if (!scope) return;
      const { room, token } = scope;
      if (controllerIdOfToken(room, token) || !Array.isArray(inventory)) {
        fail(ctx, 'badRequest');
        return;
      }
      const normalized = normalizeInventory(inventory, { customItems: room.customItems });
      if (normalized.length) token.inventory = normalized;
      else delete token.inventory;
      syncTokenItemResources(token, room.customItems);
      syncItemEffects(ctx, room, mapId, token, token.inventory);
      emitChanged(room, [{ mapId, token }]);
    });

    ctx.on('token:hp', ({ mapId, id, delta }) => {
      if (!Number.isFinite(delta)) return;
      const scope = scopedToken(ctx, mapId, id, { dmOnly: true });
      if (!scope) return;
      const { room, token } = scope;
      ctx.applyHp(room, mapId, token, Math.round(delta), { concentration: false });
    });

    ctx.on('token:remove', ({ mapId, id }) => {
      const scope = scopedToken(ctx, mapId, id);
      if (!scope) return;
      const { room, token } = scope;
      removeTokenCompletely(ctx, room, mapId, token);
    });

}
