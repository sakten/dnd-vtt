import * as THREE from 'three';
import type { WeaponAttackArchetype } from 'shared/rules';
import type { AttackFxOutcome } from 'shared/domain';
import { ARCANE_COLOR, damageTypeColor } from '../../lib/damageColors';
import { glowTex, ringTex, shockTex, smokeTex, sparkTex } from './textures';

/**
 * Визуалы атак оружием и природным оружием (лаборатория `?atkfx-lab` и `SpellFxOverlay`).
 * Текстуры оружия — детализированные canvas-рисунки 256×128; ближний бой
 * анимируется как замах/выпад вокруг атакующего, а не как летящий снаряд.
 */

export type { WeaponAttackArchetype } from 'shared/rules';
export { weaponArchetypeFor } from 'shared/rules';
export type AttackOutcome = AttackFxOutcome;

export interface WeaponArchetypeInfo {
  key: WeaponAttackArchetype;
  damageType: string;
  /** Дальний бой/метательное — в лаборатории атакующий стоит дальше. */
  ranged?: boolean;
}

export const WEAPON_ATTACK_ARCHETYPES: WeaponArchetypeInfo[] = [
  { key: 'sword', damageType: 'slashing' },
  { key: 'greatsword', damageType: 'slashing' },
  { key: 'dagger', damageType: 'piercing' },
  { key: 'axe', damageType: 'slashing' },
  { key: 'mace', damageType: 'bludgeoning' },
  { key: 'spear', damageType: 'piercing' },
  { key: 'bow', damageType: 'piercing', ranged: true },
  { key: 'crossbow', damageType: 'piercing', ranged: true },
  { key: 'thrown', damageType: 'piercing', ranged: true },
  { key: 'whip', damageType: 'slashing' },
  { key: 'unarmed', damageType: 'bludgeoning' },
  { key: 'bite', damageType: 'piercing' },
  { key: 'claw', damageType: 'slashing' },
  { key: 'sting', damageType: 'piercing' },
  { key: 'slam', damageType: 'bludgeoning' },
];

export interface WeaponAttackFxCtx {
  dt: number;
  scale: number;
  /** Адаптация размера под дистанцию в игре (1 — как в лабе). */
  fit?: number;
  project: (p: { x: number; y: number }) => { x: number; y: number };
  from: { x: number; y: number };
  to: { x: number; y: number };
}

export interface WeaponAttackFxVisual {
  group: THREE.Group;
  update: (t: number, ctx: WeaponAttackFxCtx) => void;
  dispose: () => void;
}

// ── Детализированные текстуры оружия (256×128, рукоять слева, острие справа) ──

function tex256(draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const OUTLINE = '#070b11';

function steelGrad(ctx: CanvasRenderingContext2D, y0 = 44, y1 = 84): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#3b4655');
  g.addColorStop(0.22, '#8fa0b5');
  g.addColorStop(0.45, '#f2f8ff');
  g.addColorStop(0.58, '#c8d4e2');
  g.addColorStop(0.82, '#6e7d90');
  g.addColorStop(1, '#303a47');
  return g;
}

function woodGrad(ctx: CanvasRenderingContext2D): CanvasGradient {
  const g = ctx.createLinearGradient(0, 58, 0, 72);
  g.addColorStop(0, '#4b3421');
  g.addColorStop(0.35, '#a47647');
  g.addColorStop(0.55, '#8d6038');
  g.addColorStop(1, '#3b2818');
  return g;
}

function leatherGrip(ctx: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number): void {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#563826');
  g.addColorStop(0.4, '#8a5d3c');
  g.addColorStop(1, '#2c1b11');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(x0, y0, x1 - x0, y1 - y0, 5);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  // Диагональная обмотка рукояти.
  ctx.strokeStyle = 'rgba(22,12,7,0.55)';
  ctx.lineWidth = 2;
  for (let x = x0 + 8; x < x1 - 2; x += 9) {
    ctx.beginPath();
    ctx.moveTo(x, y0 + 2);
    ctx.lineTo(x - 5, y1 - 2);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,224,184,0.25)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x0 + 4, y0 + 3);
  ctx.lineTo(x1 - 4, y0 + 3);
  ctx.stroke();
}

function pommel(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, gem: string | null = '#7c9cff'): void {
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, 1, cx, cy, r);
  g.addColorStop(0, '#f4f8ff');
  g.addColorStop(0.45, '#8d9bae');
  g.addColorStop(1, '#2a3340');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  if (gem) {
    ctx.fillStyle = gem;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

const swordTex = tex256((ctx) => {
  ctx.fillStyle = steelGrad(ctx, 48, 80);
  ctx.beginPath();
  ctx.moveTo(116, 51);
  ctx.lineTo(234, 55);
  ctx.lineTo(254, 64);
  ctx.lineTo(234, 73);
  ctx.lineTo(116, 77);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(12,18,26,0.5)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(122, 63);
  ctx.lineTo(228, 63);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(126, 58);
  ctx.lineTo(226, 58);
  ctx.stroke();
  // Изогнутая гарда.
  ctx.fillStyle = steelGrad(ctx, 38, 90);
  ctx.beginPath();
  ctx.moveTo(108, 38);
  ctx.quadraticCurveTo(124, 54, 108, 64);
  ctx.quadraticCurveTo(124, 74, 108, 90);
  ctx.lineTo(120, 86);
  ctx.quadraticCurveTo(134, 74, 121, 64);
  ctx.quadraticCurveTo(134, 54, 120, 42);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  leatherGrip(ctx, 44, 110, 56, 72);
  pommel(ctx, 35, 64, 10);
});

const greatswordTex = tex256((ctx) => {
  ctx.fillStyle = steelGrad(ctx, 38, 90);
  ctx.beginPath();
  ctx.moveTo(112, 41);
  ctx.lineTo(232, 46);
  ctx.lineTo(254, 64);
  ctx.lineTo(232, 82);
  ctx.lineTo(112, 87);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(12,18,26,0.5)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(120, 56);
  ctx.lineTo(222, 56);
  ctx.moveTo(120, 72);
  ctx.lineTo(222, 72);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(132, 64);
  ctx.lineTo(228, 64);
  ctx.stroke();
  // Массивная гарда.
  ctx.fillStyle = steelGrad(ctx, 30, 98);
  ctx.beginPath();
  ctx.moveTo(102, 30);
  ctx.quadraticCurveTo(128, 48, 106, 64);
  ctx.quadraticCurveTo(128, 80, 102, 98);
  ctx.lineTo(119, 92);
  ctx.quadraticCurveTo(140, 78, 123, 64);
  ctx.quadraticCurveTo(140, 50, 119, 36);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  leatherGrip(ctx, 28, 104, 56, 72);
  pommel(ctx, 18, 64, 12);
});

const daggerTex = tex256((ctx) => {
  ctx.fillStyle = steelGrad(ctx, 48, 80);
  ctx.beginPath();
  ctx.moveTo(128, 54);
  ctx.lineTo(228, 58);
  ctx.lineTo(254, 64);
  ctx.lineTo(228, 70);
  ctx.lineTo(128, 74);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(134, 62);
  ctx.lineTo(236, 63);
  ctx.stroke();
  ctx.fillStyle = steelGrad(ctx, 44, 84);
  ctx.beginPath();
  ctx.roundRect(118, 44, 12, 40, 4);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  leatherGrip(ctx, 62, 120, 57, 71);
  pommel(ctx, 54, 64, 8, '#a06bff');
});

const axeTex = tex256((ctx) => {
  // Древко.
  ctx.fillStyle = woodGrad(ctx);
  ctx.beginPath();
  ctx.roundRect(18, 59, 204, 10, 4);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,225,184,0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(24, 61);
  ctx.lineTo(210, 61);
  ctx.stroke();
  leatherGrip(ctx, 38, 98, 57, 73);
  // Металлическая обойма.
  ctx.fillStyle = steelGrad(ctx, 52, 76);
  ctx.beginPath();
  ctx.roundRect(182, 55, 14, 18, 3);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Бородовидный топор.
  ctx.fillStyle = steelGrad(ctx, 24, 104);
  ctx.beginPath();
  ctx.moveTo(186, 44);
  ctx.quadraticCurveTo(216, 22, 250, 32);
  ctx.lineTo(242, 64);
  ctx.lineTo(252, 96);
  ctx.quadraticCurveTo(216, 106, 186, 84);
  ctx.quadraticCurveTo(194, 64, 186, 44);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.6;
  ctx.stroke();
  // Светлая кромка лезвия.
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(248, 34);
  ctx.lineTo(240, 64);
  ctx.lineTo(249, 94);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(12,18,26,0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(196, 48);
  ctx.quadraticCurveTo(218, 40, 234, 46);
  ctx.stroke();
  // Задний шип.
  ctx.fillStyle = steelGrad(ctx, 54, 74);
  ctx.beginPath();
  ctx.moveTo(184, 56);
  ctx.lineTo(160, 64);
  ctx.lineTo(184, 72);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.stroke();
});

const maceTex = tex256((ctx) => {
  ctx.fillStyle = woodGrad(ctx);
  ctx.beginPath();
  ctx.roundRect(18, 59, 176, 10, 4);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  leatherGrip(ctx, 36, 96, 57, 73);
  ctx.fillStyle = steelGrad(ctx, 52, 76);
  ctx.beginPath();
  ctx.roundRect(186, 55, 12, 18, 3);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Ребристая булава: 6 рёбер вокруг центра.
  const cx = 216;
  const cy = 64;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const a1 = a - 0.24;
    const a2 = a + 0.24;
    ctx.fillStyle = steelGrad(ctx, cy - 40, cy + 40);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a1) * 15, cy + Math.sin(a1) * 15);
    ctx.lineTo(cx + Math.cos(a1 + 0.08) * 42, cy + Math.sin(a1 + 0.08) * 42);
    ctx.lineTo(cx + Math.cos(a2 - 0.08) * 42, cy + Math.sin(a2 - 0.08) * 42);
    ctx.lineTo(cx + Math.cos(a2) * 15, cy + Math.sin(a2) * 15);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 17, cy + Math.sin(a) * 17);
    ctx.lineTo(cx + Math.cos(a) * 39, cy + Math.sin(a) * 39);
    ctx.stroke();
  }
  ctx.fillStyle = steelGrad(ctx, 44, 84);
  ctx.beginPath();
  ctx.arc(cx, cy, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  pommel(ctx, cx, cy, 5, null);
});

const spearTex = tex256((ctx) => {
  ctx.clearRect(0, 0, 256, 128);
  // Древко с продольным бликом.
  const shaft = ctx.createLinearGradient(0, 60, 0, 69);
  shaft.addColorStop(0, '#3d2a19');
  shaft.addColorStop(0.4, '#a7794a');
  shaft.addColorStop(0.65, '#8a5e35');
  shaft.addColorStop(1, '#33220f');
  ctx.fillStyle = shaft;
  ctx.beginPath();
  ctx.roundRect(7, 60, 194, 8, 4);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,230,190,0.3)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(14, 62.5);
  ctx.lineTo(196, 62.5);
  ctx.stroke();
  // Пятка-подток сзади.
  ctx.fillStyle = steelGrad(ctx, 56, 72);
  ctx.beginPath();
  ctx.roundRect(2, 58, 12, 12, 3);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  // Обмотка рукояти.
  leatherGrip(ctx, 38, 96, 55, 73);
  // Металлические кольца у наконечника.
  for (const x of [176, 186]) {
    ctx.fillStyle = steelGrad(ctx, 54, 74);
    ctx.beginPath();
    ctx.roundRect(x, 57, 6, 14, 2);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  // Коническая втулка наконечника.
  const socket = ctx.createLinearGradient(0, 54, 0, 74);
  socket.addColorStop(0, '#4a5868');
  socket.addColorStop(0.45, '#cdd9e6');
  socket.addColorStop(1, '#394554');
  ctx.fillStyle = socket;
  ctx.beginPath();
  ctx.moveTo(190, 58);
  ctx.lineTo(212, 55);
  ctx.lineTo(212, 73);
  ctx.lineTo(190, 70);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  // Узкий острый клинок-перо: две грани с ребром жёсткости.
  const upper = ctx.createLinearGradient(0, 42, 0, 64);
  upper.addColorStop(0, '#f2f8ff');
  upper.addColorStop(0.55, '#b9c8d8');
  upper.addColorStop(1, '#7e8fa3');
  ctx.fillStyle = upper;
  ctx.beginPath();
  ctx.moveTo(208, 64);
  ctx.lineTo(222, 48);
  ctx.quadraticCurveTo(238, 53, 254, 64);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  const lower = ctx.createLinearGradient(0, 64, 0, 84);
  lower.addColorStop(0, '#8fa1b5');
  lower.addColorStop(0.45, '#5b6c80');
  lower.addColorStop(1, '#2e3947');
  ctx.fillStyle = lower;
  ctx.beginPath();
  ctx.moveTo(208, 64);
  ctx.lineTo(222, 80);
  ctx.quadraticCurveTo(238, 75, 254, 64);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(20,28,38,0.6)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(212, 64);
  ctx.lineTo(252, 64);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(224, 52);
  ctx.quadraticCurveTo(236, 56, 248, 62);
  ctx.stroke();
});

const arrowTex = tex256((ctx) => {
  const g = ctx.createLinearGradient(0, 60, 0, 68);
  g.addColorStop(0, '#b48a5a');
  g.addColorStop(1, '#4d3520');
  ctx.fillStyle = g;
  ctx.fillRect(20, 62, 198, 4);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(20, 62, 198, 4);
  // Наконечник.
  ctx.fillStyle = steelGrad(ctx, 48, 80);
  ctx.beginPath();
  ctx.moveTo(208, 52);
  ctx.lineTo(254, 64);
  ctx.lineTo(208, 76);
  ctx.lineTo(216, 64);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  // Оперение.
  ctx.fillStyle = '#e6e0d2';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(22 + i * 9, 64);
    ctx.lineTo(34 + i * 9, 44);
    ctx.lineTo(48 + i * 9, 48);
    ctx.lineTo(34 + i * 9, 64);
    ctx.lineTo(48 + i * 9, 80);
    ctx.lineTo(34 + i * 9, 84);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,45,30,0.65)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
});

const boltTex = tex256((ctx) => {
  ctx.fillStyle = '#6b4c2c';
  ctx.fillRect(30, 60, 164, 8);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(30, 60, 164, 8);
  ctx.fillStyle = steelGrad(ctx, 44, 84);
  ctx.beginPath();
  ctx.moveTo(190, 48);
  ctx.lineTo(254, 64);
  ctx.lineTo(190, 80);
  ctx.lineTo(200, 64);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(198, 56);
  ctx.lineTo(246, 64);
  ctx.stroke();
  ctx.fillStyle = '#dcd4c4';
  ctx.beginPath();
  ctx.moveTo(26, 64);
  ctx.lineTo(46, 42);
  ctx.lineTo(62, 50);
  ctx.lineTo(46, 64);
  ctx.lineTo(62, 78);
  ctx.lineTo(46, 86);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,45,30,0.6)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
});

const bowTex = tex256((ctx) => {
  // Тетива.
  ctx.strokeStyle = 'rgba(235,230,215,0.75)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(132, 14);
  ctx.lineTo(132, 114);
  ctx.stroke();
  // Плечи лука (рог/дерево) с бликом.
  ctx.lineCap = 'round';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(132, 14);
  ctx.quadraticCurveTo(186, 64, 132, 114);
  ctx.stroke();
  ctx.strokeStyle = '#8a6038';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(132, 14);
  ctx.quadraticCurveTo(186, 64, 132, 114);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,225,180,0.4)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(136, 20);
  ctx.quadraticCurveTo(176, 64, 136, 108);
  ctx.stroke();
  leatherGrip(ctx, 139, 163, 52, 76);
  ctx.strokeStyle = '#c9a86a';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(132, 14);
  ctx.lineTo(128, 24);
  ctx.moveTo(132, 114);
  ctx.lineTo(128, 104);
  ctx.stroke();
});

const crossbowTex = tex256((ctx) => {
  // Ложе.
  ctx.fillStyle = woodGrad(ctx);
  ctx.beginPath();
  ctx.moveTo(28, 56);
  ctx.lineTo(188, 58);
  ctx.lineTo(198, 64);
  ctx.lineTo(188, 70);
  ctx.lineTo(28, 72);
  ctx.lineTo(14, 78);
  ctx.lineTo(10, 66);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  // Плечи арбалета.
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(162, 18);
  ctx.quadraticCurveTo(142, 64, 162, 110);
  ctx.stroke();
  ctx.strokeStyle = steelGrad(ctx, 16, 112);
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(162, 18);
  ctx.quadraticCurveTo(142, 64, 162, 110);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(235,230,215,0.8)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(162, 20);
  ctx.lineTo(176, 64);
  ctx.lineTo(162, 108);
  ctx.stroke();
  // Приклад и спусковой крючок.
  ctx.fillStyle = 'rgba(20,24,30,0.85)';
  ctx.fillRect(82, 72, 7, 12);
  ctx.beginPath();
  ctx.arc(120, 70, 5, 0, Math.PI * 2);
  ctx.fill();
  leatherGrip(ctx, 36, 86, 56, 72);
});

const fistTex = tex256((ctx) => {
  ctx.clearRect(0, 0, 256, 128);
  // Кожаный наруч/предплечье.
  const bracer = ctx.createLinearGradient(0, 44, 0, 90);
  bracer.addColorStop(0, '#3a2a1f');
  bracer.addColorStop(0.35, '#7d5b40');
  bracer.addColorStop(0.7, '#5c4130');
  bracer.addColorStop(1, '#2a1c14');
  ctx.fillStyle = bracer;
  ctx.beginPath();
  ctx.roundRect(4, 44, 82, 42, 10);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.8;
  ctx.stroke();
  // Ремни и заклёпки на наруче.
  ctx.strokeStyle = 'rgba(18,10,6,0.7)';
  ctx.lineWidth = 2.4;
  for (const x of [20, 40, 60]) {
    ctx.beginPath();
    ctx.moveTo(x, 45);
    ctx.lineTo(x, 85);
    ctx.stroke();
    ctx.fillStyle = '#c8cdd4';
    ctx.beginPath();
    ctx.arc(x + 8, 65, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }
  // Манжета-обшлаг на стыке наруча и кисти.
  const cuff = ctx.createLinearGradient(0, 38, 0, 94);
  cuff.addColorStop(0, '#9a7452');
  cuff.addColorStop(0.5, '#6d4e35');
  cuff.addColorStop(1, '#3c291c');
  ctx.fillStyle = cuff;
  ctx.beginPath();
  ctx.roundRect(78, 38, 14, 52, 5);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Кисть: сжатый кулак. Тыльная сторона + четыре свёрнутых пальца.
  const skinTop = '#f7dbb9';
  const skinMid = '#d9aa80';
  const skinLow = '#96694a';
  const skinFill = () => {
    const g = ctx.createLinearGradient(0, 24, 0, 104);
    g.addColorStop(0, skinTop);
    g.addColorStop(0.42, skinMid);
    g.addColorStop(1, skinLow);
    return g;
  };
  // Тыльная часть кисти (от запястья к костяшкам).
  ctx.fillStyle = skinFill();
  ctx.beginPath();
  ctx.moveTo(88, 38);
  ctx.quadraticCurveTo(104, 30, 142, 30);
  ctx.lineTo(154, 100);
  ctx.quadraticCurveTo(122, 104, 88, 92);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.8;
  ctx.stroke();
  // Четыре пальца, свёрнутые в кулак: отдельные сегменты с чёткими стыками.
  const fingers: [number, number, number, number][] = [
    // x, y, width, height
    [128, 26, 112, 18],
    [128, 45, 118, 18],
    [128, 64, 110, 18],
    [128, 83, 96, 17],
  ];
  for (const [x, y, w, h] of fingers) {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#fbe3c4');
    g.addColorStop(0.45, '#d7a87e');
    g.addColorStop(1, '#8d5f42');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 9);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    // Блик на сгибе пальца.
    ctx.fillStyle = 'rgba(255,244,228,0.42)';
    ctx.beginPath();
    ctx.ellipse(x + w - 18, y + h * 0.42, 8, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();
    // Складка у основания пальца.
    ctx.strokeStyle = 'rgba(70,42,24,0.5)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(x + 20, y + 3);
    ctx.quadraticCurveTo(x + 16, y + h / 2, x + 20, y + h - 3);
    ctx.stroke();
  }
  // Большой палец, обхватывающий кулак снизу поперёк пальцев.
  const thumbG = ctx.createLinearGradient(0, 74, 0, 108);
  thumbG.addColorStop(0, '#f2d0ab');
  thumbG.addColorStop(0.55, '#cfa076');
  thumbG.addColorStop(1, '#84583c');
  ctx.fillStyle = thumbG;
  ctx.beginPath();
  ctx.moveTo(108, 84);
  ctx.quadraticCurveTo(140, 76, 178, 88);
  ctx.quadraticCurveTo(204, 96, 196, 108);
  ctx.quadraticCurveTo(158, 116, 116, 104);
  ctx.quadraticCurveTo(102, 98, 108, 84);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  // Ноготь большого пальца.
  ctx.fillStyle = 'rgba(255,240,222,0.75)';
  ctx.beginPath();
  ctx.ellipse(182, 100, 9, 5, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(100,62,40,0.6)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // Сухожилия на тыльной стороне кисти.
  ctx.strokeStyle = 'rgba(255,246,232,0.35)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(98, 46);
  ctx.quadraticCurveTo(114, 44, 130, 46);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(96, 62);
  ctx.quadraticCurveTo(114, 58, 130, 60);
  ctx.stroke();
});

// Шарнир обеих челюстей — в одной точке текстуры (36, 64), чтобы при закрытии
// и раскрытии челюсти сходились в суставе и не пересекались костью/клыками.
const JAW_HINGE_X = 36 / 256;

const jawTopTex = tex256((ctx) => {
  // Верхняя челюсть: кость выше линии дёсен y≈56, клыки вниз до y≈70.
  ctx.clearRect(0, 0, 256, 128);
  const bone = ctx.createLinearGradient(0, 8, 0, 64);
  bone.addColorStop(0, '#fffaf0');
  bone.addColorStop(0.45, '#e3cca2');
  bone.addColorStop(1, '#937652');
  ctx.fillStyle = bone;
  ctx.beginPath();
  ctx.moveTo(30, 62);
  ctx.quadraticCurveTo(34, 30, 78, 20);
  ctx.quadraticCurveTo(154, 8, 216, 20);
  ctx.quadraticCurveTo(246, 26, 252, 42);
  ctx.quadraticCurveTo(250, 52, 234, 54);
  ctx.quadraticCurveTo(160, 58, 64, 58);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.8;
  ctx.stroke();
  // Десна по нижнему краю кости.
  ctx.strokeStyle = '#5c1b1b';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(72, 56);
  ctx.quadraticCurveTo(160, 56, 232, 53);
  ctx.stroke();
  // Ноздря и гребень на переносице.
  ctx.fillStyle = '#4b3323';
  ctx.beginPath();
  ctx.ellipse(230, 34, 4.5, 3, -0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(70,48,28,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(102, 32);
  ctx.quadraticCurveTo(160, 22, 222, 29);
  ctx.stroke();
  // Клыки вниз (короткие, чтобы не протыкать нижнюю челюсть в сомкнутом виде).
  const fangs: [number, number, number][] = [
    [92, 56.5, 11],
    [124, 56.5, 13],
    [156, 56.5, 10],
    [188, 56, 13],
    [222, 54.5, 11],
  ];
  for (const [x, y, len] of fangs) {
    const g = ctx.createLinearGradient(x, y, x, y + len);
    g.addColorStop(0, '#fffef7');
    g.addColorStop(0.6, '#f2e6cb');
    g.addColorStop(1, '#b79e76');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - 7, y - 2);
    ctx.quadraticCurveTo(x - 3, y + len * 0.5, x + 1, y + len);
    ctx.quadraticCurveTo(x + 5, y + len * 0.5, x + 8, y - 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(38,24,12,0.6)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  // Шарнир челюсти.
  ctx.fillStyle = '#8f7452';
  ctx.beginPath();
  ctx.arc(36, 64, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
});

const jawBottomTex = tex256((ctx) => {
  // Нижняя челюсть: верхняя кромка (дёсны) y≈75–78, клыки вверх до y≈64–67.
  ctx.clearRect(0, 0, 256, 128);
  const bone = ctx.createLinearGradient(0, 64, 0, 116);
  bone.addColorStop(0, '#fffaf0');
  bone.addColorStop(0.45, '#dcc194');
  bone.addColorStop(1, '#7d6242');
  ctx.fillStyle = bone;
  ctx.beginPath();
  ctx.moveTo(30, 66);
  ctx.quadraticCurveTo(120, 76, 240, 78);
  ctx.quadraticCurveTo(252, 82, 242, 94);
  ctx.quadraticCurveTo(214, 112, 150, 112);
  ctx.quadraticCurveTo(84, 110, 38, 86);
  ctx.quadraticCurveTo(26, 78, 30, 66);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.8;
  ctx.stroke();
  // Десна по верхнему краю кости.
  ctx.strokeStyle = '#5c1b1b';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(70, 72);
  ctx.quadraticCurveTo(150, 78, 236, 80);
  ctx.stroke();
  // Блик на подбородке.
  ctx.strokeStyle = 'rgba(255,240,210,0.28)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(88, 98);
  ctx.quadraticCurveTo(152, 104, 220, 92);
  ctx.stroke();
  // Клыки вверх, в шахматном порядке относительно верхних.
  const fangs: [number, number, number][] = [
    [108, 75, 11],
    [140, 75.5, 10],
    [172, 76, 11],
    [204, 77, 10],
    [232, 77.5, 9],
  ];
  for (const [x, y, len] of fangs) {
    const g = ctx.createLinearGradient(x, y, x, y - len);
    g.addColorStop(0, '#fffef7');
    g.addColorStop(0.6, '#f2e6cb');
    g.addColorStop(1, '#b79e76');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - 7, y + 2);
    ctx.quadraticCurveTo(x - 3, y - len * 0.5, x + 1, y - len);
    ctx.quadraticCurveTo(x + 5, y - len * 0.5, x + 8, y + 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(38,24,12,0.6)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  // Шарнир челюсти (совпадает с верхним).
  ctx.fillStyle = '#8f7452';
  ctx.beginPath();
  ctx.arc(36, 64, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
});

const stingTex = tex256((ctx) => {
  ctx.clearRect(0, 0, 256, 128);
  // Жало-игла: тонкое, острое (остриё справа, к цели), с зазубринами и ядовитым бликом.
  const needle = ctx.createLinearGradient(0, 54, 0, 74);
  needle.addColorStop(0, '#15110c');
  needle.addColorStop(0.32, '#8a7550');
  needle.addColorStop(0.55, '#e6d7b4');
  needle.addColorStop(0.8, '#6e5a3c');
  needle.addColorStop(1, '#1d1710');
  ctx.fillStyle = needle;
  ctx.beginPath();
  ctx.moveTo(112, 57);
  ctx.quadraticCurveTo(190, 55, 254, 64);
  ctx.quadraticCurveTo(198, 70, 112, 72);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  // Зазубрины у острия.
  ctx.fillStyle = '#3a2c1c';
  for (const [x, s] of [
    [196, 1],
    [214, 0.8],
    [230, 0.6],
  ] as [number, number][]) {
    ctx.beginPath();
    ctx.moveTo(x + 6, 69);
    ctx.lineTo(x - 5 * s, 70 + 8 * s);
    ctx.lineTo(x + 2, 68);
    ctx.closePath();
    ctx.fill();
  }
  // Ядовитый блик на острие.
  ctx.strokeStyle = '#d9ff5e';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(206, 61);
  ctx.quadraticCurveTo(230, 61, 251, 64);
  ctx.stroke();
  // Сегментированное брюшко/основание жалящего: тёмный хитин с жёлтыми полосами.
  const abdomenPath = () => {
    ctx.beginPath();
    ctx.moveTo(6, 64);
    ctx.quadraticCurveTo(14, 36, 56, 34);
    ctx.quadraticCurveTo(96, 34, 126, 56);
    ctx.lineTo(126, 72);
    ctx.quadraticCurveTo(96, 94, 56, 94);
    ctx.quadraticCurveTo(14, 92, 6, 64);
    ctx.closePath();
  };
  const chitin = ctx.createLinearGradient(0, 32, 0, 96);
  chitin.addColorStop(0, '#2a1d12');
  chitin.addColorStop(0.28, '#6b4f28');
  chitin.addColorStop(0.52, '#b58a3c');
  chitin.addColorStop(0.78, '#5c4220');
  chitin.addColorStop(1, '#1f150c');
  ctx.fillStyle = chitin;
  abdomenPath();
  ctx.fill();
  ctx.save();
  abdomenPath();
  ctx.clip();
  for (const [x, w] of [
    [24, 14],
    [56, 16],
    [90, 13],
  ] as [number, number][]) {
    const band = ctx.createLinearGradient(0, 32, 0, 96);
    band.addColorStop(0, '#7a5a1c');
    band.addColorStop(0.35, '#f4d35e');
    band.addColorStop(0.65, '#d9a62e');
    band.addColorStop(1, '#5f4212');
    ctx.fillStyle = band;
    ctx.beginPath();
    ctx.moveTo(x - 6, 30);
    ctx.lineTo(x + w - 4, 30);
    ctx.lineTo(x + w + 8, 98);
    ctx.lineTo(x - 2, 98);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  abdomenPath();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(18,12,8,0.6)';
  ctx.lineWidth = 2;
  for (const x of [22, 52, 84, 112]) {
    ctx.beginPath();
    ctx.moveTo(x, 37);
    ctx.quadraticCurveTo(x - 7, 64, x, 91);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,240,200,0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(24, 48);
  ctx.quadraticCurveTo(62, 38, 104, 48);
  ctx.stroke();
  // Сокет-кольцо на стыке брюшка и иглы.
  ctx.fillStyle = '#3b2c1a';
  ctx.beginPath();
  ctx.roundRect(108, 52, 16, 24, 5);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
});

const slashArcTex = tex256((ctx) => {
  // Серповидный росчерк: широкая середина, суженные концы.
  const g = ctx.createLinearGradient(40, 0, 240, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.82, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(128, 164, 132, -2.08, -0.62);
  ctx.arc(128, 164, 104, -0.68, -2.02, true);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(128, 164, 120, -2.0, -0.7);
  ctx.stroke();
});

const clawMarkTex = tex256((ctx) => {
  // Чёткий острый росчерк когтя: алый внешний слой + узкий горячий сердечник.
  ctx.clearRect(0, 0, 256, 128);
  ctx.fillStyle = '#ff4a1f';
  ctx.beginPath();
  ctx.moveTo(44, 116);
  ctx.quadraticCurveTo(74, 40, 226, 8);
  ctx.quadraticCurveTo(140, 56, 106, 120);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffcf9a';
  ctx.beginPath();
  ctx.moveTo(66, 106);
  ctx.quadraticCurveTo(92, 52, 206, 20);
  ctx.quadraticCurveTo(140, 62, 112, 110);
  ctx.closePath();
  ctx.fill();
  // Острый кончик росчерка.
  ctx.strokeStyle = '#ff6a30';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(208, 18);
  ctx.quadraticCurveTo(217, 13, 228, 8);
  ctx.stroke();
});

const slamTex = tex256((ctx) => {
  // Тяжёлая конечность/дубина природного удара: массивное предплечье с натёками/шерстью.
  const hide = ctx.createLinearGradient(0, 34, 0, 94);
  hide.addColorStop(0, '#6f685f');
  hide.addColorStop(0.32, '#b9ad9c');
  hide.addColorStop(0.58, '#8d8172');
  hide.addColorStop(1, '#3f3932');
  ctx.fillStyle = hide;
  ctx.beginPath();
  ctx.moveTo(16, 44);
  ctx.quadraticCurveTo(84, 28, 156, 34);
  ctx.quadraticCurveTo(216, 36, 246, 56);
  ctx.quadraticCurveTo(252, 64, 246, 74);
  ctx.quadraticCurveTo(214, 96, 156, 94);
  ctx.quadraticCurveTo(82, 100, 16, 84);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.8;
  ctx.stroke();
  // Складки/пластины и блик.
  ctx.strokeStyle = 'rgba(30,24,18,0.5)';
  ctx.lineWidth = 2.4;
  for (const x of [54, 94, 134, 174]) {
    ctx.beginPath();
    ctx.moveTo(x, 40);
    ctx.quadraticCurveTo(x - 8, 64, x + 2, 92);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,240,214,0.35)';
  ctx.beginPath();
  ctx.moveTo(42, 48);
  ctx.quadraticCurveTo(110, 36, 182, 44);
  ctx.quadraticCurveTo(118, 46, 52, 58);
  ctx.closePath();
  ctx.fill();
  // Массивные «костяшки»/шипы на конце.
  ctx.fillStyle = '#c8b9a4';
  for (const x of [196, 216, 234]) {
    ctx.beginPath();
    ctx.moveTo(x - 10, 48);
    ctx.lineTo(x + 4, 34);
    ctx.lineTo(x + 14, 54);
    ctx.lineTo(x + 2, 68);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
});

const whipHandleTex = tex256((ctx) => {
  ctx.clearRect(0, 0, 256, 128);
  leatherGrip(ctx, 48, 190, 55, 73);
  ctx.fillStyle = steelGrad(ctx, 52, 76);
  ctx.beginPath();
  ctx.roundRect(184, 52, 18, 24, 4);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  pommel(ctx, 40, 64, 9, '#b8860b');
});

const dropTex = tex256((ctx) => {
  ctx.clearRect(0, 0, 256, 128);
  const g = ctx.createRadialGradient(128, 66, 4, 128, 66, 56);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(128, 8);
  ctx.bezierCurveTo(188, 58, 206, 100, 128, 122);
  ctx.bezierCurveTo(50, 100, 68, 58, 128, 8);
  ctx.closePath();
  ctx.fill();
});

// ── Общие хелперы ─────────────────────────────────────────────────────────────

const PLANE = new THREE.PlaneGeometry(1, 1);
type SpriteMesh = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

function sprite(tex: THREE.Texture, color = '#ffffff', additive = true): SpriteMesh {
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

function setOpacity(mesh: SpriteMesh, opacity: number): void {
  mesh.material.opacity = Math.max(0, Math.min(1, opacity));
  mesh.visible = opacity > 0.01;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeOut = (p: number) => 1 - Math.pow(1 - p, 2);
const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);

// ── Единый стандарт скорости всех атак (доли t) ───────────────────────────────
// Замах ~0.12 → удар на 0.32 (как у когтей) → затухание к 0.62, всплеск — до 0.74.
const ATK_WINDUP = 0.12;
const ATK_HIT = 0.32;
const ATK_END = 0.62;
const ATK_FADE = 0.16;
const ATK_IMPACT = 0.42;
const atkFade = (tt: number, endAt = ATK_END) =>
  tt > endAt ? Math.max(0, 1 - (tt - endAt) / ATK_FADE) : 1;

interface PointSpec {
  angle: number;
  dist: number;
  rise: number;
  delay: number;
}

interface PointCloud {
  points: THREE.Points;
  material: THREE.PointsMaterial;
  positions: Float32Array;
  specs: PointSpec[];
}

function pointCloud(seed: number, count: number, color: string, size: number): PointCloud {
  let h = seed || 1;
  const rand = () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 4294967296;
  };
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
    rise: 0.2 + rand() * 0.8,
    delay: rand() * 0.2,
  }));
  return { points, material, positions, specs };
}

function updateBurstPoints(cloud: PointCloud, p: number, center: { x: number; y: number }, radius: number): void {
  const { positions, specs } = cloud;
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i]!;
    const q = clamp01((p - s.delay) / (1 - s.delay));
    const e = easeOut(q);
    positions[i * 3] = center.x + Math.cos(s.angle) * s.dist * radius * e;
    positions[i * 3 + 1] = center.y + Math.sin(s.angle) * s.dist * radius * e * 0.7 - s.rise * radius * q * 0.3;
    positions[i * 3 + 2] = 0.5;
  }
  (cloud.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
}

function frame(ctx: WeaponAttackFxCtx) {
  const a = ctx.project(ctx.from);
  const b = ctx.project(ctx.to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const angle = Math.atan2(dy, dx);
  return { a, b, dx, dy, len, angle, ux: dx / len, uy: dy / len, scale: ctx.scale * (ctx.fit ?? 1) };
}

function typeColor(damageType: string): string {
  return damageTypeColor(damageType) ?? ARCANE_COLOR;
}

function impactKindOf(archetype: WeaponAttackArchetype, damageType: string): 'slash' | 'pierce' | 'blunt' {
  if (archetype === 'mace' || archetype === 'unarmed' || archetype === 'slam' || damageType === 'bludgeoning') {
    return 'blunt';
  }
  if (
    archetype === 'dagger' ||
    archetype === 'spear' ||
    archetype === 'bow' ||
    archetype === 'crossbow' ||
    archetype === 'thrown' ||
    archetype === 'sting' ||
    archetype === 'bite' ||
    damageType === 'piercing'
  ) {
    return 'pierce';
  }
  return 'slash';
}

// ── Всплеск попадания ─────────────────────────────────────────────────────────

interface ImpactFx {
  group: THREE.Group;
  update: (
    p: number,
    center: { x: number; y: number },
    scale: number,
    color: string,
    crit: boolean,
    kind: 'slash' | 'pierce' | 'blunt'
  ) => void;
  dispose: () => void;
}

function createImpactFx(seed: number, color: string, kind: 'slash' | 'pierce' | 'blunt'): ImpactFx {
  const group = new THREE.Group();
  const flash = sprite(glowTex, color === ARCANE_COLOR ? '#fff2d6' : color);
  const ring = sprite(kind === 'blunt' ? shockTex : ringTex, color);
  const ring2 = sprite(ringTex, '#fff5e6');
  group.add(flash, ring, ring2);
  const puffs: SpriteMesh[] = [];
  if (kind === 'blunt') {
    for (let i = 0; i < 4; i++) {
      const puff = sprite(smokeTex, '#b9a58e', false);
      group.add(puff);
      puffs.push(puff);
    }
  }
  const slashMark = kind === 'slash' ? sprite(slashArcTex, '#fff3f3') : null;
  if (slashMark) group.add(slashMark);
  const points = pointCloud(seed * 31 + 7, kind === 'blunt' ? 16 : 14, color, kind === 'blunt' ? 8 : 7);
  group.add(points.points);

  return {
    group,
    update: (p, center, scale, _color, crit, impactKind) => {
      if (p < 0 || p > 1) {
        group.visible = false;
        return;
      }
      group.visible = true;
      const e = easeOut(p);
      const size = (crit ? 1.45 : 1) * scale;
      const radius = (impactKind === 'blunt' ? 54 : 44) * size;
      const flashSize = radius * 2.3 * (0.5 + 0.5 * Math.sin(Math.min(1, p * 2.2) * Math.PI));
      flash.position.set(center.x, center.y, 0.7);
      flash.scale.set(flashSize, flashSize, 1);
      setOpacity(flash, Math.max(0, 1 - p * 1.1) * 0.95);
      const ringSize = radius * 2 * (0.25 + 0.95 * e);
      ring.position.set(center.x, center.y, 0.6);
      ring.scale.set(ringSize, ringSize, 1);
      setOpacity(ring, Math.max(0, 1 - p) * 0.9);
      const ring2Size = radius * 2 * (0.15 + 1.15 * e);
      ring2.position.set(center.x, center.y, 0.58);
      ring2.scale.set(ring2Size, ring2Size, 1);
      setOpacity(ring2, Math.max(0, 1 - p * 1.2) * (crit ? 0.7 : 0.4));
      if (slashMark) {
        slashMark.position.set(center.x, center.y, 0.72);
        slashMark.rotation.z = -0.4 + p * 0.5;
        const ss = radius * (1.7 + 0.5 * e);
        slashMark.scale.set(ss, ss * 0.6, 1);
        setOpacity(slashMark, Math.max(0, 1 - p * 1.15) * (crit ? 0.9 : 0.65));
      }
      puffs.forEach((puff, i) => {
        const ang = (i / puffs.length) * Math.PI * 2 + 0.5;
        const d = radius * (0.45 + 0.55 * e);
        puff.position.set(center.x + Math.cos(ang) * d, center.y + Math.sin(ang) * d * 0.55 - 5 * p * scale, 0.45);
        const s = radius * (1.05 + 0.8 * e);
        puff.scale.set(s, s, 1);
        setOpacity(puff, Math.sin(Math.min(1, p * 1.2) * Math.PI) * 0.5);
      });
      updateBurstPoints(points, p, center, radius * 1.35);
      points.material.opacity = Math.max(0, 1 - p * 1.05) * 0.98;
      points.material.size = (crit ? 10 : 8) * scale;
    },
    dispose: () => {
      group.clear();
      flash.material.dispose();
      ring.material.dispose();
      ring2.material.dispose();
      slashMark?.material.dispose();
      for (const puff of puffs) puff.material.dispose();
      points.points.geometry.dispose();
      points.material.dispose();
    },
  };
}

// ── Оружие ближнего боя: замах вокруг атакующего или выпад ────────────────────

interface MeleeSpec {
  tex: THREE.Texture;
  /** Полная длина текстуры в мировых px (высота = половина). */
  w: number;
  rotFrom: number;
  rotTo: number;
  mode: 'swing' | 'thrust';
  trailScale: number;
  /** Подъём оружия на замахе (px при scale=1). */
  lift?: number;
  /** Доп. шаг к цели при ударе (px при scale=1). */
  lunge?: number;
}

// Тайминг у всех оружий общий — ATK_WINDUP / ATK_HIT / ATK_END.
const MELEE_SPECS: Partial<Record<WeaponAttackArchetype, MeleeSpec>> = {
  sword: { tex: swordTex, w: 122, rotFrom: -1.35, rotTo: 0.38, mode: 'swing', trailScale: 1.8, lift: 4, lunge: 12 },
  greatsword: { tex: greatswordTex, w: 142, rotFrom: -1.6, rotTo: 0.52, mode: 'swing', trailScale: 2.1, lift: 9, lunge: 16 },
  dagger: { tex: daggerTex, w: 86, rotFrom: -0.16, rotTo: 0.08, mode: 'thrust', trailScale: 1.2, lunge: 22 },
  axe: { tex: axeTex, w: 112, rotFrom: -1.5, rotTo: 0.58, mode: 'swing', trailScale: 1.95, lift: 12, lunge: 14 },
  mace: { tex: maceTex, w: 110, rotFrom: -1.55, rotTo: 0.35, mode: 'swing', trailScale: 1.7, lift: 16, lunge: 12 },
  spear: { tex: spearTex, w: 146, rotFrom: -0.04, rotTo: 0.02, mode: 'thrust', trailScale: 1.1, lunge: 28 },
};

function meleeWeaponVisual(archetype: WeaponAttackArchetype, outcome: AttackOutcome): WeaponAttackFxVisual {
  const spec = MELEE_SPECS[archetype] ?? MELEE_SPECS.sword!;
  const info = WEAPON_ATTACK_ARCHETYPES.find((a) => a.key === archetype)!;
  const color = typeColor(info.damageType);
  const kind = impactKindOf(archetype, info.damageType);
  const group = new THREE.Group();
  const pivot = new THREE.Group();
  const weapon = sprite(spec.tex, '#ffffff', false);
  const bladeGlow = sprite(glowTex, color, true);
  pivot.add(bladeGlow, weapon);
  const trail = sprite(slashArcTex, color, true);
  const thrustTrail = sprite(glowTex, color, true);
  const impact = createImpactFx(archetype.length * 17 + 3, color, kind);
  group.add(thrustTrail, pivot, trail, impact.group);
  const crit = outcome === 'crit';
  const miss = outcome === 'miss';
  const windup = ATK_WINDUP;
  const hitAt = ATK_HIT;
  const endAt = ATK_END;

  return {
    group,
    update: (t, ctx) => {
      if (t < -0.02 || t > 1.02) {
        group.visible = false;
        impact.group.visible = false;
        return;
      }
      group.visible = true;
      const tt = clamp01(t);
      const f = frame(ctx);
      const scale = f.scale;
      const planeW = spec.w * scale * (crit ? 1.1 : 1);
      const planeH = planeW * 0.5;
      const fadeOut = atkFade(tt, endAt);
      const sideOff = miss ? 30 * scale : 0;
      const mx = f.b.x - f.uy * sideOff;
      const my = f.b.y + f.ux * sideOff;
      const nx = -f.uy;
      const ny = f.ux;
      const missPush = miss ? 16 * scale : 0;
      // Геометрия выпада — одна на замах и удар, чтобы оружие не прыгало.
      const tipLocal = planeW * 0.9;
      const finalOffset = Math.max(-26 * scale, f.len - tipLocal);
      const pullback = (spec.lunge ?? 18) * scale;
      const startOffset = finalOffset - pullback;

      // Короткий замах (конец замаха совпадает с началом удара).
      if (tt < windup) {
        const back = 1 - tt / windup;
        if (spec.mode === 'swing') {
          const ang = f.angle + spec.rotFrom - back * 0.16;
          const px = f.a.x + f.ux * (17 - back * 8) * scale;
          const py = f.a.y + f.uy * (17 - back * 8) * scale - (1 - back) * (spec.lift ?? 0) * scale;
          pivot.position.set(px, py, 0.86);
          pivot.rotation.z = ang;
          weapon.position.set(planeW * 0.42, 0, 0);
          weapon.scale.set(planeW, planeH, 1);
          setOpacity(weapon, 0.55 + 0.43 * (1 - back));
          bladeGlow.position.set(planeW * 0.55, 0, -0.02);
          bladeGlow.scale.set(planeW * 1.1, planeH * 1.7, 1);
          setOpacity(bladeGlow, 0.12);
        } else {
          const offset = startOffset - back * 14 * scale;
          const ang = f.angle + spec.rotFrom - back * 0.1;
          const px = f.a.x + f.ux * offset;
          const py = f.a.y + f.uy * offset;
          pivot.position.set(px, py, 0.86);
          pivot.rotation.z = ang;
          weapon.position.set(planeW * 0.42, 0, 0);
          weapon.scale.set(planeW, planeH, 1);
          setOpacity(weapon, 0.55 + 0.43 * (1 - back));
          bladeGlow.position.set(planeW * 0.62, 0, -0.02);
          bladeGlow.scale.set(planeW * 0.9, planeH * 0.8, 1);
          setOpacity(bladeGlow, 0.12);
        }
        trail.visible = false;
        thrustTrail.visible = false;
        impact.group.visible = false;
        return;
      }

      const strike = clamp01((tt - windup) / (hitAt - windup));
      const se = easeOut(strike);

      if (spec.mode === 'swing') {
        // Промах проходит мимо цели: не доводим дугу и уводим в сторону.
        const arcScale = miss ? 0.62 : 1;
        const ang = f.angle + spec.rotFrom + (spec.rotTo - spec.rotFrom) * se * arcScale;
        const lungeMax = spec.lunge ?? 12;
        const lunge = se * Math.min(lungeMax * scale, Math.max(0, f.len - planeW * 0.72) * 0.55);
        const raise = (1 - se) * (spec.lift ?? 0) * scale;
        const px = f.a.x + f.ux * (17 * scale + lunge) + nx * missPush * se;
        const py = f.a.y + f.uy * (17 * scale + lunge) + ny * missPush * se - raise;
        pivot.position.set(px, py, 0.86);
        pivot.rotation.z = ang;
        weapon.position.set(planeW * 0.42, 0, 0);
        weapon.scale.set(planeW, planeH, 1);
        const settle = tt > hitAt ? Math.max(0, 1 - (tt - hitAt) / 0.25) : 1;
        setOpacity(weapon, fadeOut * (0.98 - 0.1 * (1 - settle)));
        bladeGlow.position.set(planeW * 0.55, 0, -0.02);
        bladeGlow.scale.set(planeW * 1.25, planeH * 1.9, 1);
        setOpacity(bladeGlow, (0.26 + 0.16 * Math.sin(Math.PI * strike)) * fadeOut);

        // Серповидный росчерк в зоне цели во время удара.
        const showTrail = strike > 0.12 && strike < 1 && !miss;
        if (showTrail) {
          const tp = clamp01((strike - 0.12) / 0.88);
          trail.visible = true;
          const trailRotBase =
            archetype === 'mace'
              ? -1.3 + easeOut(tp) * 1.8
              : archetype === 'axe'
                ? -1.15 + easeOut(tp) * 1.65
                : -1.1 + easeOut(tp) * 1.55;
          trail.position.set(mx - f.ux * 6 * scale, my - f.uy * 6 * scale, 0.78);
          trail.rotation.z = f.angle + trailRotBase;
          const ts = planeW * spec.trailScale * (crit ? 1.12 : 1);
          trail.scale.set(ts, ts * 0.72, 1);
          setOpacity(trail, Math.sin(Math.min(1, tp * 1.06) * Math.PI) * 0.84);
        } else {
          trail.visible = false;
        }
        thrustTrail.visible = false;
      } else {
        // Колющий выпад: рукоять уходит вперёд, острие прокалывает цель.
        const offset = startOffset + (finalOffset - startOffset) * se;
        const px = f.a.x + f.ux * offset + nx * missPush * se;
        const py = f.a.y + f.uy * offset + ny * missPush * se;
        const ang = f.angle + spec.rotFrom + (spec.rotTo - spec.rotFrom) * se;
        pivot.position.set(px, py, 0.86);
        pivot.rotation.z = ang;
        weapon.position.set(planeW * 0.42, 0, 0);
        weapon.scale.set(planeW, planeH, 1);
        setOpacity(weapon, fadeOut * 0.98);
        bladeGlow.position.set(planeW * 0.62, 0, -0.02);
        bladeGlow.scale.set(planeW * 1.05, planeH * 1.5, 1);
        setOpacity(bladeGlow, 0.24 * fadeOut);
        trail.visible = false;
        const showThrust = strike > 0.05 && strike <= 1 && !miss;
        if (showThrust) {
          // Тонкий росчерк позади острия вдоль линии укола (не «облако» у атакующего).
          const tipX = px + f.ux * tipLocal;
          const tipY = py + f.uy * tipLocal;
          const ls = Math.max(6 * scale, pullback * se);
          thrustTrail.visible = true;
          thrustTrail.position.set(tipX - f.ux * ls * 0.5, tipY - f.uy * ls * 0.5, 0.8);
          thrustTrail.rotation.z = f.angle;
          thrustTrail.scale.set(ls, 3.4 * scale, 1);
          setOpacity(thrustTrail, Math.sin(Math.min(1, strike) * Math.PI) * 0.5);
        } else {
          thrustTrail.visible = false;
        }
      }

      const ip = tt >= hitAt ? clamp01((tt - hitAt) / ATK_IMPACT) : -1;
      impact.update(miss ? -1 : ip, f.b, scale, color, crit, kind);
    },
    dispose: () => {
      group.clear();
      weapon.material.dispose();
      bladeGlow.material.dispose();
      trail.material.dispose();
      thrustTrail.material.dispose();
      impact.dispose();
    },
  };
}

// ── Безоружный удар ───────────────────────────────────────────────────────────

function unarmedVisual(outcome: AttackOutcome): WeaponAttackFxVisual {
  const color = typeColor('bludgeoning');
  const group = new THREE.Group();
  const pivot = new THREE.Group();
  const fist = sprite(fistTex, '#ffffff', false);
  const glow = sprite(glowTex, '#ffe4bd', true);
  pivot.add(glow, fist);
  const streak = sprite(glowTex, '#ffe4bd', true);
  const impact = createImpactFx(91, color, 'blunt');
  group.add(streak, pivot, impact.group);
  const miss = outcome === 'miss';
  const crit = outcome === 'crit';

  return {
    group,
    update: (t, ctx) => {
      if (t < -0.02 || t > 1.02) {
        group.visible = false;
        impact.group.visible = false;
        return;
      }
      group.visible = true;
      const tt = clamp01(t);
      const f = frame(ctx);
      const scale = f.scale;
      const hitAt = ATK_HIT;
      const windup = ATK_WINDUP;
      const strike = tt < windup ? 0 : clamp01((tt - windup) / (hitAt - windup));
      const se = easeOut(strike);
      const fade = atkFade(tt);
      const planeW = 92 * scale * (crit ? 1.12 : 1);
      const sideOff = miss ? 28 * scale : 0;
      const nx = -f.uy;
      const ny = f.ux;
      const finalOffset = Math.max(6 * scale, f.len - planeW * 0.82);
      const back = tt < windup ? 1 - tt / windup : 0;
      const offset = 10 * scale + (finalOffset - 10 * scale) * se - back * 12 * scale;
      const px = f.a.x + f.ux * offset + nx * sideOff * se;
      const py = f.a.y + f.uy * offset + ny * sideOff * se;
      const ang = f.angle - 0.5 + 0.62 * se - back * 0.15;
      pivot.position.set(px, py, 0.86);
      pivot.rotation.z = ang;
      fist.position.set(planeW * 0.42, 0, 0);
      fist.scale.set(planeW, planeW * 0.5, 1);
      setOpacity(fist, fade * (tt < windup ? 0.55 + 0.43 * (1 - back) : 0.98));
      glow.position.set(planeW * 0.6, 0, -0.02);
      glow.scale.set(planeW * 0.85, planeW * 0.55, 1);
      setOpacity(glow, fade * (0.18 + 0.14 * Math.sin(Math.PI * strike)));
      const tail = Math.max(6 * scale, offset - planeW * 0.9);
      const tx = f.a.x + f.ux * ((tail + offset) / 2);
      const ty = f.a.y + f.uy * ((tail + offset) / 2);
      streak.position.set(tx - f.ux * 8 * scale + nx * sideOff * 0.5, ty - f.uy * 8 * scale + ny * sideOff * 0.5, 0.8);
      streak.rotation.z = f.angle;
      streak.scale.set(planeW * (0.8 + 0.4 * se), planeW * 0.3, 1);
      setOpacity(streak, fade * (strike <= 0 ? 0.08 : Math.sin(Math.min(1, strike) * Math.PI) * 0.5));
      const ip = tt >= hitAt ? clamp01((tt - hitAt) / ATK_IMPACT) : -1;
      impact.update(miss ? -1 : ip, f.b, scale, color, crit, 'blunt');
    },
    dispose: () => {
      group.clear();
      fist.material.dispose();
      glow.material.dispose();
      streak.material.dispose();
      impact.dispose();
    },
  };
}

// ── Дальний бой: лук, арбалет, метательное ────────────────────────────────────

function rangedVisual(archetype: 'bow' | 'crossbow' | 'thrown', outcome: AttackOutcome): WeaponAttackFxVisual {
  const info = WEAPON_ATTACK_ARCHETYPES.find((a) => a.key === archetype)!;
  const color = typeColor(info.damageType);
  const group = new THREE.Group();
  const proj =
    archetype === 'thrown' ? sprite(axeTex, '#ffffff', false) : sprite(archetype === 'crossbow' ? boltTex : arrowTex, '#ffffff', false);
  const trail = sprite(glowTex, color, true);
  const trail2 = sprite(glowTex, color, true);
  const bow = archetype === 'bow' ? sprite(bowTex, '#ffffff', false) : archetype === 'crossbow' ? sprite(crossbowTex, '#ffffff', false) : null;
  const launch = sprite(glowTex, color, true);
  const puff = sprite(smokeTex, '#d8cfc0', false);
  const impact = createImpactFx(archetype.length * 23 + 5, color, 'pierce');
  group.add(puff, trail, trail2);
  if (bow) group.add(bow);
  group.add(proj, launch, impact.group);
  const miss = outcome === 'miss';
  const crit = outcome === 'crit';
  const hitAt = ATK_HIT;
  const releaseAt = archetype === 'bow' ? 0.14 : archetype === 'crossbow' ? 0.1 : 0.04;

  return {
    group,
    update: (t, ctx) => {
      if (t < -0.02 || t > 1.02) {
        group.visible = false;
        impact.group.visible = false;
        return;
      }
      group.visible = true;
      const tt = clamp01(t);
      const f = frame(ctx);
      const scale = f.scale;
      const draw = clamp01(tt / releaseAt);
      const shot = clamp01((tt - releaseAt) / (hitAt - releaseAt));
      const te = archetype === 'crossbow' ? easeInOut(shot) * 0.25 + easeOut(shot) * 0.75 : easeOut(shot);
      const arc = archetype === 'bow' ? 18 * scale : archetype === 'thrown' ? 26 * scale : 3 * scale;
      const side = miss ? 26 * scale * Math.min(1, te) : 0;
      const path = (u: number) => {
        const x = f.a.x + f.dx * u;
        const y = f.a.y + f.dy * u - Math.sin(Math.PI * clamp01(u)) * arc;
        return { x, y };
      };
      const over = miss ? clamp01((tt - hitAt) / 0.3) * 0.22 : 0;
      const u = Math.min(1.22, te * (1 + over) + over * 0.25);
      const pos = path(clamp01(u));
      const post = { x: pos.x - f.uy * side, y: pos.y + f.ux * side };
      const projW = (archetype === 'thrown' ? 58 : archetype === 'bow' ? 78 : 68) * scale * (crit ? 1.08 : 1);
      const nock = {
        x: f.a.x + f.ux * 30 * scale,
        y: f.a.y + f.uy * 30 * scale,
      };

      if (tt < releaseAt) {
        // Натяжение/замах: снаряд у руки, лук/арбалет наготове.
        const pulled = 10 * draw * scale;
        proj.position.set(nock.x - f.ux * pulled, nock.y - f.uy * pulled, 0.86);
        proj.rotation.z = f.angle + (archetype === 'thrown' ? -1.2 + draw * 1.0 : 0);
        proj.scale.set(projW, projW * 0.5, 1);
        setOpacity(proj, 0.98);
        trail.visible = false;
        trail2.visible = false;
        launch.visible = false;
        puff.visible = false;
        if (bow) {
          bow.visible = true;
          const bw = (archetype === 'bow' ? 100 : 112) * scale * (1 - 0.04 * draw);
          bow.position.set(f.a.x + f.ux * 18 * scale, f.a.y + f.uy * 18 * scale, 0.82);
          bow.rotation.z = f.angle;
          bow.scale.set(bw, bw * 0.5, 1);
          setOpacity(bow, 0.9);
        }
        impact.group.visible = false;
        return;
      }

      const after = tt - releaseAt;
      const sinceRelease = clamp01(after / 0.2);
      proj.position.set(post.x + f.ux * projW * 0.28, post.y + f.uy * projW * 0.28, 0.86);
      proj.rotation.z = f.angle + (archetype === 'thrown' ? (after / 0.32) * 10 : 0);
      proj.scale.set(projW, projW * 0.5, 1);
      setOpacity(proj, tt < hitAt + 0.14 ? 0.98 : Math.max(0, 1 - (tt - hitAt - 0.14) / 0.14));
      const prev = path(clamp01(u - 0.08));
      const prev2 = path(clamp01(u - 0.16));
      const fadeTrail = te >= 1 && tt > hitAt ? Math.max(0, 1 - (tt - hitAt) / 0.2) : 1;
      trail.visible = true;
      trail.position.set(prev.x - f.uy * side * 0.5, prev.y + f.ux * side * 0.5, 0.8);
      trail.scale.set(32 * scale, 32 * scale, 1);
      setOpacity(trail, 0.62 * fadeTrail);
      trail2.visible = true;
      trail2.position.set(prev2.x - f.uy * side * 0.5, prev2.y + f.ux * side * 0.5, 0.78);
      trail2.scale.set(22 * scale, 22 * scale, 1);
      setOpacity(trail2, 0.42 * fadeTrail);
      if (bow) {
        const visible = sinceRelease < 1;
        bow.visible = visible;
        if (visible) {
          const kick = Math.sin(Math.PI * sinceRelease) * 4 * scale;
          const bw = (archetype === 'bow' ? 100 : 112) * scale * (1 + 0.06 * sinceRelease);
          bow.position.set(
            f.a.x + f.ux * (18 - kick / scale) * scale,
            f.a.y + f.uy * (18 - kick / scale) * scale,
            0.82
          );
          bow.rotation.z = f.angle - 0.06 * sinceRelease;
          bow.scale.set(bw, bw * 0.5, 1);
          setOpacity(bow, (1 - sinceRelease) * 0.9);
        }
      }
      const launchP = clamp01(sinceRelease * 1.4);
      launch.visible = launchP < 1;
      if (launch.visible) {
        launch.position.set(f.a.x + f.ux * 30 * scale, f.a.y + f.uy * 30 * scale, 0.84);
        const ls = (archetype === 'crossbow' ? 44 : 36) * scale * (0.5 + launchP);
        launch.scale.set(ls, ls, 1);
        setOpacity(launch, (1 - launchP) * 0.85);
      }
      if (archetype === 'crossbow' && sinceRelease < 1) {
        puff.visible = true;
        puff.position.set(f.a.x + f.ux * 24 * scale, f.a.y + f.uy * 24 * scale, 0.8);
        const ps = (26 + sinceRelease * 26) * scale;
        puff.scale.set(ps, ps, 1);
        setOpacity(puff, (1 - sinceRelease) * 0.35);
      } else {
        puff.visible = false;
      }
      const ip = tt >= hitAt ? clamp01((tt - hitAt) / ATK_IMPACT) : -1;
      impact.update(miss ? -1 : ip, f.b, scale, color, crit, 'pierce');
    },
    dispose: () => {
      group.clear();
      proj.material.dispose();
      trail.material.dispose();
      trail2.material.dispose();
      bow?.material.dispose();
      launch.material.dispose();
      puff.material.dispose();
      impact.dispose();
    },
  };
}

// ── Хлыст ─────────────────────────────────────────────────────────────────────

function whipVisual(outcome: AttackOutcome): WeaponAttackFxVisual {
  const color = typeColor('slashing');
  const group = new THREE.Group();
  const segments = 20;
  const positions = new Float32Array((segments + 1) * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const makeLine = (c: string, opacity: number) =>
    new THREE.Line(
      geometry.clone(),
      new THREE.LineBasicMaterial({
        color: c,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      })
    );
  const line = makeLine('#f3e7d4', 0.95);
  const line2 = makeLine(color, 0.6);
  const line3 = makeLine('#fff6e6', 0.35);
  for (const l of [line, line2, line3]) l.frustumCulled = false;
  const handle = sprite(whipHandleTex, '#ffffff', false);
  const tip = sprite(glowTex, color, true);
  const crack = sprite(slashArcTex, '#fff0d8', true);
  const impact = createImpactFx(77, color, 'slash');
  group.add(line, line2, line3, handle, tip, crack, impact.group);
  const miss = outcome === 'miss';
  const crit = outcome === 'crit';

  return {
    group,
    update: (t, ctx) => {
      if (t < -0.02 || t > 1.02) {
        group.visible = false;
        impact.group.visible = false;
        return;
      }
      group.visible = true;
      const tt = clamp01(t);
      const f = frame(ctx);
      const scale = f.scale;
      const windup = ATK_WINDUP;
      const hitAt = ATK_HIT;
      const endAt = ATK_END;
      const fade = atkFade(tt, endAt);
      const side = miss ? 24 * scale : 0;
      const target = { x: f.b.x - f.uy * side, y: f.b.y + f.ux * side };
      const sx = f.a.x + f.ux * 20 * scale;
      const sy = f.a.y + f.uy * 20 * scale;
      const nx = -f.uy;
      const ny = f.ux;
      // Замах: хлыст свивается у рукояти; удар: волна бежит к цели.
      const strike = tt < windup ? 0 : clamp01((tt - windup) / (hitAt - windup));
      const se = easeOut(strike);
      const coil = tt < windup ? 1 - tt / windup : 0;
      const reach = Math.min(1, se) * (1 - 0.28 * coil);
      const writeCurve = (geo: THREE.BufferGeometry, bend: number, offset: number) => {
        const attr = geo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i <= segments; i++) {
          const u = (i / segments) * reach;
          const waveAmp = (u < 0.03 ? 0 : 20 * scale * Math.sin(Math.PI * u)) * (0.35 + 0.65 * (tt < windup ? coil : 1));
          const wave = Math.sin(Math.PI * u * 2.4 - tt * 18 + bend) * waveAmp;
          attr.setXYZ(
            i,
            sx + (target.x - sx) * u + nx * (wave + offset) - f.ux * coil * 14 * scale,
            sy + (target.y - sy) * u + ny * (wave + offset) - f.uy * coil * 14 * scale,
            0.84
          );
        }
        attr.needsUpdate = true;
      };
      writeCurve(line.geometry, 0, 0);
      writeCurve(line2.geometry, 0.5, 1.1 * scale);
      writeCurve(line3.geometry, -0.5, -1.1 * scale);
      line.material.opacity = 0.95 * fade * (tt < windup ? 0.85 : 1);
      line2.material.opacity = 0.6 * fade;
      line3.material.opacity = 0.35 * fade;
      handle.position.set(sx, sy, 0.87);
      handle.rotation.z = f.angle;
      const hw = 42 * scale;
      handle.scale.set(hw, hw * 0.5, 1);
      setOpacity(handle, 0.95 * fade);
      const tipP = clamp01((tt - windup) / (hitAt - windup));
      const tipPos = {
        x: sx + (target.x - sx) * reach,
        y: sy + (target.y - sy) * reach,
      };
      tip.position.set(tipPos.x, tipPos.y, 0.87);
      const ts = 30 * scale * (crit ? 1.25 : 1);
      tip.scale.set(ts, ts, 1);
      setOpacity(tip, tipP > 0.1 ? (tipP >= 1 ? 0.9 * fade : 0.35 * tipP) : 0);
      const crackP = tt >= hitAt ? clamp01((tt - hitAt) / 0.2) : -1;
      if (crackP >= 0 && crackP <= 1 && !miss) {
        crack.visible = true;
        crack.position.set(target.x, target.y, 0.88);
        crack.rotation.z = f.angle + 0.5;
        const cs = (24 + crackP * 30) * scale * (crit ? 1.2 : 1);
        crack.scale.set(cs, cs * 0.5, 1);
        setOpacity(crack, (1 - crackP) * 0.95);
      } else {
        crack.visible = false;
      }
      const ip = tt >= hitAt ? clamp01((tt - hitAt) / ATK_IMPACT) : -1;
      impact.update(miss ? -1 : ip, f.b, scale, color, crit, 'slash');
    },
    dispose: () => {
      group.clear();
      geometry.dispose();
      for (const l of [line, line2, line3]) {
        l.geometry.dispose();
        l.material.dispose();
      }
      handle.material.dispose();
      tip.material.dispose();
      crack.material.dispose();
      impact.dispose();
    },
  };
}

// ── Природное оружие ──────────────────────────────────────────────────────────

function biteVisual(outcome: AttackOutcome, variant = 0): WeaponAttackFxVisual {
  const color = typeColor('piercing');
  const group = new THREE.Group();
  const maw = new THREE.Group();
  const topPivot = new THREE.Group();
  const bottomPivot = new THREE.Group();
  const top = sprite(jawTopTex, '#ffffff', false);
  const bottom = sprite(jawBottomTex, '#ffffff', false);
  const mouth = sprite(glowTex, '#7f1d1d', false);
  topPivot.add(top);
  bottomPivot.add(bottom);
  maw.add(mouth, topPivot, bottomPivot);
  const impact = createImpactFx(131, color, 'pierce');
  group.add(maw, impact.group);
  const miss = outcome === 'miss';
  const crit = outcome === 'crit';
  const style = variant % 3;
  // Верхняя челюсть — выше, нижняя — ниже; клыки смотрят вправо (к цели), шарнир слева.
  const openAngle = style === 2 ? 0.44 : style === 1 ? 0.38 : 0.34;

  return {
    group,
    update: (t, ctx) => {
      if (t < -0.02 || t > 1.02) {
        group.visible = false;
        impact.group.visible = false;
        return;
      }
      group.visible = true;
      const tt = clamp01(t);
      const f = frame(ctx);
      const scale = f.scale;
      const windup = 0.1;
      const snapAt = 0.2;
      const hitAt = ATK_HIT;
      const endAt = ATK_END;
      const fade = atkFade(tt, endAt);
      const planeW =
        Math.max(78 * scale, Math.min(128 * scale, f.len * 0.94)) * (crit ? 1.08 : 1) * (style === 2 ? 1.06 : 1);
      const planeH = planeW * 0.5;
      const side = miss ? 30 * scale : 0;
      const nx = -f.uy;
      const ny = f.ux;
      const approach = easeOut(clamp01((tt - 0.02) / (hitAt - 0.02)));
      const maxReach = Math.max(8 * scale, f.len - planeW * 0.56);
      const startReach = Math.min(maxReach, Math.max(4 * scale, f.len * 0.12));
      const reach = startReach + (maxReach - startReach) * approach;
      // Вариант 1 — прыжок сверху, вариант 2 — длинный низкий выпад.
      const arcSide = style === 1 ? -34 * scale * (1 - approach) : style === 2 ? 26 * scale * (1 - approach) : 0;
      const tilt = style === 1 ? -0.48 * (1 - approach) : style === 2 ? 0.36 * (1 - approach) : 0;
      const px = f.a.x + f.ux * reach + nx * (side * approach + arcSide);
      const py = f.a.y + f.uy * reach + ny * (side * approach + arcSide);
      maw.position.set(px, py, 0.86);
      maw.rotation.z = f.angle + tilt;

      let openFrac: number;
      if (tt < windup) openFrac = easeOut(tt / windup);
      else if (tt < snapAt) openFrac = 1;
      else openFrac = 1 - easeInOut(clamp01((tt - snapAt) / (hitAt - snapAt)));
      const shake = tt > hitAt && tt < hitAt + 0.1 ? Math.sin((tt - hitAt) * 170) * 2.2 * scale : 0;

      // Центр спрайта — середина текстуры; сдвигаем меш, чтобы шарнир (36, 64) попал в origin pivot.
      const hingeShift = planeW * (0.5 - JAW_HINGE_X);
      const topAngle = -openAngle * openFrac;
      const bottomAngle = openAngle * openFrac;
      topPivot.rotation.z = topAngle;
      bottomPivot.rotation.z = bottomAngle;
      // scale.y отрицательный: ось Y камеры направлена вниз, иначе текстуры челюстей зеркалятся
      // по вертикали и верхняя челюсть рисуется как нижняя (челюсти идут навстречу друг другу).
      top.position.set(hingeShift, 0, 0.03);
      top.scale.set(planeW, -planeH, 1);
      bottom.position.set(hingeShift, 0, 0.02);
      bottom.scale.set(planeW, -planeH, 1);
      setOpacity(top, fade * 0.98);
      setOpacity(bottom, fade * 0.98);
      // Тёмная глотка видна между раскрытыми челюстями (координаты от шарнира).
      mouth.position.set(planeW * 0.36 + shake, 0, 0.01);
      mouth.scale.set(planeW * (0.36 + openFrac * 0.22), planeH * (0.18 + openFrac * 0.58), 1);
      setOpacity(mouth, fade * openFrac * 0.85);
      const ip = tt >= hitAt ? clamp01((tt - hitAt) / ATK_IMPACT) : -1;
      impact.update(miss ? -1 : ip, f.b, scale, color, crit, 'pierce');
    },
    dispose: () => {
      group.clear();
      top.material.dispose();
      bottom.material.dispose();
      mouth.material.dispose();
      impact.dispose();
    },
  };
}

function clawVisual(outcome: AttackOutcome, variant = 0): WeaponAttackFxVisual {
  const color = '#ff7a3d';
  const group = new THREE.Group();
  // Четыре одновременных чётких росчерка.
  const slashes = [0, 1, 2, 3].map(() => sprite(clawMarkTex, '#ffffff', true));
  const impact = createImpactFx(151, color, 'slash');
  for (const s of slashes) group.add(s);
  group.add(impact.group);
  const miss = outcome === 'miss';
  const crit = outcome === 'crit';
  const style = variant % 3;

  return {
    group,
    update: (t, ctx) => {
      if (t < -0.02 || t > 1.02) {
        group.visible = false;
        impact.group.visible = false;
        return;
      }
      group.visible = true;
      const tt = clamp01(t);
      const f = frame(ctx);
      const scale = f.scale;
      // Быстрый удар: за ~0.22 доли таймлайна, сразу все четыре полосы (эталон скорости).
      const startAt = 0.1;
      const hitAt = ATK_HIT;
      const endAt = ATK_END;
      const fade = atkFade(tt, endAt);
      const side = miss ? 26 * scale : 0;
      const nx = -f.uy;
      const ny = f.ux;
      const cx = f.b.x - f.uy * side;
      const cy = f.b.y + f.ux * side;
      const swipe = clamp01((tt - startAt) / (hitAt - startAt));
      const e = easeOut(swipe);
      const along = (-22 + 28 * e) * scale;
      const visible = swipe > 0 && tt <= endAt;
      const fadeAfter = tt > hitAt + 0.03 ? Math.max(0, 1 - (tt - hitAt - 0.03) / (endAt - hitAt - 0.03)) : 1;
      slashes.forEach((mesh, i) => {
        if (!visible) {
          mesh.visible = false;
          return;
        }
        const rank = i - 1.5;
        const gap = (style === 2 ? 17 : 14) * scale;
        const laneNow = style === 2 ? rank * gap * (0.5 + 0.5 * e) : rank * gap;
        const x = cx + f.ux * along + nx * laneNow;
        const y = cy + f.uy * along + ny * laneNow;
        mesh.position.set(x, y, 0.84 + i * 0.01);
        mesh.rotation.z =
          style === 1
            ? f.angle - 0.46 + e * 0.7 + rank * 0.08
            : style === 2
              ? f.angle + 0.28 - e * 0.52 + rank * 0.12
              : f.angle + 0.46 - e * 0.7 + rank * 0.08;
        const s = (50 + e * 14) * scale * (crit ? 1.15 : 1);
        mesh.scale.set(s, s * 0.46, 1);
        setOpacity(mesh, fade * Math.min(1, swipe * 7) * fadeAfter * 0.98);
      });
      const ip = tt >= hitAt ? clamp01((tt - hitAt) / ATK_IMPACT) : -1;
      impact.update(miss ? -1 : ip, f.b, scale, color, crit, 'slash');
    },
    dispose: () => {
      group.clear();
      for (const s of slashes) s.material.dispose();
      impact.dispose();
    },
  };
}

function stingVisual(outcome: AttackOutcome): WeaponAttackFxVisual {
  const venom = '#c8e64e';
  const group = new THREE.Group();
  const pivot = new THREE.Group();
  const sting = sprite(stingTex, '#ffffff', false);
  const glow = sprite(glowTex, '#d6ff6b', true);
  pivot.add(glow, sting);
  const streak = sprite(glowTex, '#e4ff8a', true);
  const drops = [
    sprite(dropTex, '#b7e34d', true),
    sprite(dropTex, '#e6ff92', true),
    sprite(dropTex, '#9ccf3c', true),
    sprite(dropTex, '#d4f56a', true),
  ];
  const impact = createImpactFx(171, venom, 'pierce');
  group.add(streak, pivot, ...drops, impact.group);
  const miss = outcome === 'miss';
  const crit = outcome === 'crit';
  // Остриё иглы в текстуре на x≈252/256.
  const tipOff = 0.485;

  return {
    group,
    update: (t, ctx) => {
      if (t < -0.02 || t > 1.02) {
        group.visible = false;
        impact.group.visible = false;
        return;
      }
      group.visible = true;
      const tt = clamp01(t);
      const f = frame(ctx);
      const scale = f.scale;
      const windup = 0.1;
      const hitAt = ATK_HIT;
      const endAt = ATK_END;
      const fade = atkFade(tt, endAt);
      const planeW = 124 * scale * (crit ? 1.12 : 1);
      const planeH = planeW * 0.5;
      const side = miss ? 28 * scale : 0;
      const nx = -f.uy;
      const ny = f.ux;
      // Замах-оттяжка → быстрый колющий выпад → отвод назад.
      const back = tt < windup ? 1 - tt / windup : 0;
      const strike = tt < windup ? 0 : clamp01((tt - windup) / (hitAt - windup));
      const se = easeOut(strike);
      const startOffset = 4 * scale;
      const finalOffset = Math.max(-8 * scale, f.len - planeW * tipOff + 10 * scale);
      const retract = tt > hitAt ? easeInOut(clamp01((tt - hitAt) / (endAt - hitAt))) * 26 * scale : 0;
      const offset = startOffset + (finalOffset - startOffset) * se - back * 14 * scale - retract;
      const px = f.a.x + f.ux * offset + nx * side * se;
      const py = f.a.y + f.uy * offset + ny * side * se - back * 4 * scale;
      const ang = f.angle + (-0.28 * back + 0.16 * se - 0.1 * (retract > 0 ? 1 : 0));
      pivot.position.set(px, py, 0.86);
      pivot.rotation.z = ang;
      sting.position.set(0, 0, 0);
      sting.scale.set(planeW, planeH, 1);
      setOpacity(sting, fade * 0.98);
      // Небольшое свечение у острия.
      glow.position.set(planeW * 0.34, 0, -0.02);
      glow.scale.set(planeW * 0.36, planeW * 0.22, 1);
      setOpacity(glow, fade * (0.14 + 0.22 * Math.sin(Math.PI * strike)));
      // Тонкий росчерк-игла по линии укола.
      const tipX = px + f.ux * planeW * tipOff;
      const tipY = py + f.uy * planeW * tipOff;
      const lineLen = planeW * 0.62;
      streak.position.set(tipX - f.ux * lineLen * 0.5, tipY - f.uy * lineLen * 0.5, 0.8);
      streak.rotation.z = f.angle;
      streak.scale.set(lineLen, 4.2 * scale, 1);
      setOpacity(streak, fade * (strike > 0 && strike < 1 ? Math.sin(Math.PI * strike) * 0.55 : 0));
      const ip = tt >= hitAt ? clamp01((tt - hitAt) / ATK_IMPACT) : -1;
      drops.forEach((mesh, i) => {
        if (miss || tt < hitAt) {
          mesh.visible = false;
          return;
        }
        const p = clamp01((tt - hitAt) / 0.36);
        const a = (i / drops.length) * Math.PI * 2 + 0.5;
        const d = (8 + 24 * easeOut(p)) * scale;
        mesh.position.set(f.b.x + Math.cos(a) * d, f.b.y + Math.sin(a) * d * 0.75 + p * p * 12 * scale, 0.78);
        mesh.rotation.z = -a + Math.PI / 2;
        const ds = (10 - 4 * p) * scale * (crit ? 1.2 : 1);
        mesh.scale.set(ds, ds, 1);
        setOpacity(mesh, (1 - p) * 0.9);
      });
      impact.update(miss ? -1 : ip, f.b, scale, venom, crit, 'pierce');
    },
    dispose: () => {
      group.clear();
      sting.material.dispose();
      glow.material.dispose();
      streak.material.dispose();
      for (const d of drops) d.material.dispose();
      impact.dispose();
    },
  };
}

function slamVisual(outcome: AttackOutcome): WeaponAttackFxVisual {
  const color = typeColor('bludgeoning');
  const group = new THREE.Group();
  const pivot = new THREE.Group();
  const limb = sprite(slamTex, '#ffffff', false);
  const glow = sprite(glowTex, '#d7c3a8', true);
  pivot.add(glow, limb);
  const impact = createImpactFx(191, color, 'blunt');
  group.add(pivot, impact.group);
  const miss = outcome === 'miss';
  const crit = outcome === 'crit';

  return {
    group,
    update: (t, ctx) => {
      if (t < -0.02 || t > 1.02) {
        group.visible = false;
        impact.group.visible = false;
        return;
      }
      group.visible = true;
      const tt = clamp01(t);
      const f = frame(ctx);
      const scale = f.scale;
      const windup = ATK_WINDUP;
      const hitAt = ATK_HIT;
      const endAt = ATK_END;
      const strike = tt < windup ? 0 : clamp01((tt - windup) / (hitAt - windup));
      const se = easeOut(strike);
      const fade = atkFade(tt, endAt);
      const planeW = 128 * scale * (crit ? 1.14 : 1);
      const planeH = planeW * 0.5;
      const side = miss ? 26 * scale : 0;
      const nx = -f.uy;
      const ny = f.ux;
      // Замах над головой и тяжёлое обрушение на цель.
      const back = tt < windup ? 1 - tt / windup : 0;
      const ang = f.angle + (-1.35 + 1.75 * se) - back * 0.25;
      const lunge = se * Math.min(14 * scale, Math.max(0, f.len - planeW * 0.62) * 0.45);
      const px = f.a.x + f.ux * (16 * scale + lunge) + nx * side * se;
      const py = f.a.y + f.uy * (16 * scale + lunge) + ny * side * se - back * 16 * scale;
      pivot.position.set(px, py, 0.86);
      pivot.rotation.z = ang;
      limb.position.set(planeW * 0.42, 0, 0);
      limb.scale.set(planeW, planeH, 1);
      const settle = tt > hitAt ? Math.max(0, 1 - (tt - hitAt) / 0.22) : 1;
      setOpacity(limb, fade * (0.98 - 0.1 * (1 - settle)));
      glow.position.set(planeW * 0.56, 0, -0.02);
      glow.scale.set(planeW * 1.2, planeH * 2.1, 1);
      setOpacity(glow, fade * (0.16 + 0.15 * Math.sin(Math.PI * strike)));
      const ip = tt >= hitAt ? clamp01((tt - hitAt) / ATK_IMPACT) : -1;
      impact.update(miss ? -1 : ip, f.b, scale * (crit ? 1.08 : 1), color, crit, 'blunt');
    },
    dispose: () => {
      group.clear();
      limb.material.dispose();
      glow.material.dispose();
      impact.dispose();
    },
  };
}

// ── Точка входа ───────────────────────────────────────────────────────────────

export function createWeaponAttackVisual(
  archetype: WeaponAttackArchetype,
  opts: { outcome?: AttackOutcome; damageType?: string; variant?: number } = {}
): WeaponAttackFxVisual {
  const outcome = opts.outcome ?? 'hit';
  const variant = opts.variant ?? 0;
  switch (archetype) {
    case 'bow':
    case 'crossbow':
    case 'thrown':
      return rangedVisual(archetype, outcome);
    case 'whip':
      return whipVisual(outcome);
    case 'unarmed':
      return unarmedVisual(outcome);
    case 'bite':
      return biteVisual(outcome, variant);
    case 'claw':
      return clawVisual(outcome, variant);
    case 'sting':
      return stingVisual(outcome);
    case 'slam':
      return slamVisual(outcome);
    default:
      return meleeWeaponVisual(archetype, outcome);
  }
}
