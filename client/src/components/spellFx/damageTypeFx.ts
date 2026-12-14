import * as THREE from 'three';
import { ARCANE_COLOR, damageTypeColor } from '../../lib/damageColors';
import { canvasTexture, glowTex, ringTex, shockTex, smokeTex, sparkTex } from './textures';

/**
 * Базовые визуалы способностей по типу урона (огонь, холод, молния…).
 * Процедурные спрайты/линии без внешних ассетов; используются в лаборатории
 * `?dmgfx-lab` и далее в `SpellFxOverlay` для способностей монстров.
 */

export type DamageFxFamily =
  | 'fire'
  | 'cold'
  | 'lightning'
  | 'acid'
  | 'poison'
  | 'necrotic'
  | 'radiant'
  | 'thunder'
  | 'psychic'
  | 'force'
  | 'bludgeoning'
  | 'piercing'
  | 'slashing';

export interface DamageTypeTheme {
  key: DamageFxFamily;
  family: DamageFxFamily;
  color: string;
  accent: string;
}

const BASE: { key: DamageFxFamily; accent: string }[] = [
  { key: 'fire', accent: '#ffd166' },
  { key: 'cold', accent: '#d9f6ff' },
  { key: 'lightning', accent: '#fff7c2' },
  { key: 'acid', accent: '#d8ff8a' },
  { key: 'poison', accent: '#b48cff' },
  { key: 'necrotic', accent: '#5b21b6' },
  { key: 'radiant', accent: '#fff7cc' },
  { key: 'thunder', accent: '#9fc4ff' },
  { key: 'psychic', accent: '#c084fc' },
  { key: 'force', accent: '#e0edff' },
  { key: 'bludgeoning', accent: '#8a7a68' },
  { key: 'piercing', accent: '#ffd6d6' },
  { key: 'slashing', accent: '#ffdada' },
];

export const DAMAGE_FX_TYPES: DamageTypeTheme[] = BASE.map(({ key, accent }) => ({
  key,
  family: key,
  color: damageTypeColor(key) ?? ARCANE_COLOR,
  accent,
}));

const ALIASES: Record<string, DamageFxFamily> = {
  magicalBludgeoning: 'bludgeoning',
  magicalPiercing: 'piercing',
  magicalSlashing: 'slashing',
};

const THEMES = new Map<string, DamageTypeTheme>(DAMAGE_FX_TYPES.map((theme) => [theme.key, theme]));

export function damageFxTheme(type: string | undefined): DamageTypeTheme {
  const key = type ? (ALIASES[type] ?? type) : '';
  return THEMES.get(key) ?? {
    key: 'force',
    family: 'force',
    color: ARCANE_COLOR,
    accent: '#e0edff',
  };
}

/** Контекст кадра: мировые точки → экран; радиусы — в мировых px (как у SpellFxOverlay). */
export interface DamageFxCtx {
  dt: number;
  scale: number;
  project: (p: { x: number; y: number }) => { x: number; y: number };
  from: { x: number; y: number };
  to: { x: number; y: number };
  radius?: number;
  /** Изгиб снаряда, мировые px. */
  arc?: number;
}

export interface DamageFxVisual {
  group: THREE.Group;
  update: (t: number, ctx: DamageFxCtx) => void;
  dispose: () => void;
}

// ── Процедурные текстуры (общие для всех типов) ───────────────────────────────

const flameBlobTex = canvasTexture((ctx) => {
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,246,214,0.98)');
  g.addColorStop(0.52, 'rgba(255,190,96,0.9)');
  g.addColorStop(0.82, 'rgba(255,110,36,0.55)');
  g.addColorStop(1, 'rgba(255,72,16,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
});

const shardTex = canvasTexture((ctx) => {
  const g = ctx.createLinearGradient(0, 8, 0, 120);
  g.addColorStop(0, 'rgba(255,255,255,0.98)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.72)');
  g.addColorStop(1, 'rgba(255,255,255,0.08)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(64, 4);
  ctx.lineTo(94, 64);
  ctx.lineTo(64, 124);
  ctx.lineTo(34, 64);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 2;
  ctx.stroke();
});

const dropTex = canvasTexture((ctx) => {
  const g = ctx.createRadialGradient(64, 72, 4, 64, 72, 54);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.82)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(64, 10);
  ctx.bezierCurveTo(104, 62, 112, 110, 64, 120);
  ctx.bezierCurveTo(16, 110, 24, 62, 64, 10);
  ctx.closePath();
  ctx.fill();
});

const slashTex = canvasTexture((ctx) => {
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = `rgba(255,255,255,${0.75 - i * 0.22})`;
    ctx.lineWidth = 10 - i * 3;
    ctx.beginPath();
    ctx.arc(64, 88, 58 - i * 4, -1.95, -0.55);
    ctx.stroke();
  }
});

const bubbleTex = canvasTexture((ctx) => {
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(64, 64, 46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.24)';
  ctx.beginPath();
  ctx.arc(64, 64, 42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(48, 46, 9, 0, Math.PI * 2);
  ctx.fill();
});

const hexTex = canvasTexture((ctx) => {
  ctx.strokeStyle = 'rgba(255,255,255,0.96)';
  ctx.lineWidth = 5;
  ctx.shadowColor = 'rgba(255,255,255,0.85)';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    const x = 64 + Math.cos(a) * 52;
    const y = 64 + Math.sin(a) * 52;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
});

const debrisTex = canvasTexture((ctx) => {
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.moveTo(18, 34);
  ctx.lineTo(96, 16);
  ctx.lineTo(116, 78);
  ctx.lineTo(58, 116);
  ctx.lineTo(10, 88);
  ctx.closePath();
  ctx.fill();
});

const needleTex = canvasTexture((ctx) => {
  const g = ctx.createLinearGradient(0, 64, 128, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.72, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,1)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, 64 - 10);
  ctx.lineTo(118, 64 - 2);
  ctx.lineTo(128, 64);
  ctx.lineTo(118, 64 + 2);
  ctx.lineTo(0, 64 + 10);
  ctx.closePath();
  ctx.fill();
});

// ── Общие хелперы ─────────────────────────────────────────────────────────────

const PLANE = new THREE.PlaneGeometry(1, 1);
type SpriteMesh = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

function sprite(tex: THREE.Texture, color: string, additive = true): SpriteMesh {
  const material = new THREE.MeshBasicMaterial({
    map: tex,
    color,
    transparent: true,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: false,
    depthTest: false,
  });
  const mesh = new THREE.Mesh(PLANE, material);
  mesh.frustumCulled = false;
  return mesh;
}

function opacityOf(mesh: SpriteMesh, opacity: number): void {
  mesh.material.opacity = Math.max(0, Math.min(1, opacity));
  mesh.visible = opacity > 0.01;
}

function makeRand(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 4294967296;
  };
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeOut = (p: number) => 1 - Math.pow(1 - p, 2);
const easeExpo = (p: number) => (p >= 1 ? 1 : 1 - Math.pow(2, -9 * p));

// ── Точечные частицы (аналитически от t — детерминированно и без состояния) ───

type PointMode = 'sparks' | 'embers' | 'motes' | 'bubbles' | 'dust';

interface PointSpec {
  angle: number;
  dist: number;
  delay: number;
  rise: number;
  wobble: number;
  size: number;
}

interface PointCloud {
  points: THREE.Points;
  material: THREE.PointsMaterial;
  positions: Float32Array;
  specs: PointSpec[];
}

function pointCloud(seed: string, count: number, color: string, size: number): PointCloud {
  const rand = makeRand(seed);
  const positions = new Float32Array(count * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    map: sparkTex,
    color,
    size,
    sizeAttenuation: false,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  const specs: PointSpec[] = Array.from({ length: count }, () => ({
    angle: rand() * Math.PI * 2,
    dist: 0.35 + rand() * 0.85,
    delay: rand() * 0.2,
    rise: 0.35 + rand() * 0.9,
    wobble: rand() * Math.PI * 2,
    size: 0.6 + rand() * 0.8,
  }));
  return { points, material, positions, specs };
}

function updatePoints(cloud: PointCloud, mode: PointMode, t: number, center: { x: number; y: number }, radius: number): void {
  const { positions, specs } = cloud;
  const r = radius;
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i]!;
    const p = clamp01((t - s.delay) / (1 - s.delay));
    const a = s.angle;
    const e = easeOut(p);
    let x = center.x;
    let y = center.y;
    if (mode === 'sparks') {
      x += Math.cos(a) * s.dist * r * e;
      y += Math.sin(a) * s.dist * r * e;
    } else if (mode === 'embers') {
      const spread = r * s.dist * (0.15 + 0.55 * e);
      x += Math.cos(a) * spread + Math.sin(p * 7 + s.wobble) * r * 0.05;
      y += Math.sin(a) * spread * 0.45 - s.rise * r * p;
    } else if (mode === 'motes') {
      x += Math.cos(a) * s.dist * r * 0.75 * e + Math.sin(p * 4 + s.wobble) * r * 0.08;
      y += Math.sin(a) * s.dist * r * 0.5 * e - s.rise * r * 0.45 * p;
    } else if (mode === 'bubbles') {
      x += Math.cos(a) * s.dist * r * 0.5 + Math.sin(p * 8 + s.wobble) * r * 0.1;
      y += Math.sin(a) * s.dist * r * 0.35 - s.rise * r * 0.9 * p;
    } else {
      const spread = r * s.dist * (0.25 + 0.6 * e);
      x += Math.cos(a) * spread;
      y += Math.sin(a) * spread * 0.55 - s.rise * r * 0.2 * p;
    }
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = 0.4;
  }
  (cloud.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
}

// ── Летящие спрайты (осколки, капли, обломки, пузыри) ─────────────────────────

interface FlyItem {
  mesh: SpriteMesh;
  angle: number;
  dist: number;
  delay: number;
  rise: number;
  fall: number;
  spin: number;
  size: number;
}

function flyItems(
  seed: string,
  count: number,
  tex: THREE.Texture,
  color: string,
  opts: { additive?: boolean; size?: number; dist?: number; fall?: number; spin?: number } = {}
): FlyItem[] {
  const rand = makeRand(seed);
  const items: FlyItem[] = [];
  for (let i = 0; i < count; i++) {
    const mesh = sprite(tex, color, opts.additive ?? true);
    items.push({
      mesh,
      angle: (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.5,
      dist: (opts.dist ?? 1.1) * (0.65 + rand() * 0.55),
      delay: rand() * 0.08,
      rise: 0.25 + rand() * 0.55,
      fall: (opts.fall ?? 0) * (0.7 + rand() * 0.5),
      spin: (rand() - 0.5) * (opts.spin ?? 4),
      size: (opts.size ?? 0.2) * (0.7 + rand() * 0.6),
    });
  }
  return items;
}

function updateFly(items: FlyItem[], t: number, center: { x: number; y: number }, radius: number, scale: number): void {
  for (const item of items) {
    const p = clamp01((t - item.delay) / (1 - item.delay));
    const e = easeOut(p);
    const x = center.x + Math.cos(item.angle) * item.dist * radius * e;
    const y = center.y + Math.sin(item.angle) * item.dist * radius * e * 0.75 - item.rise * radius * p * 0.4 + item.fall * radius * p * p;
    const size = item.size * radius * scale * (0.55 + 0.45 * Math.sin(Math.min(1, p * 1.6) * Math.PI));
    item.mesh.position.set(x, y, 0.55);
    item.mesh.scale.set(size, size * 1.25, 1);
    item.mesh.rotation.z = item.spin * p;
    opacityOf(item.mesh, Math.sin(Math.min(1, p * 1.1) * Math.PI) * 0.95);
  }
}

// ── Линии (лучи, молнии, иглы, полосы) ────────────────────────────────────────

type LineKind = 'rays' | 'bolts' | 'streaks' | 'needles';

interface LineItem {
  line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  delay: number;
  phase: number;
  alpha: number;
}

function lineItems(seed: string, kind: LineKind, count: number, color: string, alpha = 1): LineItem[] {
  const rand = makeRand(seed);
  const items: LineItem[] = [];
  const layers = kind === 'bolts' || kind === 'needles' ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.28;
    for (let layer = 0; layer < layers; layer++) {
      const points: THREE.Vector3[] = [];
      if (kind === 'bolts') {
        const segments = 6;
        const bend = (rand() - 0.5) * 0.35;
        for (let k = 0; k <= segments; k++) {
          const u = 0.12 + (k / segments) * 0.95;
          const side = (k === 0 || k === segments ? 0 : (rand() - 0.5) * 0.3 + bend * Math.sin(k)) * 0.6;
          points.push(
            new THREE.Vector3(
              Math.cos(angle) * u - Math.sin(angle) * side,
              Math.sin(angle) * u + Math.cos(angle) * side,
              0
            )
          );
        }
      } else if (kind === 'rays') {
        for (let k = 0; k <= 3; k++) {
          const u = 0.16 + (k / 3) * 0.92;
          points.push(new THREE.Vector3(Math.cos(angle) * u, Math.sin(angle) * u, 0));
        }
      } else if (kind === 'needles') {
        const offset = layer === 0 ? 0 : 0.16;
        const nx = -Math.sin(angle) * offset;
        const ny = Math.cos(angle) * offset;
        points.push(new THREE.Vector3(-Math.cos(angle) * 1.15 + nx, -Math.sin(angle) * 1.15 + ny, 0));
        points.push(new THREE.Vector3(Math.cos(angle) * 1.15 + nx, Math.sin(angle) * 1.15 + ny, 0));
      } else {
        for (let k = 0; k <= 1; k++) {
          const u = 0.55 + k * 0.55;
          points.push(new THREE.Vector3(Math.cos(angle) * u, Math.sin(angle) * u, 0));
        }
      }
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const material = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      });
      const line = new THREE.Line(geometry, material);
      line.frustumCulled = false;
      items.push({
        line,
        delay: rand() * 0.08,
        phase: rand() * 9,
        alpha: alpha * (kind === 'bolts' ? 0.85 + rand() * 0.25 : 0.65 + rand() * 0.35) * (layer > 0 ? 0.75 : 1),
      });
    }
  }
  return items;
}

function updateLines(items: LineItem[], kind: LineKind, t: number, center: { x: number; y: number }, radius: number): void {
  for (const item of items) {
    const p = clamp01((t - item.delay) / (1 - item.delay));
    let grow: number;
    let fade: number;
    if (kind === 'needles') {
      grow = easeExpo(Math.min(1, p * 2.4));
      fade = p < 0.55 ? 1 : Math.max(0, 1 - (p - 0.55) / 0.45);
    } else if (kind === 'rays') {
      grow = easeOut(Math.min(1, p * 1.3));
      fade = Math.max(0, 1 - p * 1.05);
    } else if (kind === 'bolts') {
      grow = easeOut(Math.min(1, p * 1.6));
      fade = (p < 0.72 ? 1 : Math.max(0, 1 - (p - 0.72) / 0.28)) * (0.7 + 0.3 * Math.sin(t * 58 + item.phase));
    } else {
      grow = easeOut(p);
      fade = Math.max(0, 1 - p * 1.15);
    }
    item.line.position.set(center.x, center.y, 0.5);
    item.line.scale.setScalar(radius * grow);
    item.line.material.opacity = clamp01(fade * item.alpha);
    item.line.visible = item.line.material.opacity > 0.01;
  }
}

// ── Планы всплеска/попадания по типам урона ──────────────────────────────────

interface RingSpec {
  tex: THREE.Texture;
  color: string;
  delay: number;
  from: number;
  to: number;
  alpha: number;
  spin?: number;
}

interface BodySpec {
  tex: THREE.Texture;
  color: string;
  size: number;
  opacity: number;
  additive?: boolean;
  delay?: number;
  rise?: number;
  spin?: number;
}

interface ImpactPlan {
  bodies?: BodySpec[];
  glow?: { color: string; size: number; opacity: number };
  rings?: RingSpec[];
  lines?: { kind: LineKind; color: string; count: number; alpha?: number };
  points?: { mode: PointMode; color: string; count: number; size: number; opacity: number };
  fly?: { tex: THREE.Texture; color: string; count: number; size: number; dist?: number; fall?: number; spin?: number; additive?: boolean };
  flash?: { color: string; size: number };
}

function impactPlan(theme: DamageTypeTheme): ImpactPlan {
  const c = theme.color;
  const a = theme.accent;
  switch (theme.family) {
    case 'fire':
      return {
        bodies: [
          { tex: flameBlobTex, color: c, size: 1.3, opacity: 1, delay: 0, spin: 0.5 },
          { tex: flameBlobTex, color: a, size: 0.8, opacity: 0.8, delay: 0.08, spin: -0.8 },
        ],
        glow: { color: '#fff0cc', size: 1.05, opacity: 1 },
        rings: [{ tex: ringTex, color: c, delay: 0, from: 0.25, to: 1.3, alpha: 0.7 }],
        points: { mode: 'embers', color: '#ffb347', count: 34, size: 11, opacity: 1 },
      };
    case 'cold':
      return {
        bodies: [{ tex: smokeTex, color: '#bfeaff', size: 1.2, opacity: 0.45, additive: false, delay: 0.05 }],
        glow: { color: '#e6f8ff', size: 1.15, opacity: 1 },
        rings: [
          { tex: ringTex, color: '#bfeaff', delay: 0, from: 0.2, to: 1.2, alpha: 0.9 },
          { tex: ringTex, color: '#8fd8ff', delay: 0.12, from: 0.15, to: 1.45, alpha: 0.55 },
        ],
        fly: { tex: shardTex, color: '#d6f5ff', count: 14, size: 0.32, dist: 1.5, spin: 3.5 },
        points: { mode: 'motes', color: '#e6f8ff', count: 22, size: 8, opacity: 0.95 },
      };
    case 'lightning':
      return {
        glow: { color: '#fffde8', size: 1.45, opacity: 1 },
        flash: { color: '#ffffff', size: 2.0 },
        rings: [{ tex: ringTex, color: a, delay: 0.03, from: 0.2, to: 1.15, alpha: 0.55 }],
        lines: { kind: 'bolts', color: a, count: 8, alpha: 1 },
        points: { mode: 'sparks', color: '#ffe86b', count: 30, size: 10, opacity: 1 },
      };
    case 'acid':
      return {
        bodies: [{ tex: smokeTex, color: c, size: 1.25, opacity: 0.5, additive: false, delay: 0.08 }],
        glow: { color: a, size: 1.15, opacity: 1 },
        rings: [
          { tex: ringTex, color: c, delay: 0, from: 0.25, to: 1.25, alpha: 0.85 },
          { tex: bubbleTex, color: a, delay: 0.1, from: 0.2, to: 1.1, alpha: 0.6, spin: 1.2 },
        ],
        fly: { tex: dropTex, color: a, count: 17, size: 0.27, dist: 1.5, fall: 0.75, spin: 1.8 },
        points: { mode: 'bubbles', color: a, count: 20, size: 9, opacity: 1 },
      };
    case 'poison':
      return {
        bodies: [
          { tex: smokeTex, color: c, size: 1.35, opacity: 0.62, additive: false, delay: 0, spin: 0.4 },
          { tex: smokeTex, color: a, size: 1.05, opacity: 0.46, additive: false, delay: 0.1, spin: -0.5 },
        ],
        glow: { color: '#a8f08e', size: 1.05, opacity: 0.9 },
        rings: [{ tex: bubbleTex, color: a, delay: 0.06, from: 0.2, to: 1.2, alpha: 0.65, spin: 1.5 }],
        fly: { tex: bubbleTex, color: '#c6f59a', count: 10, size: 0.23, dist: 1.15, spin: 1, additive: false },
        points: { mode: 'bubbles', color: a, count: 26, size: 10, opacity: 1 },
      };
    case 'necrotic':
      return {
        bodies: [
          { tex: smokeTex, color: '#4c1d95', size: 1.35, opacity: 0.7, additive: false, delay: 0, spin: 0.35 },
          { tex: smokeTex, color: a, size: 1.05, opacity: 0.55, additive: false, delay: 0.08, spin: -0.5 },
        ],
        glow: { color: '#d8b4fe', size: 1.05, opacity: 0.95 },
        rings: [{ tex: ringTex, color: c, delay: 0, from: 0.2, to: 1.25, alpha: 0.75 }],
        lines: { kind: 'streaks', color: '#d8b4fe', count: 12, alpha: 0.85 },
        points: { mode: 'embers', color: '#d8b4fe', count: 26, size: 9, opacity: 0.95 },
      };
    case 'radiant':
      return {
        glow: { color: '#fff7cc', size: 1.5, opacity: 1 },
        flash: { color: '#ffffff', size: 2.1 },
        rings: [
          { tex: ringTex, color: a, delay: 0, from: 0.2, to: 1.4, alpha: 0.95 },
          { tex: ringTex, color: c, delay: 0.1, from: 0.15, to: 1.15, alpha: 0.55 },
        ],
        lines: { kind: 'rays', color: a, count: 16, alpha: 1 },
        points: { mode: 'motes', color: '#ffe6a3', count: 26, size: 9, opacity: 1 },
      };
    case 'thunder':
      return {
        glow: { color: '#eaf3ff', size: 1.35, opacity: 1 },
        flash: { color: '#ffffff', size: 1.9 },
        rings: [
          { tex: shockTex, color: c, delay: 0, from: 0.15, to: 1.4, alpha: 0.95 },
          { tex: shockTex, color: a, delay: 0.12, from: 0.1, to: 1.65, alpha: 0.6 },
        ],
        lines: { kind: 'streaks', color: '#eaf3ff', count: 14, alpha: 0.9 },
        points: { mode: 'sparks', color: '#dbe9ff', count: 20, size: 9, opacity: 0.95 },
      };
    case 'psychic':
      return {
        bodies: [{ tex: smokeTex, color: a, size: 1.2, opacity: 0.3, additive: false, delay: 0.08 }],
        glow: { color: '#ff9ee0', size: 1.15, opacity: 0.95 },
        rings: [
          { tex: ringTex, color: c, delay: 0, from: 0.15, to: 1.3, alpha: 0.85, spin: 1.2 },
          { tex: ringTex, color: a, delay: 0.14, from: 0.12, to: 1.5, alpha: 0.7, spin: -1.4 },
          { tex: ringTex, color: '#ffd0f0', delay: 0.28, from: 0.1, to: 1.2, alpha: 0.45, spin: 0.8 },
        ],
        points: { mode: 'motes', color: '#ff9ee0', count: 22, size: 8, opacity: 0.95 },
      };
    case 'force':
      return {
        glow: { color: '#e0edff', size: 1.25, opacity: 1 },
        rings: [
          { tex: ringTex, color: c, delay: 0, from: 0.2, to: 1.25, alpha: 0.9 },
          { tex: hexTex, color: a, delay: 0.06, from: 0.15, to: 1.2, alpha: 0.8, spin: 0.6 },
        ],
        lines: { kind: 'streaks', color: a, count: 10, alpha: 0.85 },
        points: { mode: 'sparks', color: '#8fb7ff', count: 16, size: 8, opacity: 0.95 },
      };
    case 'bludgeoning':
      return {
        bodies: [
          { tex: smokeTex, color: '#9a8874', size: 1.35, opacity: 0.55, additive: false, delay: 0, spin: 0.3 },
          { tex: smokeTex, color: a, size: 1.05, opacity: 0.42, additive: false, delay: 0.1, spin: -0.4 },
        ],
        glow: { color: '#ffd9a8', size: 0.85, opacity: 0.8 },
        rings: [{ tex: ringTex, color: c, delay: 0, from: 0.2, to: 1.1, alpha: 0.6 }],
        fly: { tex: debrisTex, color: '#c9b8a3', count: 11, size: 0.24, dist: 1.4, fall: 0.9, spin: 5, additive: false },
        points: { mode: 'dust', color: '#c9b8a3', count: 28, size: 14, opacity: 0.75 },
      };
    case 'piercing':
      return {
        glow: { color: '#fff2f2', size: 0.95, opacity: 1 },
        rings: [{ tex: ringTex, color: a, delay: 0.02, from: 0.1, to: 0.85, alpha: 0.6 }],
        lines: { kind: 'needles', color: '#fff5f5', count: 7, alpha: 1 },
        points: { mode: 'sparks', color: c, count: 14, size: 8, opacity: 0.9 },
      };
    case 'slashing':
      return {
        bodies: [
          { tex: slashTex, color: '#ffe4e4', size: 1.65, opacity: 1, delay: 0, spin: 2.2 },
          { tex: slashTex, color: c, size: 1.4, opacity: 0.85, delay: 0.08, spin: 5.1 },
          { tex: slashTex, color: a, size: 1.15, opacity: 0.7, delay: 0.15, spin: 8.3 },
        ],
        glow: { color: '#ffdada', size: 0.8, opacity: 0.85 },
        rings: [{ tex: ringTex, color: c, delay: 0.02, from: 0.15, to: 1.05, alpha: 0.5 }],
        points: { mode: 'sparks', color: '#ffd6d6', count: 16, size: 8, opacity: 0.9 },
      };
  }
  return {};
}

export function createDamageImpactVisual(type: string): DamageFxVisual {
  const theme = damageFxTheme(type);
  const plan = impactPlan(theme);
  const group = new THREE.Group();

  const glow = plan.glow ? sprite(glowTex, plan.glow.color) : null;
  if (glow) group.add(glow);
  const flash = plan.flash ? sprite(glowTex, plan.flash.color) : null;
  if (flash) group.add(flash);

  const bodies = (plan.bodies ?? []).map((spec) => {
    const mesh = sprite(spec.tex, spec.color, spec.additive ?? true);
    group.add(mesh);
    return { mesh, spec };
  });

  const rings = (plan.rings ?? []).map((spec) => {
    const mesh = sprite(spec.tex, spec.color);
    group.add(mesh);
    return { mesh, spec };
  });

  const lines = plan.lines ? lineItems(`${theme.family}:${plan.lines.kind}`, plan.lines.kind, plan.lines.count, plan.lines.color, plan.lines.alpha) : [];
  for (const item of lines) group.add(item.line);

  const points = plan.points ? pointCloud(`${theme.family}:points`, plan.points.count, plan.points.color, plan.points.size) : null;
  if (points) group.add(points.points);

  const fly = plan.fly ? flyItems(`${theme.family}:fly`, plan.fly.count, plan.fly.tex, plan.fly.color, plan.fly) : [];
  for (const item of fly) group.add(item.mesh);

  return {
    group,
    update: (t, ctx) => {
      if (t < -0.05 || t > 1.05) {
        group.visible = false;
        return;
      }
      group.visible = true;
      const tt = clamp01(t);
      const center = ctx.project(ctx.to);
      const radius = (ctx.radius ?? 42) * ctx.scale;
      const scale = ctx.scale;

      if (glow && plan.glow) {
        const pulse = 1 + 0.28 * Math.sin(Math.PI * Math.min(1, tt * 1.6));
        const size = radius * plan.glow.size * 2.1 * pulse;
        glow.position.set(center.x, center.y, 0.6);
        glow.scale.set(size, size, 1);
        opacityOf(glow, plan.glow.opacity * Math.max(0, 1 - tt * 1.1));
      }
      if (flash && plan.flash) {
        const p = Math.min(1, tt * 4.5);
        const size = radius * plan.flash.size * 2.4 * easeExpo(p);
        flash.position.set(center.x, center.y, 0.65);
        flash.scale.set(size, size, 1);
        opacityOf(flash, Math.max(0, 1 - p) * 0.95);
      }

      for (const { mesh, spec } of bodies) {
        const delay = spec.delay ?? 0;
        const p = clamp01((tt - delay) / (1 - delay));
        if (p <= 0) {
          mesh.visible = false;
          continue;
        }
        const e = easeOut(p);
        const size = radius * spec.size * 2.25 * (0.18 + 0.82 * e);
        const rise = (spec.rise ?? 0) * radius * tt;
        mesh.position.set(center.x, center.y - rise - (spec.tex === flameBlobTex ? radius * 0.05 * tt : 0), 0.42);
        mesh.scale.set(size, size, 1);
        mesh.rotation.z = (spec.spin ?? 0) * tt;
        const fade = p < 0.52 ? 1 : Math.max(0, 1 - (p - 0.52) / 0.48);
        opacityOf(mesh, spec.opacity * fade);
      }

      for (const { mesh, spec } of rings) {
        const p = clamp01((tt - spec.delay) / (1 - spec.delay));
        if (p <= 0) {
          mesh.visible = false;
          continue;
        }
        const e = easeOut(p);
        const scaleFactor = spec.from + (spec.to - spec.from) * e;
        const size = radius * 2 * scaleFactor;
        mesh.position.set(center.x, center.y, 0.32);
        mesh.scale.set(size, size, 1);
        mesh.rotation.z = (spec.spin ?? 0) * tt;
        const fade = Math.max(0, 1 - p) * (p < 0.2 ? p / 0.2 : 1);
        opacityOf(mesh, spec.alpha * fade);
      }

      if (plan.lines) updateLines(lines, plan.lines.kind, tt, center, radius);

      if (points && plan.points) {
        updatePoints(points, plan.points.mode, tt, center, radius);
        points.material.opacity = plan.points.opacity * Math.max(0, 1 - Math.pow(tt, 1.7));
      }

      updateFly(fly, tt, center, radius, scale);
    },
    dispose: () => {
      group.clear();
      glow?.material.dispose();
      flash?.material.dispose();
      for (const { mesh } of bodies) mesh.material.dispose();
      for (const { mesh } of rings) mesh.material.dispose();
      for (const item of lines) {
        item.line.geometry.dispose();
        item.line.material.dispose();
      }
      if (points) {
        points.points.geometry.dispose();
        points.material.dispose();
      }
      for (const item of fly) item.mesh.material.dispose();
    },
  };
}

// ── Снаряды в полёте ──────────────────────────────────────────────────────────

function pathPoint(
  from: { x: number; y: number },
  to: { x: number; y: number },
  arc: number,
  u: number
): { x: number; y: number } {
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const control = {
    x: mid.x - ((to.y - from.y) / len) * arc,
    y: mid.y + ((to.x - from.x) / len) * arc,
  };
  return {
    x: (1 - u) * (1 - u) * from.x + 2 * (1 - u) * u * control.x + u * u * to.x,
    y: (1 - u) * (1 - u) * from.y + 2 * (1 - u) * u * control.y + u * u * to.y,
  };
}

interface TravelPlan {
  headTex?: THREE.Texture;
  headColor: string;
  headSize: number;
  trailColor: string;
  trailTex?: THREE.Texture;
  trailAdditive?: boolean;
  extra?: 'shards' | 'lightning' | 'puffs' | 'rings' | 'blades' | 'needle';
  extraTex?: THREE.Texture;
  trailSizes?: number;
  trailCount?: number;
}

function travelPlan(theme: DamageTypeTheme): TravelPlan {
  const c = theme.color;
  const a = theme.accent;
  switch (theme.family) {
    case 'fire':
      return { headTex: flameBlobTex, headColor: a, headSize: 1.5, trailColor: c, trailCount: 5, trailSizes: 0.9 };
    case 'cold':
      return { headTex: shardTex, headColor: a, headSize: 1.3, trailColor: '#bfeaff', trailTex: glowTex, extra: 'shards', extraTex: shardTex, trailCount: 4 };
    case 'lightning':
      return { headColor: '#fffde8', headSize: 1.15, trailColor: '#ffe86b', trailCount: 2, trailSizes: 0.75, extra: 'lightning' };
    case 'acid':
      return { headTex: dropTex, headColor: a, headSize: 1.35, trailColor: c, trailCount: 5, trailSizes: 0.85 };
    case 'poison':
      return { headTex: smokeTex, headColor: c, headSize: 1.6, trailColor: c, trailTex: smokeTex, trailAdditive: false, trailCount: 5, trailSizes: 1.2 };
    case 'necrotic':
      return { headTex: smokeTex, headColor: '#6d28d9', headSize: 1.35, trailColor: '#a06bff', trailTex: smokeTex, trailAdditive: false, trailCount: 5, trailSizes: 1.15, extra: 'rings' };
    case 'radiant':
      return { headColor: '#fff7cc', headSize: 1.35, trailColor: a, trailCount: 5, trailSizes: 0.95 };
    case 'thunder':
      return { headColor: '#eaf3ff', headSize: 1.25, trailColor: c, trailCount: 4, trailSizes: 0.95, extra: 'rings' };
    case 'psychic':
      return { headColor: '#ff9ee0', headSize: 1.15, trailColor: c, trailCount: 3, trailSizes: 0.9, extra: 'rings' };
    case 'force':
      return { headColor: '#e0edff', headSize: 1.1, trailColor: c, trailCount: 4, trailSizes: 0.85, extra: 'rings' };
    case 'bludgeoning':
      return { headTex: debrisTex, headColor: '#c9b8a3', headSize: 1.15, trailColor: '#9a8874', trailTex: smokeTex, trailAdditive: false, trailCount: 4, trailSizes: 1.1 };
    case 'piercing':
      return { headColor: '#fff5f5', headSize: 0.95, trailColor: '#d9d9d9', trailCount: 3, trailSizes: 0.65, extra: 'needle', extraTex: needleTex };
    case 'slashing':
      return { headColor: '#ffe4e4', headSize: 1.0, trailColor: c, trailCount: 4, trailSizes: 0.75, extra: 'blades', extraTex: slashTex };
  }
}

export function createDamageTravelVisual(type: string): DamageFxVisual {
  const theme = damageFxTheme(type);
  const plan = travelPlan(theme);
  const group = new THREE.Group();
  const rand = makeRand(`${theme.family}:travel`);

  const head = sprite(plan.headTex ?? glowTex, plan.headColor);
  group.add(head);

  const trailCount = plan.trailCount ?? 4;
  const trails = Array.from({ length: trailCount }, (_, i) => {
    const mesh = sprite(plan.trailTex ?? glowTex, plan.trailColor, plan.trailAdditive ?? true);
    group.add(mesh);
    return { mesh, lag: 0.07 + i * 0.055 };
  });

  let lightning: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial> | null = null;
  if (plan.extra === 'lightning') {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 3), 3));
    lightning = new THREE.Line(
      geo,
      new THREE.LineBasicMaterial({
        color: '#fffde8',
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      })
    );
    lightning.frustumCulled = false;
    group.add(lightning);
  }

  const extras = Array.from({ length: plan.extra && plan.extra !== 'lightning' ? 3 : 0 }, (_, i) => {
    const mesh = sprite(plan.extraTex ?? glowTex, plan.headColor);
    group.add(mesh);
    return { mesh, i };
  });

  const jitter = Array.from({ length: 16 }, () => rand() * 2 - 1);

  return {
    group,
    update: (t, ctx) => {
      if (t < -0.02 || t > 1.03) {
        group.visible = false;
        return;
      }
      group.visible = true;
      const tt = clamp01(t);
      const arc = ctx.arc ?? 14;
      const at = (u: number) => {
        const p = ctx.project(pathPoint(ctx.from, ctx.to, arc, clamp01(u)));
        return p;
      };
      const headPos = at(tt);
      const size = (ctx.radius ?? 26) * ctx.scale;

      head.position.set(headPos.x, headPos.y, 0.9);
      const pulse = 1 + 0.12 * Math.sin(tt * 36);
      const hs = size * plan.headSize * 1.9 * pulse;
      head.scale.set(hs, hs, 1);
      head.rotation.z = (theme.family === 'cold' || theme.family === 'piercing' ? -0.8 + tt * 0.4 : 0);
      opacityOf(head, 0.98);

      trails.forEach(({ mesh, lag }) => {
        const u = clamp01(tt - lag);
        const p = at(u);
        const k = 1 - (tt - u) * 2.2;
        const s = size * plan.trailSizes! * 1.8 * Math.max(0.3, k);
        mesh.position.set(p.x, p.y, 0.8);
        mesh.scale.set(s, s, 1);
        opacityOf(mesh, 0.55 * Math.max(0, k));
      });

      if (lightning) {
        const attr = lightning.geometry.getAttribute('position') as THREE.BufferAttribute;
        const start = pathPoint(ctx.from, ctx.to, arc, Math.max(0, tt - 0.28));
        const a = ctx.project(start);
        const b = headPos;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        for (let i = 0; i < 8; i++) {
          const u = i / 7;
          const amp = i === 0 || i === 7 ? 0 : 1;
          const wob = Math.sin(tt * 42 + i * 2.7 + jitter[i]! * 4) * 0.35;
          const off = (jitter[(i + 3) % 8]! * 0.65 + wob) * amp * size * 0.85;
          attr.setXYZ(i, a.x + dx * u + nx * off, a.y + dy * u + ny * off, 0.85);
        }
        attr.needsUpdate = true;
        lightning.material.opacity = 0.75 + 0.25 * Math.sin(tt * 70);
      }

      if (plan.extra && plan.extra !== 'lightning') {
        const dir = Math.atan2(headPos.y - at(Math.max(0, tt - 0.1)).y, headPos.x - at(Math.max(0, tt - 0.1)).x);
        extras.forEach(({ mesh, i }) => {
          const lag = 0.05 + i * 0.07;
          const p = at(clamp01(tt - lag));
          const s = size * plan.headSize * (plan.extra === 'rings' ? 1.6 : 1.25) * (1 - i * 0.16);
          mesh.position.set(p.x, p.y, 0.82);
          mesh.scale.set(s, s, 1);
          if (plan.extra === 'shards' || plan.extra === 'blades') {
            mesh.rotation.z = plan.extra === 'blades' ? dir + 1.1 + tt * 7 + i * 2.1 : tt * 8 + i * 1.7;
          } else if (plan.extra === 'needle') {
            mesh.rotation.z = dir;
            mesh.scale.set(s * 2.4, s * 0.55, 1);
          } else {
            mesh.rotation.z = tt * 4 + i;
          }
          opacityOf(mesh, plan.extra === 'rings' ? 0.55 : 0.8);
        });
      }
    },
    dispose: () => {
      group.clear();
      head.material.dispose();
      for (const { mesh } of trails) mesh.material.dispose();
      if (lightning) {
        lightning.geometry.dispose();
        lightning.material.dispose();
      }
      for (const { mesh } of extras) mesh.material.dispose();
    },
  };
}
