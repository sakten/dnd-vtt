export type ConstructorIconName =
  | 'book'
  | 'sword'
  | 'sparkles'
  | 'impact'
  | 'bolt'
  | 'shield'
  | 'flask'
  | 'gem'
  | 'close'
  | 'trash'
  | 'plus'
  | 'check'
  | 'heart'
  | 'eye'
  | 'sun';

/** Иконки конструктора предметов (инлайн-SVG, наследуют цвет). */
export default function ConstructorIcon({ name, size = 18 }: { name: ConstructorIconName; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
    case 'book':
      return (
        <svg {...common}>
          <path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H20v15.5H7.5A2.5 2.5 0 0 0 5 20z" />
          <path d="M5 20a2.5 2.5 0 0 0 2.5 2H20v-4.5" />
          <path d="M9 6.5h7M9 10h5" />
        </svg>
      );
    case 'sword':
      return (
        <svg {...common}>
          <path d="M19.5 3.5 20 8l-9.8 9.8-3-3L17 5z" />
          <path d="m6.2 13.8 4 4" />
          <path d="m4.5 19.5 2-2" />
          <path d="M14.5 4.5 19.5 9.5" />
        </svg>
      );
    case 'sparkles':
      return (
        <svg {...common}>
          <path d="m11 3.5 1.7 4.8L17.5 10l-4.8 1.7L11 16.5l-1.7-4.8L4.5 10l4.8-1.7z" />
          <path d="m18.5 15 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" />
        </svg>
      );
    case 'impact':
      return (
        <svg {...common}>
          <path d="m12 2.5 2.1 6.4 6.4 2.1-6.4 2.1L12 19.5l-2.1-6.4L3.5 11l6.4-2.1z" />
          <path d="M18.5 17.5 21 20M5.5 17.5 3 20M12 19.5V22" />
        </svg>
      );
    case 'bolt':
      return (
        <svg {...common}>
          <path d="M13 2.5 4.5 13.5H11L10 21.5l8.5-11H12z" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...common}>
          <path d="M12 2.8 4.5 5.8v5.6c0 4.3 3 7.5 7.5 9.4 4.5-1.9 7.5-5.1 7.5-9.4V5.8z" />
          <path d="m8.8 11.8 2.2 2.2 4.3-4.6" />
        </svg>
      );
    case 'flask':
      return (
        <svg {...common}>
          <path d="M9 2.8h6" />
          <path d="M10 2.8v4.1l-4.5 8.3A3.2 3.2 0 0 0 8.3 20h7.4a3.2 3.2 0 0 0 2.8-4.8L14 6.9V2.8" />
          <path d="M7.8 14.8h8.4" />
        </svg>
      );
    case 'gem':
      return (
        <svg {...common}>
          <path d="m6 3-3 6 9 12 9-12-3-6z" />
          <path d="M3 9h18" />
          <path d="m9 3 3 18 3-18" />
        </svg>
      );
    case 'close':
      return (
        <svg {...common}>
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      );
    case 'trash':
      return (
        <svg {...common}>
          <path d="M4 6.8h16" />
          <path d="M9 6.8V4h6v2.8" />
          <path d="m6.5 6.8 1 13.2h9l1-13.2" />
          <path d="M10 10.5v5.5M14 10.5v5.5" />
        </svg>
      );
    case 'plus':
      return (
        <svg {...common}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case 'check':
      return (
        <svg {...common}>
          <path d="m5 12.6 4.5 4.4L19 7" />
        </svg>
      );
    case 'heart':
      return (
        <svg {...common}>
          <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
        </svg>
      );
    case 'eye':
      return (
        <svg {...common}>
          <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
          <circle cx="12" cy="12" r="2.5" />
        </svg>
      );
    case 'sun':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2.4M12 19.6V22M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M2 12h2.4M19.6 12H22M4.9 19.1l1.7-1.7M17.4 6.6l1.7-1.7" />
        </svg>
      );
  }
}
