import * as THREE from 'three';

export interface SharedMaterials {
  ground: THREE.MeshToonMaterial;
  wall: THREE.MeshToonMaterial;
  wood: THREE.MeshToonMaterial;
  accent: THREE.MeshToonMaterial;
  foliage: THREE.MeshToonMaterial;
  crowd: THREE.MeshToonMaterial;
  roof: THREE.MeshToonMaterial;
  stone: THREE.MeshToonMaterial;
  curtain: THREE.MeshToonMaterial;
  trim: THREE.MeshToonMaterial;
  awning: THREE.MeshToonMaterial;
  road: THREE.MeshToonMaterial;
  sidewalk: THREE.MeshToonMaterial;
  glass: THREE.MeshToonMaterial;
  metal: THREE.MeshToonMaterial;
}

let cached: SharedMaterials | null = null;

export function getSharedMaterials(): SharedMaterials {
  if (cached) return cached;
  cached = {
    ground: new THREE.MeshToonMaterial({ color: 0xd9b99b }),
    wall: new THREE.MeshToonMaterial({ color: 0xfde68a }),
    wood: new THREE.MeshToonMaterial({ color: 0xb45309 }),
    accent: new THREE.MeshToonMaterial({ color: 0xf59e0b }),
    foliage: new THREE.MeshToonMaterial({ color: 0x22c55e }),
    crowd: new THREE.MeshToonMaterial({ color: 0x2563eb }),
    roof: new THREE.MeshToonMaterial({ color: 0xef4444 }),
    stone: new THREE.MeshToonMaterial({ color: 0xd6c7b2 }),
    curtain: new THREE.MeshToonMaterial({ color: 0xdc2626 }),
    trim: new THREE.MeshToonMaterial({ color: 0xfffbeb }),
    road: new THREE.MeshToonMaterial({ color: 0x66696f, vertexColors: true }),
    sidewalk: new THREE.MeshToonMaterial({ color: 0xe3d5bc }),
    glass: new THREE.MeshToonMaterial({ color: 0x46586a }),
    metal: new THREE.MeshToonMaterial({ color: 0x6f7680 }),
    // White base so InstancedMesh.setColorAt() tints cleanly without multiplying against red
    awning: new THREE.MeshToonMaterial({ color: 0xffffff }),
  };
  return cached;
}
