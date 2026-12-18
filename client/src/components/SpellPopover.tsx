import { useEffect, useMemo, useState } from 'react';
import {
  abilityMod,
  type AbilityKey,
  type ActionCost,
  type AreaSpec,
  type FlexCastMode,
  type Spell,
} from 'shared/domain';
import {
  automationForSpell,
  CAREFUL_SPELL_KEY,
  CONDITION_KEYS,
  crValue,
  EMPOWERED_SPELL_KEY,
  effectiveAbilities,
  familiarFormAvailable,
  flexEffectiveLevel,
  flexExtraSlotLevel,
  hasExpendedLevelOneSlot,
  hasFlexCaster,
  hasInvocation,
  HEIGHTENED_SPELL_KEY,
  INVOCATION_PACT_KEYS,
  invocationAtWillSelfOnly,
  invocationAtWillSpells,
  invocationActionCast,
  invocationCoversSpell,
  knownMetamagic,
  metamagicDef,
  SEEKING_SPELL_KEY,
  spellActionCost,
  spellAutomated,
  spellByDesign,
  spellHasFlexUpcast,
  spellVariantDef,
  TRANSMUTABLE_DAMAGE_TYPES,
  TRANSMUTED_SPELL_KEY,
  TWINNED_SPELL_KEY,
} from 'shared/rules';
import { useGameStore } from '../store/useGameStore';
import { useActiveMap } from '../store/hooks';
import { spellDisplayName } from '../i18n/names';
import { abilityName, conditionLabel, damageLabel, skillName } from '../i18n/domain';
import { tokenById } from '../store/selectors';
import { actionCostText, castLevelsForSpell, featFreeCastKeys, spellCastInfo, type CasterInfo } from '../lib/actionRules';
import {
  castAreaForSpell,
  pickCastDelivery,
  type CastFacts,
  type CastScatter,
  type CastTeleport,
} from '../lib/castDelivery';
import { getLocale, t, type MessageKey } from '../i18n';
import SpellIcon from './SpellIcon';

interface ItemActionProp {
  id: string;
  slot: ActionCost;
  /** Базовый круг заклинания за базовую стоимость зарядов. */
  baseLevel: number;
  /** Сколько зарядов стоит базовый (не апкаст) вариант. */
  baseCharges: number;
  /** Допустимые траты зарядов (например [1, 2, 3]). */
  chargeOptions: number[];
  chargesLeft: number;
  /** Область заклинания, отличная от данных (Жезл страха: конус 60 футов). */
  area?: AreaSpec;
}

interface Props {
  spell: Spell;
  tokenId: string;
  onClose: () => void;
  /** Легендарная способность-заклинание: применение через `action:use`, без ячейки. */
  abilityAction?: { id: string; slot: ActionCost };
  /** Активный предмет: заклинание за заряды (без ячейки и метамагии). */
  itemAction?: ItemActionProp;
}

/** Поповер накладывания заклинания: круг (апкаст), цель, преимущество. */
export default function SpellPopover({ spell, tokenId, onClose, abilityAction, itemAction }: Props) {
  const resources = useGameStore((s) => s.resources);
  const sheet = useGameStore((s) => s.sheet);
  const currentCharacterId = useGameStore((s) => s.currentCharacterId);
  const map = useActiveMap();
  const castSpell = useGameStore((s) => s.castSpell);
  const runAction = useGameStore((s) => s.runAction);
  const startAim = useGameStore((s) => s.startAim);
  const startMultiTarget = useGameStore((s) => s.startMultiTarget);
  const startTargeting = useGameStore((s) => s.startTargeting);
  const startScatter = useGameStore((s) => s.startScatter);
  const [adv, setAdv] = useState(false);
  const [dis, setDis] = useState(false);
  const [metamagicKey, setMetamagicKey] = useState('');
  const [transmuteType, setTransmuteType] = useState('fire');
  const [flex, setFlex] = useState<FlexCastMode | ''>('');
  const [carefulIds, setCarefulIds] = useState<string[]>([]);

  const castToken = tokenById(map, tokenId);
  const selectedTokenId = useGameStore((s) => s.selectedTokenId);
  const selectedTarget =
    selectedTokenId && selectedTokenId !== tokenId ? tokenById(map, selectedTokenId) : null;
  // CR цели-монстра известен заранее: список Polymorph сразу ограничиваем её лимитом.
  const maxTargetCr = selectedTarget?.statblock?.cr ? crValue(selectedTarget.statblock.cr) : undefined;
  const sheetCaster = !!sheet && currentCharacterId !== null && castToken?.libraryItemId === currentCharacterId;
  const knownMetamagicKeys = sheetCaster && sheet ? knownMetamagic(sheet.choices) : [];
  // Seeking/Empowered выбираются не до каста, а окнами в момент промаха/урона.
  const selectableMetamagicKeys = knownMetamagicKeys.filter(
    (key) => key !== SEEKING_SPELL_KEY && key !== EMPOWERED_SPELL_KEY
  );
  const metamagicPayload = metamagicKey
    ? {
        metamagic: {
          key: metamagicKey,
          ...(metamagicKey === TRANSMUTED_SPELL_KEY ? { damageType: transmuteType } : {}),
          ...(metamagicKey === CAREFUL_SPELL_KEY ? { careful: carefulIds } : {}),
        },
      }
    : {};
  const pickMetamagic = (key: string) => {
    setMetamagicKey(key);
    if (key === TRANSMUTED_SPELL_KEY) {
      const current = spell.damage?.types ?? [];
      setTransmuteType(TRANSMUTABLE_DAMAGE_TYPES.find((type) => !current.includes(type)) ?? 'fire');
    }
  };
  const casterInfo: CasterInfo = {
    isCharacter: sheetCaster,
    resources,
    token: castToken ?? undefined,
    freeCastKeys: sheetCaster ? featFreeCastKeys(sheet, resources) : undefined,
    atWillKeys: sheetCaster && sheet ? new Set(invocationAtWillSpells(sheet)) : undefined,
  };
  const [level, setLevel] = useState(() => castLevelsForSpell(spell, casterInfo)[0] ?? spell.level);
  const [itemCharge, setItemCharge] = useState(() => itemAction?.chargeOptions[0] ?? 1);
  // Активный предмет: круг растёт на 1 за каждый заряд сверх базовой стоимости.
  const itemLevel = itemAction
    ? itemAction.baseLevel + Math.max(0, itemCharge - itemAction.baseCharges)
    : undefined;
  // Flex меняет эффективный круг для скейла/целей, но не круг оплачиваемой ячейки.
  const effectiveLevel = itemAction
    ? itemLevel!
    : flex
      ? flexEffectiveLevel(sheet?.choices, spell.level, level, flex)
      : level;
  const infoBase = spellCastInfo(spell, effectiveLevel, {
    ...casterInfo,
    classes: sheet?.classes ?? null,
  });
  const info = itemAction
    ? { ...infoBase, canCast: true, levels: [] }
    : { ...infoBase, slotLevel: infoBase.isCantrip ? undefined : level };
  const activeAbilityAction = abilityAction
    ? abilityAction
    : itemAction
      ? { id: itemAction.id, slot: itemAction.slot, itemCharges: itemCharge }
      : undefined;

  // Flex Caster: Upcast — доп. ячейка минимального уровня; Downcast — есть что вернуть.
  const freeCastHere = !!casterInfo.freeCastKeys?.has(spell.key) && level === spell.level;
  const flexSlotFree = !!casterInfo.atWillKeys?.has(spell.key) || freeCastHere;
  const hasFlex = sheetCaster && sheet ? hasFlexCaster(sheet.choices) : false;
  const flexPrimary = level;
  const flexExtra = hasFlex && !info.isCantrip ? flexExtraSlotLevel(resources, flexPrimary) : undefined;
  const canFlexUpcast =
    hasFlex &&
    !flexSlotFree &&
    !info.isCantrip &&
    info.canCast &&
    spellHasFlexUpcast(sheet?.choices, spell) &&
    flexExtra !== undefined;
  const canFlexDowncast =
    hasFlex &&
    !flexSlotFree &&
    !info.isCantrip &&
    info.canCast &&
    flexPrimary > spell.level &&
    hasExpendedLevelOneSlot(resources);

  useEffect(() => {
    if (flex === 'upcast' && !canFlexUpcast) setFlex('');
    if (flex === 'downcast' && !canFlexDowncast) setFlex('');
  }, [flex, canFlexUpcast, canFlexDowncast]);

  const flexPayload = flex ? { flex } : {};

  const mode: 'a' | 'd' | undefined = adv && !dis ? 'a' : dis && !adv ? 'd' : undefined;
  // Careful Spell: лимит от заклинательной характеристики листа (выбранная, иначе CHA).
  const carefulAbility = sheet?.spellAbility ?? 'cha';
  const carefulLimit =
    sheetCaster && sheet ? Math.max(1, abilityMod(effectiveAbilities(sheet)[carefulAbility] ?? 10)) : 1;
  const carefulCandidates = (map?.tokens ?? []).filter(
    (token) => token.id !== tokenId && !!castToken && token.faction === castToken.faction
  );
  const twinnedExtra =
    metamagicKey === TWINNED_SPELL_KEY && !!spell.upcast?.targets && spell.level > 0 ? 1 : 0;
  const twinnedMulti = twinnedExtra > 0 && !info.area && info.effectTargetCount > 0;

  // Один compile на рендер: из него выводим все режимы каста и список форм.
  const def = useMemo(
    () => automationForSpell(spell, { castLevel: effectiveLevel }),
    [spell, effectiveLevel]
  );
  const summonDef = def.resolution === 'summon' ? def.summon : undefined;
  const needForm = !!summonDef?.choices && !summonDef.creature;
  // Polymorph: форма-зверь выбирается в попапе, цель — кликом по токену.
  const needBeast = !!def.shape;
  // Вариант каста (Dragon's Breath: тип урона); значение по умолчанию — первый вариант.
  const variantDef = spellVariantDef(spell);
  // At-will инвокация «на себя» (Armor of Shadows): цель не выбирается.
  const selfOnlyAtWill =
    !!sheet && sheetCaster && invocationCoversSpell(sheet, spell.key) && invocationAtWillSelfOnly(spell.key);
  // Pact of the Chain: Find Familiar кастуется действием (Magic action) без ячейки.
  const invocationAction = !!sheetCaster && !!sheet && invocationActionCast(sheet, spell.key);
  const pactChain = hasInvocation(sheet ?? {}, INVOCATION_PACT_KEYS.chain);
  // Зона заклинания (Moonbeam/Flaming Sphere/Faithful Hound): своя геометрия для прицела.
  const zoneDef = def.zone;
  const [form, setForm] = useState('');
  const [forms, setForms] = useState<{ key: string; name: string }[] | null>(null);
  const [showCr0, setShowCr0] = useState(false);
  const [variant, setVariant] = useState(() => variantDef?.options[0] ?? '');
  // Геометрия каста: стена (вариант формы) / оверрайд (Call Lightning) / зона / данные.
  const castArea = itemAction?.area ?? castAreaForSpell(spell, variant, zoneDef);
  const facts: CastFacts = {
    summon: !!summonDef,
    needForm,
    teleport: def.utility?.kind === 'teleport' ? (def.utility as CastTeleport) : undefined,
    scatter:
      def.utility?.kind === 'scatter' || def.utility?.kind === 'telekinesis'
        ? (def.utility as CastScatter)
        : undefined,
    targetCreature: def.targeting?.kind === 'creature',
    shape: !!def.shape,
    needBeast,
    zone: zoneDef,
    ...(itemAction?.area ? { area: itemAction.area } : {}),
    endConditions: def.utility?.kind === 'endCondition' ? def.endConditions : undefined,
    dispel: def.utility?.kind === 'dispel',
    selfOnlyAtWill,
    strikeTeleport: def.teleportAfter,
    twinnedExtra,
    twinnedMulti,
  };
  useEffect(() => {
    if (!needForm && !needBeast) return;
    let alive = true;
    import('shared/bestiaryData')
      .then((mod) => {
        if (!alive) return;
        const list = needForm
          ? mod.default.entries.filter((entry) => familiarFormAvailable(entry, pactChain))
          : mod.default.entries
              .filter((entry) => entry.type === 'beast')
              .filter((entry) => maxTargetCr === undefined || crValue(entry.cr) <= maxTargetCr)
              .filter((entry) => showCr0 || crValue(entry.cr) > 0);
        setForms(list.map((entry) => ({ key: entry.key, name: `${entry.name} (CR ${entry.cr})` })));
      })
      .catch(() => void 0);
    return () => {
      alive = false;
    };
  }, [needForm, needBeast, pactChain, showCr0, maxTargetCr]);

  const submit = () => {
    const delivery = pickCastDelivery({
      spell,
      tokenId,
      info,
      mode,
      variant,
      form,
      label: spellDisplayName(spell),
      ...(activeAbilityAction ? { abilityAction: activeAbilityAction } : {}),
      metamagicPayload: itemAction ? {} : metamagicPayload,
      flexPayload: itemAction ? {} : flexPayload,
      facts,
    });
    if (delivery.type === 'blocked') return;
    switch (delivery.type) {
      case 'cast':
        castSpell(delivery.payload);
        break;
      case 'aim':
        startAim(delivery.payload);
        break;
      case 'multi':
        startMultiTarget(delivery.payload);
        break;
      case 'scatter':
        startScatter(delivery.payload);
        break;
      case 'target':
        startTargeting(delivery.payload);
        break;
      case 'runAction':
        runAction(delivery.tokenId, delivery.actionId, {
          slot: delivery.slot,
          ...(delivery.itemCharges !== undefined ? { itemCharges: delivery.itemCharges } : {}),
        });
        break;
    }
    onClose();
  };

  return (
    <>
      <div className="spell-popover-backdrop" onMouseDown={onClose} />
      <div className="spell-popover" role="dialog" aria-label={spellDisplayName(spell)}>
        <div className="sp-head">
          <SpellIcon spell={spell} className="sp-icon" />
          <div className="sp-head-text">
            <div className="sp-name">{spellDisplayName(spell)}</div>
            <div className="sp-meta">
              {info.isCantrip ? t('ui.spellPopover.cantrip') : t('ui.spellPopover.level', { n: spell.level })} ·{' '}
              {actionCostText(
                abilityAction
                  ? abilityAction.slot
                  : itemAction
                    ? itemAction.slot
                    : invocationAction
                      ? 'action'
                      : spellActionCost(spell)
              )}
            </div>
          </div>
          <button className="sp-close" aria-label={t('ui.common.close')} onClick={onClose}>
            ×
          </button>
        </div>

        {!abilityAction && !itemAction && info.levels.length > 1 && (
          <div className="sp-row">
            <span className="sp-label">{t('ui.spellPopover.slotLevel')}</span>
            <div className="sp-levels">
              {info.levels.map((l) => (
                <button
                  key={l}
                  className={`sp-level${l === level ? ' on' : ''}`}
                  onClick={() => setLevel(l)}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
        )}

        {itemAction && itemAction.chargeOptions.length > 1 && (
          <div className="sp-row">
            <span className="sp-label">{t('ui.spellPopover.charges')}</span>
            <div className="sp-levels">
              {itemAction.chargeOptions.map((n) => (
                <button
                  key={n}
                  className={`sp-level${n === itemCharge ? ' on' : ''}`}
                  disabled={n > itemAction.chargesLeft}
                  onClick={() => setItemCharge(n)}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}

        {!abilityAction && !itemAction && hasFlex && !info.isCantrip && (canFlexUpcast || canFlexDowncast) && (
          <div className="sp-row">
            <span className="sp-label">{t('ui.spellPopover.flexCaster')}</span>
            <select
              className="sp-select"
              value={flex}
              onChange={(e) => setFlex(e.target.value as FlexCastMode | '')}
            >
              <option value="">{t('ui.spellPopover.flexNone')}</option>
              {canFlexUpcast && (
                <option value="upcast">{t('ui.spellPopover.flexUpcast', { n: flexExtra ?? 1 })}</option>
              )}
              {canFlexDowncast && <option value="downcast">{t('ui.spellPopover.flexDowncast')}</option>}
            </select>
          </div>
        )}

        {!abilityAction && !itemAction && !info.canCast && <div className="sp-warn">{t('ui.spellPopover.noSlot')}</div>}

        {info.area ? (
          <div className="sp-row">
            <span className="sp-label">{t('ui.spellPopover.area')}</span>
            <span className="sp-target">
              {t('ui.spellPopover.areaInfo', {
                shape:
                  castArea?.shape === 'cone'
                    ? t('ui.spellPopover.shape.cone')
                    : castArea?.shape === 'line'
                      ? t('ui.spellPopover.shape.line')
                      : castArea?.shape === 'cube'
                        ? t('ui.spellPopover.shape.cube')
                        : t('ui.spellPopover.shape.sphere'),
                size: castArea?.size ?? 0,
              })}
            </span>
          </div>
        ) : info.multi ? (
          <div className="sp-row">
            <span className="sp-label">
              {info.multiKind === 'targets' ? t('ui.common.targets') : t('ui.common.projectiles')}
            </span>
            <span className="sp-target">
              {info.multiKind === 'targets'
                ? t('ui.spellPopover.targetsInfo', { n: info.effectTargetCount })
                : t('ui.spellPopover.projectilesInfo', { n: info.projectiles })}
            </span>
          </div>
        ) : summonDef ? (
          <div className="sp-row">
            <span className="sp-label">{t('ui.spellPopover.summon')}</span>
            <span className="sp-target">{t('ui.spellPopover.clickPoint')}</span>
          </div>
        ) : (
          <div className="sp-row">
            <span className="sp-label">{t('ui.spellPopover.target')}</span>
            <span className="sp-target">
              {info.autoTargets
                ? t('ui.spellPopover.alliesAround')
                : info.self || selfOnlyAtWill
                  ? t('ui.spellPopover.self')
                  : t('ui.spellPopover.clickTarget')}
            </span>
          </div>
        )}

        {variantDef && (
          <div className="sp-row">
            <span className="sp-label">
              {variantDef.param === 'ability'
                ? t('ui.spellPopover.abilityChoice')
                : variantDef.param === 'effect'
                  ? t('ui.spellPopover.effectChoice')
                  : variantDef.param === 'skill'
                    ? t('ui.spellPopover.skillChoice')
                    : variantDef.param === 'command'
                      ? t('ui.spellPopover.commandChoice')
                      : t('ui.spellPopover.damageType')}
            </span>
            <select className="sp-select" value={variant} onChange={(e) => setVariant(e.target.value)}>
              {variantDef.options.map((option) => (
                <option key={option} value={option}>
                  {variantDef.param === 'ability'
                    ? abilityName(option as AbilityKey)
                    : variantDef.param === 'effect'
                      ? (CONDITION_KEYS as string[]).includes(option)
                        ? conditionLabel(option)
                        : t(`ui.spellVariant.${option}` as MessageKey)
                      : variantDef.param === 'skill'
                        ? skillName(option)
                        : variantDef.param === 'command'
                          ? t(`ui.command.${option}` as MessageKey)
                          : option === 'weapon'
                            ? t('ui.spellPopover.weaponDamage')
                            : damageLabel(option)}
                </option>
              ))}
            </select>
          </div>
        )}

        {!abilityAction && !itemAction && selectableMetamagicKeys.length > 0 && (
          <div className="sp-row">
            <span className="sp-label">{t('ui.spellPopover.metamagic')}</span>
            <select
              className="sp-select"
              value={metamagicKey}
              onChange={(e) => pickMetamagic(e.target.value)}
            >
              <option value="">{t('ui.spellPopover.metamagicNone')}</option>
              {selectableMetamagicKeys.map((key) => {
                  const def = metamagicDef(key);
                  if (!def) return null;
                  const name = getLocale() === 'en' ? def.nameEn : def.name;
                  return (
                    <option key={key} value={key}>
                      {name}
                      {` · ${t('ui.metamagic.cost', { n: def.cost })}`}
                      {!def.automated ? ` ${t('ui.spellPopover.metamagicManual')}` : ''}
                    </option>
                  );
                })}
            </select>
          </div>
        )}

        {metamagicKey === TRANSMUTED_SPELL_KEY && (
          <div className="sp-row">
            <span className="sp-label">{t('ui.spellPopover.damageType')}</span>
            <select
              className="sp-select"
              value={transmuteType}
              onChange={(e) => setTransmuteType(e.target.value)}
            >
              {TRANSMUTABLE_DAMAGE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {damageLabel(type)}
                </option>
              ))}
            </select>
          </div>
        )}

        {metamagicKey === CAREFUL_SPELL_KEY && carefulCandidates.length > 0 && (
          <div className="sp-row">
            <span className="sp-label">{t('ui.spellPopover.carefulSpell')}</span>
            <div className="sp-metamagic-list">
              {carefulCandidates.map((token) => {
                const checked = carefulIds.includes(token.id);
                return (
                  <label className="adv-check" key={token.id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!checked && carefulIds.length >= carefulLimit}
                      onChange={(e) =>
                        setCarefulIds((ids) =>
                          e.target.checked ? [...ids, token.id] : ids.filter((id) => id !== token.id)
                        )
                      }
                    />
                    {token.name}
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {metamagicKey === HEIGHTENED_SPELL_KEY && (
          <div className="sp-note">{t('ui.spellPopover.heightenedHint')}</div>
        )}
        {twinnedMulti && <div className="sp-note">{t('ui.spellPopover.twinnedHint')}</div>}

        {(needForm || needBeast) && (
          <div className="sp-row">
            <span className="sp-label">
              {needForm ? t('ui.spellPopover.summonForm') : t('ui.spellPopover.beastForm')}
            </span>
            <select className="sp-select" value={form} onChange={(e) => setForm(e.target.value)}>
              <option value="">{t('ui.spellPopover.summonFormPick')}</option>
              {(forms ?? []).map((f) => (
                <option key={f.key} value={f.key}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {needBeast && (
          <label className="adv-check">
            <input type="checkbox" checked={showCr0} onChange={(e) => setShowCr0(e.target.checked)} />
            {t('ui.shape.showCr0')}
          </label>
        )}

        {info.damageText && <div className="sp-damage">{info.damageText}</div>}

        {!spellAutomated(spell) && !spellByDesign(spell) && (
          <div className="sp-note">{t('ui.spellPopover.manualNote')}</div>
        )}

        {info.attacky && spell.spellAttack && (
          <div className="sp-row">
            <div className="sp-adv">
              <label className="adv-check">
                <input
                  type="checkbox"
                  checked={adv}
                  onChange={(e) => {
                    setAdv(e.target.checked);
                    if (e.target.checked) setDis(false);
                  }}
                />
                Adv
              </label>
              <label className="adv-check">
                <input
                  type="checkbox"
                  checked={dis}
                  onChange={(e) => {
                    setDis(e.target.checked);
                    if (e.target.checked) setAdv(false);
                  }}
                />
                Dis
              </label>
            </div>
          </div>
        )}

        <div className="sp-actions">
          <button className="sp-cancel" onClick={onClose}>
            {t('ui.common.cancel')}
          </button>
          <button
            className="sp-cast"
            disabled={(!abilityAction && !itemAction && !info.canCast) || ((needForm || needBeast) && !form)}
            onClick={submit}
          >
            {info.area
              ? t('ui.spellPopover.chooseArea')
              : info.multi
                ? t('ui.spellPopover.chooseTargets')
                : info.autoTargets
                  ? t('ui.common.apply')
                  : summonDef
                    ? t('ui.spellPopover.choosePoint')
                    : info.self
                      ? t('ui.common.apply')
                      : t('ui.spellPopover.chooseTarget')}
          </button>
        </div>
      </div>
    </>
  );
}
