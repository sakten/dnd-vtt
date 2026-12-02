import { useEffect, useState, type ReactNode } from 'react';

/** Секунды до истечения окна; обновление раз в 500 мс. */
export function usePromptTimer(expiresAt: number): number {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 500);
    return () => window.clearInterval(timer);
  }, []);
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
}

interface Props {
  title: string;
  token?: string;
  source?: string;
  expiresAt: number;
  timerLabel: (seconds: number) => string;
  ariaLabel: string;
  className?: string;
  testId?: string;
  /** Доп. действие в шапке (например, «пропустить» у DM). */
  headerExtra?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

/** Общий каркас окон выбора: backdrop, шапка, таймер и список вариантов. */
export default function PromptFrame({
  title,
  token,
  source,
  expiresAt,
  timerLabel,
  ariaLabel,
  className,
  testId,
  headerExtra,
  footer,
  children,
}: Props) {
  const seconds = usePromptTimer(expiresAt);
  return (
    <>
      <div className="reaction-backdrop" />
      <div
        className={`reaction-prompt${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-label={ariaLabel}
        data-testid={testId}
      >
        <div className="rp-head">
          <span className="rp-title">{title}</span>
          {token && <span className="rp-token">{token}</span>}
          {source && <span className="rp-source">{source}</span>}
          <span className="rp-timer">{timerLabel(seconds)}</span>
          {headerExtra}
        </div>
        <div className="rp-options">{children}</div>
        {footer}
      </div>
    </>
  );
}
