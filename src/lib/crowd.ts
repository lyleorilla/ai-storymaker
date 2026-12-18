import * as THREE from 'three';
import { getSharedMaterials } from './materials.ts';

/**
 * Builds an instanced crowd of `count` simplified characters in 1 draw call.
 */
export function buildInstancedCrowd(count: number, radius = 6): THREE.InstancedMesh {
  const geo = new THREE.CapsuleGeometry(0.28, 1.0, 4, 8);
  const mat = getSharedMaterials().crowd;
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(0, count));
  mesh.name = 'crowd';

  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const angle = (i / Math.max(1, count)) * Math.PI * 2;
    const r = 1.8 + ((i * 1.37) % radius);
    dummy.position.set(Math.cos(angle) * r, 0.8, Math.sin(angle) * r);
    dummy.rotation.y = -angle;
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

