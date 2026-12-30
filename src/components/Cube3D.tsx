import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CubeState, getStickerCoords, parseAlg } from '../cube/cubeState';
import type { BaseMove, ParsedMove } from '../cube/cubeState';
import { COLORS } from '../cube/types';
import type { ColorCode } from '../cube/types';
import type { FingerId, MoveExecutionStep, WristGrip } from '../data/fingertricks';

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
  /** When true, renders articulated 3D Left & Right hands gripping and flicking the cube! */
  show3DHands?: boolean;
  /** Active fingertrick execution step synced with `activeMove` for 3D finger animations */
  fingerStep?: MoveExecutionStep | null;
}

const STICKER_COORDS = getStickerCoords();

function createRoundedStickerGeometry(size: number, radius: number): THREE.ShapeGeometry {
  const s = size / 2;
  const r = Math.min(radius, s * 0.4);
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
  return new THREE.ShapeGeometry(shape, 5);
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
// ARTICULATED 3D HANDS & 10-FINGER RIG (Opaque crisp geometry, zero Z-blur!)
// ============================================================================
type PhysicalFinger = Exclude<FingerId, 'wrist'>;

interface Finger3DRig {
  basePos: THREE.Vector3;
  restTip: THREE.Vector3;
  seg1: THREE.Mesh;
  seg2: THREE.Mesh;
  knuckle: THREE.Mesh;
  joint: THREE.Mesh;
  tipOrb: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  tipMat: THREE.MeshStandardMaterial;
}

interface Hand3DRig {
  group: THREE.Group;
  palm: THREE.Mesh;
  cuff: THREE.Mesh;
  palmMat: THREE.MeshStandardMaterial;
  cuffMat: THREE.MeshStandardMaterial;
  fingers: Record<PhysicalFinger, Finger3DRig>;
}

interface Hands3DSystem {
  root: THREE.Group;
  left: Hand3DRig;
  right: Hand3DRig;
  arrowGroup: THREE.Group;
  arrowMat: THREE.MeshStandardMaterial;
  trailMesh: THREE.Mesh;
  trailMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

const FINGER_KEYS: PhysicalFinger[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const UP_AXIS = new THREE.Vector3(0, 1, 0);

function positionCylinderBetween(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const dir = b.clone().sub(a);
  const len = Math.max(0.05, dir.length());
  mesh.position.copy(mid);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(UP_AXIS, dir.normalize());
}

/**
 * Poses a 2-segment articulated 3D finger from knuckle `base` to dynamic fingertip `tip`
 * with natural outward anatomical arch so fingers wrap cleanly around the 3x3 cube corners.
 */
function poseFinger3D(rig: Finger3DRig, side: 'L' | 'R', tip: THREE.Vector3): void {
  const sign = side === 'R' ? 1 : -1;
  const base = rig.basePos;
  const mid = base.clone().lerp(tip, 0.52);
  mid.x += sign * 0.28;
  mid.y += 0.1;

  rig.knuckle.position.copy(base);
  positionCylinderBetween(rig.seg1, base, mid);
  positionCylinderBetween(rig.seg2, mid, tip);
  rig.joint.position.copy(mid);
  rig.tipOrb.position.copy(tip);
}

function createHands3DSystem(): Hands3DSystem {
  const root = new THREE.Group();

  const unitCylGeo = new THREE.CylinderGeometry(0.105, 0.122, 1, 14);
  const knuckleGeo = new THREE.SphereGeometry(0.135, 12, 12);
  const jointGeo = new THREE.SphereGeometry(0.118, 12, 12);
  const tipGeo = new THREE.SphereGeometry(0.155, 16, 16);
  const palmGeo = new THREE.CapsuleGeometry(0.46, 0.82, 8, 16);
  const cuffGeo = new THREE.CylinderGeometry(0.32, 0.36, 0.42, 16);

  const disposableMats: THREE.Material[] = [];

  const buildHand = (side: 'L' | 'R'): Hand3DRig => {
    const sign = side === 'R' ? 1 : -1;
    const group = new THREE.Group();

    const palmMat = new THREE.MeshStandardMaterial({
      color: side === 'R' ? 0x0c4a6e : 0x3b1f6e,
      emissive: side === 'R' ? 0x0369a1 : 0x5b21b6,
      emissiveIntensity: 0.22,
      roughness: 0.42,
      metalness: 0.18,
    });
    const cuffMat = new THREE.MeshStandardMaterial({
      color: side === 'R' ? 0x0284c7 : 0x7c3aed,
      emissive: side === 'R' ? 0x0284c7 : 0x7c3aed,
      emissiveIntensity: 0.28,
      roughness: 0.35,
      metalness: 0.25,
    });
    disposableMats.push(palmMat, cuffMat);

    // Sculpted palm positioned cleanly on the side flank (never blocks Front/Top stickers!)
    const palm = new THREE.Mesh(palmGeo, palmMat);
    palm.scale.set(0.56, 1.0, 1.25);
    palm.position.set(sign * 2.34, -0.38, -0.26);
    palm.rotation.z = sign * 0.16;
    group.add(palm);

    // Glowing wrist cuff below palm
    const cuff = new THREE.Mesh(cuffGeo, cuffMat);
    cuff.position.set(sign * 2.52, -1.26, -0.24);
    cuff.rotation.z = sign * 0.26;
    group.add(cuff);

    // Home Grip 3D anchor coordinates around the 3x3 cube ([-1.5, +1.5]^3):
    // Thumb rests on Front lower face (F), Index perches behind top corner (UBR/UBL),
    // Middle behind mid-back, Ring behind bottom-back (DBR/DBL), Pinky stabilizes lower corner!
    const anchors: Record<PhysicalFinger, { base: [number, number, number]; tip: [number, number, number] }> = {
      thumb: {
        base: [sign * 2.16, -0.36, 0.34],
        tip: [sign * 0.92, -0.24, 1.68],
      },
      index: {
        base: [sign * 2.18, 0.44, -0.44],
        tip: [sign * 1.15, 1.16, -1.62],
      },
      middle: {
        base: [sign * 2.22, 0.04, -0.62],
        tip: [sign * 1.18, 0.16, -1.68],
      },
      ring: {
        base: [sign * 2.18, -0.44, -0.58],
        tip: [sign * 1.14, -1.0, -1.64],
      },
      pinky: {
        base: [sign * 2.14, -0.88, -0.42],
        tip: [sign * 1.28, -1.46, -1.24],
      },
    };

    const fingers = {} as Record<PhysicalFinger, Finger3DRig>;
    for (const key of FINGER_KEYS) {
      const mat = new THREE.MeshStandardMaterial({
        color: side === 'R' ? 0x38bdf8 : 0xa78bfa,
        emissive: side === 'R' ? 0x0284c7 : 0x6d28d9,
        emissiveIntensity: 0.18,
        roughness: 0.32,
        metalness: 0.12,
      });
      const tipMat = new THREE.MeshStandardMaterial({
        color: side === 'R' ? 0xbae6fd : 0xe9d5ff,
        emissive: side === 'R' ? 0x38bdf8 : 0xa78bfa,
        emissiveIntensity: 0.35,
        roughness: 0.2,
        metalness: 0.08,
      });
      disposableMats.push(mat, tipMat);

      const knuckle = new THREE.Mesh(knuckleGeo, mat);
      const seg1 = new THREE.Mesh(unitCylGeo, mat);
      const seg2 = new THREE.Mesh(unitCylGeo, mat);
      const joint = new THREE.Mesh(jointGeo, mat);
      const tipOrb = new THREE.Mesh(tipGeo, tipMat);
      group.add(knuckle, seg1, seg2, joint, tipOrb);

      const rig: Finger3DRig = {
        basePos: new THREE.Vector3(...anchors[key].base),
        restTip: new THREE.Vector3(...anchors[key].tip),
        knuckle,
        seg1,
        seg2,
        joint,
        tipOrb,
        mat,
        tipMat,
      };
      poseFinger3D(rig, side, rig.restTip);
      fingers[key] = rig;
    }

    root.add(group);
    return { group, palm, cuff, palmMat, cuffMat, fingers };
  };

  const left = buildHand('L');
  const right = buildHand('R');

  // Glowing 3D motion trail cylinder between trajectory start & end
  const trailGeo = new THREE.CylinderGeometry(0.038, 0.038, 1, 10);
  const trailMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });
  const trailMesh = new THREE.Mesh(trailGeo, trailMat);
  trailMesh.visible = false;
  root.add(trailMesh);

  // Glowing 3D directional arrow head hovering cleanly along the active finger flick
  const arrowGroup = new THREE.Group();
  const arrowMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.9,
    roughness: 0.18,
  });
  disposableMats.push(trailMat, arrowMat);
  const shaftGeo = new THREE.CylinderGeometry(0.058, 0.058, 0.72, 12);
  const headGeo = new THREE.ConeGeometry(0.16, 0.36, 14);
  const shaft = new THREE.Mesh(shaftGeo, arrowMat);
  const head = new THREE.Mesh(headGeo, arrowMat);
  head.position.y = 0.52;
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
      unitCylGeo.dispose();
      knuckleGeo.dispose();
      jointGeo.dispose();
      tipGeo.dispose();
      palmGeo.dispose();
      cuffGeo.dispose();
      trailGeo.dispose();
      shaftGeo.dispose();
      headGeo.dispose();
      disposableMats.forEach((m) => m.dispose());
    },
  };
}

function gripToWristAngleX(grip: WristGrip): number {
  if (grip === 'thumb-top') return -0.58;
  if (grip === 'thumb-bottom') return 0.58;
  return 0;
}

/**
 * Computes exact 3D start -> end fingertip sweep trajectory for a given move & finger.
 */
function getFinger3DTrajectory(
  step: MoveExecutionStep,
  side: 'L' | 'R',
  finger: PhysicalFinger,
  restTip: THREE.Vector3
): { from: THREE.Vector3; to: THREE.Vector3 } {
  const b = step.base;
  const amt = step.amount;

  // U / u moves
  if (b === 'U' || b === 'u') {
    if (amt === 1) {
      if (side === 'L' && finger === 'index') {
        // Push U (Left Index pushes UFL backward!)
        return {
          from: new THREE.Vector3(-1.14, 1.15, 1.6),
          to: new THREE.Vector3(-1.42, 1.15, 0.25),
        };
      }
      if (step.motion === 'pull' && side === 'R' && finger === 'index') {
        // Pinch U (Right Index hooks UFR and pulls left!)
        return {
          from: new THREE.Vector3(1.16, 1.15, 1.6),
          to: new THREE.Vector3(-0.05, 1.15, 1.68),
        };
      }
      // Standard Right Index U flick (UBR -> UB)
      return {
        from: new THREE.Vector3(1.2, 1.16, -1.6),
        to: new THREE.Vector3(-0.24, 1.16, -1.68),
      };
    }
    if (amt === 3) {
      if (side === 'R' && finger === 'index') {
        // Push U' (Right Index pushes UFR backward!)
        return {
          from: new THREE.Vector3(1.14, 1.15, 1.6),
          to: new THREE.Vector3(1.42, 1.15, 0.25),
        };
      }
      // Standard Left Index U' flick (UBL -> UB)
      return {
        from: new THREE.Vector3(-1.2, 1.16, -1.6),
        to: new THREE.Vector3(0.24, 1.16, -1.68),
      };
    }
    // U2 Double-Flick (Index -> Middle rapid sweep across U-back!)
    const sign = side === 'R' ? 1 : -1;
    const yOff = finger === 'middle' ? 1.02 : 1.24;
    return {
      from: new THREE.Vector3(sign * 1.22, yOff, -1.6),
      to: new THREE.Vector3(-sign * 0.3, yOff, -1.68),
    };
  }

  // F / f moves
  if (b === 'F' || b === 'f') {
    if (amt === 1) {
      return {
        from: new THREE.Vector3(1.06, 1.28, 1.54),
        to: new THREE.Vector3(1.26, -0.05, 1.62),
      };
    }
    if (amt === 3) {
      if (side === 'R' && finger === 'thumb') {
        return {
          from: new THREE.Vector3(0.95, -0.92, 1.66),
          to: new THREE.Vector3(1.1, 0.48, 1.66),
        };
      }
      return {
        from: new THREE.Vector3(-1.06, 1.28, 1.54),
        to: new THREE.Vector3(-1.26, -0.05, 1.62),
      };
    }
    return {
      from: new THREE.Vector3(1.06, 1.28, 1.54),
      to: new THREE.Vector3(1.2, -0.38, 1.62),
    };
  }

  // D / d moves
  if (b === 'D' || b === 'd') {
    if (amt === 1) {
      return {
        from: new THREE.Vector3(-1.18, -1.1, -1.6),
        to: new THREE.Vector3(0.2, -1.1, -1.68),
      };
    }
    return {
      from: new THREE.Vector3(-1.18, -1.1, -1.6),
      to: new THREE.Vector3(0.05, -1.1, -1.68),
    };
  }

  // M slice
  if (b === 'M') {
    if (amt === 1) {
      return {
        from: new THREE.Vector3(-0.08, 1.18, -1.6),
        to: new THREE.Vector3(-0.08, -0.22, -1.68),
      };
    }
    return {
      from: new THREE.Vector3(-0.12, -1.18, -1.6),
      to: new THREE.Vector3(-0.04, 0.25, -1.68),
    };
  }

  // S slice
  if (b === 'S') {
    const sign = side === 'R' ? 1 : -1;
    return {
      from: new THREE.Vector3(sign * 1.16, 1.22, 0.05),
      to: new THREE.Vector3(sign * 1.4, -0.18, 0.05),
    };
  }

  // B / b moves
  if (b === 'B' || b === 'b') {
    const sign = side === 'R' ? 1 : -1;
    return {
      from: new THREE.Vector3(sign * 1.1, 1.18, -1.62),
      to: new THREE.Vector3(sign * 1.3, -0.15, -1.66),
    };
  }

  return { from: restTip.clone(), to: restTip.clone().add(new THREE.Vector3(0, 0.25, 0)) };
}

/**
 * Updates the 3D Left & Right Hand poses, active finger neon highlights, wrist angles,
 * motion trail, and 3D directional arrow for frame progress `t ∈ [0..1]`.
 */
function updateHands3DFrame(
  hands: Hands3DSystem,
  step: MoveExecutionStep | null,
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
    const baseHex = side === 'R' ? 0x38bdf8 : 0xa78bfa;
    const baseEmissive = side === 'R' ? 0x0284c7 : 0x6d28d9;
    const tipBaseHex = side === 'R' ? 0xbae6fd : 0xe9d5ff;
    const activeHex = step?.isRegrip ? 0xfbbf24 : side === 'R' ? 0x22d3ee : 0xd946ef;
    const palmBaseHex = side === 'R' ? 0x0c4a6e : 0x3b1f6e;

    const sideSpecs = step ? step.activeFingers.filter((a) => a.hand === side) : [];
    const wristActive = sideSpecs.some((a) => a.finger === 'wrist');

    handRig.palmMat.color.setHex(wristActive ? activeHex : palmBaseHex);
    handRig.palmMat.emissive.setHex(wristActive ? activeHex : baseEmissive);
    handRig.palmMat.emissiveIntensity = wristActive ? 0.65 : 0.22;

    handRig.cuffMat.color.setHex(wristActive ? activeHex : baseHex);
    handRig.cuffMat.emissive.setHex(wristActive ? activeHex : baseEmissive);
    handRig.cuffMat.emissiveIntensity = wristActive ? 0.78 : 0.28;

    for (const key of FINGER_KEYS) {
      const fRig = handRig.fingers[key];
      const spec = sideSpecs.find((a) => a.finger === key);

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

        const traj = getFinger3DTrajectory(step, side, key, fRig.restTip);
        const curTip = traj.from.clone().lerp(traj.to, localT);
        poseFinger3D(fRig, side, curTip);

        fRig.mat.color.setHex(activeHex);
        fRig.mat.emissive.setHex(activeHex);
        fRig.mat.emissiveIntensity = isCurrentlyFlicking ? 0.78 : 0.35;

        fRig.tipMat.color.setHex(0xffffff);
        fRig.tipMat.emissive.setHex(activeHex);
        fRig.tipMat.emissiveIntensity = isCurrentlyFlicking ? 1.35 : 0.5;
        fRig.tipOrb.scale.setScalar(isCurrentlyFlicking ? 1.32 : 1.08);

        if (!arrowPlaced && isCurrentlyFlicking) {
          const dir = traj.to.clone().sub(traj.from);
          if (dir.lengthSq() > 0.04) {
            const pFrom = traj.from.clone().multiplyScalar(1.08);
            const pTo = traj.to.clone().multiplyScalar(1.08);
            positionCylinderBetween(hands.trailMesh, pFrom, pTo);
            hands.trailMat.color.setHex(activeHex);
            hands.trailMat.emissive.setHex(activeHex);
            hands.trailMesh.visible = true;

            const arrowPos = pFrom.clone().lerp(pTo, 0.58);
            arrowPos.y += 0.24;
            hands.arrowGroup.position.copy(arrowPos);
            hands.arrowGroup.quaternion.setFromUnitVectors(UP_AXIS, dir.normalize());
            hands.arrowMat.color.setHex(activeHex);
            hands.arrowMat.emissive.setHex(activeHex);
            hands.arrowGroup.visible = true;
            arrowPlaced = true;
          }
        }
      } else {
        poseFinger3D(fRig, side, fRig.restTip);
        fRig.mat.color.setHex(baseHex);
        fRig.mat.emissive.setHex(baseEmissive);
        fRig.mat.emissiveIntensity = 0.18;

        fRig.tipMat.color.setHex(tipBaseHex);
        fRig.tipMat.emissive.setHex(baseHex);
        fRig.tipMat.emissiveIntensity = 0.32;
        fRig.tipOrb.scale.setScalar(1.0);
      }
    }

    if (wristActive && step && !arrowPlaced) {
      const sign = side === 'R' ? 1 : -1;
      const goingUp = step.motion === 'wrist-up';
      const dir = new THREE.Vector3(0, goingUp ? 1 : -1, 0);
      hands.arrowGroup.position.set(sign * 2.35, 1.05, 0.58);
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

function computeCameraZ(aspect: number, withHands: boolean): number {
  const baseZ = withHands ? 10.6 : 8.6;
  const safeAspect = Math.max(0.68, aspect);
  return safeAspect < 1.2 ? baseZ * (1.2 / safeAspect) : baseZ;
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
  const lastNonceRef = useRef<number>(-1);
  const fingerStepRef = useRef<MoveExecutionStep | null>(fingerStep);
  fingerStepRef.current = fingerStep;

  const initRotX = show3DHands ? 0.44 : 0.48;
  const initRotY = show3DHands ? -0.36 : -0.62;
  const orbitRef = useRef({ rotX: initRotX, rotY: initRotY, targetX: initRotX, targetY: initRotY });

  const animStateRef = useRef<{
    running: boolean;
    startTime: number; // -1 = latch on first RAF frame (fixes negative elapsed backwards-snap blur!)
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
    const camera = new THREE.PerspectiveCamera(34, aspect, 0.1, 100);
    camera.position.set(0, 0, computeCameraZ(aspect, show3DHandsRef.current));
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

    // Studio lighting: crisp highlights on cube stickers AND both 3D hands
    const ambient = new THREE.AmbientLight(0xffffff, 0.96);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.84);
    keyLight.position.set(5, 8, 9);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xbae6fd, 0.48);
    fillLight.position.set(-7, 3, 6);
    scene.add(fillLight);
    const rimLight = new THREE.DirectionalLight(0xc4b5fd, 0.42);
    rimLight.position.set(0, -5, -8);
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
      roughness: 0.75,
      metalness: 0.1,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    cubeRoot.add(coreMesh);

    const pivot = new THREE.Group();
    cubeRoot.add(pivot);
    pivotRef.current = pivot;

    // Articulated 3D Left & Right Hands attached inside orbitGroup so user can drag-orbit around BOTH cube & hands!
    const hands = createHands3DSystem();
    hands.root.visible = show3DHandsRef.current;
    orbitGroup.add(hands.root);
    handsRef.current = hands;

    // Build 26 cubies
    const bodyGeo = new THREE.BoxGeometry(0.94, 0.94, 0.94);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x0f131a,
      roughness: 0.42,
      metalness: 0.12,
    });
    const stickerGeo = createRoundedStickerGeometry(0.81, 0.11);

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

    // Attach 54 stickers to their exact cubies
    const meshes: THREE.Mesh[] = new Array(54);
    for (const sc of STICKER_COORDS) {
      const cubie = cubieMap.get(`${sc.pos[0]},${sc.pos[1]},${sc.pos[2]}`)!;
      const mat = new THREE.MeshStandardMaterial({
        color: COLORS[stickers[sc.index]]?.hex ?? '#ffffff',
        roughness: 0.22,
        metalness: 0.04,
      });
      const mesh = new THREE.Mesh(stickerGeo, mat);
      const offset = 0.478;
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

    // Crisp Retina ResizeObserver with aspect-aware framing
    const ro = new ResizeObserver(() => {
      if (!el) return;
      const w = el.clientWidth;
      const h = el.clientHeight || height;
      if (w > 0 && h > 0) {
        const nextAspect = w / h;
        camera.aspect = nextAspect;
        camera.position.z = computeCameraZ(nextAspect, show3DHandsRef.current);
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
        // Latch exact RAF timestamp on frame 0 so elapsed is NEVER negative (eliminates backwards-snap blur!)
        if (anim.startTime < 0) anim.startTime = now;
        const elapsed = Math.max(0, now - anim.startTime);
        const t = Math.min(1, elapsed / anim.duration);
        const eased = 1 - Math.pow(1 - t, 3);
        pivotRef.current.setRotationFromAxisAngle(anim.spec.axis, anim.spec.angle * eased);

        if (handsRef.current && handsRef.current.root.visible) {
          updateHands3DFrame(handsRef.current, fingerStepRef.current, t);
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
        updateHands3DFrame(handsRef.current, fingerStepRef.current, 0.72);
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

  // Dynamically toggle 3D hands visibility & aspect-aware camera framing
  useEffect(() => {
    if (handsRef.current) {
      handsRef.current.root.visible = show3DHands;
      if (show3DHands) {
        updateHands3DFrame(handsRef.current, fingerStepRef.current, 0.72);
      }
    }
    if (cameraRef.current) {
      cameraRef.current.position.z = computeCameraZ(cameraRef.current.aspect, show3DHands);
      cameraRef.current.updateProjectionMatrix();
    }
  }, [show3DHands, fingerStep]);

  // View presets
  useEffect(() => {
    if (!viewPreset) return;
    if (viewPreset === 'hands') {
      orbitRef.current.targetX = 0.44;
      orbitRef.current.targetY = -0.36;
    } else if (viewPreset === 'cfop') {
      orbitRef.current.targetX = 0.48;
      orbitRef.current.targetY = -0.62;
    } else if (viewPreset === 'top') {
      orbitRef.current.targetX = 1.24;
      orbitRef.current.targetY = 0;
    } else if (viewPreset === 'bottom') {
      orbitRef.current.targetX = -1.12;
      orbitRef.current.targetY = -0.36;
    } else if (viewPreset === 'back') {
      orbitRef.current.targetX = 0.42;
      orbitRef.current.targetY = 2.74;
    }
  }, [viewPreset]);

  // Update stickers & trigger crisp non-overlapping turn animation ONLY on fresh `activeMove.nonce`!
  useEffect(() => {
    const anim = animStateRef.current;
    // Always cleanly settle any ongoing animation back to exact integer cubie coordinates first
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
        anim.startTime = -1; // Latched cleanly inside RAF loop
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
