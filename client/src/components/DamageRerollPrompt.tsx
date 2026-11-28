import { useEffect, useState } from 'react';
import type { PromptOffer } from 'shared';
import { t } from '../i18n';

/** Empowered Spell: выбор кубов урона для переброса до применения. */
export default function DamageRerollPrompt({
  offer,
  onRespond,
}: {
  offer: Extract<PromptOffer, { kind: 'damageReroll' }>;
  onRespond: (dice: { term: number; index: number }[] | null) => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [, tick] = useState(0);

  useEffect(() => {
    setPicked(new Set());
  }, [offer]);

  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 500);
    return () => window.clearInterval(timer);
  }, []);

  const left = Math.max(0, Math.ceil((offer.expiresAt - Date.now()) / 1000));
  const keyOf = (term: number, index: number) => `${term}:${index}`;
  const toggle = (term: number, index: number) => {
    const key = keyOf(term, index);
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else if (next.size < offer.maxDice) next.add(key);
      return next;
    });
  };
  const selected = offer.dice.filter((die) => picked.has(keyOf(die.term, die.index)));
  const enough = offer.points >= offer.cost;

  return (
    <>
      <div className="reaction-backdrop" />
      <div
        className="reaction-prompt empowered-prompt"
        role="dialog"
        aria-label={t('ui.empowered.title')}
        data-testid="empowered-prompt"
      >
        <div className="rp-head">
          <span className="rp-title">{t('ui.empowered.title')}</span>
          <span className="rp-token">{offer.spellName}</span>
          <span className="rp-source">{offer.casterName}</span>
          <span className="rp-timer">{t('ui.empowered.timer', { seconds: left })}</span>
        </div>
        <div className="rp-options">
          <div className="rp-hint">{t('ui.empowered.hint', { max: offer.maxDice })}</div>
          <div className="empowered-dice">
            {offer.dice.map((die) => {
              const key = keyOf(die.term, die.index);
              return (
                <button
                  key={key}
                  type="button"
                  className={`empowered-die${picked.has(key) ? ' picked' : ''}`}
                  aria-pressed={picked.has(key)}
                  onClick={() => toggle(die.term, die.index)}
                >
                  <span className="empowered-die-value">{die.value}</span>
                  <span className="empowered-die-sides">d{die.sides}</span>
                </button>
              );
            })}
          </div>
          <div className="rp-leaps">{t('ui.empowered.selected', { n: picked.size, max: offer.maxDice })}</div>
          <button
            className="rp-option empowered-reroll"
            disabled={!selected.length || !enough}
            onClick={() => onRespond(selected.map((die) => ({ term: die.term, index: die.index })))}
          >
            <span className="rp-name">
              {t('ui.empowered.reroll')} · {t('ui.metamagic.cost', { n: offer.cost })}
            </span>
          </button>
          {!enough && <div className="rp-hint">{t('ui.empowered.noPoints')}</div>}
          <button className="rp-option rp-ignore" onClick={() => onRespond(null)}>
            <span className="rp-name">{t('ui.empowered.keep')}</span>
          </button>
        </div>
      </div>
    </>
  );
}
