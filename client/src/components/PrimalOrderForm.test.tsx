import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CharacterSheet } from 'shared/domain';
import { PRIMAL_ORDER_KEY } from 'shared/rules';
import { defaultSheet } from '../lib/sheet';
import PrimalOrderForm from './PrimalOrderForm';

const sheet = (over: Partial<CharacterSheet> = {}): CharacterSheet => ({ ...defaultSheet(), ...over });

describe('PrimalOrderForm', () => {
  it('не показывается без друида', () => {
    const { container } = render(
      <PrimalOrderForm sheet={sheet({ classes: [{ className: 'wizard', level: 3 }] })} onChange={() => void 0} />
    );
    expect(container.innerHTML).toBe('');
  });

  it('друид выбирает Мага или Хранителя и сохраняет остальные выборы', () => {
    const onChange = vi.fn();
    render(
      <PrimalOrderForm
        sheet={sheet({
          classes: [{ className: 'druid', level: 1 }],
          choices: [{ kind: 'feat', key: 'XPHB:alert' }],
        })}
        onChange={onChange}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Маг/ }));
    expect(onChange).toHaveBeenCalledWith([
      { kind: 'feat', key: 'XPHB:alert' },
      { kind: 'featureOption', key: PRIMAL_ORDER_KEY, list: 'magician' },
    ]);
  });

  it('смена выбора заменяет орден, не дублируя его', () => {
    const onChange = vi.fn();
    render(
      <PrimalOrderForm
        sheet={sheet({
          classes: [{ className: 'druid', level: 1 }],
          choices: [{ kind: 'featureOption', key: PRIMAL_ORDER_KEY, list: 'magician' }],
        })}
        onChange={onChange}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Хранитель/ }));
    expect(onChange).toHaveBeenCalledWith([{ kind: 'featureOption', key: PRIMAL_ORDER_KEY, list: 'warden' }]);
  });
});
