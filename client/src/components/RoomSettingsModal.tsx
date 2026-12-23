import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { ItemDef, SpellDef } from 'shared/domain';
import { useGameStore } from '../store/useGameStore';
import { t } from '../i18n';
import { blankRecord } from '../lib/spellConstructor';
import { CheckboxRow } from './Field';
import ItemConstructorModal from './ItemConstructorModal';
import Modal from './Modal';
import SpellConstructorModal from './SpellConstructorModal';

/** Состояние конструктора: черновик, фиксация ключа и стартовый экран. */
interface EditorState {
  record: SpellDef;
  lockedKey: boolean;
  start: 'wizard' | 'base' | 'form';
}

/** Экспорт записи 1:1: скачивание JSON кастомного заклинания/предмета целиком. */
function downloadJson(def: { key: string }) {
  const blob = new Blob([JSON.stringify(def, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${def.key.replace(/[/\\:*?"<>|]+/g, '_')}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/** Конфиг комнаты (только реальный DM): режим тестов и кастомные заклинания комнаты. */
export default function RoomSettingsModal() {
  const testMode = useGameStore((s) => s.testMode);
  const customSpecs = useGameStore((s) => s.customSpecs);
  const customItems = useGameStore((s) => s.customItems);
  const apply = useGameStore((s) => s.setRoomSettings);
  const importCustom = useGameStore((s) => s.importCustomSpell);
  const removeCustom = useGameStore((s) => s.removeCustomSpell);
  const importCustomItem = useGameStore((s) => s.importCustomItem);
  const removeCustomItem = useGameStore((s) => s.removeCustomItem);
  const chatError = useGameStore((s) => s.chatError);
  const close = useGameStore((s) => s.setRoomSettingsOpen);
  const [draft, setDraft] = useState(testMode);
  const [customJson, setCustomJson] = useState('');
  const [itemJson, setItemJson] = useState('');
  const [itemJsonError, setItemJsonError] = useState<string | null>(null);
  const [itemImported, setItemImported] = useState(false);
  const itemFileRef = useRef<HTMLInputElement>(null);
  const pendingItemImport = useRef(false);
  const previousItems = useRef(customItems);
  const previousChatError = useRef(chatError);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [itemEditor, setItemEditor] = useState<{ item: ItemDef | null } | null>(null);

  useEffect(() => {
    setDraft(testMode);
  }, [testMode]);

  // Успех импорта предмета: сервер прислал обновлённый список комнаты.
  useEffect(() => {
    if (pendingItemImport.current && customItems !== previousItems.current) {
      pendingItemImport.current = false;
      setItemJson('');
      setItemJsonError(null);
      setItemImported(true);
    }
    previousItems.current = customItems;
  }, [customItems]);

  // Ошибка импорта приходит из чата (chat:error), но окно настроек перекрывает чат — гасим pending.
  useEffect(() => {
    if (chatError && chatError !== previousChatError.current) {
      pendingItemImport.current = false;
      setItemImported(false);
    }
    previousChatError.current = chatError;
  }, [chatError]);

  /** Локальная проверка JSON и отправка на сервер (ошибки валидации сервер шлёт в chat:error). */
  const submitItemJson = (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setItemJsonError(t('ui.roomSettings.importInvalidJson'));
      setItemImported(false);
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      setItemJsonError(t('ui.roomSettings.importInvalidJson'));
      setItemImported(false);
      return;
    }
    setItemJsonError(null);
    setItemImported(false);
    pendingItemImport.current = true;
    importCustomItem(text);
  };

  const onItemFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setItemJson(text);
      submitItemJson(text);
    } catch {
      setItemJsonError(t('ui.roomSettings.fileReadError'));
      setItemImported(false);
    }
  };

  return (
    <Modal onClose={() => close(false)} title={t('ui.roomSettings.title')}>
      <CheckboxRow checked={draft} onChange={setDraft}>
        {t('ui.roomSettings.testMode')}
      </CheckboxRow>
      <p className="hint">{t('ui.roomSettings.hint')}</p>
      {chatError && (
        <p className="hint constructor-json-error" data-testid="room-custom-error">
          {chatError}
        </p>
      )}

      <section className="room-custom">
        <h4>{t('ui.roomSettings.customTitle')}</h4>
        <p className="hint">{t('ui.roomSettings.customHint')}</p>
        {customSpecs.length === 0 ? (
          <p className="hint">{t('ui.roomSettings.customEmpty')}</p>
        ) : (
          <ul className="room-custom-list">
            {customSpecs.map((spell) => (
              <li key={spell.key}>
                <span className="room-custom-name" title={spell.key}>
                  {spell.name}
                </span>
                <button type="button" onClick={() => setEditor({ record: spell, lockedKey: true, start: 'form' })}>
                  {t('ui.roomSettings.customEdit')}
                </button>
                <button type="button" onClick={() => downloadJson(spell)}>
                  {t('ui.roomSettings.customExport')}
                </button>
                <button type="button" onClick={() => removeCustom(spell.key)}>
                  {t('ui.roomSettings.customRemove')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className="primary"
          onClick={() =>
            setEditor({
              record: blankRecord('attack', t('ui.constructor.defaultName')),
              lockedKey: false,
              start: 'wizard',
            })
          }
        >
          {t('ui.roomSettings.customCreate')}
        </button>
        <textarea
          className="room-custom-json"
          placeholder={t('ui.roomSettings.customPlaceholder')}
          value={customJson}
          onChange={(e) => setCustomJson(e.target.value)}
        />
        <button type="button" disabled={!customJson.trim()} onClick={() => importCustom(customJson)}>
          {t('ui.roomSettings.customImport')}
        </button>
      </section>

      <section className="room-custom">
        <h4>{t('ui.roomSettings.artifactTitle')}</h4>
        <p className="hint">{t('ui.roomSettings.artifactHint')}</p>
        {customItems.length === 0 ? (
          <p className="hint" data-testid="item-empty">
            {t('ui.roomSettings.artifactEmpty')}
          </p>
        ) : (
          <ul className="room-custom-list">
            {customItems.map((item) => (
              <li key={item.key} data-testid="item-list-item" data-key={item.key}>
                <span className="room-custom-name" title={item.key}>
                  {item.name}
                </span>
                <button type="button" data-testid="item-edit" onClick={() => setItemEditor({ item })}>
                  {t('ui.roomSettings.customEdit')}
                </button>
                <button type="button" data-testid="item-export" onClick={() => downloadJson(item)}>
                  {t('ui.roomSettings.customExport')}
                </button>
                <button type="button" data-testid="item-remove" onClick={() => removeCustomItem(item.key)}>
                  {t('ui.roomSettings.customRemove')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className="primary"
          data-testid="item-create"
          onClick={() => setItemEditor({ item: null })}
        >
          {t('ui.roomSettings.artifactCreate')}
        </button>
        <textarea
          className="room-custom-json"
          data-testid="item-import-json"
          placeholder={t('ui.roomSettings.artifactImportPlaceholder')}
          value={itemJson}
          onChange={(e) => {
            setItemJson(e.target.value);
            setItemJsonError(null);
            setItemImported(false);
          }}
        />
        <div className="field-row">
          <button
            type="button"
            data-testid="item-import"
            disabled={!itemJson.trim()}
            onClick={() => submitItemJson(itemJson)}
          >
            {t('ui.roomSettings.customImport')}
          </button>
          <button
            type="button"
            data-testid="item-import-file-button"
            onClick={() => itemFileRef.current?.click()}
          >
            {t('ui.roomSettings.importFile')}
          </button>
          <input
            ref={itemFileRef}
            type="file"
            accept=".json,application/json"
            data-testid="item-import-file"
            style={{ display: 'none' }}
            onChange={(e) => void onItemFile(e)}
          />
        </div>
        {itemJsonError && (
          <p className="hint constructor-json-error" data-testid="item-import-error">
            {itemJsonError}
          </p>
        )}
        {itemImported && (
          <p className="hint" data-testid="item-import-ok">
            {t('ui.roomSettings.importOk')}
          </p>
        )}
      </section>

      <div className="modal-actions">
        <button
          className="primary"
          onClick={() => {
            apply(draft);
            close(false);
          }}
        >
          {t('ui.common.done')}
        </button>
      </div>

      {editor && (
        <SpellConstructorModal
          initial={editor.record}
          lockedKey={editor.lockedKey}
          start={editor.start}
          onClose={() => setEditor(null)}
        />
      )}
      {itemEditor && (
        <ItemConstructorModal initial={itemEditor.item} onClose={() => setItemEditor(null)} />
      )}
    </Modal>
  );
}
