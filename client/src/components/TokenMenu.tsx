import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SPEED,
  statNumber,
  type AbilityKey,
  type CharacterSheet,
  type ConditionInstance,
  type Faction,
  type Sense,
  type TokenFields,
  type TokenStatblock,
} from 'shared/domain';
import {
  ITEMS,
  collectModifiers,
  druidLevelOf,
  effectDefenses,
  effectiveAbilities,
  effectiveTokenAbilities,
  hasMoonCircle,
  modifiedValue,
  rollParts,
  saveRollParts,
  valuesEqual,
} from 'shared/rules';
import { ABILITIES } from 'shared';
import { useGameStore } from '../store/useGameStore';
import { acBreakdownOf, acTipOf } from '../lib/ac';
import { t, type MessageKey } from '../i18n';
import { itemDisplayDescription, itemDisplayName } from '../i18n/items';
import { effectDurationText, effectSummaryText } from '../i18n/domain';
import { useMapToken } from '../store/hooks';
import { useCanControlId, useIsDm, useIsRealDm } from '../lib/control';
import { thumbUrl } from '../lib/imageVariants';
import { tokenMenuPatch, tokenMenuSnapshot, type TokenMenuSnapshot } from '../lib/tokenMenuDraft';
import { useSpellByKey } from '../lib/useSpells';
import AttacksForm from './AttacksForm';
import CharacterSheetModal from './CharacterSheetModal';
import ConditionChips from './ConditionChips';
import ConditionsForm from './ConditionsForm';
import DamageDefensesForm from './DamageDefensesForm';
import DefenseChips from './DefenseChips';
import EffectChips from './EffectChips';
import InventoryPanel from './InventoryPanel';
import Modal from './Modal';
import ShapePicker from './ShapePicker';
import StatblockForm from './StatblockForm';
import StatblockSpells from './StatblockSpells';
import { DescriptionField, TokenHealthFields, TokenPassportFields, TokenPlayerFields } from './TokenFieldsForm';

const FACTION_KEYS: Record<Faction, MessageKey> = {
  ally: 'ui.token.faction.ally',
  enemy: 'ui.token.faction.enemy',
  neutral: 'ui.token.faction.neutral',
};

/** Бонус инициативы с плоскими/костяными модификаторами эффектов (преимущество учитывает бросок). */
function initiativeWithEffects(
  base: string,
  effects: Parameters<typeof collectModifiers>[0],
  abilities?: Parameters<typeof rollParts>[1]
): string {
  const parts = rollParts(collectModifiers(effects, 'initiative'), abilities);
  let out = base.trim();
  if (parts.flat) {
    const numeric = Number(out.replace(/^\+/, ''));
    if (out !== '' && Number.isFinite(numeric)) {
      const total = numeric + parts.flat;
      out = total >= 0 ? `+${total}` : String(total);
    } else {
      out = `${out}${parts.flat > 0 ? '+' : ''}${parts.flat}`;
    }
  }
  for (const die of parts.dice) out += die.startsWith('-') ? die : `+${die}`;
  return out;
}

export default function TokenMenu() {
  const menuId = useGameStore((s) => s.tokenMenuId);
  const token = useMapToken(menuId);
  const close = useGameStore((s) => s.setTokenMenu);
  const setTokenFields = useGameStore((s) => s.setTokenFields);
  const removeToken = useGameStore((s) => s.removeToken);
  const adjustTokenHp = useGameStore((s) => s.adjustTokenHp);
  const endConcentration = useGameStore((s) => s.endConcentration);
  const shapeToken = useGameStore((s) => s.shapeToken);
  const revertShape = useGameStore((s) => s.revertShape);
  const setCurrentCharacter = useGameStore((s) => s.setCurrentCharacter);
  const sheet = useGameStore((s) => s.sheet);
  const customItems = useGameStore((s) => s.customItems);
  const currentCharacterId = useGameStore((s) => s.currentCharacterId);
  const socket = useGameStore((s) => s.socket);
  const viewMapId = useGameStore((s) => s.viewMapId);
  const isDm = useIsDm();
  const isRealDm = useIsRealDm();
  const dmActing = useGameStore((s) => s.dmActing);
  const startDmActing = useGameStore((s) => s.startDmActing);
  const canEdit = useCanControlId(menuId);
  const spellByKey = useSpellByKey();
  const wildUses = useGameStore(
    (s) => s.resources?.resources.find((r) => r.key === 'druid:wildShape')?.current ?? 0
  );

  const [tab, setTab] = useState<'main' | 'statblock' | 'spells' | 'items'>('main');
  const [draft, setDraft] = useState<TokenFields | null>(null);
  const baseRef = useRef<TokenMenuSnapshot | null>(null);
  const hpManualRef = useRef(false);
  const [hpCurrent, setHpCurrent] = useState(0);
  const [hpTemp, setHpTemp] = useState(0);
  const [hpAmount, setHpAmount] = useState(5);
  const [speed, setSpeed] = useState(DEFAULT_SPEED);
  const [elevation, setElevation] = useState(0);
  const [senses, setSenses] = useState<Sense[]>([]);
  const [faction, setFaction] = useState<Faction>('neutral');
  const [visible, setVisible] = useState(true);
  const [conditions, setConditions] = useState<ConditionInstance[]>([]);
  const [statblock, setStatblock] = useState<TokenStatblock | undefined>(undefined);
  const [saved, setSaved] = useState(false);
  const [shapeOpen, setShapeOpen] = useState(false);
  const [playerSheet, setPlayerSheet] = useState<{ sheet: CharacterSheet; playerName?: string } | null>(null);
  const [sheetMissing, setSheetMissing] = useState(false);
  const [potionPickerOpen, setPotionPickerOpen] = useState(false);
  const [potionQuery, setPotionQuery] = useState('');

  useEffect(() => {
    if (!menuId || !token) return;
    const snapshot = tokenMenuSnapshot(token);
    baseRef.current = snapshot;
    hpManualRef.current = false;
    setDraft(structuredClone(snapshot.fields));
    setHpCurrent(snapshot.hpCurrent);
    setHpTemp(snapshot.hpTemp);
    setSpeed(snapshot.speed);
    setElevation(snapshot.elevation);
    setSenses(structuredClone(snapshot.senses));
    setFaction(snapshot.faction);
    setVisible(snapshot.visible);
    setConditions(structuredClone(snapshot.conditions));
    setStatblock(snapshot.statblock ? structuredClone(snapshot.statblock) : undefined);
    setPotionPickerOpen(false);
    setPotionQuery('');
    setTab('main');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- черновик инициализируется при открытии меню
  }, [menuId]);

  // Пока меню открыто, неотредактированные поля следуют за свежим токеном:
  // чужие HP/условия/высота не должны выглядеть как черновик игрока.
  useEffect(() => {
    const base = baseRef.current;
    if (!menuId || !token || !base || !draft) return;
    const latest = tokenMenuSnapshot(token);
    const currentFields = draft as unknown as Record<string, unknown>;
    const baseFields = base.fields as unknown as Record<string, unknown>;
    const latestFields = latest.fields as unknown as Record<string, unknown>;
    let draftChanged = false;
    const nextDraft: Record<string, unknown> = { ...currentFields };
    for (const key of Object.keys(currentFields)) {
      if (valuesEqual(currentFields[key], baseFields[key]) && !valuesEqual(currentFields[key], latestFields[key])) {
        nextDraft[key] = latestFields[key];
        // Сдвигаем baseline вместе с синхронизированным полем: оно не «грязное».
        baseFields[key] = latestFields[key];
        draftChanged = true;
      }
    }
    if (draftChanged) setDraft(nextDraft as unknown as TokenFields);

    if (!hpManualRef.current && hpCurrent === base.hpCurrent && latest.hpCurrent !== hpCurrent) {
      base.hpCurrent = latest.hpCurrent;
      setHpCurrent(latest.hpCurrent);
    }
    if (hpTemp === base.hpTemp && latest.hpTemp !== hpTemp) {
      base.hpTemp = latest.hpTemp;
      setHpTemp(latest.hpTemp);
    }
    if (elevation === base.elevation && latest.elevation !== elevation) {
      base.elevation = latest.elevation;
      setElevation(latest.elevation);
    }
    if (speed === base.speed && latest.speed !== speed) {
      base.speed = latest.speed;
      setSpeed(latest.speed);
    }
    if (valuesEqual(senses, base.senses) && !valuesEqual(senses, latest.senses)) {
      base.senses = structuredClone(latest.senses);
      setSenses(structuredClone(latest.senses));
    }
    if (faction === base.faction && latest.faction !== faction) {
      base.faction = latest.faction;
      setFaction(latest.faction);
    }
    if (visible === base.visible && latest.visible !== visible) {
      base.visible = latest.visible;
      setVisible(latest.visible);
    }
    if (valuesEqual(conditions, base.conditions) && !valuesEqual(conditions, latest.conditions)) {
      base.conditions = structuredClone(latest.conditions);
      setConditions(structuredClone(latest.conditions));
    }
    if (valuesEqual(statblock, base.statblock) && !valuesEqual(statblock, latest.statblock)) {
      base.statblock = latest.statblock ? structuredClone(latest.statblock) : undefined;
      setStatblock(latest.statblock ? structuredClone(latest.statblock) : undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- синхронизация неотредактированных полей по token
  }, [token]);

  // Сняли галку «кастер» — вкладка заклинаний исчезает, уходим на статблок.
  useEffect(() => {
    if (tab === 'spells' && !statblock?.spellcasting) setTab('statblock');
  }, [tab, statblock]);

  if (!token || !draft) return null;

  const isCharacter = token.character === true;

  const patchDraft = (patch: Partial<TokenFields>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const hpMax = statNumber(draft.hpMax);
  const pct = hpMax > 0 ? Math.max(0, Math.min(1, hpCurrent / hpMax)) : 0;
  const hpColor = pct > 0.5 ? '#4ecb71' : pct > 0.25 ? '#ffd166' : '#ff6b6b';

  const tokenAbilities =
    currentCharacterId && token.libraryItemId === currentCharacterId
      ? sheet
        ? effectiveAbilities(sheet, token.effects, customItems)
        : undefined
      : effectiveTokenAbilities(token, customItems);
  const ac = acBreakdownOf(draft.ac, token.effects, tokenAbilities);
  const acEffective = ac.effective;
  const acBonus = ac.bonus;
  const effectiveSpeed = modifiedValue(speed, token.effects, 'speed', {}, tokenAbilities);
  const effectiveInitiative = isCharacter
    ? initiativeWithEffects(draft.initiativeBonus, token.effects, tokenAbilities)
    : draft.initiativeBonus;
  const allDefenses = [...draft.damageDefenses, ...effectDefenses(token.effects)].filter(
    (defense, index, list) =>
      list.findIndex((entry) => entry.type === defense.type && entry.damageType === defense.damageType) === index
  );
  const saveBias: Partial<Record<AbilityKey, 'a' | 'd'>> = {};
  for (const ability of ABILITIES) {
    const mode = saveRollParts(token.effects, ability.key, tokenAbilities).mode;
    if (mode) saveBias[ability.key] = mode;
  }

  const visibleEffects = (token.effects ?? []).filter((e) => !e.hidden);
  const hiddenEffects = (token.effects ?? []).filter((e) => e.hidden);

  const quickHp = (sign: 1 | -1) => {
    const amount = sign * Math.max(0, Math.round(hpAmount));
    if (!amount) return;
    const next = Math.max(0, hpMax > 0 ? Math.min(hpMax, hpCurrent + amount) : hpCurrent + amount);
    // Шлём разницу до свежего значения: это учитывает и ручную правку HP до нажатия,
    // и несколько быстрых нажатий подряд.
    const delta = Math.round(next) - Math.round(token.hpCurrent ?? 0);
    if (delta) adjustTokenHp(token.id, delta);
    setHpCurrent(next);
    // Значение уже учтено дельтой: считаем его новым baseline.
    hpManualRef.current = false;
    if (baseRef.current) baseRef.current.hpCurrent = next;
  };

  const persist = (updateBase: boolean) => {
    const base = baseRef.current;
    if (!base || !draft) return;
    const current: TokenMenuSnapshot = {
      fields: draft,
      hpCurrent,
      hpTemp,
      speed,
      elevation,
      senses,
      faction,
      visible,
      conditions,
      statblock,
    };
    const { patch, hpDelta } = tokenMenuPatch(base, current, token, {
      isDm,
      hpManual: hpManualRef.current,
    });
    if (hpDelta) adjustTokenHp(token.id, hpDelta);
    if (Object.keys(patch).length) setTokenFields(token.id, patch);
    if (updateBase) {
      baseRef.current = structuredClone(current);
      hpManualRef.current = false;
    }
  };

  const save = () => {
    persist(false);
    close(null);
  };

  const saveStay = () => {
    persist(true);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1500);
  };

  const removeEffect = (effectId: string) => {
    const nextEffects = (token.effects ?? []).filter((e) => e.id !== effectId);
    const nextConditions = (token.conditions ?? []).filter((c) => c.effectId !== effectId);
    setTokenFields(token.id, { effects: nextEffects, conditions: nextConditions });
    setConditions(nextConditions);
  };

  const potionList = [...ITEMS, ...customItems].filter((def) => def.consumable === 'potion' && def.use);
  const potionFilter = potionQuery.trim().toLowerCase();
  const filteredPotions = potionFilter
    ? potionList.filter((def) =>
        `${itemDisplayName(def)} ${itemDisplayDescription(def)}`.toLowerCase().includes(potionFilter)
      )
    : potionList;

  const applyPotion = (itemKey: string) => {
    if (!socket || !token || !viewMapId) return;
    socket.emit('token:applyPotion', { mapId: viewMapId, tokenId: token.id, itemKey });
    setPotionPickerOpen(false);
    setPotionQuery('');
  };

  const openPlayerSheet = () => {
    if (!socket || !token || !viewMapId) return;
    setSheetMissing(false);
    socket.emit('sheet:get', { mapId: viewMapId, tokenId: token.id }, (res) => {
      if (res.sheet) setPlayerSheet({ sheet: res.sheet, playerName: res.playerName });
      else setSheetMissing(true);
    });
  };

  return (
    <>
    <Modal onClose={() => close(null)} className="token-modal">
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
              <span>{'?'}</span>
            )}
          </div>
          <div className="tm-head-info">
            <div className="tm-name">{draft.name || t('ui.token.noName')}</div>
            <div className="tm-stats">
              <span title={acTipOf(ac)}>
                AC {acEffective}
                {acBonus !== 0 && (
                  <em className={`tm-ac-buff${acBonus < 0 ? ' negative' : ''}`}>
                    {acBonus > 0 ? `+${acBonus}` : acBonus}
                  </em>
                )}
              </span>
              <span className="tm-hp">
                <span className="tm-hp-bar">
                  <span className="tm-hp-fill" style={{ width: `${pct * 100}%`, background: hpColor }} />
                </span>
                {hpCurrent}/{hpMax || '—'}
                {hpTemp > 0 && <em className="tm-temp">+{hpTemp}</em>}
              </span>
              <span>{t('ui.common.feet', { n: effectiveSpeed })}</span>
              {(token.elevation ?? 0) > 0 || token.altitude === 15 ? (
                <span>{t('ui.action.highAltitude')}</span>
              ) : null}
            </div>
            <div className="tm-conds">
              <ConditionChips conditions={conditions} spellByKey={spellByKey} max={null} />
              <EffectChips effects={token.effects ?? []} spellByKey={spellByKey} max={null} tokenId={token.id} />
              <DefenseChips defenses={allDefenses} />
            </div>
            <div className="tm-sub">
              {draft.isPlayerToken && (
                <span className={`tm-faction ${faction}`}>{t(FACTION_KEYS[faction])}</span>
              )}
              {draft.isPlayerToken && (
                <span className="tm-owner">
                  {draft.owner ? t('ui.token.playerTokenOwner', { owner: draft.owner }) : t('ui.token.playerToken')}
                </span>
              )}
              {isRealDm && draft.isPlayerToken && (
                <button type="button" className="tm-link-btn" onClick={openPlayerSheet}>
                  {t('ui.token.playerSheet')}
                </button>
              )}
              {isRealDm && draft.isPlayerToken && !dmActing && (
                <button
                  type="button"
                  className="tm-link-btn"
                  onClick={() => {
                    if (!viewMapId) return;
                    useGameStore.setState({ selectedTokenId: token.id });
                    startDmActing(viewMapId, token.id);
                    close(null);
                  }}
                >
                  {t('ui.token.actAs')}
                </button>
              )}
              {isRealDm && sheetMissing && <span className="hint">{t('ui.token.playerSheetNone')}</span>}
            </div>
          </div>
          <button className="tm-close" aria-label={t('ui.common.close')} onClick={() => close(null)}>
            ×
          </button>
        </div>

        <div className="tm-tabs">
          <button className={`tm-tab${tab === 'main' ? ' active' : ''}`} onClick={() => setTab('main')}>
            {t('ui.common.main')}
          </button>
          {(isDm || canEdit) && (
            <button className={`tm-tab${tab === 'statblock' ? ' active' : ''}`} onClick={() => setTab('statblock')}>
              {t('ui.token.tabStatblock')}
            </button>
          )}
          {(isDm || canEdit) && statblock?.spellcasting && (
            <button className={`tm-tab${tab === 'spells' ? ' active' : ''}`} onClick={() => setTab('spells')}>
              {t('ui.common.spells')}
            </button>
          )}
          {isDm && !isCharacter && (
            <button
              className={`tm-tab${tab === 'items' ? ' active' : ''}`}
              data-testid="token-tab-items"
              onClick={() => setTab('items')}
            >
              {t('ui.token.tabItems')}
            </button>
          )}
        </div>

        <div className="tm-body">
          {tab === 'main' && (
            <>
              <div className="sheet-section-title">{t('ui.tokenMenu.passport')}</div>
              <TokenPassportFields
                value={draft}
                onChange={patchDraft}
                initiativeBonus={isCharacter ? effectiveInitiative : undefined}
                speed={isCharacter ? effectiveSpeed : speed}
                onSpeedChange={isDm && !isCharacter ? setSpeed : undefined}
                elevation={elevation}
                onElevationChange={isDm ? setElevation : undefined}
                senses={senses}
                onSensesChange={isDm && !isCharacter ? setSenses : undefined}
                readOnly={isCharacter}
              />
              {isDm && (
                <>
                  <div className="tm-seg-row">
                    <span className="tm-seg-label">{t('ui.tokenMenu.faction')}</span>
                    <div className="tm-seg">
                      {(['ally', 'enemy', 'neutral'] as Faction[]).map((f) => (
                        <button key={f} className={faction === f ? 'active' : ''} onClick={() => setFaction(f)}>
                          {t(FACTION_KEYS[f])}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="tm-seg-row">
                    <span className="tm-seg-label">{t('ui.tokenMenu.visibility')}</span>
                    <div className="tm-seg">
                      <button className={visible ? 'active' : ''} onClick={() => setVisible(true)}>
                        {t('ui.tokenMenu.show')}
                      </button>
                      <button className={!visible ? 'active' : ''} onClick={() => setVisible(false)}>
                        {t('ui.tokenMenu.hide')}
                      </button>
                    </div>
                  </div>
                  <TokenPlayerFields
                    value={draft}
                    onChange={patchDraft}
                    isDm
                    extra={
                      <button
                        type="button"
                        className="tm-apply-potion"
                        data-testid="token-apply-potion"
                        onClick={() => setPotionPickerOpen(true)}
                      >
                        {t('ui.token.applyPotion')}
                      </button>
                    }
                  />
                </>
              )}
              {!isDm && setCurrentCharacter && currentCharacterId !== null && currentCharacterId === token.libraryItemId && (
                <button
                  type="button"
                  className="tm-link-btn"
                  onClick={() => {
                    setCurrentCharacter(null);
                    close(null);
                  }}
                >
                  {t('ui.token.unlinkCharacter')}
                </button>
              )}
              {!isDm &&
                !token.owner &&
                token.isPlayerToken &&
                setCurrentCharacter &&
                currentCharacterId !== token.libraryItemId && (
                  <button
                    type="button"
                    className="tm-link-btn"
                    onClick={() => {
                      setCurrentCharacter(token.libraryItemId);
                      close(null);
                    }}
                  >
                    {t('ui.token.makeMyCharacter')}
                  </button>
                )}

              <div className="sheet-section-title">{t('ui.tokenMenu.hp')}</div>
              <TokenHealthFields
                value={draft}
                onChange={patchDraft}
                ac={isCharacter ? String(acEffective) : undefined}
                current={hpCurrent}
                onCurrentChange={(value) => {
                  hpManualRef.current = true;
                  setHpCurrent(value);
                }}
                temp={hpTemp}
                onTempChange={setHpTemp}
                currentMin={-999}
                readOnly={isCharacter}
                quick={
                  isDm ? (
                    <div className="tm-quick-hp">
                      <input
                        type="number"
                        min={0}
                        value={hpAmount}
                        onChange={(e) => setHpAmount(Math.max(0, Math.round(Number(e.target.value) || 0)))}
                      />
                      <button className="tm-dmg" onClick={() => quickHp(-1)}>
                        {t('ui.tokenMenu.damage')}
                      </button>
                      <button className="tm-heal" onClick={() => quickHp(1)}>
                        {t('ui.tokenMenu.heal')}
                      </button>
                    </div>
                  ) : undefined
                }
              />

              {isCharacter && (
                <div className="field-warning">
                  {t('ui.tokenMenu.characterStatsNote')}
                </div>
              )}

              {isCharacter && canEdit && sheet && !token.shape && wildUses > 0 && druidLevelOf(sheet.classes) >= 2 && (
                <button type="button" className="tm-link-btn" onClick={() => setShapeOpen((v) => !v)}>
                  {shapeOpen ? t('ui.common.close') : t('ui.shape.take')}
                </button>
              )}
              {token.shape && (
                <div className="conditions-form">
                  <div className="sheet-section-title">{t('ui.shape.formTitle')}</div>
                  <div className="condition-row">
                    <span className="condition-label">
                      {t('ui.shape.pool', { name: token.shape.name, hp: token.shape.hp, max: token.shape.maxHp })}
                    </span>
                    {canEdit && (token.shape.kind === 'wildShape' || isDm) ? (
                      <button
                        type="button"
                        className="condition-remove"
                        onClick={() => {
                          revertShape(token.id);
                          close(null);
                        }}
                      >
                        {t('ui.shape.revert')}
                      </button>
                    ) : token.shape.kind === 'polymorph' ? (
                      <span className="condition-label">{t('ui.shape.polyHint')}</span>
                    ) : null}
                  </div>
                </div>
              )}
              {shapeOpen && isCharacter && canEdit && sheet && (
                <ShapePicker
                  known={sheet.wildShape?.known ?? []}
                  level={druidLevelOf(sheet.classes)}
                  moon={hasMoonCircle(sheet.classes)}
                  onPick={(key) => {
                    shapeToken(token.id, key);
                    close(null);
                  }}
                  onClose={() => setShapeOpen(false)}
                />
              )}

              <ConditionsForm value={conditions} onChange={setConditions} />

              {visibleEffects.length > 0 && (
                <div className="conditions-form">
                  <div className="sheet-section-title">{t('ui.tokenMenu.effectsTitle', { n: visibleEffects.length })}</div>
                  {visibleEffects.map((e) => {
                    const zoneAura = !!e.zoneId;
                    const ownConcentration = e.concentration === true && e.sourceId === token.id;
                    return (
                      <div className="condition-row" key={e.id}>
                        <EffectChips effects={[e]} spellByKey={spellByKey} max={null} tokenId={token.id} />
                        <span className="condition-label" title={`${e.name} — ${effectDurationText(e.duration)}`}>
                          {effectDurationText(e.duration)}
                        </span>
                        {canEdit &&
                          (zoneAura ? (
                            <span
                              className="condition-aura"
                              title={t('ui.tokenMenu.zoneAuraTitle')}
                            >
                              {t('ui.tokenMenu.zoneAura')}
                            </span>
                          ) : ownConcentration ? (
                            <button
                              type="button"
                              className="condition-remove"
                              onClick={() => {
                                endConcentration(token.id);
                                // Меню хранит черновик условий/высоты: после снятия
                                // концентрации он устаревает и может вернуть полёт.
                                close(null);
                              }}
                              title={t('ui.tokenMenu.endConcentrationTitle')}
                            >
                              {t('ui.common.stop')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="condition-remove"
                              onClick={() => removeEffect(e.id)}
                              title={t('ui.tokenMenu.removeEffectTitle')}
                            >
                              ✕
                            </button>
                          ))}
                      </div>
                    );
                  })}
                </div>
              )}

              {hiddenEffects.length > 0 && (
                <div className="conditions-form">
                  <div className="sheet-section-title">{t('ui.tokenMenu.featuresTitle', { n: hiddenEffects.length })}</div>
                  {hiddenEffects.map((e) => (
                    <div className="condition-row" key={e.id}>
                      <span className="condition-label" title={`${e.name}${effectSummaryText(e) ? ` — ${effectSummaryText(e)}` : ''}`}>
                        {e.name}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {!isCharacter && (
                <DamageDefensesForm
                  value={draft.damageDefenses}
                  onChange={(damageDefenses) => setDraft((d) => (d ? { ...d, damageDefenses } : d))}
                />
              )}

              <DescriptionField value={draft} onChange={patchDraft} readOnly={!!token.shape} />
            </>
          )}

          {tab === 'statblock' && (isDm || canEdit) && (
            <>
              <AttacksForm
                attacks={draft.attacks}
                onChange={(attacks) => setDraft((d) => (d ? { ...d, attacks } : d))}
                readOnly={isCharacter}
              />
              <StatblockForm
                value={isCharacter ? token.statblock : statblock}
                onChange={setStatblock}
                readOnly={isCharacter}
                saveBias={saveBias}
              />
            </>
          )}

          {tab === 'spells' && (isDm || canEdit) && statblock?.spellcasting && (
            <StatblockSpells statblock={statblock} onChange={setStatblock} />
          )}

          {tab === 'items' && isDm && !isCharacter && (
            <InventoryPanel
              inventory={token.inventory ?? []}
              onChange={(inventory) => {
                if (!socket || !viewMapId) return;
                socket.emit('token:inventory', { mapId: viewMapId, id: token.id, inventory });
              }}
            />
          )}
        </div>

        <div className="modal-actions spread">
          {canEdit && token.summon?.spellKey === 'XPHB:Find Familiar' && (
            <button
              onClick={() => {
                removeToken(token.id);
                close(null);
              }}
            >
              {t('ui.token.dismissFamiliar')}
            </button>
          )}
          {canEdit && (
            <button
              className="danger"
              onClick={() => {
                removeToken(token.id);
                close(null);
              }}
            >
              {t('ui.common.delete')}
            </button>
          )}
          <button className={saved ? 'saved' : ''} disabled={!canEdit} onClick={saveStay}>
            {saved ? t('ui.common.saved') : t('ui.common.save')}
          </button>
          <button
            className="primary"
            disabled={!canEdit}
            onClick={save}
          >
            {t('ui.common.done')}
          </button>
        </div>
    </Modal>
    {potionPickerOpen && (
      <Modal
        onClose={() => setPotionPickerOpen(false)}
        title={t('ui.token.applyPotionTitle', { name: draft.name || token.name })}
        className="potion-apply-modal"
        testId="apply-potion-modal"
      >
        <input
          type="search"
          className="inventory-picker-search"
          data-testid="apply-potion-search"
          placeholder={t('ui.token.applyPotionSearch')}
          aria-label={t('ui.token.applyPotionSearch')}
          value={potionQuery}
          onChange={(e) => setPotionQuery(e.target.value)}
        />
        {filteredPotions.length === 0 && <p className="hint">{t('ui.token.applyPotionEmpty')}</p>}
        <div className="potion-apply-list">
          {filteredPotions.map((def) => (
            <button
              key={def.key}
              type="button"
              className="inv-picker-option"
              data-testid="apply-potion-option"
              data-key={def.key}
              onClick={() => applyPotion(def.key)}
            >
              <span className="inv-picker-name">{itemDisplayName(def)}</span>
              <span className="inv-picker-desc">
                {itemDisplayDescription(def, { omitHeaderName: true })}
              </span>
            </button>
          ))}
        </div>
      </Modal>
    )}
    {playerSheet && (
      <CharacterSheetModal
        open
        onClose={() => setPlayerSheet(null)}
        sheetOverride={playerSheet.sheet}
        tokenOverride={token}
        readOnly
      />
    )}
    </>
  );
}
