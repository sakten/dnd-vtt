import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SPEED,
  MAX_CLASSES,
  abilityMod,
  type AbilityKey,
  type CharacterSheet,
  type ClassLevel,
  type EffectInstance,
  type InventoryDelta,
  type InventoryItem,
  type RaceSelection,
  type SkillLevel,
  type Token,
} from 'shared/domain';
import {
  CLASS_LIST,
  classSaves,
  conditionImmunities,
  effectDefenses,
  effectiveAbilities,
  effectiveCharacterMaxHp,
  equippedItemEffects,
  fmtMod,
  itemEffectOwner,
  modifiedValue,
  raceSkill,
  raceSpeed,
  saveRollParts,
  sheetBaseAc,
  sheetProficiencyExpr,
  subclassList,
} from 'shared/rules';
import { ABILITIES, SKILLS, normalizeSheet } from 'shared';
import { useGameStore } from '../store/useGameStore';
import { useCharacterToken } from '../store/hooks';
import { t } from '../i18n';
import { abilityName, classLabel, conditionLabel, skillName, subclassLabel } from '../i18n/domain';
import { raceDisplayName } from '../i18n/names';
import { acBreakdownOf } from '../lib/ac';
import { thumbUrl } from '../lib/imageVariants';
import { bonusPart, defaultSheet, skillPreview } from '../lib/sheet';
import ConditionIcon from './ConditionIcon';
import DefenseChips from './DefenseChips';
import SensesForm from './SensesForm';
import AttacksForm from './AttacksForm';
import DamageDefensesForm from './DamageDefensesForm';
import FeatsForm from './FeatsForm';
import RaceForm from './RaceForm';
import InvocationsForm from './InvocationsForm';
import InventoryPanel from './InventoryPanel';
import ManeuversForm from './ManeuversForm';
import MetamagicForm from './MetamagicForm';
import PrimalOrderForm from './PrimalOrderForm';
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

/** Вливает точечное изменение инвентаря (передача предмета) в черновик листа. */
function applyInventoryDelta(inventory: InventoryItem[], delta: InventoryDelta): InventoryItem[] {
  const removed = new Set(delta.removed);
  const updated = new Map(delta.updated.map((entry) => [entry.id, entry.qty]));
  const out = inventory
    .filter((item) => !removed.has(item.id))
    .map((item) => (updated.has(item.id) ? { ...item, qty: updated.get(item.id) } : item));
  for (const item of delta.added) {
    if (!out.some((entry) => entry.id === item.id)) out.push({ ...item });
  }
  return out;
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
  const sheetDelta = useGameStore((s) => s.sheetDelta);
  const players = useGameStore((s) => s.players);
  const selfId = useGameStore((s) => s.selfId);
  const giveItem = useGameStore((s) => s.giveItem);
  const [draft, setDraft] = useState<CharacterSheet | null>(null);
  const baseRef = useRef<CharacterSheet | null>(null);
  const appliedDeltaRef = useRef(0);
  const [tab, setTab] = useState<'main' | 'spells' | 'talents' | 'inventory'>('main');
  const customItems = useGameStore((s) => s.customItems);
  const ownToken = useCharacterToken();
  const characterToken = tokenOverride !== undefined ? tokenOverride : ownToken;
  const sourceSheet = sheetOverride !== undefined ? sheetOverride : stored;
  const canGive = !readOnly && sheetOverride === undefined;
  const recipients = canGive
    ? players
        .filter((p) => p.id !== selfId && p.role !== 'dm' && p.isConnected && p.hasCharacter === true)
        .map((p) => ({ id: p.id, name: p.name }))
    : [];

  useEffect(() => {
    if (!open) return;
    const base = sourceSheet ? normalizeSheet(sourceSheet, { customItems }) : defaultSheet();
    if (!base.name.trim()) {
      const { players, selfId } = useGameStore.getState();
      const me = players.find((p) => p.id === selfId);
      if (me?.name) base.name = me.name;
    }
    baseRef.current = structuredClone(base);
    setDraft(structuredClone(base));
    setTab('main');
    appliedDeltaRef.current = useGameStore.getState().sheetDelta?.seq ?? 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- сбрасываем черновик при открытии/смене листа
  }, [open, sheetOverride]);

  // Полученный/отправленный при передаче предмет вливается в открытый черновик,
  // чтобы последующее сохранение листа не затёрло изменение.
  useEffect(() => {
    if (!open || readOnly || sheetOverride !== undefined) return;
    if (!sheetDelta || sheetDelta.seq === appliedDeltaRef.current) return;
    appliedDeltaRef.current = sheetDelta.seq;
    const apply = (sheet: CharacterSheet): CharacterSheet => ({
      ...sheet,
      inventory: applyInventoryDelta(sheet.inventory ?? [], sheetDelta.delta),
    });
    if (baseRef.current) baseRef.current = apply(baseRef.current);
    setDraft((current) => (current ? apply(current) : current));
  }, [open, readOnly, sheetOverride, sheetDelta]);

  if (!open || !draft) return null;

  const manualAc = draft.acManual === true;
  // Пассивные эффекты предметов считаем из черновика инвентаря (чтобы все статы менялись сразу при надевании),
  // а сохранённые item-эффекты из token.effects исключаем, чтобы не удвоить их; прочие эффекты токена оставляем.
  const draftEffects: EffectInstance[] = [
    ...(characterToken?.effects ?? []).filter((effect) => {
      if (!effect.sourceKey?.startsWith('item:')) return true;
      return itemEffectOwner(effect.sourceKey)?.passive !== true;
    }),
    ...equippedItemEffects(draft.inventory, customItems).map((spec, index): EffectInstance => ({
      id: `draft-item:${index}`,
      name: spec.effectDef.name,
      duration: spec.effectDef.duration,
      modifiers: (spec.effectDef.modifiers ?? []).map((mod, modIndex) => ({
        ...mod,
        id: `draft-item:${index}:${modIndex}`,
      })),
      ...(spec.effectDef.abilitySet ? { abilitySet: spec.effectDef.abilitySet } : {}),
      ...(spec.effectDef.conditionImmunities
        ? { conditionImmunities: spec.effectDef.conditionImmunities }
        : {}),
    })),
  ];
  const effectiveDraftAbilities = effectiveAbilities(draft, draftEffects, customItems);
  const computedAc = acBreakdownOf(
    sheetBaseAc(draft, effectiveDraftAbilities, customItems),
    draftEffects,
    effectiveDraftAbilities
  ).effective;
  const immuneConditions = characterToken
    ? [
        ...new Set([
          ...conditionImmunities(draftEffects),
          ...(characterToken.statblock?.conditionImmunities ?? []),
        ]),
      ]
    : [];
  const itemDefenses = effectDefenses(draftEffects);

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

  /** Черновик инвентаря: предмет в руке вытесняет выбранное оружие/легаси-метку щита из `hands`. */
  const changeInventory = (inventory: InventoryItem[]) => {
    setDraft((current) => {
      if (!current) return current;
      const hands = { ...(current.hands ?? {}) };
      for (const hand of ['right', 'left'] as const) {
        if (!inventory.some((item) => item.equipped && item.hand === hand)) continue;
        delete hands[hand];
      }
      const next = { ...current, inventory };
      if (hands.right || hands.left) next.hands = hands;
      else delete next.hands;
      return next;
    });
  };

  const heroClasses = draft.classes
    .filter((cl) => cl.className)
    .map((cl) => {
      const name = CLASS_LIST.find((entry) => entry.key === cl.className)?.name ?? cl.className;
      return `${classLabel(cl.className, name)} ${cl.level}`;
    });
  const heroRace = draft.race?.key ? raceDisplayName(draft.race.key, draft.race.key) : null;
  const maxHpBonus = modifiedValue(0, draftEffects, 'maxHp', {}, effectiveDraftAbilities);
  const maxHpSheet = { ...draft, abilities: effectiveDraftAbilities, inventory: [] };
  const heroHp = String(Math.max(0, effectiveCharacterMaxHp(maxHpSheet) + maxHpBonus));
  const effectiveSpeed = modifiedValue(draft.speed, draftEffects, 'speed', {}, effectiveDraftAbilities);
  const portrait = characterToken?.imageUrl;

  const content = (
    <div className="sheet-ui sheet-theme-tome">
      <header className="sheet-hero">
        <div className="sheet-portrait" aria-hidden="true">
          {portrait ? (
            <img src={thumbUrl(portrait)} alt="" />
          ) : (
            <span>{(draft.name.trim().slice(0, 1) || '?').toUpperCase()}</span>
          )}
        </div>
        <div className="sheet-title-block">
          <div className="sheet-eyebrow">{t('ui.sheet.title')}</div>
          <h2 className="sheet-hero-name">{draft.name.trim() || t('ui.sheet.namePlaceholder')}</h2>
          <div className="sheet-hero-meta">
            {heroClasses.map((label, i) => (
              <span className="sheet-chip" key={`${label}-${i}`}>
                {label}
              </span>
            ))}
            {heroRace && <span className="sheet-chip sheet-chip-soft">{heroRace}</span>}
            {!heroClasses.length && !heroRace && (
              <span className="sheet-chip sheet-chip-soft">{t('ui.common.notChosen')}</span>
            )}
          </div>
        </div>
        <div className="sheet-hero-stats">
          <div className="sheet-stat">
            <span>{t('ui.sheet.heroAc')}</span>
            <strong>{manualAc ? draft.ac.trim() || '—' : computedAc}</strong>
          </div>
          <div className="sheet-stat">
            <span>{t('ui.sheet.heroHp')}</span>
            <strong data-testid="sheet-hero-hp">{heroHp || '—'}</strong>
          </div>
          <div className="sheet-stat">
            <span>{t('ui.sheet.heroSpeed')}</span>
            <strong data-testid="sheet-hero-speed">{effectiveSpeed}</strong>
          </div>
        </div>
        {!readOnly && (
          <button
            type="button"
            className="sheet-close-x"
            aria-label={t('ui.common.close')}
            title={t('ui.common.close')}
            onClick={onClose}
          >
            ×
          </button>
        )}
      </header>

      <nav className="sheet-tabs">
        <button type="button" className={tab === 'main' ? 'active' : ''} onClick={() => setTab('main')}>
          <span className="sheet-tab-glyph" aria-hidden="true">✧</span>
          {t('ui.common.main')}
        </button>
        <button type="button" className={tab === 'spells' ? 'active' : ''} onClick={() => setTab('spells')}>
          <span className="sheet-tab-glyph" aria-hidden="true">✦</span>
          {t('ui.common.spells')}
        </button>
        <button type="button" className={tab === 'talents' ? 'active' : ''} onClick={() => setTab('talents')}>
          <span className="sheet-tab-glyph" aria-hidden="true">❖</span>
          {t('ui.sheet.talents')}
        </button>
        <button type="button" className={tab === 'inventory' ? 'active' : ''} onClick={() => setTab('inventory')}>
          <span className="sheet-tab-glyph" aria-hidden="true">▣</span>
          {t('ui.sheet.inventory')}
        </button>
      </nav>

      <div className="sheet-body">
        <fieldset className="sheet-readonly" disabled={readOnly}>
          {tab === 'main' && (
            <div className="sheet-main-grid">
              <section className="sheet-card sheet-card-identity">
                <h4 className="sheet-card-title">{t('ui.sheet.identity')}</h4>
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

                <div className="sheet-subsection-title">{t('ui.sheet.classes', { max: MAX_CLASSES })}</div>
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
                    <button
                      type="button"
                      className="class-remove"
                      title={t('ui.sheet.removeClass')}
                      onClick={() => removeClassLevel(i)}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                {draft.classes.length < MAX_CLASSES && (
                  <button type="button" className="class-add" onClick={addClassLevel}>
                    {t('ui.sheet.addClass')}
                  </button>
                )}
              </section>

              <section className="sheet-card sheet-card-vitals">
                <h4 className="sheet-card-title">{t('ui.sheet.combat')}</h4>
                <div className="sheet-vitals-grid">
                  <label className="field">
                    <span>{t('ui.sheet.hpMaxHint')}</span>
                    <input
                      type="text"
                      value={draft.hpMax}
                      placeholder={heroHp}
                      maxLength={10}
                      onChange={(e) => setDraft({ ...draft, hpMax: e.target.value })}
                    />
                  </label>
                  <div className="field">
                    <span className="ac-field-head">
                      <span>{t('ui.common.ac')}</span>
                      <label className="checkbox-row ac-manual-check" title={t('ui.sheet.acManualHint')}>
                        <input
                          type="checkbox"
                          data-testid="sheet-ac-manual"
                          checked={manualAc}
                          onChange={(e) => setDraft({ ...draft, acManual: e.target.checked })}
                        />
                        {t('ui.sheet.acManual')}
                      </label>
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      aria-label={t('ui.common.ac')}
                      data-testid="sheet-ac-input"
                      value={manualAc ? draft.ac : String(computedAc)}
                      placeholder="13"
                      disabled={!manualAc}
                      onChange={(e) => setDraft({ ...draft, ac: e.target.value })}
                    />
                  </div>
                  <label className="field">
                    <span>
                      {t('ui.common.speedFeet')}
                      {effectiveSpeed !== draft.speed && (
                        <em className="ability-effective" data-testid="sheet-speed-effective">
                          {' '}
                          → {effectiveSpeed}
                        </em>
                      )}
                    </span>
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
                </div>
                <div className="sheet-subsection-title">{t('ui.common.senses')}</div>
                <SensesForm value={draft.senses} onChange={(senses) => setDraft({ ...draft, senses })} />
              </section>

              <section className="sheet-card sheet-card-abilities">
                <h4 className="sheet-card-title">{t('ui.common.abilities')}</h4>
                <div className="ability-grid">
                  {(() => {
                    const effective = effectiveDraftAbilities;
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

                <div className="sheet-pair">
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
                </div>

                <div className="sheet-subsection-title">{t('ui.sheet.saves')}</div>
                <div className="save-grid" data-testid="save-grid">
                  {ABILITIES.map((a) => {
                    const mod = abilityMod(effectiveDraftAbilities[a.key] ?? 10);
                    const parts = saveRollParts(draftEffects, a.key, effectiveDraftAbilities);
                    const diceText = parts.dice
                      .map((die) => (die.startsWith('-') ? die : `+${die}`))
                      .join('');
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
                        {parts.mode && (
                          <span
                            className={`save-bias ${parts.mode === 'a' ? 'adv' : 'dis'}`}
                            data-testid={`save-bias-${a.key}`}
                            title={parts.mode === 'a' ? t('domain.effect.advSaves') : t('domain.effect.disSaves')}
                            aria-label={parts.mode === 'a' ? t('domain.effect.advSaves') : t('domain.effect.disSaves')}
                          >
                            {parts.mode === 'a' ? '▲' : '▼'}
                          </span>
                        )}
                        <span className="mod-badge pos" data-testid={`save-badge-${a.key}`}>
                          {fmtMod(mod)}
                          {draft.saves[a.key] ? bonusPart(draft.proficiencyBonus, 1) : ''}
                          {parts.flat !== 0 ? fmtMod(parts.flat) : ''}
                          {diceText}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </section>

              <section className="sheet-card sheet-card-skills">
                <h4 className="sheet-card-title">{t('ui.sheet.skills')}</h4>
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
                        <span className="skill-bonus">
                          {skillPreview(draft, s.key, draftEffects, effectiveDraftAbilities)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="sheet-card sheet-card-combat">
                <h4 className="sheet-card-title">{t('ui.sheet.combatGear')}</h4>
                <div className="sheet-combat-grid">
                  <div className="sheet-combat-weapons">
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
                  </div>
                  <div className="sheet-combat-defenses">
                    <DamageDefensesForm
                      value={draft.damageDefenses ?? []}
                      onChange={(damageDefenses) => setDraft((d) => (d ? { ...d, damageDefenses } : d))}
                    />
                    {itemDefenses.length > 0 && (
                      <div data-testid="sheet-item-defenses">
                        <div className="sheet-section-title">{t('ui.sheet.effectDefenses')}</div>
                        <DefenseChips defenses={itemDefenses} />
                      </div>
                    )}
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
                  </div>
                </div>
              </section>
            </div>
          )}

          {tab === 'spells' && (
            <div className="sheet-pane sheet-pane-spells">
              <SpellsPanel
                sheet={draft}
                effects={draftEffects}
                abilities={effectiveDraftAbilities}
                onChange={(spells) => setDraft((d) => (d ? { ...d, spells } : d))}
              />
            </div>
          )}

          {tab === 'inventory' && (
            <div className="sheet-pane sheet-pane-inventory">
              <InventoryPanel
                inventory={draft.inventory ?? []}
                handContext={{ attacks: draft.attacks, hands: draft.hands }}
                readOnly={readOnly}
                onChange={changeInventory}
                recipients={recipients}
                onGive={canGive ? giveItem : undefined}
              />
            </div>
          )}

          {tab === 'talents' && (
            <div className="sheet-pane sheet-pane-talents">
              <WildShapeForm
                sheet={draft}
                onChange={(known) => setDraft((d) => (d ? { ...d, wildShape: { known } } : d))}
              />
              <PrimalOrderForm
                sheet={draft}
                onChange={(choices) => setDraft((d) => (d ? { ...d, choices } : d))}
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
            </div>
          )}
        </fieldset>
      </div>

      <footer className="sheet-footer">
        <span className="sheet-footer-note">{t('ui.sheet.footerNote')}</span>
        <div className="sheet-footer-actions">
          {!readOnly && (
            <button type="button" className="sheet-btn-ghost" onClick={onClose}>
              {t('ui.common.cancel')}
            </button>
          )}
          {readOnly ? (
            <button type="button" className="primary sheet-save" onClick={onClose}>
              {t('ui.common.close')}
            </button>
          ) : (
            <button
              type="button"
              className="primary sheet-save"
              onClick={() => {
                if (baseRef.current) setSheet(draft, baseRef.current);
                onClose();
              }}
            >
              {t('ui.common.save')}
            </button>
          )}
        </div>
      </footer>
    </div>
  );

  return (
    <Modal onClose={onClose} className="sheet-modal sheet-theme-tome" testId="sheet-modal">
      {content}
    </Modal>
  );
}
