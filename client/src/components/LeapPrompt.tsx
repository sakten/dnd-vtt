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
  const reason = offer.reason ?? 'leap';
  const miss = reason === 'miss';
  const redirect = reason === 'redirect';
  const title = t(
    redirect ? 'ui.leap.titleRedirect' : miss ? 'ui.leap.titleMiss' : 'ui.leap.title'
  );
  const hint = t(
    redirect ? 'ui.leap.hintRedirect' : miss ? 'ui.leap.hintMiss' : 'ui.leap.hint'
  );
  const ignore = t(
    redirect ? 'ui.leap.ignoreRedirect' : miss ? 'ui.leap.ignoreMiss' : 'ui.leap.ignore'
  );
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
      aria-label={title}
      data-testid="leap-target-prompt"
    >
      <div className="ltp-head">
        <span className="rp-title">{title}</span>
        <span className="rp-token">{offer.spellName}</span>
        <span className="rp-source">{offer.casterName}</span>
        <span className="rp-timer">{t('ui.leap.timer', { seconds })}</span>
      </div>
      <div className="ltp-body">
        <div className="ltp-hint">{hint}</div>
        <div className="ltp-hint">{t('ui.leap.mapHint')}</div>
        {!miss && !redirect && <div className="rp-leaps">{t('ui.leap.leapsLeft', { n: offer.leapsLeft })}</div>}
      </div>
      <button className="ltp-ignore" onClick={() => onRespond(null)}>
        {ignore}
      </button>
    </div>
  );
}
