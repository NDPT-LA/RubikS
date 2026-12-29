import { CubeState, countMoves, formatMove } from '../cube/cubeState';
import type { BaseMove } from '../cube/cubeState';
import { CORNER_FACELETS, EDGE_FACELETS } from '../cube/validator';

// 18 HTM face moves: U, U2, U', D, D2, D', R, R2, R', L, L2, L', F, F2, F', B, B2, B'
const FACE_BASES: BaseMove[] = ['U', 'D', 'R', 'L', 'F', 'B'];
const MOVE_LIST: Array<{ base: BaseMove; amount: 1 | 2 | 3; faceIdx: number; label: string; cost: number }> = [];

for (let fi = 0; fi < 6; fi++) {
  const base = FACE_BASES[fi];
  // Slight ergonomic cost: B moves slightly less ergonomic on tie-breaks
  const cost = base === 'B' ? 1.35 : base === 'L' ? 1.05 : 1.0;
  for (const amount of [1, 2, 3] as const) {
    MOVE_LIST.push({ base, amount, faceIdx: fi, label: formatMove(base, amount), cost });
  }
}

// Derived automatically from CubeState geometry (zero manual tables!)
// Oriented edge state: slot * 2 + ori (0..23). Oriented corner state: slot * 3 + ori (0..23).
const EDGE_TRANS: Uint8Array[] = [];   // [18][24] -> next oriented edge state
const CORNER_TRANS: Uint8Array[] = []; // [18][24] -> next oriented corner state

// Solved edge states for cross edges:
// EDGE_FACELETS: 0=UR,1=UF,2=UL,3=UB, 4=DR,5=DF,6=DL,7=DB, 8=FR,9=FL,10=BL,11=BR
const CROSS_SOLVED = [4 * 2, 5 * 2, 6 * 2, 7 * 2]; // [8, 10, 12, 14]

// F2L slot piece indices:
// CORNER_FACELETS: 4=DFR, 5=DLF, 6=DBL, 7=DRB
// EDGE_FACELETS:   8=FR,  9=FL,  10=BL, 11=BR
const F2L_SLOT_DEFS: Array<{
  slot: 'FR' | 'FL' | 'BR' | 'BL';
  cornerIdx: number;
  edgeIdx: number;
}> = [
  { slot: 'FR', cornerIdx: 4, edgeIdx: 8 },
  { slot: 'FL', cornerIdx: 5, edgeIdx: 9 },
  { slot: 'BL', cornerIdx: 6, edgeIdx: 10 },
  { slot: 'BR', cornerIdx: 7, edgeIdx: 11 },
];

let _initialized = false;
// Two 2-edge pair PDBs: (DR, DL) and (DF, DB) => size 24*24 = 576 each!
let pdbPairA: Uint8Array;
let pdbPairB: Uint8Array;
// 1-pair F2L PDB for each slot: cornerState (0..23) * 24 + edgeState (0..23) => 576
let pdbF2L: Record<'FR' | 'FL' | 'BR' | 'BL', Uint8Array>;

function initTables(): void {
  if (_initialized) return;
  _initialized = true;

  const solved = CubeState.solvedCFOP();
  const s0 = solved.stickers;

  // Color pairs of solved edges & triplets of solved corners
  const edgeColors = EDGE_FACELETS.map(([a, b]) => [s0[a], s0[b]] as const);
  const cornerColors = CORNER_FACELETS.map(([a, b, c]) => [s0[a], s0[b], s0[c]] as const);

  for (let m = 0; m < 18; m++) {
    const mv = MOVE_LIST[m];
    const c = solved.clone().applyMove(mv.base, mv.amount);
    const s = c.stickers;

    const eTrans = new Uint8Array(24);
    for (let origSlot = 0; origSlot < 12; origSlot++) {
      const [c0, c1] = edgeColors[origSlot];
      // Find where origSlot piece ended up in c
      for (let dest = 0; dest < 12; dest++) {
        const [a, b] = EDGE_FACELETS[dest];
        if (s[a] === c0 && s[b] === c1) {
          eTrans[origSlot * 2 + 0] = dest * 2 + 0;
          eTrans[origSlot * 2 + 1] = dest * 2 + 1;
          break;
        }
        if (s[a] === c1 && s[b] === c0) {
          eTrans[origSlot * 2 + 0] = dest * 2 + 1;
          eTrans[origSlot * 2 + 1] = dest * 2 + 0;
          break;
        }
      }
    }
    EDGE_TRANS.push(eTrans);

    const cTrans = new Uint8Array(24);
    for (let origSlot = 0; origSlot < 8; origSlot++) {
      const [c0, c1, c2] = cornerColors[origSlot];
      for (let dest = 0; dest < 8; dest++) {
        const [a, b, d] = CORNER_FACELETS[dest];
        let delta = -1;
        if (s[a] === c0 && s[b] === c1 && s[d] === c2) delta = 0;
        else if (s[b] === c0 && s[d] === c1 && s[a] === c2) delta = 1;
        else if (s[d] === c0 && s[a] === c1 && s[b] === c2) delta = 2;
        if (delta !== -1) {
          for (let o = 0; o < 3; o++) {
            cTrans[origSlot * 3 + o] = dest * 3 + ((o + delta) % 3);
          }
          break;
        }
      }
    }
    CORNER_TRANS.push(cTrans);
  }

  // BFS for 2-edge pair PDB
  function build2EdgePDB(goalA: number, goalB: number): Uint8Array {
    const dist = new Uint8Array(576);
    dist.fill(255);
    const start = goalA * 24 + goalB;
    dist[start] = 0;
    const queue = new Int32Array(576);
    let head = 0, tail = 0;
    queue[tail++] = start;
    while (head < tail) {
      const cur = queue[head++];
      const d = dist[cur];
      const ea = (cur / 24) | 0;
      const eb = cur % 24;
      for (let m = 0; m < 18; m++) {
        const na = EDGE_TRANS[m][ea];
        const nb = EDGE_TRANS[m][eb];
        const next = na * 24 + nb;
        if (dist[next] === 255) {
          dist[next] = d + 1;
          queue[tail++] = next;
        }
      }
    }
    return dist;
  }

  pdbPairA = build2EdgePDB(CROSS_SOLVED[0], CROSS_SOLVED[2]); // DR, DL
  pdbPairB = build2EdgePDB(CROSS_SOLVED[1], CROSS_SOLVED[3]); // DF, DB

  // BFS for 1-F2L-pair PDB (1 corner + 1 edge)
  function buildF2LPairPDB(goalC: number, goalE: number): Uint8Array {
    const dist = new Uint8Array(576);
    dist.fill(255);
    const start = goalC * 24 + goalE;
    dist[start] = 0;
    const queue = new Int32Array(576);
    let head = 0, tail = 0;
    queue[tail++] = start;
    while (head < tail) {
      const cur = queue[head++];
      const d = dist[cur];
      const cc = (cur / 24) | 0;
      const ee = cur % 24;
      for (let m = 0; m < 18; m++) {
        const nc = CORNER_TRANS[m][cc];
        const ne = EDGE_TRANS[m][ee];
        const next = nc * 24 + ne;
        if (dist[next] === 255) {
          dist[next] = d + 1;
          queue[tail++] = next;
        }
      }
    }
    return dist;
  }

  pdbF2L = {
    FR: buildF2LPairPDB(4 * 3, 8 * 2),
    FL: buildF2LPairPDB(5 * 3, 9 * 2),
    BL: buildF2LPairPDB(6 * 3, 10 * 2),
    BR: buildF2LPairPDB(7 * 3, 11 * 2),
  };
}

/**
 * Extracts current oriented edge states for [DR, DF, DL, DB] relative to cube's current centers.
 */
function extractCrossStates(cube: CubeState): [number, number, number, number] {
  const s = cube.stickers;
  const d = s[31], r = s[13], f = s[22], l = s[40], b = s[49];
  const targets: Array<[string, string]> = [
    [d, r], // DR
    [d, f], // DF
    [d, l], // DL
    [d, b], // DB
  ];
  const out: number[] = [0, 0, 0, 0];
  for (let t = 0; t < 4; t++) {
    const [c0, c1] = targets[t];
    for (let slot = 0; slot < 12; slot++) {
      const [a, bIdx] = EDGE_FACELETS[slot];
      if (s[a] === c0 && s[bIdx] === c1) {
        out[t] = slot * 2 + 0;
        break;
      }
      if (s[a] === c1 && s[bIdx] === c0) {
        out[t] = slot * 2 + 1;
        break;
      }
    }
  }
  return out as [number, number, number, number];
}

function extractF2LPairState(
  cube: CubeState,
  slot: 'FR' | 'FL' | 'BR' | 'BL'
): [number, number] {
  const s = cube.stickers;
  const d = s[31], r = s[13], f = s[22], l = s[40], b = s[49];
  const cornerTargets: Record<typeof slot, [string, string, string]> = {
    FR: [d, f, r], // DFR
    FL: [d, l, f], // DLF
    BL: [d, b, l], // DBL
    BR: [d, r, b], // DRB
  };
  const edgeTargets: Record<typeof slot, [string, string]> = {
    FR: [f, r],
    FL: [f, l],
    BL: [b, l],
    BR: [b, r],
  };

  const [c0, c1, c2] = cornerTargets[slot];
  let cState = 0;
  for (let ci = 0; ci < 8; ci++) {
    const [a, bIdx, dIdx] = CORNER_FACELETS[ci];
    if (s[a] === c0 && s[bIdx] === c1 && s[dIdx] === c2) { cState = ci * 3 + 0; break; }
    if (s[bIdx] === c0 && s[dIdx] === c1 && s[a] === c2) { cState = ci * 3 + 1; break; }
    if (s[dIdx] === c0 && s[a] === c1 && s[bIdx] === c2) { cState = ci * 3 + 2; break; }
  }

  const [e0, e1] = edgeTargets[slot];
  let eState = 0;
  for (let ei = 0; ei < 12; ei++) {
    const [a, bIdx] = EDGE_FACELETS[ei];
    if (s[a] === e0 && s[bIdx] === e1) { eState = ei * 2 + 0; break; }
    if (s[a] === e1 && s[bIdx] === e0) { eState = ei * 2 + 1; break; }
  }
  return [cState, eState];
}

// Opposite face pruning: prevent redundant commutative pairs like D U after U D (canonical: 0 before 1, 2 before 3, 4 before 5)
function canFollow(prevFace: number, nextFace: number): boolean {
  if (prevFace === -1) return true;
  if (prevFace === nextFace) return false;
  // Same axis pairs: (0=U, 1=D), (2=R, 3=L), (4=F, 5=B)
  if ((prevFace >> 1) === (nextFace >> 1) && prevFace > nextFace) return false;
  return true;
}

export interface CrossSolution {
  moves: string;
  htm: number;
  isXCross: boolean;
  xcrossSlot?: 'FR' | 'FL' | 'BR' | 'BL';
  normalCrossMoves: string;
  normalCrossHtm: number;
  explanation: string;
}

/**
 * Finds optimal Cross (0-8 moves) and optionally checks for an efficient X-Cross (<= min(cross+2, 8) moves).
 */
export function solveCross(cube: CubeState, allowXCross = true): CrossSolution {
  initTables();

  const [e0, e1, e2, e3] = extractCrossStates(cube);
  const path = new Int32Array(12);
  let bestCrossMoves = '';
  let bestCrossScore = Infinity;
  let foundCrossLen = 0;

  if (e0 === CROSS_SOLVED[0] && e1 === CROSS_SOLVED[1] && e2 === CROSS_SOLVED[2] && e3 === CROSS_SOLVED[3]) {
    bestCrossMoves = '';
    foundCrossLen = 0;
  } else {
    let nodes = 0;
    const MAX_NODES = 120000;
    let solutionsAtDepth = 0;

    function dfsCross(
      depth: number,
      rem: number,
      prevFace: number,
      a0: number,
      a1: number,
      a2: number,
      a3: number,
      ergoScore: number
    ): void {
      if (nodes > MAX_NODES || solutionsAtDepth >= 8) return;
      nodes++;
      const h = Math.max(pdbPairA[a0 * 24 + a2], pdbPairB[a1 * 24 + a3]);
      if (h > rem) return;
      if (rem === 0) {
        if (a0 === CROSS_SOLVED[0] && a1 === CROSS_SOLVED[1] && a2 === CROSS_SOLVED[2] && a3 === CROSS_SOLVED[3]) {
          solutionsAtDepth++;
          if (ergoScore < bestCrossScore) {
            bestCrossScore = ergoScore;
            const toks: string[] = [];
            for (let i = 0; i < depth; i++) toks.push(MOVE_LIST[path[i]].label);
            bestCrossMoves = toks.join(' ');
          }
        }
        return;
      }
      for (let m = 0; m < 18; m++) {
        const mv = MOVE_LIST[m];
        if (!canFollow(prevFace, mv.faceIdx)) continue;
        path[depth] = m;
        dfsCross(
          depth + 1,
          rem - 1,
          mv.faceIdx,
          EDGE_TRANS[m][a0],
          EDGE_TRANS[m][a1],
          EDGE_TRANS[m][a2],
          EDGE_TRANS[m][a3],
          ergoScore + mv.cost
        );
      }
    }

    const startH = Math.max(pdbPairA[e0 * 24 + e2], pdbPairB[e1 * 24 + e3]);
    for (let maxD = startH; maxD <= 8; maxD++) {
      nodes = 0;
      solutionsAtDepth = 0;
      bestCrossScore = Infinity;
      dfsCross(0, maxD, -1, e0, e1, e2, e3, 0);
      if (solutionsAtDepth > 0) {
        foundCrossLen = maxD;
        break;
      }
    }
  }

  // Check if normal cross ALREADY happened to preserve/solve an F2L slot!
  const afterNormal = cube.clone().applyAlg(bestCrossMoves);
  for (const def of F2L_SLOT_DEFS) {
    if (afterNormal.isSlotSolved(def.slot)) {
      return {
        moves: bestCrossMoves,
        htm: foundCrossLen,
        isXCross: true,
        xcrossSlot: def.slot,
        normalCrossMoves: bestCrossMoves,
        normalCrossHtm: foundCrossLen,
        explanation:
          foundCrossLen === 0
            ? `Cross và slot ${def.slot} đã hoàn chỉnh sẵn!`
            : `Cross tối ưu ${foundCrossLen} nước đồng thời bảo toàn/tạo sẵn cặp F2L ${def.slot} (Free X-Cross)!`,
      };
    }
  }

  // Optional X-Cross search (fast capped IDA* up to min(cross + 2, 8) moves)
  if (allowXCross && foundCrossLen <= 7) {
    const xcrossCap = Math.min(foundCrossLen + 2, 8);
    let bestXMoves = '';
    let bestXLen = 99;
    let bestXSlot: 'FR' | 'FL' | 'BR' | 'BL' | undefined;

    for (const def of F2L_SLOT_DEFS) {
      const [cStart, eStart] = extractF2LPairState(cube, def.slot);
      const goalC = def.cornerIdx * 3;
      const goalE = def.edgeIdx * 2;
      const f2lPdb = pdbF2L[def.slot];
      const h0 = Math.max(
        pdbPairA[e0 * 24 + e2],
        pdbPairB[e1 * 24 + e3],
        f2lPdb[cStart * 24 + eStart]
      );
      if (h0 > xcrossCap || h0 >= bestXLen) continue;

      let found = false;
      let nodes = 0;
      const MAX_X_NODES = 60000;

      function dfsX(
        depth: number,
        rem: number,
        prevFace: number,
        a0: number,
        a1: number,
        a2: number,
        a3: number,
        cs: number,
        es: number
      ): void {
        if (found || nodes > MAX_X_NODES) return;
        nodes++;
        const h = Math.max(
          pdbPairA[a0 * 24 + a2],
          pdbPairB[a1 * 24 + a3],
          f2lPdb[cs * 24 + es]
        );
        if (h > rem) return;
        if (rem === 0) {
          if (
            a0 === CROSS_SOLVED[0] &&
            a1 === CROSS_SOLVED[1] &&
            a2 === CROSS_SOLVED[2] &&
            a3 === CROSS_SOLVED[3] &&
            cs === goalC &&
            es === goalE
          ) {
            found = true;
            const toks: string[] = [];
            for (let i = 0; i < depth; i++) toks.push(MOVE_LIST[path[i]].label);
            bestXMoves = toks.join(' ');
            bestXLen = depth;
            bestXSlot = def.slot;
          }
          return;
        }
        for (let m = 0; m < 18; m++) {
          const mv = MOVE_LIST[m];
          if (!canFollow(prevFace, mv.faceIdx)) continue;
          path[depth] = m;
          dfsX(
            depth + 1,
            rem - 1,
            mv.faceIdx,
            EDGE_TRANS[m][a0],
            EDGE_TRANS[m][a1],
            EDGE_TRANS[m][a2],
            EDGE_TRANS[m][a3],
            CORNER_TRANS[m][cs],
            EDGE_TRANS[m][es]
          );
          if (found) return;
        }
      }

      for (let d = h0; d <= Math.min(xcrossCap, bestXLen - 1); d++) {
        nodes = 0;
        dfsX(0, d, -1, e0, e1, e2, e3, cStart, eStart);
        if (found) break;
      }
    }

    if (bestXSlot && bestXMoves) {
      const extra = bestXLen - foundCrossLen;
      return {
        moves: bestXMoves,
        htm: bestXLen,
        isXCross: true,
        xcrossSlot: bestXSlot,
        normalCrossMoves: bestCrossMoves,
        normalCrossHtm: foundCrossLen,
        explanation:
          extra <= 0
            ? `🔥 X-Cross siêu tối ưu (${bestXLen} nước — ngang bằng Cross thường!) giải luôn slot ${bestXSlot}!`
            : `🔥 X-Cross chỉ tốn thêm ${extra} nước so với Cross thường (${foundCrossLen} → ${bestXLen} HTM) nhưng hoàn thành luôn cặp F2L ${bestXSlot} (thường tốn 7-8 nước)!`,
      };
    }
  }

  // Generate helpful explanation for standard cross
  const moveStats = countMoves(bestCrossMoves);
  const endsWithD = /\bD['2]?$/.test(bestCrossMoves.trim());
  const explanation =
    foundCrossLen === 0
      ? 'Cross đã được giải sẵn — vào thẳng F2L!'
      : endsWithD
      ? `Cross tối ưu ${moveStats.htm} nước — đặt tương đối các cạnh rồi xoay đáy D cuối để khớp 4 tâm (kỹ thuật Relative Cross chuẩn pro).`
      : `Cross tối ưu ${moveStats.htm} nước — ưu tiên các mặt R/U/F/D dễ thao tác ngón tay.`;

  return {
    moves: bestCrossMoves,
    htm: foundCrossLen,
    isXCross: false,
    normalCrossMoves: bestCrossMoves,
    normalCrossHtm: foundCrossLen,
    explanation,
  };
}
