/** Маленькая иконка зелья («Колба») в правом верхнем углу кнопки действия расходника. */
export default function ConsumableActionBadge() {
  return (
    <span className="ap-consumable-badge" aria-hidden="true">
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M6.1 2.1h3.8M6.8 2.1v3L3.9 10.9a1.5 1.5 0 0 0 1.3 2.3h5.6a1.5 1.5 0 0 0 1.3-2.3L9.2 5.1v-3"
          stroke="#dce6f5"
          strokeWidth="1.15"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M5.2 10h5.6l1 1.8a.9.9 0 0 1-.8 1.3H5a.9.9 0 0 1-.8-1.3z" fill="#59e3ff" />
      </svg>
    </span>
  );
}
