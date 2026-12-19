import { useEffect, useState } from 'react';
import type { ItemDef, SpellDef } from 'shared/domain';
import { useGameStore } from '../store/useGameStore';
import { t } from '../i18n';
import { blankRecord } from '../lib/spellConstructor';
import { CheckboxRow } from './Field';
import ArtifactConstructorModal from './ArtifactConstructorModal';
import Modal from './Modal';
import PotionConstructorModal from './PotionConstructorModal';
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
  const close = useGameStore((s) => s.setRoomSettingsOpen);
  const [draft, setDraft] = useState(testMode);
  const [customJson, setCustomJson] = useState('');
  const [artifactJson, setArtifactJson] = useState('');
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [artifactEditor, setArtifactEditor] = useState<{ item: ItemDef | null } | null>(null);
  const [potionEditor, setPotionEditor] = useState<{ item: ItemDef | null } | null>(null);
  const customArtifacts = customItems.filter((item) => item.consumable !== 'potion');
  const customPotions = customItems.filter((item) => item.consumable === 'potion');

  useEffect(() => {
    setDraft(testMode);
  }, [testMode]);

  return (
    <Modal onClose={() => close(false)} title={t('ui.roomSettings.title')}>
      <CheckboxRow checked={draft} onChange={setDraft}>
        {t('ui.roomSettings.testMode')}
      </CheckboxRow>
      <p className="hint">{t('ui.roomSettings.hint')}</p>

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
        {customArtifacts.length === 0 ? (
          <p className="hint" data-testid="artifact-empty">
            {t('ui.roomSettings.artifactEmpty')}
          </p>
        ) : (
          <ul className="room-custom-list">
            {customArtifacts.map((item) => (
              <li key={item.key} data-testid="artifact-list-item" data-key={item.key}>
                <span className="room-custom-name" title={item.key}>
                  {item.name}
                </span>
                <button type="button" data-testid="artifact-edit" onClick={() => setArtifactEditor({ item })}>
                  {t('ui.roomSettings.customEdit')}
                </button>
                <button type="button" data-testid="artifact-export" onClick={() => downloadJson(item)}>
                  {t('ui.roomSettings.customExport')}
                </button>
                <button type="button" data-testid="artifact-remove" onClick={() => removeCustomItem(item.key)}>
                  {t('ui.roomSettings.customRemove')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className="primary"
          data-testid="artifact-create"
          onClick={() => setArtifactEditor({ item: null })}
        >
          {t('ui.roomSettings.artifactCreate')}
        </button>
        <textarea
          className="room-custom-json"
          data-testid="artifact-import-json"
          placeholder={t('ui.roomSettings.artifactImportPlaceholder')}
          value={artifactJson}
          onChange={(e) => setArtifactJson(e.target.value)}
        />
        <button
          type="button"
          data-testid="artifact-import"
          disabled={!artifactJson.trim()}
          onClick={() => importCustomItem(artifactJson)}
        >
          {t('ui.roomSettings.customImport')}
        </button>
      </section>

      <section className="room-custom">
        <h4>{t('ui.roomSettings.potionTitle')}</h4>
        <p className="hint">{t('ui.roomSettings.potionHint')}</p>
        {customPotions.length === 0 ? (
          <p className="hint">{t('ui.roomSettings.potionEmpty')}</p>
        ) : (
          <ul className="room-custom-list">
            {customPotions.map((item) => (
              <li key={item.key} data-testid="potion-list-item" data-key={item.key}>
                <span className="room-custom-name" title={item.key}>
                  {item.name}
                </span>
                <button type="button" onClick={() => setPotionEditor({ item })}>
                  {t('ui.roomSettings.customEdit')}
                </button>
                <button type="button" onClick={() => removeCustomItem(item.key)}>
                  {t('ui.roomSettings.customRemove')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="primary" onClick={() => setPotionEditor({ item: null })}>
          {t('ui.roomSettings.potionCreate')}
        </button>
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
      {artifactEditor && (
        <ArtifactConstructorModal initial={artifactEditor.item} onClose={() => setArtifactEditor(null)} />
      )}
      {potionEditor && (
        <PotionConstructorModal initial={potionEditor.item} onClose={() => setPotionEditor(null)} />
      )}
    </Modal>
  );
}
