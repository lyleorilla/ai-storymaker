import * as THREE from 'three';

export interface SharedMaterials {
  ground: THREE.MeshToonMaterial;
  wall: THREE.MeshToonMaterial;
  wood: THREE.MeshToonMaterial;
  accent: THREE.MeshToonMaterial;
  foliage: THREE.MeshToonMaterial;
  crowd: THREE.MeshToonMaterial;
}

let cached: SharedMaterials | null = null;

export function getSharedMaterials(): SharedMaterials {
  if (cached) return cached;
  cached = {
    ground: new THREE.MeshToonMaterial({ color: 0x4b5563 }),
    wall: new THREE.MeshToonMaterial({ color: 0xd1d5db }),
    wood: new THREE.MeshToonMaterial({ color: 0x92400e }),
    accent: new THREE.MeshToonMaterial({ color: 0xf59e0b }),
    foliage: new THREE.MeshToonMaterial({ color: 0x15803d }),
    crowd: new THREE.MeshToonMaterial({ color: 0x3b82f6 }),
  };
  return cached;
}
