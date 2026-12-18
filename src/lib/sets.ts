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

  // Cartoon cast (canvas-drawn toon cards, Phase 10B): hero from cast[0], listener from cast[1],
  // background crowd in the same design. Posed per frame via userData.toon in Bridge.tsx.
  group.userData.toon = new ToonStage(group, opts?.cast ?? [], opts?.crowd && opts.crowd > 0 ? opts.crowd : 0);

  return group;
}
