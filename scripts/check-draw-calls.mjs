import * as THREE from 'three';
import { buildSet } from '../src/lib/sets.ts';
import { ALLOWED_SETS } from '../src/pipeline/schema.ts';

const BUDGET_SOLO = 250;
const BUDGET_CROWD = 350;

function measureGroup(root) {
  let calls = 0;
  let triangles = 0;
  const programs = new Set();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      calls += 1;
      const geo = obj.geometry;
      const baseTris = geo.index ? geo.index.count / 3 : (geo.attributes.position?.count ?? 0) / 3;
      const instances = obj instanceof THREE.InstancedMesh ? obj.count : 1;
      triangles += Math.round(baseTris * instances);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m) programs.add(m.type);
      }
    }
  });

  return { calls, triangles, programs: programs.size };
}

let failed = false;
console.log('set            | mode  | calls | budget | triangles | programs | status');
console.log('---------------|-------|-------|--------|-----------|----------|-------');

for (const setId of ALLOWED_SETS) {
  for (const [mode, crowd, budget] of [
    ['solo', 0, BUDGET_SOLO],
    ['crowd', 30, BUDGET_CROWD],
  ]) {
    const group = buildSet(setId, { crowd });
    const stats = measureGroup(group);
    const ok = stats.calls <= budget;
    if (!ok) failed = true;
    console.log(
      `${setId.padEnd(14)} | ${mode.padEnd(5)} | ${String(stats.calls).padStart(5)} | ${String(budget).padStart(6)} | ${String(stats.triangles).padStart(9)} | ${String(stats.programs).padStart(8)} | ${ok ? 'PASS' : 'FAIL'}`,
    );
  }
}

if (failed) {
  console.error('\nDraw-call budget exceeded!');
  process.exit(1);
}

