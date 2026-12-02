import * as THREE from 'three';

export function canvasTexture(draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx);
  return new THREE.CanvasTexture(canvas);
}

/** Свечение (ядро снаряда/вспышка). */
export const glowTex = canvasTexture((ctx) => {
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
});

/** Конус 53°: вершина слева по центру, раскрыв на весь правый край (длина = ширине). */
export const coneTex = canvasTexture((ctx) => {
  const g = ctx.createRadialGradient(0, 64, 0, 0, 64, 128);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.85, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0.4)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, 64);
  ctx.lineTo(128, 0);
  ctx.lineTo(128, 128);
  ctx.closePath();
  ctx.fill();
});

/** Язык пламени: вытянутая капля (для конусов — волна языков). */
export const tongueTex = canvasTexture((ctx) => {
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(64, 64, 28, 60, 0, 0, Math.PI * 2);
  ctx.fill();
});

/** Дух-страж: капюшон, мантия с волнистым краем и глаза. */
export const ghostTex = canvasTexture((ctx) => {
  const cx = 64;
  const glow = ctx.createRadialGradient(cx, 52, 0, cx, 52, 62);
  glow.addColorStop(0, 'rgba(255,255,255,0.5)');
  glow.addColorStop(0.5, 'rgba(255,255,255,0.14)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  ctx.save();
  ctx.translate(cx, 58);
  const k = 0.8;
  ctx.beginPath();
  ctx.moveTo(0, -46 * k);
  ctx.bezierCurveTo(24 * k, -46 * k, 38 * k, -24 * k, 36 * k, 0);
  ctx.bezierCurveTo(52 * k, 18 * k, 50 * k, 48 * k, 32 * k, 56 * k);
  ctx.lineTo(24 * k, 47 * k);
  ctx.lineTo(16 * k, 61 * k);
  ctx.lineTo(6 * k, 48 * k);
  ctx.lineTo(0, 64 * k);
  ctx.lineTo(-6 * k, 48 * k);
  ctx.lineTo(-16 * k, 61 * k);
  ctx.lineTo(-24 * k, 47 * k);
  ctx.lineTo(-32 * k, 56 * k);
  ctx.bezierCurveTo(-50 * k, 48 * k, -52 * k, 18 * k, -36 * k, 0);
  ctx.bezierCurveTo(-38 * k, -24 * k, -24 * k, -46 * k, 0, -46 * k);
  ctx.closePath();
  const body = ctx.createLinearGradient(0, -50 * k, 0, 66 * k);
  body.addColorStop(0, 'rgba(255,255,255,0.96)');
  body.addColorStop(0.55, 'rgba(240,250,255,0.82)');
  body.addColorStop(1, 'rgba(200,235,255,0.05)');
  ctx.fillStyle = body;
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = 'rgba(0,0,0,0.92)';
  ctx.beginPath();
  ctx.ellipse(0, -18 * k, 20 * k, 24 * k, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-8 * k, -20 * k, 3.2 * k, 4.8 * k, 0.2, 0, Math.PI * 2);
  ctx.ellipse(8 * k, -20 * k, 3.2 * k, 4.8 * k, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.shadowColor = 'rgba(255,255,255,0.9)';
  ctx.shadowBlur = 6 * k;
  ctx.beginPath();
  ctx.ellipse(-8 * k, -20 * k, 2 * k, 3.2 * k, 0.2, 0, Math.PI * 2);
  ctx.ellipse(8 * k, -20 * k, 2 * k, 3.2 * k, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
});
ghostTex.flipY = false;

/** Мягкая тень под стоящим духом. */
export const shadowTex = canvasTexture((ctx) => {
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.72)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.32)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
});
shadowTex.flipY = false;

/** Кольцо ауры. */
export const ringTex = canvasTexture((ctx) => {
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(64, 64, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.55;
  ctx.setLineDash([5, 9]);
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.stroke();
});
ringTex.flipY = false;

/** Искра/мотылёк. */
export const sparkTex = canvasTexture((ctx) => {
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 44);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
});
sparkTex.flipY = false;

/** Огненный шар: турбулентное ядро для Fireball. */
export const fireballTex = canvasTexture((ctx) => {
  const cx = 64;
  const cy = 64;
  const rand = (() => {
    let x = 1234567;
    return () => {
      x = (x * 1664525 + 1013904223) >>> 0;
      return x / 0xffffffff;
    };
  })();
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.2, 'rgba(255,248,190,1)');
  g.addColorStop(0.48, 'rgba(255,196,70,0.94)');
  g.addColorStop(0.72, 'rgba(255,110,25,0.7)');
  g.addColorStop(0.9, 'rgba(180,30,4,0.16)');
  g.addColorStop(1, 'rgba(90,10,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 32; i++) {
    const a = rand() * Math.PI * 2;
    const r = 12 + rand() * 38;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    const rr = 4 + rand() * 12;
    const blob = ctx.createRadialGradient(x, y, 0, x, y, rr);
    blob.addColorStop(0, `rgba(255,${180 + Math.floor(rand() * 60)},80,${0.1 + rand() * 0.16})`);
    blob.addColorStop(1, 'rgba(255,80,10,0)');
    ctx.fillStyle = blob;
    ctx.beginPath();
    ctx.arc(x, y, rr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
});

/** Дым/пепел. */
export const smokeTex = canvasTexture((ctx) => {
  const cx = 64;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = 9 + (i % 4) * 7;
    const x = cx + Math.cos(a) * r;
    const y = cx + Math.sin(a) * r;
    const rr = 18 + (i % 3) * 8;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.08)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rr, 0, Math.PI * 2);
    ctx.fill();
  }
});

/** Ударная волна. */
export const shockTex = canvasTexture((ctx) => {
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 3;
  ctx.shadowColor = 'rgba(255,220,160,0.8)';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(64, 64, 54, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.stroke();
});

/** Выжженная земля. */
export const scorchTex = canvasTexture((ctx) => {
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.8)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(64, 64, 62, 34, 0, 0, Math.PI * 2);
  ctx.fill();
});

/** Кайт-щит для Shield (B1). */
export const kiteShieldTex = canvasTexture((ctx) => {
  const s = 128;
  ctx.beginPath();
  ctx.moveTo(s * 0.2, s * 0.14);
  ctx.lineTo(s * 0.8, s * 0.14);
  ctx.bezierCurveTo(s * 0.84, s * 0.4, s * 0.72, s * 0.7, s * 0.5, s * 0.94);
  ctx.bezierCurveTo(s * 0.28, s * 0.7, s * 0.16, s * 0.4, s * 0.2, s * 0.14);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, s * 0.14, 0, s * 0.94);
  g.addColorStop(0, 'rgba(255,255,255,0.28)');
  g.addColorStop(0.55, 'rgba(235,248,255,0.14)');
  g.addColorStop(1, 'rgba(210,235,255,0.03)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.94)';
  ctx.lineWidth = 4;
  ctx.shadowColor = 'rgba(255,255,255,0.8)';
  ctx.shadowBlur = 8;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.38)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(s * 0.5, s * 0.22);
  ctx.lineTo(s * 0.5, s * 0.76);
  ctx.moveTo(s * 0.34, s * 0.38);
  ctx.lineTo(s * 0.66, s * 0.38);
  ctx.stroke();
});
// Постоянная сцена Shield рендерится с экранной осью Y вниз.
kiteShieldTex.flipY = false;

/** Трещины на земле. */
export const crackTex = canvasTexture((ctx) => {
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.2;
    let x = 64;
    let y = 64;
    ctx.lineWidth = 1 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 1; k <= 5; k++) {
      const u = k / 5;
      x = 64 + Math.cos(a + (i % 3) * 0.08) * 52 * u;
      y = 64 + Math.sin(a + (i % 3) * 0.08) * 52 * u;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
});
