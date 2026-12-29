import { CubeState } from './cubeState';
import { COLORS, FACE_NAMES } from './types';
import type { ColorCode, FaceName, ValidationResult } from './types';

// Corner sticker triplets in clockwise order starting from U/D sticker
// Indices in URFDLB (0..53):
// U: 0-8, R: 9-17, F: 18-26, D: 27-35, L: 36-44, B: 45-53
export const CORNER_FACELETS: [number, number, number][] = [
  [8, 9, 20],   // URF: U8, R0, F2
  [6, 18, 38],  // UFL: U6, F0, L2
  [0, 36, 47],  // ULB: U0, L0, B2
  [2, 45, 11],  // UBR: U2, B0, R2
  [29, 26, 15], // DFR: D2, F8, R6
  [27, 44, 24], // DLF: D0, L8, F6
  [33, 53, 42], // DBL: D6, B8, L6
  [35, 17, 51], // DRB: D8, R8, B6
];

// Edge sticker pairs starting from U/D (for UD edges) or F/B (for E-slice edges)
export const EDGE_FACELETS: [number, number][] = [
  [5, 10],  // UR: U5, R1
  [7, 19],  // UF: U7, F1
  [3, 37],  // UL: U3, L1
  [1, 46],  // UB: U1, B1
  [32, 16], // DR: D5, R7
  [28, 25], // DF: D1, F7
  [30, 43], // DL: D3, L7
  [34, 52], // DB: D7, B7
  [23, 12], // FR: F5, R3
  [21, 41], // FL: F3, L5
  [50, 39], // BL: B5, L3
  [48, 14], // BR: B3, R5
];

const CORNER_FACES: [FaceName, FaceName, FaceName][] = [
  ['U', 'R', 'F'],
  ['U', 'F', 'L'],
  ['U', 'L', 'B'],
  ['U', 'B', 'R'],
  ['D', 'F', 'R'],
  ['D', 'L', 'F'],
  ['D', 'B', 'L'],
  ['D', 'R', 'B'],
];

const EDGE_FACES: [FaceName, FaceName][] = [
  ['U', 'R'],
  ['U', 'F'],
  ['U', 'L'],
  ['U', 'B'],
  ['D', 'R'],
  ['D', 'F'],
  ['D', 'L'],
  ['D', 'B'],
  ['F', 'R'],
  ['F', 'L'],
  ['B', 'L'],
  ['B', 'R'],
];

const CORNER_LABELS = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_LABELS = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function permParity(perm: number[]): number {
  let inv = 0;
  for (let i = 0; i < perm.length; i++) {
    for (let j = i + 1; j < perm.length; j++) {
      if (perm[i] > perm[j]) inv++;
    }
  }
  return inv % 2;
}

/**
 * Validates that a 54-sticker CubeState represents a physically solvable Rubik's cube
 * (correct counts, valid center color scheme, valid corner & edge pieces, orientation & permutation parities).
 */
export function validateCubeState(cube: CubeState): ValidationResult {
  const s = cube.stickers;
  const errors: string[] = [];
  const warnings: string[] = [];
  const colorCounts: Record<ColorCode, number> = { W: 0, Y: 0, G: 0, B: 0, R: 0, O: 0 };

  for (const c of s) {
    if (colorCounts[c] !== undefined) colorCounts[c]++;
  }

  // 1. Check 9 stickers per color
  for (const code of Object.keys(colorCounts) as ColorCode[]) {
    if (colorCounts[code] !== 9) {
      errors.push(
        `Màu ${COLORS[code].nameVi} (${code}) đang có ${colorCounts[code]} ô (cần đúng 9 ô).`
      );
    }
  }

  // 2. Check 6 distinct centers & valid opposite pairs
  const centers: Record<FaceName, ColorCode> = {
    U: s[4], R: s[13], F: s[22], D: s[31], L: s[40], B: s[49],
  };
  const centerSet = new Set(Object.values(centers));
  if (centerSet.size !== 6) {
    errors.push('6 ô tâm phải là 6 màu khác nhau.');
  } else {
    if (COLORS[centers.U].opposite !== centers.D) {
      errors.push(`Tâm U (${COLORS[centers.U].nameVi}) và D (${COLORS[centers.D].nameVi}) không phải cặp màu đối diện chuẩn WCA.`);
    }
    if (COLORS[centers.F].opposite !== centers.B) {
      errors.push(`Tâm F (${COLORS[centers.F].nameVi}) và B (${COLORS[centers.B].nameVi}) không phải cặp màu đối diện chuẩn WCA.`);
    }
    if (COLORS[centers.R].opposite !== centers.L) {
      errors.push(`Tâm R (${COLORS[centers.R].nameVi}) và L (${COLORS[centers.L].nameVi}) không phải cặp màu đối diện chuẩn WCA.`);
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings, colorCounts };
  }

  // Check handedness of centers against standard WCA cube (W-G-R corner must be clockwise: U=W, F=G => R=R)
  // Using right-handed triple test: assign W=+e1, Y=-e1, G=+e2, B=-e2, R=+e3, O=-e3 -> det([R, U, F]) must match WCA
  const colorVec: Record<ColorCode, [number, number, number]> = {
    R: [1, 0, 0], O: [-1, 0, 0],
    W: [0, 1, 0], Y: [0, -1, 0],
    G: [0, 0, 1], B: [0, 0, -1],
  };
  const vR = colorVec[centers.R];
  const vU = colorVec[centers.U];
  const vF = colorVec[centers.F];
  const det =
    vR[0] * (vU[1] * vF[2] - vU[2] * vF[1]) -
    vR[1] * (vU[0] * vF[2] - vU[2] * vF[0]) +
    vR[2] * (vU[0] * vF[1] - vU[1] * vF[0]);
  if (det !== 1) {
    errors.push(
      `Hệ màu 6 tâm bị ngược chiều gương so với Rubik chuẩn WCA (kiểm tra lại thứ tự mặt F/R/L/B khi quét cam).`
    );
    return { valid: false, errors, warnings, colorCounts };
  }

  // Map color -> face name relative to current centers
  const colorToFace = new Map<ColorCode, FaceName>();
  for (const f of FACE_NAMES) colorToFace.set(centers[f], f);

  // 3. Validate all 8 corners (existence, uniqueness, orientation twist sum)
  const cornerPerm: number[] = [];
  const seenCorners = new Set<number>();
  let cornerTwistSum = 0;

  for (let i = 0; i < 8; i++) {
    const [a, b, c] = CORNER_FACELETS[i];
    const fs: [FaceName, FaceName, FaceName] = [
      colorToFace.get(s[a])!,
      colorToFace.get(s[b])!,
      colorToFace.get(s[c])!,
    ];

    let found = -1;
    let ori = 0;
    for (let j = 0; j < 8; j++) {
      const target = CORNER_FACES[j];
      // Check all 3 cyclic rotations (a valid cubie corner preserves cyclic chirality!)
      if (fs[0] === target[0] && fs[1] === target[1] && fs[2] === target[2]) {
        found = j; ori = 0; break;
      }
      if (fs[1] === target[0] && fs[2] === target[1] && fs[0] === target[2]) {
        found = j; ori = 1; break;
      }
      if (fs[2] === target[0] && fs[0] === target[1] && fs[1] === target[2]) {
        found = j; ori = 2; break;
      }
    }

    if (found === -1) {
      errors.push(
        `Góc tại vị trí ${CORNER_LABELS[i]} có bộ màu không tồn tại hoặc bị ngược (${s[a]}-${s[b]}-${s[c]}).`
      );
    } else if (seenCorners.has(found)) {
      errors.push(`Góc tại vị trí ${CORNER_LABELS[i]} bị trùng lặp với một góc khác.`);
    } else {
      seenCorners.add(found);
      cornerPerm.push(found);
      cornerTwistSum += ori;
    }
  }

  // 4. Validate all 12 edges (existence, uniqueness, flip sum)
  const edgePerm: number[] = [];
  const seenEdges = new Set<number>();
  let edgeFlipSum = 0;

  for (let i = 0; i < 12; i++) {
    const [a, b] = EDGE_FACELETS[i];
    const f0 = colorToFace.get(s[a])!;
    const f1 = colorToFace.get(s[b])!;

    let found = -1;
    let flip = 0;
    for (let j = 0; j < 12; j++) {
      const target = EDGE_FACES[j];
      if (f0 === target[0] && f1 === target[1]) {
        found = j; flip = 0; break;
      }
      if (f0 === target[1] && f1 === target[0]) {
        found = j; flip = 1; break;
      }
    }

    if (found === -1) {
      errors.push(`Cạnh tại vị trí ${EDGE_LABELS[i]} có cặp màu không hợp lệ (${s[a]}-${s[b]}).`);
    } else if (seenEdges.has(found)) {
      errors.push(`Cạnh tại vị trí ${EDGE_LABELS[i]} bị trùng lặp với một cạnh khác.`);
    } else {
      seenEdges.add(found);
      edgePerm.push(found);
      edgeFlipSum += flip;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings, colorCounts };
  }

  // 5. Parity laws
  if (cornerTwistSum % 3 !== 0) {
    errors.push(
      'Lỗi xoắn góc (Corner Twist Parity): Có 1 viên góc bị xoay sai chiều trên Rubik thực hoặc quét nhầm màu góc.'
    );
  }
  if (edgeFlipSum % 2 !== 0) {
    errors.push(
      'Lỗi lật cạnh (Edge Flip Parity): Có 1 viên cạnh bị lật ngược hoặc quét nhầm màu 1 viên cạnh.'
    );
  }
  if (permParity(cornerPerm) !== permParity(edgePerm)) {
    errors.push(
      'Lỗi hoán vị chẵn/lẻ (Permutation Parity): Có 2 viên bị hoán đổi bất khả thi — hãy kiểm tra lại 2 sticker cùng loại.'
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    colorCounts,
  };
}
