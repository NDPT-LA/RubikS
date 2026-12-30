import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { FingerId, MoveExecutionStep, WristGrip } from '../data/fingertricks';
import { MM_TO_THREE, WRM_V11_SIZE_MM } from '../data/handModel';
import type { HandDimensionsMm } from '../data/handModel';

export type PhysicalFinger = Exclude<FingerId, 'wrist'>;

// Native WebXR generic-hand.glb dimensions (measured directly from vertices/joints in meters)
const GLB_NATIVE_LENGTH_MM = 177.5;
const GLB_NATIVE_WIDTH_MM = 80.0;
const CUBE_HALF_MM = WRM_V11_SIZE_MM / 2; // 27.75 mm
const METER_TO_THREE = MM_TO_THREE * 1000; // 54.054054 units per meter
const UP_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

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

/** Real anatomical fingernail dimensions in native GLB meters */
const NAIL_SPECS_M: Record<
  PhysicalFinger,
  { width: number; length: number; thick: number; dorsalLift: number; tipBack: number }
> = {
  thumb:  { width: 0.0068, length: 0.0068, thick: 0.0014, dorsalLift: 0.0074, tipBack: 0.0072 },
  index:  { width: 0.0052, length: 0.0062, thick: 0.0012, dorsalLift: 0.0054, tipBack: 0.0062 },
  middle: { width: 0.0055, length: 0.0066, thick: 0.0012, dorsalLift: 0.0057, tipBack: 0.0066 },
  ring:   { width: 0.0050, length: 0.0060, thick: 0.0011, dorsalLift: 0.0052, tipBack: 0.0060 },
  pinky:  { width: 0.0041, length: 0.0048, thick: 0.0010, dorsalLift: 0.0045, tipBack: 0.0052 },
};

type Vec3 = [number, number, number];
type Quat4 = [number, number, number, number];

interface RawBoneBind {
  name: string;
  pos: Vec3; // meters in armature space
  quat: Quat4;
}

interface MountSpec {
  quat: Quat4;
  transMm: Vec3;
  scale: Vec3; // [sT, sL, sW]
  sL: number;
  sW: number;
}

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
  rawByName: Map<string, RawBoneBind>;
  /** Cached exact Home Grip IK joint variables keyed by `lengthMm:widthMm` */
  homeCacheKey: string;
  homeVars: Record<PhysicalFinger, number[]>;
  /** Last frame solved joint variables for silky-smooth warm-started 60fps IK */
  lastVars: Record<PhysicalFinger, number[]>;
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
// FAST ALLOCATION-LIGHT QUATERNION & VECTOR MATH FOR REAL-TIME 60FPS IK
// ============================================================================
function qMul(a: Quat4, b: Quat4): Quat4 {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

function qInv(q: Quat4): Quat4 {
  return [-q[0], -q[1], -q[2], q[3]];
}

function qRot(q: Quat4, v: Vec3): Vec3 {
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const x = v[0], y = v[1], z = v[2];
  const ix = qw * x + qy * z - qz * y;
  const iy = qw * y + qz * x - qx * z;
  const iz = qw * z + qx * y - qy * x;
  const iw = -qx * x - qy * y - qz * z;
  return [
    ix * qw - iw * qx - iy * qz + iz * qy,
    iy * qw - iw * qy - iz * qx + ix * qz,
    iz * qw - iw * qz - ix * qy + iy * qx,
  ];
}

function qAxis(axis: Vec3, rad: number): Quat4 {
  const h = rad * 0.5;
  const s = Math.sin(h);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function rotPointAroundAxis(p: Vec3, axis: 'x' | 'y' | 'z', rad: number): Vec3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const [x, y, z] = p;
  if (axis === 'x') return [x, y * c - z * s, y * s + z * c];
  if (axis === 'y') return [x * c + z * s, y, -x * s + z * c];
  return [x * c - y * s, x * s + y * c, z];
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

  const nailCanvas = document.createElement('canvas');
  nailCanvas.width = 128;
  nailCanvas.height = 128;
  const nCtx = nailCanvas.getContext('2d')!;
  const grad = nCtx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, '#efe1d6');
  grad.addColorStop(0.18, '#e8cbc0');
  grad.addColorStop(0.32, '#d99e8e');
  grad.addColorStop(0.74, '#deaa9b');
  grad.addColorStop(0.86, '#edd7cb');
  grad.addColorStop(1.0, '#d6a48e');
  nCtx.fillStyle = grad;
  nCtx.fillRect(0, 0, 128, 128);

  nCtx.fillStyle = 'rgba(248, 236, 228, 0.55)';
  nCtx.beginPath();
  nCtx.ellipse(64, 114, 38, 18, 0, Math.PI, Math.PI * 2);
  nCtx.fill();

  const nailMap = new THREE.CanvasTexture(nailCanvas);
  nailMap.colorSpace = THREE.SRGBColorSpace;

  sharedTextures = { bumpMap, roughnessMap, nailMap };
  return sharedTextures;
}

function paintAnatomicalVertexColors(mesh: THREE.SkinnedMesh, side: 'L' | 'R'): void {
  const geo = mesh.geometry;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const skinIdx = geo.getAttribute('skinIndex') as THREE.BufferAttribute;
  const skinWgt = geo.getAttribute('skinWeight') as THREE.BufferAttribute;
  const bones = mesh.skeleton.bones;

  const sign = side === 'R' ? 1 : -1;
  const colors = new Float32Array(pos.count * 3);

  const dorsalSkin = new THREE.Color(0xc58863);
  const palmSkin = new THREE.Color(0xdca88a);
  const blushTint = new THREE.Color(0xb65d4b);
  const creaseAO = new THREE.Color(0x7c4a35);
  const wristShade = new THREE.Color(0xa66f50);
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

    tmp.copy(dorsalSkin).lerp(palmSkin, palmarFactor * 0.78);

    const tipBlush = THREE.MathUtils.clamp((tipWeight + distalWeight * 0.5) * 0.36, 0, 0.3);
    const knuckleBlush = dorsalDot > 0.25 ? knuckleWeight * 0.16 : 0;
    tmp.lerp(blushTint, tipBlush + knuckleBlush);

    const sideFacing = 1 - Math.abs(dorsalDot);
    if (vPos.y > -0.058 && vPos.y < -0.012 && sideFacing > 0.5 && thumbWeight < 0.3) {
      tmp.lerp(creaseAO, (sideFacing - 0.5) * 0.62);
    }
    if (palmarFactor > 0.65 && vPos.y > -0.025 && vPos.y < 0.03) {
      tmp.lerp(creaseAO, 0.14);
    }
    const distToJoint = vPos.distanceTo(dom.pos);
    if ((dom.isInter || dom.isDistal) && distToJoint < 0.01 && dorsalDot > 0.15) {
      tmp.lerp(creaseAO, (1 - distToJoint / 0.01) * 0.2);
    }
    if (wristWeight > 0.35 && vPos.y > 0.046) {
      tmp.lerp(wristShade, THREE.MathUtils.clamp((vPos.y - 0.046) / 0.034, 0, 0.45));
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

// ============================================================================
// BIOMECHANICAL SPEEDCUBING MOUNT & CONSTRAINED 25-BONE ANATOMICAL IK
// ============================================================================

/**
 * Computes authentic speedcubing hand mount transform in millimeter space around 55.5 mm WRM V11:
 * - Outward V-angled forearms (`yaw = +sign * 20°`) so Front face stays wide open (never burger-pinched!)
 * - Natural ~22° forearm pronation (`roll = +sign * 22°`) so dorsal knuckles face up-outward naturally
 * - Gentle wrist drop (`pitch = 90° + 9°`) with real 1:1 millimeter scaling for ANY hand size (135..235mm)!
 */
function computeBiomechanicalMount(side: 'L' | 'R', dim: HandDimensionsMm, regripLiftMm = 0): MountSpec {
  const sign = side === 'R' ? 1 : -1;
  const sL = dim.lengthMm / GLB_NATIVE_LENGTH_MM;
  const sW = dim.widthMm / GLB_NATIVE_WIDTH_MM;
  const sT = (sL + sW) * 0.5;

  const yaw = sign * 0.36;
  const roll = sign * 0.38;
  const pitch = Math.PI / 2 + 0.16;
  const quat = qMul(
    qAxis([0, 1, 0], yaw),
    qMul(qAxis([0, 0, 1], roll), qAxis([1, 0, 0], pitch))
  );

  // Calibrated millimeter offset so palms frame the 55.5mm cube with natural cupped clearance
  // and symmetric wide-open Front thumb spacing across XS (155mm), M (183mm), and XL (212mm)!
  const transMm: Vec3 = [
    sign * (52 + (sT - 1) * 18 + (sL - 1) * 16 + regripLiftMm),
    -14 + (sW - 1) * 2,
    48 + (sL - 1) * 44,
  ];

  return { quat, transMm, scale: [sT, sL, sW], sL, sW };
}

/** Exact Home Grip resting contact coordinates (in mm) on the 55.5 mm MoYu WeiLong WRM V11 */
function getHomeTargetsMm(side: 'L' | 'R', sW: number): Record<PhysicalFinger, Vec3> {
  const sign = side === 'R' ? 1 : -1;
  const rThumb = 7.2 * sW;
  const rFinger = 5.4 * sW;
  return {
    thumb:  [sign * 19.0, -3.5, CUBE_HALF_MM + rThumb],
    index:  [sign * 20.0, 20.0, -(CUBE_HALF_MM + rFinger)],
    middle: [sign * 19.0,  1.5, -(CUBE_HALF_MM + rFinger)],
    ring:   [sign * 19.5, -18.0, -(CUBE_HALF_MM + rFinger)],
    pinky:  [sign * 23.5, -28.0, -16.0],
  };
}

/** Evaluates a finger's 5 or 6 joint coordinates in cube-millimeter space given joint variables */
function evalFingerChainMm(
  rawByName: Map<string, RawBoneBind>,
  mount: MountSpec,
  fk: PhysicalFinger,
  vars: number[]
): Vec3[] {
  const chain = CHAINS[fk];
  const root = rawByName.get(chain[0])!;
  let pPos: Vec3 = [root.pos[0], root.pos[1], root.pos[2]];
  let pQuat: Quat4 = [root.quat[0], root.quat[1], root.quat[2], root.quat[3]];

  const toMm = (localM: Vec3): Vec3 => {
    const scaled: Vec3 = [
      localM[0] * 1000 * mount.scale[0],
      localM[1] * 1000 * mount.scale[1],
      localM[2] * 1000 * mount.scale[2],
    ];
    const r = qRot(mount.quat, scaled);
    return [r[0] + mount.transMm[0], r[1] + mount.transMm[1], r[2] + mount.transMm[2]];
  };

  const pts: Vec3[] = [toMm(pPos)];

  for (let i = 1; i < chain.length; i++) {
    const pRest = rawByName.get(chain[i - 1])!;
    const cRest = rawByName.get(chain[i])!;
    const diff: Vec3 = [
      cRest.pos[0] - pRest.pos[0],
      cRest.pos[1] - pRest.pos[1],
      cRest.pos[2] - pRest.pos[2],
    ];
    const invPR = qInv(pRest.quat);
    const localOff = qRot(invPR, diff);
    const localQ = qMul(invPR, cRest.quat);

    const rotOff = qRot(pQuat, localOff);
    const curPos: Vec3 = [pPos[0] + rotOff[0], pPos[1] + rotOff[1], pPos[2] + rotOff[2]];
    let curQuat = qMul(pQuat, localQ);

    if (fk === 'thumb') {
      if (i === 1) {
        if (vars[0]) curQuat = qMul(curQuat, qAxis([1, 0, 0], vars[0]));
        if (vars[1]) curQuat = qMul(curQuat, qAxis([0, 1, 0], vars[1]));
        if (vars[2]) curQuat = qMul(curQuat, qAxis([0, 0, 1], vars[2]));
      } else if (i === 2 && vars[3]) {
        curQuat = qMul(curQuat, qAxis([1, 0, 0], vars[3]));
      } else if (i === 3 && vars[4]) {
        curQuat = qMul(curQuat, qAxis([1, 0, 0], vars[4]));
      }
    } else {
      if (i === 2) {
        if (vars[0]) curQuat = qMul(curQuat, qAxis([1, 0, 0], vars[0]));
        if (vars[1]) curQuat = qMul(curQuat, qAxis([0, 1, 0], vars[1]));
      } else if (i === 3 && vars[2]) {
        curQuat = qMul(curQuat, qAxis([1, 0, 0], vars[2]));
      } else if (i === 4 && vars[3]) {
        curQuat = qMul(curQuat, qAxis([1, 0, 0], vars[3]));
      }
    }

    pPos = curPos;
    pQuat = curQuat;
    pts.push(toMm(curPos));
  }

  return pts;
}

const THUMB_LIMITS: Array<[number, number]> = [
  [-1.25, 0.65],
  [-1.25, 1.25],
  [-0.75, 0.75],
  [-0.95, 0.45],
  [-0.95, 0.35],
];

const FINGER_LIMITS: Array<[number, number]> = [
  [-0.78, 0.48],
  [-0.38, 0.38],
  [-1.38, -0.04],
  [-1.02, 0.0],
];

/**
 * Constrained Anatomical Coordinate-Descent IK solver:
 * Places the real sculpted fingertip cleanly onto `targetMm` on the 55.5mm WRM V11 surface
 * while strictly respecting human joint limits & preventing ANY bone from clipping into the cube!
 */
function solveFingerIK(
  rawByName: Map<string, RawBoneBind>,
  mount: MountSpec,
  fk: PhysicalFinger,
  targetMm: Vec3,
  warmStart?: number[],
  fastMode = false
): number[] {
  const limits = fk === 'thumb' ? THUMB_LIMITS : FINGER_LIMITS;
  const limCube = CUBE_HALF_MM + (fk === 'thumb' ? 4.4 * mount.sW : 5.0 * mount.sW);
  const keepFront = fk === 'thumb' && targetMm[2] > 20;

  const cost = (v: number[]): number => {
    const pts = evalFingerChainMm(rawByName, mount, fk, v);
    const tip = pts[pts.length - 1];
    let e = Math.hypot(tip[0] - targetMm[0], tip[1] - targetMm[1], tip[2] - targetMm[2]);

    // Hard collision avoidance against the 55.5 mm WRM V11 solid cube box
    for (let j = 2; j < pts.length; j++) {
      const p = pts[j];
      const px = limCube - Math.abs(p[0]);
      const py = limCube - Math.abs(p[1]);
      const pz = limCube - Math.abs(p[2]);
      if (px > 0 && py > 0 && pz > 0) {
        e += Math.min(px, py, pz) * 12;
      }
    }
    if (keepFront && tip[2] < 32) {
      e += (32 - tip[2]) * 10;
    }

    // Natural anatomical coupling: DIP curls ~0.56× PIP, low lateral splay strain
    if (fk !== 'thumb') {
      e += Math.abs(v[3] - v[2] * 0.56) * 3.2 + Math.abs(v[1]) * 3.5;
    } else {
      e += Math.abs(v[2]) * 1.0 + Math.abs(v[1]) * 0.3;
    }
    return e;
  };

  const seeds: number[][] = fastMode && warmStart
    ? [warmStart.slice()]
    : fk === 'thumb'
    ? [
        ...(warmStart ? [warmStart.slice()] : []),
        [0.1, 0.5, 0, -0.3, -0.3],
        [0.1, -0.5, 0, -0.3, -0.3],
        [-0.4, 0.4, 0, -0.45, -0.4],
        [-0.4, -0.4, 0, -0.45, -0.4],
        [-0.8, 0, 0, -0.45, -0.35],
      ]
    : [
        ...(warmStart ? [warmStart.slice()] : []),
        [0.06, 0, -0.82, -0.46],
      ];

  const stepSchedule = fastMode ? [0.14, 0.045, 0.014] : [0.24, 0.09, 0.03, 0.01];
  const iters = fastMode ? 2 : 3;

  let bestVars = seeds[0];
  let bestCost = 1e9;

  for (const seed of seeds) {
    const vars = seed.slice();
    let cur = cost(vars);
    for (const st of stepSchedule) {
      for (let it = 0; it < iters; it++) {
        for (let d = 0; d < vars.length; d++) {
          const orig = vars[d];
          const up = clamp(orig + st, limits[d][0], limits[d][1]);
          vars[d] = up;
          const cUp = cost(vars);
          const dn = clamp(orig - st, limits[d][0], limits[d][1]);
          vars[d] = dn;
          const cDn = cost(vars);
          if (cUp < cur && cUp <= cDn) {
            vars[d] = up;
            cur = cUp;
          } else if (cDn < cur) {
            vars[d] = dn;
            cur = cDn;
          } else {
            vars[d] = orig;
          }
        }
      }
    }
    if (cur < bestCost) {
      bestCost = cur;
      bestVars = vars;
    }
  }

  return bestVars;
}

// ============================================================================
// TRUE PHYSICAL STICKER-ARC CONTACT ENGINE (1:1 WITH ROTATING WRM V11 LAYER!)
// ============================================================================

interface ActiveFingerArc {
  /** Exact 3D contact point in cube-mm space at progress `localT ∈ [0..1]` */
  targetAt: (localT: number) => Vec3;
  /** Start & end points for the 3D visual motion arrow */
  arrowFromMm: Vec3;
  arrowToMm: Vec3;
}

/**
 * Computes the EXACT 3D circular sticker trajectory on the turning 55.5 mm WRM V11 face!
 * Instead of waving fingers in mid-air, each finger physically pushes its real target sticker
 * along the exact rotation arc of the turning cube layer!
 */
function getPhysicalStickerArc(
  step: MoveExecutionStep,
  side: 'L' | 'R',
  fk: PhysicalFinger,
  sW: number,
  homeTarget: Vec3
): ActiveFingerArc {
  const b = step.base;
  const amt = step.amount;
  const pad = (fk === 'thumb' ? 6.8 : 5.4) * sW;
  const surf = CUBE_HALF_MM + pad;

  const arcAlongAxis = (
    startPt: Vec3,
    axis: 'x' | 'y' | 'z',
    sweepRad: number,
    releaseOut?: Vec3
  ): ActiveFingerArc => {
    const evalPt = (u: number): Vec3 => {
      const clampedU = clamp(u, 0, 1);
      const p = rotPointAroundAxis(startPt, axis, sweepRad * clampedU);
      // Natural tiny follow-through lift at very end of flick (u > 0.85)
      if (releaseOut && clampedU > 0.82) {
        const lift = (clampedU - 0.82) / 0.18;
        return [
          p[0] + releaseOut[0] * lift,
          p[1] + releaseOut[1] * lift,
          p[2] + releaseOut[2] * lift,
        ];
      }
      return p;
    };
    return {
      targetAt: evalPt,
      arrowFromMm: evalPt(0.08),
      arrowToMm: evalPt(0.92),
    };
  };

  // U / u moves (rotate around Y axis: CW = -90°, CCW = +90°)
  if (b === 'U' || b === 'u') {
    if (amt === 1) {
      if (side === 'L' && fk === 'index') {
        // Push U: Left Index physically pushes UFL front-left corner backward along -Y arc!
        return arcAlongAxis([-20, 20, surf], 'y', -Math.PI * 0.44, [-4, 2, 0]);
      }
      if (step.motion === 'pull' && side === 'R' && fk === 'index') {
        // Pinch U: Right Index hooks UFR and pulls leftward across the front!
        return arcAlongAxis([20, 20, surf], 'y', -Math.PI * 0.44, [0, 2, 4]);
      }
      // Standard Right Index U flick: stays glued to UBR corner sweeping across Back face!
      return arcAlongAxis([20, 20, -surf], 'y', -Math.PI * 0.46, [0, 2, -4]);
    }
    if (amt === 3) {
      if (side === 'R' && fk === 'index') {
        // Push U': Right Index pushes UFR front-right corner backward!
        return arcAlongAxis([20, 20, surf], 'y', Math.PI * 0.44, [4, 2, 0]);
      }
      // Standard Left Index U' flick: stays glued to UBL corner sweeping across Back face!
      return arcAlongAxis([-20, 20, -surf], 'y', Math.PI * 0.46, [0, 2, -4]);
    }
    // U2 Double-Flick (Index tap 1 -> Middle tap 2, each flicking a full crisp 90° quarter-turn!)
    const sign = side === 'R' ? 1 : -1;
    const sweep = side === 'R' ? -Math.PI * 0.46 : Math.PI * 0.46;
    const yRow = fk === 'middle' ? 17.5 : 21.0;
    return arcAlongAxis([sign * 20, yRow, -surf], 'y', sweep, [0, 2, -5]);
  }

  // F / f moves (rotate around Z axis: CW = -90°, CCW = +90°)
  if (b === 'F' || b === 'f') {
    if (amt === 1) {
      // Right Index pushes UFR downward along -90° Z arc!
      return arcAlongAxis([19, 21, surf], 'z', -Math.PI * 0.44, [3, 0, 3]);
    }
    if (amt === 3) {
      if (side === 'R' && fk === 'thumb') {
        // Right Thumb physically pushes DFR upward along +90° Z arc!
        return arcAlongAxis([17, -14, surf], 'z', Math.PI * 0.44, [2, 2, 3]);
      }
      // Left Index pushes UFL downward along +90° Z arc!
      return arcAlongAxis([-19, 21, surf], 'z', Math.PI * 0.44, [-3, 0, 3]);
    }
    return arcAlongAxis([19, 21, surf], 'z', -Math.PI * 0.5, [3, 0, 3]);
  }

  // D / d moves (rotate around Y axis: D = +90°, D' = -90°)
  if (b === 'D' || b === 'd') {
    const sign = side === 'R' ? 1 : -1;
    const sweep = amt === 1 ? Math.PI * 0.45 : -Math.PI * 0.45;
    const yRow = fk === 'middle' ? -15.5 : -19.5;
    return arcAlongAxis([sign * 20, yRow, -surf], 'y', sweep, [0, -2, -4]);
  }

  // M slice (M = +90° around X, M' = -90° around X -> DB back sticker moves UP!)
  if (b === 'M') {
    if (amt === 1) {
      return arcAlongAxis([-2, 20, -surf], 'x', Math.PI * 0.44, [0, 0, -4]);
    }
    return arcAlongAxis([-2, -20, -surf], 'x', -Math.PI * 0.45, [0, 0, -4]);
  }

  // S slice (S = -90° around Z, S' = +90° around Z)
  if (b === 'S') {
    const sign = side === 'R' ? 1 : -1;
    const sweep = amt === 1 ? -Math.PI * 0.44 : Math.PI * 0.44;
    return arcAlongAxis([sign * 20, 20, 1], 'z', sweep, [sign * 4, 0, 0]);
  }

  // B / b moves (B = +90° around Z, B' = -90° around Z)
  if (b === 'B' || b === 'b') {
    const sign = side === 'R' ? 1 : -1;
    const sweep = amt === 1 ? Math.PI * 0.44 : -Math.PI * 0.44;
    return arcAlongAxis([sign * 20, 20, -surf], 'z', sweep, [sign * 3, 0, -3]);
  }

  return {
    targetAt: () => homeTarget,
    arrowFromMm: homeTarget,
    arrowToMm: [homeTarget[0], homeTarget[1] + 10, homeTarget[2]],
  };
}

// ============================================================================
// APPLY SOLVED JOINT VARIABLES TO 25-BONE THREE.JS SKELETON + 10 3D NAILS
// ============================================================================
const tmpLocalOff = new THREE.Vector3();
const tmpLocalQ = new THREE.Quaternion();
const tmpInvQ = new THREE.Quaternion();
const tmpAxisQ = new THREE.Quaternion();
const tmpDorsal = new THREE.Vector3();
const tmpDistal = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpNailMat = new THREE.Matrix4();

function applySolvedVarsToHand(
  hand: SkinnedHandInstance,
  varsMap: Record<PhysicalFinger, number[]>
): void {
  const wristData = hand.bonesByName.get('wrist');
  if (!wristData) return;

  wristData.bone.position.copy(wristData.restPos);
  wristData.bone.quaternion.copy(wristData.restQuat);

  for (const fk of FINGER_KEYS) {
    const chain = CHAINS[fk];
    const vars = varsMap[fk];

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

      if (fk === 'thumb') {
        if (i === 1) {
          if (vars[0]) curQuat.multiply(tmpAxisQ.setFromAxisAngle(X_AXIS, vars[0]));
          if (vars[1]) curQuat.multiply(tmpAxisQ.setFromAxisAngle(Y_AXIS, vars[1]));
          if (vars[2]) curQuat.multiply(tmpAxisQ.setFromAxisAngle(Z_AXIS, vars[2]));
        } else if (i === 2 && vars[3]) {
          curQuat.multiply(tmpAxisQ.setFromAxisAngle(X_AXIS, vars[3]));
        } else if (i === 3 && vars[4]) {
          curQuat.multiply(tmpAxisQ.setFromAxisAngle(X_AXIS, vars[4]));
        }
      } else {
        if (i === 2) {
          if (vars[0]) curQuat.multiply(tmpAxisQ.setFromAxisAngle(X_AXIS, vars[0]));
          if (vars[1]) curQuat.multiply(tmpAxisQ.setFromAxisAngle(Y_AXIS, vars[1]));
        } else if (i === 3 && vars[2]) {
          curQuat.multiply(tmpAxisQ.setFromAxisAngle(X_AXIS, vars[2]));
        } else if (i === 4 && vars[3]) {
          curQuat.multiply(tmpAxisQ.setFromAxisAngle(X_AXIS, vars[3]));
        }
      }

      parentPos = curPos;
      parentQuat = curQuat;
      parentRestPos = childData.restPos;
      parentRestQuat = childData.restQuat;
    }

    // Seat realistic glossy 3D fingernail flush on dorsal surface of distal phalanx
    const tipData = hand.bonesByName.get(chain[chain.length - 1]);
    const distData = hand.bonesByName.get(chain[chain.length - 2]);
    const nailMesh = hand.nails[fk];
    if (tipData && distData && nailMesh) {
      const spec = NAIL_SPECS_M[fk];
      tmpDorsal.set(0, 1, 0).applyQuaternion(distData.bone.quaternion).normalize();
      tmpDistal.copy(tipData.bone.position).sub(distData.bone.position);
      if (tmpDistal.lengthSq() > 1e-8) {
        tmpDistal.normalize();
      } else {
        tmpDistal.set(0, 0, -1).applyQuaternion(distData.bone.quaternion).normalize();
      }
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

/** True physical wrist angles synced with R / R' / L / L' layer turns! */
function gripToWristAngleX(grip: WristGrip): number {
  if (grip === 'thumb-top') return -1.24; // ~-71° synced cleanly with R / L' upward layer turn!
  if (grip === 'thumb-bottom') return 1.18; // ~+68° synced cleanly with R' / L downward layer turn!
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
  const rawByName = new Map<string, RawBoneBind>();
  for (const bone of mesh.skeleton.bones) {
    bonesByName.set(bone.name, {
      bone,
      restPos: bone.position.clone(),
      restQuat: bone.quaternion.clone(),
    });
    rawByName.set(bone.name, {
      name: bone.name,
      pos: [bone.position.x, bone.position.y, bone.position.z],
      quat: [bone.quaternion.x, bone.quaternion.y, bone.quaternion.z, bone.quaternion.w],
    });
  }

  const pivotGroup = new THREE.Group();
  const mountGroup = new THREE.Group();
  mountGroup.add(gltfScene);
  pivotGroup.add(mountGroup);

  const nailGeo = new THREE.SphereGeometry(1, 16, 12);
  const nails = {} as Record<PhysicalFinger, THREE.Mesh>;
  for (const fk of FINGER_KEYS) {
    const nail = new THREE.Mesh(nailGeo, nailMaterial);
    mountGroup.add(nail);
    nails[fk] = nail;
  }

  const activeRingMat = new THREE.MeshStandardMaterial({
    color: side === 'R' ? 0x22d3ee : 0xd946ef,
    emissive: side === 'R' ? 0x22d3ee : 0xd946ef,
    emissiveIntensity: 1.05,
    roughness: 0.18,
  });
  const ringGeo = new THREE.TorusGeometry(0.42, 0.048, 10, 24);
  const activeRing = new THREE.Mesh(ringGeo, activeRingMat);
  activeRing.visible = false;
  pivotGroup.add(activeRing);

  const emptyVars = (): Record<PhysicalFinger, number[]> => ({
    thumb: [-0.45, 0.15, 0, -0.45, -0.4],
    index: [0.06, 0, -0.82, -0.46],
    middle: [0.06, 0, -0.86, -0.48],
    ring: [0.06, 0, -0.8, -0.45],
    pinky: [0.08, 0, -0.78, -0.42],
  });

  return {
    side,
    pivotGroup,
    mountGroup,
    skinnedMesh: mesh,
    skinMaterial,
    nailMaterial,
    nails,
    bonesByName,
    rawByName,
    homeCacheKey: '',
    homeVars: emptyVars(),
    lastVars: emptyVars(),
    activeRing,
    activeRingMat,
  };
}

export function createRealisticHandsSystem(onReady?: () => void): RealisticHandsSystem {
  const root = new THREE.Group();

  const trailGeo = new THREE.CylinderGeometry(0.045, 0.045, 1, 10);
  const trailMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.95,
    roughness: 0.2,
  });
  const trailMesh = new THREE.Mesh(trailGeo, trailMat);
  trailMesh.visible = false;
  root.add(trailMesh);

  const arrowGroup = new THREE.Group();
  const arrowMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x22d3ee,
    emissiveIntensity: 1.05,
    roughness: 0.18,
  });
  const shaftGeo = new THREE.CylinderGeometry(0.064, 0.064, 0.68, 12);
  const headGeo = new THREE.ConeGeometry(0.19, 0.42, 14);
  const shaft = new THREE.Mesh(shaftGeo, arrowMat);
  const head = new THREE.Mesh(headGeo, arrowMat);
  head.position.y = 0.5;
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
 * Updates both 25-bone rigged photorealistic human hands with true circular sticker-arc
 * contact physics, real wrist-to-layer rotation sync, and 1:1 WRM V11 (55.5 mm) scaling!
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

  for (const hand of [system.left, system.right]) {
    if (!hand) continue;
    const side = hand.side;
    const isL = side === 'L';

    const sideSpecs = step ? step.activeFingers.filter((a) => a.hand === side) : [];
    const wristActive = sideSpecs.some((a) => a.finger === 'wrist');
    const activeHex = step?.isRegrip ? 0xfbbf24 : side === 'R' ? 0x22d3ee : 0xd946ef;

    // Subtle physical release lift (+6mm outward) during regrip so user visibly sees the regrip!
    const regripLiftMm =
      step?.isRegrip && wristActive ? Math.sin(clamped * Math.PI) * 6.5 : 0;

    const mount = computeBiomechanicalMount(side, dim, regripLiftMm);

    // Apply mount transform in Three.js units
    hand.mountGroup.scale.set(
      mount.scale[0] * METER_TO_THREE,
      mount.scale[1] * METER_TO_THREE,
      mount.scale[2] * METER_TO_THREE
    );
    hand.mountGroup.quaternion.set(mount.quat[0], mount.quat[1], mount.quat[2], mount.quat[3]);
    hand.mountGroup.position.set(
      mount.transMm[0] * MM_TO_THREE,
      mount.transMm[1] * MM_TO_THREE,
      mount.transMm[2] * MM_TO_THREE
    );

    // Sync wrist rotation cleanly with R / R' / R2 / L / L' / L2 turns!
    const startX = isL ? lStartX : rStartX;
    const endX = isL ? lEndX : rEndX;
    const curWristX = startX + (endX - startX) * ease;
    hand.pivotGroup.rotation.set(curWristX, 0, 0);

    // X-Ray vs realistic opaque human skin
    const isTranslucent = handsOpacity < 0.99;
    if (hand.skinMaterial.transparent !== isTranslucent) {
      hand.skinMaterial.transparent = isTranslucent;
      hand.skinMaterial.needsUpdate = true;
      hand.nailMaterial.transparent = isTranslucent;
      hand.nailMaterial.needsUpdate = true;
    }
    hand.skinMaterial.opacity = handsOpacity;
    hand.nailMaterial.opacity = Math.min(1, handsOpacity + 0.12);

    // Compute & cache exact Home Grip IK solution once per hand size (`0.00ms` per frame!)
    const cacheKey = `${dim.lengthMm}:${dim.widthMm}`;
    const homeTargets = getHomeTargetsMm(side, mount.sW);
    if (hand.homeCacheKey !== cacheKey) {
      const baseMount = computeBiomechanicalMount(side, dim, 0);
      for (const fk of FINGER_KEYS) {
        hand.homeVars[fk] = solveFingerIK(hand.rawByName, baseMount, fk, homeTargets[fk], undefined, false);
        hand.lastVars[fk] = hand.homeVars[fk].slice();
      }
      hand.homeCacheKey = cacheKey;
    }

    // Start from cached exact Home Grip, then solve active fingers along their REAL physical sticker arcs!
    const frameVars: Record<PhysicalFinger, number[]> = {
      thumb: hand.homeVars.thumb,
      index: hand.homeVars.index,
      middle: hand.homeVars.middle,
      ring: hand.homeVars.ring,
      pinky: hand.homeVars.pinky,
    };

    let highlightedTipMm: Vec3 | null = null;

    for (const fk of FINGER_KEYS) {
      const spec = sideSpecs.find((a) => a.finger === fk);
      if (!spec || !step) continue;

      let localT = ease;
      let isCurrentlyFlicking = true;
      if (spec.order === 1) {
        localT = Math.min(1, clamped / 0.52);
        isCurrentlyFlicking = clamped <= 0.6;
      } else if (spec.order === 2) {
        localT = Math.max(0, Math.min(1, (clamped - 0.44) / 0.56));
        isCurrentlyFlicking = clamped >= 0.42;
      }

      const arc = getPhysicalStickerArc(step, side, fk, mount.sW, homeTargets[fk]);
      let worldTargetMm = arc.targetAt(localT);

      // For double-flick finger #1 after its flick completes, lift slightly back out of finger #2's path!
      if (spec.order === 1 && clamped > 0.56) {
        const clear = Math.min(1, (clamped - 0.56) / 0.35);
        worldTargetMm = [worldTargetMm[0], worldTargetMm[1] + 4 * clear, worldTargetMm[2] - 7 * clear];
      }

      // Transform world cube-space target into hand.pivotGroup local space (exact even when wrist is pitched!)
      const localTargetMm =
        Math.abs(curWristX) > 1e-4 ? rotPointAroundAxis(worldTargetMm, 'x', -curWristX) : worldTargetMm;

      const solved = solveFingerIK(hand.rawByName, mount, fk, localTargetMm, hand.lastVars[fk], true);
      frameVars[fk] = solved;
      hand.lastVars[fk] = solved;

      if (isCurrentlyFlicking && !highlightedTipMm) {
        highlightedTipMm = localTargetMm;

        if (!arrowPlaced) {
          // Place crisp 3D motion arrow cleanly floating outside the real circular sticker arc (world space)!
          const fromV = new THREE.Vector3(
            arc.arrowFromMm[0] * MM_TO_THREE,
            arc.arrowFromMm[1] * MM_TO_THREE,
            arc.arrowFromMm[2] * MM_TO_THREE
          );
          const toV = new THREE.Vector3(
            arc.arrowToMm[0] * MM_TO_THREE,
            arc.arrowToMm[1] * MM_TO_THREE,
            arc.arrowToMm[2] * MM_TO_THREE
          );

          const dir = toV.clone().sub(fromV);
          if (dir.lengthSq() > 0.04) {
            // Lift glowing 3D directional arrow cleanly outside & above/below turning face so it's visible from ALL angles!
            const radialOut = fromV.clone().add(toV).multiplyScalar(0.5).normalize().multiplyScalar(0.88);
            if (step.base === 'U' || step.base === 'u') radialOut.y += 0.58;
            else if (step.base === 'D' || step.base === 'd') radialOut.y -= 0.52;
            const pFrom = fromV.clone().add(radialOut);
            const pTo = toV.clone().add(radialOut);
            positionArrowCylinder(system.trailMesh, pFrom, pTo);
            system.trailMat.color.setHex(activeHex);
            system.trailMat.emissive.setHex(activeHex);
            system.trailMesh.visible = true;

            const arrowPos = pFrom.clone().lerp(pTo, 0.72);
            system.arrowGroup.position.copy(arrowPos);
            system.arrowGroup.quaternion.setFromUnitVectors(UP_AXIS, dir.normalize());
            system.arrowMat.color.setHex(activeHex);
            system.arrowMat.emissive.setHex(activeHex);
            system.arrowGroup.visible = true;
            arrowPlaced = true;
          }
        }
      }
    }

    applySolvedVarsToHand(hand, frameVars);
    hand.pivotGroup.updateMatrixWorld(true);

    // Subtle sleek contact ring seated slightly outside the active fingertip so it stays clearly visible
    if (highlightedTipMm) {
      const tipV = new THREE.Vector3(
        highlightedTipMm[0] * MM_TO_THREE,
        highlightedTipMm[1] * MM_TO_THREE,
        highlightedTipMm[2] * MM_TO_THREE
      );
      const outDir = tipV.clone().normalize();
      hand.activeRing.position.copy(tipV).addScaledVector(outDir, 0.36);
      hand.activeRing.quaternion.setFromUnitVectors(Z_AXIS, outDir);
      hand.activeRing.scale.setScalar(Math.max(0.8, Math.min(1.15, dim.widthMm / 83)));
      hand.activeRingMat.color.setHex(activeHex);
      hand.activeRingMat.emissive.setHex(activeHex);
      hand.activeRing.visible = true;
    } else {
      hand.activeRing.visible = false;
    }

    if (wristActive && step && !arrowPlaced) {
      const sign = side === 'R' ? 1 : -1;
      const goingUp = step.motion === 'wrist-up';
      const dir = new THREE.Vector3(0, goingUp ? 1 : -1, 0);
      system.arrowGroup.position.set(sign * 3.1, 1.15, 0.65);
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
