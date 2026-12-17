import * as THREE from 'three';
import type { StoryMood } from '../pipeline/schema.ts';

export type CharacterAction = 'stand' | 'walk' | 'talk' | 'gesture' | 'listen';

export interface CharacterPose {
  action: CharacterAction;
  mood?: StoryMood;
  time: number;
}

export interface StickmanRig {
  root: THREE.Group;
  pose: (p: CharacterPose) => void;
}

const matCache = new Map<number, THREE.MeshToonMaterial>();
function toon(hex: number): THREE.MeshToonMaterial {
  let m = matCache.get(hex);
  if (!m) {
    m = new THREE.MeshToonMaterial({ color: hex });
    matCache.set(hex, m);
  }
  return m;
}

export function buildStickmanCharacter(opts?: {
  shirtColor?: number;
  pantsColor?: number;
  skinColor?: number;
}): StickmanRig {
  const shirt = toon(opts?.shirtColor ?? 0xef4444);
  const pants = toon(opts?.pantsColor ?? 0x1e3a8a);
  const skin = toon(opts?.skinColor ?? 0xfde68a);
  const dark = toon(0x111827);
  const shoe = toon(0x78350f);

  const root = new THREE.Group();
  root.name = 'stickman-hero';

  // Legs (hip pivots at y = 0.50)
  const makeLeg = (x: number) => {
    const hip = new THREE.Group();
    hip.position.set(x, 0.5, 0);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.46, 6), pants);
    leg.position.y = -0.23;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.18), shoe);
    foot.position.set(0, -0.47, 0.04);
    hip.add(leg, foot);
    return hip;
  };
  const leftLeg = makeLeg(-0.09);
  const rightLeg = makeLeg(0.09);
  root.add(leftLeg, rightLeg);

  // Clothed torso (y = 0.50 .. 1.02)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 0.52, 8), shirt);
  torso.position.y = 0.76;
  root.add(torso);

  // Arms (shoulder pivots at y = 0.98)
  const makeArm = (x: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(x, 0.98, 0);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.4, 6), shirt);
    arm.position.y = -0.2;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.052, 6, 6), skin);
    hand.position.y = -0.42;
    shoulder.add(arm, hand);
    return shoulder;
  };
  const leftArm = makeArm(-0.2);
  const rightArm = makeArm(0.2);
  root.add(leftArm, rightArm);

  // Round cartoon head + expressive face (y = 1.24)
  const head = new THREE.Group();
  head.position.y = 1.24;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 10), skin);
  const eyeGeo = new THREE.SphereGeometry(0.028, 6, 6);
  const leftEye = new THREE.Mesh(eyeGeo, dark);
  leftEye.position.set(-0.07, 0.03, 0.185);
  const rightEye = new THREE.Mesh(eyeGeo, dark);
  rightEye.position.set(0.07, 0.03, 0.185);

  const browGeo = new THREE.BoxGeometry(0.065, 0.016, 0.02);
  const leftBrow = new THREE.Mesh(browGeo, dark);
  leftBrow.position.set(-0.07, 0.085, 0.185);
  const rightBrow = new THREE.Mesh(browGeo, dark);
  rightBrow.position.set(0.07, 0.085, 0.185);

  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.024, 0.02), dark);
  mouth.position.set(0, -0.065, 0.19);
  head.add(skull, leftEye, rightEye, leftBrow, rightBrow, mouth);
  root.add(head);

  const pose = ({ action, mood, time }: CharacterPose) => {
    const s = Math.sin(time * 6);
    leftLeg.rotation.x = action === 'walk' ? s * 0.5 : 0;
    rightLeg.rotation.x = action === 'walk' ? -s * 0.5 : 0;
    leftArm.rotation.x = action === 'walk' ? -s * 0.45 : action === 'gesture' ? -0.6 + s * 0.25 : 0;
    rightArm.rotation.x = action === 'walk' ? s * 0.45 : action === 'gesture' || action === 'talk' ? -0.8 + s * 0.3 : 0;
    head.rotation.z = action === 'listen' ? 0.12 : 0;
    mouth.scale.y = action === 'talk' ? 1 + Math.abs(Math.sin(time * 12)) * 1.6 : 1;
    const browTilt = mood === 'tense' || mood === 'dramatic' ? 0.25 : mood === 'melancholy' ? -0.2 : 0;
    leftBrow.rotation.z = -browTilt;
    rightBrow.rotation.z = browTilt;
  };

  return { root, pose };
}

