import type { PromptOffer } from 'shared/domain';
import { t } from '../i18n';
import PromptFrame from './PromptFrame';

/** Seeking Spell: решение после промаха заклинательной атакой — переброс d20 за 1 ОЧ. */
export default function SeekingRerollPrompt({
  offer,
  onRespond,
}: {
  offer: Extract<PromptOffer, { kind: 'seekingReroll' }>;
  onRespond: (use: boolean) => void;
}) {
  const enough = offer.points >= offer.cost;

  return (
    <PromptFrame
      title={t('ui.seeking.title')}
      token={offer.spellName}
      source={offer.casterName}
      expiresAt={offer.expiresAt}
      timerLabel={(seconds) => t('ui.seeking.timer', { seconds })}
      ariaLabel={t('ui.seeking.title')}
      className="empowered-prompt"
      testId="seeking-prompt"
    >
      <div className="rp-hint">
        {t('ui.seeking.hint', { target: offer.targetName, total: offer.attackTotal, ac: offer.targetAc })}
      </div>
      <button className="rp-option" disabled={!enough} onClick={() => onRespond(true)}>
        <span className="rp-name">
          {t('ui.seeking.reroll')} · {t('ui.metamagic.cost', { n: offer.cost })}
        </span>
      </button>
      {!enough && <div className="rp-hint">{t('ui.seeking.noPoints')}</div>}
      <button className="rp-option rp-ignore" onClick={() => onRespond(false)}>
        <span className="rp-name">{t('ui.seeking.keep')}</span>
      </button>
    </PromptFrame>
  );
}
