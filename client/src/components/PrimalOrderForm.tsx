import { type CharacterSheet, type FeatureChoice } from 'shared/domain';
import {
  PRIMAL_ORDER_KEY,
  PRIMAL_ORDER_OPTIONS,
  primalOrderAvailable,
  primalOrderOf,
  type PrimalOrder,
} from 'shared/rules';
import { t, type MessageKey } from '../i18n';

interface Props {
  sheet: CharacterSheet;
  onChange: (choices: FeatureChoice[]) => void;
}

const OPTION_LABEL: Record<PrimalOrder, MessageKey> = {
  magician: 'ui.primalOrder.magician',
  warden: 'ui.primalOrder.warden',
};

const OPTION_HINT: Record<PrimalOrder, MessageKey> = {
  magician: 'ui.primalOrder.magicianHint',
  warden: 'ui.primalOrder.wardenHint',
};

/** Природный орден друида (XPHB): выбор Маг или Хранитель на 1 уровне. */
export default function PrimalOrderForm({ sheet, onChange }: Props) {
  if (!primalOrderAvailable(sheet.classes)) return null;
  const chosen = primalOrderOf(sheet.choices);

  const pick = (order: PrimalOrder) => {
    const others = (sheet.choices ?? []).filter(
      (c) => !(c.kind === 'featureOption' && c.key === PRIMAL_ORDER_KEY)
    );
    onChange([...others, { kind: 'featureOption', key: PRIMAL_ORDER_KEY, list: order }]);
  };

  return (
    <div className="inv-form">
      <div className="sheet-section-title">{t('ui.primalOrder.title')}</div>
      <div className="spells-note">{t('ui.primalOrder.hint')}</div>
      {PRIMAL_ORDER_OPTIONS.map((order) => (
        <button
          key={order}
          type="button"
          className={`inv-row${chosen === order ? ' on' : ''}`}
          onClick={() => pick(order)}
        >
          <span className="inv-row-head">
            <span className="inv-name">{t(OPTION_LABEL[order])}</span>
            {chosen === order && <span className="inv-meta">{t('ui.primalOrder.chosen')}</span>}
          </span>
          <span className="inv-row-desc">{t(OPTION_HINT[order])}</span>
        </button>
      ))}
      {!chosen && <div className="spells-note">{t('ui.primalOrder.empty')}</div>}
    </div>
  );
}
