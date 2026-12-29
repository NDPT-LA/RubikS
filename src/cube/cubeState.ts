import { CFOP_DEFAULT_CENTERS, FACE_NAMES, WCA_CENTERS } from './types';
import type { ColorCode, FaceName } from './types';

export type BaseMove =
  | 'U' | 'R' | 'F' | 'D' | 'L' | 'B'
  | 'u' | 'r' | 'f' | 'd' | 'l' | 'b'
  | 'M' | 'E' | 'S'
  | 'x' | 'y' | 'z';

export interface ParsedMove {
  base: BaseMove;
  amount: 1 | 2 | 3; // 1 = CW, 2 = 180, 3 = CCW (')
  raw: string;
}

type Vec3 = [number, number, number];

// Exact 3D coordinates and normals for every one of the 54 stickers (URFDLB order, 0..53)
export interface StickerCoord {
  index: number;
  face: FaceName;
  faceIdx: number;
  row: number;
  col: number;
  pos: Vec3;
  normal: Vec3;
}

const STICKER_COORDS: StickerCoord[] = [];
const COORD_TO_INDEX = new Map<string, number>();

function keyOf(pos: Vec3, normal: Vec3): string {
  return `${pos[0]},${pos[1]},${pos[2]}|${normal[0]},${normal[1]},${normal[2]}`;
}

function initGeometry(): void {
  const faceDefs: Array<{
    face: FaceName;
    normal: Vec3;
    at: (r: number, c: number) => Vec3;
  }> = [
    { face: 'U', normal: [0, 1, 0], at: (r, c) => [c - 1, 1, r - 1] },
    { face: 'R', normal: [1, 0, 0], at: (r, c) => [1, 1 - r, 1 - c] },
    { face: 'F', normal: [0, 0, 1], at: (r, c) => [c - 1, 1 - r, 1] },
    { face: 'D', normal: [0, -1, 0], at: (r, c) => [c - 1, -1, 1 - r] },
    { face: 'L', normal: [-1, 0, 0], at: (r, c) => [-1, 1 - r, c - 1] },
    { face: 'B', normal: [0, 0, -1], at: (r, c) => [1 - c, 1 - r, -1] },
  ];

  let idx = 0;
  for (let fi = 0; fi < faceDefs.length; fi++) {
    const def = faceDefs[fi];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const pos = def.at(r, c);
        STICKER_COORDS.push({
          index: idx,
          face: def.face,
          faceIdx: fi,
          row: r,
          col: c,
          pos,
          normal: def.normal,
        });
        COORD_TO_INDEX.set(keyOf(pos, def.normal), idx);
        idx++;
      }
    }
  }
}

initGeometry();

export function getStickerCoords(): readonly StickerCoord[] {
  return STICKER_COORDS;
}

// 90-degree exact integer rotations
function rotXNeg90([x, y, z]: Vec3): Vec3 { return [x, z, -y]; } // R, x
function rotXPos90([x, y, z]: Vec3): Vec3 { return [x, -z, y]; } // L, M
function rotYNeg90([x, y, z]: Vec3): Vec3 { return [-z, y, x]; } // U, y
function rotYPos90([x, y, z]: Vec3): Vec3 { return [z, y, -x]; } // D, E
function rotZNeg90([x, y, z]: Vec3): Vec3 { return [y, -x, z]; } // F, S, z
function rotZPos90([x, y, z]: Vec3): Vec3 { return [-y, x, z]; } // B

function buildPerm(
  filter: (pos: Vec3) => boolean,
  rot: (v: Vec3) => Vec3
): Uint8Array {
  // perm[dest] = src (sticker that moves into dest came from src)
  const perm = new Uint8Array(54);
  for (let i = 0; i < 54; i++) perm[i] = i;

  for (const s of STICKER_COORDS) {
    if (!filter(s.pos)) continue;
    const newPos = rot(s.pos);
    const newNorm = rot(s.normal);
    const destIdx = COORD_TO_INDEX.get(keyOf(newPos, newNorm));
    if (destIdx === undefined) {
      throw new Error(`Geometry rotation mapping failed for sticker ${s.index}`);
    }
    perm[destIdx] = s.index;
  }
  return perm;
}

function composePerm(a: Uint8Array, b: Uint8Array): Uint8Array {
  // Applying a then b: out[i] = afterA[b[i]] = orig[a[b[i]]]
  const out = new Uint8Array(54);
  for (let i = 0; i < 54; i++) out[i] = a[b[i]];
  return out;
}

const BASE_PERMS: Record<BaseMove, Uint8Array> = {
  U: buildPerm(([, y]) => y === 1, rotYNeg90),
  D: buildPerm(([, y]) => y === -1, rotYPos90),
  R: buildPerm(([x]) => x === 1, rotXNeg90),
  L: buildPerm(([x]) => x === -1, rotXPos90),
  F: buildPerm(([, , z]) => z === 1, rotZNeg90),
  B: buildPerm(([, , z]) => z === -1, rotZPos90),

  u: buildPerm(([, y]) => y >= 0, rotYNeg90),
  d: buildPerm(([, y]) => y <= 0, rotYPos90),
  r: buildPerm(([x]) => x >= 0, rotXNeg90),
  l: buildPerm(([x]) => x <= 0, rotXPos90),
  f: buildPerm(([, , z]) => z >= 0, rotZNeg90),
  b: buildPerm(([, , z]) => z <= 0, rotZPos90),

  M: buildPerm(([x]) => x === 0, rotXPos90),
  E: buildPerm(([, y]) => y === 0, rotYPos90),
  S: buildPerm(([, , z]) => z === 0, rotZNeg90),

  x: buildPerm(() => true, rotXNeg90),
  y: buildPerm(() => true, rotYNeg90),
  z: buildPerm(() => true, rotZNeg90),
};

// Precompute amount 1, 2, 3 permutations for fast execution
const MOVE_TABLES: Record<BaseMove, [Uint8Array, Uint8Array, Uint8Array]> = {} as Record<
  BaseMove,
  [Uint8Array, Uint8Array, Uint8Array]
>;

for (const base of Object.keys(BASE_PERMS) as BaseMove[]) {
  const p1 = BASE_PERMS[base];
  const p2 = composePerm(p1, p1);
  const p3 = composePerm(p2, p1);
  MOVE_TABLES[base] = [p1, p2, p3];
}

export class CubeState {
  public stickers: ColorCode[];

  constructor(stickers?: ColorCode[]) {
    if (stickers) {
      if (stickers.length !== 54) {
        throw new Error(`Expected 54 stickers, got ${stickers.length}`);
      }
      this.stickers = stickers.slice();
    } else {
      this.stickers = CubeState.createSolvedStickers(CFOP_DEFAULT_CENTERS);
    }
  }

  static createSolvedStickers(centers: Record<FaceName, ColorCode> = CFOP_DEFAULT_CENTERS): ColorCode[] {
    const arr: ColorCode[] = new Array(54);
    FACE_NAMES.forEach((face, fi) => {
      const col = centers[face];
      for (let i = 0; i < 9; i++) {
        arr[fi * 9 + i] = col;
      }
    });
    return arr;
  }

  static solvedCFOP(): CubeState {
    return new CubeState(CubeState.createSolvedStickers(CFOP_DEFAULT_CENTERS));
  }

  static solvedWCA(): CubeState {
    return new CubeState(CubeState.createSolvedStickers(WCA_CENTERS));
  }

  clone(): CubeState {
    return new CubeState(this.stickers);
  }

  applyMove(base: BaseMove, amount: 1 | 2 | 3 = 1): this {
    const perm = MOVE_TABLES[base][amount - 1];
    const next = new Array<ColorCode>(54);
    const s = this.stickers;
    for (let i = 0; i < 54; i++) {
      next[i] = s[perm[i]];
    }
    this.stickers = next;
    return this;
  }

  applyParsedMoves(moves: ParsedMove[]): this {
    for (const m of moves) {
      this.applyMove(m.base, m.amount);
    }
    return this;
  }

  applyAlg(alg: string): this {
    return this.applyParsedMoves(parseAlg(alg));
  }

  center(face: FaceName): ColorCode {
    const fi = FACE_NAMES.indexOf(face);
    return this.stickers[fi * 9 + 4];
  }

  getFace(face: FaceName): ColorCode[] {
    const fi = FACE_NAMES.indexOf(face);
    return this.stickers.slice(fi * 9, fi * 9 + 9);
  }

  setFace(face: FaceName, colors: ColorCode[]): void {
    const fi = FACE_NAMES.indexOf(face);
    for (let i = 0; i < 9; i++) {
      this.stickers[fi * 9 + i] = colors[i];
    }
  }

  isSolved(): boolean {
    const s = this.stickers;
    for (let f = 0; f < 6; f++) {
      const c = s[f * 9 + 4];
      for (let i = 0; i < 9; i++) {
        if (s[f * 9 + i] !== c) return false;
      }
    }
    return true;
  }

  /**
   * Relative color signature: maps each sticker color to which face's center matches it ('U','R','F','D','L','B').
   * This makes signatures completely color-neutral (works for any cross color & cube rotation!).
   */
  toRelativeString(): string {
    const colorToFace = new Map<ColorCode, FaceName>();
    FACE_NAMES.forEach((f, fi) => {
      colorToFace.set(this.stickers[fi * 9 + 4], f);
    });
    return this.stickers.map((c) => colorToFace.get(c) ?? '?').join('');
  }

  toKey(): string {
    return this.stickers.join('');
  }

  equals(other: CubeState): boolean {
    for (let i = 0; i < 54; i++) {
      if (this.stickers[i] !== other.stickers[i]) return false;
    }
    return true;
  }

  /**
   * Checks if the 4 bottom cross edges (DF, DR, DB, DL) are solved relative to current centers.
   */
  isCrossSolved(): boolean {
    const s = this.stickers;
    const d = s[31], f = s[22], r = s[13], b = s[49], l = s[40];
    return (
      s[28] === d && s[25] === f && // DF: D1=28, F7=25
      s[32] === d && s[16] === r && // DR: D5=32, R7=16
      s[34] === d && s[52] === b && // DB: D7=34, B7=52
      s[30] === d && s[43] === l    // DL: D3=30, L7=43
    );
  }

  /**
   * Checks if a specific F2L slot ('FR' | 'FL' | 'BR' | 'BL') is solved (both corner and edge match centers).
   */
  isSlotSolved(slot: 'FR' | 'FL' | 'BR' | 'BL'): boolean {
    const s = this.stickers;
    const d = s[31], f = s[22], r = s[13], b = s[49], l = s[40];
    switch (slot) {
      case 'FR':
        // Corner DFR: D2=29, F8=26, R6=15; Edge FR: F5=23, R3=12
        return s[29] === d && s[26] === f && s[15] === r && s[23] === f && s[12] === r;
      case 'FL':
        // Corner DFL: D0=27, F6=24, L8=44; Edge FL: F3=21, L5=41
        return s[27] === d && s[24] === f && s[44] === l && s[21] === f && s[41] === l;
      case 'BR':
        // Corner DBR: D8=35, B6=51, R8=17; Edge BR: B3=48, R5=14
        return s[35] === d && s[51] === b && s[17] === r && s[48] === b && s[14] === r;
      case 'BL':
        // Corner DBL: D6=33, B8=53, L6=42; Edge BL: B5=50, L3=39
        return s[33] === d && s[53] === b && s[42] === l && s[50] === b && s[39] === l;
    }
  }

  isF2LSolved(): boolean {
    return (
      this.isCrossSolved() &&
      this.isSlotSolved('FR') &&
      this.isSlotSolved('FL') &&
      this.isSlotSolved('BR') &&
      this.isSlotSolved('BL')
    );
  }

  /**
   * Checks if all 4 U-layer edges have the U-center color on top (Yellow Cross / EO solved).
   */
  isLLEdgesOriented(): boolean {
    const s = this.stickers;
    const u = s[4];
    return s[1] === u && s[3] === u && s[5] === u && s[7] === u;
  }

  /**
   * Checks if the entire U face has the U-center color (OLL solved).
   */
  isOLLSolved(): boolean {
    const s = this.stickers;
    const u = s[4];
    for (let i = 0; i < 9; i++) {
      if (s[i] !== u) return false;
    }
    return true;
  }

  /**
   * Returns 4-bit EO pattern of U-layer edges [UB, UR, UF, UL] (1 = oriented, 0 = flipped).
   */
  getLLEOPattern(): [number, number, number, number] {
    const s = this.stickers;
    const u = s[4];
    return [
      s[1] === u ? 1 : 0, // UB (U1)
      s[5] === u ? 1 : 0, // UR (U5)
      s[7] === u ? 1 : 0, // UF (U7)
      s[3] === u ? 1 : 0, // UL (U3)
    ];
  }

  /**
   * Re-orients the whole cube (via x/y/z rotations) so that `bottomColor` is on D
   * and (optionally) `frontColor` is on F. Returns the rotation string applied (e.g. "x2", "z'", "x2 y").
   */
  orientTo(bottomColor: ColorCode, preferredFront?: ColorCode): string {
    const rotations: string[] = [
      '', 'x', "x'", 'x2', 'z', "z'",
    ];
    const yRots = ['', 'y', "y'", 'y2'];

    let bestRot = '';
    for (const r1 of rotations) {
      for (const r2 of yRots) {
        const comb = [r1, r2].filter(Boolean).join(' ');
        const test = this.clone().applyAlg(comb);
        if (test.center('D') === bottomColor) {
          if (!preferredFront || test.center('F') === preferredFront) {
            this.stickers = test.stickers;
            return comb;
          }
          if (!bestRot) bestRot = comb;
        }
      }
    }
    if (bestRot) {
      this.applyAlg(bestRot);
      return bestRot;
    }
    return '';
  }
}

/**
 * Robust WCA / speedcubing move tokenizer.
 * Handles:
 * - Standard faces: U D R L F B
 * - Wide moves: u d r l f b AND Rw Lw Uw Dw Fw Bw
 * - Slice moves: M E S
 * - Rotations: x y z
 * - Modifiers: ', 2, 2' (e.g. U2' fingertrick prime treated as 180 deg)
 * - Missing spaces (e.g. "R'U") and parentheses/brackets "(R U R' U')"
 */
const WIDE_MAP: Record<string, BaseMove> = {
  Uw: 'u', Rw: 'r', Fw: 'f', Dw: 'd', Lw: 'l', Bw: 'b',
};

const MOVE_REGEX = /([URFDLB]w|[URFDLBurfdlbMESxyz])(2'|2|')?/g;

export function parseAlg(alg: string): ParsedMove[] {
  if (!alg) return [];
  // Strip comments or parentheses
  const cleaned = alg.replace(/[()[\],]/g, ' ');
  const moves: ParsedMove[] = [];
  let match: RegExpExecArray | null;
  MOVE_REGEX.lastIndex = 0;

  while ((match = MOVE_REGEX.exec(cleaned)) !== null) {
    const sym = match[1];
    const mod = match[2] || '';
    const base: BaseMove = (WIDE_MAP[sym] ?? sym) as BaseMove;
    let amount: 1 | 2 | 3 = 1;
    if (mod === '2' || mod === "2'") amount = 2;
    else if (mod === "'") amount = 3;

    moves.push({
      base,
      amount,
      raw: formatMove(base, amount),
    });
  }
  return moves;
}

export function formatMove(base: BaseMove, amount: 1 | 2 | 3): string {
  if (amount === 1) return base;
  if (amount === 2) return `${base}2`;
  return `${base}'`;
}

export function formatAlg(moves: ParsedMove[]): string {
  return moves.map((m) => formatMove(m.base, m.amount)).join(' ');
}

export function invertMove(m: ParsedMove): ParsedMove {
  const amount = ((4 - m.amount) % 4) as 1 | 2 | 3;
  return { base: m.base, amount, raw: formatMove(m.base, amount) };
}

export function invertAlg(alg: string): string {
  const moves = parseAlg(alg);
  return formatAlg(moves.reverse().map(invertMove));
}

const OPPOSITE_AXIS: Partial<Record<BaseMove, BaseMove>> = {
  U: 'D', D: 'U',
  R: 'L', L: 'R',
  F: 'B', B: 'F',
};

const AXIS_ORDER: Partial<Record<BaseMove, number>> = {
  U: 0, D: 1,
  R: 0, L: 1,
  F: 0, B: 1,
};

/**
 * Cancels adjacent redundant moves (e.g. R R' -> empty, U U -> U2, U D U' -> D).
 */
export function simplifyAlg(alg: string): string {
  const moves = parseAlg(alg);
  const stack: ParsedMove[] = [];

  for (const m of moves) {
    // Check if m commutes with top of stack (opposite face like U/D, R/L, F/B)
    // and merges with stack[stack.length - 2]
    let cur: ParsedMove | null = m;
    while (cur && stack.length > 0) {
      const top = stack[stack.length - 1];
      if (top.base === cur.base) {
        const sum: number = (top.amount + cur.amount) % 4;
        stack.pop();
        if (sum === 0) {
          cur = null;
        } else {
          cur = { base: cur.base, amount: sum as 1 | 2 | 3, raw: formatMove(cur.base, sum as 1 | 2 | 3) };
        }
      } else if (
        OPPOSITE_AXIS[top.base] === cur.base &&
        stack.length >= 2 &&
        stack[stack.length - 2].base === cur.base
      ) {
        // e.g. U D U' -> pop D, merge U + U', re-push D
        const savedTop = stack.pop()!;
        const prev = stack.pop()!;
        const sum = (prev.amount + cur.amount) % 4;
        if (sum !== 0) {
          stack.push({ base: cur.base, amount: sum as 1 | 2 | 3, raw: formatMove(cur.base, sum as 1 | 2 | 3) });
        }
        cur = savedTop;
      } else if (
        OPPOSITE_AXIS[top.base] === cur.base &&
        (AXIS_ORDER[cur.base] ?? 0) < (AXIS_ORDER[top.base] ?? 0)
      ) {
        // Canonical order on commuting opposite faces (U before D, R before L, F before B)
        const savedTop = stack.pop()!;
        stack.push(cur);
        cur = savedTop;
      } else {
        break;
      }
    }
    if (cur) stack.push(cur);
  }
  return formatAlg(stack);
}

/**
 * Counts moves in HTM (Half Turn Metric — rotations don't count, slices count as 2 or 1 in STM).
 */
export function countMoves(alg: string): { htm: number; stm: number; etm: number; rotations: number } {
  const moves = parseAlg(alg);
  let htm = 0;
  let stm = 0;
  let etm = 0;
  let rotations = 0;
  for (const m of moves) {
    etm++;
    if (m.base === 'x' || m.base === 'y' || m.base === 'z') {
      rotations++;
    } else if (m.base === 'M' || m.base === 'E' || m.base === 'S') {
      stm++;
      htm += 2;
    } else {
      stm++;
      htm++;
    }
  }
  return { htm, stm, etm, rotations };
}

/**
 * Transforms an algorithm by rotating it around Y (k = 1 means y, 2 means y2, 3 means y').
 * Specifically, if `alg` solves a case from front-right, `rotateAlgY(alg, 1)` performs the
 * equivalent physical moves rotated 90° clockwise around U (as if preceded by y and followed by y').
 */
function rotateMoveYCW(m: ParsedMove): ParsedMove {
  // Rotating physical action by y (looking from top CW: F->L, R->F, B->R, L->B):
  // Let's verify: if an alg acts on FR (R U R'), after rotating the alg so it acts on FL without cube rotation,
  // wait: y moves the FR slot to FL! Wait: looking from top, y rotates the cube CW (F moves to L, R moves to F).
  // So after `y`, the old R face is now at F! And old F is at L!
  // Thus applying `y <alg> y'` is equivalent to replacing R->F, F->L, L->B, B->R?
  // CHECK: On a cube, do `y R y'`:
  // 1. `y` moves R face to F, B face to R!
  // 2. `R` turns the NEW R face (which was originally B!).
  // 3. `y'` moves it back!
  // So `y R y' == B`!! And `y' R y == F`!!
  // Let's double check! `y'` moves R to B, F to R! So `y' F y == R`, `y' R y == B`?
  // Wait: `y` rotates cube CW looking from U: R goes to F, B goes to R.
  // So in `y <move> y'`, `<move>` acts on the face that MOVED INTO `<move>`'s slot during `y`:
  // - What moved into R? B! So `y R y' = B`.
  // - What moved into F? R! So `y F y' = R`.
  // - What moved into L? F! So `y L y' = F`.
  // - What moved into B? L! So `y B y' = L`.
  // Let's verify M, S, x, z for `y <move> y'`:
  // - `x` follows R -> `y x y'` acts on B-axis with same CW sense as R? R is +X CW (-90 around +X). B is -Z, and B' is -90 around +Z (Wait: B is +90 around +Z, F is -90 around +Z). Looking at B from +X->+Z? Let's test geometrically:
  //   Under `y` (rotYNeg90: (x,y,z)->(-z,y,x)), inverse `y'` is rotYPos90: (x,y,z)->(z,y,-x).
  //   Check `y R y'` on `(0, 1, -1)` [UB edge]:
  //   1. `y`: (0,1,-1) -> (1,1,0) [UR]
  //   2. `R` (x===1, rotXNeg90): (1,1,0) -> (1,0,-1) [BR]
  //   3. `y'`: (1,0,-1) -> (-1,0,-1) [BL]
  //   Compare with `B` on `(0, 1, -1)` [UB]: rotZPos90 -> `(-1, 0, -1)` [BL]!! EXACT MATCH!
  //   Check `y M y'`: M follows L -> `y L y' = F` -> so `y M y' = S`!
  //   Check on `(0, 1, 0)` [U center]: `y` -> (0,1,0); `M` (rotXPos90) -> (0,0,1) [F]; `y'` -> (1,0,0) [R].
  //   Compare `S` (rotZNeg90) on `(0,1,0)` -> `(1,0,0)` [R]!! EXACT MATCH!
  //   Check `y S y'`: `y` -> (0,1,0); `S` -> (1,0,0); `y'` -> (0,0,-1) [B]. Compare `M'` (rotXNeg90) on (0,1,0) -> (0,0,-1) [B]! So `y S y' = M'`!
  //   Check `y x y'`: `x` follows R -> `B` -> `z'`! Check on (0,1,0): `x` -> (0,0,-1); `y'` -> (-1,0,0) [L]. `z'` (rotZPos90) on (0,1,0) -> (-1,0,0) [L]! EXACT MATCH!
  //   Check `y z y'`: `z` follows F -> `R` -> `x`! Check on (0,1,0): `z` -> (1,0,0); `y'` -> (0,0,-1) [B]. `x` (rotXNeg90) on (0,1,0) -> (0,0,-1) [B]! EXACT MATCH!
  const map: Record<BaseMove, [BaseMove, boolean]> = {
    U: ['U', false], D: ['D', false], u: ['u', false], d: ['d', false], E: ['E', false], y: ['y', false],
    R: ['B', false], B: ['L', false], L: ['F', false], F: ['R', false],
    r: ['b', false], b: ['l', false], l: ['f', false], f: ['r', false],
    M: ['S', false], S: ['M', true],
    x: ['z', true], z: ['x', false],
  };
  const [nextBase, flip] = map[m.base];
  const amount = flip ? (((4 - m.amount) % 4) as 1 | 2 | 3) : m.amount;
  return { base: nextBase, amount, raw: formatMove(nextBase, amount) };
}

/**
 * Returns the alg physically equivalent to `y^k <alg> y^(-k)` (k in 0..3).
 */
export function conjugateAlgY(alg: string, k: number): string {
  const times = ((k % 4) + 4) % 4;
  let moves = parseAlg(alg);
  for (let t = 0; t < times; t++) {
    moves = moves.map(rotateMoveYCW);
  }
  return formatAlg(moves);
}

/**
 * Left-Right mirror of an algorithm (mirrors across X=0 plane: R<->L, U<->U', F<->F', D<->D', B<->B', M stays M, E<->E', S<->S', y<->y', z<->z', x stays x).
 * Useful to mirror FR F2L algorithms directly to FL, and BR directly to BL!
 */
export function mirrorAlgLR(alg: string): string {
  const moves = parseAlg(alg);
  const map: Record<BaseMove, [BaseMove, boolean]> = {
    R: ['L', true], L: ['R', true],
    r: ['l', true], l: ['r', true],
    U: ['U', true], u: ['u', true],
    D: ['D', true], d: ['d', true],
    F: ['F', true], f: ['f', true],
    B: ['B', true], b: ['b', true],
    M: ['M', false],
    E: ['E', true],
    S: ['S', true],
    x: ['x', false],
    y: ['y', true],
    z: ['z', true],
  };
  return formatAlg(
    moves.map((m) => {
      const [base, flip] = map[m.base];
      const amount = flip ? (((4 - m.amount) % 4) as 1 | 2 | 3) : m.amount;
      return { base, amount, raw: formatMove(base, amount) };
    })
  );
}

/**
 * Front-Back mirror of an algorithm (mirrors across Z=0 plane: F<->B, R<->R', L<->L', U<->U', D<->D', M<->M', E<->E', S stays S).
 * Mirrors FR F2L algorithms directly to BR (back-right slot) and FL to BL (back-left slot) — ZERO cube rotations!
 */
export function mirrorAlgFB(alg: string): string {
  const moves = parseAlg(alg);
  const map: Record<BaseMove, [BaseMove, boolean]> = {
    F: ['B', true], B: ['F', true],
    f: ['b', true], b: ['f', true],
    R: ['R', true], r: ['r', true],
    L: ['L', true], l: ['l', true],
    U: ['U', true], u: ['u', true],
    D: ['D', true], d: ['d', true],
    M: ['M', true],
    E: ['E', true],
    S: ['S', false],
    x: ['x', true],
    y: ['y', true],
    z: ['z', false],
  };
  return formatAlg(
    moves.map((m) => {
      const [base, flip] = map[m.base];
      const amount = flip ? (((4 - m.amount) % 4) as 1 | 2 | 3) : m.amount;
      return { base, amount, raw: formatMove(base, amount) };
    })
  );
}

/**
 * Eliminates cube rotations (x, y, z) from an algorithm by rewriting subsequent moves in the initial frame,
 * returning both the rotation-free face/wide/slice alg and the net cube rotation at the end.
 */
export function getAlgOrder(alg: string): number {
  const moves = parseAlg(alg);
  if (moves.length === 0) return 1;
  // Filter out pure whole-cube rotations so we measure relative state order
  const start = CubeState.solvedCFOP();
  const startRel = start.toRelativeString();
  const cur = start.clone();
  for (let n = 1; n <= 1260; n++) {
    cur.applyParsedMoves(moves);
    if (cur.toRelativeString() === startRel) return n;
  }
  return 0;
}

/**
 * Generates a clean random WCA-style scramble of `length` moves (default 20).
 */
export function generateScramble(length = 20): string {
  const faces: BaseMove[] = ['U', 'D', 'R', 'L', 'F', 'B'];
  const axisOf: Record<string, number> = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
  const mods: Array<1 | 2 | 3> = [1, 2, 3];
  const out: ParsedMove[] = [];

  for (let i = 0; i < length; i++) {
    let face: BaseMove;
    while (true) {
      face = faces[Math.floor(Math.random() * faces.length)];
      if (out.length >= 1 && out[out.length - 1].base === face) continue;
      if (
        out.length >= 2 &&
        axisOf[out[out.length - 1].base] === axisOf[face] &&
        out[out.length - 2].base === face
      ) {
        continue;
      }
      break;
    }
    const amount = mods[Math.floor(Math.random() * mods.length)];
    out.push({ base: face, amount, raw: formatMove(face, amount) });
  }
  return formatAlg(out);
}
