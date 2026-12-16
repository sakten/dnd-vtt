import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SPEED,
  MAX_CLASSES,
  abilityMod,
  type AbilityKey,
  type CharacterSheet,
  type ClassLevel,
  type RaceSelection,
  type SkillLevel,
  type Token,
} from 'shared/domain';
import {
  CLASS_LIST,
  classSaves,
  computedMaxHp,
  conditionImmunities,
  effectiveAbilities,
  raceSkill,
  raceSpeed,
  sheetProficiencyExpr,
  subclassList,
} from 'shared/rules';
import { ABILITIES, SKILLS, normalizeSheet } from 'shared';
import { useGameStore } from '../store/useGameStore';
import { useCharacterToken } from '../store/hooks';
import { t } from '../i18n';
import { abilityName, classLabel, conditionLabel, skillName, subclassLabel } from '../i18n/domain';
import { bonusPart, defaultSheet, skillPreview } from '../lib/sheet';
import ConditionIcon from './ConditionIcon';
import SensesForm from './SensesForm';
import AttacksForm from './AttacksForm';
import DamageDefensesForm from './DamageDefensesForm';
import FeatsForm from './FeatsForm';
import RaceForm from './RaceForm';
import InvocationsForm from './InvocationsForm';
import InventoryPanel from './InventoryPanel';
import ManeuversForm from './ManeuversForm';
import MetamagicForm from './MetamagicForm';
import WildShapeForm from './WildShapeForm';
import Modal from './Modal';
import SpellsPanel from './SpellsPanel';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Чужой лист (DM read-only); undefined — свой лист из стора. */
  sheetOverride?: CharacterSheet | null;
  /** Токен для иммунитетов/эффектов в чужом листе. */
  tokenOverride?: Token | null;
  readOnly?: boolean;
}

export default function CharacterSheetModal({
  open,
  onClose,
  sheetOverride,
  tokenOverride,
  readOnly = false,
}: Props) {
  const stored = useGameStore((s) => s.sheet);
  const setSheet = useGameStore((s) => s.setSheet);
  const [draft, setDraft] = useState<CharacterSheet | null>(null);
  const baseRef = useRef<CharacterSheet | null>(null);
  const [tab, setTab] = useState<'main' | 'spells' | 'talents' | 'inventory'>('main');
  const ownToken = useCharacterToken();
  const characterToken = tokenOverride !== undefined ? tokenOverride : ownToken;
  const sourceSheet = sheetOverride !== undefined ? sheetOverride : stored;
  const immuneConditions = characterToken
    ? [
        ...new Set([
          ...conditionImmunities(characterToken.effects),
          ...(characterToken.statblock?.conditionImmunities ?? []),
        ]),
      ]
    : [];

  useEffect(() => {
    if (!open) return;
    const base = sourceSheet ? normalizeSheet(sourceSheet) : defaultSheet();
    if (!base.name.trim()) {
      const { players, selfId } = useGameStore.getState();
      const me = players.find((p) => p.id === selfId);
      if (me?.name) base.name = me.name;
    }
    baseRef.current = structuredClone(base);
    setDraft(structuredClone(base));
    setTab('main');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- сбрасываем черновик при открытии/смене листа
  }, [open, sheetOverride]);

  if (!open || !draft) return null;

  const setAbility = (key: AbilityKey, value: number) => {
    const n = Number(value);
    const clamped = Number.isFinite(n) ? Math.min(30, Math.max(0, Math.round(n))) : 10;
    setDraft({ ...draft, abilities: { ...draft.abilities, [key]: clamped } });
  };

  const cycleSkill = (key: string) => {
    const current: SkillLevel = draft.skills[key] ?? 0;
    const next: SkillLevel = ((current + 1) % 3) as SkillLevel;
    setDraft({ ...draft, skills: { ...draft.skills, [key]: next } });
  };

  const setRace = (next: RaceSelection | undefined) => {
    const oldSkill = raceSkill(draft.race);
    const newSkill = raceSkill(next);
    const skills = { ...draft.skills };
    if (oldSkill && oldSkill !== newSkill && (skills[oldSkill] ?? 0) === 1) skills[oldSkill] = 0;
    if (newSkill && (skills[newSkill] ?? 0) === 0) skills[newSkill] = 1;
    setDraft({ ...draft, race: next, skills, speed: raceSpeed(next) ?? DEFAULT_SPEED });
  };

  const setClassLevel = (index: number, patch: Partial<ClassLevel>) => {
    setDraft((d) => {
      if (!d) return d;
      const classes = [...d.classes];
      while (classes.length <= index) classes.push({ className: '', level: 1 });
      const next: ClassLevel = { ...(classes[index] ?? { className: '', level: 1 }), ...patch };
      if (patch.className !== undefined) next.subclass = undefined;
      if (next.level < 3) next.subclass = undefined;
      classes[index] = next;
      // Профишенси спасбросков заполняем по основному (первому) классу; их можно менять вручную.
      let saves = d.saves;
      if (index === 0 && patch.className !== undefined) {
        saves = {};
        for (const key of classSaves(patch.className)) saves[key] = true;
      }
      return { ...d, classes, saves };
    });
  };

  const addClassLevel = () =>
    setDraft((d) =>
      d && d.classes.length < MAX_CLASSES ? { ...d, classes: [...d.classes, { className: '', level: 1 }] } : d
    );

  const removeClassLevel = (index: number) =>
    setDraft((d) => (d ? { ...d, classes: d.classes.filter((_, i) => i !== index) } : d));

  return (
    <Modal onClose={onClose} title={t('ui.sheet.title')} className="sheet-modal" testId="sheet-modal">
        <div className="sheet-tabs">
          <button type="button" className={tab === 'main' ? 'active' : ''} onClick={() => setTab('main')}>
            {t('ui.common.main')}
          </button>
          <button type="button" className={tab === 'spells' ? 'active' : ''} onClick={() => setTab('spells')}>
            {t('ui.common.spells')}
          </button>
          <button type="button" className={tab === 'talents' ? 'active' : ''} onClick={() => setTab('talents')}>
            {t('ui.sheet.talents')}
          </button>
          <button type="button" className={tab === 'inventory' ? 'active' : ''} onClick={() => setTab('inventory')}>
            {t('ui.sheet.inventory')}
          </button>
        </div>
        <div className="sheet-body">
        <fieldset className="sheet-readonly" disabled={readOnly}>
        {tab === 'main' && (
        <>
        <label className="field">
          <span>{t('ui.sheet.name')}</span>
          <input
            type="text"
            value={draft.name}
            maxLength={40}
            placeholder={t('ui.sheet.namePlaceholder')}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>

        <RaceForm value={draft.race} onChange={setRace} />

        <div className="sheet-section-title">{t('ui.sheet.classes', { max: MAX_CLASSES })}</div>
        {draft.classes.map((cl, i) => (
          <div className="class-row" key={i}>
            <label className="field">
              <span>{t('ui.sheet.class')}</span>
              <select value={cl.className} onChange={(e) => setClassLevel(i, { className: e.target.value })}>
                <option value="">{t('ui.common.notChosen')}</option>
                {CLASS_LIST.map((c) => (
                  <option key={c.key} value={c.key}>
                    {classLabel(c.key, c.name)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field class-level">
              <span>{t('ui.common.levelShort')}</span>
              <input
                type="number"
                min={1}
                max={20}
                value={cl.level}
                onChange={(e) =>
                  setClassLevel(i, { level: Math.min(20, Math.max(1, Number(e.target.valueAsNumber) || 1)) })
                }
              />
            </label>
            {cl.className && cl.level >= 3 && subclassList(cl.className).length > 0 && (
              <label className="field subclass-field">
                <span>{t('ui.sheet.subclass')}</span>
                <select
                  value={cl.subclass ?? ''}
                  onChange={(e) => setClassLevel(i, { subclass: e.target.value || undefined })}
                >
                  <option value="">{t('ui.common.notChosen')}</option>
                  {subclassList(cl.className).map((s) => (
                    <option key={s.key} value={s.key}>
                      {subclassLabel(cl.className, s.key, s.name)} ({s.source})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button className="class-remove" title={t('ui.sheet.removeClass')} onClick={() => removeClassLevel(i)}>
              ✕
            </button>
          </div>
        ))}
        {draft.classes.length < MAX_CLASSES && (
          <button className="class-add" onClick={addClassLevel}>
            {t('ui.sheet.addClass')}
          </button>
        )}

        <label className="field">
          <span>{t('ui.sheet.hpMaxHint')}</span>
          <input
            type="text"
            value={draft.hpMax}
            placeholder={String(computedMaxHp(draft.classes, draft.abilities))}
            maxLength={10}
            onChange={(e) => setDraft({ ...draft, hpMax: e.target.value })}
          />
        </label>

        <label className="field">
          <span>{t('ui.common.ac')}</span>
          <input
            type="number"
            min={0}
            max={99}
            value={draft.ac}
            placeholder="13"
            onChange={(e) => setDraft({ ...draft, ac: e.target.value })}
          />
        </label>

        <label className="field">
          <span>{t('ui.common.speedFeet')}</span>
          <input
            type="number"
            min={0}
            max={1000}
            value={draft.speed}
            placeholder="30"
            onChange={(e) =>
              setDraft({ ...draft, speed: Math.max(0, Math.round(Number(e.target.valueAsNumber) || 0)) })
            }
          />
        </label>

        <div className="sheet-section-title">{t('ui.common.senses')}</div>
        <SensesForm value={draft.senses} onChange={(senses) => setDraft({ ...draft, senses })} />

        <div className="sheet-section-title">{t('ui.common.abilities')}</div>
        <div className="ability-grid">
          {(() => {
            const effective = effectiveAbilities(draft);
            return ABILITIES.map((a) => {
              const base = draft.abilities[a.key];
              const value = effective[a.key] ?? base;
              const mod = abilityMod(value);
              return (
                <div className="ability-cell" data-testid="ability-cell" key={a.key}>
                  <span className="ability-name">
                    {abilityName(a.key)}
                    {value !== base && (
                      <em className="ability-effective" title={t('ui.sheet.abilityEffective')}>
                        {' '}
                        {base}→{value}
                      </em>
                    )}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    aria-label={abilityName(a.key)}
                    value={base}
                    onChange={(e) => setAbility(a.key, e.target.valueAsNumber)}
                  />
                  <span className={`mod-badge ${mod >= 0 ? 'pos' : 'neg'}`}>
                    {mod >= 0 ? '+' : ''}
                    {mod}
                  </span>
                </div>
              );
            });
          })()}
        </div>

        <label className="field">
          <span>{t('ui.sheet.spellAbility')}</span>
          <select
            value={draft.spellAbility ?? ''}
            onChange={(e) =>
              setDraft({ ...draft, spellAbility: (e.target.value || undefined) as AbilityKey | undefined })
            }
          >
            <option value="">{t('ui.sheet.spellAbilityAuto')}</option>
            <option value="int">{abilityName('int')}</option>
            <option value="wis">{abilityName('wis')}</option>
            <option value="cha">{abilityName('cha')}</option>
          </select>
        </label>

        <label className="field">
          <span>{t('ui.sheet.proficiency')}</span>
          <input
            type="text"
            value={draft.proficiencyBonus}
            maxLength={10}
            onChange={(e) => setDraft({ ...draft, proficiencyBonus: e.target.value })}
          />
        </label>

        <div className="sheet-section-title">{t('ui.sheet.saves')}</div>
        <div className="save-grid" data-testid="save-grid">
          {ABILITIES.map((a) => {
            const mod = abilityMod(draft.abilities[a.key]);
            return (
              <label className="checkbox-row" key={a.key}>
                <input
                  type="checkbox"
                  checked={draft.saves[a.key] === true}
                  onChange={(e) =>
                    setDraft({ ...draft, saves: { ...draft.saves, [a.key]: e.target.checked } })
                  }
                />
                {abilityName(a.key)}{' '}
                <span className="mod-badge pos">
                  {mod >= 0 ? '+' : ''}
                  {mod}
                  {draft.saves[a.key] ? bonusPart(draft.proficiencyBonus, 1) : ''}
                </span>
              </label>
            );
          })}
        </div>

        <div className="sheet-section-title">{t('ui.sheet.skills')}</div>
        <div className="skills-list">
          {SKILLS.map((s) => {
            const level = draft.skills[s.key] ?? 0;
            return (
              <div
                className={`skill-row level-${level}`}
                data-testid="skill-row"
                key={s.key}
                title={t('ui.sheet.skillTitle')}
                onClick={() => cycleSkill(s.key)}
              >
                <span className="skill-name">{skillName(s.key)}</span>
                <span className="skill-ability">{abilityName(s.ability)}</span>
                <span className="skill-bonus">{skillPreview(draft, s.key)}</span>
              </div>
            );
          })}
        </div>

        <AttacksForm
          attacks={draft.attacks}
          title={t('ui.sheet.weapons')}
          itemLabel={t('ui.sheet.weapon')}
          namePlaceholder={t('ui.sheet.weaponPlaceholder')}
          weaponContext={{
            abilities: draft.abilities,
            classes: draft.classes,
            choices: draft.choices,
            proficiency: sheetProficiencyExpr(draft),
          }}
          onChange={(attacks) => setDraft((d) => (d ? { ...d, attacks } : d))}
        />
        <DamageDefensesForm
          value={draft.damageDefenses ?? []}
          onChange={(damageDefenses) => setDraft((d) => (d ? { ...d, damageDefenses } : d))}
        />
        {immuneConditions.length > 0 && (
          <div>
            <div className="sheet-section-title">{t('ui.statblock.conditionImmunities')}</div>
            <div className="cond-immunity-grid">
              {immuneConditions.map((key) => (
                <span key={key} className="checkbox-row cond-immunity-item">
                  <ConditionIcon condition={key} className="cond-immunity-icon" />
                  <span>{conditionLabel(key)}</span>
                </span>
              ))}
            </div>
          </div>
        )}
        </>
        )}

        {tab === 'spells' && (
          <SpellsPanel sheet={draft} onChange={(spells) => setDraft((d) => (d ? { ...d, spells } : d))} />
        )}

        {tab === 'inventory' && (
          <InventoryPanel
            inventory={draft.inventory ?? []}
            onChange={(inventory) => setDraft((d) => (d ? { ...d, inventory } : d))}
          />
        )}

        {tab === 'talents' && (
          <>
            <WildShapeForm
              sheet={draft}
              onChange={(known) => setDraft((d) => (d ? { ...d, wildShape: { known } } : d))}
            />
            <InvocationsForm
              sheet={draft}
              onChange={(invocations) => setDraft((d) => (d ? { ...d, invocations } : d))}
            />
            <ManeuversForm
              sheet={draft}
              onChange={(choices) => setDraft((d) => (d ? { ...d, choices } : d))}
            />
            <MetamagicForm
              sheet={draft}
              onChange={(choices) => setDraft((d) => (d ? { ...d, choices } : d))}
            />
            <FeatsForm
              choices={draft.choices ?? []}
              classes={draft.classes}
              onChange={(choices) => setDraft((d) => (d ? { ...d, choices } : d))}
            />
          </>
        )}
        </fieldset>
        </div>

        <div className="modal-actions">
          {readOnly ? (
            <button className="primary" onClick={onClose}>
              {t('ui.common.close')}
            </button>
          ) : (
            <button
              className="primary"
              onClick={() => {
                if (baseRef.current) setSheet(draft, baseRef.current);
                onClose();
              }}
            >
              {t('ui.common.save')}
            </button>
          )}
        </div>
    </Modal>
  );
}
