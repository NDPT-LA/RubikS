import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CubeState, getStickerCoords, parseAlg } from '../cube/cubeState';
import type { BaseMove, ParsedMove } from '../cube/cubeState';
import { COLORS } from '../cube/types';
import type { ColorCode } from '../cube/types';
import type { FingerId, MoveExecutionStep, WristGrip } from '../data/fingertricks';
import { DEFAULT_HAND_DIMENSIONS, MM_TO_THREE, WRM_V11_SIZE_MM } from '../data/handModel';
import type { HandDimensionsMm } from '../data/handModel';

export type CubeViewPreset = 'cfop' | 'hands' | 'top' | 'bottom' | 'back';

interface Cube3DProps {
  stickers: ColorCode[];
  /** Optional single move to animate smoothly from pre-move state into `stickers` */
  activeMove?: { move: string; nonce: number } | null;
  animationDurationMs?: number;
  className?: string;
  height?: number;
  interactive?: boolean;
  /** Optional preset viewing angle trigger */
  viewPreset?: CubeViewPreset | null;
  /** When true, renders lifelike real-scale 3D human hands gripping a 55.5mm WRM V11 cube */
  show3DHands?: boolean;
  /** Real-world human hand dimensions in mm (scaled accurately against 55.5mm WRM V11) */
  handDimensions?: HandDimensionsMm;
  /** Optional X-Ray hand translucency (1.0 = solid realistic skin, ~0.48 = translucent X-Ray) */
  handsOpacity?: number;
  /** Active fingertrick execution step synced with `activeMove` for 3D finger animations */
  fingerStep?: MoveExecutionStep | null;
}

const STICKER_COORDS = getStickerCoords();
const UP_AXIS = new THREE.Vector3(0, 1, 0);
const CUBE_HALF_MM = WRM_V11_SIZE_MM / 2; // 27.75 mm -> 1.50 Three.js units

function createRoundedStickerGeometry(size: number, radius: number): THREE.ShapeGeometry {
  const s = size / 2;
  const r = Math.min(radius, s * 0.42);
  const shape = new THREE.Shape();
  shape.moveTo(-s + r, -s);
  shape.lineTo(s - r, -s);
  shape.quadraticCurveTo(s, -s, s, -s + r);
  shape.lineTo(s, s - r);
  shape.quadraticCurveTo(s, s, s - r, s);
  shape.lineTo(-s + r, s);
  shape.quadraticCurveTo(-s, s, -s, s - r);
  shape.lineTo(-s, -s + r);
  shape.quadraticCurveTo(-s, -s, -s + r, -s);
  return new THREE.ShapeGeometry(shape, 6);
}

interface MoveAnimSpec {
  axis: THREE.Vector3;
  angle: number;
  filter: (x: number, y: number, z: number) => boolean;
}

function getMoveAnimSpec(parsed: ParsedMove): MoveAnimSpec {
  const { base, amount } = parsed;
  const turns = amount === 1 ? 1 : amount === 2 ? 2 : -1;
  const q = Math.PI / 2;

  switch (base as BaseMove) {
    case 'R': return { axis: new THREE.Vector3(1, 0, 0), angle: -q * turns, filter: (x) => x === 1 };
    case 'L': return { axis: new THREE.Vector3(1, 0, 0), angle: q * turns, filter: (x) => x === -1 };
    case 'U': return { axis: new THREE.Vector3(0, 1, 0), angle: -q * turns, filter: (_, y) => y === 1 };
    case 'D': return { axis: new THREE.Vector3(0, 1, 0), angle: q * turns, filter: (_, y) => y === -1 };
    case 'F': return { axis: new THREE.Vector3(0, 0, 1), angle: -q * turns, filter: (_, __, z) => z === 1 };
    case 'B': return { axis: new THREE.Vector3(0, 0, 1), angle: q * turns, filter: (_, __, z) => z === -1 };
    case 'r': return { axis: new THREE.Vector3(1, 0, 0), angle: -q * turns, filter: (x) => x >= 0 };
    case 'l': return { axis: new THREE.Vector3(1, 0, 0), angle: q * turns, filter: (x) => x <= 0 };
    case 'u': return { axis: new THREE.Vector3(0, 1, 0), angle: -q * turns, filter: (_, y) => y >= 0 };
    case 'd': return { axis: new THREE.Vector3(0, 1, 0), angle: q * turns, filter: (_, y) => y <= 0 };
    case 'f': return { axis: new THREE.Vector3(0, 0, 1), angle: -q * turns, filter: (_, __, z) => z >= 0 };
    case 'b': return { axis: new THREE.Vector3(0, 0, 1), angle: q * turns, filter: (_, __, z) => z <= 0 };
    case 'M': return { axis: new THREE.Vector3(1, 0, 0), angle: q * turns, filter: (x) => x === 0 };
    case 'E': return { axis: new THREE.Vector3(0, 1, 0), angle: q * turns, filter: (_, y) => y === 0 };
    case 'S': return { axis: new THREE.Vector3(0, 0, 1), angle: -q * turns, filter: (_, __, z) => z === 0 };
    case 'x': return { axis: new THREE.Vector3(1, 0, 0), angle: -q * turns, filter: () => true };
    case 'y': return { axis: new THREE.Vector3(0, 1, 0), angle: -q * turns, filter: () => true };
    case 'z': return { axis: new THREE.Vector3(0, 0, 1), angle: -q * turns, filter: () => true };
  }
}

// ============================================================================
// REALISTIC ANATOMICAL 3D HUMAN HANDS RIG (Exact mm scale vs 55.5mm WRM V11!)
// 3-Phalange Tapered Bones + Analytical 3-Bone IK + Fingernails + Sculpted Palm
// ============================================================================
type PhysicalFinger = Exclude<FingerId, 'wrist'>;
const FINGER_KEYS: PhysicalFinger[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];

// Realistic warm human skin palette
const SKIN_HEX = 0xe3b191;
const SKIN_PALM_HEX = 0xdba584;
const SKIN_WARM_EMISSIVE = 0x2b1106;
const NAIL_HEX = 0xf7e4d8;

interface FingerMetricsMm {
  l1: number; // proximal phalanx (or metacarpal for thumb)
  l2: number; // middle phalanx (or proximal for thumb)
  l3: number; // distal phalanx
  r0: number; // MCP base radius
  r1: number; // PIP radius
  r2: number; // DIP radius
  r3: number; // fingertip radius
}

/** Standard human adult (183 × 83 mm) finger anthropometry in millimeters */
const BASE_FINGER_MM: Record<PhysicalFinger, FingerMetricsMm> = {
  thumb:  { l1: 30, l2: 28, l3: 23, r0: 10.2, r1: 9.2, r2: 8.3, r3: 7.4 },
  index:  { l1: 38, l2: 23, l3: 17, r0: 8.2,  r1: 7.3, r2: 6.4, r3: 5.6 },
  middle: { l1: 42, l2: 26, l3: 18, r0: 8.4,  r1: 7.5, r2: 6.6, r3: 5.8 },
  ring:   { l1: 38, l2: 24, l3: 17, r0: 7.8,  r1: 7.0, r2: 6.1, r3: 5.3 },
  pinky:  { l1: 30, l2: 18, l3: 15, r0: 6.8,  r1: 6.0, r2: 5.2, r3: 4.5 },
};

interface RealisticFingerRig {
  knuckle: THREE.Mesh;
  seg1: THREE.Mesh;
  pip: THREE.Mesh;
  seg2: THREE.Mesh;
  dip: THREE.Mesh;
  seg3: THREE.Mesh;
  tipPad: THREE.Mesh;
  nail: THREE.Mesh;
  activeRing: THREE.Mesh;
  skinMat: THREE.MeshStandardMaterial;
  nailMat: THREE.MeshStandardMaterial;
  ringMat: THREE.MeshStandardMaterial;
}

interface RealisticHandRig {
  group: THREE.Group;
  palmMat: THREE.MeshStandardMaterial;
  cuffMat: THREE.MeshStandardMaterial;
  palmCore: THREE.Mesh;
  metacarpalRibs: THREE.Mesh[]; // 4 organic palm bones connecting wrist to index..pinky MCP
  thenarPad: THREE.Mesh;        // fleshy thumb muscle cushion
  hypothenarPad: THREE.Mesh;    // fleshy pinky-side palm cushion
  wristMesh: THREE.Mesh;
  forearmMesh: THREE.Mesh;
  wristBand: THREE.Mesh;
  fingers: Record<PhysicalFinger, RealisticFingerRig>;
}

interface Hands3DSystem {
  root: THREE.Group;
  left: RealisticHandRig;
  right: RealisticHandRig;
  arrowGroup: THREE.Group;
  arrowMat: THREE.MeshStandardMaterial;
  trailMesh: THREE.Mesh;
  trailMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

interface ScaledHandLayout {
  sL: number;
  sW: number;
  wristPos: THREE.Vector3;
  forearmEnd: THREE.Vector3;
  palmCenter: THREE.Vector3;
  knuckles: Record<PhysicalFinger, THREE.Vector3>;
  restTips: Record<PhysicalFinger, THREE.Vector3>;
  metrics: Record<PhysicalFinger, { l1: number; l2: number; l3: number; r0: number; r1: number; r2: number; r3: number }>;
}

function mmVec(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x * MM_TO_THREE, y * MM_TO_THREE, z * MM_TO_THREE);
}

/**
 * Computes exact real-world Three.js positions & bone dimensions for a given hand size (mm)
 * relative to a fixed 55.5 mm MoYu WeiLong WRM V11 speedcube!
 */
function computeHandLayout(side: 'L' | 'R', dim: HandDimensionsMm): ScaledHandLayout {
  const sign = side === 'R' ? 1 : -1;
  const sL = dim.lengthMm / 183;
  const sW = dim.widthMm / 83;

  const metrics = {} as ScaledHandLayout['metrics'];
  for (const k of FINGER_KEYS) {
    const b = BASE_FINGER_MM[k];
    metrics[k] = {
      l1: b.l1 * sL * MM_TO_THREE,
      l2: b.l2 * sL * MM_TO_THREE,
      l3: b.l3 * sL * MM_TO_THREE,
      r0: b.r0 * sW * MM_TO_THREE,
      r1: b.r1 * sW * MM_TO_THREE,
      r2: b.r2 * sW * MM_TO_THREE,
      r3: b.r3 * sW * MM_TO_THREE,
    };
  }

  // Real Home Grip palm flank clearance: proximal phalanges run cleanly alongside the ±27.75 mm WRM V11 sides!
  const flankX = 34 + 7 * sL + 3 * sW; // ~44 mm for 183×83 hand (inner palm gently cradles the cube!)
  const knuckles: Record<PhysicalFinger, THREE.Vector3> = {
    index:  mmVec(sign * (flankX - 1),  19.5 * sW, 15 + 5 * sL),
    middle: mmVec(sign * (flankX + 1),   3.5 * sW, 14 + 5 * sL),
    ring:   mmVec(sign * (flankX + 0), -13.0 * sW, 16 + 5 * sL),
    pinky:  mmVec(sign * (flankX - 2), -28.0 * sW, 20 + 5 * sL),
    thumb:  mmVec(sign * (flankX - 3), -22.0 * sW, 31 + 7 * sL), // Thumb CMC/base at thenar pad
  };

  // Ergonomic speedcubing wrist crease angled smoothly down-outward toward cuber (+Z)
  const wristPos = mmVec(
    sign * (flankX + 22 * sL),
    -18 * sW - 18 * sL,
    52 * sL
  );
  const forearmEnd = mmVec(
    sign * (flankX + 33 * sL),
    -21 * sW - 28 * sL,
    64 * sL
  );
  const palmCenter = knuckles.middle.clone().lerp(wristPos, 0.5);
  palmCenter.y -= 4 * sW * MM_TO_THREE;

  // Fingertip contact centers positioned strictly at `CUBE_HALF_MM + rTip * 0.86` so fleshy pads rest on stickers cleanly!
  const restTips: Record<PhysicalFinger, THREE.Vector3> = {
    thumb:  mmVec(sign * 14.5,  -6.5,  CUBE_HALF_MM + BASE_FINGER_MM.thumb.r3 * sW * 0.86),
    index:  mmVec(sign * 19.2,  19.5, -(CUBE_HALF_MM + BASE_FINGER_MM.index.r3 * sW * 0.86)),
    middle: mmVec(sign * 20.2,   2.0, -(CUBE_HALF_MM + BASE_FINGER_MM.middle.r3 * sW * 0.86)),
    ring:   mmVec(sign * 19.2, -18.5, -(CUBE_HALF_MM + BASE_FINGER_MM.ring.r3 * sW * 0.86)),
    pinky:  mmVec(sign * 23.0, -27.5, -(21.5 + BASE_FINGER_MM.pinky.r3 * sW * 0.72)),
  };

  return { sL, sW, wristPos, forearmEnd, palmCenter, knuckles, restTips, metrics };
}

function positionTaperedSegment(
  mesh: THREE.Mesh,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusScale: number
): void {
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const dir = b.clone().sub(a);
  const len = Math.max(0.04, dir.length());
  mesh.position.copy(mid);
  mesh.scale.set(radiusScale, len, radiusScale);
  mesh.quaternion.setFromUnitVectors(UP_AXIS, dir.normalize());
}

/** Ensures intermediate finger joints (PIP/DIP) wrap smoothly AROUND the WRM V11 cube without ever clipping inside */
function pushOutsideCube(p: THREE.Vector3, clearance: number, pushDir: THREE.Vector3): void {
  const limit = 1.5 + clearance;
  if (Math.abs(p.x) < limit && Math.abs(p.y) < limit && Math.abs(p.z) < limit) {
    // Push outward along anatomical bend direction until outside the cube box
    const dx = limit - Math.abs(p.x);
    const dy = limit - Math.abs(p.y);
    const dz = limit - Math.abs(p.z);
    if (dx <= dy && dx <= dz) {
      p.x = (p.x >= 0 ? 1 : -1) * (limit + 0.03);
    } else if (dz <= dy) {
      p.z = (p.z >= 0 ? 1 : -1) * (limit + 0.03);
    } else {
      p.y = (p.y >= 0 ? 1 : -1) * (limit + 0.03);
    }
    p.addScaledVector(pushDir, 0.04);
  }
}

/**
 * Analytical 3-Bone Anatomical Finger IK (`MCP P0 -> PIP P1 -> DIP P2 -> Tip P3`)!
 * Produces natural human finger curvature, accurate bone lengths, zero cube clipping,
 * and properly oriented dorsal fingernails for ANY hand size (135..235 mm) against 55.5 mm WRM V11!
 */
function poseRealisticFinger(
  rig: RealisticFingerRig,
  side: 'L' | 'R',
  finger: PhysicalFinger,
  p0: THREE.Vector3,
  p3Target: THREE.Vector3,
  m: { l1: number; l2: number; l3: number; r0: number; r1: number; r2: number; r3: number },
  isActive: boolean
): void {
  const sign = side === 'R' ? 1 : -1;

  // Anatomical outward arch direction: fingers run alongside R/L faces and wrap HORIZONTALLY around back corners!
  const bendDir =
    finger === 'thumb'
      ? new THREE.Vector3(sign * 0.56, -0.14, 0.82).normalize()
      : finger === 'index'
      ? new THREE.Vector3(sign * 0.76, 0.08, -0.64).normalize()
      : finger === 'pinky'
      ? new THREE.Vector3(sign * 0.8, -0.16, -0.58).normalize()
      : new THREE.Vector3(sign * 0.78, 0.02, -0.62).normalize();

  // Keep fingertip safely resting on the outside of the WRM V11 cube
  const p3 = p3Target.clone();
  const totalReach = (m.l1 + m.l2 + m.l3) * 0.965;
  const rawVec = p3.clone().sub(p0);
  if (rawVec.length() > totalReach) {
    // Small hand reaching far: stretch finger smoothly to max anatomical reach
    p3.copy(p0).addScaledVector(rawVec.normalize(), totalReach);
  }

  const v03 = p3.clone().sub(p0);
  const d03 = Math.max(0.08, v03.length());
  const u = v03.clone().divideScalar(d03);

  // Build orthogonal outward plane vector `n`
  const n = bendDir.clone().addScaledVector(u, -bendDir.dot(u));
  if (n.lengthSq() < 1e-4) n.set(sign, 0.25, 0);
  n.normalize();

  // Position DIP joint P2 approaching cube surface at a natural ergonomic finger-pad angle
  const p2 = p3
    .clone()
    .addScaledVector(u, -m.l3 * 0.84)
    .addScaledVector(n, m.l3 * 0.54);
  pushOutsideCube(p2, m.r2 * 0.9, n);

  // Analytical 2-Bone Law of Cosines for PIP joint P1 between P0 and P2
  const v02 = p2.clone().sub(p0);
  const rawD02 = v02.length();
  const minD02 = Math.abs(m.l1 - m.l2) + 0.04;
  const maxD02 = (m.l1 + m.l2) * 0.992;
  const dir02 = rawD02 > 1e-4 ? v02.clone().divideScalar(rawD02) : u.clone();

  if (rawD02 > maxD02) {
    p2.copy(p0).addScaledVector(dir02, maxD02);
  }
  const d02 = Math.max(minD02, Math.min(maxD02, p2.distanceTo(p0)));

  const n02 = bendDir.clone().addScaledVector(dir02, -bendDir.dot(dir02));
  if (n02.lengthSq() < 1e-4) n02.copy(n);
  n02.normalize();

  const a = (m.l1 * m.l1 - m.l2 * m.l2 + d02 * d02) / (2 * d02);
  const h = Math.sqrt(Math.max(0.001, m.l1 * m.l1 - a * a));
  const p1 = p0.clone().addScaledVector(dir02, a).addScaledVector(n02, h);
  pushOutsideCube(p1, m.r1 * 0.92, n02);

  // Apply meshes along P0 -> P1 -> P2 -> P3 with authentic tapering!
  rig.knuckle.position.copy(p0);
  rig.knuckle.scale.setScalar(m.r0 * 1.03);

  positionTaperedSegment(rig.seg1, p0, p1, m.r0);
  rig.pip.position.copy(p1);
  rig.pip.scale.setScalar(m.r1 * 1.02);

  positionTaperedSegment(rig.seg2, p1, p2, m.r1);
  rig.dip.position.copy(p2);
  rig.dip.scale.setScalar(m.r2 * 1.01);

  positionTaperedSegment(rig.seg3, p2, p3, m.r2);

  // Rounded fleshy fingertip pad
  rig.tipPad.position.copy(p3);
  rig.tipPad.scale.set(m.r3 * 1.02, m.r3 * 1.06, m.r3 * 0.94);

  // Subtle realistic fingernail seated cleanly on the outer tip of distal phalanx (natural short proportion!)
  const seg3Dir = p3.clone().sub(p2).normalize();
  const dorsal = n.clone().addScaledVector(seg3Dir, -n.dot(seg3Dir));
  if (dorsal.lengthSq() < 1e-4) dorsal.set(sign, 0.3, 0);
  dorsal.normalize();
  const rightVec = new THREE.Vector3().crossVectors(seg3Dir, dorsal).normalize();
  const basis = new THREE.Matrix4().makeBasis(rightVec, seg3Dir, dorsal);

  const nailHalfLen = Math.min(m.l3 * 0.34, m.r3 * 0.82);
  const nailPos = p2.clone().lerp(p3, 0.78).addScaledVector(dorsal, m.r3 * 0.8);
  rig.nail.position.copy(nailPos);
  rig.nail.quaternion.setFromRotationMatrix(basis);
  rig.nail.scale.set(m.r3 * 0.68, nailHalfLen, m.r3 * 0.18);

  // Sleek glowing halo ring around fingertip ONLY when finger is active!
  rig.activeRing.visible = isActive;
  if (isActive) {
    rig.activeRing.position.copy(p3);
    rig.activeRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), seg3Dir);
    rig.activeRing.scale.setScalar(m.r3 * 1.48);
  }
}

function createHands3DSystem(): Hands3DSystem {
  const root = new THREE.Group();

  // Shared unit geometries (tapered cylinders for organic finger/palm narrowing!)
  const taperedProxGeo = new THREE.CylinderGeometry(0.89, 1.0, 1, 16);
  const taperedMidGeo = new THREE.CylinderGeometry(0.88, 1.0, 1, 16);
  const taperedDistGeo = new THREE.CylinderGeometry(0.85, 1.0, 1, 16);
  const palmBoneGeo = new THREE.CylinderGeometry(0.82, 0.96, 1, 14);
  const sphereGeo = new THREE.SphereGeometry(1, 16, 14);
  const nailGeo = new THREE.SphereGeometry(1, 14, 10);
  const cuffGeo = new THREE.CylinderGeometry(0.95, 1.02, 1, 20);
  const bandGeo = new THREE.TorusGeometry(1, 0.14, 10, 24);
  const activeRingGeo = new THREE.TorusGeometry(1, 0.15, 10, 24);

  const disposableMats: THREE.Material[] = [];

  const buildHand = (side: 'L' | 'R'): RealisticHandRig => {
    const group = new THREE.Group();

    const palmMat = new THREE.MeshStandardMaterial({
      color: SKIN_PALM_HEX,
      emissive: SKIN_WARM_EMISSIVE,
      emissiveIntensity: 0.2,
      roughness: 0.56,
      metalness: 0.02,
    });
    const cuffMat = new THREE.MeshStandardMaterial({
      color: side === 'R' ? 0x0ea5e9 : 0x8b5cf6,
      emissive: side === 'R' ? 0x0284c7 : 0x6d28d9,
      emissiveIntensity: 0.35,
      roughness: 0.32,
      metalness: 0.15,
    });
    disposableMats.push(palmMat, cuffMat);

    // Sculpted multi-volume realistic palm
    const palmCore = new THREE.Mesh(sphereGeo, palmMat);
    const thenarPad = new THREE.Mesh(sphereGeo, palmMat);
    const hypothenarPad = new THREE.Mesh(sphereGeo, palmMat);
    const wristMesh = new THREE.Mesh(sphereGeo, palmMat);
    const forearmMesh = new THREE.Mesh(cuffGeo, palmMat);
    const wristBand = new THREE.Mesh(bandGeo, cuffMat);

    const metacarpalRibs: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const rib = new THREE.Mesh(palmBoneGeo, palmMat);
      metacarpalRibs.push(rib);
      group.add(rib);
    }
    group.add(palmCore, thenarPad, hypothenarPad, wristMesh, forearmMesh, wristBand);

    const fingers = {} as Record<PhysicalFinger, RealisticFingerRig>;
    for (const key of FINGER_KEYS) {
      const skinMat = new THREE.MeshStandardMaterial({
        color: SKIN_HEX,
        emissive: SKIN_WARM_EMISSIVE,
        emissiveIntensity: 0.18,
        roughness: 0.54,
        metalness: 0.02,
      });
      const nailMat = new THREE.MeshStandardMaterial({
        color: NAIL_HEX,
        emissive: 0x261510,
        emissiveIntensity: 0.12,
        roughness: 0.22,
        metalness: 0.05,
      });
      const ringMat = new THREE.MeshStandardMaterial({
        color: side === 'R' ? 0x22d3ee : 0xd946ef,
        emissive: side === 'R' ? 0x22d3ee : 0xd946ef,
        emissiveIntensity: 1.0,
        roughness: 0.18,
      });
      disposableMats.push(skinMat, nailMat, ringMat);

      const knuckle = new THREE.Mesh(sphereGeo, skinMat);
      const seg1 = new THREE.Mesh(taperedProxGeo, skinMat);
      const pip = new THREE.Mesh(sphereGeo, skinMat);
      const seg2 = new THREE.Mesh(taperedMidGeo, skinMat);
      const dip = new THREE.Mesh(sphereGeo, skinMat);
      const seg3 = new THREE.Mesh(taperedDistGeo, skinMat);
      const tipPad = new THREE.Mesh(sphereGeo, skinMat);
      const nail = new THREE.Mesh(nailGeo, nailMat);
      const activeRing = new THREE.Mesh(activeRingGeo, ringMat);
      activeRing.visible = false;

      group.add(knuckle, seg1, pip, seg2, dip, seg3, tipPad, nail, activeRing);

      fingers[key] = {
        knuckle,
        seg1,
        pip,
        seg2,
        dip,
        seg3,
        tipPad,
        nail,
        activeRing,
        skinMat,
        nailMat,
        ringMat,
      };
    }

    root.add(group);
    return {
      group,
      palmMat,
      cuffMat,
      palmCore,
      metacarpalRibs,
      thenarPad,
      hypothenarPad,
      wristMesh,
      forearmMesh,
      wristBand,
      fingers,
    };
  };

  const left = buildHand('L');
  const right = buildHand('R');

  // Sleek glowing 3D motion trail & arrow for active finger trajectory
  const trailGeo = new THREE.CylinderGeometry(0.036, 0.036, 1, 10);
  const trailMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });
  const trailMesh = new THREE.Mesh(trailGeo, trailMat);
  trailMesh.visible = false;
  root.add(trailMesh);

  const arrowGroup = new THREE.Group();
  const arrowMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.95,
    roughness: 0.18,
  });
  disposableMats.push(trailMat, arrowMat);
  const shaftGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.68, 12);
  const headGeo = new THREE.ConeGeometry(0.165, 0.36, 14);
  const shaft = new THREE.Mesh(shaftGeo, arrowMat);
  const head = new THREE.Mesh(headGeo, arrowMat);
  head.position.y = 0.5;
  arrowGroup.add(shaft, head);
  arrowGroup.visible = false;
  root.add(arrowGroup);

  return {
    root,
    left,
    right,
    arrowGroup,
    arrowMat,
    trailMesh,
    trailMat,
    dispose: () => {
      taperedProxGeo.dispose();
      taperedMidGeo.dispose();
      taperedDistGeo.dispose();
      palmBoneGeo.dispose();
      sphereGeo.dispose();
      nailGeo.dispose();
      cuffGeo.dispose();
      bandGeo.dispose();
      activeRingGeo.dispose();
      trailGeo.dispose();
      shaftGeo.dispose();
      headGeo.dispose();
      disposableMats.forEach((m) => m.dispose());
    },
  };
}

function posePalmAndWrist(handRig: RealisticHandRig, side: 'L' | 'R', layout: ScaledHandLayout): void {
  const sign = side === 'R' ? 1 : -1;
  const { sL, sW, wristPos, forearmEnd, palmCenter, knuckles } = layout;

  // Orient palm plane cleanly between wrist and middle knuckle
  const palmDir = knuckles.middle.clone().sub(wristPos).normalize();
  const palmUp = knuckles.index.clone().sub(knuckles.pinky).normalize();
  const palmOut = new THREE.Vector3().crossVectors(palmUp, palmDir).normalize();
  if (palmOut.x * sign < 0) palmOut.negate();
  const orthoUp = new THREE.Vector3().crossVectors(palmDir, palmOut).normalize();
  const palmBasis = new THREE.Matrix4().makeBasis(palmOut, palmDir, orthoUp);

  // Main sculpted palm pillow (exact human proportions: ~24mm thick × ~88mm long × ~80mm wide)
  handRig.palmCore.position.copy(palmCenter);
  handRig.palmCore.quaternion.setFromRotationMatrix(palmBasis);
  handRig.palmCore.scale.set(
    12.5 * sW * MM_TO_THREE,
    42.0 * sL * MM_TO_THREE,
    36.0 * sW * MM_TO_THREE
  );

  // 4 organic metacarpal bridges connecting wrist heel cleanly into each knuckle
  const fourFingers: PhysicalFinger[] = ['index', 'middle', 'ring', 'pinky'];
  const ribWidths = [10.0, 10.5, 9.8, 8.8];
  fourFingers.forEach((fk, idx) => {
    const start = wristPos.clone().addScaledVector(orthoUp, (1.5 - idx) * 11 * sW * MM_TO_THREE);
    positionTaperedSegment(handRig.metacarpalRibs[idx], start, knuckles[fk], ribWidths[idx] * sW * MM_TO_THREE);
  });

  // Plump Thenar Eminence (thumb muscle pad smoothly uniting palm & thumb base!)
  const thenarPos = wristPos.clone().lerp(knuckles.thumb, 0.58);
  thenarPos.addScaledVector(palmOut, -4 * sW * MM_TO_THREE);
  handRig.thenarPad.position.copy(thenarPos);
  handRig.thenarPad.quaternion.setFromRotationMatrix(palmBasis);
  handRig.thenarPad.scale.set(
    13.5 * sW * MM_TO_THREE,
    24.0 * sL * MM_TO_THREE,
    17.5 * sW * MM_TO_THREE
  );

  // Hypothenar cushion (pinky-side heel of palm)
  const hypoPos = wristPos.clone().lerp(knuckles.pinky, 0.52);
  handRig.hypothenarPad.position.copy(hypoPos);
  handRig.hypothenarPad.quaternion.setFromRotationMatrix(palmBasis);
  handRig.hypothenarPad.scale.set(
    11.5 * sW * MM_TO_THREE,
    26.0 * sL * MM_TO_THREE,
    14.5 * sW * MM_TO_THREE
  );

  // Sculpted Wrist & Short Tapered Forearm Stub
  const wristRadius = 21.5 * sW * MM_TO_THREE;
  handRig.wristMesh.position.copy(wristPos);
  handRig.wristMesh.quaternion.setFromRotationMatrix(palmBasis);
  handRig.wristMesh.scale.set(wristRadius * 0.72, wristRadius * 0.88, wristRadius * 1.18);

  const armDir = forearmEnd.clone().sub(wristPos);
  const armLen = Math.max(0.2, armDir.length());
  handRig.forearmMesh.position.copy(wristPos).lerp(forearmEnd, 0.5);
  handRig.forearmMesh.quaternion.setFromUnitVectors(UP_AXIS, armDir.clone().normalize());
  handRig.forearmMesh.scale.set(wristRadius * 0.82, armLen, wristRadius * 1.06);

  // Subtle sporty wrist cuff band (Left = violet, Right = cyan) right at wrist crease
  const bandPos = wristPos.clone().lerp(forearmEnd, 0.25);
  handRig.wristBand.position.copy(bandPos);
  handRig.wristBand.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), armDir.clone().normalize());
  handRig.wristBand.scale.set(wristRadius * 0.94, wristRadius * 1.06, wristRadius * 0.7);
}

function gripToWristAngleX(grip: WristGrip): number {
  if (grip === 'thumb-top') return -0.56;
  if (grip === 'thumb-bottom') return 0.56;
  return 0;
}

/**
 * Exact 3D real-millimeter fingertip sweep trajectories around the 55.5 mm WRM V11!
 */
function getFinger3DTrajectory(
  step: MoveExecutionStep,
  side: 'L' | 'R',
  finger: PhysicalFinger,
  layout: ScaledHandLayout
): { from: THREE.Vector3; to: THREE.Vector3 } {
  const b = step.base;
  const amt = step.amount;
  const rMm = BASE_FINGER_MM[finger].r3 * layout.sW;
  const surf = CUBE_HALF_MM + rMm * 0.86;

  if (b === 'U' || b === 'u') {
    if (amt === 1) {
      if (side === 'L' && finger === 'index') {
        // Push U (Left Index pushes UFL backward!)
        return { from: mmVec(-20, 20, surf), to: mmVec(-26, 20, 6) };
      }
      if (step.motion === 'pull' && side === 'R' && finger === 'index') {
        // Pinch U (Right Index hooks UFR and pulls left!)
        return { from: mmVec(21, 20, surf), to: mmVec(-2, 20, surf + 2) };
      }
      return { from: mmVec(21, 20, -surf), to: mmVec(-5, 20, -(surf + 2)) };
    }
    if (amt === 3) {
      if (side === 'R' && finger === 'index') {
        return { from: mmVec(20, 20, surf), to: mmVec(26, 20, 6) };
      }
      return { from: mmVec(-21, 20, -surf), to: mmVec(5, 20, -(surf + 2)) };
    }
    // U2 Double-Flick (Index -> Middle rapid sweep across U-back!)
    const sign = side === 'R' ? 1 : -1;
    const yMm = finger === 'middle' ? 17.5 : 21.5;
    return { from: mmVec(sign * 21.5, yMm, -surf), to: mmVec(-sign * 6.5, yMm, -(surf + 2.5)) };
  }

  if (b === 'F' || b === 'f') {
    if (amt === 1) {
      return { from: mmVec(19.5, 23, surf), to: mmVec(23.5, -1, surf + 2) };
    }
    if (amt === 3) {
      if (side === 'R' && finger === 'thumb') {
        return { from: mmVec(17.5, -17, surf), to: mmVec(20, 9, surf + 1.5) };
      }
      return { from: mmVec(-19.5, 23, surf), to: mmVec(-23.5, -1, surf + 2) };
    }
    return { from: mmVec(19.5, 23, surf), to: mmVec(22, -7, surf + 2) };
  }

  if (b === 'D' || b === 'd') {
    if (amt === 1) {
      return { from: mmVec(-21, -20, -surf), to: mmVec(4, -20, -(surf + 2)) };
    }
    return { from: mmVec(-21, -20, -surf), to: mmVec(1, -20, -(surf + 2)) };
  }

  if (b === 'M') {
    if (amt === 1) {
      return { from: mmVec(-2, 21, -surf), to: mmVec(-2, -4, -(surf + 2)) };
    }
    return { from: mmVec(-2, -21, -surf), to: mmVec(-1, 5, -(surf + 2)) };
  }

  if (b === 'S') {
    const sign = side === 'R' ? 1 : -1;
    return { from: mmVec(sign * (surf - 2), 22, 1), to: mmVec(sign * (surf + 1), -4, 1) };
  }

  if (b === 'B' || b === 'b') {
    const sign = side === 'R' ? 1 : -1;
    return { from: mmVec(sign * 20, 21, -surf), to: mmVec(sign * 23, -3, -(surf + 1.5)) };
  }

  const rest = layout.restTips[finger];
  return { from: rest.clone(), to: rest.clone().add(new THREE.Vector3(0, 0.25, 0)) };
}

function applyMaterialOpacity(mat: THREE.MeshStandardMaterial, opacity: number): void {
  const isTranslucent = opacity < 0.99;
  if (mat.transparent !== isTranslucent) {
    mat.transparent = isTranslucent;
    mat.needsUpdate = true;
  }
  mat.opacity = opacity;
}

/**
 * Updates both realistic anatomical 3D hands for current `handDimensions`, `handsOpacity`,
 * active `step`, and animation progress `t ∈ [0..1]`.
 */
function updateHands3DFrame(
  hands: Hands3DSystem,
  step: MoveExecutionStep | null,
  dim: HandDimensionsMm,
  handsOpacity: number,
  t: number
): void {
  const clamped = Math.max(0, Math.min(1, t));
  const ease = 1 - Math.pow(1 - clamped, 3);

  const lStartX = step ? gripToWristAngleX(step.leftGripBefore) : 0;
  const lEndX = step ? gripToWristAngleX(step.leftGripAfter) : 0;
  const rStartX = step ? gripToWristAngleX(step.rightGripBefore) : 0;
  const rEndX = step ? gripToWristAngleX(step.rightGripAfter) : 0;

  hands.left.group.rotation.set(lStartX + (lEndX - lStartX) * ease, 0, 0);
  hands.right.group.rotation.set(rStartX + (rEndX - rStartX) * ease, 0, 0);

  let arrowPlaced = false;

  (['L', 'R'] as const).forEach((side) => {
    const handRig = side === 'L' ? hands.left : hands.right;
    const layout = computeHandLayout(side, dim);
    posePalmAndWrist(handRig, side, layout);

    const activeHex = step?.isRegrip ? 0xfbbf24 : side === 'R' ? 0x22d3ee : 0xd946ef;
    const sideSpecs = step ? step.activeFingers.filter((a) => a.hand === side) : [];
    const wristActive = sideSpecs.some((a) => a.finger === 'wrist');

    // Keep palm natural human skin; add soft warm highlight tint only when wrist turns!
    handRig.palmMat.color.setHex(SKIN_PALM_HEX);
    handRig.palmMat.emissive.setHex(wristActive ? activeHex : SKIN_WARM_EMISSIVE);
    handRig.palmMat.emissiveIntensity = wristActive ? 0.28 : 0.18;
    applyMaterialOpacity(handRig.palmMat, handsOpacity);

    handRig.cuffMat.color.setHex(wristActive ? activeHex : side === 'R' ? 0x0ea5e9 : 0x8b5cf6);
    handRig.cuffMat.emissive.setHex(wristActive ? activeHex : side === 'R' ? 0x0284c7 : 0x6d28d9);
    handRig.cuffMat.emissiveIntensity = wristActive ? 0.95 : 0.35;
    applyMaterialOpacity(handRig.cuffMat, Math.min(1, handsOpacity + 0.2));

    for (const key of FINGER_KEYS) {
      const fRig = handRig.fingers[key];
      const spec = sideSpecs.find((a) => a.finger === key);

      applyMaterialOpacity(fRig.skinMat, handsOpacity);
      applyMaterialOpacity(fRig.nailMat, Math.min(1, handsOpacity + 0.15));

      if (spec && step) {
        let localT = ease;
        let isCurrentlyFlicking = true;
        if (spec.order === 1) {
          localT = Math.min(1, clamped / 0.52);
          isCurrentlyFlicking = clamped <= 0.62;
        } else if (spec.order === 2) {
          localT = Math.max(0, Math.min(1, (clamped - 0.45) / 0.55));
          isCurrentlyFlicking = clamped >= 0.42;
        }

        const traj = getFinger3DTrajectory(step, side, key, layout);
        const curTip = traj.from.clone().lerp(traj.to, localT);
        poseRealisticFinger(
          fRig,
          side,
          key,
          layout.knuckles[key],
          curTip,
          layout.metrics[key],
          isCurrentlyFlicking
        );

        // Keep lifelike skin visible while adding a clean subtle active highlight + glowing neon fingertip ring!
        fRig.skinMat.color.setHex(SKIN_HEX);
        fRig.skinMat.emissive.setHex(activeHex);
        fRig.skinMat.emissiveIntensity = isCurrentlyFlicking ? 0.22 : 0.12;
        fRig.ringMat.color.setHex(activeHex);
        fRig.ringMat.emissive.setHex(activeHex);

        if (!arrowPlaced && isCurrentlyFlicking) {
          const dir = traj.to.clone().sub(traj.from);
          if (dir.lengthSq() > 0.04) {
            const pFrom = traj.from.clone().multiplyScalar(1.12);
            const pTo = traj.to.clone().multiplyScalar(1.12);
            positionTaperedSegment(hands.trailMesh, pFrom, pTo, 1.0);
            hands.trailMat.color.setHex(activeHex);
            hands.trailMat.emissive.setHex(activeHex);
            hands.trailMesh.visible = true;

            const arrowPos = pFrom.clone().lerp(pTo, 0.58);
            arrowPos.y += 0.34;
            hands.arrowGroup.position.copy(arrowPos);
            hands.arrowGroup.quaternion.setFromUnitVectors(UP_AXIS, dir.normalize());
            hands.arrowMat.color.setHex(activeHex);
            hands.arrowMat.emissive.setHex(activeHex);
            hands.arrowGroup.visible = true;
            arrowPlaced = true;
          }
        }
      } else {
        poseRealisticFinger(
          fRig,
          side,
          key,
          layout.knuckles[key],
          layout.restTips[key],
          layout.metrics[key],
          false
        );
        fRig.skinMat.color.setHex(SKIN_HEX);
        fRig.skinMat.emissive.setHex(SKIN_WARM_EMISSIVE);
        fRig.skinMat.emissiveIntensity = 0.18;
      }
    }

    if (wristActive && step && !arrowPlaced) {
      const sign = side === 'R' ? 1 : -1;
      const goingUp = step.motion === 'wrist-up';
      const dir = new THREE.Vector3(0, goingUp ? 1 : -1, 0);
      hands.arrowGroup.position.set(sign * (2.6 + 0.6 * layout.sL), 1.15, 0.65);
      hands.arrowGroup.quaternion.setFromUnitVectors(UP_AXIS, dir);
      hands.arrowMat.color.setHex(activeHex);
      hands.arrowMat.emissive.setHex(activeHex);
      hands.arrowGroup.visible = true;
      hands.trailMesh.visible = false;
      arrowPlaced = true;
    }
  });

  if (!arrowPlaced) {
    hands.arrowGroup.visible = false;
    hands.trailMesh.visible = false;
  }
}

function computeCameraZ(aspect: number, withHands: boolean, handLengthMm: number): number {
  if (!withHands) {
    const safeA = Math.max(0.7, aspect);
    return safeA < 1.1 ? 8.6 * (1.1 / safeA) : 8.6;
  }
  // Keep 55.5mm WRM V11 cube a CONSTANT visual reference size across XS..L so user immediately sees
  // their hand growing/shrinking relative to the cube! Gently pull back only for extra-large XL hands (>202mm).
  const xlPullback = Math.max(0, (handLengthMm - 202) / 30) * 1.4;
  const baseZ = 13.8 + xlPullback;
  const safeAspect = Math.max(0.72, aspect);
  return safeAspect < 1.24 ? baseZ * (1.24 / safeAspect) : baseZ;
}

export const Cube3D: React.FC<Cube3DProps> = ({
  stickers,
  activeMove = null,
  animationDurationMs = 260,
  className = '',
  height = 320,
  interactive = true,
  viewPreset = null,
  show3DHands = false,
  handDimensions = DEFAULT_HAND_DIMENSIONS,
  handsOpacity = 1.0,
  fingerStep = null,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stickerMeshesRef = useRef<THREE.Mesh[]>([]);
  const cubieGroupsRef = useRef<Array<{ group: THREE.Group; pos: [number, number, number] }>>([]);
  const pivotRef = useRef<THREE.Group | null>(null);
  const cubeRootRef = useRef<THREE.Group | null>(null);
  const handsRef = useRef<Hands3DSystem | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const show3DHandsRef = useRef<boolean>(show3DHands);
  show3DHandsRef.current = show3DHands;
  const handDimRef = useRef<HandDimensionsMm>(handDimensions);
  handDimRef.current = handDimensions;
  const handsOpacityRef = useRef<number>(handsOpacity);
  handsOpacityRef.current = handsOpacity;
  const lastNonceRef = useRef<number>(-1);
  const fingerStepRef = useRef<MoveExecutionStep | null>(fingerStep);
  fingerStepRef.current = fingerStep;

  const initRotX = show3DHands ? 0.42 : 0.48;
  const initRotY = show3DHands ? -0.32 : -0.62;
  const orbitRef = useRef({ rotX: initRotX, rotY: initRotY, targetX: initRotX, targetY: initRotY });

  const animStateRef = useRef<{
    running: boolean;
    startTime: number; // -1 = latch on first RAF frame (eliminates negative elapsed backwards-snap blur!)
    duration: number;
    spec: MoveAnimSpec | null;
    attached: THREE.Group[];
    finalStickers: ColorCode[] | null;
  }>({
    running: false,
    startTime: -1,
    duration: 240,
    spec: null,
    attached: [],
    finalStickers: null,
  });

  const applyStickersToMeshes = (cols: ColorCode[]) => {
    const meshes = stickerMeshesRef.current;
    if (meshes.length !== 54) return;
    for (let i = 0; i < 54; i++) {
      const mat = meshes[i].material as THREE.MeshStandardMaterial;
      const meta = COLORS[cols[i]] ?? COLORS.W;
      mat.color.set(meta.hex);
    }
  };

  // Setup Three.js scene once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    const initW = Math.max(120, el.clientWidth || 320);
    const initH = Math.max(120, el.clientHeight || height);
    const aspect = initW / initH;
    const camera = new THREE.PerspectiveCamera(34, aspect, 0.1, 120);
    camera.position.set(
      0,
      show3DHandsRef.current ? -0.28 : 0,
      computeCameraZ(aspect, show3DHandsRef.current, handDimRef.current.lengthMm)
    );
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH, false);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    // Warm studio 3-point lighting for natural human skin & glossy WRM V11 UV-coated tiles
    const ambient = new THREE.AmbientLight(0xfff5ee, 0.88);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xfffaf5, 0.95);
    keyLight.position.set(6, 9, 10);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.48);
    fillLight.position.set(-8, 4, 6);
    scene.add(fillLight);
    const rimLight = new THREE.DirectionalLight(0xfde68a, 0.36);
    rimLight.position.set(0, -4, -9);
    scene.add(rimLight);

    const orbitGroup = new THREE.Group();
    scene.add(orbitGroup);

    const cubeRoot = new THREE.Group();
    orbitGroup.add(cubeRoot);
    cubeRootRef.current = cubeRoot;

    // Solid dark matte internal speedcube core sphere: eliminates hollow gaps at 45° mid-turn!
    const coreGeo = new THREE.SphereGeometry(1.16, 20, 20);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x090c12,
      roughness: 0.72,
      metalness: 0.1,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    cubeRoot.add(coreMesh);

    const pivot = new THREE.Group();
    cubeRoot.add(pivot);
    pivotRef.current = pivot;

    // Lifelike real-scale 3D Human Hands attached inside orbitGroup so user orbits cube + hands together!
    const hands = createHands3DSystem();
    hands.root.visible = show3DHandsRef.current;
    if (show3DHandsRef.current) {
      updateHands3DFrame(hands, fingerStepRef.current, handDimRef.current, handsOpacityRef.current, 0.72);
    }
    orbitGroup.add(hands.root);
    handsRef.current = hands;

    // Build 26 WRM V11 cubies (3.0 units = 55.5 mm, 1 cubie = 18.5 mm)
    const bodyGeo = new THREE.BoxGeometry(0.945, 0.945, 0.945);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x0e1218,
      roughness: 0.38,
      metalness: 0.12,
    });
    const stickerGeo = createRoundedStickerGeometry(0.835, 0.125);

    const cubieMap = new Map<string, THREE.Group>();
    const cubieList: Array<{ group: THREE.Group; pos: [number, number, number] }> = [];

    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          if (x === 0 && y === 0 && z === 0) continue;
          const g = new THREE.Group();
          g.position.set(x, y, z);
          const body = new THREE.Mesh(bodyGeo, bodyMat);
          g.add(body);
          cubeRoot.add(g);
          cubieMap.set(`${x},${y},${z}`, g);
          cubieList.push({ group: g, pos: [x, y, z] });
        }
      }
    }
    cubieGroupsRef.current = cubieList;

    // Attach 54 glossy UV-coated tiles to their exact cubies
    const meshes: THREE.Mesh[] = new Array(54);
    for (const sc of STICKER_COORDS) {
      const cubie = cubieMap.get(`${sc.pos[0]},${sc.pos[1]},${sc.pos[2]}`)!;
      const mat = new THREE.MeshStandardMaterial({
        color: COLORS[stickers[sc.index]]?.hex ?? '#ffffff',
        roughness: 0.18,
        metalness: 0.05,
      });
      const mesh = new THREE.Mesh(stickerGeo, mat);
      const offset = 0.48;
      mesh.position.set(sc.normal[0] * offset, sc.normal[1] * offset, sc.normal[2] * offset);

      if (sc.normal[0] === 1) mesh.rotation.y = Math.PI / 2;
      else if (sc.normal[0] === -1) mesh.rotation.y = -Math.PI / 2;
      else if (sc.normal[1] === 1) mesh.rotation.x = -Math.PI / 2;
      else if (sc.normal[1] === -1) mesh.rotation.x = Math.PI / 2;
      else if (sc.normal[2] === -1) mesh.rotation.y = Math.PI;

      cubie.add(mesh);
      meshes[sc.index] = mesh;
    }
    stickerMeshesRef.current = meshes;

    // Pointer orbit controls
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (!interactive) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      orbitRef.current.targetY += dx * 0.011;
      orbitRef.current.targetX = Math.max(-1.45, Math.min(1.45, orbitRef.current.targetX + dy * 0.011));
    };
    const onPointerUp = () => {
      dragging = false;
    };

    const dom = renderer.domElement;
    dom.style.touchAction = 'none';
    dom.style.cursor = interactive ? 'grab' : 'default';
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    // Crisp Retina ResizeObserver with real-scale hand framing
    const ro = new ResizeObserver(() => {
      if (!el) return;
      const w = el.clientWidth;
      const h = el.clientHeight || height;
      if (w > 0 && h > 0) {
        const nextAspect = w / h;
        camera.aspect = nextAspect;
        camera.position.z = computeCameraZ(
          nextAspect,
          show3DHandsRef.current,
          handDimRef.current.lengthMm
        );
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h, false);
      }
    });
    ro.observe(el);

    // Render loop
    let rafId = 0;
    const render = (now: number) => {
      rafId = requestAnimationFrame(render);

      const o = orbitRef.current;
      o.rotX += (o.targetX - o.rotX) * 0.16;
      o.rotY += (o.targetY - o.rotY) * 0.16;
      orbitGroup.rotation.set(o.rotX, o.rotY, 0);

      const anim = animStateRef.current;
      if (anim.running && anim.spec && pivotRef.current && cubeRootRef.current) {
        if (anim.startTime < 0) anim.startTime = now;
        const elapsed = Math.max(0, now - anim.startTime);
        const t = Math.min(1, elapsed / anim.duration);
        const eased = 1 - Math.pow(1 - t, 3);
        pivotRef.current.setRotationFromAxisAngle(anim.spec.axis, anim.spec.angle * eased);

        if (handsRef.current && handsRef.current.root.visible) {
          updateHands3DFrame(
            handsRef.current,
            fingerStepRef.current,
            handDimRef.current,
            handsOpacityRef.current,
            t
          );
        }

        if (t >= 1) {
          pivotRef.current.rotation.set(0, 0, 0);
          pivotRef.current.quaternion.identity();
          for (const g of anim.attached) {
            cubeRootRef.current.add(g);
            const orig = cubieGroupsRef.current.find((c) => c.group === g);
            if (orig) {
              g.position.set(orig.pos[0], orig.pos[1], orig.pos[2]);
              g.rotation.set(0, 0, 0);
              g.quaternion.identity();
            }
          }
          anim.attached = [];
          anim.running = false;
          anim.spec = null;
          anim.startTime = -1;
          if (anim.finalStickers) {
            applyStickersToMeshes(anim.finalStickers);
            anim.finalStickers = null;
          }
        }
      } else if (handsRef.current && handsRef.current.root.visible) {
        updateHands3DFrame(
          handsRef.current,
          fingerStepRef.current,
          handDimRef.current,
          handsOpacityRef.current,
          0.72
        );
      }

      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      coreGeo.dispose();
      coreMat.dispose();
      bodyGeo.dispose();
      bodyMat.dispose();
      stickerGeo.dispose();
      hands.dispose();
      meshes.forEach((m) => (m.material as THREE.Material).dispose());
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dynamically update 3D hands visibility, real-world mm dimensions, X-Ray opacity, and camera framing
  useEffect(() => {
    if (handsRef.current) {
      handsRef.current.root.visible = show3DHands;
      if (show3DHands) {
        updateHands3DFrame(handsRef.current, fingerStepRef.current, handDimensions, handsOpacity, 0.72);
      }
    }
    if (cameraRef.current) {
      cameraRef.current.position.y = show3DHands ? -0.28 : 0;
      cameraRef.current.position.z = computeCameraZ(
        cameraRef.current.aspect,
        show3DHands,
        handDimensions.lengthMm
      );
      cameraRef.current.updateProjectionMatrix();
    }
  }, [show3DHands, fingerStep, handDimensions, handsOpacity]);

  // View presets
  useEffect(() => {
    if (!viewPreset) return;
    if (viewPreset === 'hands') {
      orbitRef.current.targetX = 0.42;
      orbitRef.current.targetY = -0.32;
    } else if (viewPreset === 'cfop') {
      orbitRef.current.targetX = 0.48;
      orbitRef.current.targetY = -0.62;
    } else if (viewPreset === 'top') {
      orbitRef.current.targetX = 1.24;
      orbitRef.current.targetY = 0;
    } else if (viewPreset === 'bottom') {
      orbitRef.current.targetX = -1.12;
      orbitRef.current.targetY = -0.32;
    } else if (viewPreset === 'back') {
      orbitRef.current.targetX = 0.36;
      orbitRef.current.targetY = 2.78;
    }
  }, [viewPreset]);

  // Update stickers & trigger crisp non-overlapping turn animation ONLY on fresh `activeMove.nonce`!
  useEffect(() => {
    const anim = animStateRef.current;
    if (anim.running && pivotRef.current && cubeRootRef.current) {
      pivotRef.current.rotation.set(0, 0, 0);
      pivotRef.current.quaternion.identity();
      for (const g of anim.attached) {
        cubeRootRef.current.add(g);
        const orig = cubieGroupsRef.current.find((c) => c.group === g);
        if (orig) {
          g.position.set(orig.pos[0], orig.pos[1], orig.pos[2]);
          g.rotation.set(0, 0, 0);
          g.quaternion.identity();
        }
      }
      anim.attached = [];
      anim.running = false;
      anim.spec = null;
      anim.startTime = -1;
    }

    const isFreshMove = Boolean(activeMove && activeMove.move && activeMove.nonce !== lastNonceRef.current);

    if (isFreshMove && activeMove && pivotRef.current && cubeRootRef.current) {
      const parsed = parseAlg(activeMove.move);
      if (parsed.length === 1) {
        lastNonceRef.current = activeMove.nonce;
        const inv = new CubeState(stickers).applyMove(
          parsed[0].base,
          ((4 - parsed[0].amount) % 4) as 1 | 2 | 3
        );
        applyStickersToMeshes(inv.stickers);

        const spec = getMoveAnimSpec(parsed[0]);
        const attached: THREE.Group[] = [];
        pivotRef.current.rotation.set(0, 0, 0);
        pivotRef.current.quaternion.identity();
        for (const c of cubieGroupsRef.current) {
          if (spec.filter(c.pos[0], c.pos[1], c.pos[2])) {
            pivotRef.current.add(c.group);
            attached.push(c.group);
          }
        }
        anim.running = true;
        anim.startTime = -1;
        anim.duration = Math.max(120, animationDurationMs);
        anim.spec = spec;
        anim.attached = attached;
        anim.finalStickers = stickers.slice();
        return;
      }
    }

    applyStickersToMeshes(stickers);
  }, [stickers, activeMove, animationDurationMs]);

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className={`w-full select-none ${className}`}
      aria-label="3D Rubik Cube Viewer"
    />
  );
};
