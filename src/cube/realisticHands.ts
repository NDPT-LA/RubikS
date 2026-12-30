import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { FingerId, MoveExecutionStep, WristGrip } from '../data/fingertricks';
import { MM_TO_THREE } from '../data/handModel';
import type { HandDimensionsMm } from '../data/handModel';

export type PhysicalFinger = Exclude<FingerId, 'wrist'>;

// Native WebXR generic-hand.glb dimensions (measured directly from vertices/joints in meters)
const GLB_NATIVE_LENGTH_MM = 177.5;
const GLB_NATIVE_WIDTH_MM = 80.0;
const METER_TO_THREE = MM_TO_THREE * 1000; // 54.054054 units per meter (WRM V11 = 0.0555m = 3.0 units)
const UP_AXIS = new THREE.Vector3(0, 1, 0);

const CHAINS: Record<PhysicalFinger, string[]> = {
  thumb: [
    'wrist',
    'thumb-metacarpal',
    'thumb-phalanx-proximal',
    'thumb-phalanx-distal',
    'thumb-tip',
  ],
  index: [
    'wrist',
    'index-finger-metacarpal',
    'index-finger-phalanx-proximal',
    'index-finger-phalanx-intermediate',
    'index-finger-phalanx-distal',
    'index-finger-tip',
  ],
  middle: [
    'wrist',
    'middle-finger-metacarpal',
    'middle-finger-phalanx-proximal',
    'middle-finger-phalanx-intermediate',
    'middle-finger-phalanx-distal',
    'middle-finger-tip',
  ],
  ring: [
    'wrist',
    'ring-finger-metacarpal',
    'ring-finger-phalanx-proximal',
    'ring-finger-phalanx-intermediate',
    'ring-finger-phalanx-distal',
    'ring-finger-tip',
  ],
  pinky: [
    'wrist',
    'pinky-finger-metacarpal',
    'pinky-finger-phalanx-proximal',
    'pinky-finger-phalanx-intermediate',
    'pinky-finger-phalanx-distal',
    'pinky-finger-tip',
  ],
};

const FINGER_KEYS: PhysicalFinger[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];

/** Real anatomical fingernail dimensions in meters (native GLB scale) */
const NAIL_SPECS_M: Record<PhysicalFinger, { width: number; length: number; thick: number; dorsalLift: number; tipBack: number }> = {
  thumb:  { width: 0.0068, length: 0.0068, thick: 0.0014, dorsalLift: 0.0074, tipBack: 0.0072 },
  index:  { width: 0.0052, length: 0.0062, thick: 0.0012, dorsalLift: 0.0054, tipBack: 0.0062 },
  middle: { width: 0.0055, length: 0.0066, thick: 0.0012, dorsalLift: 0.0057, tipBack: 0.0066 },
  ring:   { width: 0.0050, length: 0.0060, thick: 0.0011, dorsalLift: 0.0052, tipBack: 0.0060 },
  pinky:  { width: 0.0041, length: 0.0048, thick: 0.0010, dorsalLift: 0.0045, tipBack: 0.0052 },
};

interface FingerAngles {
  flex: number[];
  splayY: number[];
  rollZ?: number[];
}

type FullHandPose = Record<PhysicalFinger, FingerAngles>;

interface BoneBindData {
  bone: THREE.Object3D;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
}

interface SkinnedHandInstance {
  side: 'L' | 'R';
  pivotGroup: THREE.Group;
  mountGroup: THREE.Group;
  skinnedMesh: THREE.SkinnedMesh;
  skinMaterial: THREE.MeshPhysicalMaterial;
  nailMaterial: THREE.MeshPhysicalMaterial;
  nails: Record<PhysicalFinger, THREE.Mesh>;
  bonesByName: Map<string, BoneBindData>;
  activeRing: THREE.Mesh;
  activeRingMat: THREE.MeshStandardMaterial;
}

export interface RealisticHandsSystem {
  root: THREE.Group;
  left: SkinnedHandInstance | null;
  right: SkinnedHandInstance | null;
  ready: boolean;
  arrowGroup: THREE.Group;
  arrowMat: THREE.MeshStandardMaterial;
  trailMesh: THREE.Mesh;
  trailMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

// ============================================================================
// PROCEDURAL HIGH-RES HUMAN SKIN PORE/CREASE BUMP & ROUGHNESS + NAIL TEXTURES
// ============================================================================
let sharedTextures: {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  nailMap: THREE.CanvasTexture;
} | null = null;

function getSharedTextures() {
  if (sharedTextures) return sharedTextures;

  const size = 512;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  let seed = 133742;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const grid = 32;
  const coarse = new Float32Array(grid * grid);
  for (let i = 0; i < coarse.length; i++) coarse[i] = rand();

  const sampleCoarse = (u: number, v: number) => {
    const gx = u * grid;
    const gy = v * grid;
    const x0 = Math.floor(gx) % grid;
    const y0 = Math.floor(gy) % grid;
    const x1 = (x0 + 1) % grid;
    const y1 = (y0 + 1) % grid;
    const fx = gx - Math.floor(gx);
    const fy = gy - Math.floor(gy);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    return (
      (coarse[y0 * grid + x0] * (1 - sx) + coarse[y0 * grid + x1] * sx) * (1 - sy) +
      (coarse[y1 * grid + x0] * (1 - sx) + coarse[y1 * grid + x1] * sx) * sy
    );
  };

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const low = sampleCoarse(u, v);
      const mid = sampleCoarse((u * 3) % 1, (v * 3) % 1);
      const fine = sampleCoarse((u * 8) % 1, (v * 8) % 1);
      // Organic micro-lines + tiny dermal skin pores + cross-hatch skin texture
      const ridgeA = Math.sin((u * 34 + v * 18 + low * 1.8) * Math.PI * 2) * 0.5 + 0.5;
      const ridgeB = Math.sin((u * 14 - v * 30 + mid * 1.6) * Math.PI * 2) * 0.5 + 0.5;
      const pore = rand() > 0.96 ? -0.45 : (rand() - 0.5) * 0.16;

      const bumpVal = Math.max(
        0,
        Math.min(
          255,
          Math.round(
            (0.5 + (fine - 0.5) * 0.24 + (ridgeA - 0.5) * 0.18 + (ridgeB - 0.5) * 0.12 + pore) * 255
          )
        )
      );
      // Realistic natural human skin roughness (matte pores ~0.58, subtle natural oil ~0.46)
      const roughVal = Math.max(
        118,
        Math.min(208, Math.round((0.63 + (low - 0.5) * 0.18 - pore * 0.14) * 255))
      );

      bImg.data[idx] = bumpVal;
      bImg.data[idx + 1] = bumpVal;
      bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;

      rImg.data[idx] = roughVal;
      rImg.data[idx + 1] = roughVal;
      rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;
    }
  }

  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(5, 5);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(5, 5);

  // Realistic anatomical fingernail texture: rosy nail bed -> pale half-moon lunula -> off-white free tip edge!
  const nailCanvas = document.createElement('canvas');
  nailCanvas.width = 128;
  nailCanvas.height = 128;
  const nCtx = nailCanvas.getContext('2d')!;
  const grad = nCtx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, '#efe1d6'); // free tip edge (subtle off-white)
  grad.addColorStop(0.18, '#e8cbc0'); // tip-to-bed transition
  grad.addColorStop(0.32, '#d99e8e'); // healthy rosy translucent nail bed
  grad.addColorStop(0.74, '#deaa9b'); // mid nail bed
  grad.addColorStop(0.86, '#edd7cb'); // pale half-moon lunula
  grad.addColorStop(1.0, '#d6a48e'); // cuticle rim blend
  nCtx.fillStyle = grad;
  nCtx.fillRect(0, 0, 128, 128);

  // Subtle pale lunula arc at base
  nCtx.fillStyle = 'rgba(248, 236, 228, 0.55)';
  nCtx.beginPath();
  nCtx.ellipse(64, 114, 38, 18, 0, Math.PI, Math.PI * 2);
  nCtx.fill();

  const nailMap = new THREE.CanvasTexture(nailCanvas);
  nailMap.colorSpace = THREE.SRGBColorSpace;

  sharedTextures = { bumpMap, roughnessMap, nailMap };
  return sharedTextures;
}

/**
 * Computes rich lifelike per-vertex human skin coloration from exact bone weights & normals:
 * - Warm natural dorsal skin vs slightly lighter rose-peach palm & finger pads
 * - Real vascular blush on fingertips & dorsal knuckles
 * - Realistic warm ambient occlusion in inter-finger webbing & joint folds
 */
function paintAnatomicalVertexColors(mesh: THREE.SkinnedMesh, side: 'L' | 'R'): void {
  const geo = mesh.geometry;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const skinIdx = geo.getAttribute('skinIndex') as THREE.BufferAttribute;
  const skinWgt = geo.getAttribute('skinWeight') as THREE.BufferAttribute;
  const bones = mesh.skeleton.bones;

  const sign = side === 'R' ? 1 : -1;
  const colors = new Float32Array(pos.count * 3);

  // Rich, lifelike human skin tones (calibrated for ACESFilmic + Studio IBL — never pale/chalky!)
  const dorsalSkin = new THREE.Color(0xc58863); // warm natural back-of-hand skin
  const palmSkin = new THREE.Color(0xdca88a);   // lighter warm peach-rose palm & finger pads
  const blushTint = new THREE.Color(0xb65d4b);  // vascular blood-flow blush on knuckles & tips
  const creaseAO = new THREE.Color(0x7c4a35);   // warm ambient occlusion in webbing & knuckle folds
  const wristShade = new THREE.Color(0xa66f50); // soft natural depth shadow at wrist edge
  const tmp = new THREE.Color();

  const boneMeta = bones.map((b) => {
    const n = b.name.toLowerCase();
    return {
      isTip: n.includes('tip'),
      isDistal: n.includes('distal'),
      isInter: n.includes('intermediate'),
      isProx: n.includes('proximal'),
      isWrist: n.includes('wrist'),
      isThumb: n.includes('thumb'),
      pos: b.position.clone(),
      dorsalAxis: new THREE.Vector3(0, 1, 0).applyQuaternion(b.quaternion).normalize(),
    };
  });

  const vPos = new THREE.Vector3();
  const vNorm = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    vPos.fromBufferAttribute(pos, i);
    vNorm.fromBufferAttribute(norm, i).normalize();

    let tipWeight = 0;
    let distalWeight = 0;
    let knuckleWeight = 0;
    let wristWeight = 0;
    let thumbWeight = 0;
    let domIdx = 0;
    let domW = -1;

    for (let k = 0; k < 4; k++) {
      const bi = skinIdx.getComponent(i, k);
      const bw = skinWgt.getComponent(i, k);
      if (bw <= 0.001 || bi >= boneMeta.length) continue;
      if (bw > domW) {
        domW = bw;
        domIdx = bi;
      }
      const bm = boneMeta[bi];
      if (bm.isTip) tipWeight += bw;
      if (bm.isDistal) distalWeight += bw;
      if (bm.isInter || bm.isProx) knuckleWeight += bw;
      if (bm.isWrist) wristWeight += bw;
      if (bm.isThumb) thumbWeight += bw;
    }

    const dom = boneMeta[domIdx];
    const dorsalDot = thumbWeight > 0.5 ? vNorm.dot(dom.dorsalAxis) : vNorm.x * sign;
    const palmarFactor = THREE.MathUtils.clamp((0.3 - dorsalDot) / 1.15, 0, 1);

    // Dorsal-to-palmar natural human skin gradient
    tmp.copy(dorsalSkin).lerp(palmSkin, palmarFactor * 0.78);

    // Subtle warm rose vascular blush on fingertips & knuckles
    const tipBlush = THREE.MathUtils.clamp((tipWeight + distalWeight * 0.5) * 0.36, 0, 0.3);
    const knuckleBlush = dorsalDot > 0.25 ? knuckleWeight * 0.16 : 0;
    tmp.lerp(blushTint, tipBlush + knuckleBlush);

    // Warm crevice occlusion between fingers & around palm center cup
    const sideFacing = 1 - Math.abs(dorsalDot);
    const inWebZone = vPos.y > -0.058 && vPos.y < -0.012;
    if (inWebZone && sideFacing > 0.5 && thumbWeight < 0.3) {
      tmp.lerp(creaseAO, (sideFacing - 0.5) * 0.62);
    }
    // Subtle palmar hollow shading for real 3D hand depth
    if (palmarFactor > 0.65 && vPos.y > -0.025 && vPos.y < 0.03) {
      tmp.lerp(creaseAO, 0.14);
    }

    // Subtle knuckle crease darkening near PIP & DIP joints
    const distToJoint = vPos.distanceTo(dom.pos);
    if ((dom.isInter || dom.isDistal) && distToJoint < 0.01 && dorsalDot > 0.15) {
      tmp.lerp(creaseAO, (1 - distToJoint / 0.01) * 0.2);
    }

    // Soft natural wrist edge fade
    if (wristWeight > 0.35 && vPos.y > 0.046) {
      const fade = THREE.MathUtils.clamp((vPos.y - 0.046) / 0.034, 0, 0.45);
      tmp.lerp(wristShade, fade);
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

// ============================================================================
// ANATOMICAL 25-BONE FORWARD KINEMATICS POSING ENGINE
// ============================================================================
function getHomeGripPose(side: 'L' | 'R'): FullHandPose {
  const sign = side === 'R' ? 1 : -1;
  return {
    thumb: {
      flex: [-0.94, -0.56, -0.3, 0],
      splayY: [0.1, 0, 0, 0],
      rollZ: [side === 'R' ? 0.18 : 0.1, 0, 0, 0],
    },
    index: {
      flex: [0, -0.06, -0.74, -0.44],
      splayY: [0, sign * 0.06, 0, 0],
    },
    middle: {
      flex: [0, -0.09, -0.8, -0.46],
      splayY: [0, 0, 0, 0],
    },
    ring: {
      flex: [0, -0.07, -0.72, -0.42],
      splayY: [0, sign * -0.04, 0, 0],
    },
    pinky: {
      flex: [0, -0.22, -0.68, -0.36],
      splayY: [0, sign * -0.08, 0, 0],
    },
  };
}

function lerpPose(a: FingerAngles, b: FingerAngles, t: number): FingerAngles {
  const flex = a.flex.map((v, i) => v + ((b.flex[i] ?? v) - v) * t);
  const splayY = a.splayY.map((v, i) => v + ((b.splayY[i] ?? v) - v) * t);
  const rollZ =
    a.rollZ || b.rollZ
      ? [0, 1, 2, 3].map((i) => (a.rollZ?.[i] ?? 0) + ((b.rollZ?.[i] ?? 0) - (a.rollZ?.[i] ?? 0)) * t)
      : undefined;
  return { flex, splayY, rollZ };
}

function getActiveFingerKeyframes(
  step: MoveExecutionStep,
  side: 'L' | 'R',
  finger: PhysicalFinger,
  home: FingerAngles
): { from: FingerAngles; to: FingerAngles } {
  const sign = side === 'R' ? 1 : -1;
  const b = step.base;
  const amt = step.amount;

  if (b === 'U' || b === 'u') {
    if (amt === 1 && side === 'L' && finger === 'index') {
      return {
        from: { flex: [0, -0.28, -0.38, -0.24], splayY: [0, sign * 0.24, 0, 0] },
        to: { flex: [0, 0.14, -0.58, -0.36], splayY: [0, sign * -0.04, 0, 0] },
      };
    }
    if (amt === 3 && side === 'R' && finger === 'index') {
      return {
        from: { flex: [0, -0.28, -0.38, -0.24], splayY: [0, sign * 0.24, 0, 0] },
        to: { flex: [0, 0.14, -0.58, -0.36], splayY: [0, sign * -0.04, 0, 0] },
      };
    }
    if (amt === 1 && step.motion === 'pull' && side === 'R' && finger === 'index') {
      return {
        from: { flex: [0, -0.32, -0.55, -0.38], splayY: [0, sign * 0.22, 0, 0] },
        to: { flex: [0, -0.52, -0.92, -0.58], splayY: [0, sign * -0.06, 0, 0] },
      };
    }
    if (finger === 'middle') {
      return {
        from: { flex: [0, 0.12, -0.5, -0.3], splayY: [0, sign * 0.18, 0, 0] },
        to: { flex: [0, -0.24, -1.04, -0.6], splayY: [0, sign * 0.06, 0, 0] },
      };
    }
    return {
      from: { flex: [0, 0.08, -0.52, -0.28], splayY: [0, sign * 0.12, 0, 0] },
      to: { flex: [0, -0.3, -1.08, -0.62], splayY: [0, sign * -0.05, 0, 0] },
    };
  }

  if (b === 'F' || b === 'f') {
    if (finger === 'thumb') {
      return {
        from: { flex: [-1.18, -0.55, -0.22, 0], splayY: [0.22, 0, 0, 0], rollZ: [0.22, 0, 0, 0] },
        to: { flex: [-0.58, -0.32, -0.18, 0], splayY: [-0.05, 0, 0, 0], rollZ: [0.12, 0, 0, 0] },
      };
    }
    return {
      from: { flex: [0, -0.38, -0.32, -0.22], splayY: [0, sign * 0.28, 0, 0] },
      to: { flex: [0, -0.78, -0.82, -0.48], splayY: [0, sign * -0.12, 0, 0] },
    };
  }

  if (b === 'D' || b === 'd') {
    return {
      from: { flex: [0, 0.12, -0.46, -0.26], splayY: [0, sign * -0.08, 0, 0] },
      to: { flex: [0, -0.3, -1.04, -0.6], splayY: [0, sign * 0.08, 0, 0] },
    };
  }

  if (b === 'M') {
    return {
      from: { flex: [0, -0.04, -0.88, -0.48], splayY: [0, sign * -0.14, 0, 0] },
      to: { flex: [0, 0.24, -0.52, -0.28], splayY: [0, sign * 0.18, 0, 0] },
    };
  }

  if (b === 'S' || b === 'B' || b === 'b') {
    return {
      from: { flex: [0, 0.08, -0.46, -0.26], splayY: [0, sign * 0.22, 0, 0] },
      to: { flex: [0, -0.42, -0.96, -0.55], splayY: [0, sign * -0.12, 0, 0] },
    };
  }

  return { from: home, to: home };
}

const tmpLocalOff = new THREE.Vector3();
const tmpLocalQ = new THREE.Quaternion();
const tmpInvQ = new THREE.Quaternion();
const tmpAxisQ = new THREE.Quaternion();
const tmpDorsal = new THREE.Vector3();
const tmpDistal = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpNailMat = new THREE.Matrix4();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/**
 * Walks all 5 anatomical chains on the 25-bone WebXR skeleton AND seats all 5 glossy 3D
 * fingernails directly on the dorsal surface of every distal phalanx!
 */
function applyHandFKPose(hand: SkinnedHandInstance, pose: FullHandPose): void {
  const wristData = hand.bonesByName.get('wrist');
  if (!wristData) return;

  wristData.bone.position.copy(wristData.restPos);
  wristData.bone.quaternion.copy(wristData.restQuat);

  for (const fk of FINGER_KEYS) {
    const chain = CHAINS[fk];
    const angles = pose[fk];

    let parentPos = wristData.restPos;
    let parentQuat = wristData.restQuat;
    let parentRestPos = wristData.restPos;
    let parentRestQuat = wristData.restQuat;

    for (let i = 1; i < chain.length; i++) {
      const childData = hand.bonesByName.get(chain[i]);
      if (!childData) break;

      tmpInvQ.copy(parentRestQuat).invert();
      tmpLocalOff.copy(childData.restPos).sub(parentRestPos).applyQuaternion(tmpInvQ);
      tmpLocalQ.copy(tmpInvQ).multiply(childData.restQuat);

      const curPos = childData.bone.position;
      const curQuat = childData.bone.quaternion;

      curPos.copy(tmpLocalOff).applyQuaternion(parentQuat).add(parentPos);
      curQuat.copy(parentQuat).multiply(tmpLocalQ);

      const fx = angles.flex[i - 1] ?? 0;
      const sy = angles.splayY[i - 1] ?? 0;
      const rz = angles.rollZ?.[i - 1] ?? 0;

      if (fx !== 0) {
        tmpAxisQ.setFromAxisAngle(X_AXIS, fx);
        curQuat.multiply(tmpAxisQ);
      }
      if (sy !== 0) {
        tmpAxisQ.setFromAxisAngle(Y_AXIS, sy);
        curQuat.multiply(tmpAxisQ);
      }
      if (rz !== 0) {
        tmpAxisQ.setFromAxisAngle(Z_AXIS, rz);
        curQuat.multiply(tmpAxisQ);
      }

      parentPos = curPos;
      parentQuat = curQuat;
      parentRestPos = childData.restPos;
      parentRestQuat = childData.restQuat;
    }

    // Seat realistic glossy 3D fingernail flush on dorsal face of distal phalanx!
    const tipData = hand.bonesByName.get(chain[chain.length - 1]);
    const distData = hand.bonesByName.get(chain[chain.length - 2]);
    const nailMesh = hand.nails[fk];
    if (tipData && distData && nailMesh) {
      const spec = NAIL_SPECS_M[fk];
      // Local +Y = dorsal (outward from nail), local -Z = distal (toward fingertip)
      tmpDorsal.set(0, 1, 0).applyQuaternion(distData.bone.quaternion).normalize();
      tmpDistal.copy(tipData.bone.position).sub(distData.bone.position);
      if (tmpDistal.lengthSq() > 1e-8) {
        tmpDistal.normalize();
      } else {
        tmpDistal.set(0, 0, -1).applyQuaternion(distData.bone.quaternion).normalize();
      }
      // Make dorsal orthogonal to distal axis
      tmpDorsal.addScaledVector(tmpDistal, -tmpDorsal.dot(tmpDistal)).normalize();
      tmpRight.crossVectors(tmpDistal, tmpDorsal).normalize();
      tmpNailMat.makeBasis(tmpRight, tmpDistal, tmpDorsal);

      nailMesh.position
        .copy(tipData.bone.position)
        .addScaledVector(tmpDistal, -spec.tipBack)
        .addScaledVector(tmpDorsal, spec.dorsalLift);
      nailMesh.quaternion.setFromRotationMatrix(tmpNailMat);
      nailMesh.scale.set(spec.width, spec.length, spec.thick);
    }
  }
}

function updateMountTransform(hand: SkinnedHandInstance, dim: HandDimensionsMm): void {
  const sign = hand.side === 'R' ? 1 : -1;
  const sL = dim.lengthMm / GLB_NATIVE_LENGTH_MM;
  const sW = dim.widthMm / GLB_NATIVE_WIDTH_MM;
  const sT = (sL + sW) * 0.5;

  // Exact real-world millimeter scale against the 55.5 mm MoYu WeiLong WRM V11!
  hand.mountGroup.scale.set(
    sT * METER_TO_THREE,
    sL * METER_TO_THREE,
    sW * METER_TO_THREE
  );

  // Calibrated ergonomic speedcubing Home Grip mount:
  // Keeps Front & Top stickers wide open while palms & fingers wrap naturally around the 55.5mm WRM V11!
  const mountQ = new THREE.Quaternion()
    .setFromAxisAngle(Y_AXIS, -sign * 0.16)
    .multiply(new THREE.Quaternion().setFromAxisAngle(X_AXIS, Math.PI / 2 + 0.06));
  hand.mountGroup.quaternion.copy(mountQ);

  const offsetXmm = sign * (15.5 + (sT - 1.0) * 14);
  const offsetYmm = 2.0 + (sW - 1.0) * 5;
  const offsetZmm = 67.0 + (sL - 1.0) * 56;
  hand.mountGroup.position.set(
    offsetXmm * MM_TO_THREE,
    offsetYmm * MM_TO_THREE,
    offsetZmm * MM_TO_THREE
  );
}

function gripToWristAngleX(grip: WristGrip): number {
  if (grip === 'thumb-top') return -0.54;
  if (grip === 'thumb-bottom') return 0.54;
  return 0;
}

function positionArrowCylinder(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const dir = b.clone().sub(a);
  const len = Math.max(0.05, dir.length());
  mesh.position.copy(mid);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(UP_AXIS, dir.normalize());
}

function buildSkinnedHandFromGLTF(
  gltfScene: THREE.Group,
  side: 'L' | 'R'
): SkinnedHandInstance | null {
  let skinnedMesh: THREE.SkinnedMesh | null = null;
  gltfScene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh && !skinnedMesh) {
      skinnedMesh = obj as THREE.SkinnedMesh;
    }
  });
  if (!skinnedMesh) return null;

  const mesh = skinnedMesh as THREE.SkinnedMesh;
  mesh.frustumCulled = false;

  paintAnatomicalVertexColors(mesh, side);
  const { bumpMap, roughnessMap, nailMap } = getSharedTextures();

  // Photorealistic matte-organic PBR human skin (calibrated for ACESFilmic + RoomEnvironment)
  const skinMaterial = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    color: new THREE.Color(0xffffff),
    emissive: new THREE.Color(0x220802),
    emissiveIntensity: 0.1,
    roughness: 0.72,
    metalness: 0.0,
    bumpMap,
    bumpScale: 0.032,
    roughnessMap,
    sheen: 0.3,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xf4c2a2),
    clearcoat: 0.05,
    clearcoatRoughness: 0.55,
    envMapIntensity: 0.34,
  });

  // Realistic glossy curved human fingernails with rosy bed, lunula & crisp natural tip!
  const nailMaterial = new THREE.MeshPhysicalMaterial({
    map: nailMap,
    color: new THREE.Color(0xffffff),
    roughness: 0.24,
    metalness: 0.0,
    clearcoat: 0.85,
    clearcoatRoughness: 0.1,
    envMapIntensity: 0.65,
  });

  if (Array.isArray(mesh.material)) {
    mesh.material.forEach((m) => m.dispose());
  } else {
    mesh.material.dispose();
  }
  mesh.material = skinMaterial;

  const bonesByName = new Map<string, BoneBindData>();
  for (const bone of mesh.skeleton.bones) {
    bonesByName.set(bone.name, {
      bone,
      restPos: bone.position.clone(),
      restQuat: bone.quaternion.clone(),
    });
  }

  const pivotGroup = new THREE.Group();
  const mountGroup = new THREE.Group();
  mountGroup.add(gltfScene);
  pivotGroup.add(mountGroup);

  // Attach 5 curved anatomical 3D fingernail plates inside mountGroup (native meter space)
  const nailGeo = new THREE.SphereGeometry(1, 16, 12);
  const nails = {} as Record<PhysicalFinger, THREE.Mesh>;
  for (const fk of FINGER_KEYS) {
    const nail = new THREE.Mesh(nailGeo, nailMaterial);
    mountGroup.add(nail);
    nails[fk] = nail;
  }

  // Minimal glowing fingertip ring shown ONLY on the active moving finger
  const activeRingMat = new THREE.MeshStandardMaterial({
    color: side === 'R' ? 0x22d3ee : 0xd946ef,
    emissive: side === 'R' ? 0x22d3ee : 0xd946ef,
    emissiveIntensity: 1.0,
    roughness: 0.18,
  });
  const ringGeo = new THREE.TorusGeometry(0.4, 0.048, 10, 24);
  const activeRing = new THREE.Mesh(ringGeo, activeRingMat);
  activeRing.visible = false;
  pivotGroup.add(activeRing);

  return {
    side,
    pivotGroup,
    mountGroup,
    skinnedMesh: mesh,
    skinMaterial,
    nailMaterial,
    nails,
    bonesByName,
    activeRing,
    activeRingMat,
  };
}

/**
 * Creates the async-loading 25-bone Photorealistic Human Hands System (MIT WebXR anatomical GLBs).
 */
export function createRealisticHandsSystem(onReady?: () => void): RealisticHandsSystem {
  const root = new THREE.Group();

  const trailGeo = new THREE.CylinderGeometry(0.032, 0.032, 1, 10);
  const trailMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });
  const trailMesh = new THREE.Mesh(trailGeo, trailMat);
  trailMesh.visible = false;
  root.add(trailMesh);

  const arrowGroup = new THREE.Group();
  const arrowMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.9,
    roughness: 0.18,
  });
  const shaftGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.62, 12);
  const headGeo = new THREE.ConeGeometry(0.15, 0.32, 14);
  const shaft = new THREE.Mesh(shaftGeo, arrowMat);
  const head = new THREE.Mesh(headGeo, arrowMat);
  head.position.y = 0.46;
  arrowGroup.add(shaft, head);
  arrowGroup.visible = false;
  root.add(arrowGroup);

  let disposed = false;

  const system: RealisticHandsSystem = {
    root,
    left: null,
    right: null,
    ready: false,
    arrowGroup,
    arrowMat,
    trailMesh,
    trailMat,
    dispose: () => {
      disposed = true;
      trailGeo.dispose();
      trailMat.dispose();
      shaftGeo.dispose();
      headGeo.dispose();
      arrowMat.dispose();
      for (const h of [system.left, system.right]) {
        if (!h) continue;
        h.skinnedMesh.geometry.dispose();
        h.skinMaterial.dispose();
        h.nailMaterial.dispose();
        h.nails.thumb.geometry.dispose();
        h.activeRing.geometry.dispose();
        h.activeRingMat.dispose();
      }
    },
  };

  const loader = new GLTFLoader();
  Promise.all([
    loader.loadAsync('/models/hand-left.glb'),
    loader.loadAsync('/models/hand-right.glb'),
  ])
    .then(([leftGltf, rightGltf]) => {
      if (disposed) {
        leftGltf.scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        rightGltf.scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        return;
      }
      const leftHand = buildSkinnedHandFromGLTF(leftGltf.scene, 'L');
      const rightHand = buildSkinnedHandFromGLTF(rightGltf.scene, 'R');
      if (leftHand) {
        system.left = leftHand;
        root.add(leftHand.pivotGroup);
      }
      if (rightHand) {
        system.right = rightHand;
        root.add(rightHand.pivotGroup);
      }
      system.ready = true;
      onReady?.();
    })
    .catch((err) => {
      console.error('Failed to load anatomical 3D hand GLBs:', err);
    });

  return system;
}

/**
 * Updates both 25-bone rigged realistic human hands for current `handDimensions`,
 * `handsOpacity`, active `step`, and turn progress `t ∈ [0..1]`.
 */
export function updateRealisticHandsFrame(
  system: RealisticHandsSystem,
  step: MoveExecutionStep | null,
  dim: HandDimensionsMm,
  handsOpacity: number,
  t: number
): void {
  if (!system.ready) return;

  const clamped = Math.max(0, Math.min(1, t));
  const ease = 1 - Math.pow(1 - clamped, 3);

  const lStartX = step ? gripToWristAngleX(step.leftGripBefore) : 0;
  const lEndX = step ? gripToWristAngleX(step.leftGripAfter) : 0;
  const rStartX = step ? gripToWristAngleX(step.rightGripBefore) : 0;
  const rEndX = step ? gripToWristAngleX(step.rightGripAfter) : 0;

  let arrowPlaced = false;
  const tipPosStart = new THREE.Vector3();
  const tipPosEnd = new THREE.Vector3();
  const tipPosCur = new THREE.Vector3();

  for (const hand of [system.left, system.right]) {
    if (!hand) continue;
    const side = hand.side;
    const isL = side === 'L';

    updateMountTransform(hand, dim);

    const startX = isL ? lStartX : rStartX;
    const endX = isL ? lEndX : rEndX;
    hand.pivotGroup.rotation.set(startX + (endX - startX) * ease, 0, 0);

    const isTranslucent = handsOpacity < 0.99;
    if (hand.skinMaterial.transparent !== isTranslucent) {
      hand.skinMaterial.transparent = isTranslucent;
      hand.skinMaterial.needsUpdate = true;
      hand.nailMaterial.transparent = isTranslucent;
      hand.nailMaterial.needsUpdate = true;
    }
    hand.skinMaterial.opacity = handsOpacity;
    hand.nailMaterial.opacity = Math.min(1, handsOpacity + 0.12);

    const sideSpecs = step ? step.activeFingers.filter((a) => a.hand === side) : [];
    const wristActive = sideSpecs.some((a) => a.finger === 'wrist');
    const activeHex = step?.isRegrip ? 0xfbbf24 : side === 'R' ? 0x22d3ee : 0xd946ef;

    const homePose = getHomeGripPose(side);
    const curPose: FullHandPose = {
      thumb: homePose.thumb,
      index: homePose.index,
      middle: homePose.middle,
      ring: homePose.ring,
      pinky: homePose.pinky,
    };

    let highlightedTipBoneName: string | null = null;
    let highlightedFinger: PhysicalFinger | null = null;

    for (const fk of FINGER_KEYS) {
      const spec = sideSpecs.find((a) => a.finger === fk);
      if (!spec || !step) continue;

      let localT = ease;
      let isCurrentlyFlicking = true;
      if (spec.order === 1) {
        localT = Math.min(1, clamped / 0.52);
        isCurrentlyFlicking = clamped <= 0.62;
      } else if (spec.order === 2) {
        localT = Math.max(0, Math.min(1, (clamped - 0.45) / 0.55));
        isCurrentlyFlicking = clamped >= 0.42;
      }

      const kf = getActiveFingerKeyframes(step, side, fk, homePose[fk]);
      curPose[fk] = lerpPose(kf.from, kf.to, localT);

      if (isCurrentlyFlicking && !highlightedTipBoneName) {
        const chain = CHAINS[fk];
        highlightedTipBoneName = chain[chain.length - 1];
        highlightedFinger = fk;
      }
    }

    applyHandFKPose(hand, curPose);
    hand.pivotGroup.updateMatrixWorld(true);

    if (highlightedTipBoneName && highlightedFinger && step) {
      const tipBone = hand.bonesByName.get(highlightedTipBoneName)?.bone;
      if (tipBone) {
        tipPosCur.copy(tipBone.position).applyMatrix4(hand.mountGroup.matrix);
        hand.activeRing.position.copy(tipPosCur);
        hand.activeRing.scale.setScalar(Math.max(0.75, Math.min(1.2, dim.widthMm / 83)));
        hand.activeRing.rotation.set(Math.PI / 2, 0, 0);
        hand.activeRingMat.color.setHex(activeHex);
        hand.activeRingMat.emissive.setHex(activeHex);
        hand.activeRing.visible = true;

        if (!arrowPlaced) {
          const kf = getActiveFingerKeyframes(step, side, highlightedFinger, homePose[highlightedFinger]);
          const startPose = { ...curPose, [highlightedFinger]: kf.from };
          const endPose = { ...curPose, [highlightedFinger]: kf.to };

          applyHandFKPose(hand, startPose);
          tipPosStart
            .copy(tipBone.position)
            .applyMatrix4(hand.mountGroup.matrix)
            .applyEuler(hand.pivotGroup.rotation);
          applyHandFKPose(hand, endPose);
          tipPosEnd
            .copy(tipBone.position)
            .applyMatrix4(hand.mountGroup.matrix)
            .applyEuler(hand.pivotGroup.rotation);
          applyHandFKPose(hand, curPose);

          const dir = tipPosEnd.clone().sub(tipPosStart);
          if (dir.lengthSq() > 0.05) {
            const pFrom = tipPosStart.clone().multiplyScalar(1.08);
            const pTo = tipPosEnd.clone().multiplyScalar(1.08);
            positionArrowCylinder(system.trailMesh, pFrom, pTo);
            system.trailMat.color.setHex(activeHex);
            system.trailMat.emissive.setHex(activeHex);
            system.trailMesh.visible = true;

            const arrowPos = pFrom.clone().lerp(pTo, 0.56);
            arrowPos.y += 0.34;
            system.arrowGroup.position.copy(arrowPos);
            system.arrowGroup.quaternion.setFromUnitVectors(UP_AXIS, dir.normalize());
            system.arrowMat.color.setHex(activeHex);
            system.arrowMat.emissive.setHex(activeHex);
            system.arrowGroup.visible = true;
            arrowPlaced = true;
          }
        }
      }
    } else {
      hand.activeRing.visible = false;
    }

    if (wristActive && step && !arrowPlaced) {
      const sign = side === 'R' ? 1 : -1;
      const goingUp = step.motion === 'wrist-up';
      const dir = new THREE.Vector3(0, goingUp ? 1 : -1, 0);
      system.arrowGroup.position.set(sign * 3.0, 1.15, 0.65);
      system.arrowGroup.quaternion.setFromUnitVectors(UP_AXIS, dir);
      system.arrowMat.color.setHex(activeHex);
      system.arrowMat.emissive.setHex(activeHex);
      system.arrowGroup.visible = true;
      system.trailMesh.visible = false;
      arrowPlaced = true;
    }
  }

  if (!arrowPlaced) {
    system.arrowGroup.visible = false;
    system.trailMesh.visible = false;
  }
}
