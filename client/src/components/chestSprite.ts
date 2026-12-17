/**
 * Процедурные SVG-спрайты сундуков для карты: 5 разных моделей в одной
 * «тёмной» текстуре (морёное дерево, чёрное железо, рубин), закрыт/открыт.
 * Один источник истины: игровой ChestView рисует их через Konva.Image, а lab
 * `?chest-lab` показывает те же data-URI. Спрайт 128×128 (интринсик 256).
 */

export type LockStyle = 'shield' | 'round' | 'square' | 'tall' | 'ornate';
export type CornerStyle = 'heavy' | 'curved' | 'plates' | 'small' | 'ornate';

export interface ChestVariantInfo {
  id: string;
  name: string;
  note: string;
  /** Пометка «новый» в лаборатории (добавленные после первого раунда). */
  isNew?: boolean;
}

interface BandSpec {
  centers: number[];
  width: number;
}

interface HorizontalBand {
  y: number;
  h: number;
}

interface ModelSpec extends ChestVariantInfo {
  halfW: number;
  closedTop: number;
  openTop: number;
  seams: number[];
  lidClosed: string;
  lidOpenOuter: string;
  lidOpenInner: string;
  rimBackY: number;
  rimFrontY: number;
  rimBackHalf: number;
  rimFrontHalf: number;
  bands: BandSpec;
  horizontalClosed?: HorizontalBand[];
  horizontalBodyOpen?: HorizontalBand[];
  horizontalLidOpen?: HorizontalBand[];
  corners: CornerStyle;
  lock: LockStyle;
  lockYClosed: number;
  lockYOpen: number;
  handles?: boolean;
  feet?: boolean;
}

interface Theme {
  wood: { light: string; mid: string; dark: string; grain: string; highlight: string };
  metal: { light: string; base: string; dark: string };
  accent: { light: string; base: string; dark: string };
  gem: string;
}

/** Понравившаяся тёмная палитра: морёный массив + чёрное железо + рубин. */
const THEME: Theme = {
  wood: { light: '#7a5a43', mid: '#4a3122', dark: '#20130d', grain: '#120905', highlight: '#9a765c' },
  metal: { light: '#9aa2ad', base: '#4a4f57', dark: '#17191d' },
  accent: { light: '#d3d8e0', base: '#7d8590', dark: '#262a30' },
  gem: '#e34d45',
};

const MODELS: ModelSpec[] = [
  {
    id: 'bevel',
    name: 'Угловатый окованный',
    note: 'Базовая модель: скошенная крышка, тяжёлые угловые оклады, щит замка с рубином.',
    halfW: 49,
    closedTop: 62,
    openTop: 68,
    seams: [39, 64, 89],
    lidClosed: 'M15 63 L18 49 L29 39 L99 39 L110 49 L113 63 Z',
    lidOpenOuter: 'M20 60 L23 25 L33 9 L95 9 L105 25 L108 60 Z',
    lidOpenInner: 'M27 58 L30 30 L38 17 L90 17 L98 30 L101 58 Z',
    rimBackY: 42,
    rimFrontY: 68,
    rimBackHalf: 40,
    rimFrontHalf: 50,
    bands: { centers: [34, 94], width: 13 },
    corners: 'heavy',
    lock: 'shield',
    lockYClosed: 62,
    lockYOpen: 71,
  },
  {
    id: 'arch',
    name: 'Сводчатый',
    note: 'Полукруглая крышка-бочка, широкие железные обручи, круглый замок и кольца по бокам.',
    halfW: 50,
    closedTop: 65,
    openTop: 71,
    seams: [38, 64, 90],
    lidClosed: 'M14 65 L14 57 C14 42 34 33 64 33 C94 33 114 42 114 57 L114 65 Z',
    lidOpenOuter: 'M17 60 L17 34 C17 14 111 14 111 34 L111 60 Z',
    lidOpenInner: 'M25 58 L25 36 C25 22 103 22 103 36 L103 58 Z',
    rimBackY: 45,
    rimFrontY: 71,
    rimBackHalf: 41,
    rimFrontHalf: 51,
    bands: { centers: [31, 97], width: 14 },
    horizontalClosed: [{ y: 96, h: 6 }],
    horizontalBodyOpen: [{ y: 96, h: 6 }],
    corners: 'curved',
    lock: 'round',
    lockYClosed: 64,
    lockYOpen: 74,
    handles: true,
  },
  {
    id: 'strongbox',
    name: 'Броневой короб',
    note: 'Приземистый окованный короб: плоская плита крышки, стальные полосы, угловые пластины и ножки.',
    halfW: 52,
    closedTop: 59,
    openTop: 66,
    seams: [36, 64, 92],
    lidClosed: 'M12 60 L16 51 L25 46 L103 46 L112 51 L116 60 Z',
    lidOpenOuter: 'M16 58 L19 28 L28 16 L100 16 L109 28 L112 58 Z',
    lidOpenInner: 'M24 55 L27 33 L34 24 L94 24 L101 33 L104 55 Z',
    rimBackY: 40,
    rimFrontY: 66,
    rimBackHalf: 42,
    rimFrontHalf: 53,
    bands: { centers: [27, 101], width: 13 },
    horizontalClosed: [
      { y: 48, h: 5 },
      { y: 92, h: 8 },
    ],
    horizontalBodyOpen: [
      { y: 69, h: 5 },
      { y: 92, h: 8 },
    ],
    horizontalLidOpen: [{ y: 29, h: 5 }],
    corners: 'plates',
    lock: 'square',
    lockYClosed: 59,
    lockYOpen: 69,
    feet: true,
  },
  {
    id: 'vault',
    name: 'Высокий хранилище',
    note: 'Высокий узкий корпус с островерхой крышкой, угловыми стойками, поперечными полосами и длинным замком.',
    halfW: 43,
    closedTop: 52,
    openTop: 61,
    seams: [43, 64, 85],
    lidClosed: 'M21 53 L23 38 L33 27 L47 24 L64 21 L81 24 L95 27 L105 38 L107 53 Z',
    lidOpenOuter: 'M24 58 L25 30 L33 15 L47 8 L64 4 L81 8 L95 15 L103 30 L104 58 Z',
    lidOpenInner: 'M30 55 L31 33 L37 22 L49 16 L64 12 L79 16 L91 22 L97 33 L98 55 Z',
    rimBackY: 37,
    rimFrontY: 61,
    rimBackHalf: 35,
    rimFrontHalf: 44,
    bands: { centers: [25, 103], width: 10 },
    horizontalClosed: [
      { y: 45, h: 5 },
      { y: 72, h: 6 },
      { y: 89, h: 6 },
    ],
    horizontalBodyOpen: [
      { y: 72, h: 6 },
      { y: 89, h: 6 },
    ],
    horizontalLidOpen: [
      { y: 23, h: 4 },
      { y: 31, h: 4 },
    ],
    corners: 'small',
    lock: 'tall',
    lockYClosed: 53,
    lockYOpen: 64,
    feet: true,
  },
  {
    id: 'crest',
    name: 'Резной ларец',
    note: 'Фигурная крышка с гребнем, центральная железная жила, изогнутые оклады, крупный рубин и кольца.',
    halfW: 49,
    closedTop: 61,
    openTop: 67,
    seams: [39, 64, 89],
    lidClosed:
      'M13 62 L13 56 C13 51 17 48 23 47 L31 39 Q34 36 40 35 L48 30 Q54 27 64 25 Q74 27 80 30 L88 35 Q94 36 97 39 L105 47 C111 48 115 51 115 56 L115 62 Z',
    lidOpenOuter:
      'M17 59 L17 46 L25 34 Q32 28 40 26 L48 15 Q55 8 64 6 Q73 8 80 15 L88 26 Q96 28 103 34 L111 46 L111 59 Z',
    lidOpenInner:
      'M25 56 L25 45 L32 36 Q38 31 45 30 L52 21 Q57 15 64 13 Q71 15 76 21 L83 30 Q90 31 96 36 L103 45 L103 56 Z',
    rimBackY: 41,
    rimFrontY: 67,
    rimBackHalf: 40,
    rimFrontHalf: 50,
    bands: { centers: [31, 64, 97], width: 10 },
    corners: 'ornate',
    lock: 'ornate',
    lockYClosed: 61,
    lockYOpen: 70,
    handles: true,
  },
  {
    id: 'armored-bevel',
    name: 'Броневой со скошенной крышкой',
    note: 'Плоская плита крышки, угловые пластины и ножки; в открытом виде — скошенная крышка и щит замка с рубином.',
    halfW: 51,
    closedTop: 59,
    openTop: 67,
    seams: [37, 64, 91],
    lidClosed: 'M12 60 L16 51 L25 46 L103 46 L112 51 L116 60 Z',
    lidOpenOuter: 'M19 60 L22 25 L32 9 L96 9 L106 25 L109 60 Z',
    lidOpenInner: 'M26 57 L29 30 L37 17 L91 17 L99 30 L102 57 Z',
    rimBackY: 42,
    rimFrontY: 67,
    rimBackHalf: 40,
    rimFrontHalf: 51,
    bands: { centers: [30, 98], width: 13 },
    horizontalClosed: [
      { y: 49, h: 5 },
      { y: 92, h: 8 },
    ],
    horizontalBodyOpen: [{ y: 92, h: 8 }],
    corners: 'plates',
    lock: 'shield',
    lockYClosed: 59,
    lockYOpen: 70,
    feet: true,
    isNew: true,
  },
  {
    id: 'armored-arch',
    name: 'Броневой со сводом',
    note: 'Низкий бронированный короб с выпуклой крышкой; в открытом виде — сводчатая крышка-бочка, круглый замок и кольца.',
    halfW: 51,
    closedTop: 59,
    openTop: 68,
    seams: [37, 64, 91],
    lidClosed: 'M12 60 L15 52 C23 46 41 42 64 42 C87 42 105 46 113 52 L116 60 Z',
    lidOpenOuter: 'M18 59 L18 37 C18 21 110 21 110 37 L110 59 Z',
    lidOpenInner: 'M26 56 L26 39 C26 27 102 27 102 39 L102 56 Z',
    rimBackY: 43,
    rimFrontY: 68,
    rimBackHalf: 41,
    rimFrontHalf: 51,
    bands: { centers: [31, 97], width: 12 },
    horizontalClosed: [
      { y: 48, h: 4 },
      { y: 92, h: 8 },
    ],
    horizontalBodyOpen: [{ y: 92, h: 8 }],
    corners: 'plates',
    lock: 'round',
    lockYClosed: 59,
    lockYOpen: 69,
    feet: true,
    handles: true,
    isNew: true,
  },
  {
    id: 'heavy-plated',
    name: 'Тяжёлый окованный',
    note: 'Широкий приземистый короб с широкими стальными полосами, щитом замка и низкой округлой открытой крышкой.',
    halfW: 53,
    closedTop: 60,
    openTop: 68,
    seams: [35, 64, 93],
    lidClosed: 'M11 61 L14 52 C24 44 42 40 64 40 C86 40 104 44 114 52 L117 61 Z',
    lidOpenOuter: 'M17 60 L17 38 C17 23 111 23 111 38 L111 60 Z',
    lidOpenInner: 'M25 58 L25 41 C25 30 103 30 103 41 L103 58 Z',
    rimBackY: 42,
    rimFrontY: 68,
    rimBackHalf: 42,
    rimFrontHalf: 52,
    bands: { centers: [29, 99], width: 15 },
    horizontalClosed: [
      { y: 49, h: 5 },
      { y: 91, h: 9 },
    ],
    horizontalBodyOpen: [{ y: 91, h: 9 }],
    corners: 'plates',
    lock: 'shield',
    lockYClosed: 60,
    lockYOpen: 70,
    feet: true,
    isNew: true,
  },
];

export const CHEST_VARIANTS: ChestVariantInfo[] = MODELS.map(({ id, name, note, isNew }) => ({
  id,
  name,
  note,
  ...(isNew ? { isNew: true } : {}),
}));

/** Модель для игры: выбрана «Тяжёлый окованный» (08). */
export const DEFAULT_CHEST_VARIANT = Math.max(0, MODELS.findIndex((m) => m.id === 'heavy-plated'));
export const CHEST_SPRITE_SIZE = 256;

const BOTTOM = 103;

function bodyPath(halfW: number, top: number, r = 4): string {
  const l = 64 - halfW;
  const rr = 64 + halfW;
  return `M${l} ${top} H${rr} V${BOTTOM - r} Q${rr} ${BOTTOM} ${rr - r} ${BOTTOM} H${l + r} Q${l} ${BOTTOM} ${l} ${BOTTOM - r} Z`;
}

function trapezoid(
  yBack: number,
  yFront: number,
  halfBack: number,
  halfFront: number,
  rBack = 2.5,
  rFront = 3
): string {
  const lB = 64 - halfBack;
  const rB = 64 + halfBack;
  const lF = 64 - halfFront;
  const rF = 64 + halfFront;
  return (
    `M${lB + rBack} ${yBack} H${rB - rBack} Q${rB} ${yBack} ${rB} ${yBack + rBack} ` +
    `L${rF} ${yFront - rFront} Q${rF} ${yFront} ${rF - rFront} ${yFront} ` +
    `H${lF + rFront} Q${lF} ${yFront} ${lF} ${yFront - rFront} ` +
    `L${lB} ${yBack + rBack} Q${lB} ${yBack} ${lB + rBack} ${yBack} Z`
  );
}

function grainMarkup(seed: number, count: number): string {
  let state = (seed * 2654435761) >>> 0;
  const rnd = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
  let dark = '';
  let light = '';
  for (let i = 0; i < count; i++) {
    const x = 18 + rnd() * 92;
    const y = 25 + rnd() * 74;
    const len = 5 + rnd() * 10;
    const bend = (rnd() - 0.5) * 13;
    const d = `M${x.toFixed(1)} ${y.toFixed(1)} q${bend.toFixed(1)} ${(len * 0.5).toFixed(1)} ${(bend * 0.35).toFixed(1)} ${len.toFixed(1)}`;
    dark += `<path d="${d}" fill="none" stroke="${THEME.wood.grain}" stroke-width="${(0.55 + rnd() * 0.65).toFixed(2)}" stroke-linecap="round" opacity="${(0.28 + rnd() * 0.28).toFixed(2)}"/>`;
    if (i % 3 === 0) {
      light += `<path d="M${(x + 2 + rnd() * 3).toFixed(1)} ${(y - 1).toFixed(1)} q${(bend * 0.7).toFixed(1)} ${(len * 0.45).toFixed(1)} ${(bend * 0.25).toFixed(1)} ${(len * 0.8).toFixed(1)}" fill="none" stroke="${THEME.wood.highlight}" stroke-width="0.6" stroke-linecap="round" opacity="${(0.12 + rnd() * 0.15).toFixed(2)}"/>`;
    }
  }
  return dark + light;
}

function defsMarkup(uid: string, seed: number): string {
  return `<defs>
    <linearGradient id="wb${uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${THEME.wood.light}"/>
      <stop offset="0.42" stop-color="${THEME.wood.mid}"/>
      <stop offset="1" stop-color="${THEME.wood.dark}"/>
    </linearGradient>
    <linearGradient id="wl${uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${THEME.wood.highlight}"/>
      <stop offset="0.26" stop-color="${THEME.wood.light}"/>
      <stop offset="0.72" stop-color="${THEME.wood.mid}"/>
      <stop offset="1" stop-color="${THEME.wood.dark}"/>
    </linearGradient>
    <linearGradient id="wli${uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${THEME.wood.mid}"/>
      <stop offset="0.58" stop-color="${THEME.wood.dark}"/>
      <stop offset="1" stop-color="#140b07"/>
    </linearGradient>
    <linearGradient id="wr${uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${THEME.wood.light}"/>
      <stop offset="0.5" stop-color="${THEME.wood.mid}"/>
      <stop offset="1" stop-color="${THEME.wood.dark}"/>
    </linearGradient>
    <linearGradient id="ms${uid}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${THEME.metal.dark}"/>
      <stop offset="0.25" stop-color="${THEME.metal.base}"/>
      <stop offset="0.48" stop-color="${THEME.metal.light}"/>
      <stop offset="0.72" stop-color="${THEME.metal.base}"/>
      <stop offset="1" stop-color="${THEME.metal.dark}"/>
    </linearGradient>
    <linearGradient id="mv${uid}" x1="0" y1="0" x2="0.25" y2="1">
      <stop offset="0" stop-color="${THEME.metal.light}"/>
      <stop offset="0.45" stop-color="${THEME.metal.base}"/>
      <stop offset="1" stop-color="${THEME.metal.dark}"/>
    </linearGradient>
    <linearGradient id="av${uid}" x1="0" y1="0" x2="0.35" y2="1">
      <stop offset="0" stop-color="${THEME.accent.light}"/>
      <stop offset="0.5" stop-color="${THEME.accent.base}"/>
      <stop offset="1" stop-color="${THEME.accent.dark}"/>
    </linearGradient>
    <linearGradient id="cv${uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#080403"/>
      <stop offset="0.55" stop-color="#150c07"/>
      <stop offset="1" stop-color="#28150c"/>
    </linearGradient>
    <linearGradient id="sh${uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.48"/>
    </linearGradient>
    <linearGradient id="fg${uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000" stop-opacity="0.34"/>
      <stop offset="0.5" stop-color="#000" stop-opacity="0.08"/>
      <stop offset="1" stop-color="#000" stop-opacity="0"/>
    </linearGradient>
    <filter id="gr${uid}" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.035 0.5" numOctaves="2" seed="${seed}" result="n"/>
      <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.07  0 0 0 0 0.035  0 0 0 0 0.01  0 0 0 0.58 -0.12"/>
    </filter>
    <filter id="bl${uid}" x="-20%" y="-40%" width="140%" height="180%">
      <feGaussianBlur stdDeviation="2.4"/>
    </filter>
  </defs>`;
}

function shadowMarkup(uid: string): string {
  return `<ellipse cx="64" cy="106.5" rx="47" ry="6.5" fill="#000" opacity="0.42" filter="url(#bl${uid})"/>`;
}

function seamsMarkup(seams: number[], top: number, bottom: number): string {
  return seams
    .map(
      (x) =>
        `<line x1="${x}" y1="${top}" x2="${x}" y2="${bottom}" stroke="#1b0e07" stroke-width="1.2" opacity="0.55"/>` +
        `<line x1="${x + 1.2}" y1="${top}" x2="${x + 1.2}" y2="${bottom}" stroke="#ffffff" stroke-width="0.55" opacity="0.12"/>`
    )
    .join('');
}

function noiseMarkup(uid: string): string {
  return `<rect x="8" y="0" width="112" height="110" fill="#000" filter="url(#gr${uid})" opacity="0.86"/>`;
}

function rivetsMarkup(points: [number, number][], r = 1.55): string {
  return points
    .map(
      ([x, y]) =>
        `<circle cx="${x}" cy="${y}" r="${r}" fill="#edf1f6" stroke="#1f2328" stroke-width="0.55" opacity="0.96"/>` +
        `<circle cx="${(x - 0.45).toFixed(2)}" cy="${(y - 0.45).toFixed(2)}" r="${(r * 0.35).toFixed(2)}" fill="#fff" opacity="0.7"/>`
    )
    .join('');
}

function verticalStrapsMarkup(uid: string, bands: BandSpec): string {
  const half = bands.width / 2;
  const rivetYs = [12, 24, 36, 48, 60, 72, 84, 96];
  let out = '';
  for (const cx of bands.centers) {
    const x = cx - half;
    out += `<rect x="${x}" y="0" width="${bands.width}" height="110" fill="url(#ms${uid})" stroke="${THEME.metal.dark}" stroke-width="0.95"/>`;
    out += `<line x1="${x + 2}" y1="0" x2="${x + 2}" y2="110" stroke="#ffffff" stroke-width="0.75" opacity="0.28"/>`;
    out += `<line x1="${x + bands.width - 2}" y1="0" x2="${x + bands.width - 2}" y2="110" stroke="${THEME.metal.dark}" stroke-width="0.8" opacity="0.55"/>`;
    out += rivetsMarkup(
      rivetYs.map((y) => [cx, y] as [number, number]),
      1.55
    );
  }
  return out;
}

function horizontalBandsMarkup(uid: string, bars: HorizontalBand[]): string {
  const rivetXs = [22, 40, 64, 88, 106];
  return bars
    .map(({ y, h }) => {
      const cy = y + h / 2;
      return (
        `<rect x="8" y="${y}" width="112" height="${h}" fill="url(#ms${uid})" stroke="${THEME.metal.dark}" stroke-width="0.9"/>` +
        `<line x1="8" y1="${y + 1.1}" x2="120" y2="${y + 1.1}" stroke="#fff" stroke-width="0.6" opacity="0.25"/>` +
        rivetsMarkup(
          rivetXs.map((x) => [x, cy] as [number, number]),
          1.4
        )
      );
    })
    .join('');
}

function feetMarkup(halfW: number, uid: string): string {
  const left = 64 - halfW;
  const right = 64 + halfW;
  const foot = (x: number) =>
    `<rect x="${x}" y="${BOTTOM - 1}" width="15" height="5" rx="1.4" fill="url(#mv${uid})" stroke="#14171b" stroke-width="0.9"/>`;
  return foot(left + 8) + foot(right - 23);
}

function handlesMarkup(halfW: number, top: number, uid: string): string {
  const left = 64 - halfW;
  const right = 64 + halfW;
  const cy = (top + BOTTOM) / 2 - 2;
  const one = (x: number, mirrored: boolean) =>
    `<g${mirrored ? ' transform="translate(128 0) scale(-1 1)"' : ''}>` +
    `<rect x="${x - 1.5}" y="${cy}" width="5.5" height="10" rx="1.6" fill="url(#mv${uid})" stroke="#14171b" stroke-width="0.9"/>` +
    `<ellipse cx="${x - 4}" cy="${cy + 8.5}" rx="4.4" ry="5.8" fill="none" stroke="url(#ms${uid})" stroke-width="2.3"/>` +
    `<ellipse cx="${x - 4}" cy="${cy + 8.5}" rx="4.4" ry="5.8" fill="none" stroke="${THEME.metal.light}" stroke-width="0.55" opacity="0.4"/>` +
    `</g>`;
  return one(left, false) + one(right + 1, true);
}

function cornerMarkup(uid: string, style: CornerStyle, halfW: number, top: number): string {
  const left = 64 - halfW;
  const fill = `fill="url(#mv${uid})" stroke="#14171b" stroke-width="0.9"`;
  const both = (d: string, rivets: [number, number][], r = 1.4) =>
    `<g><path d="${d}" ${fill}/>${rivetsMarkup(rivets, r)}</g>` +
    `<g transform="translate(128 0) scale(-1 1)"><path d="${d}" ${fill}/>${rivetsMarkup(rivets, r)}</g>`;
  switch (style) {
    case 'heavy':
      return both(
        `M${left} ${BOTTOM - 23} H${left + 19} V${BOTTOM - 15} H${left + 9} V${BOTTOM} H${left} Z`,
        [
          [left + 5, BOTTOM - 19],
          [left + 14, BOTTOM - 19],
          [left + 5, BOTTOM - 11],
          [left + 5, BOTTOM - 5],
        ]
      );
    case 'curved':
      return both(
        `M${left} ${BOTTOM - 21} H${left + 17} V${BOTTOM - 14} C${left + 11} ${BOTTOM - 14} ${left + 8} ${BOTTOM - 11} ${left + 8} ${BOTTOM - 5} V${BOTTOM} H${left} Z`,
        [
          [left + 5, BOTTOM - 17],
          [left + 12, BOTTOM - 17],
          [left + 4, BOTTOM - 5],
        ]
      );
    case 'plates': {
      const bottom = both(
        `M${left} ${BOTTOM - 25} H${left + 21} V${BOTTOM - 16} H${left + 11} V${BOTTOM} H${left} Z`,
        [
          [left + 5, BOTTOM - 21],
          [left + 15, BOTTOM - 21],
          [left + 5, BOTTOM - 11],
          [left + 5, BOTTOM - 5],
        ]
      );
      const upper = both(
        `M${left} ${top} H${left + 18} V${top + 7} H${left + 11} V${top + 13} H${left} Z`,
        [
          [left + 5, top + 3.5],
          [left + 13, top + 3.5],
        ]
      );
      return bottom + upper;
    }
    case 'small':
      return both(
        `M${left} ${BOTTOM - 15} H${left + 11} V${BOTTOM - 9} H${left + 6} V${BOTTOM} H${left} Z`,
        [
          [left + 3.5, BOTTOM - 12],
          [left + 3.5, BOTTOM - 4],
        ],
        1.25
      );
    case 'ornate':
      return (
        both(
          `M${left} ${BOTTOM - 22} H${left + 18} V${BOTTOM - 15} C${left + 11} ${BOTTOM - 15} ${left + 8} ${BOTTOM - 11} ${left + 8} ${BOTTOM - 4} V${BOTTOM} H${left} Z`,
          [
            [left + 5, BOTTOM - 18],
            [left + 13, BOTTOM - 18],
            [left + 4.5, BOTTOM - 8],
            [left + 4.5, BOTTOM - 4],
          ]
        ) +
        both(
          `M${left} ${BOTTOM - 27} C${left + 7} ${BOTTOM - 29} ${left + 14} ${BOTTOM - 26} ${left + 15} ${BOTTOM - 20} H${left} Z`,
          [
            [left + 6, BOTTOM - 24],
            [left + 11, BOTTOM - 23],
          ],
          1.25
        )
      );
  }
}

function keyholeMarkup(cx: number, cy: number, scale = 1): string {
  return (
    `<circle cx="${cx}" cy="${cy - 0.5 * scale}" r="${2.1 * scale}" fill="#150b06"/>` +
    `<path d="M${cx - 1.2 * scale} ${cy + 0.8 * scale} H${cx + 1.2 * scale} L${cx + 2 * scale} ${cy + 5.4 * scale} H${cx - 2 * scale} Z" fill="#150b06"/>` +
    `<path d="M${cx - 1.4 * scale} ${cy - 1.6 * scale} A${1.8 * scale} ${1.8 * scale} 0 0 1 ${cx + 1.2 * scale} ${cy - 1.8 * scale}" fill="none" stroke="#ffffff" stroke-width="0.5" opacity="0.28"/>`
  );
}

function gemMarkup(cx: number, cy: number, size: number): string {
  return (
    `<path d="M${cx} ${cy - size} L${cx + size * 0.72} ${cy} L${cx} ${cy + size} L${cx - size * 0.72} ${cy} Z" fill="${THEME.gem}" stroke="${THEME.accent.dark}" stroke-width="0.8"/>` +
    `<path d="M${cx - size * 0.35} ${cy - size * 0.45} L${cx} ${cy - size * 0.05} L${cx + size * 0.35} ${cy - size * 0.45}" fill="none" stroke="#fff" stroke-width="0.65" opacity="0.7"/>`
  );
}

function lockMarkup(uid: string, style: LockStyle, open: boolean, y0: number): string {
  let out = '';
  let plateW = 20;
  switch (style) {
    case 'shield': {
      const x0 = 52;
      const x1 = 76;
      const y1 = y0 + 17;
      plateW = 24;
      const d = `M${x0} ${y0} H${x1} V${y1 - 5} Q64 ${y1 + 4} ${x0} ${y1 - 5} Z`;
      out += `<path d="${d}" fill="url(#av${uid})" stroke="${THEME.accent.dark}" stroke-width="1.1"/>`;
      out += `<path d="M${x0 + 2.6} ${y0 + 2.6} H${x1 - 2.6} V${y1 - 5.5} Q64 ${y1 + 0.8} ${x0 + 2.6} ${y1 - 5.5} Z" fill="none" stroke="${THEME.accent.light}" stroke-width="0.7" opacity="0.45"/>`;
      out += rivetsMarkup(
        [
          [x0 + 3.3, y0 + 4.2],
          [x1 - 3.3, y0 + 4.2],
          [x0 + 4.2, y1 - 4.2],
          [x1 - 4.2, y1 - 4.2],
        ],
        1.2
      );
      out += gemMarkup(64, y0 + 6.6, 3);
      out += keyholeMarkup(64, y0 + 13.2, 0.85);
      break;
    }
    case 'round': {
      const cx = 64;
      const cy = y0 + 9.8;
      plateW = 22;
      out += `<circle cx="${cx}" cy="${cy}" r="10.2" fill="url(#av${uid})" stroke="${THEME.accent.dark}" stroke-width="1.15"/>`;
      out += `<circle cx="${cx}" cy="${cy}" r="7.6" fill="none" stroke="${THEME.accent.light}" stroke-width="0.75" opacity="0.5"/>`;
      out += `<circle cx="${cx}" cy="${cy}" r="5.2" fill="none" stroke="${THEME.accent.dark}" stroke-width="0.55" opacity="0.45"/>`;
      out += rivetsMarkup(
        [
          [cx - 8.3, cy - 2.2],
          [cx + 8.3, cy - 2.2],
          [cx - 8.3, cy + 2.8],
          [cx + 8.3, cy + 2.8],
        ],
        1.05
      );
      out += gemMarkup(cx, cy - 2.2, 2.8);
      out += keyholeMarkup(cx, cy + 4.3, 0.85);
      break;
    }
    case 'square': {
      const x0 = 50;
      const x1 = 78;
      const y1 = y0 + 20;
      plateW = 26;
      out += `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="3.2" fill="url(#av${uid})" stroke="${THEME.accent.dark}" stroke-width="1.15"/>`;
      out += `<rect x="${x0 + 3}" y="${y0 + 3}" width="${x1 - x0 - 6}" height="${y1 - y0 - 6}" rx="1.8" fill="url(#mv${uid})" stroke="${THEME.accent.dark}" stroke-width="0.8"/>`;
      out += rivetsMarkup(
        [
          [x0 + 4.2, y0 + 4.2],
          [x1 - 4.2, y0 + 4.2],
          [x0 + 4.2, y1 - 4.2],
          [x1 - 4.2, y1 - 4.2],
        ],
        1.15
      );
      out += gemMarkup(64, y0 + 7.6, 3.1);
      out += keyholeMarkup(64, y0 + 14.2, 0.85);
      break;
    }
    case 'tall': {
      const x0 = 55;
      const x1 = 73;
      const y1 = y0 + 24;
      plateW = 18;
      const d = `M${x0} ${y0} H${x1} V${y1 - 7} Q64 ${y1 + 4} ${x0} ${y1 - 7} Z`;
      out += `<path d="${d}" fill="url(#av${uid})" stroke="${THEME.accent.dark}" stroke-width="1.1"/>`;
      out += `<path d="M${x0 + 2.4} ${y0 + 2.4} H${x1 - 2.4} V${y1 - 7.6} Q64 ${y1 + 0.8} ${x0 + 2.4} ${y1 - 7.6} Z" fill="none" stroke="${THEME.accent.light}" stroke-width="0.65" opacity="0.45"/>`;
      out += rivetsMarkup(
        [
          [x0 + 3, y0 + 4.2],
          [x1 - 3, y0 + 4.2],
          [x0 + 4, y1 - 5],
          [x1 - 4, y1 - 5],
        ],
        1.1
      );
      out += gemMarkup(64, y0 + 7.2, 2.7);
      out += keyholeMarkup(64, y0 + 14.4, 0.85);
      break;
    }
    case 'ornate': {
      const x0 = 50;
      const x1 = 78;
      const y1 = y0 + 19;
      plateW = 28;
      const d = `M${x0} ${y0} H${x1} V${y1 - 4} C${x1 - 5} ${y1 + 4} 58 ${y1 + 4} ${x0} ${y1 - 4} Z`;
      out += `<path d="${d}" fill="url(#av${uid})" stroke="${THEME.accent.dark}" stroke-width="1.15"/>`;
      out += `<path d="M${x0 + 3} ${y0 + 3} H${x1 - 3} V${y1 - 4.2} C${x1 - 8} ${y1 + 0.8} 59 ${y1 + 0.8} ${x0 + 3} ${y1 - 4.2} Z" fill="none" stroke="${THEME.accent.light}" stroke-width="0.75" opacity="0.5"/>`;
      out += rivetsMarkup(
        [
          [x0 + 4, y0 + 4.6],
          [x1 - 4, y0 + 4.6],
          [x0 + 5, y1 - 4.4],
          [x1 - 5, y1 - 4.4],
        ],
        1.15
      );
      out += gemMarkup(64, y0 + 7.2, 3.3);
      out += keyholeMarkup(64, y0 + 14.4, 0.85);
      break;
    }
  }
  // Закрытый сундук: навесная планка от крышки ложится на верх замка.
  // У открытого крышка поднята вместе с планкой — накладка и рубин видны целиком.
  if (!open) {
    const half = plateW * 0.5 - 4;
    out += `<rect x="${64 - half}" y="${y0 - 6.5}" width="${half * 2}" height="8.6" rx="2.3" fill="${THEME.accent.light}" stroke="${THEME.accent.dark}" stroke-width="0.95"/>`;
    out += `<circle cx="64" cy="${y0 - 1.8}" r="1.3" fill="#1c1009" stroke="${THEME.accent.dark}" stroke-width="0.45"/>`;
    out += `<line x1="${64 - half + 1.6}" y1="${y0 - 5.2}" x2="${64 + half - 1.6}" y2="${y0 - 5.2}" stroke="#ffffff" stroke-width="0.6" opacity="0.45"/>`;
  } else {
    // Ответная скоба на корпусе (планка ушла вверх с крышкой).
    out += `<path d="M60.5 ${y0 + 2.2} V${y0 + 0.8} Q64 ${y0 - 1.8} 67.5 ${y0 + 0.8} V${y0 + 2.2}" fill="none" stroke="${THEME.accent.light}" stroke-width="1.2" opacity="0.65"/>`;
  }
  return out;
}

function innerLidMarkup(m: ModelSpec, uid: string, seed: number): string {
  return `<g>
    <clipPath id="lo${uid}"><path d="${m.lidOpenOuter}"/></clipPath>
    <clipPath id="li${uid}"><path d="${m.lidOpenInner}"/></clipPath>
    <path d="${m.lidOpenOuter}" fill="url(#wb${uid})" stroke="${THEME.wood.dark}" stroke-width="1.3"/>
    <path d="${m.lidOpenInner}" fill="url(#wli${uid})" stroke="${THEME.wood.dark}" stroke-width="1.1"/>
    <g clip-path="url(#li${uid})">
      ${seamsMarkup(m.seams, 4, 60)}
      ${grainMarkup(seed + 11, 18)}
      ${noiseMarkup(uid)}
      <rect x="16" y="32" width="96" height="32" fill="url(#sh${uid})" opacity="0.78"/>
      <path d="${m.lidOpenInner}" fill="none" stroke="${THEME.wood.highlight}" stroke-width="0.6" opacity="0.16" transform="translate(0.8 0.8)"/>
    </g>
    <g clip-path="url(#lo${uid})">
      <rect x="12" y="2" width="104" height="13" fill="url(#fg${uid})"/>
      ${verticalStrapsMarkup(uid, m.bands)}
      ${m.horizontalLidOpen ? horizontalBandsMarkup(uid, m.horizontalLidOpen) : ''}
    </g>
    <path d="${m.lidOpenOuter}" fill="none" stroke="${THEME.wood.highlight}" stroke-width="0.6" opacity="0.2" transform="translate(0.7 0.7)"/>
  </g>`;
}

function closedMarkup(m: ModelSpec, uid: string, seed: number): string {
  const body = bodyPath(m.halfW, m.closedTop);
  return `<g>
    <clipPath id="all${uid}"><path d="${m.lidClosed}"/><path d="${body}"/></clipPath>
    <clipPath id="body${uid}"><path d="${body}"/></clipPath>
    ${m.feet ? feetMarkup(m.halfW, uid) : ''}
    <path d="${m.lidClosed}" fill="url(#wl${uid})" stroke="${THEME.wood.dark}" stroke-width="1.25"/>
    <path d="${body}" fill="url(#wb${uid})" stroke="${THEME.wood.dark}" stroke-width="1.25"/>
    <g clip-path="url(#all${uid})">
      ${seamsMarkup(m.seams, 20, 102)}
      ${grainMarkup(seed + 3, 26)}
      ${noiseMarkup(uid)}
      <rect x="10" y="${m.closedTop - 4}" width="108" height="8" fill="url(#fg${uid})" opacity="0.5"/>
      <rect x="10" y="92" width="108" height="12" fill="url(#sh${uid})"/>
      ${verticalStrapsMarkup(uid, m.bands)}
      ${m.horizontalClosed ? horizontalBandsMarkup(uid, m.horizontalClosed) : ''}
    </g>
    <path d="${m.lidClosed}" fill="none" stroke="${THEME.wood.highlight}" stroke-width="0.65" opacity="0.25" transform="translate(0.7 0.8)"/>
    <line x1="${64 - m.halfW}" y1="${m.closedTop + 0.7}" x2="${64 + m.halfW}" y2="${m.closedTop + 0.7}" stroke="#120905" stroke-width="1.5" opacity="0.75"/>
    <line x1="${64 - m.halfW + 1}" y1="${m.closedTop + 2.1}" x2="${64 + m.halfW - 1}" y2="${m.closedTop + 2.1}" stroke="${THEME.wood.highlight}" stroke-width="0.7" opacity="0.28"/>
    ${cornerMarkup(uid, m.corners, m.halfW, m.closedTop)}
    ${lockMarkup(uid, m.lock, false, m.lockYClosed)}
    ${m.handles ? handlesMarkup(m.halfW, m.closedTop, uid) : ''}
  </g>`;
}

function cavityWallsMarkup(m: ModelSpec, uid: string): string {
  const y0 = m.rimBackY + 5;
  const y1 = m.rimFrontY - 4;
  const cb = m.rimBackHalf - 5.5;
  const cf = m.rimFrontHalf - 7;
  const d = Math.max(4, Math.min(6, (y1 - y0) * 0.45));
  return `<g clip-path="url(#cav${uid})">
    <path d="M${64 - cb} ${y0} H${64 + cb} L${64 + cb - 1} ${y0 + d} H${64 - cb + 1} Z" fill="${THEME.wood.dark}" opacity="0.85"/>
    <line x1="${64 - cb}" y1="${y0}" x2="${64 + cb}" y2="${y0}" stroke="${THEME.wood.highlight}" stroke-width="0.7" opacity="0.28"/>
    <path d="M${64 - cb + 1} ${y0 + d} H${64 + cb - 1} L${64 + cf - 1} ${y1} H${64 - cf + 1} Z" fill="#180d07" opacity="0.78"/>
    <path d="M${64 - cb + 2} ${y0 + d + 1} H${64 + cb - 2} L${64 + cf - 3} ${y1 - 1} H${64 - cf + 3} Z" fill="${THEME.wood.mid}" opacity="0.12"/>
    <path d="M${64 - cb} ${y0} L${64 - cb + 1} ${y0 + d} L${64 - cf + 1} ${y1} L${64 - cf} ${y1} Z" fill="#000" opacity="0.45"/>
    <path d="M${64 + cb} ${y0} L${64 + cb - 1} ${y0 + d} L${64 + cf - 1} ${y1} L${64 + cf} ${y1} Z" fill="#000" opacity="0.45"/>
    <line x1="${64 - cb + 2}" y1="${y0 + d}" x2="${64 + cb - 2}" y2="${y0 + d}" stroke="#000" stroke-width="1.1" opacity="0.42"/>
    <line x1="${64 - cf + 1}" y1="${y1 - 0.8}" x2="${64 + cf - 1}" y2="${y1 - 0.8}" stroke="${THEME.wood.highlight}" stroke-width="0.7" opacity="0.2"/>
    ${noiseMarkup(uid)}
  </g>`;
}

function openMarkup(m: ModelSpec, uid: string, seed: number): string {
  const body = bodyPath(m.halfW, m.openTop);
  const rim = trapezoid(m.rimBackY, m.rimFrontY, m.rimBackHalf, m.rimFrontHalf, 3, 4);
  const y0 = m.rimBackY + 5;
  const y1 = m.rimFrontY - 4;
  const cavity = trapezoid(y0, y1, m.rimBackHalf - 5.5, m.rimFrontHalf - 7, 2.5, 3);
  const lipTop = m.rimFrontY - 5;
  const hingeY = m.rimBackY - 3.5;
  const hingeXs: [number, number] = [64 - m.rimBackHalf, 64 + m.rimBackHalf - 11];
  return `<g>
    <clipPath id="body${uid}"><path d="${body}"/></clipPath>
    <clipPath id="rim${uid}"><path d="${rim}"/></clipPath>
    <clipPath id="cav${uid}"><path d="${cavity}"/></clipPath>
    <clipPath id="lip${uid}"><rect x="10" y="${lipTop}" width="108" height="6"/></clipPath>
    ${m.feet ? feetMarkup(m.halfW, uid) : ''}
    ${innerLidMarkup(m, uid, seed)}
    <path d="${body}" fill="url(#wb${uid})" stroke="${THEME.wood.dark}" stroke-width="1.25"/>
    <g clip-path="url(#body${uid})">
      ${seamsMarkup(m.seams, m.openTop, 102)}
      ${grainMarkup(seed + 5, 22)}
      ${noiseMarkup(uid)}
      <rect x="10" y="92" width="108" height="12" fill="url(#sh${uid})"/>
      ${verticalStrapsMarkup(uid, m.bands)}
      ${m.horizontalBodyOpen ? horizontalBandsMarkup(uid, m.horizontalBodyOpen) : ''}
    </g>
    <!-- Верхняя рама с проёмом и тёмной внутренностью. -->
    <path d="${rim}" fill="url(#wr${uid})" stroke="${THEME.wood.dark}" stroke-width="1.25"/>
    <g clip-path="url(#rim${uid})">
      ${noiseMarkup(uid)}
    </g>
    <g clip-path="url(#lip${uid})">
      ${verticalStrapsMarkup(uid, m.bands)}
    </g>
    <path d="${cavity}" fill="url(#cv${uid})" stroke="#100905" stroke-width="1.4"/>
    ${cavityWallsMarkup(m, uid)}
    <path d="${cavity}" fill="none" stroke="${THEME.wood.highlight}" stroke-width="0.65" opacity="0.18" transform="translate(0.8 0.8)"/>
    <!-- Петли на дальней кромке. -->
    ${hingeXs
      .map(
        (x) =>
          `<g><rect x="${x}" y="${hingeY}" width="11" height="8" rx="1.6" fill="url(#mv${uid})" stroke="#14171b" stroke-width="0.85"/><circle cx="${x + 3.2}" cy="${hingeY + 4}" r="1.15" fill="#eef2f6" stroke="#1f2328" stroke-width="0.45"/><circle cx="${x + 7.8}" cy="${hingeY + 4}" r="1.15" fill="#eef2f6" stroke="#1f2328" stroke-width="0.45"/></g>`
      )
      .join('')}
    ${cornerMarkup(uid, m.corners, m.halfW, m.openTop)}
    ${lockMarkup(uid, m.lock, true, m.lockYOpen)}
    ${m.handles ? handlesMarkup(m.halfW, m.openTop, uid) : ''}
  </g>`;
}

function buildSvg(modelIndex: number, open: boolean): string {
  const model = MODELS[((modelIndex % MODELS.length) + MODELS.length) % MODELS.length]!;
  const uid = `m${modelIndex}${open ? 'o' : 'c'}`;
  const seed = modelIndex * 23 + (open ? 7 : 2) + 5;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CHEST_SPRITE_SIZE}" height="${CHEST_SPRITE_SIZE}" viewBox="0 0 128 128">
    ${defsMarkup(uid, seed)}
    ${shadowMarkup(uid)}
    ${open ? openMarkup(model, uid, seed) : closedMarkup(model, uid, seed)}
  </svg>`;
}

const uriCache = new Map<string, string>();

/** Data-URI SVG-спрайта сундука (модель 0–4, закрыт/открыт). */
export function chestSpriteUri(variant: number, open: boolean): string {
  const index = ((Math.trunc(variant) % MODELS.length) + MODELS.length) % MODELS.length;
  const key = `${index}:${open ? 1 : 0}`;
  let uri = uriCache.get(key);
  if (!uri) {
    uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildSvg(index, open))}`;
    uriCache.set(key, uri);
  }
  return uri;
}

// Загрузка спрайта как HTMLImageElement для Konva.Image (кэш по URI).
const imageCache = new Map<string, HTMLImageElement>();
const imagePending = new Map<string, Promise<HTMLImageElement>>();

export function loadChestSprite(uri: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(uri);
  if (cached) return Promise.resolve(cached);
  const pending = imagePending.get(uri);
  if (pending) return pending;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      imageCache.set(uri, img);
      imagePending.delete(uri);
      resolve(img);
    };
    img.onerror = () => {
      imagePending.delete(uri);
      reject(new Error('chest sprite load failed'));
    };
    img.src = uri;
  });
  imagePending.set(uri, promise);
  return promise;
}

/** Текущий загруженный спрайт или null, пока идёт декодирование. */
export function cachedChestImage(uri: string): HTMLImageElement | null {
  return imageCache.get(uri) ?? null;
}

export function preloadChestSprites(): void {
  if (typeof Image === 'undefined') return;
  for (let v = 0; v < MODELS.length; v++) {
    for (const open of [false, true]) void loadChestSprite(chestSpriteUri(v, open)).catch(() => {});
  }
}
