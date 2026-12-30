import type { ReactionOption } from 'shared/domain';
import { findItemDef } from 'shared/rules';
import { useGameStore } from '../store/useGameStore';
import { t, type MessageKey } from '../i18n';
import { reactionLabel } from '../i18n/domain';
import { itemDisplayName } from '../i18n/items';
import { useIsDm } from '../lib/control';
import { useSpellByKey } from '../lib/useSpells';
import { spellDisplayName } from '../i18n/names';
import ActionIcon from './ActionIcon';
import FeatureIcon, { hasFeatureIcon } from './featureIcons';
import PromptFrame from './PromptFrame';
import SpellIcon from './SpellIcon';

const TRIGGER_RU: Partial<Record<string, MessageKey>> = {
  saveFail: 'ui.reaction.trigger.saveFail',
  save: 'ui.reaction.trigger.save',
  attackRoll: 'ui.reaction.trigger.attackRoll',
  attackHit: 'ui.reaction.trigger.attackHit',
  damage: 'ui.reaction.trigger.damage',
  leaveReach: 'ui.reaction.trigger.leaveReach',
  spellCast: 'ui.reaction.trigger.spellCast',
  enemyDied: 'ui.reaction.trigger.enemyDied',
};

/**
 * Окно реакции: очередь сервера спрашивает по одному реактору. Видно всем,
 * но варианты и кнопки — только у реактора и DM; остальные наблюдают.
 */
export default function ReactionPrompt() {
  const offer = useGameStore((s) => s.reactionOffer);
  const respond = useGameStore((s) => s.respondReaction);
  const forceSkip = useGameStore((s) => s.forceSkipReaction);
  const isDm = useIsDm();
  const byKey = useSpellByKey();

  if (!offer) return null;

  const trigger = t(TRIGGER_RU[offer.trigger] ?? 'ui.reaction.triggerFallback');
  const optionLabel = (option: ReactionOption) => {
    const spell = option.spellKey ? byKey.get(option.spellKey) : undefined;
    const itemDef = option.itemKey ? findItemDef(option.itemKey) : undefined;
    return spell
      ? spellDisplayName(spell)
      : itemDef
        ? `${itemDisplayName(itemDef)}${option.chargesLeft !== undefined ? ` (${option.chargesLeft})` : ''}`
        : reactionLabel(option.id, option.name);
  };
  const chosen = offer.chosen ?? [];

  return (
    <PromptFrame
      title={t('ui.reaction.title')}
      token={offer.tokenName}
      source={offer.sourceName ? `${offer.sourceName}: ${trigger}` : undefined}
      expiresAt={offer.expiresAt}
      timerLabel={(seconds) => t('ui.reaction.timer', { seconds })}
      ariaLabel={t('ui.reaction.dialogLabel')}
      className={offer.active ? undefined : 'rp-spectator'}
      headerExtra={
        isDm && offer.active ? (
          <button className="rp-force-link" onClick={() => forceSkip(offer.id)}>
            {t('ui.reaction.skip')}
          </button>
        ) : undefined
      }
    >
      {chosen.length > 0 && (
        <div className="rp-chosen" data-testid="reaction-chosen">
          {t('ui.reaction.chosen', { names: chosen.map(optionLabel).join(', ') })}
        </div>
      )}
      {offer.active ? (
        <>
          {offer.options.map((option) => {
            const spell = option.spellKey ? byKey.get(option.spellKey) : undefined;
            // Смайт: один пункт на заклинание, круги — рядом (`levels`), клик по кругу кастует им.
            const levels = option.levels ?? [];
            const label = optionLabel(option);
            return (
              <div key={option.id} className="rp-option-row">
                <button className="rp-option" onClick={() => respond(offer.id, option.id)}>
                  {option.iconKey ? (
                    hasFeatureIcon(option.iconKey) ? (
                      <FeatureIcon id={option.iconKey} className="rp-icon" />
                    ) : (
                      <ActionIcon id={option.iconKey} className="rp-icon" />
                    )
                  ) : spell ? (
                    <SpellIcon spell={spell} className="rp-icon" />
                  ) : (
                    <ActionIcon id="sword" className="rp-icon" />
                  )}
                  <span className="rp-name">{label}</span>
                </button>
                {levels.length > 1 && option.spellKey && (
                  <div className="rp-levels">
                    {levels.map((level) => (
                      <button
                        key={level}
                        className="rp-level"
                        title={t('ui.reaction.levelShort', { level })}
                        onClick={() => respond(offer.id, `smite:${option.spellKey}@${level}`)}
                      >
                        {level}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <button className="rp-option rp-ignore" onClick={() => respond(offer.id, null)}>
            <span className="rp-name">{t('ui.reaction.ignore')}</span>
          </button>
        </>
      ) : (
        <div className="rp-waiting">{t('ui.reaction.waiting', { name: offer.tokenName })}</div>
      )}
    </PromptFrame>
  );
}
