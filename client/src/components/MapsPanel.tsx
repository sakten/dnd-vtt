import { useEffect, useRef, useState } from 'react';
import type { GridSettings } from 'shared/domain';
import { useGameStore } from '../store/useGameStore';
import { t } from '../i18n';
import { useIsDm } from '../lib/control';
import { deploymentPendingForMap } from '../lib/deployment';
import { readImageSize, uploadImage } from '../lib/api';
import { detectGridFromUrl } from '../lib/gridDetectImage';
import { GRID_AUTO_CONFIDENCE } from '../lib/gridDetect';
import { thumbUrl } from '../lib/imageVariants';

export default function MapsPanel() {
  const maps = useGameStore((s) => s.scene.maps);
  const activeMapId = useGameStore((s) => s.viewMapId);
  const addMap = useGameStore((s) => s.addMap);
  const sceneGrid = useGameStore((s) => s.scene.grid);
  const removeMap = useGameStore((s) => s.removeMap);
  const renameMap = useGameStore((s) => s.renameMap);
  const switchMap = useGameStore((s) => s.switchMap);
  const bringMap = useGameStore((s) => s.bringMap);
  const fileRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const activeItemRef = useRef<HTMLDivElement>(null);
  const editingRef = useRef<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('vtt-maps-panel') === 'collapsed');
  const toggleCollapsed = () =>
    setCollapsed((v) => {
      localStorage.setItem('vtt-maps-panel', v ? 'open' : 'collapsed');
      return !v;
    });

  useEffect(() => {
    if (!collapsed) activeItemRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [activeMapId, collapsed, maps.length]);

  const isDm = useIsDm();
  const hiddenThumbs = useGameStore((s) =>
    s.scene.maps
      .filter((m) => deploymentPendingForMap(s, m))
      .map((m) => m.id)
      .join(',')
  );
  const hiddenThumbSet = new Set(hiddenThumbs ? hiddenThumbs.split(',') : []);

  const round1 = (v: number) => Math.round(v * 10) / 10;

  // Автовыравнивание сетки по изображению новой карты (если сетка на ней есть и уверенность высокая).
  // Возвращает сетку для новой карты; текущие карты не трогаем.
  const autoAlign = async (url: string): Promise<GridSettings | null> => {
    try {
      const found = await detectGridFromUrl(url);
      if (found && found.confidence >= GRID_AUTO_CONFIDENCE) {
        return {
          ...sceneGrid,
          size: round1(found.size),
          offsetX: round1(found.offsetX),
          offsetY: round1(found.offsetY),
        };
      }
    } catch {
      // изображение недоступно для анализа (CORS и т.п.) — оставляем сетку как есть
    }
    return null;
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file, 'map');
      const size = await readImageSize(url);
      // Сетку выравниваем до добавления карты и передаём её новой карте.
      const grid = await autoAlign(url);
      addMap(file.name.replace(/\.[^.]+$/, ''), url, size.width, size.height, grid ?? undefined);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : t('ui.maps.uploadError'));
    } finally {
      setUploading(false);
    }
  };

  const startRename = (id: string) => {
    setEditingId(id);
    editingRef.current = id;
  };

  const finishRename = (save: boolean) => {
    const id = editingRef.current;
    const value = editInputRef.current?.value.trim() ?? '';
    editingRef.current = null;
    setEditingId(null);
    if (save && id && value) renameMap(id, value);
  };

  return (
    <div className={`maps-panel${collapsed ? ' collapsed' : ''}`}>
      <div className="maps-panel-header">
        <span>{t('ui.maps.title')}</span>
        {uploading && <span className="maps-uploading">{t('ui.maps.uploading')}</span>}
        {isDm && (
          <button
            className="icon maps-add"
            title={t('ui.maps.add')}
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
          >
            +
          </button>
        )}
        <button
          className="icon maps-toggle"
          title={collapsed ? t('ui.maps.expand') : t('ui.maps.collapse')}
          aria-expanded={!collapsed}
          onClick={toggleCollapsed}
        >
          {collapsed ? '▸' : '▾'}
        </button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={handleFile} />
      </div>
      {!collapsed && (
      <div className="maps-panel-list">
        {maps.length === 0 && <div className="hint">{t('ui.maps.empty')}</div>}
        {maps.map((m) => (
          <div
            key={m.id}
            ref={m.id === activeMapId ? activeItemRef : undefined}
            className={`map-item ${m.id === activeMapId ? 'active' : ''}`}
            data-testid="map-item"
            title={t('ui.maps.switchTitle')}
            onClick={() => switchMap(m.id)}
          >
            <img
              className={hiddenThumbSet.has(m.id) ? 'map-thumb-hidden' : ''}
              src={thumbUrl(m.url)}
              alt={m.name}
              draggable={false}
              onError={(e) => {
                const img = e.currentTarget;
                if (img.dataset.original === '1') return;
                img.dataset.original = '1';
                img.src = m.url;
              }}
            />
            {editingId === m.id ? (
              <input
                className="map-name-input"
                ref={editInputRef}
                defaultValue={m.name}
                autoFocus
                maxLength={60}
                onClick={(e) => e.stopPropagation()}
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    finishRename(true);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    finishRename(false);
                  }
                }}
                onBlur={() => finishRename(true)}
              />
            ) : (
              <span
                className="map-name"
                title={isDm ? t('ui.maps.renameTitle') : undefined}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (isDm) startRename(m.id);
                }}
              >
                {m.name}
              </span>
            )}
            {isDm && (
              <button
                className="map-bring"
                data-testid="map-bring"
                title={t('ui.maps.bringTitle')}
                onClick={(e) => {
                  e.stopPropagation();
                  bringMap(m.id);
                }}
              >
                {t('ui.maps.bringAll')}
              </button>
            )}
            {isDm && (
              <button
                className="map-remove"
                title={t('ui.maps.removeTitle')}
                onClick={(e) => {
                  e.stopPropagation();
                  removeMap(m.id);
                }}
              >
                ✕
              </button>
            )}
          </div>
        ))}
      </div>
      )}
    </div>
  );
}
