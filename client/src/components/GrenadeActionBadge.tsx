/** Маленькая иконка гранаты в правом верхнем углу кнопки действия расходника. */
export default function GrenadeActionBadge() {
  return (
    <span className="ap-grenade-badge" aria-hidden="true">
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M6.5 2.1h3M8 2.1v2.2" stroke="#ffd9a8" strokeWidth="1.15" strokeLinecap="round" />
        <path d="M8 4.3c.6 1.3 1.9 1.1 2.6.5" stroke="#ffd9a8" strokeWidth="1.05" strokeLinecap="round" />
        <circle cx="7.9" cy="9.3" r="4.3" fill="#5f6d80" stroke="#e3edf8" strokeWidth="1.1" />
        <path d="M5.4 7.5c1.1 1 3.8 1 5 0M5.4 11.1c1.1-1 3.8-1 5 0" stroke="#1c2531" strokeWidth="1" />
        <path d="M7.9 5.2v8.2M4.9 9.3h6" stroke="#1c2531" strokeWidth="0.9" opacity="0.8" />
        <circle cx="11.8" cy="4.8" r="1.4" fill="#ffb347" />
      </svg>
    </span>
  );
}
