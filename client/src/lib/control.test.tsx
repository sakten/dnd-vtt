import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyCombatState, emptyTurnState, type LibraryItem, type ZoneInstance } from 'shared/domain';
import { fakeSocket, makeMap, makeScene, makeToken } from '../test/fixtures';
import { useGameStore } from '../store/useGameStore';
import { useActionContext } from './useActionContext';
import { isCharacterTokenWith, useCanEndTurn, useCanMarkPlayerToken, useIsRealDm } from './control';
import { useInvisibilityView } from './visibility';

const PLAYER = { id: 'p1', name: 'Игрок', role: 'player' as const, isConnected: true };

/** Комната: карта m1 с боем (активен t1 «Иван», lib1), t2 — токен по владельцу. */
function setupScene() {
  const t1 = makeToken('t1', { libraryItemId: 'lib1', name: 'Иван' });
  const t2 = makeToken('t2', { libraryItemId: 'lib2', owner: 'Иван' });
  const map = makeMap('m1', [t1, t2]);
  map.combat = {
    ...emptyCombatState(),
    active: true,
    round: 1,
    currentIndex: 0,
    entries: [{ id: 'e1', tokenId: 't1', name: 'Иван', imageUrl: '', initiative: 10, bonus: '' }],
    turns: { e1: { ...emptyTurnState(30), movementUsed: 0 } },
  };
  const lib1 = { ...makeToken('lib1', { name: 'Иван', isPlayerToken: true }) } as unknown as LibraryItem;
  return { map, lib1 };
}

/** Выключить/включить бой на карте (useActionContext вне боя смотрит на выбранный токен). */
function setCombatActive(active: boolean) {
  const s = useGameStore.getState();
  const map = s.scene.maps[0]!;
  useGameStore.setState({ scene: { ...s.scene, maps: [{ ...map, combat: { ...map.combat, active } }] } });
}

beforeEach(() => {
  const { map, lib1 } = setupScene();
  useGameStore.setState({
    socket: fakeSocket().socket,
    scene: makeScene([map], 'm1'),
    viewMapId: 'm1',
    selfId: 'p1',
    role: 'player',
    testMode: false,
    players: [PLAYER],
    library: [lib1],
    sheet: null,
    currentCharacterId: null,
    selectedTokenId: null,
  });
});

describe('useIsRealDm', () => {
  it('реальный DM — да, режим тестов у игрока — нет', () => {
    useGameStore.setState({ role: 'dm' });
    expect(renderHook(() => useIsRealDm()).result.current).toBe(true);

    useGameStore.setState({ role: 'player', testMode: true });
    expect(renderHook(() => useIsRealDm()).result.current).toBe(false);
  });
});

describe('useCanMarkPlayerToken', () => {
  it('автор предмета — да, чужой игрок — нет, старый свободный — да, чужой токен — нет, DM — да', () => {
    const own = { createdBy: 'p1', isPlayerToken: false };
    const other = { createdBy: 'p2', isPlayerToken: false };
    const legacy = { createdBy: '', isPlayerToken: false };
    const legacyToken = { createdBy: '', isPlayerToken: true };
    expect(renderHook(() => useCanMarkPlayerToken(own)).result.current).toBe(true);
    expect(renderHook(() => useCanMarkPlayerToken(other)).result.current).toBe(false);
    expect(renderHook(() => useCanMarkPlayerToken(legacy)).result.current).toBe(true);
    expect(renderHook(() => useCanMarkPlayerToken(legacyToken)).result.current).toBe(false);

    useGameStore.setState({ role: 'dm' });
    expect(renderHook(() => useCanMarkPlayerToken(other)).result.current).toBe(true);
  });
});

describe('useCanEndTurn', () => {
  it('контролёр активного токена — да, чужой игрок — нет, DM — да', () => {
    useGameStore.setState({ currentCharacterId: 'lib1' });
    expect(renderHook(() => useCanEndTurn()).result.current).toBe(true);

    useGameStore.setState({ currentCharacterId: 'lib2' });
    expect(renderHook(() => useCanEndTurn()).result.current).toBe(false);

    useGameStore.setState({ role: 'dm' });
    expect(renderHook(() => useCanEndTurn()).result.current).toBe(true);
  });
});

describe('useActionContext: контроль и лист персонажа', () => {
  it('токен по владельцу: панель открыта, но лист игрока не подключается', () => {
    setCombatActive(false);
    useGameStore.setState({ currentCharacterId: 'lib1', selectedTokenId: 't2' });
    const { result } = renderHook(() => useActionContext());

    expect(result.current?.controlled).toBe(true);
    expect(result.current?.isCharacter).toBe(false);
  });

  it('привязанный токен: isCharacter — лист игрока', () => {
    setCombatActive(false);
    useGameStore.setState({ currentCharacterId: 'lib1', selectedTokenId: 't1' });
    const { result } = renderHook(() => useActionContext());

    expect(result.current?.controlled).toBe(true);
    expect(result.current?.isCharacter).toBe(true);
  });

  it('чужой игрок без прав: панель заперта', () => {
    setCombatActive(false);
    useGameStore.setState({ currentCharacterId: 'lib2', selectedTokenId: 't1' });
    const { result } = renderHook(() => useActionContext());

    expect(result.current?.controlled).toBe(false);
  });

  it('isCharacterTokenWith строг к owner-токенам', () => {
    const state = useGameStore.getState();
    expect(isCharacterTokenWith(state, makeToken('x', { owner: 'Иван' }))).toBe(false);
  });

  it('ход контролируемого призыва: панель остаётся на нём и действия доступны', () => {    const s = useGameStore.getState();
    const map = s.scene.maps[0]!;
    useGameStore.setState({
      scene: {
        ...s.scene,
        maps: [
          {
            ...map,
            combat: {
              ...map.combat,
              active: true,
              currentIndex: 1,
              entries: [
                { id: 'e1', tokenId: 't1', name: 'Иван', imageUrl: '', initiative: 10, bonus: '' },
                { id: 'e2', tokenId: 't2', name: 'Квазит', imageUrl: '', initiative: 5, bonus: '' },
              ],
              turns: { e2: { ...emptyTurnState(30), movementUsed: 0 } },
            },
          },
        ],
      },
      currentCharacterId: 'lib1',
      selectedTokenId: 't1',
    });
    const { result } = renderHook(() => useActionContext());

    expect(result.current?.token.id).toBe('t2');
    expect(result.current?.controlled).toBe(true);
    expect(result.current?.turn).toBeTruthy();
  });

  it('Dominate: подконтрольная цель управляема и не скрыта невидимостью', () => {
    setCombatActive(false);
    const s = useGameStore.getState();
    const map = s.scene.maps[0]!;
    const caster = map.tokens.find((t) => t.id === 't1')!;
    const beast = makeToken('t3', { name: 'Волк' });
    beast.conditions.push({ key: 'invisible', name: 'Невидим', rounds: null });
    beast.effects.push({
      id: 'dom1',
      name: 'Dominate Beast',
      sourceId: caster.id,
      concentration: true,
      duration: { type: 'concentration' },
      modifiers: [],
      dominates: true,
    });
    useGameStore.setState({
      scene: { ...s.scene, maps: [{ ...map, tokens: [...map.tokens, beast] }] },
      currentCharacterId: 'lib1',
      selectedTokenId: 't3',
    });

    const { result } = renderHook(() => useActionContext());
    expect(result.current?.controlled).toBe(true);
    const { result: invis } = renderHook(() => useInvisibilityView());
    expect(invis.current.hidden.has('t3')).toBe(false);
  });

  it('DM с выбранным боссом не получает действия чужой зоны, а на токене кастера — получает', () => {
    const s = useGameStore.getState();
    const map = s.scene.maps[0]!;
    const boss = makeToken('boss', { name: 'Босс', x: 300, y: 300 });
    const zone = {
      id: 'z1',
      name: 'Moonbeam',
      sourceKey: 'XPHB:Moonbeam',
      sourceId: 't1',
      origin: { x: 200, y: 100 },
      area: { shape: 'sphere', size: 5 },
      duration: { type: 'concentration' },
      actions: [
        {
          id: 'move',
          name: 'Переместить',
          cost: 'action',
          def: { key: 'zone:move', name: 'Переместить', resolution: 'utility', utility: { kind: 'moveZone', amount: 60 } },
        },
      ],
    } as unknown as ZoneInstance;
    useGameStore.setState({
      role: 'dm',
      scene: { ...s.scene, maps: [{ ...map, tokens: [...map.tokens, boss], zones: [zone] }] },
      selectedTokenId: 'boss',
    });

    const { result } = renderHook(() => useActionContext());
    expect(result.current?.token.id).toBe('boss');
    expect(result.current?.features.some((f) => f.id.startsWith('zone:'))).toBe(false);

    useGameStore.setState({ selectedTokenId: null });
    const { result: own } = renderHook(() => useActionContext());
    expect(own.current?.token.id).toBe('t1');
    expect(own.current?.features.some((f) => f.id === 'zone:z1:move')).toBe(true);
  });
});
