import { useMemo } from 'react';
import { type Token } from 'shared/domain';
import {
  canSee,
  cellCenter,
  sightContextOf,
  tokenCells,
} from 'shared/rules';
import { useGameStore } from '../store/useGameStore';
import { useActiveGrid, useActiveMap } from '../store/hooks';
import { useIsDm } from '../lib/control';
import { isCellHidden } from '../lib/fog';
import { useMapLight } from '../lib/light';
import { useSpellByKey } from '../lib/useSpells';
import { useVisionViewers } from '../lib/useVision';
import { useInvisibilityView, useBanishView } from '../lib/visibility';
import { deploymentPendingOf } from '../lib/deployment';
import ConditionChips from './ConditionChips';
import EffectChips from './EffectChips';

/** Чипы состояний и эффектов над токенами (DOM-оверлей поверх Konva-сцены). */
export default function ConditionsOverlay() {
  const view = useGameStore((s) => s.view);
  const isDm = useIsDm();
  const spellByKey = useSpellByKey();
  const map = useActiveMap();
  const grid = useActiveGrid();
  const hidden = useMemo(() => new Set(map?.fog.hidden ?? []), [map?.fog.hidden]);
  const invisibility = useInvisibilityView();
  const banished = useBanishView();
  const viewers = useVisionViewers();
  const deploymentPending = useGameStore(deploymentPendingOf);
  // Опция «Видимость в мгле» — та же, что у вуали: иначе чипы на видимых в тумане
  // токенах скрывались бы (canSee без неё видит во мгле только свою клетку).
  const fogSight = useGameStore((s) => s.optionalRules.fogSight);
  // Свет заклинаний (Light, Daylight) — как в вуали TableTop: иначе в «Темноте»
  // игрок видит освещённый токен, а его чипы скрывались бы.
  const lightMap = useMapLight();
  const gridSpec = useMemo(
    () => ({ size: grid.size || 50, offsetX: grid.offsetX, offsetY: grid.offsetY }),
    [grid.size, grid.offsetX, grid.offsetY]
  );
  const sight = useMemo(
    () => (map ? { ...sightContextOf(map, gridSpec), light: lightMap } : null),
    [map, gridSpec, lightMap]
  );
  // Как в подсветке целей TableTop: достаточно любой занятой клетки токена.
  const isTokenVisible = (t: Token) =>
    !viewers ||
    (sight !== null &&
      tokenCells(t, gridSpec).some((key) => {
        const [cx, cy] = key.split(',').map(Number);
        const center = cellCenter(cx ?? 0, cy ?? 0, gridSpec);
        return viewers.some((v) =>
          canSee({ x: v.x, y: v.y }, center, v.senses, sight, {
            fogSight,
            edgeCells: Math.max(0, (v.sizeCells ?? 1) / 2),
          })
        );
      }));

  const tokens = (map?.tokens ?? []).filter((t) => t.conditions.length > 0 || t.effects.some((e) => !e.hidden));
  if (deploymentPending || !tokens.length) return null;

  return (
    <div className="cond-overlay">
      {tokens.map((t) => {
        // Общий visibleCell с TableTop: скрытая туманом клетка центра токена + невидимость.
        if (invisibility.hidden.has(t.id) || banished.has(t.id)) return null;
        if (!isDm && (isCellHidden(map?.fog, hidden, t.x, t.y) || !isTokenVisible(t))) return null;
        const left = view.x + t.x * view.scale;
        const top = view.y + (t.y - t.h / 2) * view.scale - 26;
        return (
          <div key={t.id} className="cond-overlay-row" style={{ left, top }}>
            <ConditionChips conditions={t.conditions} spellByKey={spellByKey} />
            <EffectChips effects={t.effects} spellByKey={spellByKey} tokenId={t.id} />
          </div>
        );
      })}
    </div>
  );
}
