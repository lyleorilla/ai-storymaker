import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SetId } from '../pipeline/schema.ts';
import { NOINK } from '../videos/story/ink.ts';
import { ToonStage } from './tooncast.ts';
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

// ---- Street Market helpers: one shared unit box + per-instance transforms (geometry reuse + instancing) ----
const UNIT = new THREE.BoxGeometry(1, 1, 1);
type V3 = [number, number, number];
type Inst = { p: V3; s?: V3 | number; rx?: number; ry?: number; rz?: number; c?: number };

function inst(geo: THREE.BufferGeometry, mat: THREE.Material, list: Inst[], name: string): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  const d = new THREE.Object3D();
  const col = new THREE.Color();
  list.forEach((t, i) => {
    d.position.set(t.p[0], t.p[1], t.p[2]);
    const s = t.s ?? 1;
    d.scale.set(typeof s === 'number' ? s : s[0], typeof s === 'number' ? s : s[1], typeof s === 'number' ? s : s[2]);
    d.rotation.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
    if (t.c !== undefined) mesh.setColorAt(i, col.setHex(t.c));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.name = name;
  return mesh;
}

/** unit gable roof: ridge along X, base 1x1 at y=0, flat-shaded prism (HandObject3D-free procedural geometry) */
function gableGeo(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(
    [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5, -0.5, 1, 0, 0.5, 1, 0], 3));
  g.setIndex([0, 4, 5, 0, 5, 1, 2, 5, 4, 2, 4, 3, 0, 3, 4, 1, 5, 2]);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** unit hip roof: square pyramid, base 1x1 at y=0, apex at y=1 */
function hipGeo(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
  g.rotateY(Math.PI / 4);
  g.translate(0, 0.5, 0);
  return g;
}

export function buildSet(setId: SetId, opts?: { crowd?: number; cast?: string[] }): THREE.Group {
  const mats = getSharedMaterials();
  const group = new THREE.Group();
  group.name = `set:${setId}`;

  // Ground plane (1 draw call)
  const ground = new THREE.Mesh(placeBox(28, 0.2, 28, 0, -0.1, 0), mats.ground);
  ground.name = 'ground';
  group.add(ground);

  if (setId === 'street-market') {
    // ===================== Street Market (Phase 10C) =====================
    // Layers: road + sidewalk (foreground) -> stalls (middle) -> painted row houses (background)
    // -> muted skyline + fog depth. Everything repeated is instanced from one unit box / small prims.
    const FZ = -6.5; // building facade plane
    const BZ = -8.2; // building wall centre

    // ---- ground: road with markings, kerbed sidewalk, market floor (base ground above) ----
    // asphalt tonal variation is baked as gentle per-vertex noise: texture without any shapes
    const roadGeo = new THREE.BoxGeometry(30, 0.07, 5, 10, 1, 5);
    roadGeo.translate(0, 0.035, 1.9);
    {
      const pos = roadGeo.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        const n = 0.5 + 0.5 * Math.sin(x * 0.55 + Math.sin(z * 0.9) * 1.4) * Math.sin(z * 0.75 + Math.sin(x * 0.8) * 1.1);
        const v = 0.965 + 0.07 * n; // 0.965 .. 1.035 of the base tone
        cols[i * 3] = v; cols[i * 3 + 1] = v; cols[i * 3 + 2] = v;
      }
      roadGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    const road = new THREE.Mesh(roadGeo, mats.road);
    road.name = 'road';
    group.add(road);
    addMerged(group, [placeBox(30, 0.16, 4.0, 0, 0.08, -2.6), placeBox(30.4, 0.2, 0.24, 0, 0.09, -0.6)], mats.sidewalk, 'sidewalk');
    const dashes = inst(
      UNIT,
      mats.trim,
      Array.from({ length: 8 }, (_, i) => ({ p: [-2.8 + i * 0.8, 0.075, 1.3], s: [0.5, 0.014, 0.14] })),
      'road-dashes',
    );
    dashes.layers.set(NOINK); // painted markings, no ink outline
    group.add(dashes);
    // sidewalk joints + curb top highlight (ink-free, subtle)
    const joints = inst(
      UNIT,
      mats.trim,
      [
        ...[0, 1, 2, 3].map((i) => ({ p: [0, 0.165, -1.4 - i * 0.8] as V3, s: [7.4, 0.012, 0.035] as V3 })),
        { p: [0, 0.193, -0.6], s: [7.6, 0.012, 0.13] },
      ],
      'sidewalk-joints',
    );
    joints.layers.set(NOINK);
    group.add(joints);

    // ---- row houses: 3 contiguous shop houses sized to the ~23-degree horizontal camera fov
    // (the facade plane spans +-3.4 m at the wide shot), gable + hip roofs, trim, windows, doors, signs ----
    const BLD = [
      { x: -2.25, w: 2.3, h: 3.6, wall: 0xf3e2bd, roof: 0xc0563b, hip: false, door: 0x8c5a2e, sign: 0xd45a5a },
      { x: 0, w: 2.2, h: 4.0, wall: 0xdb9a6a, roof: 0x8c3b2e, hip: true, door: 0xc0563b, sign: 0xe0a33a },
      { x: 2.25, w: 2.2, h: 3.8, wall: 0xaac48e, roof: 0x3e6b46, hip: false, door: 0x3e6b46, sign: 0x3e7a8c },
    ];
    group.add(inst(UNIT, mats.awning, [...BLD.map((b) => ({ p: [b.x, b.h / 2, BZ] as V3, s: [b.w, b.h, 3.4] as V3, c: b.wall })), { p: [0, 4.32, BZ - 0.25] as V3, s: [1.7, 0.64, 2.9] as V3, c: 0xe4b084 }], 'building-walls'));
    group.add(inst(gableGeo(), mats.awning, BLD.filter((b) => !b.hip).map((b) => ({ p: [b.x, b.h + 0.08, BZ], s: [b.w + 0.5, 0.85, 4.1], c: b.roof })), 'roofs-gable'));
    group.add(inst(hipGeo(), mats.awning, [...BLD.filter((b) => b.hip).map((b) => ({ p: [b.x, b.h + 0.08, BZ] as V3, s: [b.w + 0.5, 0.8, 4.1] as V3, c: b.roof })), { p: [0, 4.66, BZ - 0.25] as V3, s: [1.9, 0.45, 3.1] as V3, c: 0x8c3b2e }], 'roofs-hip'));
    const trim: Inst[] = [];
    const glass: Inst[] = [];
    const bases: Inst[] = [];
    const doors: Inst[] = [];
    const doorRoofs: Inst[] = [];
    const storefront: Inst[] = [];
    for (const b of BLD) {
      trim.push({ p: [b.x, b.h - 0.02, FZ + 0.06], s: [b.w + 0.3, 0.24, 0.2] }); // cornice
      for (const s of [-1, 1]) trim.push({ p: [b.x + s * (b.w / 2 - 0.16), (b.h - 0.4) / 2 + 0.3, FZ + 0.04], s: [0.26, b.h - 0.7, 0.14] }); // pilasters
      bases.push({ p: [b.x, 0.3, FZ + 0.03], s: [b.w, 0.45, 0.1] });
      storefront.push({ p: [b.x, b.h - 0.24, FZ + 0.075], s: [b.w - 0.34, 0.16, 0.05], c: b.sign }); // frieze band
      for (const ry of [1.72, b.h - 0.72]) {
        for (const wx of [-0.78, 0.78]) {
          glass.push({ p: [b.x + wx, ry, FZ + 0.02], s: [0.6, 1.0, 0.08] });
          trim.push({ p: [b.x + wx, ry, FZ + 0.03], s: [0.78, 1.18, 0.07] });
          trim.push({ p: [b.x + wx, ry - 0.6, FZ + 0.06], s: [0.9, 0.1, 0.16] }); // sill
          trim.push({ p: [b.x + wx, ry, FZ + 0.065], s: [0.56, 0.045, 0.05] }); // window cross-bar
          trim.push({ p: [b.x + wx, ry, FZ + 0.065], s: [0.045, 0.96, 0.05] });
        }
      }
      doors.push({ p: [b.x, 1.05, FZ + 0.05], s: [0.86, 2.1, 0.12], c: b.door });
      trim.push({ p: [b.x, 1.06, FZ + 0.028], s: [1.04, 2.28, 0.1] }); // door frame
      glass.push({ p: [b.x, 2.34, FZ + 0.02], s: [0.66, 0.3, 0.08] }); // transom
      trim.push({ p: [b.x, 0.12, FZ + 0.22], s: [1.1, 0.1, 0.34] }); // step
      doorRoofs.push({ p: [b.x, 2.26, FZ + 0.2], s: [1.2, 0.06, 0.55], rx: 0.32, c: b.roof });
      storefront.push({ p: [b.x, 2.6, FZ + 0.08], s: [1.7, 0.44, 0.1], c: b.sign });
    }
    // ground-floor window awnings (outer buildings) + ridge caps + chimneys
    doorRoofs.push(
      { p: [-2.25 - 0.78, 1.12, FZ + 0.16], s: [0.95, 0.06, 0.4], rx: 0.35, c: 0xc0563b },
      { p: [2.25 + 0.78, 1.12, FZ + 0.16], s: [0.95, 0.06, 0.4], rx: 0.35, c: 0x3e6b46 },
    );
    storefront.push(
      { p: [-2.25, 4.52, BZ], s: [3.0, 0.07, 0.18], c: 0x8c3b2e }, // gable ridge cap
      { p: [2.25, 4.42, BZ], s: [2.9, 0.07, 0.18], c: 0x2e5234 },
      { p: [-2.95, 4.6, BZ - 0.7], s: [0.32, 0.75, 0.32], c: 0x9c4a35 }, // chimneys
      { p: [-2.95, 5.0, BZ - 0.7], s: [0.42, 0.09, 0.42], c: 0x6b6d72 },
      { p: [2.75, 4.5, BZ - 0.7], s: [0.32, 0.65, 0.32], c: 0x9c4a35 },
      { p: [2.75, 4.85, BZ - 0.7], s: [0.42, 0.09, 0.42], c: 0x6b6d72 },
    );
    group.add(inst(UNIT, mats.trim, trim, 'building-trim'));
    group.add(inst(UNIT, mats.glass, glass, 'windows'));
    group.add(inst(UNIT, mats.stone, bases, 'building-bases'));
    group.add(inst(UNIT, mats.awning, doors, 'doors'));
    group.add(inst(UNIT, mats.awning, doorRoofs, 'awning-hoods'));
    group.add(inst(UNIT, mats.awning, storefront, 'storefront-colors'));

    // ---- market stalls (instanced composite): posts/counter/shelf, striped canopy, flaps,
    // fruit piles, crates, baskets. Centre walkway stays clear for the cast. ----
    const SX = [-1.75, 1.75];
    const SZ = -4.6;
    const HUES = [0xd45a5a, 0x4f8ac2];
    const FRUIT = [0xe8933a, 0xc9403a, 0xe4c84a, 0x8db54a, 0x9a5aa8];
    const stallWood: Inst[] = [];
    const canopy: Inst[] = [];
    const stripes: Inst[] = [];
    const flaps: Inst[] = [];
    const fruit: Inst[] = [];
    const crates: Inst[] = [];
    const baskets: Inst[] = [];
    const carrots: Inst[] = [];
    const jars: Inst[] = [];
    const JARS = [0xd9a441, 0x5a8a4a, 0xc25a4a, 0x8a6ab0];
    SX.forEach((sx, k) => {
      const hue = HUES[k];
      const cy = 2.44 + k * 0.07; // staggered canopy heights so adjacent canopies never z-fight
      for (const px of [-1.05, 1.05]) for (const pz of [-0.45, 0.45]) stallWood.push({ p: [sx + px, 1.1, SZ + pz], s: [0.12, 2.2, 0.12] });
      stallWood.push({ p: [sx, 0.92, SZ + 0.08], s: [2.5, 0.12, 1.0] }); // counter
      stallWood.push({ p: [sx, 0.56, SZ + 0.52], s: [2.5, 0.6, 0.08] }); // front board
      stallWood.push({ p: [sx, 1.72, SZ - 0.52], s: [2.3, 1.45, 0.08] }); // shelf back
      stallWood.push({ p: [sx, 1.42, SZ - 0.42], s: [2.2, 0.06, 0.6] }, { p: [sx, 1.96, SZ - 0.42], s: [2.2, 0.06, 0.6] }); // shelves
      canopy.push({ p: [sx, cy, SZ], s: [2.6, 0.09, 1.9], rx: 0.14, c: 0xf6f2e8 });
      for (let i = 0; i < 4; i++) stripes.push({ p: [sx - 0.9 + i * 0.6, cy + 0.005, SZ], s: [0.3, 0.1, 1.92], rx: 0.14, c: hue });
      for (let i = 0; i < 5; i++) flaps.push({ p: [sx - 1.0 + i * 0.5, cy - 0.2, SZ + 0.92], s: [0.42, 0.26, 0.06], c: i % 2 ? 0xf6f2e8 : hue });
      // shelf rows: jars/bottles upstairs, fruit pyramids + melons on the counter
      for (let i = 0; i < 4; i++) jars.push({ p: [sx - 0.75 + i * 0.5, 2.12, SZ - 0.42], s: [0.15, 0.28, 0.15], c: JARS[(i + k) % JARS.length] });
      let fi = 0;
      for (const fy of [1.48, 2.02])
        for (let i = 0; i < 5; i++) {
          fruit.push({ p: [sx - 0.8 + i * 0.4, fy + (fi % 3) * 0.012, SZ - 0.42], s: 0.2, c: FRUIT[(fi + k) % FRUIT.length] });
          fi++;
        }
      // counter display: a 4-3-1 fruit pyramid + two melons
      for (let i = 0; i < 4; i++) fruit.push({ p: [sx - 0.6 + i * 0.4, 1.07, SZ + 0.25], s: 0.21, c: FRUIT[(i + k) % FRUIT.length] });
      for (let i = 0; i < 3; i++) fruit.push({ p: [sx - 0.4 + i * 0.4, 1.23, SZ + 0.25], s: 0.21, c: FRUIT[(i + 2 + k) % FRUIT.length] });
      fruit.push({ p: [sx - 0.2, 1.39, SZ + 0.25], s: 0.21, c: FRUIT[(4 + k) % FRUIT.length] });
      fruit.push({ p: [sx - 1.05, 1.02, SZ + 0.05], s: 0.34, c: 0x3c7a35 }, { p: [sx + 1.05, 1.02, SZ + 0.05], s: 0.34, c: 0x4f8a3d }); // watermelons
      crates.push({ p: [sx - 0.7, 0.3, SZ + 0.3], s: [0.55, 0.5, 0.62] }, { p: [sx + 0.7, 0.3, SZ + 0.3], s: [0.55, 0.5, 0.62] });
      if (k === 0) crates.push({ p: [sx - 0.7, 0.82, SZ + 0.3], s: [0.55, 0.46, 0.62], ry: 0.12 }); // stacked crate
      fruit.push(
        { p: [sx - 0.7, 0.62, SZ + 0.28], s: 0.17, c: FRUIT[(1 + k) % FRUIT.length] },
        { p: [sx + (k === 0 ? 0.62 : 0.75), k === 0 ? 1.1 : 0.62, SZ + 0.28], s: k === 0 ? 0.17 : 0.17, c: FRUIT[(3 + k) % FRUIT.length] },
      );
      carrots.push(
        { p: [sx + 0.7, 0.62, SZ + 0.24], s: [0.11, 0.32, 0.11], rz: 1.45, ry: 0.2, c: 0xd97b2a },
        { p: [sx + 0.72, 0.6, SZ + 0.38], s: [0.1, 0.3, 0.1], rz: 1.65, ry: -0.15, c: 0xd97b2a },
      );
      baskets.push(
        { p: [sx - 0.95, 1.05, SZ + 0.08], s: [0.36, 0.17, 0.36], c: 0xb5854a }, { p: [sx + 0.95, 1.05, SZ + 0.08], s: [0.36, 0.17, 0.36], c: 0xb5854a },
        { p: [sx - 0.95, 1.16, SZ + 0.08], s: [0.42, 0.08, 0.42], c: 0x8a6238 }, { p: [sx + 0.95, 1.16, SZ + 0.08], s: [0.42, 0.08, 0.42], c: 0x8a6238 }, // rims
      );
    });
    group.add(inst(UNIT, mats.wood, stallWood, 'stall-wood'));
    group.add(inst(UNIT, mats.awning, canopy, 'stall-canopies'));
    group.add(inst(UNIT, mats.awning, stripes, 'stall-stripes'));
    group.add(inst(UNIT, mats.awning, flaps, 'stall-flaps'));
    group.add(inst(new THREE.SphereGeometry(0.5, 6, 5), mats.awning, fruit, 'stall-fruit'));
    group.add(inst(UNIT, mats.wood, crates, 'stall-crates'));
    group.add(inst(new THREE.CylinderGeometry(0.5, 0.42, 1, 8), mats.awning, baskets, 'stall-baskets'));
    group.add(inst(new THREE.CylinderGeometry(0.09, 0.16, 1, 5), mats.awning, carrots, 'stall-carrots'));
    group.add(inst(new THREE.CylinderGeometry(0.5, 0.44, 1, 6), mats.awning, jars, 'shelf-jars'));

    // ---- street furniture: lamps + bunting, bench, trees, bushes, flower planters (inside the
    // +-2 m the cameras actually see at z ~ -1; wider pieces read only in the wide shot) ----
    const lamps = [-1.2, 1.2];
    group.add(inst(new THREE.CylinderGeometry(0.05, 0.08, 1, 6), mats.metal, lamps.map((lx) => ({ p: [lx, 1.35, -1.0], s: [1, 2.7, 1] })), 'lamp-poles'));
    group.add(
      inst(
        new THREE.SphereGeometry(0.5, 6, 5),
        mats.awning,
        [
          ...lamps.map((lx) => ({ p: [lx, 2.86, -1.0] as V3, s: 0.32, c: 0xf2c979 })),
          ...lamps.map((lx) => ({ p: [lx, 3.02, -1.0] as V3, s: [0.28, 0.09, 0.28] as V3, c: 0x4b5563 })),
        ],
        'lamp-heads',
      ),
    );
    group.add(
      inst(new THREE.CylinderGeometry(0.013, 0.013, 1, 4), mats.wood, [-1, 1].map((s) => ({ p: [s * 0.6, 2.74, -1.0], s: [1, 1.21, 1], rz: s * 0.067 })), 'bunting-strings'),
    );
    const FLAGC = [0xd45a5a, 0xe4c84a, 0x5a8fc2, 0x7bc46a];
    group.add(
      inst(
        UNIT,
        mats.awning,
        Array.from({ length: 7 }, (_, i) => {
          const fx = -0.9 + i * 0.3;
          return { p: [fx, 2.72 - (1 - Math.abs(fx) / 1.2) * 0.08 - 0.18, -1.0], s: [0.22, 0.26, 0.02], rz: i % 2 ? 0.12 : -0.12, c: FLAGC[i % FLAGC.length] };
        }),
        'bunting-flags',
      ),
    );
    group.add(
      inst(
        UNIT,
        mats.wood,
        [
          { p: [0, 0.46, -0.85], s: [1.6, 0.09, 0.5] }, { p: [0, 0.72, -1.06], s: [1.6, 0.42, 0.07], rx: -0.15 },
          { p: [-0.65, 0.22, -0.85], s: [0.09, 0.44, 0.46] }, { p: [0.65, 0.22, -0.85], s: [0.09, 0.44, 0.46] },
        ],
        'bench',
      ),
    );
    // trees (trunk + layered canopy blobs), layered bushes, planters + flowers
    const TREES: [number, number][] = [[-3.15, -7.4], [3.15, -7.4]];
    const GREENS = [0x4f8a3d, 0x6da34e, 0x3c7a35, 0x7fb069];
    group.add(
      inst(
        new THREE.CylinderGeometry(0.13, 0.2, 1, 6),
        mats.wood,
        TREES.map(([tx, tz], i) => ({ p: [tx, 1.05, tz], s: [1, 2.1, 1], rz: i % 2 ? 0.04 : -0.04 })),
        'tree-trunks',
      ),
    );
    group.add(
      inst(
        new THREE.DodecahedronGeometry(0.5),
        mats.awning,
        TREES.flatMap(([tx, tz], i) => [
          { p: [tx, 2.55, tz], s: [2.4, 1.8, 2.4], c: GREENS[i % GREENS.length] },
          { p: [tx + 0.5, 3.15, tz + 0.35], s: [1.6, 1.2, 1.6], c: GREENS[(i + 1) % GREENS.length] },
          { p: [tx - 0.35, 3.5, tz - 0.15], s: [1.15, 0.85, 1.15], c: GREENS[(i + 3) % GREENS.length] },
          { p: [tx - 0.15, 2.35, tz + 0.75], s: [1.0, 0.75, 1.0], c: GREENS[(i + 2) % GREENS.length] },
        ]),
        'tree-canopies',
      ),
    );
    // layered bushes: 3 overlapping blobs per spot + berries
    const bushes: Inst[] = [];
    const BERRY = [0xc23b4a, 0xe4a32a];
    [-2.6, -0.95, 0.95, 2.6].forEach((bx, i) => {
      bushes.push(
        { p: [bx, 0.26, -0.7], s: [1.15, 0.7, 0.95], c: GREENS[i % GREENS.length] },
        { p: [bx + 0.32, 0.2, -0.62], s: [0.75, 0.5, 0.65], c: GREENS[(i + 1) % GREENS.length] },
        { p: [bx - 0.18, 0.48, -0.74], s: [0.6, 0.42, 0.55], c: GREENS[(i + 3) % GREENS.length] },
      );
    });
    group.add(inst(new THREE.DodecahedronGeometry(0.5), mats.awning, bushes, 'bushes'));
    const PLANTERS = [-1.45, 1.45];
    group.add(inst(UNIT, mats.awning, PLANTERS.map((px, i) => ({ p: [px, 0.22, -0.78], s: [0.9, 0.42, 0.4], c: [0xb5653f, 0x8c8377][i % 2] })), 'planters'));
    const FLOWERS = [0xd45a5a, 0xe4c84a, 0xe08ab0, 0xf0f0e8];
    const flowers: Inst[] = [];
    PLANTERS.forEach((px, k) => {
      for (let i = 0; i < 7; i++)
        flowers.push({
          p: [px - 0.32 + (i % 4) * 0.21, 0.48 + (i % 2) * 0.09, -0.78 + ((i % 2) - 0.5) * 0.14] as V3,
          s: 0.12,
          c: i < 5 ? FLOWERS[(i + k) % FLOWERS.length] : GREENS[(i + k) % GREENS.length],
        });
    });
    // berries on the bushes + small plants along the building bases
    [-2.6, 0.95, 2.6].forEach((bx, i) => flowers.push({ p: [bx + 0.1, 0.42, -0.6] as V3, s: 0.09, c: BERRY[i % BERRY.length] }));
    [-3, -1.8, 1.1, 2.4].forEach((px, i) => flowers.push({ p: [px, 0.16, -6.28] as V3, s: 0.14, c: GREENS[(i + 1) % GREENS.length] }));
    group.add(inst(new THREE.SphereGeometry(0.5, 5, 4), mats.awning, flowers, 'flowers-and-plants'));
    // ---- distant skyline: two muted rows, lighter with distance (reads through the fog) ----
    group.add(
      inst(
        UNIT,
        mats.awning,
        [
          { p: [-2.6, 1.0, -14.5], s: [4.2, 2.0, 0.8], c: 0x93aab4 },
          { p: [2.9, 1.3, -15], s: [4.6, 2.6, 0.8], c: 0x9db2ba },
          { p: [-3, 2.4, -19], s: [6, 4.8, 1], c: 0xa4bcc4 },
          { p: [0, 3.2, -21], s: [7, 6.4, 1], c: 0xaabfc6 },
          { p: [3, 2.2, -19], s: [6, 4.4, 1], c: 0xb0c3c8 },
        ],
        'skyline',
      ),
    );
  } else if (setId === 'house-interior') {
    // ===================== House Interior (Phase 11A) =====================
    // Dollhouse room: back wall + floor + ceiling only (the side walls are outside every camera's
    // frustum). Warm storybook palette, plank floor with baked tone steps, layered furniture.
    const WZ = -7.15; // back wall centre (face at -7)
    const FZ = -7; // back wall face plane
    const JAR_COLORS = [0xd9a441, 0x5a8a4a, 0xc25a4a];

    // ---- floor: honey-oak planks — per-vertex tone: warm hue variance per plank x smooth grain ----
    const floorGeo = new THREE.BoxGeometry(28, 0.2, 28, 14, 1, 14);
    floorGeo.translate(0, -0.1, 0);
    {
      const pos = floorGeo.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        const h = ((Math.imul(Math.floor((x + 14) / 0.55), 2654435761) >>> 8) % 100) / 100;
        const grain = 0.5 + 0.5 * Math.sin(x * 1.7 + Math.sin(z * 1.1) * 2.1) * Math.sin(z * 0.8 + Math.sin(x * 0.9) * 1.6);
        const v = (0.96 + 0.08 * grain) * (0.975 + 0.05 * h);
        cols[i * 3] = v * (1 + 0.035 * (h - 0.5)); // planks drift rosier / deeper
        cols[i * 3 + 1] = v * (1 + 0.012 * (h - 0.5));
        cols[i * 3 + 2] = v * (1 - 0.025 * (h - 0.5));
      }
      floorGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    const floor = new THREE.Mesh(floorGeo, mats.floorWood);
    floor.name = 'floor';
    group.add(floor);
    const seams = inst(
      UNIT,
      mats.seamWood,
      [
        ...Array.from({ length: 13 }, (_, i) => ({ p: [0, 0.004, 2.4 - i * 0.68] as V3, s: [7.4, 0.008, 0.03] as V3 })),
        { p: [-2.4, 0.004, -1.6] as V3, s: [0.03, 0.008, 2.4] as V3 }, { p: [1.8, 0.004, -0.2] as V3, s: [0.03, 0.008, 2.0] as V3 },
      ],
      'floor-seams',
    );
    seams.layers.set(NOINK); // painted plank lines, no ink clutter
    group.add(seams);
    // ceiling (reads only as a warm sliver at the top of the wide shot)
    const ceiling = new THREE.Mesh(placeBox(14, 0.12, 10.4, 0, 4.66, -2), mats.ceiling);
    ceiling.name = 'ceiling';
    group.add(ceiling);

    // ---- back wall: cream above, sage wainscot below, door, windows, pictures, clock ----
    const walls: Inst[] = [
      { p: [0, 2.3, WZ], s: [14, 4.6, 0.3], c: 0xf0e2c8 }, // wall
      { p: [0, 0.52, FZ - 0.06], s: [14, 1.05, 0.1], c: 0xa9bb94 }, // wainscot
      { p: [0, 4.2, FZ - 0.05], s: [14, 0.14, 0.08], c: 0xf7f1e3 }, // crown rail
    ];
    const trim: Inst[] = [];
    const curtains: Inst[] = [];
    const decor: Inst[] = [];
    // door (right)
    walls.push({ p: [2.3, 1.14, FZ - 0.04], s: [1.04, 2.28, 0.1], c: 0x8a5a32 });
    trim.push({ p: [2.3, 1.17, FZ - 0.015], s: [1.24, 2.5, 0.08] });
    decor.push({ p: [2.3, 2.42, FZ + 0.02], s: [0.6, 0.22, 0.05], c: 0xaed4e6 }); // transom fan
    decor.push({ p: [2.62, 1.1, FZ + 0.03], s: 0.07, c: 0xd9a441 }); // knob
    // windows (two, taller) with a painted outdoor view: sky, sun, rolling hill, little tree
    for (const wx of [-0.9, 0.85]) {
      walls.push({ p: [wx, 2.32, FZ + 0.005], s: [1.14, 1.5, 0.02], c: 0x9fc9e8 }); // sky pane
      decor.push({ p: [wx + 0.3, 2.95, FZ + 0.02], s: [0.2, 0.12, 0.02], c: 0xfdf3d8 }); // sun
      decor.push({ p: [wx, 1.72, FZ + 0.025], s: [1.14, 0.42, 0.02], c: 0x7aa86a }); // hill
      decor.push({ p: [wx - 0.3, 1.98, FZ + 0.035], s: [0.07, 0.3, 0.02], c: 0x7a4b2a }); // tree trunk
      decor.push({ p: [wx - 0.3, 2.2, FZ + 0.035], s: [0.42, 0.42, 0.02], c: 0x5a9a4a }); // tree crown
      decor.push({ p: [wx + 0.42, 2.62, FZ + 0.03], s: [0.3, 0.1, 0.02], c: 0xf6f2e8 }); // cloud
      trim.push({ p: [wx, 2.32, FZ - 0.01], s: [1.3, 1.72, 0.06] });
      trim.push({ p: [wx, 2.32, FZ + 0.055], s: [1.1, 0.05, 0.04] }, { p: [wx, 2.32, FZ + 0.055], s: [0.05, 1.46, 0.04] });
      trim.push({ p: [wx, 1.42, FZ + 0.05], s: [1.44, 0.1, 0.18] }); // sill
      // curtains: panels with fold strips + finial rod
      curtains.push({ p: [wx - 0.74, 2.28, FZ + 0.09], s: [0.3, 1.72, 0.09], rz: 0.05, c: 0xc25a4a });
      curtains.push({ p: [wx + 0.74, 2.28, FZ + 0.09], s: [0.3, 1.72, 0.09], rz: -0.05, c: 0xc25a4a });
      curtains.push({ p: [wx - 0.66, 2.28, FZ + 0.135], s: [0.05, 1.62, 0.03], c: 0xa8463a }, { p: [wx - 0.8, 2.28, FZ + 0.135], s: [0.04, 1.62, 0.03], c: 0xd4756a });
      curtains.push({ p: [wx + 0.66, 2.28, FZ + 0.135], s: [0.05, 1.62, 0.03], c: 0xa8463a }, { p: [wx + 0.8, 2.28, FZ + 0.135], s: [0.04, 1.62, 0.03], c: 0xd4756a });
      curtains.push({ p: [wx, 3.34, FZ + 0.09], s: [1.76, 0.22, 0.1], c: 0xd4756a }); // valance
      trim.push({ p: [wx, 3.5, FZ + 0.07], s: [1.9, 0.06, 0.08] }); // rod
    }
    // framed pictures + small family photo gallery + wall clock
    trim.push({ p: [0.05, 2.52, FZ - 0.01], s: [0.56, 0.68, 0.05] });
    decor.push({ p: [0.05, 2.52, FZ + 0.03], s: [0.44, 0.56, 0.04], c: 0x9fc3dd }, { p: [0.05, 2.38, FZ + 0.055], s: [0.44, 0.28, 0.02], c: 0x7aa86a });
    trim.push({ p: [-1.85, 2.3, FZ - 0.01], s: [0.5, 0.62, 0.05] });
    decor.push({ p: [-1.85, 2.3, FZ + 0.03], s: [0.38, 0.5, 0.04], c: 0xd9a441 }, { p: [-1.85, 2.2, FZ + 0.055], s: [0.38, 0.26, 0.02], c: 0xc2604e });
    for (const [px, py, pc] of [[-0.2, 1.78, 0x4f7a8c], [0.26, 1.78, 0x5a8a4a]] as [number, number, number][]) {
      trim.push({ p: [px, py, FZ - 0.01], s: [0.32, 0.38, 0.04] });
      decor.push({ p: [px, py, FZ + 0.03], s: [0.24, 0.28, 0.03], c: pc }, { p: [px, py - 0.05, FZ + 0.05], s: [0.24, 0.12, 0.02], c: 0xe8c87a });
    }
    trim.push({ p: [-1.9, 3.35, FZ - 0.01], s: [0.5, 0.5, 0.05] }); // clock box
    decor.push({ p: [-1.9, 3.35, FZ + 0.03], s: 0.36, c: 0xf7f1e3 }, { p: [-1.9, 3.35, FZ + 0.045], s: [0.05, 0.13, 0.02], c: 0x4a4a52 }, { p: [-1.9, 3.35, FZ + 0.045], s: [0.1, 0.04, 0.02], c: 0x4a4a52 });
    group.add(inst(UNIT, mats.awning, walls, 'walls'));
    group.add(inst(UNIT, mats.trim, trim, 'trim'));
    group.add(inst(UNIT, mats.awning, curtains, 'curtains'));
    group.add(inst(UNIT, mats.awning, decor, 'wall-decor'));

    // ---- furniture: wood frames + colored upholstery, all instanced unit boxes ----
    const wood: Inst[] = [];
    const soft: Inst[] = [];
    // sofa (left, terracotta): 2 seat cushions, 2 back cushions, piping-tone arms, throw blanket
    soft.push(
      { p: [-1.25, 0.3, -1.3], s: [1.5, 0.34, 0.8], c: 0xc2604e },
      { p: [-1.58, 0.5, -1.28], s: [0.68, 0.1, 0.7], c: 0xd98a70 }, { p: [-0.92, 0.5, -1.28], s: [0.68, 0.1, 0.7], c: 0xd98a70 },
      { p: [-1.25, 0.72, -1.58], s: [1.5, 0.68, 0.24], c: 0xc2604e },
      { p: [-1.6, 0.82, -1.55], s: [0.64, 0.44, 0.18], c: 0xd98a70 }, { p: [-0.9, 0.82, -1.55], s: [0.64, 0.44, 0.18], c: 0xd98a70 },
      { p: [-1.95, 0.42, -1.3], s: [0.22, 0.5, 0.8], c: 0xb0523f }, { p: [-0.55, 0.42, -1.3], s: [0.22, 0.5, 0.8], c: 0xb0523f },
      { p: [-1.5, 0.62, -1.38], s: [0.44, 0.3, 0.16], rz: 0.3, c: 0xd98a70 }, { p: [-0.95, 0.62, -1.38], s: [0.44, 0.3, 0.16], rz: -0.25, c: 0xd98a70 },
      { p: [-2.02, 0.74, -1.28], s: [0.26, 0.62, 0.84], c: 0xd9a441 }, { p: [-2.02, 0.44, -1.02], s: [0.24, 0.42, 0.3], c: 0xd9a441 }, // throw over the arm
    );
    // armchair (right, teal) — nudged inward so it reads fully at medium
    soft.push(
      { p: [1.2, 0.3, -1.25], s: [0.8, 0.34, 0.75], c: 0x50708c },
      { p: [1.2, 0.5, -1.22], s: [0.62, 0.1, 0.62], c: 0x6a8aa4 },
      { p: [1.2, 0.7, -1.5], s: [0.8, 0.62, 0.22], c: 0x50708c },
      { p: [1.2, 0.78, -1.46], s: [0.56, 0.4, 0.16], c: 0x6a8aa4 },
      { p: [0.82, 0.42, -1.25], s: [0.18, 0.46, 0.75], c: 0x446280 }, { p: [1.58, 0.42, -1.25], s: [0.18, 0.46, 0.75], c: 0x446280 },
    );
    // side table (behind the sofa) + round coffee table + sideboard (back wall)
    wood.push(
      { p: [0.05, 0.44, -1.15], s: [0.9, 0.06, 0.55] }, { p: [0.05, 0.2, -1.15], s: [0.12, 0.4, 0.4] },
      { p: [0.15, 0.56, -6.6], s: [2.2, 1.1, 0.5] }, // sideboard
      { p: [0.15, 1.14, -6.6], s: [2.34, 0.08, 0.56] },
    );
    // wall shelf + bookshelf (left-back)
    wood.push(
      { p: [-1.25, 1.98, FZ - 0.14], s: [1.3, 0.06, 0.24] }, { p: [-1.8, 1.0, FZ - 0.12], s: [0.06, 1.9, 0.1] }, { p: [-0.7, 1.0, FZ - 0.12], s: [0.06, 1.9, 0.1] },
      { p: [-2.15, 1.1, FZ - 0.5], s: [0.95, 2.2, 0.4] },
      { p: [-2.15, 0.72, FZ - 0.28], s: [0.85, 0.05, 0.36] }, { p: [-2.15, 1.32, FZ - 0.28], s: [0.85, 0.05, 0.36] }, { p: [-2.15, 1.92, FZ - 0.28], s: [0.85, 0.05, 0.36] },
    );
    decor.push({ p: [0.05, 0.52, -1.15], s: [0.3, 0.045, 0.22], c: 0xc2604e }); // book on the table
    decor.push({ p: [-0.12, 0.5, -1.05], s: [0.2, 0.03, 0.15], c: 0x4f7a8c }); // magazine
    const BOOKC = [0xc25a4a, 0x4f7a8c, 0xd9a441, 0x5a8a4a, 0x8a5ab0];
    for (let s = 0; s < 3; s++)
      for (let i = 0; i < 4; i++)
        decor.push({ p: [-2.15 - 0.3 + i * 0.16 + (s % 2) * 0.06, 0.86 + s * 0.6, FZ - 0.28] as V3, s: [0.07, 0.4 - (i % 2) * 0.07, 0.26] as V3, ry: (i % 2 ? 1 : -1) * 0.06, c: BOOKC[(i + s) % BOOKC.length] });
    for (let i = 0; i < 2; i++) decor.push({ p: [-1.6 + i * 0.35, 2.08, FZ - 0.14], s: [0.13, 0.24, 0.13], c: JAR_COLORS[i % JAR_COLORS.length] }); // jars on the wall shelf
    decor.push({ p: [-0.95, 2.14, FZ - 0.14], s: [0.12, 0.16, 0.1], c: 0xd9a441 }, { p: [-0.95, 2.24, FZ - 0.14], s: [0.05, 0.06, 0.05], c: 0x5a8a4a }); // tiny frame + plant on the shelf
    // sideboard dressing: vase with flowers, family photos, candle
    decor.push(
      { p: [-0.45, 1.28, -6.55], s: [0.14, 0.24, 0.14], c: 0x5a8fc2 },
      { p: [-0.45, 1.46, -6.55], s: 0.1, c: 0xd45a5a }, { p: [-0.36, 1.44, -6.5], s: 0.08, c: 0xe4c84a },
      { p: [0.5, 1.24, -6.55], s: [0.22, 0.28, 0.04], c: 0x8a5a32 }, { p: [0.5, 1.24, -6.53], s: [0.16, 0.2, 0.03], c: 0xe8c87a },
      { p: [1.0, 1.24, -6.55], s: [0.06, 0.3, 0.06], c: 0xf7f1e3 },
    );
    // floor cushions + toys
    soft.push({ p: [-0.78, 0.07, -0.12], s: [0.52, 0.13, 0.52], ry: 0.4, c: 0xd9a441 }, { p: [0.85, 0.07, -0.72], s: [0.46, 0.12, 0.46], ry: -0.3, c: 0x6a8aa4 });
    decor.push(
      { p: [1.02, 0.07, -0.95], s: [0.14, 0.14, 0.14], c: 0xc2604e }, { p: [1.02, 0.2, -0.95], s: [0.12, 0.12, 0.12], c: 0x5a8fc2 }, // toy blocks
      { p: [-1.1, 0.06, -2.9], s: [0.3, 0.12, 0.22], c: 0x4f7a8c }, // toy on the mid-floor
    );
    group.add(inst(UNIT, mats.wood, wood, 'furniture-wood'));
    group.add(inst(UNIT, mats.awning, soft, 'upholstery'));
    // round wood pieces: side table + lamp base + vase + cup
    group.add(
      inst(
        new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
        mats.awning,
        [
          { p: [-1.25, 0.5, -2.05], s: [0.52, 0.06, 0.52], c: 0x8a5a32 }, { p: [-1.25, 0.24, -2.05], s: [0.1, 0.48, 0.1], c: 0x6e4526 },
          { p: [-1.18, 0.62, -2.05], s: [0.12, 0.1, 0.12], c: 0x6e4526 },
          { p: [-1.3, 0.68, -2.0], s: [0.14, 0.2, 0.14], c: 0x5a8fc2 }, { p: [-1.3, 0.84, -2.0], s: 0.12, c: 0xd45a5a }, { p: [-1.22, 0.82, -1.95], s: 0.09, c: 0xe4c84a }, // vase + flowers
          { p: [-1.12, 0.58, -2.12], s: [0.1, 0.08, 0.1], c: 0xf7f1e3 }, // cup
        ],
        'round-wood',
      ),
    );
    // small table lamp on the side table
    group.add(inst(new THREE.ConeGeometry(0.5, 1, 10), mats.awning, [{ p: [-1.18, 0.78, -2.05], s: [0.24, 0.2, 0.24], c: 0xe8c87a }], 'side-lamp'));
    group.add(inst(new THREE.SphereGeometry(0.5, 6, 5), mats.awning, [{ p: [-1.18, 0.66, -2.05], s: 0.07, c: 0xffe9b0 }], 'side-lamp-bulb'));
    // soft warm light from the pendant + gentle contact shadows under the big pieces
    const pl = new THREE.PointLight(0xffd9a0, 10, 9, 2);
    pl.position.set(0, 3.3, -2.2);
    pl.name = 'pendant-light';
    group.add(pl);
    const shadows: Inst[] = [];
    for (const [sx, sz, rx, rz] of [[-1.25, -1.3, 1.05, 0.62], [1.2, -1.25, 0.6, 0.55], [0.05, -1.15, 0.62, 0.42], [0.15, -6.55, 1.4, 0.4], [-2.15, FZ - 0.5, 0.62, 0.32], [-1.25, -2.05, 0.4, 0.36]] as [number, number, number, number][])
      shadows.push({ p: [sx, 0.006, sz], s: [rx * 2, 0.012, rz * 2] });
    group.add(inst(UNIT, mats.contactShadow, shadows, 'contact-shadows'));

    // ---- rug (oval, grounds the cast), lamps, potted plant ----
    group.add(
      inst(
        new THREE.CylinderGeometry(0.5, 0.5, 1, 16),
        mats.awning,
        [
          { p: [0, 0.012, -0.45], s: [2.9, 0.024, 1.9], c: 0xb0564a },
          { p: [0, 0.026, -0.45], s: [2.3, 0.024, 1.45], c: 0xc97a68 },
        ],
        'rug',
      ),
    );
    group.add(
      inst(
        new THREE.CylinderGeometry(0.03, 0.045, 1, 6),
        mats.metal,
        [
          { p: [2.0, 1.0, -0.85], s: [1, 2.0, 1] }, // floor lamp pole
          { p: [0, 4.17, -2.2], s: [0.5, 0.85, 0.5] }, // pendant cord
        ],
        'lamp-poles',
      ),
    );
    group.add(
      inst(
        new THREE.ConeGeometry(0.5, 1, 10),
        mats.awning,
        [
          { p: [2.0, 2.16, -0.85], s: [0.62, 0.42, 0.62], c: 0xe8c87a }, // floor lamp shade
          { p: [0, 3.5, -2.2], s: [0.78, 0.5, 0.78], c: 0xe8c87a }, // pendant shade
        ],
        'lamp-shades',
      ),
    );
    group.add(inst(new THREE.SphereGeometry(0.5, 6, 5), mats.awning, [{ p: [0, 3.28, -2.2], s: 0.16, c: 0xffe9b0 }, { p: [0.72, 0.1, -0.05] as V3, s: 0.14, c: 0xc2604e }], 'warm-spheres'));
    group.add(inst(new THREE.CylinderGeometry(0.5, 0.42, 1, 8), mats.awning, [{ p: [-2.05, 0.24, -0.5], s: [0.5, 0.48, 0.5], c: 0xb5653f }], 'plant-pot'));
    group.add(
      inst(
        new THREE.DodecahedronGeometry(0.5),
        mats.awning,
        [
          { p: [-2.05, 0.75, -0.5], s: [0.8, 0.6, 0.8], c: 0x4f8a3d },
          { p: [-1.8, 1.05, -0.4], s: [0.55, 0.45, 0.55], c: 0x6da34e },
          { p: [-2.25, 1.0, -0.65], s: [0.5, 0.4, 0.5], c: 0x3c7a35 },
        ],
        'plant-leaves',
      ),
    );
  } else if (setId === 'open-field') {
    // ===================== Open Field (Phase 11B) =====================
    // Layers: meadow + winding dirt path (foreground) -> flower patches, grass, rocks, fence
    // (middle) -> round/pine trees (back) -> layered dome hills + clouds + fog depth.
    // Hero (-0.2,0,0.7) and listener (0.38,0,0.3) keep |x|<1.8, z in [-2.2,1.6] clear.
    const hash = (n: number) => {
      const s = Math.sin(n * 127.1) * 43758.5453;
      return s - Math.floor(s);
    };

    // ---- meadow: gentle per-vertex tonal noise (same treatment as the market road) ----
    const meadowGeo = new THREE.BoxGeometry(30, 0.06, 30, 12, 1, 12);
    meadowGeo.translate(0, -0.01, 0);
    {
      const pos = meadowGeo.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        const n = 0.5 + 0.5 * Math.sin(x * 0.5 + Math.sin(z * 0.85) * 1.6) * Math.sin(z * 0.7 + Math.sin(x * 0.9) * 1.2);
        const v = 0.93 + 0.14 * n; // 0.93 .. 1.07 of the base green
        cols[i * 3] = v; cols[i * 3 + 1] = v; cols[i * 3 + 2] = v;
      }
      meadowGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    const meadow = new THREE.Mesh(meadowGeo, mats.meadow);
    meadow.name = 'meadow';
    group.add(meadow);

    // ---- winding dirt path: front-left curve toward the back fence gap, one merged ink-free mesh ----
    {
      const segs: THREE.BufferGeometry[] = [];
      const cols: number[] = [];
      for (let i = 0; i < 16; i++) {
        const t = i / 15;
        const z = 4.2 - t * 8.2; // z 4.2 -> -4.0 (through the fence gap at z -4.3)
        const x = -1.1 + Math.sin(t * 2.1) * 1.25 + t * 1.5; // gentle S-curve ending near x 0.65
        const w = 1.05 + t * 0.5; // path widens toward the back
        const g = placeBox(w, 0.045, 0.75, x, 0.022, z);
        g.rotateY(Math.sin(t * 2.1 + 0.9) * 0.28);
        g.rotateY(-0.5 + t * 0.5);
        segs.push(g);
        const v = 0.94 + hash(i * 3.7) * 0.1;
        for (let k = 0; k < 8; k++) cols.push(v, v, v);
      }
      const pathGeo = mergeGeometries(segs, false);
      segs.forEach((g) => g.dispose());
      if (pathGeo) {
        pathGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cols), 3));
        const path = new THREE.Mesh(pathGeo, mats.dirt);
        path.name = 'dirt-path';
        path.layers.set(NOINK); // ground-level detail: no ink silhouette clutter
        group.add(path);
      }
    }

    // ---- layered dome hills (background silhouettes), brighter toward the front row ----
    const domeGeo = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    group.add(
      inst(
        domeGeo,
        mats.awning,
        [
          // far row: muted, taller
          { p: [-11.5, 0, -14.5], s: [7.5, 2.3, 5], c: 0x86a96b },
          { p: [-3.5, 0, -15.5], s: [9, 2.7, 5.5], c: 0x8fb273 },
          { p: [5.5, 0, -14.8], s: [8, 2.4, 5.2], c: 0x7fa465 },
          { p: [13.5, 0, -15], s: [6.5, 2.1, 4.6], c: 0x8cb070 },
          // near row: brighter, lower, overlapping
          { p: [-8.5, 0, -11.5], s: [5.5, 1.6, 3.6], c: 0x7fb462 },
          { p: [-1.5, 0, -12.2], s: [6.5, 1.9, 4], c: 0x89bc6c },
          { p: [6.5, 0, -11.8], s: [5.8, 1.7, 3.8], c: 0x76ab5c },
          { p: [12.5, 0, -12], s: [4.8, 1.4, 3.4], c: 0x84b867 },
        ],
        'hills',
      ),
    );

    // ---- clouds: soft white blobs high up, ink-free (fog washes them) ----
    const clouds = inst(
      new THREE.SphereGeometry(1, 8, 6),
      mats.awning,
      [
        { p: [-7.5, 6.4, -13.5], s: [2.4, 0.85, 1.3] }, { p: [-5.9, 6.7, -13.5], s: [1.7, 0.7, 1.1] }, { p: [-8.9, 6.6, -13.5], s: [1.5, 0.6, 1] },
        { p: [6.2, 7.2, -15], s: [2.8, 0.95, 1.4] }, { p: [8.2, 7.4, -15], s: [1.9, 0.75, 1.1] }, { p: [4.6, 7.4, -15], s: [1.4, 0.6, 1] },
        { p: [0.5, 8.1, -16.5], s: [2.2, 0.8, 1.2] }, { p: [2.2, 8.3, -16.5], s: [1.5, 0.65, 1] },
      ],
      'clouds',
    );
    clouds.layers.set(NOINK);
    group.add(clouds);

    // ---- fence: posts + two rails per run, back line with a gap for the path, angled side runs ----
    const posts: Inst[] = [];
    const rails: Inst[] = [];
    const fenceRun = (x0: number, z0: number, x1: number, z1: number, skip?: (x: number) => boolean) => {
      const dx = x1 - x0, dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      const ry = Math.atan2(dx, dz);
      const n = Math.max(2, Math.round(len / 1.5));
      for (let i = 0; i <= n; i++) {
        const x = x0 + (dx * i) / n;
        if (skip?.(x)) continue;
        posts.push({ p: [x, 0.42, z0 + (dz * i) / n], s: [0.13, 0.84, 0.13], ry, rz: (hash(x * 7.3 + z0) - 0.5) * 0.06 });
      }
      // continuous rails spanning the whole run (the gap is only in posts)
      for (const h of [0.36, 0.62]) rails.push({ p: [(x0 + x1) / 2, h, (z0 + z1) / 2], s: [0.07, 0.09, len], ry });
    };
    fenceRun(-9, -4.3, 0.5 - 1.05, -4.3);
    fenceRun(0.5 + 1.05, -4.3, 9, -4.3);
    fenceRun(-9, -4.3, -7.4, 2.6);
    fenceRun(9, -4.3, 7.4, 2.6);
    group.add(inst(UNIT, mats.wood, posts, 'fence-posts'));
    group.add(inst(UNIT, mats.wood, rails, 'fence-rails'));

    // ---- trees: round canopy trees (trunk + 3 blobs) and pines (trunk + stacked cones) ----
    const trunks: Inst[] = [];
    const blobs: Inst[] = [];
    const pines: Inst[] = [];
    const roundTree = (x: number, z: number, s: number, h: number, seed: number) => {
      trunks.push({ p: [x, 1.05 * s, z], s: [0.16 * s, 2.1 * s, 0.16 * s] });
      const g = [0x4d9a44, 0x5fae50, 0x6fbf58, 0x8fce5f][Math.floor(hash(seed) * 4) % 4];
      blobs.push({ p: [x, (2.15 + h * 0.35) * s, z], s: [1.25 * s, 1.05 * s, 1.25 * s], c: g, ry: hash(seed + 1) * 3 });
      blobs.push({ p: [x + 0.72 * s, (1.85 + h * 0.3) * s, z - 0.2 * s], s: [0.8 * s, 0.7 * s, 0.8 * s], c: g, ry: hash(seed + 2) * 3 });
      blobs.push({ p: [x - 0.65 * s, (2.0 + h * 0.32) * s, z + 0.25 * s], s: [0.75 * s, 0.65 * s, 0.75 * s], c: g, ry: hash(seed + 3) * 3 });
    };
    const pineTree = (x: number, z: number, s: number, seed: number) => {
      trunks.push({ p: [x, 0.8 * s, z], s: [0.13 * s, 1.6 * s, 0.13 * s] });
      const g = [0x3f8f3f, 0x4d9a44, 0x59a54b][Math.floor(hash(seed) * 3) % 3];
      pines.push({ p: [x, 1.5 * s, z], s: [1.15 * s, 1.5 * s, 1.15 * s], c: g });
      pines.push({ p: [x, 2.5 * s, z], s: [0.85 * s, 1.2 * s, 0.85 * s], c: g });
    };
    roundTree(-6.6, -3.1, 1.1, 0.4, 11); roundTree(-8.2, -6.8, 1.3, 0.1, 12);
    roundTree(-4.6, -7.9, 1.0, 0.5, 13); roundTree(6.9, -2.6, 1.05, 0.3, 14);
    roundTree(8.3, -6.2, 1.25, 0.2, 15); roundTree(4.7, -8.1, 0.95, 0.5, 16);
    roundTree(-8.1, 0.9, 0.9, 0.3, 17); roundTree(8.0, 1.6, 0.85, 0.4, 18);
    pineTree(-2.6, -9.4, 1.15, 21); pineTree(2.9, -9.6, 1.0, 22);
    pineTree(-6.9, -10.4, 0.95, 23); pineTree(6.6, -10.2, 1.1, 24);
    pineTree(-9.6, -3.4, 0.9, 25); pineTree(9.8, -4.1, 0.95, 26);
    group.add(inst(new THREE.CylinderGeometry(0.5, 0.62, 1, 6), mats.wood, trunks, 'tree-trunks'));
    group.add(inst(new THREE.IcosahedronGeometry(1, 0), mats.awning, blobs, 'tree-round'));
    group.add(inst(new THREE.ConeGeometry(1, 1, 8), mats.awning, pines, 'tree-pines'));

    // ---- bushes along the fence and mid-field ----
    group.add(
      inst(
        new THREE.IcosahedronGeometry(1, 0),
        mats.awning,
        [
          { p: [-3.4, 0.32, -4.0], s: [0.9, 0.64, 0.8], c: 0x5fae50 }, { p: [-2.6, 0.26, -4.1], s: [0.6, 0.5, 0.55], c: 0x6fbf58 },
          { p: [3.6, 0.3, -4.05], s: [0.85, 0.6, 0.75], c: 0x54a84f }, { p: [4.5, 0.24, -4.1], s: [0.55, 0.45, 0.5], c: 0x6fbf58 },
          { p: [-5.9, 0.3, -4.05], s: [0.8, 0.58, 0.7], c: 0x5fae50 }, { p: [6.0, 0.28, -4.1], s: [0.7, 0.52, 0.65], c: 0x4d9a44 },
          { p: [-4.3, 0.26, -1.4], s: [0.62, 0.5, 0.55], c: 0x6fbf58 }, { p: [4.9, 0.24, -0.9], s: [0.58, 0.46, 0.52], c: 0x5fae50 },
          { p: [-6.4, 0.34, 1.9], s: [0.8, 0.6, 0.7], c: 0x54a84f }, { p: [6.7, 0.3, 2.2], s: [0.72, 0.55, 0.65], c: 0x6fbf58 },
        ],
        'bushes',
      ),
    );

    // ---- rocks: big inked boulders near the fence + small ink-free pebbles by the path ----
    group.add(
      inst(
        new THREE.DodecahedronGeometry(0.5, 0),
        mats.stone,
        [
          { p: [-3.9, 0.22, -3.6], s: [1.0, 0.75, 0.9], ry: 0.4 }, { p: [5.4, 0.18, -3.7], s: [0.8, 0.6, 0.75], ry: 1.7 },
          { p: [-7.6, 0.2, 2.4], s: [0.9, 0.65, 0.8], ry: 2.6 }, { p: [7.9, 0.17, 0.6], s: [0.7, 0.55, 0.7], ry: 0.9 },
          { p: [1.9, 0.14, -6.3], s: [0.6, 0.45, 0.55], ry: 2.1 },
        ],
        'rocks',
      ),
    );
    const pebbles = inst(
      new THREE.DodecahedronGeometry(0.5, 0),
      mats.awning,
      Array.from({ length: 10 }, (_, i) => ({
        p: [-1.6 + hash(i * 5.1) * 3.4, 0.06, 2.6 - hash(i * 7.7) * 6.2] as V3,
        s: 0.09 + hash(i * 9.3) * 0.1,
        c: [0xb9b6ac, 0xc9c5b8, 0xa8a49a][i % 3],
      })),
      'pebbles',
    );
    pebbles.layers.set(NOINK);
    group.add(pebbles);

    // ---- flower patches: ink-free stems + tinted heads in three side clusters ----
    const stems: Inst[] = [];
    const heads: Inst[] = [];
    const flowerColors = [0xffd23f, 0xff6b6b, 0xff9ff3, 0xffffff, 0xffa94d];
    let fi = 0;
    const flowerPatch = (cx: number, cz: number, r: number, n: number) => {
      for (let k = 0; k < n; k++) {
        const a = hash(fi * 13.7) * Math.PI * 2;
        const rr = hash(fi * 17.3) * r;
        const x = cx + Math.cos(a) * rr;
        const z = cz + Math.sin(a) * rr * 0.7;
        const h = 0.26 + hash(fi * 19.1) * 0.14;
        stems.push({ p: [x, h / 2, z], s: [0.035, h, 0.035] });
        heads.push({ p: [x, h + 0.055, z], s: 0.085 + hash(fi * 23.9) * 0.045, c: flowerColors[fi % flowerColors.length] });
        fi++;
      }
    };
    flowerPatch(-3.1, 1.3, 0.9, 9);
    flowerPatch(2.9, -0.2, 0.85, 8);
    flowerPatch(-2.7, -2.9, 0.8, 7);
    flowerPatch(3.4, 2.1, 0.7, 6);
    const stemMesh = inst(new THREE.CylinderGeometry(0.5, 0.5, 1, 5), mats.foliage, stems, 'flower-stems');
    const headMesh = inst(new THREE.SphereGeometry(1, 6, 5), mats.awning, heads, 'flower-heads');
    stemMesh.layers.set(NOINK);
    headMesh.layers.set(NOINK);
    group.add(stemMesh, headMesh);

    // ---- grass tufts: small ink-free cones scattered in clumps ----
    const tufts: Inst[] = [];
    for (let i = 0; i < 44; i++) {
      let x = (hash(i * 3.3) - 0.5) * 14;
      const z = 2.8 - hash(i * 5.9) * 9;
      if (Math.abs(x) < 1.7 && z > -2.4 && z < 1.8) { x += x < 0 ? -1.9 : 1.9; } // keep the cast zone clear
      tufts.push({ p: [x, 0.11, z], s: [0.06 + hash(i) * 0.05, 0.22 + hash(i * 11.1) * 0.2, 0.06], ry: hash(i * 2.1) * 3, c: [0x7cc95e, 0x8fd66e, 0x6dbf4b][i % 3] });
    }
    const tuftMesh = inst(new THREE.ConeGeometry(1, 1, 5), mats.awning, tufts, 'grass-tufts');
    tuftMesh.layers.set(NOINK);
    group.add(tuftMesh);

    // ---- soft contact shadows under trunks and boulders ----
    const shadows: Inst[] = [];
    for (const t of trunks) {
      const tw = typeof t.s === 'number' ? t.s : (t.s as V3)[0] * 2;
      shadows.push({ p: [t.p[0], 0.045, t.p[2]], s: [tw * 1.15, 0.012, tw * 1.15] });
    }
    for (const r of [[-3.9, -3.6, 1.3], [5.4, -3.7, 1.1], [-7.6, 2.4, 1.2], [7.9, 0.6, 1.0]] as const) {
      shadows.push({ p: [r[0], 0.045, r[1]], s: [r[2], 0.012, r[2] * 0.8] });
    }
    group.add(inst(UNIT, mats.contactShadow, shadows, 'contact-shadows'));
  } else {
    // ===================== Stage (Phase 11C) =====================
    // Layers: dark venue floor -> wooden apron where the cast stands (y=0) -> raised backstage
    // platform with fascia + steps -> painted countryside backdrop -> layered red curtains +
    // valance + ropes -> proscenium columns + beam -> truss, fixtures, props, bunting.
    // Hero (-0.2,0,0.7) and listener (0.38,0,0.3) keep |x|<1.8, z in [-2.2,1.6] clear.
    const hash = (n: number) => {
      const s = Math.sin(n * 127.1) * 43758.5453;
      return s - Math.floor(s);
    };

    // ---- venue floor: dark hall around the stage, covers the default dirt ground ----
    const hall = new THREE.Mesh(placeBox(26, 0.14, 22, 0, -0.08, -3), mats.hallFloor);
    hall.name = 'venue-floor';
    group.add(hall);

    // ---- apron: warm wooden boards under the cast, gentle per-vertex tone noise ----
    const apronGeo = new THREE.BoxGeometry(14, 0.12, 5.6, 10, 1, 4);
    apronGeo.translate(0, -0.06, 0.1);
    {
      const pos = apronGeo.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        const n = 0.5 + 0.5 * Math.sin(x * 1.9 + Math.sin(z * 2.6) * 0.7) * Math.sin(z * 3.1 + x * 0.4);
        const v = 0.94 + 0.11 * n;
        cols[i * 3] = v; cols[i * 3 + 1] = v; cols[i * 3 + 2] = v;
      }
      apronGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    const apron = new THREE.Mesh(apronGeo, mats.floorWood);
    apron.name = 'stage-apron';
    group.add(apron);
    // board seams across the apron, ink-free
    const seams = inst(
      UNIT,
      mats.seamWood,
      Array.from({ length: 7 }, (_, i) => ({ p: [0, 0.005, -2.35 + i * 0.72] as V3, s: [13.8, 0.012, 0.045] as V3 })),
      'apron-seams',
    );
    seams.layers.set(NOINK);
    group.add(seams);
    // foot scuffs + confetti: the stage is actively used
    const scuffs = inst(
      UNIT,
      mats.contactShadow,
      [
        { p: [-2.4, 0.006, 1.5], s: [0.55, 0.01, 0.16], ry: 0.35 }, { p: [2.1, 0.006, 0.6], s: [0.4, 0.01, 0.13], ry: -0.5 },
        { p: [-0.9, 0.006, -1.2], s: [0.62, 0.01, 0.15], ry: 0.1 }, { p: [3.0, 0.006, 2.1], s: [0.35, 0.01, 0.12], ry: 0.8 },
      ],
      'apron-scuffs',
    );
    scuffs.layers.set(NOINK);
    group.add(scuffs);
    const CONFETTI = [0xd45a5a, 0xe4c84a, 0x5a8fc2, 0x7bc46a, 0xffffff];
    const confetti = inst(
      UNIT,
      mats.awning,
      Array.from({ length: 14 }, (_, i) => ({
        p: [(hash(i * 3.3) - 0.5) * 9, 0.008, 2.4 - hash(i * 7.1) * 4.6] as V3,
        s: [0.07, 0.008, 0.045],
        ry: hash(i * 2.9) * 3,
        c: CONFETTI[i % CONFETTI.length],
      })),
      'confetti',
    );
    confetti.layers.set(NOINK);
    group.add(confetti);

    // ---- raised backstage platform (top y 0.6): fascia, plinth, plank top, trim lip, steps ----
    addMerged(
      group,
      [
        placeBox(11.6, 0.6, 4.2, 0, 0.3, -4.3), // fascia block
        placeBox(12.0, 0.1, 4.6, 0, -0.05, -4.3), // dark plinth base
        placeBox(1.3, 0.2, 0.5, 3.1, 0.1, -1.95), // step 1
        placeBox(1.3, 0.4, 0.5, 3.1, 0.2, -2.45), // step 2
      ],
      mats.wood,
      'stage-platform',
    );
    {
      const topGeo = new THREE.BoxGeometry(11.6, 0.08, 4.2, 8, 1, 3);
      topGeo.translate(0, 0.64, -4.3);
      const pos = topGeo.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        const v = 0.95 + 0.1 * (0.5 + 0.5 * Math.sin(x * 1.7 + z * 0.6) * Math.sin(z * 2.4 + x * 0.5));
        cols[i * 3] = v; cols[i * 3 + 1] = v; cols[i * 3 + 2] = v;
      }
      topGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const top = new THREE.Mesh(topGeo, mats.floorWood);
      top.name = 'platform-top';
      group.add(top);
    }
    group.add(
      inst(
        UNIT,
        mats.trim,
        [
          { p: [0, 0.635, -2.14], s: [11.8, 0.07, 0.2] }, // fascia top lip
          { p: [0, 0.29, -2.08], s: [11.8, 0.1, 0.06] }, // fascia mid trim
          { p: [-5.86, 0.635, -4.3], s: [0.2, 0.07, 4.4] }, { p: [5.86, 0.635, -4.3], s: [0.2, 0.07, 4.4] },
        ],
        'fascia-trim',
      ),
    );

    // ---- painted countryside backdrop: sky panel + flat ink-free scenery ----
    const back = new THREE.Mesh(placeBox(11.8, 5.6, 0.16, 0, 2.8, -6.7), mats.backdrop);
    back.name = 'backdrop';
    group.add(back);
    const scenery = inst(
      new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      mats.awning,
      [
        { p: [-3.4, 0.35, -6.58], s: [3.4, 1.15, 0.3], c: 0x7fb462 }, { p: [1.2, 0.35, -6.58], s: [4.2, 1.4, 0.3], c: 0x89bc6c },
        { p: [4.8, 0.35, -6.58], s: [3.0, 1.0, 0.3], c: 0x76ab5c }, { p: [-6.2, 0.35, -6.58], s: [2.6, 0.9, 0.3], c: 0x7fb462 },
      ],
      'backdrop-hills',
    );
    scenery.layers.set(NOINK);
    group.add(scenery);
    const skyArt = inst(
      new THREE.SphereGeometry(1, 8, 6),
      mats.awning,
      [
        { p: [3.6, 4.3, -6.58], s: [0.62, 0.62, 0.25], c: 0xffd23f }, // sun
        { p: [-2.6, 4.5, -6.58], s: [0.9, 0.32, 0.25] }, { p: [-1.7, 4.7, -6.58], s: [0.6, 0.24, 0.25] }, // cloud A
        { p: [0.4, 3.9, -6.58], s: [0.7, 0.26, 0.25] }, { p: [1.1, 4.05, -6.58], s: [0.45, 0.2, 0.25] }, // cloud B
      ],
      'backdrop-sky',
    );
    skyArt.layers.set(NOINK);
    group.add(skyArt);

    // ---- curtains: layered red folds (awning base for clean tint control) ----
    const RED = { main: 0xc22525, dark: 0x9c1a1a, light: 0xd83838 };
    const folds: Inst[] = [];
    const curtainCol = (cx: number, topY: number, botY: number, w: number, seed: number, z: number) => {
      const h = topY - botY;
      folds.push({ p: [cx, botY + h / 2, z], s: [w, h, 0.34], c: RED.main });
      const n = Math.max(2, Math.round(w / 0.24));
      for (let i = 0; i < n; i++) {
        const fx = cx - w / 2 + (w * (i + 0.5)) / n;
        const deep = i % 2 === 0;
        folds.push({
          p: [fx, botY + h / 2, z + (deep ? 0.05 : 0.12)],
          s: [w / n * (deep ? 0.62 : 0.5), h * (0.94 + hash(seed + i) * 0.06), 0.18],
          c: deep ? RED.dark : RED.light,
          ry: (hash(seed * 3 + i) - 0.5) * 0.1,
        });
      }
    };
    curtainCol(-4.55, 5.05, 0, 2.1, 31, -5.6); // left leg
    curtainCol(4.55, 5.05, 0, 2.1, 51, -5.6); // right leg
    curtainCol(-1.72, 5.05, 0.55, 1.15, 71, -5.5); // gathered left
    curtainCol(1.72, 5.05, 0.55, 1.15, 91, -5.5); // gathered right
    group.add(inst(UNIT, mats.awning, folds, 'curtain-folds'));
    // valance across the top with a gold scallop edge
    group.add(inst(UNIT, mats.awning, [{ p: [0, 5.0, -5.45], s: [11.7, 0.75, 0.4], c: RED.main }], 'valance'));
    const scallop = inst(
      new THREE.SphereGeometry(0.5, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2),
      mats.awning,
      Array.from({ length: 13 }, (_, i) => ({ p: [-5.4 + i * 0.9, 4.62, -5.44], s: [0.62, 0.42, 0.3], ry: Math.PI, c: RED.dark })),
      'valance-scallop',
    );
    group.add(scallop);
    // gold ropes + tassels cinching the gathered curtains
    group.add(
      inst(
        new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
        mats.accent,
        [
          { p: [-1.62, 2.9, -5.28], s: [0.045, 2.3, 0.045], rz: 0.5 }, { p: [1.62, 2.9, -5.28], s: [0.045, 2.3, 0.045], rz: -0.5 },
          { p: [-4.0, 2.75, -5.28], s: [0.045, 1.7, 0.045], rz: 0.62 }, { p: [4.0, 2.75, -5.28], s: [0.045, 1.7, 0.045], rz: -0.62 },
        ],
        'curtain-ropes',
      ),
    );
    group.add(
      inst(
        new THREE.SphereGeometry(0.5, 6, 5),
        mats.accent,
        [
          { p: [-2.18, 1.78, -5.24], s: 0.17 }, { p: [2.18, 1.78, -5.24], s: 0.17 },
          { p: [-4.52, 1.96, -5.24], s: 0.15 }, { p: [4.52, 1.96, -5.24], s: 0.15 },
        ],
        'rope-tassels',
      ),
    );

    // ---- proscenium: columns + top beam framing the scene ----
    const cols5 = [-5.85, 5.85];
    group.add(inst(UNIT, mats.stone, cols5.map((cx) => ({ p: [cx, 2.85, -4.9], s: [0.75, 5.7, 0.75] })), 'proscenium-columns'));
    group.add(
      inst(
        UNIT,
        mats.trim,
        [
          ...cols5.map((cx) => ({ p: [cx, 0.22, -4.9] as V3, s: [1.05, 0.44, 1.05] as V3 })),
          ...cols5.map((cx) => ({ p: [cx, 5.42, -4.9] as V3, s: [1.05, 0.5, 1.05] as V3 })),
        ],
        'column-caps',
      ),
    );
    group.add(inst(UNIT, mats.wood, [{ p: [0, 5.95, -4.9], s: [12.6, 0.55, 0.8] }], 'proscenium-beam'));
    group.add(inst(UNIT, mats.accent, [{ p: [0, 5.62, -4.9], s: [12.6, 0.1, 0.84] }], 'beam-trim'));
    // dim side wings beyond the columns suggest the venue depth
    group.add(
      inst(
        UNIT,
        mats.awning,
        [
          { p: [-7.2, 2.6, -3.4], s: [1.6, 5.2, 0.3], c: 0x3a2f3f }, { p: [7.2, 2.6, -3.4], s: [1.6, 5.2, 0.3], c: 0x3a2f3f },
          { p: [0, 6.7, -4.4], s: [15, 0.4, 11], c: 0x322830 }, // venue rafters overhead
        ],
        'venue-wings',
      ),
    );

    // ---- lighting rig: truss, hanging cans, warm bulbs (ink-free glows) + real warm points ----
    group.add(inst(UNIT, mats.metal, [{ p: [0, 4.75, -2.7], s: [9.0, 0.14, 0.14] }], 'light-truss'));
    group.add(
      inst(
        new THREE.CylinderGeometry(0.5, 0.34, 1, 8),
        mats.metal,
        [-3.3, -1.1, 1.1, 3.3].map((lx) => ({ p: [lx, 4.35, -2.7], s: [0.3, 0.5, 0.3], rx: 0.45 })),
        'light-cans',
      ),
    );
    const bulbs = inst(
      new THREE.SphereGeometry(0.5, 6, 5),
      mats.awning,
      [
        ...[-3.3, -1.1, 1.1, 3.3].map((lx) => ({ p: [lx - 0.22, 4.06, -2.7] as V3, s: 0.17, c: 0xffe9b0 })),
        ...[-4.6, -2.3, 0, 2.3, 4.6].map((lx) => ({ p: [lx, 0.28, -1.9] as V3, s: [0.13, 0.1, 0.13] as V3, c: 0xffe9b0 })), // footlights
      ],
      'light-bulbs',
    );
    bulbs.layers.set(NOINK);
    group.add(bulbs);
    const key = new THREE.PointLight(0xffe0b0, 14, 14, 2);
    key.position.set(0, 4.3, -2.2);
    key.name = 'stage-key-light';
    const fill = new THREE.PointLight(0xffe9c8, 6, 9, 2);
    fill.position.set(0, 2.4, 1.2);
    fill.name = 'stage-fill-light';
    group.add(key, fill);

    // ---- props: speakers, mic stand, plants, crates, bunting ----
    group.add(
      inst(
        UNIT,
        mats.awning,
        [
          { p: [-3.4, 0.62, -1.75], s: [0.72, 1.18, 0.55], c: 0x2a2d34 }, { p: [3.4, 0.62, -1.75], s: [0.72, 1.18, 0.55], c: 0x2a2d34 },
          { p: [-3.4, 1.32, -1.75], s: [0.6, 0.26, 0.5], c: 0x2a2d34 }, { p: [3.4, 1.32, -1.75], s: [0.6, 0.26, 0.5], c: 0x2a2d34 },
        ],
        'speaker-bodies',
      ),
    );
    group.add(
      inst(UNIT, mats.metal, [-3.4, 3.4].map((sx) => ({ p: [sx, 0.62, -1.46], s: [0.56, 1.0, 0.04] })), 'speaker-grilles'),
    );
    group.add(
      inst(
        new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
        mats.metal,
        [{ p: [-1.5, 0.72, 1.0], s: [0.05, 1.35, 0.05] }, { p: [-1.5, 1.42, 0.94], s: [0.04, 0.3, 0.04], rx: 0.9 }],
        'mic-poles',
      ),
    );
    group.add(
      inst(
        new THREE.CylinderGeometry(0.5, 0.55, 1, 8),
        mats.metal,
        [{ p: [-1.5, 0.02, 1.0], s: [0.36, 0.05, 0.36] }],
        'mic-base',
      ),
    );
    group.add(inst(new THREE.SphereGeometry(0.5, 6, 5), mats.metal, [{ p: [-1.5, 1.56, 0.86], s: 0.15 }], 'mic-head'));
    // plants: terracotta pots + leaf blobs on the apron corners and platform top
    group.add(
      inst(
        new THREE.CylinderGeometry(0.5, 0.42, 1, 8),
        mats.awning,
        [
          { p: [-5.0, 0.26, -1.8], s: [0.52, 0.5, 0.52], c: 0xb5653f }, { p: [5.0, 0.26, -1.8], s: [0.52, 0.5, 0.52], c: 0xb5653f },
          { p: [-4.7, 0.86, -5.6], s: [0.42, 0.4, 0.42], c: 0xb5653f }, { p: [4.7, 0.86, -5.6], s: [0.42, 0.4, 0.42], c: 0xb5653f },
        ],
        'plant-pots',
      ),
    );
    group.add(
      inst(
        new THREE.DodecahedronGeometry(0.5),
        mats.awning,
        [
          { p: [-5.0, 0.78, -1.8], s: [0.85, 0.65, 0.85], c: 0x4f8a3d }, { p: [-4.78, 1.05, -1.7], s: [0.55, 0.45, 0.55], c: 0x6da34e },
          { p: [5.0, 0.78, -1.8], s: [0.85, 0.65, 0.85], c: 0x4f8a3d }, { p: [5.22, 1.05, -1.7], s: [0.55, 0.45, 0.55], c: 0x6da34e },
          { p: [-4.7, 1.28, -5.6], s: [0.6, 0.5, 0.6], c: 0x4f8a3d }, { p: [4.7, 1.28, -5.6], s: [0.6, 0.5, 0.6], c: 0x5fa04a },
        ],
        'plant-leaves',
      ),
    );
    // wooden crates stacked stage-right
    group.add(
      inst(
        UNIT,
        mats.wood,
        [
          { p: [4.35, 0.19, 0.75], s: [0.55, 0.38, 0.55], ry: 0.14 }, { p: [4.95, 0.19, 0.6], s: [0.5, 0.38, 0.5], ry: -0.2 },
          { p: [4.62, 0.57, 0.68], s: [0.48, 0.38, 0.48], ry: 0.4 },
        ],
        'prop-crates',
      ),
    );
    // celebration bunting across the proscenium
    group.add(
      inst(
        new THREE.CylinderGeometry(0.013, 0.013, 1, 4),
        mats.wood,
        [{ p: [0, 4.78, -5.1], s: [11.3, 1, 1], rz: 0.02 }],
        'bunting-string',
      ),
    );
    const FLAGC = [0xd45a5a, 0xe4c84a, 0x5a8fc2, 0x7bc46a];
    group.add(
      inst(
        new THREE.ConeGeometry(0.5, 1, 4),
        mats.awning,
        Array.from({ length: 11 }, (_, i) => ({
          p: [-5.1 + i * 1.02, 4.52 - Math.sin((i / 10) * Math.PI) * 0.16, -5.08],
          s: 0.24,
          ry: Math.PI / 4,
          rz: Math.PI,
          c: FLAGC[i % FLAGC.length],
        })),
        'bunting-flags',
      ),
    );

    // ---- soft contact shadows under the props ----
    group.add(
      inst(
        UNIT,
        mats.contactShadow,
        [
          { p: [-3.4, 0.006, -1.7], s: [1.1, 0.012, 0.8] }, { p: [3.4, 0.006, -1.7], s: [1.1, 0.012, 0.8] },
          { p: [-5.0, 0.006, -1.8], s: [0.9, 0.012, 0.9] }, { p: [5.0, 0.006, -1.8], s: [0.9, 0.012, 0.9] },
          { p: [-1.5, 0.006, 1.0], s: [0.5, 0.012, 0.5] }, { p: [4.62, 0.006, 0.68], s: [1.3, 0.012, 0.9] },
        ],
        'contact-shadows',
      ),
    );
  }

  // Cartoon cast (canvas-drawn toon cards, Phase 10B): hero from cast[0], listener from cast[1],
  // background crowd in the same design. Posed per frame via userData.toon in Bridge.tsx.
  group.userData.toon = new ToonStage(group, opts?.cast ?? [], opts?.crowd && opts.crowd > 0 ? opts.crowd : 0);

  return group;
}
