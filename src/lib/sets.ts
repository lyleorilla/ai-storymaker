import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SetId } from '../pipeline/schema.ts';
import { buildStickmanCharacter } from './character.ts';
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
  const ground = new THREE.Mesh(placeBox(28, 0.2, 28, 0, -0.1, 0), mats.ground);
  ground.name = 'ground';
  group.add(ground);

  if (setId === 'street-market') {
    // Sidewalk & curb
    addMerged(group, [placeBox(24, 0.14, 5.5, 0, 0.07, -4.5), placeBox(24, 0.18, 0.3, 0, 0.09, -1.75)], mats.stone, 'sidewalk');
    // Storefront buildings
    addMerged(
      group,
      [placeBox(7, 4.5, 3, -6.5, 2.25, -7.2), placeBox(7, 5.2, 3, 0.5, 2.6, -7.2), placeBox(7, 4.2, 3, 7.5, 2.1, -7.2)],
      mats.wall,
      'storefronts',
    );
    // Storefront roofs
    addMerged(
      group,
      [placeBox(7.4, 0.4, 3.4, -6.5, 4.7, -7.2), placeBox(7.4, 0.4, 3.4, 0.5, 5.4, -7.2), placeBox(7.4, 0.4, 3.4, 7.5, 4.4, -7.2)],
      mats.roof,
      'storefront-roofs',
    );
    // Instanced stalls + multi-colored awnings (red, yellow, blue, green, coral)
    const stallGeo = new THREE.BoxGeometry(2.2, 1.1, 1.3);
    const awningGeo = new THREE.BoxGeometry(2.4, 0.18, 1.6);
    const stalls = new THREE.InstancedMesh(stallGeo, mats.wood, 5);
    const awnings = new THREE.InstancedMesh(awningGeo, mats.awning, 5);
    const awningPalette = [0xef4444, 0xfacc15, 0x3b82f6, 0x22c55e, 0xf97316];
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < 5; i++) {
      const x = -6 + i * 3;
      dummy.position.set(x, 0.55, -3.4);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      stalls.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, 1.95, -3.3);
      dummy.rotation.set(0.25, 0, 0);
      dummy.updateMatrix();
      awnings.setMatrixAt(i, dummy.matrix);
      awnings.setColorAt(i, color.setHex(awningPalette[i % awningPalette.length]));
    }
    stalls.instanceMatrix.needsUpdate = true;
    awnings.instanceMatrix.needsUpdate = true;
    if (awnings.instanceColor) awnings.instanceColor.needsUpdate = true;
    // Decorative planter bushes along sidewalk
    addMerged(
      group,
      [placeBox(0.9, 0.7, 0.9, -8.5, 0.45, -2.5), placeBox(0.9, 0.7, 0.9, 8.5, 0.45, -2.5)],
      mats.foliage,
      'market-plants',
    );
    group.add(stalls, awnings);
  } else if (setId === 'house-interior') {
    // Back + side walls with window frame
    addMerged(
      group,
      [
        placeBox(12, 4.4, 0.3, 0, 2.2, -5),
        placeBox(0.3, 4.4, 10, -6, 2.2, 0),
        placeBox(0.3, 4.4, 10, 6, 2.2, 0),
      ],
      mats.wall,
      'house-walls',
    );
    // Window trim + door trim
    addMerged(
      group,
      [placeBox(2.2, 1.6, 0.35, -2.2, 2.4, -4.95), placeBox(1.4, 2.8, 0.35, 3.2, 1.4, -4.95)],
      mats.trim,
      'house-trim',
    );
    // Table, chairs, bookshelf
    addMerged(
      group,
      [
        placeBox(2.6, 0.14, 1.3, 0, 0.85, -2.2),
        placeBox(0.14, 0.85, 0.14, -1.1, 0.425, -2.7),
        placeBox(0.14, 0.85, 0.14, 1.1, 0.425, -2.7),
        placeBox(0.14, 0.85, 0.14, -1.1, 0.425, -1.7),
        placeBox(0.14, 0.85, 0.14, 1.1, 0.425, -1.7),
        placeBox(1.6, 2.4, 0.5, -4.6, 1.2, -4.5),
      ],
      mats.wood,
      'house-furniture',
    );
    // Rug
    addMerged(group, [placeBox(4.5, 0.04, 3.2, 0, 0.02, -1.5)], mats.accent, 'house-rug');
  } else if (setId === 'open-field') {
    // Distant hills
    addMerged(
      group,
      [placeBox(18, 2.6, 6, -6, 1.3, -12), placeBox(18, 3.4, 6, 7, 1.7, -13)],
      mats.foliage,
      'distant-hills',
    );
    // Instanced trees (trunks + canopies) & rocks
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.24, 2.2, 6);
    const canopyGeo = new THREE.ConeGeometry(1.15, 2.5, 7);
    const rockGeo = new THREE.DodecahedronGeometry(0.45, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, mats.wood, 12);
    const canopies = new THREE.InstancedMesh(canopyGeo, mats.foliage, 12);
    const rocks = new THREE.InstancedMesh(rockGeo, mats.stone, 8);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 12; i++) {
      const x = ((i % 4) - 1.5) * 4.8;
      const z = -4.5 - Math.floor(i / 4) * 3.2;
      dummy.position.set(x, 1.1, z);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, 2.9, z);
      dummy.updateMatrix();
      canopies.setMatrixAt(i, dummy.matrix);
    }
    for (let i = 0; i < 8; i++) {
      dummy.position.set(-5.5 + i * 1.6, 0.22, -2.8 - (i % 2) * 1.4);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
    }
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    rocks.instanceMatrix.needsUpdate = true;
    group.add(trunks, canopies, rocks);
  } else {
    // 'stage': platform, steps, curtains, spotlight rig
    addMerged(
      group,
      [placeBox(9, 0.5, 6, 0, 0.25, -1.5), placeBox(4, 0.25, 0.8, 0, 0.125, 1.9)],
      mats.wood,
      'stage-platform',
    );
    addMerged(
      group,
      [placeBox(1.2, 4.5, 0.6, -4.2, 2.5, -4.2), placeBox(1.2, 4.5, 0.6, 4.2, 2.5, -4.2), placeBox(9.6, 0.9, 0.6, 0, 4.5, -4.2)],
      mats.curtain,
      'stage-curtains',
    );
    addMerged(group, [placeBox(8.4, 0.2, 0.2, 0, 4.8, -1.5)], mats.stone, 'stage-rig');
  }

  // Clothed stickman hero character (grounded at y=0, clear of props)
  const heroRig = buildStickmanCharacter();
  heroRig.root.position.set(0, 0, 0.6);
  group.userData.heroRig = heroRig;
  group.add(heroRig.root);

  if (opts?.crowd && opts.crowd > 0) {
    group.add(buildInstancedCrowd(opts.crowd));
  }

  return group;
}
