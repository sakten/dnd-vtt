import * as THREE from 'three';
import type { FxAnchor } from './timeline';
import { glowTex, kiteShieldTex, ringTex, shadowTex, sparkTex } from './textures';

/** Игровой Shield (вариант B1): компактные кайт-щиты, вращающиеся вокруг кастера. */

export interface ShieldFrameCtx {
  scale: number;
  project: (p: { x: number; y: number }) => { x: number; y: number };
  resolve: (a: FxAnchor) => { x: number; y: number } | null;
}

export interface ShieldPhase {
  color: string;
  radius?: number;
  to?: FxAnchor;
}

export interface ShieldVisual {
  group: THREE.Group;
  update: (t: number, ctx: ShieldFrameCtx, phase: ShieldPhase) => void;
  updatePersistent: (time: number, center: { x: number; y: number }, radius: number) => void;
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

function clamp(x: number, a = 0, b = 1): number {
  return Math.max(a, Math.min(b, x));
}

export function createShieldVisual(color: string): ShieldVisual {
  const group = new THREE.Group();
  const pale = '#eaf4ff';
  const ring = sprite(ringTex, color, THREE.AdditiveBlending, 0);
  group.add(ring);
  const haze = sprite(glowTex, pale, THREE.AdditiveBlending, 0);
  group.add(haze);
  const core = sprite(glowTex, pale, THREE.AdditiveBlending, 0);
  group.add(core);

  const kites = Array.from({ length: 5 }, (_, i) => {
    const shadow = sprite(shadowTex, '#000000', THREE.NormalBlending, 0);
    group.add(shadow);
    const body = sprite(kiteShieldTex, color, THREE.AdditiveBlending, 0);
    group.add(body);
    return { body, shadow, phase: (i / 5) * TAU };
  });

  const count = 18;
  const positions = new Float32Array(count * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    map: sparkTex,
    color: pale,
    size: 5,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.6,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
  const motes = new THREE.Points(geometry, material);
  motes.frustumCulled = false;
  group.add(motes);

  const layout = (c: { x: number; y: number }, R: number, a: number, orbit: number, clock: number): void => {
    ring.position.set(c.x, c.y, 0.1);
    ring.scale.set(R * 2.2, R * 2.2, 1);
    ring.rotation.z = orbit * 1.3;
    ring.material.opacity = 0.3 * a;
    haze.position.set(c.x, c.y, 0.12);
    haze.scale.set(R * 2.3, R * 2.3, 1);
    haze.material.opacity = 0.1 * a;
    core.position.set(c.x, c.y, 0.14);
    core.scale.set(R * 0.5, R * 0.5, 1);
    core.material.opacity = 0.12 * a;

    for (const kite of kites) {
      const ang = kite.phase + orbit;
      const dist = R;
      const x = c.x + Math.cos(ang) * dist;
      const groundY = c.y + Math.sin(ang) * dist;
      const depth = Math.max(-1, Math.min(1, (groundY - c.y) / Math.max(1, dist)));
      const height = R * 0.55 * (0.9 + 0.14 * depth);
      const y = groundY - height * 0.5 + Math.sin(clock * 2 + kite.phase) * 1.5;
      kite.body.position.set(x, y, 1.1 + depth * 0.01);
      kite.body.scale.set(height * 0.78, height, 1);
      kite.body.rotation.z = Math.sin(ang) * 0.12;
      kite.body.material.opacity = 0.82 * a;
      kite.shadow.position.set(x, groundY + 2, 0.3);
      kite.shadow.scale.set(height * 0.48, height * 0.14, 1);
      kite.shadow.material.opacity = 0.24 * a;
    }

    const attr = motes.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * TAU + orbit;
      const r = R * (0.35 + (i % 5) * 0.11);
      attr.setXYZ(i, c.x + Math.cos(ang) * r, c.y + Math.sin(ang) * r * 0.85, 1);
    }
    attr.needsUpdate = true;
    (motes.material as THREE.PointsMaterial).opacity = 0.45 * a;
  };

  return {
    group,
    update: (t, ctx, phase) => {
      const at = phase.to ? ctx.resolve(phase.to) : null;
      if (!at) {
        group.visible = false;
        return;
      }
      group.visible = true;
      const c = ctx.project(at);
      const R = Math.max(26, (phase.radius ?? 60) * ctx.scale);
      const appear = clamp(t / 0.15);
      const fade = 1 - clamp((t - 0.7) / 0.3);
      layout(c, R, appear * fade, t * 2.4, t * 4);
    },
    updatePersistent: (time, center, radius) => {
      group.visible = true;
      layout(center, Math.max(26, radius), 1, time * 0.55, time * 4);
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
