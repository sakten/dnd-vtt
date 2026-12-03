import * as THREE from 'three';
import type { ZoneInstance } from 'shared/domain';
import { ghostTex, glowTex, ringTex, shadowTex, sparkTex } from './textures';

/**
 * Постоянная аура Spirit Guardians (вариант B1): пять стражей стоят на земле
 * вокруг кастера, пока жива зона. Геометрия — экранные px, поэтому оверлей
 * обновляет позицию и радиус каждый кадр.
 */

export interface SpiritGuardiansVisual {
  group: THREE.Group;
  update: (time: number, center: { x: number; y: number }, radius: number) => void;
  dispose: () => void;
}

interface Standing {
  body: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  phase: number;
}

const planeGeo = new THREE.PlaneGeometry(1, 1);

function sprite(
  tex: THREE.Texture,
  color: string,
  blending: THREE.Blending = THREE.AdditiveBlending,
  opacity = 1
): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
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

/** Цвет ауры по выбранному при касте типу урона (излучение/некротика). */
export function spiritGuardiansColor(zone: ZoneInstance): string {
  const types =
    zone.triggers?.enter?.damage?.types ??
    zone.triggers?.startOfTurn?.damage?.types ??
    zone.aura?.damage?.types ??
    [];
  return types.includes('necrotic') ? '#67f2a3' : '#8fd8ff';
}

export function createSpiritGuardiansVisual(color: string): SpiritGuardiansVisual {
  const group = new THREE.Group();
  const pale = color === '#67f2a3' ? '#d8ffe8' : '#e8fbff';
  const mist = new THREE.Color(color).multiplyScalar(0.62).getStyle();

  const ring = sprite(ringTex, color, THREE.AdditiveBlending, 0.34);
  group.add(ring);
  const haze = sprite(glowTex, mist, THREE.AdditiveBlending, 0.16);
  group.add(haze);

  const units: Standing[] = Array.from({ length: 5 }, (_, i) => {
    const shadow = sprite(shadowTex, '#000000', THREE.NormalBlending, 0.3);
    group.add(shadow);
    const body = sprite(ghostTex, color, THREE.AdditiveBlending, 0.72);
    group.add(body);
    return { body, shadow, phase: (i / 5) * Math.PI * 2 };
  });

  const trails = Array.from({ length: 5 }, (_, i) => {
    const trail = sprite(ghostTex, mist, THREE.AdditiveBlending, 0.14);
    group.add(trail);
    return { mesh: trail, phase: (i / 5) * Math.PI * 2 - 0.2 };
  });

  const count = 28;
  const positions = new Float32Array(count * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    map: sparkTex,
    color: pale,
    size: 7,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
  const motes = new THREE.Points(geometry, material);
  motes.frustumCulled = false;
  group.add(motes);

  return {
    group,
    update: (time, center, radius) => {
      const cx = center.x;
      const cy = center.y;
      const R = Math.max(24, radius);
      ring.position.set(cx, cy, 0.1);
      ring.scale.set(R * 2.15, R * 2.15, 1);
      ring.rotation.z = time * 0.08;
      ring.material.opacity = 0.3 + 0.04 * Math.sin(time * 1.3);

      haze.position.set(cx, cy, 0.12);
      haze.scale.set(R * 2.4, R * 2.0, 1);
      haze.material.opacity = 0.13;

      for (const unit of units) {
        const angle = unit.phase + time * 0.42;
        const rad = R * 0.6;
        const groundX = cx + Math.cos(angle) * rad;
        const groundY = cy + Math.sin(angle) * rad;
        const depth = (groundY - cy) / Math.max(1, rad);
        const height = R * 1.05 * (0.86 + 0.14 * depth);
        const bob = Math.sin(time * 2.1 + unit.phase) * 2.4;
        unit.body.position.set(groundX, groundY - height * 0.5 - R * 0.03 + bob, 1.1 + depth * 0.01);
        unit.body.scale.set(height * 0.92, height, 1);
        unit.body.rotation.z = Math.sin(time * 1.7 + unit.phase) * 0.04;
        unit.body.material.opacity = 0.66 + 0.14 * Math.sin(time * 1.9 + unit.phase);
        unit.shadow.position.set(groundX, groundY + 2, 0.3);
        unit.shadow.scale.set(height * 0.62, height * 0.18, 1);
        unit.shadow.material.opacity = 0.26 + 0.06 * Math.sin(time * 2 + unit.phase);
      }

      for (const trail of trails) {
        const angle = trail.phase + time * 0.42;
        const rad = R * 0.62;
        const groundX = cx + Math.cos(angle) * rad;
        const groundY = cy + Math.sin(angle) * rad;
        const h = R * 0.45;
        trail.mesh.position.set(groundX, groundY - h * 0.5, 1.0);
        trail.mesh.scale.set(h * 0.55, h, 1);
        trail.mesh.material.opacity = 0.12;
      }

      const attr = motes.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        const phase = (i / count) * Math.PI * 2 + time * 0.28;
        const rad = R * (0.3 + 0.55 * Math.abs(Math.sin(i * 1.7)));
        attr.setXYZ(i, cx + Math.cos(phase) * rad, cy + Math.sin(phase) * rad, 1);
      }
      attr.needsUpdate = true;
      motes.material.opacity = 0.45 + 0.15 * Math.sin(time * 1.7);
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
