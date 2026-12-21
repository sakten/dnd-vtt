import { useEffect, useMemo, useState } from 'react';
import { type PlayerResources, type ResourceItem } from 'shared/domain';
import {
  ARCANE_RECOVERY_MAX_SLOT_LEVEL,
  arcaneRecoveryBudget,
  effectiveAbilities,
  effectiveTokenAbilities,
  sheetBaseAc,
} from 'shared/rules';
import { useGameStore } from '../store/useGameStore';
import { t } from '../i18n';
import { resourceLabel } from '../i18n/domain';
import { characterTokenOf } from '../store/selectors';
import { newId } from '../lib/id';
import { acBreakdownOf, acTipOf } from '../lib/ac';

function Pips({ current, max, onSet }: { current: number; max: number; onSet: (n: number) => void }) {
  return (
    <div className="pips">
      {Array.from({ length: max }, (_, i) => (
        <button
          key={i}
          className={`pip${i < current ? ' filled' : ''}`}
          title={`${i + 1} / ${max}`}
          onClick={() => onSet(i + 1 === current ? i : i + 1)}
        />
      ))}
    </div>
  );
}

function EditableNumber({
  value,
  onCommit,
  min = 0,
  className,
  title,
}: {
  value: number;
  onCommit: (n: number) => void;
  min?: number;
  className?: string;
  title?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  if (!editing) {
    return (
      <span
        className={className}
        title={title ?? t('ui.resources.editHint')}
        onDoubleClick={() => {
          setDraft(String(value));
          setEditing(true);
        }}
      >
        {value}
      </span>
    );
  }
  const commit = () => {
    onCommit(Math.max(min, Number(draft) || 0));
    setEditing(false);
  };
  return (
    <input
      className={`${className ?? ''} number-edit`}
      type="text"
      inputMode="numeric"
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        else if (e.key === 'Escape') setEditing(false);
      }}
    />
  );
}

function HeartIcon() {
  return (
    <svg className="death-icon success" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
      <path
        d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
        fill="currentColor"
      />
    </svg>
  );
}

function SkullIcon() {
  return (
    <svg className="death-icon fail" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
      <circle cx="12" cy="10" r="8.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="9.1" cy="9.6" r="1.9" fill="currentColor" />
      <circle cx="14.9" cy="9.6" r="1.9" fill="currentColor" />
      <path d="M9 15.2v2.6M12 15.2v2.6M15 15.2v2.6" stroke="currentColor" strokeWidth="1.8" fill="none" />
      <path d="M6.8 18.6h10.4" stroke="currentColor" strokeWidth="1.8" fill="none" />
    </svg>
  );
}

export default function ResourcesPanel() {
  const resources = useGameStore((s) => s.resources);
  const sheet = useGameStore((s) => s.sheet);
  const updateResources = useGameStore((s) => s.updateResources);
  const rest = useGameStore((s) => s.rest);
  const arcaneRecovery = useGameStore((s) => s.arcaneRecovery);
  const rollHitDie = useGameStore((s) => s.rollHitDie);
  const currentCharacterId = useGameStore((s) => s.currentCharacterId);
  const customItems = useGameStore((s) => s.customItems);
  const maps = useGameStore((s) => s.scene.maps);
  const endConcentration = useGameStore((s) => s.endConcentration);
  const dmActing = useGameStore((s) => s.dmActing);
  const [open, setOpen] = useState(false);
  const [arcaneOpen, setArcaneOpen] = useState(false);
  const [arcanePicks, setArcanePicks] = useState<Record<number, number>>({});
  const [newName, setNewName] = useState('');
  const [newMax, setNewMax] = useState('1');
  const [newReset, setNewReset] = useState<ResourceItem['reset']>('long');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (open && resources) setNotes(resources.notes ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- черновик заметок сбрасываем только при открытии
  }, [open]);

  const concentration = useMemo(() => {
    if (!currentCharacterId) return null;
    for (const map of maps) {
      const token = characterTokenOf(map, currentCharacterId);
      if (!token) continue;
      const effects = token.effects.filter((e) => e.concentration && e.sourceId === token.id);
      if (effects.length) {
        return { tokenId: token.id, names: [...new Set(effects.map((e) => e.name))] };
      }
    }
    return null;
  }, [maps, currentCharacterId]);

  if (!resources) return null;
  const r = resources;
  // В форме AC — зверя (вид токена), иначе из листа; эффекты (Щит и т.п.) учитываются.
  const characterToken = currentCharacterId
    ? maps.map((m) => characterTokenOf(m, currentCharacterId)).find((token) => !!token) ?? null
    : null;
  const acAbilities = sheet
    ? effectiveAbilities(sheet, characterToken?.effects, customItems)
    : effectiveTokenAbilities(characterToken, customItems);
  const ac = acBreakdownOf(
    sheet ? sheetBaseAc(sheet, acAbilities, customItems) : characterToken?.ac,
    characterToken?.effects,
    acAbilities
  );
  const panelTitle = sheet?.name?.trim() ? sheet.name.trim().slice(0, 40) : t('ui.resources.title');
  // Применяем к последнему состоянию из стора, а не к `r` из замыкания рендера:
  // иначе урон/отдых, пришедшие с сервера, откатываются следующим кликом.
  const change = (fn: (res: PlayerResources) => PlayerResources) => updateResources(fn);
  const wizardLevel = sheet?.classes.find((c) => c.className === 'wizard')?.level ?? 0;
  const arcaneItem = r.resources.find((item) => item.key === 'wizard:arcaneRecovery');
  const arcaneBudget = wizardLevel > 0 ? arcaneRecoveryBudget(wizardLevel) : 0;
  const arcaneSpent = Object.entries(arcanePicks).reduce((sum, [level, count]) => sum + Number(level) * count, 0);
  const arcaneRemaining = arcaneBudget - arcaneSpent;
  const arcaneCandidates = r.spellSlots.filter(
    (slot) => slot.level <= ARCANE_RECOVERY_MAX_SLOT_LEVEL && slot.current < slot.max
  );
  const arcaneRecover = () => {
    const slots = Object.entries(arcanePicks)
      .map(([level, count]) => ({ level: Number(level), count }))
      .filter((pick) => pick.count > 0);
    arcaneRecovery(slots);
    setArcaneOpen(false);
    setArcanePicks({});
  };

  const setHp = (patch: Partial<PlayerResources['hp']>) =>
    change((res) => {
      const hp = { ...res.hp, ...patch };
      // Ручная правка сейвов/подъём HP снимает стабильность.
      if (patch.deathSuccesses !== undefined || patch.deathFailures !== undefined || (patch.current ?? 0) > 0) {
        delete hp.stable;
      }
      return { ...res, hp };
    });

  const addResource = () => {
    const name = newName.trim();
    if (!name) return;
    const max = Math.max(0, Number(newMax) || 0);
    change((res) => ({
      ...res,
      resources: [
        ...res.resources,
        { id: newId(), name, current: max, max, reset: newReset },
      ],
    }));
    setNewName('');
    setNewMax('1');
  };

  const updateResource = (id: string, patch: Partial<ResourceItem>) =>
    change((res) => ({
      ...res,
      resources: res.resources.map((it) => (it.id === id ? { ...it, ...patch } : it)),
    }));

  const removeResource = (id: string) =>
    change((res) => ({ ...res, resources: res.resources.filter((it) => it.id !== id) }));

  // В режиме «DM за игрока» ресурсы подменены листом игрока — не даём их
  // редактировать как свои (сервер всё равно применил бы патч к DM).
  if (dmActing) return null;

  return (
    <>
      <button className={`resources-tab${open ? ' hidden' : ''}`} onClick={() => setOpen(true)}>
        {t('ui.resources.title')}
      </button>
      {open && (
        <div className="resources-panel">
          <div className="resources-head">
            <strong>{panelTitle}</strong>
            <button className="icon" title={t('ui.resources.collapse')} onClick={() => setOpen(false)}>
              ◀
            </button>
          </div>

          <div className="resources-section">
            <div className="resources-hp">
              <EditableNumber
                className="hp-current"
                value={r.hp.current}
                title={t('ui.resources.hpCurrentTitle')}
                onCommit={(n) => setHp({ current: n })}
              />
              <span className="hp-sep">/</span>
              <span className="hp-max-static" title={t('ui.resources.hpMaxTitle')}>
                {r.hp.max}
              </span>
              <span className="hp-temp-wrap">
                +<EditableNumber className="hp-temp" value={r.hp.temp} title={t('ui.resources.hpTempTitle')} onCommit={(n) => setHp({ temp: n })} />{' '}
                {t('ui.resources.tempShort')}
              </span>
              <div className="ac-shield" title={acTipOf(ac)}>
                <svg className="ac-shield-svg" viewBox="0 0 24 28" aria-hidden="true">
                  <path d="M12 1.2 22 4.7v8.4c0 6.8-4.2 11.1-10 13.7C6.2 24.2 2 19.9 2 13.1V4.7Z" />
                </svg>
                <span className="ac-value">{ac.effective || '—'}</span>
                {ac.bonus !== 0 && (
                  <em className={`ac-buff${ac.bonus < 0 ? ' negative' : ''}`}>
                    {ac.bonus > 0 ? `+${ac.bonus}` : ac.bonus}
                  </em>
                )}
              </div>
            </div>
            <div className="death-saves">
              <div className="death-group">
                <HeartIcon />
                {[0, 1, 2].map((i) => (
                  <button
                    key={`s${i}`}
                    className={`save-pip success${i < r.hp.deathSuccesses ? ' filled' : ''}`}
                    title={t('ui.resources.deathSuccess')}
                    onClick={() => setHp({ deathSuccesses: i + 1 === r.hp.deathSuccesses ? i : i + 1 })}
                  />
                ))}
              </div>
              <div className="death-group">
                {[0, 1, 2].map((i) => (
                  <button
                    key={`f${i}`}
                    className={`save-pip fail${i < r.hp.deathFailures ? ' filled' : ''}`}
                    title={t('ui.resources.deathFail')}
                    onClick={() => setHp({ deathFailures: i + 1 === r.hp.deathFailures ? i : i + 1 })}
                  />
                ))}
                <SkullIcon />
              </div>
              {r.hp.stable && (
                <button
                  className="death-stable"
                  title={t('ui.resources.stableClear')}
                  onClick={() => setHp({ stable: false })}
                >
                  {t('ui.resources.stable')}
                </button>
              )}
            </div>
          </div>

          {concentration && (
            <div className="resources-section">
              <div className="resources-subtitle">{t('ui.resources.concentration')}</div>
              <div className="resource-row res-concentration">
                <span className="res-concentration-names">{concentration.names.join(', ')}</span>
                <button
                  className="hit-die-btn"
                  title={t('ui.resources.endConcentrationTitle')}
                  onClick={() => endConcentration(concentration.tokenId)}
                >
                  {t('ui.common.stop')}
                </button>
              </div>
            </div>
          )}

          {r.hitDice.length > 0 && (
            <div className="resources-section">
              <div className="resources-subtitle">{t('ui.resources.hitDice')}</div>
              {r.hitDice.map((h) => (
                <div className="resource-row" key={h.die}>
                  <span className="resource-name">{t('ui.resources.hitDie', { die: h.die })}</span>
                  <span className="resource-current">{h.current}</span>
                  <span className="dim">/</span>
                  <span className="resource-max-static">{h.max}</span>
                  <button
                    className="hit-die-btn"
                    disabled={h.current <= 0}
                    title={t('ui.resources.hitDieTitle', { die: h.die })}
                    onClick={() => rollHitDie(h.die)}
                  >
                    {t('ui.resources.rollHitDie')}
                  </button>
                </div>
              ))}
            </div>
          )}

          {r.spellSlots.length > 0 && (
            <div className="resources-section">
              <div className="resources-subtitle">{t('ui.resources.spellSlots')}</div>
              {r.spellSlots.map((s) => (
                <div className="resource-row" key={s.level}>
                  <span className="resource-name">{t('ui.resources.slotLevel', { n: s.level })}</span>
                  <Pips
                    current={s.current}
                    max={s.max}
                    onSet={(n) =>
                      change((res) => ({
                        ...res,
                        spellSlots: res.spellSlots.map((x) => (x.level === s.level ? { ...x, current: n } : x)),
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          )}

          {wizardLevel > 0 && arcaneItem && (
            <div className="resources-section">
              <div className="resources-subtitle">{t('ui.resources.arcaneRecovery')}</div>
              <div className="resource-row">
                <span className="resource-name">{t('ui.resources.arcaneRecovery')}</span>
                <span className="resource-count">
                  <span className={arcaneItem.current > 0 ? '' : 'dim'}>{arcaneItem.current}</span>
                  <span className="dim">/{arcaneItem.max}</span>
                </span>
                <button
                  className="hit-die-btn"
                  disabled={arcaneItem.current <= 0 || arcaneCandidates.length === 0}
                  title={t('ui.resources.arcaneRecoveryHint', { budget: arcaneBudget })}
                  onClick={() => {
                    setArcanePicks({});
                    setArcaneOpen((value) => !value);
                  }}
                >
                  {t('ui.resources.arcaneRecover')}
                </button>
              </div>
              {arcaneOpen && (
                <div className="arcane-recovery">
                  <div className="arcane-recovery-budget">
                    {t('ui.resources.arcaneRecoveryLeft', { left: arcaneRemaining })}
                  </div>
                  {arcaneCandidates.length === 0 ? (
                    <div className="dim">{t('ui.resources.arcaneRecoveryEmpty')}</div>
                  ) : (
                    arcaneCandidates.map((slot) => {
                      const picked = arcanePicks[slot.level] ?? 0;
                      const maxPick = slot.max - slot.current;
                      return (
                        <div className="resource-row" key={slot.level}>
                          <span className="resource-name">{t('ui.resources.slotLevel', { n: slot.level })}</span>
                          <span className="dim">
                            {slot.current}/{slot.max}
                          </span>
                          <button
                            className="step"
                            disabled={picked <= 0}
                            onClick={() =>
                              setArcanePicks((prev) => ({ ...prev, [slot.level]: Math.max(0, picked - 1) }))
                            }
                          >
                            −
                          </button>
                          <span className="resource-count">{picked}</span>
                          <button
                            className="step"
                            disabled={picked >= maxPick || arcaneRemaining < slot.level}
                            onClick={() => setArcanePicks((prev) => ({ ...prev, [slot.level]: picked + 1 }))}
                          >
                            +
                          </button>
                        </div>
                      );
                    })
                  )}
                  <div className="arcane-recovery-actions">
                    <button disabled={arcaneSpent <= 0} onClick={arcaneRecover}>
                      {t('ui.resources.arcaneRecover')}
                    </button>
                    <button
                      onClick={() => {
                        setArcaneOpen(false);
                        setArcanePicks({});
                      }}
                    >
                      {t('ui.common.cancel')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {r.pact.max > 0 && (
            <div className="resources-section">
              <div className="resources-subtitle">{t('ui.resources.pactSlots', { level: r.pact.level })}</div>
              <div className="resource-row">
                <span className="resource-name">{t('ui.resources.pactLabel')}</span>
                <Pips
                  current={r.pact.current}
                  max={r.pact.max}
                  onSet={(n) => change((res) => ({ ...res, pact: { ...res.pact, current: n } }))}
                />
              </div>
            </div>
          )}

          <div className="resources-section">
            <div className="resources-subtitle">{t('ui.resources.other')}</div>
            {r.resources
              .filter((item) => item.key !== 'wizard:arcaneRecovery' && (!item.auto || item.max > 0))
              .map((item) => {
              const label = resourceLabel(item.key, item.name);
              const maxControl = item.auto ? (
                <span className="resource-max-static" title={t('ui.resources.autoMaxTitle')}>
                  {item.max}
                </span>
              ) : (
                <EditableNumber
                  className="resource-max"
                  value={item.max}
                  title={t('ui.resources.maxTitle')}
                  onCommit={(max) => updateResource(item.id, { max, current: Math.min(item.current, max) })}
                />
              );
              return (
                <div className="resource-row" key={item.id}>
                  <span className="resource-name" title={label}>
                    {label}
                  </span>
                  <Pips
                    current={item.current}
                    max={item.max}
                    onSet={(n) => updateResource(item.id, { current: n })}
                  />
                  {maxControl}
                  {!item.auto && (
                    <button className="icon danger" title={t('ui.common.delete')} onClick={() => removeResource(item.id)}>
                      ✕
                    </button>
                  )}
                </div>
              );
            })}
            <div className="add-resource">
              <input
                type="text"
                placeholder={t('ui.resources.customPlaceholder')}
                maxLength={40}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <input
                type="number"
                min={0}
                value={newMax}
                title={t('ui.resources.max')}
                onChange={(e) => setNewMax(e.target.value)}
              />
              <select value={newReset} onChange={(e) => setNewReset(e.target.value as ResourceItem['reset'])}>
                <option value="short">{t('ui.resources.restShort')}</option>
                <option value="long">{t('ui.resources.restLong')}</option>
                <option value="never">—</option>
              </select>
              <button className="icon" title={t('ui.common.add')} onClick={addResource}>
                +
              </button>
            </div>
          </div>

          <div className="resources-rest">
            <button onClick={() => rest('short')}>{t('ui.resources.restShortBtn')}</button>
            <button onClick={() => rest('long')}>{t('ui.resources.restLongBtn')}</button>
          </div>

          <div className="resources-section">
            <div className="resources-subtitle">{t('ui.resources.notes')}</div>
            <textarea
              className="resources-notes"
              placeholder={t('ui.resources.notesPlaceholder')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => {
                const latest = useGameStore.getState().resources;
                if ((latest?.notes ?? '') !== notes) updateResources((res) => ({ ...res, notes }));
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}
