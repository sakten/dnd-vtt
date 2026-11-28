import { useEffect, useState } from 'react';
import type { PromptOffer } from 'shared';
import { t } from '../i18n';

/** Окно отскока заклинания (Chromatic Orb): выбор следующей цели. */
export default function LeapPrompt({
  offer,
  onRespond,
}: {
  offer: Extract<PromptOffer, { kind: 'leap' }>;
  onRespond: (targetId: string | null) => void;
}) {
  const [, tick] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 500);
    return () => window.clearInterval(timer);
  }, []);

  const left = Math.max(0, Math.ceil((offer.expiresAt - Date.now()) / 1000));

  return (
    <>
      <div className="reaction-backdrop" />
      <div className="reaction-prompt leap-prompt" role="dialog" aria-label={t('ui.leap.title')} data-testid="leap-prompt">
        <div className="rp-head">
          <span className="rp-title">{t('ui.leap.title')}</span>
          <span className="rp-token">{offer.spellName}</span>
          <span className="rp-source">{offer.casterName}</span>
          <span className="rp-timer">{t('ui.leap.timer', { seconds: left })}</span>
        </div>
        <div className="rp-options">
          <div className="rp-hint">{t('ui.leap.hint')}</div>
          {offer.candidates.map((candidate) => (
            <button
              key={candidate.id}
              className="rp-option leap-target"
              onClick={() => onRespond(candidate.id)}
            >
              <span className="rp-name">{candidate.name}</span>
            </button>
          ))}
          <button className="rp-option rp-ignore" onClick={() => onRespond(null)}>
            <span className="rp-name">{t('ui.leap.ignore')}</span>
          </button>
        </div>
        <div className="rp-leaps">{t('ui.leap.leapsLeft', { n: offer.leapsLeft })}</div>
      </div>
    </>
  );
}
