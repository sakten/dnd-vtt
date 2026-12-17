import { useEffect, useState } from 'react';
import { useGameStore } from '../store/useGameStore';
import { t } from '../i18n';
import { useActiveMap } from '../store/hooks';
import { useIsDm } from '../lib/control';
import ObjectMenu from './ObjectMenu';

/** Мини-UI сундука: открыть/закрыть; DM — содержимое, «только для ведущего», Сл взлома и удаление. */
export default function ChestMenu() {
  const menuId = useGameStore((s) => s.chestMenuId);
  const mapId = useGameStore((s) => s.viewMapId);
  const wallsActive = useGameStore((s) => s.wallsMode.active);
  const placing = useGameStore((s) => s.chestPlace);
  const setChestMenu = useGameStore((s) => s.setChestMenu);
  const toggleChest = useGameStore((s) => s.toggleChest);
  const updateChest = useGameStore((s) => s.updateChest);
  const removeChest = useGameStore((s) => s.removeChest);
  const openChestView = useGameStore((s) => s.openChestView);
  const isDm = useIsDm();
  const map = useActiveMap();
  const [dcDraft, setDcDraft] = useState('');

  const chest = map?.chests?.find((c) => c.id === menuId) ?? null;

  useEffect(() => {
    setDcDraft(chest?.pickDc ? String(chest.pickDc) : '');
  }, [menuId, chest?.pickDc]);

  if (!chest || !map || !mapId || wallsActive || placing) return null;
  if (!isDm && chest.dmOnly) return null;
  // Игрок открывает запертый сундук через это меню; после взлома меню закрывается.
  if (!isDm && chest.open) return null;

  const dc = chest.pickDc ?? 0;
  const applyDc = () => {
    const value = Number(dcDraft);
    updateChest(mapId, chest.id, { pickDc: Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0 });
  };

  return (
    <ObjectMenu
      title={chest.open ? t('ui.chest.titleOpen') : t('ui.chest.titleClosed')}
      world={{ x: chest.x, y: chest.y - (map.grid.size || 50) / 2 }}
      onClose={() => setChestMenu(null)}
    >
      <button className="primary" onClick={() => toggleChest(chest.id)}>
        {chest.open ? t('ui.chest.close') : t('ui.chest.open')}
      </button>
      {isDm ? (
        <>
          <button
            data-testid="chest-menu-contents"
            onClick={() => {
              setChestMenu(null);
              openChestView(map.id, chest.id);
            }}
          >
            {t('ui.chest.contents')}
          </button>
          <label className="fog-label">
            <input
              type="checkbox"
              checked={chest.dmOnly === true}
              onChange={(e) => updateChest(mapId, chest.id, { dmOnly: e.target.checked })}
            />
            {t('ui.chest.dmOnly')}
          </label>
          <label className="fog-label">
            {t('ui.chest.pickDc')}
            <input
              type="number"
              min={0}
              max={40}
              aria-label={t('ui.chest.pickDcLabel')}
              value={dcDraft}
              onChange={(e) => setDcDraft(e.target.value)}
              onBlur={applyDc}
              onKeyDown={(e) => {
                if (e.key === 'Enter') applyDc();
              }}
            />
          </label>
          <button
            className="danger"
            onClick={() => {
              removeChest(map.id, chest.id);
              setChestMenu(null);
            }}
          >
            {t('ui.chest.remove')}
          </button>
        </>
      ) : (
        dc > 0 && <span className="fog-label">{t('ui.chest.pickDcInfo', { dc })}</span>
      )}
    </ObjectMenu>
  );
}
