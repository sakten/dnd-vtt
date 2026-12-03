import { useEffect, useState } from 'react';
import type { PromptOffer } from 'shared/domain';
import { t } from '../i18n';
import PromptFrame from './PromptFrame';

/** Empowered Spell: выбор кубов урона для переброса до применения. */
export default function DamageRerollPrompt({
  offer,
  onRespond,
}: {
  offer: Extract<PromptOffer, { kind: 'damageReroll' }>;
  onRespond: (dice: { term: number; index: number }[] | null) => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setPicked(new Set());
  }, [offer]);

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
    <PromptFrame
      title={t('ui.empowered.title')}
      token={offer.spellName}
      source={offer.casterName}
      expiresAt={offer.expiresAt}
      timerLabel={(seconds) => t('ui.empowered.timer', { seconds })}
      ariaLabel={t('ui.empowered.title')}
      className="empowered-prompt"
      testId="empowered-prompt"
    >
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
    </PromptFrame>
  );
}
