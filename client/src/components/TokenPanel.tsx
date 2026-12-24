import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConditionInstance, TokenFields } from 'shared/domain';
import { statsPaired } from 'shared/domain';
import { emptyAttacks } from 'shared';
import { useGameStore } from '../store/useGameStore';
import { uploadImage } from '../lib/api';
import { thumbUrl } from '../lib/imageVariants';
import { t } from '../i18n';
import { canAddLibraryItem, canSetAsCharacter, useCanMarkPlayerToken, useIsDm } from '../lib/control';
import { canSeeLibraryItemWith } from '../lib/libraryVisibility';
import { useDragSize } from '../lib/useDragSize';
import ConditionsForm from './ConditionsForm';
import Modal from './Modal';
import StatblockForm from './StatblockForm';
import StatblockSpells from './StatblockSpells';
import TokenFieldsForm from './TokenFieldsForm';

type LibraryDraft = TokenFields & { conditions: ConditionInstance[] };

export default function TokenPanel() {
  const allItems = useGameStore((s) => s.library);
  const visibleIds = useGameStore((s) =>
    s.library
      .filter((item) => canSeeLibraryItemWith(s, item))
      .map((item) => item.id)
      .join('|')
  );
  const visibleSet = useMemo(() => new Set(visibleIds ? visibleIds.split('|') : []), [visibleIds]);
  const items = useMemo(() => allItems.filter((item) => visibleSet.has(item.id)), [allItems, visibleSet]);
  const addLibraryItem = useGameStore((s) => s.addLibraryItem);
  const updateLibraryItem = useGameStore((s) => s.updateLibraryItem);
  const removeLibraryItem = useGameStore((s) => s.removeLibraryItem);
  const currentCharacterId = useGameStore((s) => s.currentCharacterId);
  const setCurrentCharacter = useGameStore((s) => s.setCurrentCharacter);
  const isDm = useIsDm();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tab, setTab] = useState<'main' | 'statblock' | 'spells'>('main');
  const fileRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const lastClickRef = useRef<{ id: string; time: number }>({ id: '', time: 0 });
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('vtt-token-panel') === 'collapsed');

  // Высота панели: короткая по умолчанию, тянется вверх за верхний край.
  const clampHeight = useCallback((v: number) => Math.max(120, Math.min(v, window.innerHeight - 80)), []);
  const measureHeight = useCallback(() => panelRef.current?.offsetHeight ?? 220, []);
  const {
    size: panelHeight,
    onPointerDown: onResizeDown,
    onPointerMove: onResizeMove,
  } = useDragSize('vtt-token-height', 'y', clampHeight, 220, measureHeight);

  const toggleCollapsed = () => {
    setCollapsed((v) => {
      localStorage.setItem('vtt-token-panel', v ? 'open' : 'collapsed');
      return !v;
    });
  };

  const editing = items.find((i) => i.id === editingId) ?? null;
  const canMarkPlayerToken = useCanMarkPlayerToken(editing);

  const [draft, setDraft] = useState<LibraryDraft | null>(null);
  const draftInvalid = !draft || !statsPaired(draft.ac ?? '', draft.hpMax ?? '');

  useEffect(() => {
    if (editing) {
      setDraft({
        name: editing.name,
        description: editing.description,
        imageUrl: editing.imageUrl,
        initiativeBonus: editing.initiativeBonus ?? '',
        cells: editing.cells,
        round: editing.round,
        isPlayerToken: editing.isPlayerToken,
        owner: editing.owner,
        attacks: editing.attacks,
        ac: editing.ac,
        hpMax: editing.hpMax,
        showStats: editing.showStats,
        canInteract: editing.canInteract,
        damageDefenses: editing.damageDefenses ?? [],
        senses: editing.senses ?? [],
        statblock: editing.statblock,
        conditions: structuredClone(editing.conditions ?? []),
      });
      setTab('main');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- черновик инициализируется при открытии редактора
  }, [editingId]);

  // Сняли галку «кастер» — вкладка заклинаний исчезает, уходим на статблок.
  useEffect(() => {
    if (tab === 'spells' && !draft?.statblock?.spellcasting) setTab('statblock');
  }, [tab, draft]);

  const handleItemClick = (id: string) => {
    setSelectedId(id);
    const now = Date.now();
    if (lastClickRef.current.id === id && now - lastClickRef.current.time < 350) {
      lastClickRef.current = { id: '', time: 0 };
      setEditingId(id);
    } else {
      lastClickRef.current = { id, time: now };
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const url = await uploadImage(file);
      addLibraryItem({
        name: file.name.replace(/\.[^.]+$/, ''),
        imageUrl: url,
        cells: 1,
        round: false,
        description: '',
        initiativeBonus: '',
        isPlayerToken: false,
        owner: '',
        attacks: emptyAttacks(),
        ac: '',
        hpMax: '',
        showStats: false,
        canInteract: false,
        damageDefenses: [],
      });
    } catch (err) {
      window.alert(err instanceof Error ? err.message : t('ui.tokenPanel.uploadError'));
    }
  };

  return (
    <div
      ref={panelRef}
      className={`token-panel ${collapsed ? 'collapsed' : ''}`}
      style={!collapsed && panelHeight != null ? { height: panelHeight } : undefined}
    >
      {!collapsed && <div className="tp-resizer" onPointerDown={onResizeDown} onPointerMove={onResizeMove} />}
      <div className="token-panel-header">
        <span>{t('ui.tokenPanel.title')}</span>
        <div className="token-panel-header-actions">
          <button className="icon" title={t('ui.tokenPanel.upload')} onClick={() => fileRef.current?.click()}>
            +
          </button>
          <button
            className="icon token-panel-toggle"
            title={collapsed ? t('ui.tokenPanel.expand') : t('ui.tokenPanel.collapse')}
            onClick={toggleCollapsed}
          >
            {collapsed ? '▲' : '▼'}
          </button>
        </div>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={handleFile} />
      </div>
      {!collapsed && (
      <div className="token-panel-list">
        {items.length === 0 && <div className="hint">{t('ui.tokenPanel.empty')}</div>}
        {items.map((item) => (
          <div
            className={`token-panel-item ${selectedId === item.id || editingId === item.id ? 'active' : ''}`}
            data-testid="token-panel-item"
            key={item.id}
            title={t('ui.tokenPanel.itemTitle', { name: item.name, cells: item.cells })}
          >
            <img
              src={thumbUrl(item.imageUrl)}
              onError={(e) => {
                if (e.currentTarget.src !== item.imageUrl) e.currentTarget.src = item.imageUrl;
              }}
              alt={item.name}
              draggable={canAddLibraryItem(item) || canSetAsCharacter(item)}
              onClick={() => handleItemClick(item.id)}
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-vtt-token', JSON.stringify(item));
                e.dataTransfer.effectAllowed = 'copy';
              }}
            />
            {!isDm && canSetAsCharacter(item) && (
              <button
                className={`token-star${item.id === currentCharacterId ? ' active' : ''}`}
                data-testid="token-star"
                title={item.id === currentCharacterId ? t('ui.token.unlinkCharacter') : t('ui.token.makeMyCharacter')}
                onClick={(e) => {
                  e.stopPropagation();
                  setCurrentCharacter(item.id === currentCharacterId ? null : item.id);
                }}
              >
                {item.id === currentCharacterId ? '★' : '☆'}
              </button>
            )}
            <span className="token-size-badge">
              {item.cells}×{item.cells}
            </span>
          </div>
        ))}
      </div>
      )}

      {editing && draft && (
        <Modal onClose={() => setEditingId(null)} className="token-modal">
          <div className="tm-header">
            <div className="tm-portrait">
              {draft.imageUrl ? (
                <img
                  src={thumbUrl(draft.imageUrl)}
                  onError={(e) => {
                    if (e.currentTarget.src !== draft.imageUrl) e.currentTarget.src = draft.imageUrl;
                  }}
                  alt={draft.name}
                  draggable={false}
                />
              ) : (
                <span>?</span>
              )}
            </div>
            <div className="tm-head-info">
              <div className="tm-name">{draft.name || t('ui.token.noName')}</div>
              <div className="tm-stats">
                <span>
                  {draft.cells}×{draft.cells}
                </span>
              </div>
              <div className="tm-sub">
                {draft.isPlayerToken && (
                  <span className="tm-owner">
                    {draft.owner ? t('ui.token.playerTokenOwner', { owner: draft.owner }) : t('ui.token.playerToken')}
                  </span>
                )}
              </div>
            </div>
            <button className="tm-close" aria-label={t('ui.common.close')} onClick={() => setEditingId(null)}>
              ×
            </button>
          </div>
          {!isDm && setCurrentCharacter && !editing.owner && editing.isPlayerToken && (
            <button
              type="button"
              className="tm-link-btn"
              data-testid="token-set-character"
              onClick={() => {
                setCurrentCharacter(currentCharacterId === editing.id ? null : editing.id);
                setEditingId(null);
              }}
            >
              {currentCharacterId === editing.id ? t('ui.token.unlinkCharacter') : t('ui.token.thisIsMyCharacter')}
            </button>
          )}
          <div className="tm-tabs">
            <button className={`tm-tab${tab === 'main' ? ' active' : ''}`} onClick={() => setTab('main')}>
              {t('ui.common.main')}
            </button>
            {isDm && (
              <button
                className={`tm-tab${tab === 'statblock' ? ' active' : ''}`}
                onClick={() => setTab('statblock')}
              >
                {t('ui.token.tabStatblock')}
              </button>
            )}
            {isDm && draft.statblock?.spellcasting && (
              <button className={`tm-tab${tab === 'spells' ? ' active' : ''}`} onClick={() => setTab('spells')}>
                {t('ui.common.spells')}
              </button>
            )}
          </div>
          <div className="tm-body">
            {tab === 'main' && (
              <>
                <TokenFieldsForm
                  value={draft}
                  onChange={(patch) => setDraft({ ...draft, ...patch })}
                  canMarkPlayerToken={canMarkPlayerToken}
                />
                <ConditionsForm
                  value={draft.conditions}
                  onChange={(conditions) => setDraft({ ...draft, conditions })}
                />
              </>
            )}
            {tab === 'statblock' && isDm && (
              <StatblockForm
                value={draft.statblock}
                onChange={(statblock) => setDraft({ ...draft, statblock })}
              />
            )}
            {tab === 'spells' && isDm && draft.statblock?.spellcasting && (
              <StatblockSpells
                statblock={draft.statblock}
                onChange={(statblock) => setDraft({ ...draft, statblock })}
              />
            )}
          </div>
          <div className="modal-actions spread">
            <button
              className="danger"
              onClick={() => {
                removeLibraryItem(editing.id);
                setEditingId(null);
              }}
            >
              {t('ui.tokenPanel.removeFromLibrary')}
            </button>
            <button
              className="primary"
              disabled={draftInvalid}
              onClick={() => {
                updateLibraryItem(editing.id, draft);
                setEditingId(null);
              }}
            >
              {t('ui.common.done')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
