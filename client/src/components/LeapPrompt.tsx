import { useEffect } from 'react';
import type { PromptOffer } from 'shared/domain';
import { t } from '../i18n';
import { usePromptTimer } from './PromptFrame';

/**
 * Отскок заклинания: цель выбирается кликом по подсвеченному токену на карте.
 * Окно немодальное — карта остаётся доступной, есть таймер и отказ.
 */
export default function LeapPrompt({
  offer,
  onRespond,
}: {
  offer: Extract<PromptOffer, { kind: 'leap' }>;
  onRespond: (targetId: string | null) => void;
}) {
  const miss = offer.reason === 'miss';
  const seconds = usePromptTimer(offer.expiresAt);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onRespond(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onRespond]);

  return (
    <div
      className="leap-target-prompt"
      role="dialog"
      aria-label={t(miss ? 'ui.leap.titleMiss' : 'ui.leap.title')}
      data-testid="leap-target-prompt"
    >
      <div className="ltp-head">
        <span className="rp-title">{t(miss ? 'ui.leap.titleMiss' : 'ui.leap.title')}</span>
        <span className="rp-token">{offer.spellName}</span>
        <span className="rp-source">{offer.casterName}</span>
        <span className="rp-timer">{t('ui.leap.timer', { seconds })}</span>
      </div>
      <div className="ltp-body">
        <div className="ltp-hint">{t(miss ? 'ui.leap.hintMiss' : 'ui.leap.hint')}</div>
        <div className="ltp-hint">{t('ui.leap.mapHint')}</div>
        {!miss && <div className="rp-leaps">{t('ui.leap.leapsLeft', { n: offer.leapsLeft })}</div>}
      </div>
      <button className="ltp-ignore" onClick={() => onRespond(null)}>
        {t(miss ? 'ui.leap.ignoreMiss' : 'ui.leap.ignore')}
      </button>
    </div>
  );
}
