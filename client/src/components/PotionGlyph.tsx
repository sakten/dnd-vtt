/** Иконка зелья (общая для зелий без отдельного арта: сопротивления и т.п.). */
export default function PotionGlyph({
  className,
  color = '#ff5c6c',
}: {
  className?: string;
  color?: string;
}) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M9 3h6" stroke="#d6dbe6" strokeWidth="1.6" strokeLinecap="round" />
      <path
        d="M10 3v3.2L5.8 14a4.6 4.6 0 0 0 4.1 6.6h4.2a4.6 4.6 0 0 0 4.1-6.6L14 6.2V3"
        stroke="#cfd6e6"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M7.7 14.8c2.2-.8 4.4-.8 8.6 0l1.1 2a3.4 3.4 0 0 1-3.1 4.8h-4.6a3.4 3.4 0 0 1-3.1-4.8z"
        fill={color}
        opacity="0.9"
      />
      <path d="M8.2 11.8c1.6-.5 3.2-.5 4.8-.1" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}
