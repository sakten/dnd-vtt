import * as THREE from 'three';
import type { FxAnchor } from './timeline';
import {
  crackTex,
  fireballTex,
  glowTex,
  scorchTex,
  shockTex,
  smokeTex,
  sparkTex,
} from './textures';

/** Игровой Fireball (вариант B2): летящий 2.5D-шар, тень, взрыв и выжженная земля. */

export interface FireballFrameCtx {
  scale: number;
  project: (p: { x: number; y: number }) => { x: number; y: number };
  resolve: (a: FxAnchor) => { x: number; y: number } | null;
}

export interface FireballPhase {
  color: string;
  radius?: number;
  from?: FxAnchor;
  to?: FxAnchor;
}

export interface FireballVisual {
  group: THREE.Group;
  update: (t: number, ctx: FireballFrameCtx, phase: FireballPhase) => void;
  dispose: () => void;
}

const planeGeo = new THREE.PlaneGeometry(1, 1);
const TAU = Math.PI * 2;

type SpriteMesh = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

function sprite(
  tex: THREE.Texture,
  color: string,
  blending: THREE.Blending = THREE.AdditiveBlending,
  opacity = 1
): SpriteMesh {
  const material = new THREE.MeshBasicMaterial({
    map: tex,
    color,
    transparent: true,
    opacity,
    blending,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(planeGeo, material);
  mesh.frustumCulled = false;
  return mesh;
}

function place(
  mesh: SpriteMesh,
  x: number,
  y: number,
  sx: number,
  sy: number,
  opacity: number,
  rotation = 0
): void {
  mesh.position.set(x, y, 1);
  mesh.scale.set(sx, sy, 1);
  mesh.rotation.z = rotation;
  mesh.material.opacity = opacity;
}

function clamp(x: number, a = 0, b = 1): number {
  return Math.max(a, Math.min(b, x));
}

function easeOut(x: number): number {
  return 1 - Math.pow(1 - clamp(x), 3);
}

interface SparkSet {
  points: THREE.Points;
  positions: Float32Array;
  data: Array<{ angle: number; speed: number; lift: number }>;
}

function makeSparks(color: string): SparkSet {
  const count = 46;
  const positions = new Float32Array(count * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    map: sparkTex,
    color,
    size: 8,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return {
    points,
    positions,
    data: Array.from({ length: count }, (_, i) => ({
      angle: (i / count) * TAU + (i % 7) * 0.09,
      speed: 0.3 + (i % 6) * 0.12,
      lift: 0.2 + (i % 4) * 0.18,
    })),
  };
}

export function createFireballVisual(color: string): FireballVisual {
  const group = new THREE.Group();
  const pale = '#fff3c4';
  const scorch = sprite(scorchTex, '#1a0d08', THREE.NormalBlending, 0);
  scorch.renderOrder = -3;
  group.add(scorch);
  const cracks = sprite(crackTex, '#120806', THREE.NormalBlending, 0);
  cracks.renderOrder = -3;
  group.add(cracks);
  const ring = sprite(shockTex, pale, THREE.AdditiveBlending, 0);
  ring.renderOrder = 1;
  group.add(ring);
  const core = sprite(fireballTex, color, THREE.AdditiveBlending, 0);
  core.renderOrder = 2;
  group.add(core);
  const hot = sprite(glowTex, pale, THREE.AdditiveBlending, 0);
  hot.renderOrder = 3;
  group.add(hot);
  const flash = sprite(glowTex, pale, THREE.AdditiveBlending, 0);
  flash.renderOrder = 4;
  group.add(flash);
  const orb = sprite(fireballTex, color, THREE.AdditiveBlending, 0);
  orb.renderOrder = 3;
  group.add(orb);
  const orbShadow = sprite(scorchTex, '#000000', THREE.NormalBlending, 0);
  orbShadow.renderOrder = -3;
  group.add(orbShadow);
  const trails = Array.from({ length: 5 }, () => {
    const m = sprite(glowTex, pale, THREE.AdditiveBlending, 0);
    group.add(m);
    return m;
  });
  const petals = Array.from({ length: 9 }, () => {
    const m = sprite(glowTex, color, THREE.AdditiveBlending, 0);
    m.renderOrder = 0;
    group.add(m);
    return m;
  });
  const smoke = Array.from({ length: 5 }, (_, i) => {
    const m = sprite(smokeTex, '#2a211e', THREE.NormalBlending, 0);
    m.renderOrder = -2;
    group.add(m);
    return { mesh: m, phase: i * 1.3 + 0.4 };
  });
  const sparks = makeSparks(pale);
  group.add(sparks.points);

  return {
    group,
    update: (t, ctx, phase) => {
      const from = phase.from ? ctx.resolve(phase.from) : null;
      const to = phase.to ? ctx.resolve(phase.to) : null;
      if (!from || !to) {
        group.visible = false;
        return;
      }
      group.visible = true;
      const start = ctx.project(from);
      const end = ctx.project(to);
      const R = Math.max(20, (phase.radius ?? 100) * ctx.scale);
      const travelEnd = 0.3;
      const burstDur = 0.45;
      const travel = clamp(t / travelEnd);
      const impact = clamp((t - travelEnd) / burstDur);
      const body = easeOut(impact);
      const fade = clamp((t - travelEnd - burstDur * 0.55) / 0.45);
      const fadeBurst = Math.max(0, 1 - fade * 1.08);

      // Точка на земле и высота полёта.
      const groundX = start.x + (end.x - start.x) * travel;
      const groundY = start.y + (end.y - start.y) * travel;
      const arc = Math.sin(Math.PI * travel) * R * 0.5;
      const height = R * 0.16 + arc;

      if (t < travelEnd) {
        place(orb, groundX, groundY - height, R * 0.36, R * 0.36, 0.95);
        place(orbShadow, groundX, groundY + R * 0.08, R * 0.3, R * 0.1, 0.24 * (1 - travel * 0.4));
        trails.forEach((trail, i) => {
          const q = clamp(travel - (i + 1) * 0.045);
          const gx = start.x + (end.x - start.x) * q;
          const gy = start.y + (end.y - start.y) * q;
          const h = R * 0.16 + Math.sin(Math.PI * q) * R * 0.5;
          place(trail, gx, gy - h, R * (0.28 - i * 0.04), R * (0.28 - i * 0.04), (0.26 - i * 0.045) * (1 - travel * 0.2));
        });
      } else {
        place(orb, end.x, end.y, 0.01, 0.01, 0);
        place(orbShadow, end.x, end.y, 0.01, 0.01, 0);
        trails.forEach((trail) => place(trail, end.x, end.y, 0.01, 0.01, 0));
      }

      scorch.position.set(end.x, end.y + R * 0.14, 0.1);
      scorch.scale.set(R * 2.1, R * 0.82, 1);
      scorch.material.opacity = 0.18 + 0.38 * Math.min(1, impact * 3) * (1 - fade * 0.35);
      cracks.position.set(end.x, end.y + R * 0.15, 0.12);
      cracks.scale.set(R * 2.2, R * 0.9, 1);
      cracks.material.opacity = 0.46 * Math.min(1, impact * 4) * (1 - fade * 0.35);

      place(core, end.x, end.y - R * 0.14, R * (0.36 + 1.15 * body), R * (0.36 + 1.15 * body), 0.92 * fadeBurst);
      place(hot, end.x, end.y - R * 0.12, R * (0.25 + 0.7 * body), R * (0.25 + 0.7 * body), 0.75 * fadeBurst);
      place(flash, end.x, end.y - R * 0.1, R * (1.1 + 1.7 * body), R * (1.1 + 1.7 * body), 0.34 * Math.max(0, 1 - impact * 3));
      place(ring, end.x, end.y + R * 0.14, R * (0.4 + 2.2 * body), R * (0.15 + 0.7 * body), 0.55 * Math.max(0, 1 - impact * 1.2));

      petals.forEach((m, i) => {
        const q = clamp(impact * 1.35 - i * 0.015);
        const ang = (i / petals.length) * TAU + 0.3;
        const dist = R * (0.15 + 0.75 * body);
        const hgt = R * (0.35 + (i % 4) * 0.12) * (0.3 + q * 0.7);
        place(
          m,
          end.x + Math.cos(ang) * dist,
          end.y + Math.sin(ang) * dist * 0.55 - hgt * 0.4,
          R * (0.1 + (i % 3) * 0.015),
          hgt,
          0.32 * q * fadeBurst,
          ang - Math.PI / 2
        );
      });

      smoke.forEach((s, i) => {
        const q = clamp(impact * 1.15 - i * 0.07);
        const x = end.x + Math.cos(s.phase) * R * 0.35 * q;
        const y = end.y - R * 0.2 - R * (0.35 + (i % 3) * 0.12) * q;
        place(s.mesh, x, y, R * (0.45 + q * 0.55), R * (0.55 + q * 0.7), 0.12 * q * fadeBurst);
      });

      const attr = sparks.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < sparks.data.length; i++) {
        const d = sparks.data[i]!;
        const dist = R * d.speed * body;
        attr.setXYZ(
          i,
          end.x + Math.cos(d.angle) * dist,
          end.y + Math.sin(d.angle) * dist * 0.55 - R * d.lift * impact,
          1
        );
      }
      attr.needsUpdate = true;
      (sparks.points.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - impact * 1.08) * 0.9;
    },
    dispose: () => {
      group.traverse((node) => {
        if (node instanceof THREE.Mesh) node.material.dispose();
        if (node instanceof THREE.Points) {
          node.geometry.dispose();
          node.material.dispose();
        }
      });
    },
  };
}
