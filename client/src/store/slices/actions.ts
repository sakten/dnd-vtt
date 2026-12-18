import {
  aimToCursor,
  confirmArea,
  finishMulti,
  pickCondition,
  pickMultiTarget,
  pickTarget,
  placeScatterPoint,
  scatterBack,
  scatterToPlaces,
  startAim,
  startMulti,
  startScatter,
  startTargeting,
  toggleScatterTarget,
  type AimState,
  type InteractionCommand,
} from '../../domain/interaction';
import { areaCellKey, crossesWalls, isBanished, passengerIssue, pointCell, teleportCellsNearTargets, wallsWithZones } from 'shared/rules';
import { emitInMap } from '../helpers';
import { activeGridOf, activeMapOf, tokenById } from '../selectors';
import type { GameState, Slice } from '../types';

export const createActionSlice: Slice<
  Pick<
    GameState,
    | 'runAction'
    | 'castSpell'
    | 'startTargeting'
    | 'cancelTargeting'
    | 'cancelInteraction'
    | 'resolveTargeting'
    | 'chooseCondition'
    | 'cancelCondition'
    | 'startAim'
    | 'aimToCursor'
    | 'cancelAim'
    | 'confirmAim'
    | 'finishWall'
    | 'cycleWallPush'
    | 'skipPassenger'
    | 'endConcentration'
    | 'startMultiTarget'
    | 'addMultiTarget'
    | 'finishMultiTarget'
    | 'cancelMultiTarget'
    | 'startScatter'
    | 'toggleScatterTarget'
    | 'scatterToPlaces'
    | 'scatterBack'
    | 'placeScatterPoint'
    | 'adjustTokenHp'
  >
> = (_set, get) => {
  /** Исполняет команду машины взаимодействия (после сброса режима). */
  const runCommand = (command: InteractionCommand | undefined) => {
    if (!command) return;
    if (command.type === 'runAction') get().runAction(command.tokenId, command.actionId, command.extra);
    else if (command.type === 'castSpell') get().castSpell(command.payload);
    else get().rollAttack(command.payload);
  };

  /** Каст тонкой стены цепочкой: узлы уже заданы (≥1 панели). */
  const castWallPath = (aim: AimState) => {
    const path = aim.wallPath ?? [];
    if (path.length < 2) return;
    _set({ interaction: null });
    get().castSpell({
      tokenId: aim.tokenId,
      spellKey: aim.spellKey ?? '',
      slotLevel: aim.slotLevel,
      advantage: aim.advantage,
      origin: path[0]!,
      path,
      ...(aim.variant ? { variant: aim.variant } : {}),
      ...(aim.pushSide ? { pushSide: aim.pushSide } : {}),
      ...(aim.flex ? { flex: aim.flex } : {}),
    });
  };

  return {
    runAction: (tokenId, actionId, extra) => {
      emitInMap(get, 'action:use', { tokenId, actionId, ...extra });
    },

    castSpell: (payload) => {
      emitInMap(get, 'spell:cast', payload);
    },

    startTargeting: (targeting) => _set({ interaction: startTargeting(targeting) }),

    cancelTargeting: () => _set({ interaction: null }),

    cancelInteraction: () => _set({ interaction: null }),

    resolveTargeting: (targetId) => {
      const it = get().interaction;
      // Lesser/Greater Restoration: после клика по цели показываем выбор состояния
      // (2+ подходящих); с одним применяем сразу, с нулём — сервер вернёт ошибку.
      const target = it?.mode === 'target' ? it.target : null;
      if (
        target &&
        (target.kind === 'action' || target.kind === 'spell') &&
        target.endConditionKeys?.length
      ) {
        const keys = target.endConditionKeys;
        const token = tokenById(activeMapOf(get()), targetId);
        const options = keys.filter((key) => token?.conditions.some((c) => c.key === key));
        if (options.length > 1) {
          _set({
            interaction: {
              mode: 'condition',
              condition: {
                tokenId: target.tokenId,
                targetId,
                ...(target.kind === 'spell'
                  ? {
                      spellKey: target.spellKey,
                      slotLevel: target.slotLevel,
                      metamagic: target.metamagic,
                      flex: target.flex,
                    }
                  : {
                      actionId: target.actionId,
                      slot: target.slot,
                      itemCharges: target.itemCharges,
                    }),
                advantage: target.advantage,
                options,
                label: target.label,
              },
            },
          });
          return;
        }
        if (target.kind === 'spell') {
          emitInMap(get, 'spell:cast', {
            tokenId: target.tokenId,
            spellKey: target.spellKey,
            slotLevel: target.slotLevel,
            advantage: target.advantage,
            targetIds: [targetId],
            ...(options[0] ? { condition: options[0] } : {}),
            ...(target.flex ? { flex: target.flex } : {}),
          });
        } else {
          emitInMap(get, 'action:use', {
            tokenId: target.tokenId,
            actionId: target.actionId,
            slot: target.slot,
            advantage: target.advantage,
            targetIds: [targetId],
            ...(options[0] ? { condition: options[0] } : {}),
            ...(target.itemCharges !== undefined ? { itemCharges: target.itemCharges } : {}),
          });
        }
        _set({ interaction: null });
        return;
      }
      const { next, command } = pickTarget(get().interaction, targetId);
      _set({ interaction: next });
      runCommand(command);
    },

    chooseCondition: (key) => {
      const { next, command } = pickCondition(get().interaction, key);
      _set({ interaction: next });
      runCommand(command);
    },

    cancelCondition: () => _set({ interaction: null }),

    startAim: (payload) => {
      const token = tokenById(activeMapOf(get()), payload.tokenId);
      _set({ interaction: startAim(payload, token) });
    },

    aimToCursor: (cursor) => {
      const state = get();
      const it = state.interaction;
      if (it?.mode !== 'aim') return;
      const map = activeMapOf(state);
      const token = tokenById(map, it.aim.tokenId);
      const grid = activeGridOf(state);
      const next = aimToCursor(it, cursor, token, grid.size || 50, { x: grid.offsetX, y: grid.offsetY });
      if (!next || next.mode !== 'aim') {
        _set({ interaction: next });
        return;
      }
      const aim = next.aim;
      const origin = aim.origin;
      if (!origin) {
        _set({ interaction: next });
        return;
      }
      // Цепочка панелей: blocked уже посчитан в `aimToCursor` (панель вне дистанции).
      if (aim.chain) {
        _set({ interaction: { mode: 'aim', aim } });
        return;
      }
      // Подсветка: путь до точки перекрыт стеной/закрытой дверью — применять нельзя
      // (Dimension Door: точку можно не видеть — путь не проверяем).
      // Телепорт режется только непрозрачными стенами (Force пропускает), обычные цели — режим действий.
      const aimMode = aim.summon || aim.nearTargets ? 'sight' : 'action';
      let blocked = !!map && !!token && !aim.ignoreSight && crossesWalls(token, origin, wallsWithZones(map.walls, map.zones, grid), aimMode);
      // Steel Wind Strike: точка телепорта должна быть рядом с одной из выбранных целей.
      if (!blocked && map && token && aim.nearTargets && aim.nearFeet) {
        const targets = (aim.targetIds ?? []).map((id) => tokenById(map, id)).filter((t) => !!t);
        const cells = teleportCellsNearTargets(targets, map.tokens, grid, wallsWithZones(map.walls, map.zones, grid), aim.nearFeet, aim.tokenId);
        const cell = pointCell({ x: origin.x, y: origin.y }, grid);
        if (!cells.includes(areaCellKey(cell.cx, cell.cy))) blocked = true;
      }
      _set({ interaction: { mode: 'aim', aim: { ...aim, blocked } } });
    },

    cancelAim: () => _set({ interaction: null }),

    /** Телепорт с пассажиром: каст без спутника. */
    skipPassenger: () => {
      const it = get().interaction;
      if (it?.mode !== 'target' || it.target.kind !== 'passenger') return;
      const target = it.target;
      _set({ interaction: null });
      get().castSpell({
        tokenId: target.tokenId,
        spellKey: target.spellKey,
        slotLevel: target.slotLevel,
        advantage: target.advantage,
        origin: target.origin,
        ...(target.flex ? { flex: target.flex } : {}),
      });
    },

    confirmAim: () => {
      const it = get().interaction;
      if (it?.mode === 'aim' && it.aim.blocked) return;
      // Тонкая стена цепочкой (Wall of Ice): клики ставят секции, «Готово» завершает.
      if (it?.mode === 'aim' && it.aim.chain) {
        const aim = it.aim;
        const path = aim.wallPath ?? [];
        if (!path.length) {
          if (!aim.origin) return;
          _set({ interaction: { mode: 'aim', aim: { ...aim, wallPath: [{ ...aim.origin }], direction: null } } });
          return;
        }
        if (!aim.direction) return;
        const nextPath = [...path, { ...aim.direction }];
        // Лимит панелей (10): последняя секция завершает каст автоматически.
        if (nextPath.length - 1 >= (aim.wallMax ?? 1)) {
          castWallPath({ ...aim, wallPath: nextPath });
          return;
        }
        _set({ interaction: { mode: 'aim', aim: { ...aim, wallPath: nextPath, direction: null } } });
        return;
      }
      // Телепорт с пассажиром (Dimension Door/Thunder Step): перед кастом —
      // выбор существа рядом; нет подходящих — кастуем без пассажира.
      if (it?.mode === 'aim') {
        const aim = it.aim;
        const plan = aim.passenger;
        const origin = aim.origin;
        if (plan && origin) {
          const state = get();
          const map = activeMapOf(state);
          const caster = tokenById(map, aim.tokenId);
          const grid = activeGridOf(state);
          const eligible =
            map && caster
              ? map.tokens.filter(
                  (t) => t.id !== caster.id && !isBanished(t) && !passengerIssue(caster, t, grid, plan)
                )
              : [];
          if (eligible.length) {
            _set({
              interaction: {
                mode: 'target',
                target: {
                  kind: 'passenger',
                  tokenId: aim.tokenId,
                  spellKey: aim.spellKey ?? '',
                  slotLevel: aim.slotLevel,
                  advantage: aim.advantage,
                  metamagic: aim.metamagic,
                  label: aim.spellKey ?? '',
                  origin,
                  plan,
                },
              },
            });
            return;
          }
        }
      }
      const { next, command } = confirmArea(it);
      _set({ interaction: next });
      runCommand(command);
    },

    finishWall: () => {
      const it = get().interaction;
      if (it?.mode !== 'aim' || !it.aim.chain) return;
      castWallPath(it.aim);
    },

    cycleWallPush: () => {
      const it = get().interaction;
      if (it?.mode !== 'aim' || !it.aim.chain) return;
      const next = it.aim.pushSide === undefined ? 'a' : it.aim.pushSide === 'a' ? 'b' : undefined;
      _set({ interaction: { mode: 'aim', aim: { ...it.aim, pushSide: next } } });
    },

    endConcentration: (tokenId) => {
      emitInMap(get, 'spell:endConcentration', { tokenId });
    },

    adjustTokenHp: (tokenId, delta) => {
      if (!delta) return;
      emitInMap(get, 'token:hp', { id: tokenId, delta: Math.round(delta) });
    },

    startMultiTarget: (payload) => _set({ interaction: startMulti(payload) }),

    addMultiTarget: (targetId) => {
      const { next, command } = pickMultiTarget(get().interaction, targetId);
      _set({ interaction: next });
      runCommand(command);
    },

    finishMultiTarget: () => {
      const { next, command } = finishMulti(get().interaction);
      _set({ interaction: next });
      runCommand(command);
    },

    cancelMultiTarget: () => _set({ interaction: null }),

    startScatter: (payload) => _set({ interaction: startScatter(payload) }),

    toggleScatterTarget: (targetId) => {
      _set({ interaction: toggleScatterTarget(get().interaction, targetId) });
    },

    scatterToPlaces: () => {
      _set({ interaction: scatterToPlaces(get().interaction) });
    },

    scatterBack: () => {
      _set({ interaction: scatterBack(get().interaction) });
    },

    placeScatterPoint: (point) => {
      const { next, command } = placeScatterPoint(get().interaction, point);
      _set({ interaction: next });
      runCommand(command);
    },
  };
};
