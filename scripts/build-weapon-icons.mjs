import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Генератор иконок оружия для кастомных предметов: 36 базовых оружий XPHB × 3 варианта.
 * Варианты различаются геометрией (моделью) и палитрой: 1 — сталь, 2 — золото/бронза,
 * 3 — тёмная сталь с фиолетовым акцентом. Запуск: `node scripts/build-weapon-icons.mjs`.
 * Результат: `client/public/items/weapons/<slug>-<1..3>.svg`.
 */

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../client/public/items/weapons');

const VARIANTS = {
  1: {
    bg: ['#243040', '#0b0f16'],
    glow: '#6fa8ff',
    steel: ['#ffffff', '#cfd9e8', '#7d8ca3', '#3c485c'],
    gold: ['#ffe9a8', '#e6b64c', '#9a6a1c'],
    wood: ['#9a6238', '#5a3319', '#2e180c'],
    dark: ['#3a4658', '#141b25'],
  },
  2: {
    bg: ['#3a2516', '#120b07'],
    glow: '#ffb45e',
    steel: ['#fff4d0', '#f0c66c', '#b07a20', '#5d3a0c'],
    gold: ['#fff2b0', '#f5c84f', '#a16a17'],
    wood: ['#7e4a25', '#4b2812', '#26130a'],
    dark: ['#4a3524', '#1b110a'],
  },
  3: {
    bg: ['#251a3d', '#0b0814'],
    glow: '#a67cff',
    steel: ['#f0e8ff', '#b9a3f5', '#6b52b8', '#31245e'],
    gold: ['#e8d6ff', '#b596ff', '#6d4bc4'],
    wood: ['#5d4a40', '#33261f', '#1a1210'],
    dark: ['#3d3158', '#120e1d'],
  },
};

const EDGE = 'stroke="#060a10" stroke-opacity=".5" stroke-width="2" stroke-linejoin="round"';
const r = (n) => Math.round(n * 10) / 10;
const poly = (pts, fill, extra = '') =>
  `<polygon points="${pts.map(([x, y]) => `${r(x)},${r(y)}`).join(' ')}" fill="${fill}" ${extra}/>`;
const rr = (x, y, w, h, fill, rx = 2, extra = '') =>
  `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" rx="${rx}" fill="${fill}" ${extra}/>`;
const cc = (cx, cy, rad, fill, extra = '') =>
  `<circle cx="${r(cx)}" cy="${r(cy)}" r="${r(rad)}" fill="${fill}" ${extra}/>`;
const el = (cx, cy, rx, ry, fill, extra = '') =>
  `<ellipse cx="${r(cx)}" cy="${r(cy)}" rx="${r(rx)}" ry="${r(ry)}" fill="${fill}" ${extra}/>`;
const pa = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const ln = (x1, y1, x2, y2, stroke, w, extra = '') =>
  `<line x1="${r(x1)}" y1="${r(y1)}" x2="${r(x2)}" y2="${r(y2)}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" ${extra}/>`;

const STEEL = 'url(#steel)';
const GOLD = 'url(#gold)';
const WOOD = 'url(#wood)';
const DARK = 'url(#dark)';

function defs(v) {
  const p = VARIANTS[v];
  const stops = (id, colors) =>
    `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">${colors
      .map((c, i) => `<stop offset="${r(i / (colors.length - 1))}" stop-color="${c}"/>`)
      .join('')}</linearGradient>`;
  return (
    '<defs>' +
    `<radialGradient id="bg" cx="50%" cy="42%" r="78%"><stop offset="0" stop-color="${p.bg[0]}"/><stop offset=".62" stop-color="${p.bg[1]}"/><stop offset="1" stop-color="#05070b"/></radialGradient>` +
    `<radialGradient id="glow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${p.glow}" stop-opacity=".42"/><stop offset=".65" stop-color="${p.glow}" stop-opacity=".10"/><stop offset="1" stop-color="${p.glow}" stop-opacity="0"/></radialGradient>` +
    stops('steel', p.steel) +
    stops('gold', p.gold) +
    stops('wood', p.wood) +
    stops('dark', p.dark) +
    stops('accent', ['#ffffff', p.glow, p.dark[1]]) +
    '</defs>'
  );
}

function frame() {
  return (
    '<rect width="256" height="256" rx="34" fill="url(#bg)"/>' +
    '<circle cx="128" cy="128" r="102" fill="url(#glow)"/>' +
    '<rect x="9" y="9" width="238" height="238" rx="29" fill="none" stroke="#ffffff" stroke-opacity=".07" stroke-width="2"/>'
  );
}

const wrap = (body, deg = 45) =>
  `<g transform="rotate(${deg} 128 128)">${body}</g>`;

/* ------------------------------- мечи ------------------------------- */

/** Рапира: тонкий прямой клинок; 1 — простая прямая гарда, 2 — чаша, 3 — кольцевая гарда. */
function rapier(variant, len = 132) {
  const cx = 128;
  const base = 162;
  const tip = base - len;
  const pommel = base + 40;
  let s = '';
  s += rr(cx - 5, base, 10, 36, WOOD, 4, EDGE);
  for (let i = 0; i < 3; i++) s += ln(cx - 5, base + 8 + i * 9, cx + 5, base + 6 + i * 9, GOLD, 2);
  if (variant === 1) {
    s += cc(cx, pommel + 2, 8, GOLD, EDGE);
    s += poly([[cx - 4, base - 4], [cx + 4, base - 4], [cx + 2, tip + 12], [cx, tip], [cx - 2, tip + 12]], STEEL, EDGE);
    s += rr(cx - 24, base - 5, 48, 8, GOLD, 3, EDGE);
    s += ln(cx - 2, base - 14, cx - 0.5, tip + 26, '#ffffff', 1.5, 'stroke-opacity=".5"');
  } else if (variant === 2) {
    s += cc(cx, pommel + 4, 9, GOLD, EDGE);
    s += cc(cx, pommel + 4, 3.5, 'url(#accent)');
    s += poly([[cx - 5, base - 4], [cx + 5, base - 4], [cx + 4, base - 52], [cx + 2, tip + 10], [cx, tip], [cx - 2, tip + 10], [cx - 4, base - 52]], STEEL, EDGE);
    s += ln(cx, base - 14, cx, tip + 24, DARK, 2.5);
    s += ln(cx - 3, base - 12, cx - 1, tip + 28, '#ffffff', 1.4, 'stroke-opacity=".5"');
    // Чаша-гарда под перекладиной.
    s += pa(`M${cx - 20} ${base - 2} Q${cx} ${base + 22} ${cx + 20} ${base - 2} Z`, GOLD, EDGE);
    s += pa(`M${cx - 12} ${base + 2} Q${cx} ${base + 14} ${cx + 12} ${base + 2} Z`, DARK);
    s += rr(cx - 26, base - 6, 52, 7, GOLD, 3, EDGE);
  } else {
    s += poly([[cx - 7, pommel - 8], [cx + 7, pommel - 8], [cx, pommel + 16]], GOLD, EDGE);
    s += cc(cx, pommel - 2, 3.5, 'url(#accent)');
    s += poly([[cx - 4, base - 4], [cx + 4, base - 4], [cx + 3, base - 54], [cx + 1.5, tip], [cx, tip + 8], [cx - 1.5, tip], [cx - 3, base - 54]], STEEL, EDGE);
    s += ln(cx, base - 12, cx, tip + 16, '#ffffff', 1.2, 'stroke-opacity=".5"');
    s += rr(cx - 22, base - 5, 44, 6, GOLD, 3, EDGE);
    s += cc(cx - 16, base - 14, 8, 'none', `stroke="${GOLD}" stroke-width="4"`);
    s += cc(cx + 16, base - 14, 8, 'none', `stroke="${GOLD}" stroke-width="4"`);
    s += pa(`M${cx - 22} ${base + 4} Q${cx} ${base + 16} ${cx + 22} ${base + 4}`, 'none', `stroke="${GOLD}" stroke-width="4" stroke-linecap="round"`);
  }
  return s;
}

function sword(variant, { len = 128, w = 11, curve = 0, style = 'sword' } = {}) {
  if (style === 'rapier') return rapier(variant, len);
  const cx = 128;
  const base = 162;
  const tip = base - len;
  const pommel = base + 42;
  let s = '';
  // Рукоять и обмотка.
  s += rr(cx - 5, base, 10, 38, WOOD, 4, EDGE);
  for (let i = 0; i < 3; i++) s += ln(cx - 5, base + 8 + i * 9, cx + 5, base + 6 + i * 9, GOLD, 2);
  // Навершие: круг / ромб с камнем / шип.
  if (variant === 1) s += cc(cx, pommel, 8, GOLD, EDGE);
  else if (variant === 2) {
    s += poly([[cx, pommel - 12], [cx + 9, pommel], [cx, pommel + 12], [cx - 9, pommel]], GOLD, EDGE);
    s += cc(cx, pommel, 3, 'url(#accent)');
  } else s += poly([[cx - 7, pommel - 9], [cx + 7, pommel - 9], [cx, pommel + 14]], GOLD, EDGE);
  // Гарда: прямая / дуга с шарами / дуга с шипами.
  if (variant === 1) s += rr(cx - 25, base - 5, 50, 8, GOLD, 3, EDGE);
  else if (variant === 2) {
    s += pa(`M${cx - 29} ${base - 4} Q${cx} ${base + 9} ${cx + 29} ${base - 4}`, 'none', `stroke="${GOLD}" stroke-width="8" stroke-linecap="round"`);
    s += cc(cx - 30, base - 4, 4, GOLD, EDGE);
    s += cc(cx + 30, base - 4, 4, GOLD, EDGE);
  } else {
    s += pa(`M${cx - 26} ${base - 10} Q${cx} ${base + 3} ${cx + 26} ${base - 10}`, 'none', `stroke="${GOLD}" stroke-width="7" stroke-linecap="round"`);
    s += poly([[cx - 27, base - 11], [cx - 33, base - 21], [cx - 21, base - 14]], GOLD, EDGE);
    s += poly([[cx + 27, base - 11], [cx + 33, base - 21], [cx + 21, base - 14]], GOLD, EDGE);
  }
  // Клинок.
  if (style === 'sickle') {
    const rx = cx + 6;
    s += pa(`M${rx - 8} ${base - 6} L${rx + 4} ${base - 6} Q${rx + 34} ${base - 26} ${rx + 30} ${base - 70} Q${rx + 20} ${base - 42} ${rx - 8} ${base - 16} Z`, STEEL, EDGE);
  } else {
    const c = curve || (style === 'scimitar' ? 12 : 0);
    if (c > 0) {
      if (variant === 3) {
        s += pa(`M${cx - w} ${base - 4} Q${cx - w + c * 1.9} ${base - len * 0.55} ${cx + c * 1.4} ${tip} Q${cx + w + c * 1.2} ${base - len * 0.6} ${cx + w} ${base - 4} Z`, STEEL, EDGE);
      } else if (variant === 2) {
        s += pa(`M${cx - w - 2} ${base - 4} Q${cx - w - 2 + c} ${base - len * 0.5} ${cx + c * 1.1} ${tip} Q${cx + w + 2 + c * 1.2} ${base - len * 0.55} ${cx + w + 2} ${base - 4} Z`, STEEL, EDGE);
        s += ln(cx + c * 0.4, base - 20, cx + c * 0.7, tip + 30, DARK, 2.5);
      } else {
        s += pa(`M${cx - w} ${base - 4} Q${cx - w + c} ${base - len * 0.55} ${cx + c} ${tip} Q${cx + w + c} ${base - len * 0.55} ${cx + w} ${base - 4} Z`, STEEL, EDGE);
      }
    } else if (variant === 2) {
      s += poly([[cx - w - 4, base - 4], [cx + w + 4, base - 4], [cx + w, base - 22], [cx + w * 0.62, tip + 16], [cx, tip], [cx - w * 0.62, tip + 16], [cx - w, base - 22]], STEEL, EDGE);
      s += ln(cx, base - 16, cx, tip + 26, DARK, 3);
      s += ln(cx - w + 3, base - 10, cx - w + 3, tip + 34, '#ffffff', 1.5, 'stroke-opacity=".5"');
    } else {
      s += poly([[cx - w, base - 4], [cx + w, base - 4], [cx + w * 0.6, tip + 18], [cx, tip], [cx - w * 0.6, tip + 18]], STEEL, EDGE);
      s += ln(cx - w * 0.45, base - 16, cx - w * 0.2, tip + 30, '#ffffff', 1.5, 'stroke-opacity=".55"');
    }
  }
  return s;
}

/* ------------------------------- топоры ------------------------------- */

function axe(variant, { len = 118, head = 30 } = {}) {
  const cx = 128;
  const top = 208 - len;
  let s = '';
  // Древко.
  s += rr(cx - 5, top, 10, len + 4, WOOD, 4, EDGE);
  for (let i = 0; i < 2; i++) s += ln(cx - 5, top + 14 + i * 10, cx + 5, top + 12 + i * 10, GOLD, 2.5);
  const hy = top;
  if (variant === 1) {
    // Один клинок + обух.
    s += pa(`M${cx + 4} ${hy + 2} L${cx + head * 0.95} ${hy - 4} Q${cx + head * 1.45} ${hy + 18} ${cx + head * 0.85} ${hy + 44} L${cx + 4} ${hy + 38} Z`, STEEL, EDGE);
    s += rr(cx - 16, hy + 10, 12, 22, GOLD, 3, EDGE);
    s += cc(cx - 20, hy + 21, 6, GOLD, EDGE);
  } else if (variant === 2) {
    // Двойной клинок + верхний шип.
    s += pa(`M${cx + 4} ${hy} L${cx + head * 0.9} ${hy - 8} Q${cx + head * 1.5} ${hy + 20} ${cx + head * 0.9} ${hy + 48} L${cx + 4} ${hy + 40} Z`, STEEL, EDGE);
    s += pa(`M${cx - 4} ${hy} L${cx - head * 0.9} ${hy - 8} Q${cx - head * 1.5} ${hy + 20} ${cx - head * 0.9} ${hy + 48} L${cx - 4} ${hy + 40} Z`, STEEL, EDGE);
    s += poly([[cx - 6, hy - 4], [cx, hy - 26], [cx + 6, hy - 4]], GOLD, EDGE);
    s += ln(cx + 8, hy + 8, cx + head * 0.85, hy + 6, GOLD, 3);
    s += ln(cx - 8, hy + 8, cx - head * 0.85, hy + 6, GOLD, 3);
  } else {
    // Крючковатый клинок + нижний шип и навершие-обух.
    s += pa(`M${cx + 4} ${hy + 2} L${cx + head * 0.8} ${hy - 2} Q${cx + head * 1.2} ${hy + 16} ${cx + head * 0.72} ${hy + 36} Q${cx + head * 1.05} ${hy + 48} ${cx + head * 0.55} ${hy + 58} L${cx + 4} ${hy + 44} Z`, STEEL, EDGE);
    s += poly([[cx - 4, hy + 12], [cx - 22, hy + 8], [cx - 14, hy + 22]], STEEL, EDGE);
    s += rr(cx - 16, hy + 22, 12, 16, GOLD, 3, EDGE);
    s += cc(cx, hy + 52, 5, GOLD, EDGE);
  }
  return s;
}

/* ------------------------------- молоты ------------------------------- */

function hammer(variant, { len = 118, size = 1 } = {}) {
  const cx = 128;
  const top = 208 - len;
  const hy = top;
  const s0 = size;
  let s = '';
  s += rr(cx - 5, hy + 16, 10, len - 8, WOOD, 4, EDGE);
  for (let i = 0; i < 2; i++) s += ln(cx - 5, hy + 28 + i * 10, cx + 5, hy + 26 + i * 10, GOLD, 2.5);
  // Навершие рукояти.
  s += cc(cx, 210, 7, GOLD, EDGE);
  if (variant === 1) {
    s += rr(cx - 28 * s0, hy, 56 * s0, 26 * s0, STEEL, 4, EDGE);
    s += rr(cx - 32 * s0, hy + 3 * s0, 6 * s0, 20 * s0, GOLD, 2, EDGE);
    s += rr(cx + 26 * s0, hy + 3 * s0, 6 * s0, 20 * s0, GOLD, 2, EDGE);
    s += ln(cx - 22 * s0, hy + 6 * s0, cx + 22 * s0, hy + 6 * s0, '#ffffff', 2, 'stroke-opacity=".45"');
  } else if (variant === 2) {
    s += poly([[cx - 34 * s0, hy + 10 * s0], [cx - 25 * s0, hy - 4 * s0], [cx + 25 * s0, hy - 4 * s0], [cx + 34 * s0, hy + 10 * s0], [cx + 34 * s0, hy + 30 * s0], [cx + 25 * s0, hy + 40 * s0], [cx - 25 * s0, hy + 40 * s0], [cx - 34 * s0, hy + 30 * s0]], STEEL, EDGE);
    s += rr(cx - 10 * s0, hy + 8 * s0, 20 * s0, 20 * s0, GOLD, 3, EDGE);
    s += poly([[cx + 34 * s0, hy + 14 * s0], [cx + 48 * s0, hy + 20 * s0], [cx + 34 * s0, hy + 26 * s0]], GOLD, EDGE);
    s += poly([[cx - 34 * s0, hy + 14 * s0], [cx - 48 * s0, hy + 20 * s0], [cx - 34 * s0, hy + 26 * s0]], GOLD, EDGE);
  } else {
    s += el(cx - 22 * s0, hy + 16 * s0, 8 * s0, 16 * s0, GOLD, EDGE);
    s += el(cx + 22 * s0, hy + 16 * s0, 8 * s0, 16 * s0, GOLD, EDGE);
    s += rr(cx - 22 * s0, hy + 2 * s0, 44 * s0, 28 * s0, STEEL, 12, EDGE);
    s += rr(cx - 15 * s0, hy + 8 * s0, 30 * s0, 16 * s0, DARK, 8);
    s += poly([[cx - 7, hy - 2], [cx, hy - 22], [cx + 7, hy - 2]], STEEL, EDGE);
  }
  return s;
}

/* --------------------------- булавы и палицы --------------------------- */

function mace(variant, { spikes = false } = {}) {
  const cx = 128;
  const hy = 78;
  let s = '';
  s += rr(cx - 5, hy + 18, 10, 102, WOOD, 4, EDGE);
  s += rr(cx - 9, hy + 14, 18, 8, GOLD, 3, EDGE);
  s += cc(cx, 208, 7, GOLD, EDGE);
  const spikesFor = (n, outer) => {
    let out = '';
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n - Math.PI / 2;
      const x1 = cx + Math.cos(a - 0.24) * (outer - 4);
      const y1 = hy + Math.sin(a - 0.24) * (outer - 4);
      const x2 = cx + Math.cos(a) * (outer + 12);
      const y2 = hy + Math.sin(a) * (outer + 12);
      const x3 = cx + Math.cos(a + 0.24) * (outer - 4);
      const y3 = hy + Math.sin(a + 0.24) * (outer - 4);
      out += poly([[x1, y1], [x2, y2], [x3, y3]], STEEL, EDGE);
    }
    return out;
  };
  if (variant === 1) {
    s += cc(cx, hy, 19, STEEL, EDGE);
    if (spikes) s += spikesFor(6, 19);
    else s += ln(cx - 10, hy - 6, cx + 8, hy + 6, '#ffffff', 2, 'stroke-opacity=".35"');
    s += cc(cx - 6, hy - 7, 4, '#ffffff', 'opacity=".45"');
  } else if (variant === 2) {
    s += cc(cx, hy, 20, GOLD, EDGE);
    s += spikesFor(spikes ? 10 : 8, 20);
    s += cc(cx, hy, 7, DARK);
  } else {
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * 2 * i) / 6 - Math.PI / 2;
      pts.push([cx + Math.cos(a) * 22, hy + Math.sin(a) * 22]);
    }
    s += poly(pts, STEEL, EDGE);
    s += poly([[cx, hy - 12], [cx + 10, hy], [cx, hy + 12], [cx - 10, hy]], GOLD);
    if (spikes) s += spikesFor(8, 22);
    else s += poly([[cx - 5, hy - 22], [cx, hy - 36], [cx + 5, hy - 22]], GOLD, EDGE);
  }
  return s;
}

function club(variant, { thick = 1 } = {}) {
  const cx = 128;
  const w = 13 * thick;
  let s = '';
  if (variant === 1) {
    s += pa(`M${cx - 6} 208 L${cx - 6} 132 Q${cx - w} 96 ${cx - w} 66 Q${cx} 54 ${cx + w} 66 Q${cx + w} 96 ${cx + 6} 132 L${cx + 6} 208 Z`, WOOD, EDGE);
    for (let i = 0; i < 3; i++) s += ln(cx - 6, 178 + i * 9, cx + 6, 176 + i * 9, DARK, 3, 'stroke-opacity=".55"');
  } else if (variant === 2) {
    s += pa(`M${cx - 6} 208 L${cx - 7} 128 Q${cx - w - 2} 92 ${cx - w} 62 Q${cx} 48 ${cx + w} 62 Q${cx + w + 2} 92 ${cx + 7} 128 L${cx + 6} 208 Z`, WOOD, EDGE);
    for (let i = 0; i < 4; i++) {
      const y = 70 + i * 16;
      s += poly([[cx - w + 1, y], [cx - w - 13, y - 5], [cx - w + 1, y + 8]], STEEL, EDGE);
      s += poly([[cx + w - 1, y], [cx + w + 13, y - 5], [cx + w - 1, y + 8]], STEEL, EDGE);
    }
    s += rr(cx - 10, 120, 20, 9, GOLD, 3, EDGE);
    for (let i = 0; i < 3; i++) s += ln(cx - 6, 178 + i * 9, cx + 6, 176 + i * 9, DARK, 3);
  } else {
    s += pa(`M${cx - 5} 208 Q${cx - 8} 150 ${cx - w} 96 Q${cx - w - 8} 64 ${cx - 6} 54 Q${cx + 4} 46 ${cx + w - 2} 62 Q${cx + w + 4} 92 ${cx + 5} 150 Q${cx + 6} 180 ${cx + 5} 208 Z`, WOOD, EDGE);
    s += pa(`M${cx + w - 6} 84 Q${cx + w + 18} 78 ${cx + w + 16} 58 Q${cx + w + 6} 70 ${cx + w - 4} 70 Z`, WOOD, EDGE);
    s += cc(cx, 62, 5, GOLD, EDGE);
    for (let i = 0; i < 2; i++) s += ln(cx - 5, 160 + i * 12, cx + 5, 158 + i * 12, DARK, 3, 'stroke-opacity=".6"');
  }
  return s;
}

/* ----------------------------- древковое ----------------------------- */

function shaft(top = 72, bottom = 208, w = 8) {
  const cx = 128;
  return (
    rr(cx - w / 2, top, w, bottom - top, WOOD, 3, EDGE) +
    rr(cx - w / 2 - 2, top + 10, w + 4, 7, GOLD, 2, EDGE) +
    rr(cx - w / 2 - 2, top + 22, w + 4, 5, DARK, 2, EDGE)
  );
}

function glaive(variant) {
  const cx = 128;
  let s = shaft(74);
  if (variant === 1) {
    s += pa(`M${cx - 4} 76 L${cx - 2} 38 Q${cx + 24} 24 ${cx + 20} 4 Q${cx + 2} 26 ${cx - 15} 62 Z`, STEEL, EDGE);
    s += poly([[cx - 15, 62], [cx - 4, 76], [cx - 4, 66]], GOLD, EDGE);
  } else if (variant === 2) {
    s += pa(`M${cx - 4} 76 L${cx - 2} 40 Q${cx + 28} 28 ${cx + 22} 6 Q${cx + 2} 28 ${cx - 14} 64 Z`, STEEL, EDGE);
    s += pa(`M${cx + 4} 76 Q${cx + 34} 62 ${cx + 30} 40 Q${cx + 20} 56 ${cx + 4} 62 Z`, STEEL, EDGE);
    s += poly([[cx - 2, 40], [cx + 2, 40], [cx + 12, 18], [cx + 2, 28]], GOLD, EDGE);
    s += rr(cx - 8, 66, 16, 8, GOLD, 3, EDGE);
  } else {
    s += pa(`M${cx - 4} 78 Q${cx - 24} 46 ${cx - 18} 14 Q${cx - 6} 38 ${cx + 4} 70 Z`, STEEL, EDGE);
    s += pa(`M${cx + 4} 78 Q${cx + 26} 44 ${cx + 18} 12 Q${cx + 4} 40 ${cx - 2} 68 Z`, STEEL, EDGE);
    s += poly([[cx, 68], [cx, 24], [cx + 5, 20], [cx + 5, 68]], GOLD, EDGE);
    s += cc(cx, 74, 5, GOLD, EDGE);
  }
  return s;
}

function halberd(variant) {
  const cx = 128;
  let s = shaft(74);
  if (variant === 1) {
    s += poly([[cx - 4, 78], [cx - 4, 44], [cx, 22], [cx + 4, 44], [cx + 4, 78]], STEEL, EDGE);
    s += pa(`M${cx + 4} 48 L${cx + 30} 42 Q${cx + 26} 60 ${cx + 22} 76 L${cx + 4} 74 Z`, STEEL, EDGE);
    s += poly([[cx - 4, 50], [cx - 16, 56], [cx - 4, 68]], GOLD, EDGE);
  } else if (variant === 2) {
    s += poly([[cx - 5, 80], [cx - 5, 46], [cx, 20], [cx + 5, 46], [cx + 5, 80]], STEEL, EDGE);
    s += pa(`M${cx + 4} 46 L${cx + 32} 40 Q${cx + 28} 58 ${cx + 22} 78 L${cx + 4} 74 Z`, STEEL, EDGE);
    s += pa(`M${cx - 4} 46 L${cx - 32} 40 Q${cx - 28} 58 ${cx - 22} 78 L${cx - 4} 74 Z`, STEEL, EDGE);
    s += pa(`M${cx + 2} 78 Q${cx + 26} 88 ${cx + 24} 70`, 'none', `stroke="${GOLD}" stroke-width="5" stroke-linecap="round"`);
    s += rr(cx - 9, 72, 18, 9, GOLD, 3, EDGE);
  } else {
    s += poly([[cx - 4, 80], [cx - 4, 52], [cx, 28], [cx + 4, 52], [cx + 4, 80]], STEEL, EDGE);
    s += pa(`M${cx + 4} 42 L${cx + 34} 34 Q${cx + 30} 66 ${cx + 18} 84 L${cx + 4} 74 Z`, STEEL, EDGE);
    s += ln(cx + 8, 48, cx + 8, 74, '#ffffff', 2, 'stroke-opacity=".4"');
    s += poly([[cx - 4, 46], [cx - 14, 64], [cx - 4, 62]], GOLD, EDGE);
  }
  return s;
}

function pike(variant) {
  const cx = 128;
  let s = shaft(78);
  if (variant === 1) {
    s += poly([[cx - 5, 82], [cx - 6, 58], [cx, 20], [cx + 6, 58], [cx + 5, 82]], STEEL, EDGE);
    s += ln(cx, 34, cx, 76, '#ffffff', 2, 'stroke-opacity=".45"');
  } else if (variant === 2) {
    s += poly([[cx - 4, 82], [cx - 5, 60], [cx, 20], [cx + 5, 60], [cx + 4, 82]], STEEL, EDGE);
    s += rr(cx - 20, 66, 40, 7, GOLD, 3, EDGE);
    s += cc(cx - 20, 69, 4, GOLD, EDGE);
    s += cc(cx + 20, 69, 4, GOLD, EDGE);
  } else {
    s += poly([[cx - 3, 82], [cx - 5, 62], [cx - 1, 44], [cx, 20], [cx + 1, 44], [cx + 5, 62], [cx + 3, 82]], STEEL, EDGE);
    s += pa(`M${cx - 7} 58 Q${cx + 8} 52 ${cx - 7} 44`, 'none', `stroke="${GOLD}" stroke-width="3"`);
    s += pa(`M${cx + 7} 54 Q${cx - 8} 48 ${cx + 7} 40`, 'none', `stroke="${GOLD}" stroke-width="3"`);
    s += cc(cx, 84, 5, GOLD, EDGE);
  }
  return s;
}

function lance(variant) {
  const cx = 128;
  let s = shaft(70);
  if (variant === 1) {
    s += poly([[cx - 6, 74], [cx - 8, 52], [cx, 14], [cx + 8, 52], [cx + 6, 74]], STEEL, EDGE);
    s += rr(cx - 12, 64, 24, 10, GOLD, 4, EDGE);
    s += el(cx, 78, 16, 6, GOLD, EDGE);
  } else if (variant === 2) {
    s += poly([[cx - 6, 74], [cx - 8, 52], [cx, 14], [cx + 8, 52], [cx + 6, 74]], STEEL, EDGE);
    s += pa(`M${cx + 6} 46 L${cx + 28} 54 L${cx + 6} 62 Z`, 'url(#accent)', EDGE);
    s += rr(cx - 10, 66, 20, 8, GOLD, 3, EDGE);
  } else {
    s += poly([[cx - 5, 74], [cx - 7, 54], [cx, 16], [cx + 7, 54], [cx + 5, 74]], STEEL, EDGE);
    s += pa(`M${cx + 4} 66 Q${cx + 26} 70 ${cx + 22} 48 Q${cx + 14} 58 ${cx + 4} 56 Z`, STEEL, EDGE);
    s += rr(cx - 12, 64, 24, 9, GOLD, 3, EDGE);
    s += cc(cx, 80, 6, GOLD, EDGE);
  }
  return s;
}

function spear(variant) {
  const cx = 128;
  let s = shaft(82);
  if (variant === 1) {
    s += poly([[cx - 7, 86], [cx - 9, 66], [cx, 34], [cx + 9, 66], [cx + 7, 86]], STEEL, EDGE);
    s += ln(cx, 44, cx, 80, '#ffffff', 2, 'stroke-opacity=".45"');
  } else if (variant === 2) {
    s += poly([[cx - 5, 86], [cx - 7, 64], [cx, 30], [cx + 7, 64], [cx + 5, 86]], STEEL, EDGE);
    s += poly([[cx - 6, 66], [cx - 22, 76], [cx - 6, 80]], STEEL, EDGE);
    s += poly([[cx + 6, 66], [cx + 22, 76], [cx + 6, 80]], STEEL, EDGE);
    s += rr(cx - 8, 80, 16, 8, GOLD, 3, EDGE);
  } else {
    s += poly([[cx - 5, 86], [cx - 6, 68], [cx - 11, 58], [cx - 3, 46], [cx, 26], [cx + 3, 46], [cx + 11, 58], [cx + 6, 68], [cx + 5, 86]], STEEL, EDGE);
    s += rr(cx - 9, 80, 18, 8, GOLD, 3, EDGE);
    s += cc(cx, 88, 5, GOLD, EDGE);
  }
  return s;
}

function trident(variant) {
  const cx = 128;
  let s = shaft(86);
  if (variant === 1) {
    s += rr(cx - 26, 80, 52, 10, STEEL, 4, EDGE);
    for (const dx of [-24, 0, 24]) {
      s += poly([[cx + dx - 4, 80], [cx + dx - 4, 46], [cx + dx, 22], [cx + dx + 4, 46], [cx + dx + 4, 80]], STEEL, EDGE);
    }
    s += rr(cx - 9, 88, 18, 9, GOLD, 3, EDGE);
  } else if (variant === 2) {
    s += rr(cx - 30, 76, 60, 12, GOLD, 5, EDGE);
    for (const dx of [-26, 0, 26]) {
      s += poly([[cx + dx - 4, 78], [cx + dx - 5, 52], [cx + dx, 18], [cx + dx + 5, 52], [cx + dx + 4, 78]], STEEL, EDGE);
    }
    s += pa(`M${cx - 30} 82 Q${cx - 44} 90 ${cx - 36} 62`, 'none', `stroke="${GOLD}" stroke-width="6" stroke-linecap="round"`);
    s += pa(`M${cx + 30} 82 Q${cx + 44} 90 ${cx + 36} 62`, 'none', `stroke="${GOLD}" stroke-width="6" stroke-linecap="round"`);
    s += cc(cx, 82, 6, 'url(#accent)');
  } else {
    s += rr(cx - 26, 82, 52, 10, STEEL, 5, EDGE);
    const wave = (dx) => `M${cx + dx - 4} 82 Q${cx + dx - 12} 68 ${cx + dx + 1} 58 Q${cx + dx + 10} 48 ${cx + dx} 22 Q${cx + dx + 7} 46 ${cx + dx - 1} 56 Q${cx + dx - 12} 70 ${cx + dx + 4} 82 Z`;
    s += pa(wave(-24), STEEL, EDGE) + pa(wave(0), STEEL, EDGE) + pa(wave(24), STEEL, EDGE);
    s += rr(cx - 10, 88, 20, 9, GOLD, 3, EDGE);
  }
  return s;
}

function javelin(variant) {
  const cx = 128;
  let s = shaft(92, 208, 7);
  if (variant === 1) {
    s += poly([[cx - 5, 96], [cx - 6, 78], [cx, 56], [cx + 6, 78], [cx + 5, 96]], STEEL, EDGE);
    s += rr(cx - 8, 92, 16, 7, GOLD, 2, EDGE);
  } else if (variant === 2) {
    s += poly([[cx - 4, 96], [cx - 5, 78], [cx, 54], [cx + 5, 78], [cx + 4, 96]], STEEL, EDGE);
    s += rr(cx - 9, 102, 18, 22, DARK, 4, EDGE);
    s += rr(cx - 9, 110, 18, 5, GOLD, 2);
    s += cc(cx, 98, 5, GOLD, EDGE);
  } else {
    s += poly([[cx - 5, 96], [cx - 7, 76], [cx + 2, 52], [cx + 6, 76], [cx + 5, 96]], STEEL, EDGE);
    s += poly([[cx - 7, 82], [cx - 18, 88], [cx - 7, 92]], GOLD, EDGE);
    s += poly([[cx + 7, 82], [cx + 18, 88], [cx + 7, 92]], GOLD, EDGE);
    s += rr(cx - 8, 92, 16, 7, GOLD, 2, EDGE);
  }
  return s;
}

function staff(variant) {
  const cx = 128;
  let s = '';
  if (variant === 1) {
    s += rr(cx - 4, 28, 8, 198, WOOD, 4, EDGE);
    s += rr(cx - 7, 32, 14, 14, GOLD, 3, EDGE);
    s += rr(cx - 7, 206, 14, 14, GOLD, 3, EDGE);
    for (let i = 0; i < 3; i++) s += ln(cx - 4, 70 + i * 12, cx + 4, 68 + i * 12, DARK, 3, 'stroke-opacity=".6"');
  } else if (variant === 2) {
    s += rr(cx - 4, 36, 8, 184, WOOD, 4, EDGE);
    for (const y of [44, 76, 176, 208]) s += rr(cx - 8, y, 16, 7, GOLD, 3, EDGE);
    s += cc(cx, 32, 11, GOLD, EDGE) + cc(cx, 32, 5, 'url(#accent)');
    s += cc(cx, 222, 11, GOLD, EDGE) + cc(cx, 222, 5, 'url(#accent)');
  } else {
    s += pa(`M${cx - 3} 224 Q${cx - 8} 170 ${cx - 6} 120 Q${cx - 2} 80 ${cx - 9} 42 Q${cx - 12} 26 ${cx} 24 Q${cx + 10} 26 ${cx + 6} 44 Q${cx + 2} 84 ${cx + 5} 124 Q${cx + 8} 172 ${cx + 4} 224 Z`, WOOD, EDGE);
    s += pa(`M${cx - 7} 58 Q${cx - 26} 48 ${cx - 22} 30 Q${cx - 10} 42 ${cx - 4} 46 Z`, WOOD, EDGE);
    s += cc(cx - 2, 26, 5, GOLD, EDGE);
    for (let i = 0; i < 2; i++) s += ln(cx - 6, 154 + i * 12, cx + 5, 152 + i * 12, DARK, 3, 'stroke-opacity=".6"');
  }
  return s;
}

/* ------------------------------ кинжалы ------------------------------ */

function dagger(variant) {
  const cx = 128;
  let s = '';
  if (variant === 3) {
    // Изогнутый кинжал (керамбит) с кольцом на навершии.
    s += rr(cx - 5, 164, 10, 34, WOOD, 4, EDGE);
    s += cc(cx, 202, 8, 'none', `stroke="${GOLD}" stroke-width="5"`);
    s += pa(`M${cx - 8} 162 L${cx + 8} 162 Q${cx + 26} 132 ${cx + 12} 104 Q${cx + 4} 128 ${cx - 14} 146 Z`, STEEL, EDGE);
    s += ln(cx - 4, 158, cx + 8, 124, '#ffffff', 1.5, 'stroke-opacity=".45"');
    return s;
  }
  s += rr(cx - 5, 162, 10, 36, WOOD, 4, EDGE);
  if (variant === 1) {
    s += cc(cx, 202, 7, GOLD, EDGE);
    s += rr(cx - 16, 158, 32, 7, GOLD, 3, EDGE);
    s += poly([[cx - 7, 158], [cx + 7, 158], [cx + 5, 124], [cx, 104], [cx - 5, 124]], STEEL, EDGE);
    s += ln(cx - 3, 150, cx - 2, 122, '#ffffff', 1.5, 'stroke-opacity=".5"');
  } else {
    s += poly([[cx, 194], [cx + 9, 202], [cx, 212], [cx - 9, 202]], GOLD, EDGE);
    s += cc(cx, 202, 3, 'url(#accent)');
    s += rr(cx - 20, 156, 40, 8, GOLD, 4, EDGE);
    s += poly([[cx - 10, 156], [cx + 10, 156], [cx + 8, 124], [cx, 98], [cx - 8, 124]], STEEL, EDGE);
    s += ln(cx, 146, cx, 112, DARK, 3);
  }
  return s;
}

/* --------------------------- метательное --------------------------- */

function dart(variant) {
  const cx = 128;
  let s = '';
  if (variant === 1) {
    s += ln(cx, 76, cx, 190, STEEL, 5);
    s += poly([[cx - 7, 92], [cx, 66], [cx + 7, 92], [cx, 84]], STEEL, EDGE);
    s += poly([[cx - 14, 184], [cx, 160], [cx, 190]], GOLD, EDGE);
    s += poly([[cx + 14, 184], [cx, 160], [cx, 190]], GOLD, EDGE);
  } else if (variant === 2) {
    s += ln(cx, 86, cx, 196, STEEL, 6);
    s += poly([[cx - 9, 96], [cx, 62], [cx + 9, 96], [cx + 4, 86], [cx, 78], [cx - 4, 86]], STEEL, EDGE);
    s += poly([[cx - 18, 190], [cx, 162], [cx, 196]], STEEL, EDGE);
    s += poly([[cx + 18, 190], [cx, 162], [cx, 196]], STEEL, EDGE);
    s += rr(cx - 7, 146, 14, 8, GOLD, 3, EDGE);
  } else {
    s += pa(`M${cx} 66 L${cx + 5} 106 Q${cx + 14} 130 ${cx + 3} 150 L${cx + 3} 194 L${cx - 3} 194 L${cx - 3} 150 Q${cx - 14} 130 ${cx - 5} 106 Z`, STEEL, EDGE);
    s += poly([[cx - 6, 110], [cx - 17, 116], [cx - 4, 122]], GOLD, EDGE);
    s += poly([[cx + 6, 110], [cx + 17, 116], [cx + 4, 122]], GOLD, EDGE);
    s += cc(cx, 198, 6, GOLD, EDGE);
  }
  return s;
}

/* --------------------------- цеп и кнут --------------------------- */

function flail(variant) {
  const cx = 128;
  let s = '';
  s += rr(cx - 5, 160, 10, 48, WOOD, 4, EDGE);
  s += cc(cx, 212, 7, GOLD, EDGE);
  s += rr(cx - 9, 154, 18, 8, GOLD, 3, EDGE);
  const chain = (x1, y1, x2, y2, n = 4) => {
    let out = '';
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      out += cc(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 5, 'none', `stroke="${GOLD}" stroke-width="4"`);
    }
    return out;
  };
  const spikesAt = (x, y, rad, n = 8, len = 11) => {
    let out = '';
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n;
      out += poly(
        [
          [x + Math.cos(a - 0.28) * rad, y + Math.sin(a - 0.28) * rad],
          [x + Math.cos(a) * (rad + len), y + Math.sin(a) * (rad + len)],
          [x + Math.cos(a + 0.28) * rad, y + Math.sin(a + 0.28) * rad],
        ],
        STEEL,
        EDGE
      );
    }
    return out;
  };
  if (variant === 1) {
    s += chain(cx, 154, cx, 118, 4);
    s += cc(cx, 100, 18, STEEL, EDGE);
    s += cc(cx - 6, 94, 4, '#ffffff', 'opacity=".45"');
  } else if (variant === 2) {
    s += ln(cx, 154, cx, 140, GOLD, 5);
    s += chain(cx - 4, 140, cx - 22, 110, 3);
    s += chain(cx + 4, 140, cx + 22, 110, 3);
    s += cc(cx - 22, 96, 14, GOLD, EDGE) + spikesAt(cx - 22, 96, 14, 8, 9);
    s += cc(cx + 22, 96, 14, GOLD, EDGE) + spikesAt(cx + 22, 96, 14, 8, 9);
    s += rr(cx - 9, 146, 18, 8, GOLD, 3, EDGE);
  } else {
    s += chain(cx, 154, cx, 124, 3);
    s += cc(cx, 104, 17, DARK, EDGE);
    s += spikesAt(cx, 104, 17, 10, 13);
    s += pa(`M${cx + 16} 94 Q${cx + 40} 84 ${cx + 34} 62 Q${cx + 26} 78 ${cx + 12} 86 Z`, GOLD, EDGE);
  }
  return s;
}

function whip(variant) {
  const cx = 128;
  let s = '';
  s += rr(cx - 5, 168, 10, 40, WOOD, 4, EDGE);
  s += cc(cx, 210, 7, GOLD, EDGE);
  s += rr(cx - 9, 162, 18, 8, GOLD, 3, EDGE);
  if (variant === 1) {
    s += pa(`M${cx} 162 Q${cx - 34} 136 ${cx - 16} 104 Q${cx + 2} 78 ${cx - 22} 44`, 'none', `stroke="${GOLD}" stroke-width="7" stroke-linecap="round"`);
    s += poly([[cx - 25, 44], [cx - 15, 36], [cx - 17, 50]], STEEL, EDGE);
  } else if (variant === 2) {
    s += pa(`M${cx} 162 Q${cx - 36} 132 ${cx - 14} 102 Q${cx + 6} 76 ${cx - 20} 42`, 'none', `stroke="${GOLD}" stroke-width="7" stroke-linecap="round"`);
    for (const [x, y] of [[-24, 136], [-22, 112], [-8, 88], [-16, 66], [-22, 48]]) {
      s += poly([[cx + x, y], [cx + x - 11, y - 4], [cx + x + 2, y + 7]], STEEL, EDGE);
    }
  } else {
    s += pa(`M${cx} 162 Q${cx - 34} 140 ${cx - 18} 108 Q${cx} 80 ${cx - 26} 46 Q${cx - 40} 32 ${cx - 28} 24`, 'none', `stroke="${GOLD}" stroke-width="6" stroke-linecap="round"`);
    s += pa(`M${cx} 162 Q${cx + 32} 138 ${cx + 20} 106 Q${cx + 4} 80 ${cx + 28} 52`, 'none', `stroke="${GOLD}" stroke-width="6" stroke-linecap="round"`);
    s += cc(cx - 28, 22, 5, 'url(#accent)');
    s += cc(cx + 28, 52, 5, 'url(#accent)');
  }
  return s;
}

/* ------------------------------ кирка ------------------------------ */

function pick(variant) {
  const cx = 128;
  let s = shaft(78);
  const hy = 76;
  if (variant === 1) {
    s += pa(`M${cx + 4} ${hy - 8} Q${cx + 36} ${hy - 14} ${cx + 48} ${hy + 16} Q${cx + 26} ${hy + 2} ${cx + 4} ${hy + 8} Z`, STEEL, EDGE);
    s += rr(cx - 18, hy - 4, 16, 20, GOLD, 4, EDGE);
    s += cc(cx - 22, hy + 6, 6, GOLD, EDGE);
  } else if (variant === 2) {
    s += pa(`M${cx + 4} ${hy - 8} Q${cx + 36} ${hy - 14} ${cx + 48} ${hy + 16} Q${cx + 26} ${hy + 2} ${cx + 4} ${hy + 8} Z`, STEEL, EDGE);
    s += pa(`M${cx - 4} ${hy - 8} Q${cx - 36} ${hy - 14} ${cx - 48} ${hy + 16} Q${cx - 26} ${hy + 2} ${cx - 4} ${hy + 8} Z`, STEEL, EDGE);
    s += rr(cx - 10, hy - 6, 20, 22, GOLD, 4, EDGE);
    s += cc(cx, hy + 27, 6, 'url(#accent)', EDGE);
  } else {
    s += pa(`M${cx + 4} ${hy - 6} Q${cx + 32} ${hy - 10} ${cx + 42} ${hy + 14} Q${cx + 24} ${hy} ${cx + 4} ${hy + 8} Z`, STEEL, EDGE);
    s += poly([[cx - 4, hy - 2], [cx - 24, hy - 18], [cx - 12, hy + 10]], GOLD, EDGE);
    s += rr(cx - 14, hy + 8, 12, 18, GOLD, 3, EDGE);
    s += cc(cx, hy + 30, 5, GOLD, EDGE);
  }
  return s;
}

/* ------------------------------- луки ------------------------------- */

function bow(variant, { len = 176 } = {}) {
  const cx = 128;
  const top = 128 - len / 2;
  const bottom = 128 + len / 2;
  let s = '';
  if (variant === 1) {
    s += pa(`M${cx + 14} ${top} Q${cx - 34} 128 ${cx + 14} ${bottom}`, 'none', `stroke="${WOOD}" stroke-width="11" stroke-linecap="round"`);
    s += ln(cx + 14, top + 2, cx + 14, bottom - 2, '#e8eef8', 1.6, 'stroke-opacity=".8"');
    s += rr(cx - 22, 112, 20, 32, DARK, 4, EDGE);
    s += ln(cx - 22, 120, cx - 2, 118, GOLD, 3);
    s += ln(cx - 22, 136, cx - 2, 134, GOLD, 3);
  } else if (variant === 2) {
    s += pa(`M${cx + 24} ${top} Q${cx + 6} ${top + 28} ${cx + 10} ${top + 50} Q${cx - 42} 128 ${cx + 10} ${bottom - 50} Q${cx + 6} ${bottom - 28} ${cx + 24} ${bottom}`, 'none', `stroke="${GOLD}" stroke-width="12" stroke-linecap="round"`);
    s += ln(cx + 24, top, cx + 24, bottom, '#fff3c8', 1.6, 'stroke-opacity=".85"');
    s += rr(cx - 20, 108, 22, 40, DARK, 5, EDGE);
    s += rr(cx - 16, 112, 8, 32, GOLD, 3);
    s += cc(cx + 10, top + 50, 5, 'url(#accent)');
    s += cc(cx + 10, bottom - 50, 5, 'url(#accent)');
  } else {
    s += pa(`M${cx + 16} ${top} Q${cx - 44} 128 ${cx + 16} ${bottom}`, 'none', `stroke="${WOOD}" stroke-width="10" stroke-linecap="round"`);
    s += ln(cx + 16, top + 3, cx + 16, bottom - 3, '#d8ccff', 1.6, 'stroke-opacity=".8"');
    s += poly([[cx + 16, top - 2], [cx + 30, top - 14], [cx + 22, top + 10]], STEEL, EDGE);
    s += poly([[cx + 16, bottom + 2], [cx + 30, bottom + 14], [cx + 22, bottom - 10]], STEEL, EDGE);
    s += rr(cx - 24, 110, 20, 36, DARK, 4, EDGE);
    s += cc(cx - 14, 128, 7, 'url(#accent)', EDGE);
  }
  return s;
}

/* ------------------------------ арбалеты ------------------------------ */

function crossbow(variant, { size = 1 } = {}) {
  const cx = 128;
  const top = 128 - 78 * size;
  const bottom = 128 + 78 * size;
  let s = '';
  s += rr(cx - 6, top + 10, 12, bottom - top - 10, WOOD, 4, EDGE);
  s += rr(cx - 10, bottom - 14, 20, 10, GOLD, 3, EDGE);
  // Спусковой крючок и приклад.
  s += pa(`M${cx - 6} ${bottom - 22} Q${cx - 18} ${bottom - 14} ${cx - 12} ${bottom - 6}`, 'none', `stroke="${GOLD}" stroke-width="4" stroke-linecap="round"`);
  const by = top + 12;
  if (variant === 1) {
    s += pa(`M${cx - 48} ${by + 8} Q${cx} ${by - 26} ${cx + 48} ${by + 8}`, 'none', `stroke="${GOLD}" stroke-width="8" stroke-linecap="round"`);
    s += ln(cx - 48, by + 8, cx, by + 34, '#e8eef8', 1.6);
    s += ln(cx + 48, by + 8, cx, by + 34, '#e8eef8', 1.6);
    s += ln(cx, by - 22, cx, by + 42, STEEL, 4);
    s += poly([[cx - 5, by - 30], [cx + 5, by - 30], [cx, by - 44]], STEEL, EDGE);
  } else if (variant === 2) {
    s += pa(`M${cx - 52} ${by + 10} Q${cx} ${by - 34} ${cx + 52} ${by + 10}`, 'none', `stroke="${GOLD}" stroke-width="10" stroke-linecap="round"`);
    s += pa(`M${cx - 44} ${by + 16} Q${cx} ${by - 18} ${cx + 44} ${by + 16}`, 'none', `stroke="${DARK}" stroke-width="5" stroke-linecap="round"`);
    s += ln(cx - 52, by + 10, cx, by + 36, '#fff3c8', 1.6);
    s += ln(cx + 52, by + 10, cx, by + 36, '#fff3c8', 1.6);
    s += ln(cx, by - 26, cx, by + 44, STEEL, 5);
    s += poly([[cx - 6, by - 34], [cx + 6, by - 34], [cx, by - 50]], STEEL, EDGE);
    s += rr(cx - 9, top + 30, 18, 9, GOLD, 3, EDGE);
  } else {
    s += pa(`M${cx - 46} ${by + 8} Q${cx} ${by - 28} ${cx + 46} ${by + 8}`, 'none', `stroke="${GOLD}" stroke-width="8" stroke-linecap="round"`);
    s += ln(cx - 46, by + 8, cx, by + 34, '#d8ccff', 1.6);
    s += ln(cx + 46, by + 8, cx, by + 34, '#d8ccff', 1.6);
    s += ln(cx, by - 22, cx, by + 42, STEEL, 4);
    s += poly([[cx - 5, by - 30], [cx + 5, by - 30], [cx, by - 44]], STEEL, EDGE);
    // Барабан/крюк.
    s += cc(cx + 4, top + 54, 12, DARK, EDGE);
    s += cc(cx + 4, top + 54, 5, GOLD);
    for (let i = 0; i < 4; i++) {
      const a = (Math.PI / 2) * i + 0.4;
      s += ln(cx + 4 + Math.cos(a) * 7, top + 54 + Math.sin(a) * 7, cx + 4 + Math.cos(a) * 12, top + 54 + Math.sin(a) * 12, GOLD, 2);
    }
    s += pa(`M${cx - 6} ${top + 36} Q${cx - 24} ${top + 32} ${cx - 18} ${top + 20} Q${cx - 10} ${top + 28} ${cx - 6} ${top + 28} Z`, STEEL, EDGE);
  }
  return s;
}

/* ------------------------------ праща ------------------------------ */

function sling(variant) {
  const cx = 128;
  let s = '';
  if (variant === 1) {
    s += pa(`M${cx - 16} 52 Q${cx - 42} 128 ${cx - 16} 204`, 'none', `stroke="${WOOD}" stroke-width="7" stroke-linecap="round"`);
    s += pa(`M${cx + 16} 52 Q${cx + 42} 128 ${cx + 16} 204`, 'none', `stroke="${WOOD}" stroke-width="7" stroke-linecap="round"`);
    s += el(cx, 128, 30, 18, DARK, EDGE);
    s += cc(cx, 128, 12, STEEL, EDGE);
    s += cc(cx - 4, 124, 3, '#ffffff', 'opacity=".5"');
    s += rr(cx - 19, 44, 38, 12, GOLD, 5, EDGE);
  } else if (variant === 2) {
    s += pa(`M${cx} 44 Q${cx - 38} 96 ${cx - 12} 128 Q${cx + 24} 162 ${cx} 212`, 'none', `stroke="${GOLD}" stroke-width="7" stroke-linecap="round"`);
    s += el(cx - 8, 168, 26, 18, DARK, EDGE);
    s += cc(cx - 8, 168, 12, STEEL, EDGE);
    s += el(cx + 8, 78, 20, 14, DARK, EDGE);
    s += cc(cx + 8, 78, 9, GOLD, EDGE);
    s += ln(cx - 22, 166, cx + 6, 168, GOLD, 3);
  } else {
    // Посох-праща: палка с петлёй и камнем.
    s += rr(cx - 5, 48, 10, 176, WOOD, 4, EDGE);
    s += cc(cx, 46, 9, GOLD, EDGE);
    s += pa(`M${cx + 4} 66 Q${cx + 44} 78 ${cx + 38} 126 Q${cx + 28} 100 ${cx + 4} 96 Z`, 'none', `stroke="${GOLD}" stroke-width="6" stroke-linecap="round"`);
    s += cc(cx + 38, 134, 13, STEEL, EDGE);
    s += cc(cx + 34, 130, 3, '#ffffff', 'opacity=".5"');
    s += rr(cx - 10, 140, 20, 8, GOLD, 3, EDGE);
  }
  return s;
}

/* --------------------------- духовая трубка --------------------------- */

function blowgun(variant) {
  const cx = 128;
  let s = '';
  if (variant === 1) {
    s += rr(cx - 4, 42, 8, 168, DARK, 4, EDGE);
    s += rr(cx - 6, 48, 12, 14, GOLD, 3, EDGE);
    s += rr(cx - 7, 196, 14, 16, WOOD, 4, EDGE);
    s += rr(cx - 2, 60, 4, 130, '#ffffff', 2, 'opacity=".18"');
  } else if (variant === 2) {
    s += rr(cx - 4, 30, 8, 190, WOOD, 4, EDGE);
    for (const y of [44, 80, 116, 152, 188]) s += rr(cx - 7, y, 14, 7, GOLD, 3, EDGE);
    s += rr(cx - 7, 204, 14, 16, DARK, 4, EDGE);
    s += rr(cx - 2, 38, 4, 160, '#ffffff', 2, 'opacity=".18"');
    s += cc(cx, 26, 7, 'url(#accent)', EDGE);
  } else {
    s += pa(`M${cx - 5} 208 Q${cx - 12} 160 ${cx - 4} 120 Q${cx + 8} 78 ${cx - 2} 38 L${cx + 6} 38 Q${cx + 14} 80 ${cx + 2} 122 Q${cx - 4} 162 ${cx + 5} 208 Z`, DARK, EDGE);
    s += rr(cx - 8, 196, 16, 18, WOOD, 4, EDGE);
    s += rr(cx - 7, 44, 16, 12, GOLD, 4, EDGE);
    s += rr(cx - 10, 130, 20, 8, GOLD, 3, EDGE);
  }
  return s;
}

/* ------------------------------ рендер ------------------------------ */

const RENDER = {
  sword,
  axe,
  hammer,
  mace,
  club,
  glaive: (v) => glaive(v),
  halberd: (v) => halberd(v),
  pike: (v) => pike(v),
  lance: (v) => lance(v),
  spear: (v) => spear(v),
  trident: (v) => trident(v),
  javelin: (v) => javelin(v),
  staff: (v) => staff(v),
  dagger: (v) => dagger(v),
  dart: (v) => dart(v),
  flail: (v) => flail(v),
  whip: (v) => whip(v),
  pick: (v) => pick(v),
  bow: (v, o) => bow(v, o),
  crossbow: (v, o) => crossbow(v, o),
  sling: (v) => sling(v),
  blowgun: (v) => blowgun(v),
};

const LIST = [
  ['Battleaxe', 'axe', { len: 118, head: 30 }],
  ['Flail', 'flail', {}],
  ['Glaive', 'glaive', {}],
  ['Greataxe', 'axe', { len: 136, head: 38 }],
  ['Greatsword', 'sword', { len: 146, w: 16 }],
  ['Halberd', 'halberd', {}],
  ['Lance', 'lance', {}],
  ['Longsword', 'sword', { len: 128, w: 11 }],
  ['Maul', 'hammer', { len: 142, size: 1.25 }],
  ['Morningstar', 'mace', { spikes: true }],
  ['Pike', 'pike', {}],
  ['Rapier', 'sword', { len: 132, w: 5, style: 'rapier' }],
  ['Scimitar', 'sword', { len: 118, w: 12, curve: 12 }],
  ['Shortsword', 'sword', { len: 98, w: 10 }],
  ['Trident', 'trident', {}],
  ['War Pick', 'pick', {}],
  ['Warhammer', 'hammer', { len: 118, size: 1 }],
  ['Whip', 'whip', {}],
  ['Blowgun', 'blowgun', {}],
  ['Hand Crossbow', 'crossbow', { size: 0.75 }],
  ['Heavy Crossbow', 'crossbow', { size: 1.15 }],
  ['Longbow', 'bow', { len: 176 }],
  ['Club', 'club', { thick: 1 }],
  ['Dagger', 'dagger', {}],
  ['Greatclub', 'club', { thick: 1.3 }],
  ['Handaxe', 'axe', { len: 92, head: 24 }],
  ['Javelin', 'javelin', {}],
  ['Light Hammer', 'hammer', { len: 96, size: 0.78 }],
  ['Mace', 'mace', { spikes: false }],
  ['Quarterstaff', 'staff', {}],
  ['Sickle', 'sword', { style: 'sickle' }],
  ['Spear', 'spear', {}],
  ['Dart', 'dart', {}],
  ['Light Crossbow', 'crossbow', { size: 0.95 }],
  ['Shortbow', 'bow', { len: 136 }],
  ['Sling', 'sling', {}],
];

const VERTICAL = new Set(['bow', 'crossbow', 'sling', 'blowgun']);

const slugify = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

mkdirSync(OUT, { recursive: true });
let count = 0;
for (const [name, kind, opts] of LIST) {
  const slug = slugify(name);
  for (const v of [1, 2, 3]) {
    const body = RENDER[kind](v, opts);
    const deg = VERTICAL.has(kind) ? (v === 1 ? 0 : v === 2 ? 10 : -10) : 45;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">` +
      defs(v) +
      frame() +
      wrap(body, deg) +
      `</svg>\n`;
    writeFileSync(resolve(OUT, `${slug}-${v}.svg`), svg, 'utf8');
    count++;
  }
}
console.log(`Записано ${count} иконок (${LIST.length} типов × 3) → ${OUT}`);
