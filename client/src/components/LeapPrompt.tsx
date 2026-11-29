import type { PromptOffer } from 'shared';
import { t } from '../i18n';
import PromptFrame from './PromptFrame';

/** Окно отскока заклинания (Chromatic Orb): выбор следующей цели. */
export default function LeapPrompt({
  offer,
  onRespond,
}: {
  offer: Extract<PromptOffer, { kind: 'leap' }>;
  onRespond: (targetId: string | null) => void;
}) {
  const miss = offer.reason === 'miss';
  return (
    <PromptFrame
      title={t(miss ? 'ui.leap.titleMiss' : 'ui.leap.title')}
      token={offer.spellName}
      source={offer.casterName}
      expiresAt={offer.expiresAt}
      timerLabel={(seconds) => t('ui.leap.timer', { seconds })}
      ariaLabel={t(miss ? 'ui.leap.titleMiss' : 'ui.leap.title')}
      className="leap-prompt"
      testId="leap-prompt"
      footer={miss ? undefined : <div className="rp-leaps">{t('ui.leap.leapsLeft', { n: offer.leapsLeft })}</div>}
    >
      <div className="rp-hint">{t(miss ? 'ui.leap.hintMiss' : 'ui.leap.hint')}</div>
      {offer.candidates.map((candidate) => (
        <button key={candidate.id} className="rp-option leap-target" onClick={() => onRespond(candidate.id)}>
          <span className="rp-name">{candidate.name}</span>
        </button>
      ))}
      <button className="rp-option rp-ignore" onClick={() => onRespond(null)}>
        <span className="rp-name">{t(miss ? 'ui.leap.ignoreMiss' : 'ui.leap.ignore')}</span>
      </button>
    </PromptFrame>
  );
}
