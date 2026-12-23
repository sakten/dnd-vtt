import { useMemo, useState } from 'react';
import { type AbilityKey, type AttackEntry } from 'shared/domain';
import {
  combineRollMode,
  loadoutOf,
  weaponContextOf,
  withRollParts,
} from 'shared/rules';
import { ABILITIES, SKILLS, attackIsActive } from 'shared';
import { useGameStore } from '../store/useGameStore';
import { activeMapOf, characterTokenOf } from '../store/selectors';
import { canControlWith } from '../lib/control';
import { advantagedExpression } from '../lib/rollMode';
import { checkEffectParts, checkExpression, defaultSheet, saveEffectParts, saveExpression } from '../lib/sheet';
import { t } from '../i18n';
import { abilityName, skillName } from '../i18n/domain';

type MenuLevel = 'root' | 'source' | 'attack' | 'save' | 'check' | `ability:${AbilityKey}`;

interface AttackSource {
  key: string;
  label: string;
  tokenId?: string;
  attacks: AttackEntry[];
}

export default function RollMenu() {
  const stored = useGameStore((s) => s.sheet);
  const scene = useGameStore((s) => s.scene);
  const viewMapId = useGameStore((s) => s.viewMapId);
  const currentCharacterId = useGameStore((s) => s.currentCharacterId);
  const role = useGameStore((s) => s.role);
  const lang = useGameStore((s) => s.lang);
  const library = useGameStore((s) => s.library);
  const rollDice = useGameStore((s) => s.rollDice);
  const startTargeting = useGameStore((s) => s.startTargeting);
  const rollDeathSave = useGameStore((s) => s.rollDeathSave);
  const resources = useGameStore((s) => s.resources);
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<MenuLevel>('root');
  const rollMode = useGameStore((s) => s.rollMode);
  const setRollMode = useGameStore((s) => s.setRollMode);
  const [sourceKey, setSourceKey] = useState<string | null>(null);

  const sheet = stored ?? defaultSheet();

  const sources = useMemo(() => {
    const out: AttackSource[] = [];
    const state = useGameStore.getState();
    const map = activeMapOf(state);
    if (sheet.attacks.filter(attackIsActive).length > 0) {
      const charToken = characterTokenOf(map, currentCharacterId);
      const attacks = loadoutOf({
        attacks: sheet.attacks,
        hands: sheet.hands,
        inventory: sheet.inventory,
        customItems: state.customItems,
        effects: charToken?.effects,
        ...weaponContextOf(sheet),
      }).attacks;
      out.push({ key: 'sheet', label: t('ui.roll.myCharacter'), tokenId: charToken?.id, attacks });
    }
    for (const token of map?.tokens ?? []) {
      if (token.libraryItemId === currentCharacterId) continue;
      if (!canControlWith(state, token)) continue;
      const attacks = loadoutOf({
        attacks: token.attacks,
        effects: token.effects,
        customItems: state.customItems,
      }).attacks;
      if (attacks.filter(attackIsActive).length === 0) continue;
      out.push({ key: token.id, label: token.name || t('ui.roll.token'), tokenId: token.id, attacks });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- состояние берём через getState()
  }, [sheet, scene, viewMapId, currentCharacterId, role, library, lang]);

  const activeWithIndex = (attacks: AttackEntry[]) =>
    attacks.map((attack, index) => ({ attack, index })).filter((x) => attackIsActive(x.attack));

  const close = () => {
    setOpen(false);
    setLevel('root');
    setSourceKey(null);
  };

  /** Спасбросок с модификаторами эффектов персонажа (предметы, Bless и подобные). */
  const doSave = (ability: AbilityKey) => {
    const state = useGameStore.getState();
    const token = characterTokenOf(activeMapOf(state), currentCharacterId);
    const parts = saveEffectParts(token, sheet, ability);
    const mode = combineRollMode(parts, rollMode);
    rollDice(
      advantagedExpression(withRollParts(saveExpression(sheet, ability), parts), mode === 'a', mode === 'd'),
      undefined,
      { rollKind: 'save', subject: abilityName(ability) }
    );
    setRollMode(null);
    close();
  };

  /** Проверка с модификаторами эффектов персонажа (Enhance Ability и подобные). */
  const doCheck = (base: string, subject: string, ctx: { ability?: AbilityKey; skill?: string }) => {
    const state = useGameStore.getState();
    const token = characterTokenOf(activeMapOf(state), currentCharacterId);
    const parts = checkEffectParts(token, sheet, ctx);
    const mode = combineRollMode(parts, rollMode);
    rollDice(advantagedExpression(withRollParts(base, parts), mode === 'a', mode === 'd'), undefined, {
      rollKind: 'check',
      subject,
    });
    setRollMode(null);
    close();
  };

  const doWeapon = (source: AttackSource, index: number) => {
    const entry = source.attacks[index];
    const label = entry?.name.trim() || t('ui.roll.weapon', { n: index + 1 });
    startTargeting({
      kind: 'rollAttack',
      tokenId: source.tokenId,
      attackIndex: index,
      advantage: rollMode ?? undefined,
      label: t('ui.roll.attackLabel', { name: label }),
    });
    setRollMode(null);
    close();
  };

  const pickSource = (source: AttackSource) => {
    const active = activeWithIndex(source.attacks);
    if (active.length === 0) return;
    if (active.length === 1) {
      doWeapon(source, active[0]!.index);
      return;
    }
    setSourceKey(source.key);
    setLevel('attack');
  };

  const chooseAttack = () => {
    const list = sources.filter((s) => activeWithIndex(s.attacks).length > 0);
    if (list.length === 0) return;
    if (list.length === 1) pickSource(list[0]!);
    else setLevel('source');
  };

  const currentSource = sources.find((s) => s.key === sourceKey) ?? null;

  const back = (to: MenuLevel) => (e: React.MouseEvent) => {
    e.stopPropagation();
    setLevel(to);
  };

  return (
    <div className="roll-menu-wrap">
      <div className="roll-adv">
        <label className="adv-check" data-testid="adv-check" title={t('ui.roll.advTitle')}>
          <input
            type="checkbox"
            checked={rollMode === 'a'}
            onChange={(e) => setRollMode(e.target.checked ? 'a' : null)}
          />
          Adv
        </label>
        <label className="adv-check" data-testid="adv-check" title={t('ui.roll.disTitle')}>
          <input
            type="checkbox"
            checked={rollMode === 'd'}
            onChange={(e) => setRollMode(e.target.checked ? 'd' : null)}
          />
          Dis
        </label>
      </div>
      <button
        className="roll-button"
        data-testid="roll-button"
        title={t('ui.roll.title')}
        onClick={() => setOpen((v) => !v)}
      >
        ROLL
      </button>
      {open && (
        <>
          <div className="roll-menu-backdrop" onMouseDown={close} />
          <div className="roll-menu" data-testid="roll-menu">
            {level === 'root' && (
              <>
                <button className="roll-menu-item" data-testid="roll-menu-item" onClick={chooseAttack}>
                  Attack
                </button>
                <button className="roll-menu-item" data-testid="roll-menu-item" onClick={() => setLevel('save')}>
                  Save
                </button>
                <button className="roll-menu-item" data-testid="roll-menu-item" onClick={() => setLevel('check')}>
                  Check
                </button>
              </>
            )}
            {level === 'source' && (
              <>
                <button className="roll-menu-item back" onClick={back('root')}>
                  {t('ui.roll.back')}
                </button>
                {sources
                  .filter((s) => activeWithIndex(s.attacks).length > 0)
                  .map((source) => (
                    <button className="roll-menu-item" data-testid="roll-menu-item" key={source.key} onClick={() => pickSource(source)}>
                      {source.label}
                    </button>
                  ))}
              </>
            )}
            {level === 'attack' && currentSource && (
              <>
                <button className="roll-menu-item back" onClick={back(sources.length > 1 ? 'source' : 'root')}>
                  {t('ui.roll.back')}
                </button>
                {activeWithIndex(currentSource.attacks).map(({ attack, index }) => (
                  <button
                    className="roll-menu-item" data-testid="roll-menu-item"
                    key={index}
                    onClick={() => doWeapon(currentSource, index)}
                  >
                    {attack.name.trim() || t('ui.roll.weapon', { n: index + 1 })}
                  </button>
                ))}
              </>
            )}
            {level === 'save' && (
              <>
                <button className="roll-menu-item back" onClick={back('root')}>
                  {t('ui.roll.back')}
                </button>
                {!resources?.hp.stable && (
                  <button
                    className="roll-menu-item" data-testid="roll-menu-item"
                    onClick={() => {
                      rollDeathSave(advantagedExpression('d20', rollMode === 'a', rollMode === 'd'));
                      setRollMode(null);
                      close();
                    }}
                  >
                    Death Save
                  </button>
                )}
                {ABILITIES.map((a) => (
                  <button
                    className="roll-menu-item" data-testid="roll-menu-item"
                    key={a.key}
                    onClick={() => doSave(a.key)}
                  >
                    {abilityName(a.key)}
                  </button>
                ))}
              </>
            )}
            {level === 'check' && (
              <>
                <button className="roll-menu-item back" onClick={back('root')}>
                  {t('ui.roll.back')}
                </button>
                {ABILITIES.map((a) => (
                  <button className="roll-menu-item" data-testid="roll-menu-item" key={a.key} onClick={() => setLevel(`ability:${a.key}`)}>
                    {abilityName(a.key)}
                  </button>
                ))}
              </>
            )}
            {level.startsWith('ability:') && (
              <>
                <button className="roll-menu-item back" onClick={back('check')}>
                  {t('ui.roll.back')}
                </button>
                {SKILLS.filter((s) => s.ability === (level.slice(8) as AbilityKey)).map((s) => (
                  <button
                    className="roll-menu-item" data-testid="roll-menu-item"
                    key={s.key}
                    onClick={() => doCheck(checkExpression(sheet, s.key), skillName(s.key), { ability: s.ability, skill: s.key })}
                  >
                    {skillName(s.key)}
                  </button>
                ))}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
