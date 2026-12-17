import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SetId } from '../pipeline/schema.ts';
import { buildInstancedCrowd } from './crowd.ts';
import { getSharedMaterials } from './materials.ts';

function placeBox(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

function addMerged(group: THREE.Group, geos: THREE.BufferGeometry[], mat: THREE.Material, name: string) {
  if (geos.length === 0) return;
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  if (!merged) return;
  const mesh = new THREE.Mesh(merged, mat);
  mesh.name = name;
  group.add(mesh);
}

export function buildSet(setId: SetId, opts?: { crowd?: number }): THREE.Group {
  const mats = getSharedMaterials();
  const group = new THREE.Group();
  group.name = `set:${setId}`;

  // Ground plane (1 draw call)
  const ground = new THREE.Mesh(placeBox(24, 0.2, 24, 0, -0.1, 0), mats.ground);
  ground.name = 'ground';
  group.add(ground);

  if (setId === 'street-market') {
    const walls = [placeBox(22, 4, 0.5, 0, 2, -6), placeBox(0.5, 4, 14, -10, 2, 0)];
    addMerged(group, walls, mats.wall, 'market-walls');

    // Instanced market stalls (1 draw call for 6 stalls)
    const stallGeo = new THREE.BoxGeometry(2.2, 1.4, 1.4);
    const stalls = new THREE.InstancedMesh(stallGeo, mats.wood, 6);
    stalls.name = 'market-stalls';
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 6; i++) {
      dummy.position.set(-7 + i * 2.8, 0.7, -3.5);
      dummy.updateMatrix();
      stalls.setMatrixAt(i, dummy.matrix);
    }
    stalls.instanceMatrix.needsUpdate = true;
    group.add(stalls);
  } else if (setId === 'house-interior') {
    const walls = [
      placeBox(12, 4, 0.3, 0, 2, -5),
      placeBox(0.3, 4, 10, -6, 2, 0),
      placeBox(0.3, 4, 10, 6, 2, 0),
    ];
    addMerged(group, walls, mats.wall, 'house-walls');
    const furniture = [placeBox(2.4, 0.8, 1.2, 0, 0.4, -1.5), placeBox(0.8, 0.5, 0.8, -1.8, 0.25, -1.5)];
    addMerged(group, furniture, mats.wood, 'house-furniture');
  } else if (setId === 'open-field') {
    // Instanced trees (2 draw calls: trunks + canopies)
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.24, 2.2, 6);
    const canopyGeo = new THREE.ConeGeometry(1.1, 2.4, 7);
    const trunks = new THREE.InstancedMesh(trunkGeo, mats.wood, 12);
    const canopies = new THREE.InstancedMesh(canopyGeo, mats.foliage, 12);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 12; i++) {
      const x = ((i % 4) - 1.5) * 4.5;
      const z = -4 - Math.floor(i / 4) * 3.5;
      dummy.position.set(x, 1.1, z);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, 2.8, z);
      dummy.updateMatrix();
      canopies.setMatrixAt(i, dummy.matrix);
    }
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    group.add(trunks, canopies);
  } else {
    // 'stage'
    const platform = [placeBox(8, 0.5, 6, 0, 0.25, -1), placeBox(8, 3.5, 0.3, 0, 2, -4)];
    addMerged(group, platform, mats.accent, 'stage-platform');
  }

  // 1 character group placeholder (1 draw call)
  const hero = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.1, 4, 8), mats.accent);
  hero.position.set(0, 0.85, 0.5);
  hero.name = 'hero';
  group.add(hero);

  if (opts?.crowd && opts.crowd > 0) {
    group.add(buildInstancedCrowd(opts.crowd));
  }

  return group;
}
