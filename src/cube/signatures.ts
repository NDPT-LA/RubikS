import { CubeState } from './cubeState';
import type { ColorCode, FaceName } from './types';
import { CORNER_FACELETS, EDGE_FACELETS } from './validator';

// Clockwise order of side faces around U (looking from top): F -> R -> B -> L
const SIDE_CYCLE: FaceName[] = ['F', 'R', 'B', 'L'];

function mapSideCyclic(face: FaceName, offset: number): string {
  const idx = SIDE_CYCLE.indexOf(face);
  if (idx === -1) return face;
  return String((idx - offset + 4) % 4);
}

function getColorToFace(cube: CubeState): Map<ColorCode, FaceName> {
  const s = cube.stickers;
  const m = new Map<ColorCode, FaceName>();
  m.set(s[4], 'U');
  m.set(s[13], 'R');
  m.set(s[22], 'F');
  m.set(s[31], 'D');
  m.set(s[40], 'L');
  m.set(s[49], 'B');
  return m;
}

// 12 side stickers of U-layer in order: F0,F1,F2, R0,R1,R2, B0,B1,B2, L0,L1,L2
const U_SIDE_INDICES = [18, 19, 20, 9, 10, 11, 45, 46, 47, 36, 37, 38];

/**
 * OLL signature (21 bits: U0..U8 + 12 U-side stickers, '1' if matches U center else '0').
 */
export function getOLLSignature(cube: CubeState): string {
  const s = cube.stickers;
  const u = s[4];
  let sig = '';
  for (let i = 0; i < 9; i++) sig += s[i] === u ? '1' : '0';
  for (const idx of U_SIDE_INDICES) sig += s[idx] === u ? '1' : '0';
  return sig;
}

/**
 * PLL signature (12 chars, post-AUF invariant via cyclic side-color normalization anchored at F0).
 */
export function getPLLSignature(cube: CubeState): string {
  const s = cube.stickers;
  const c2f = getColorToFace(cube);
  const f0 = c2f.get(s[18])!;
  const offset = SIDE_CYCLE.indexOf(f0);
  if (offset === -1) return '';
  let sig = '';
  for (const idx of U_SIDE_INDICES) {
    const f = c2f.get(s[idx])!;
    sig += mapSideCyclic(f, offset);
  }
  return sig;
}

/**
 * ZBLL signature (21 chars: U0..U8 + 12 side stickers, post-AUF invariant via cyclic normalization anchored at F1).
 * Works whenever all 4 U-layer edges are oriented (so F1 is guaranteed to be a side color).
 */
export function getZBLLSignature(cube: CubeState): string {
  const s = cube.stickers;
  const c2f = getColorToFace(cube);
  // F1 (index 19) is guaranteed to be a side color when LL edges are oriented
  const anchor = c2f.get(s[19])!;
  const offset = SIDE_CYCLE.indexOf(anchor);
  if (offset === -1) return '';
  let sig = '';
  for (let i = 0; i < 9; i++) {
    const f = c2f.get(s[i])!;
    sig += f === 'U' ? 'U' : mapSideCyclic(f, offset);
  }
  for (const idx of U_SIDE_INDICES) {
    const f = c2f.get(s[idx])!;
    sig += f === 'U' ? 'U' : mapSideCyclic(f, offset);
  }
  return sig;
}

/**
 * COLL signature (12 chars for the 4 U-layer corners only, post-AUF invariant).
 */
export function getCOLLSignature(cube: CubeState): string {
  const s = cube.stickers;
  const c2f = getColorToFace(cube);
  // Corner indices: URF(8,9,20), UFL(6,18,38), ULB(0,36,47), UBR(2,45,11)
  const cornerStickers = [8, 9, 20, 6, 18, 38, 0, 36, 47, 2, 45, 11];
  let offset = -1;
  for (const idx of cornerStickers) {
    const f = c2f.get(s[idx])!;
    if (f !== 'U') {
      offset = SIDE_CYCLE.indexOf(f);
      break;
    }
  }
  if (offset === -1) return '';
  let sig = '';
  for (const idx of cornerStickers) {
    const f = c2f.get(s[idx])!;
    sig += f === 'U' ? 'U' : mapSideCyclic(f, offset);
  }
  return sig;
}

// Slots relevant to FR F2L/ZBLS/WV:
// Corners: 0=URF, 1=UFL, 2=ULB, 3=UBR, 4=DFR
const FR_CORNER_SLOTS = [0, 1, 2, 3, 4];
// Edges: 0=UR, 1=UF, 2=UL, 3=UB, 8=FR
const FR_EDGE_SLOTS = [0, 1, 2, 3, 8];

/**
 * Exact FR F2L state signature (position & orientation of DFR corner + FR edge within U-layer & FR slot).
 * Returns null if either target piece is trapped inside FL, BR, or BL.
 */
export function getF2LFRSignature(cube: CubeState): string | null {
  const s = cube.stickers;
  const d = s[31], f = s[22], r = s[13];

  let cSlot = -1, cOri = -1;
  for (const ci of FR_CORNER_SLOTS) {
    const [a, b, c] = CORNER_FACELETS[ci];
    const cols = [s[a], s[b], s[c]];
    if (cols.includes(d) && cols.includes(f) && cols.includes(r)) {
      cSlot = ci;
      // Orientation: index where D color sits (0=U/D sticker, 1=CW, 2=CCW)
      cOri = cols.indexOf(d);
      break;
    }
  }
  if (cSlot === -1) return null;

  let eSlot = -1, eOri = -1;
  for (const ei of FR_EDGE_SLOTS) {
    const [a, b] = EDGE_FACELETS[ei];
    if ((s[a] === f && s[b] === r) || (s[a] === r && s[b] === f)) {
      eSlot = ei;
      // Orientation: 0 if F color is on primary sticker a, 1 if on b
      eOri = s[a] === f ? 0 : 1;
      break;
    }
  }
  if (eSlot === -1) return null;

  return `C${cSlot}.${cOri}_E${eSlot}.${eOri}`;
}

/**
 * Exact FR ZBLS state signature: FR pair state + orientation of all 4 LL edges across [UR, UF, UL, UB, FR].
 * Returns null if FR pair pieces are outside U+FR.
 */
export function getZBLSFRSignature(cube: CubeState): string | null {
  const f2lSig = getF2LFRSignature(cube);
  if (!f2lSig) return null;

  const s = cube.stickers;
  const u = s[4], f = s[22], r = s[13];

  // For each of the 5 slots [UR(0), UF(1), UL(2), UB(3), FR(8)]:
  // - If it holds the FR edge: 'P' (already encoded in f2lSig)
  // - Else it holds an LL edge (has U color): '0' if U is on primary sticker a, '1' if U is on b
  let eoStr = '';
  for (const ei of FR_EDGE_SLOTS) {
    const [a, b] = EDGE_FACELETS[ei];
    if ((s[a] === f && s[b] === r) || (s[a] === r && s[b] === f)) {
      eoStr += 'P';
    } else if (s[a] === u) {
      eoStr += '0';
    } else if (s[b] === u) {
      eoStr += '1';
    } else {
      return null; // An LL edge is trapped in another slot
    }
  }
  return `${f2lSig}_EO${eoStr}`;
}

/**
 * Exact FR Winter Variation (WVLS) signature: FR pair state + EO + orientation of all 4 U-layer corners.
 */
export function getWVFRSignature(cube: CubeState): string | null {
  const zblsSig = getZBLSFRSignature(cube);
  if (!zblsSig) return null;
  const s = cube.stickers;
  const u = s[4];
  let co = '';
  for (const ci of FR_CORNER_SLOTS) {
    const [a, b, c] = CORNER_FACELETS[ci];
    if (s[a] === u) co += '0';
    else if (s[b] === u) co += '1';
    else if (s[c] === u) co += '2';
    else co += 'P'; // DFR corner
  }
  return `${zblsSig}_CO${co}`;
}
