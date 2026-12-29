import {
  CubeState,
  countMoves,
  mirrorAlgFB,
  mirrorAlgLR,
  parseAlg,
  simplifyAlg,
} from '../cube/cubeState';
import {
  lookupF2LFR,
  lookupWVFR,
  lookupZBLSFR,
} from '../data/algDb';
import type { AlternativeAlg, SolveMethod, SolveStep } from './types';

export type F2LSlot = 'FR' | 'FL' | 'BR' | 'BL';
const ALL_SLOTS: F2LSlot[] = ['FR', 'FL', 'BR', 'BL'];

interface Candidate {
  slot: F2LSlot;
  stage: 'F2L' | 'ZBLS' | 'WV';
  caseId: string;
  caseName: string;
  moves: string;
  htm: number;
  rotations: number;
  score: number;
  trickBadge?: string;
  explanation: string;
  setupForPractice?: string;
  alternatives: AlternativeAlg[];
}

function countBMoves(alg: string): number {
  return parseAlg(alg).filter((m) => m.base === 'B' || m.base === 'b').length;
}

function countGoodLLEdges(cube: CubeState): number {
  const [a, b, c, d] = cube.getLLEOPattern();
  return a + b + c + d;
}

/**
 * Checks whether Cross and all `alreadySolved` slots PLUS `targetSlot` are solved after applying `alg`.
 */
function verifyF2LCandidate(
  cube: CubeState,
  alg: string,
  alreadySolved: F2LSlot[],
  targetSlot: F2LSlot,
  requireEO = false,
  requireOLL = false
): CubeState | null {
  const next = cube.clone().applyAlg(alg);
  if (!next.isCrossSolved()) return null;
  // Wait: if `alg` contained a y rotation, the physical slot names rotated!
  // Let's track where each solved slot moved under the net y rotation of `alg`!
  const netY = getNetYRotation(alg);
  for (const s of alreadySolved) {
    if (!next.isSlotSolved(rotateSlotName(s, netY))) return null;
  }
  if (!next.isSlotSolved(rotateSlotName(targetSlot, netY))) return null;
  if (requireEO && !next.isLLEdgesOriented()) return null;
  if (requireOLL && !next.isOLLSolved()) return null;
  return next;
}

function getNetYRotation(alg: string): number {
  let y = 0;
  for (const m of parseAlg(alg)) {
    if (m.base === 'y') y = (y + m.amount) % 4;
    else if (m.base === 'd') y = (y + (4 - m.amount)) % 4; // d rotates E+D = y' on centers!
    else if (m.base === 'u') y = (y + m.amount) % 4;       // u rotates E'+U = y on centers!
    else if (m.base === 'E') y = (y + (4 - m.amount)) % 4;
  }
  return y;
}

// Under `y` (CW looking from top: R->F, F->L, L->B, B->R):
// FR -> FL, FL -> BL, BL -> BR, BR -> FR
function rotateSlotName(slot: F2LSlot, yCount: number): F2LSlot {
  const ring: F2LSlot[] = ['FR', 'FL', 'BL', 'BR'];
  const idx = ring.indexOf(slot);
  return ring[(idx + yCount) % 4];
}

/**
 * Builds a virtual CubeState where `slot` is transformed into the FR position via mirroring
 * so we can do O(1) lookup in the FR F2L/ZBLS/WV tables and mirror the resulting alg back!
 */
function transformCubeSlotToFR(cube: CubeState, slot: F2LSlot): {
  virtualCube: CubeState;
  backTransform: (frAlg: string) => string;
} {
  if (slot === 'FR') {
    return { virtualCube: cube.clone(), backTransform: (a) => a };
  }
  if (slot === 'FL') {
    // Mirror LR of cube stickers across X=0 (swap L<->R and flip cols on U,F,D,B)
    return {
      virtualCube: mirrorCubeLR(cube),
      backTransform: (a) => mirrorAlgLR(a),
    };
  }
  if (slot === 'BR') {
    return {
      virtualCube: mirrorCubeFB(cube),
      backTransform: (a) => mirrorAlgFB(a),
    };
  }
  return {
    virtualCube: mirrorCubeLR(mirrorCubeFB(cube)),
    backTransform: (a) => mirrorAlgLR(mirrorAlgFB(a)),
  };
}

function mirrorFaceH(face: string[]): string[] {
  return [
    face[2], face[1], face[0],
    face[5], face[4], face[3],
    face[8], face[7], face[6],
  ];
}

function mirrorFaceV(face: string[]): string[] {
  return [
    face[6], face[7], face[8],
    face[3], face[4], face[5],
    face[0], face[1], face[2],
  ];
}

function mirrorCubeLR(cube: CubeState): CubeState {
  // Across X=0 plane: R <-> L (mirrored horizontally), U/F/D/B mirrored horizontally
  const U = mirrorFaceH(cube.getFace('U'));
  const R = mirrorFaceH(cube.getFace('L'));
  const F = mirrorFaceH(cube.getFace('F'));
  const D = mirrorFaceH(cube.getFace('D'));
  const L = mirrorFaceH(cube.getFace('R'));
  const B = mirrorFaceH(cube.getFace('B'));
  return new CubeState([...U, ...R, ...F, ...D, ...L, ...B] as any);
}

function mirrorCubeFB(cube: CubeState): CubeState {
  // Across Z=0 plane: F <-> B (mirrored horizontally), R & L mirrored horizontally, U & D mirrored vertically
  const U = mirrorFaceV(cube.getFace('U'));
  const R = mirrorFaceH(cube.getFace('R'));
  const F = mirrorFaceH(cube.getFace('B'));
  const D = mirrorFaceV(cube.getFace('D'));
  const L = mirrorFaceH(cube.getFace('L'));
  const B = mirrorFaceH(cube.getFace('F'));
  return new CubeState([...U, ...R, ...F, ...D, ...L, ...B] as any);
}

const SLOT_TO_Y_ROT: Record<F2LSlot, string> = {
  FR: '',
  BR: 'y',
  BL: 'y2',
  FL: "y'",
};

/**
 * Checks for true Keyhole tricks on `slot` whenever another slot `emptySlot` is currently unsolved!
 */
function findKeyholeCandidate(
  cube: CubeState,
  slot: F2LSlot,
  alreadySolved: F2LSlot[],
  emptySlots: F2LSlot[]
): Candidate | null {
  if (emptySlots.length === 0) return null;

  const s = cube.stickers;
  const d = s[31], f = s[22], r = s[13], b = s[49], l = s[40];

  const cornerSolvedMap: Record<F2LSlot, boolean> = {
    FR: s[29] === d && s[26] === f && s[15] === r,
    FL: s[27] === d && s[24] === f && s[44] === l,
    BR: s[35] === d && s[51] === b && s[17] === r,
    BL: s[33] === d && s[53] === b && s[42] === l,
  };
  const edgeSolvedMap: Record<F2LSlot, boolean> = {
    FR: s[23] === f && s[12] === r,
    FL: s[21] === f && s[41] === l,
    BR: s[48] === b && s[14] === r,
    BL: s[50] === b && s[39] === l,
  };

  const cSolved = cornerSolvedMap[slot];
  const eSolved = edgeSolvedMap[slot];
  // Keyhole applies when EITHER corner OR edge of `slot` is already solved, not both!
  if (cSolved === eSolved) return null;

  // Try D alignment -> clean 3-move insert into slot -> undo D!
  const dAligns = ['D', "D'", 'D2'];
  const dUndos = ["D'", 'D', 'D2'];
  const uAUFs = ['', 'U', "U'", 'U2'];

  const edgeInserts: Record<F2LSlot, string[]> = {
    FR: ["R U' R'", "R U R'", "F' U F", "F' U' F"],
    FL: ["L' U L", "L' U' L", "F U' F'", "F U F'"],
    BR: ["R' U R", "R' U' R"],
    BL: ["L U' L'", "L U L'"],
  };
  const cornerInserts: Record<F2LSlot, string[]> = {
    FR: ["R U' R'", "R U R'", "F' U' F", "F' U F"],
    FL: ["L' U L", "L' U' L", "F U F'", "F U' F'"],
    BR: ["R' U' R", "R' U R"],
    BL: ["L U L'", "L U' L'"],
  };

  const inserts = cSolved ? edgeInserts[slot] : cornerInserts[slot];
  let best: Candidate | null = null;

  for (let di = 0; di < dAligns.length; di++) {
    for (const auf of uAUFs) {
      for (const ins of inserts) {
        const alg = simplifyAlg(`${dAligns[di]} ${auf} ${ins} ${dUndos[di]}`);
        const res = verifyF2LCandidate(cube, alg, alreadySolved, slot);
        if (!res) continue;
        const stats = countMoves(alg);
        const score = stats.htm - 1.2; // Strong reward for clean 5-move keyhole!
        if (!best || score < best.score) {
          const pieceName = cSolved ? 'cạnh' : 'góc';
          const fixedName = cSolved ? 'góc' : 'cạnh';
          best = {
            slot,
            stage: 'F2L',
            caseId: `KEYHOLE-${slot}`,
            caseName: `Keyhole (${slot})`,
            moves: alg,
            htm: stats.htm,
            rotations: 0,
            score,
            trickBadge: '🔑 Keyhole Trick',
            explanation: `${fixedName.toUpperCase()} của slot ${slot} đã đúng vị trí và còn slot trống (${emptySlots.join(', ')}) → xoay đáy ${dAligns[di]} đưa slot trống vào làm lỗ khóa, nhét ${pieceName} trong 3 nước (${ins}) rồi trả đáy ${dUndos[di]}! Siêu ngắn & 0 xoay cube.`,
            alternatives: [],
          };
        }
      }
    }
  }
  return best;
}

/**
 * Generates direct F2L / ZBLS / WV candidates for `slot` (both rotationless mirrored AND y-rotated!).
 */
function findDirectSlotCandidates(
  cube: CubeState,
  slot: F2LSlot,
  alreadySolved: F2LSlot[],
  isLastSlot: boolean,
  method: SolveMethod,
  preferBackSlots: boolean
): Candidate[] {
  const candidates: Candidate[] = [];
  const backBonus = preferBackSlots && (slot === 'BR' || slot === 'BL') ? -0.9 : 0;

  // -----------------------------------------------------------------------
  // 1. Winter Variation (WVLS) on last slot in cfop_tricks mode!
  // -----------------------------------------------------------------------
  if (isLastSlot && method === 'cfop_tricks') {
    for (const useMirror of [true, false]) {
      const yPre = useMirror ? '' : SLOT_TO_Y_ROT[slot];
      const { virtualCube, backTransform } = useMirror
        ? transformCubeSlotToFR(cube, slot)
        : { virtualCube: cube.clone().applyAlg(yPre), backTransform: (a: string) => a };

      const wvMatch = lookupWVFR(virtualCube);
      if (wvMatch) {
        const allAlgs = [wvMatch.entry.alg, ...wvMatch.entry.alts];
        for (const raw of allAlgs) {
          const frFull = simplifyAlg(`${wvMatch.preAUF} ${raw}`);
          const actual = simplifyAlg(`${yPre} ${backTransform(frFull)}`);
          if (!verifyF2LCandidate(cube, actual, alreadySolved, slot, true, true)) continue;
          const stats = countMoves(actual);
          if (countBMoves(actual) > 0) continue;
          // Winter Variation skips an entire ~9-10 move OLL step!
          const score = stats.htm - 7.5 + stats.rotations * 2.0;
          candidates.push({
            slot,
            stage: 'WV',
            caseId: wvMatch.entry.id,
            caseName: wvMatch.entry.name,
            moves: actual,
            htm: stats.htm,
            rotations: stats.rotations,
            score,
            trickBadge: '❄️ Winter Variation (OLL Skip!)',
            explanation: `4 cạnh vàng đã hướng lên và cặp cuối đã sẵn sàng → dùng ${wvMatch.entry.name} để nhét F2L-4 ĐỒNG THỜI giải luôn toàn bộ OLL (bỏ qua 1 bước LL!).`,
            setupForPractice: wvMatch.entry.setup,
            alternatives: [],
          });
          break;
        }
      }
    }
  }

  // -----------------------------------------------------------------------
  // 2. ZBLS (Last Slot with Full Edge Orientation -> guarantees Yellow Cross!)
  // -----------------------------------------------------------------------
  if (isLastSlot && (method === 'zbls_zbll' || method === 'cfop_coll')) {
    const zblsCands: Candidate[] = [];
    for (const useMirror of [true, false]) {
      if (useMirror && slot === 'FR') {
        // Handled once when useMirror = true
      } else if (!useMirror && slot === 'FR') {
        continue;
      }
      const yPre = useMirror ? '' : SLOT_TO_Y_ROT[slot];
      const { virtualCube, backTransform } = useMirror
        ? transformCubeSlotToFR(cube, slot)
        : { virtualCube: cube.clone().applyAlg(yPre), backTransform: (a: string) => a };

      const match = lookupZBLSFR(virtualCube);
      if (!match) continue;
      const allAlgs = [match.entry.alg, ...match.entry.alts];
      for (const raw of allAlgs) {
        const frFull = simplifyAlg(`${match.preAUF} ${raw}`);
        const actual = simplifyAlg(`${yPre} ${backTransform(frFull)}`);
        if (!verifyF2LCandidate(cube, actual, alreadySolved, slot, true, false)) continue;
        const stats = countMoves(actual);
        const bCount = countBMoves(actual);
        const score = stats.htm + stats.rotations * 2.2 + bCount * 2.2;
        zblsCands.push({
          slot,
          stage: 'ZBLS',
          caseId: match.entry.id,
          caseName: match.entry.name,
          moves: actual,
          htm: stats.htm,
          rotations: stats.rotations,
          score,
          trickBadge: method === 'zbls_zbll' ? '⚡ ZBLS → Mở ZBLL' : '⚡ ZBLS → Mở COLL',
          explanation: `Áp dụng ${match.entry.name} ở slot cuối (${slot}): hoàn thành F2L-4 ĐỒNG THỜI lật đủ 4/4 cạnh vàng (Chữ Thập Vàng) để vào thẳng ${method === 'zbls_zbll' ? '1-Look ZBLL' : 'COLL + EPLL'}!`,
          setupForPractice: match.entry.setup,
          alternatives: [],
        });
      }
    }
    if (zblsCands.length > 0) {
      zblsCands.sort((a, b) => a.score - b.score);
      const best = zblsCands[0];
      best.alternatives = dedupAltCandidates(zblsCands.slice(1), best.moves);
      return [best];
    }
  }

  // -----------------------------------------------------------------------
  // 3. Standard & Trick F2L (41 cases × multi-variants × rotationless/rotated)
  // -----------------------------------------------------------------------
  const f2lVariants: Candidate[] = [];

  for (const useMirror of [true, false]) {
    if (!useMirror && slot === 'FR') continue;
    const yPre = useMirror ? '' : SLOT_TO_Y_ROT[slot];
    const { virtualCube, backTransform } = useMirror
      ? transformCubeSlotToFR(cube, slot)
      : { virtualCube: cube.clone().applyAlg(yPre), backTransform: (a: string) => a };

    const match = lookupF2LFR(virtualCube);
    if (!match) continue;
    const allAlgs = [match.entry.alg, ...match.entry.alts];

    for (let ai = 0; ai < allAlgs.length; ai++) {
      const raw = allAlgs[ai];
      const frFull = simplifyAlg(`${match.preAUF} ${raw}`);
      const actual = simplifyAlg(`${yPre} ${backTransform(frFull)}`);
      const nextCube = verifyF2LCandidate(cube, actual, alreadySolved, slot);
      if (!nextCube) continue;

      const stats = countMoves(actual);
      const bCount = countBMoves(actual);
      const isBackSlot = (slot === 'BR' || slot === 'BL') && stats.rotations === 0;
      const isSledge = actual.includes("R' F R F'") || actual.includes("F R' F' R") || actual.includes("L F' L' F");
      const eoGood = isLastSlot ? countGoodLLEdges(nextCube) : 2;

      // Score: lower is better
      let score = stats.htm + stats.rotations * 2.4 + bCount * 2.5 + backBonus;
      if (isLastSlot && method === 'cfop_tricks') {
        if (eoGood === 0) score += 2.8; // Penalize leaving Dot OLL!
        else if (eoGood === 4) score -= 1.2; // Reward full EO (Yellow Cross)!
      }

      let trickBadge: string | undefined;
      if (stats.htm <= 4 && stats.rotations === 0) {
        trickBadge = isBackSlot ? '🎯 Free Pair (Back-Slot 0-Rot)' : '⚡ Free Pair';
      } else if (isBackSlot) {
        trickBadge = '🔄 Back-Slot 0-Rotation';
      } else if (isLastSlot && isSledge && eoGood >= 2) {
        trickBadge = '🔨 Sledge Edge Control';
      } else if (stats.rotations === 0 && countMoves(match.entry.alg).rotations > 0) {
        trickBadge = '✨ Trick Không Xoay Cube';
      }

      let explanation = `${match.entry.name} (${match.entry.groupVi}) tại slot ${slot}. ${match.entry.tip}`;
      if (isBackSlot) {
        explanation = `Nhét thẳng vào slot sau ${slot} không xoay cube (${stats.htm} HTM) — giữ mặt trước trống để lookahead các cặp còn lại mượt hơn!`;
      } else if (isLastSlot && method === 'cfop_tricks' && eoGood === 4 && isSledge) {
        explanation = `Dùng Sledgehammer/Hedge ở cặp cuối (${match.entry.name}) để vừa hoàn thành F2L vừa lật đủ 4/4 cạnh vàng — né hoàn toàn OLL khó!`;
      }

      f2lVariants.push({
        slot,
        stage: 'F2L',
        caseId: match.entry.id,
        caseName: `${match.entry.name} (${slot})`,
        moves: actual,
        htm: stats.htm,
        rotations: stats.rotations,
        score,
        trickBadge,
        explanation,
        setupForPractice: match.entry.setup,
        alternatives: [],
      });
    }
  }

  // On Last Slot in cfop_tricks mode: also check if a concise ZBLS alg gives 4/4 EO (or avoids Dot OLL!) within +2 moves!
  if (isLastSlot && method === 'cfop_tricks' && f2lVariants.length > 0) {
    f2lVariants.sort((a, b) => a.score - b.score);
    const topF2L = f2lVariants[0];
    const topAfter = cube.clone().applyAlg(topF2L.moves);
    const topEO = countGoodLLEdges(topAfter);

    for (const useMirror of [true, false]) {
      if (!useMirror && slot === 'FR') continue;
      const yPre = useMirror ? '' : SLOT_TO_Y_ROT[slot];
      const { virtualCube, backTransform } = useMirror
        ? transformCubeSlotToFR(cube, slot)
        : { virtualCube: cube.clone().applyAlg(yPre), backTransform: (a: string) => a };
      const zMatch = lookupZBLSFR(virtualCube);
      if (!zMatch) continue;

      const frFull = simplifyAlg(`${zMatch.preAUF} ${zMatch.entry.alg}`);
      const actual = simplifyAlg(`${yPre} ${backTransform(frFull)}`);
      if (!verifyF2LCandidate(cube, actual, alreadySolved, slot, true, false)) continue;
      const stats = countMoves(actual);
      if (countBMoves(actual) > 0) continue;

      // Adopt Edge Control ZBLS if top F2L left a Dot OLL (0 edges) OR ZBLS is within +1 move!
      const extraMoves = stats.htm - topF2L.htm;
      if ((topEO === 0 && extraMoves <= 3) || (topEO < 4 && extraMoves <= 1 && stats.rotations === 0)) {
        f2lVariants.push({
          slot,
          stage: 'ZBLS',
          caseId: zMatch.entry.id,
          caseName: `${zMatch.entry.name} (Edge Control)`,
          moves: actual,
          htm: stats.htm,
          rotations: stats.rotations,
          score: topF2L.score - 1.5,
          trickBadge: topEO === 0 ? '🔨 Edge Control (Né Dot OLL!)' : '✨ Edge Control (Mở Cross Vàng)',
          explanation:
            topEO === 0
              ? `Cách giải thường (${topF2L.moves}) sẽ để lại Dot OLL (0 cạnh vàng — rất chậm)! Chuyển sang ${zMatch.entry.name} để lật luôn 4/4 cạnh vàng trong ${stats.htm} nước!`
              : `Chỉ tốn thêm ${Math.max(0, extraMoves)} nước so với F2L thường nhưng lật sẵn 4/4 cạnh vàng (Chữ Thập Vàng) → vào thẳng 7 OCLL siêu nhanh hoặc COLL/ZBLL!`,
          setupForPractice: zMatch.entry.setup,
          alternatives: [],
        });
      }
    }
  }

  candidates.push(...f2lVariants);
  if (candidates.length === 0) return [];

  candidates.sort((a, b) => a.score - b.score);
  const best = candidates[0];
  best.alternatives = dedupAltCandidates(candidates.slice(1), best.moves);
  return [best];
}

function dedupAltCandidates(cands: Candidate[], primaryMoves: string): AlternativeAlg[] {
  const seen = new Set<string>([primaryMoves]);
  const out: AlternativeAlg[] = [];
  for (const c of cands) {
    if (seen.has(c.moves)) continue;
    seen.add(c.moves);
    out.push({
      label: c.trickBadge ? `${c.caseName} · ${c.trickBadge}` : c.caseName,
      alg: c.moves,
      htm: c.htm,
      rotations: c.rotations,
      note: c.rotations === 0 ? '0 xoay cube (rotationless)' : `Có ${c.rotations} xoay cube`,
    });
    if (out.length >= 3) break;
  }
  return out;
}

/**
 * When a target slot's corner or edge is trapped inside ANOTHER unsolved slot,
 * tries clean 3-move extractions from the trapping slot and solves the resulting F2L case cleanly!
 */
function findTrappedSlotCandidate(
  cube: CubeState,
  slot: F2LSlot,
  alreadySolved: F2LSlot[],
  isLastSlot: boolean,
  method: SolveMethod
): Candidate | null {
  // Determine which unsolved slots can be safely disturbed to extract pieces
  const unsolved = ALL_SLOTS.filter((s) => !alreadySolved.includes(s));
  const extractTriggers: Record<F2LSlot, string[]> = {
    FR: ["R U R'", "R U' R'", "R U2 R'"],
    FL: ["L' U' L", "L' U L", "L' U2 L"],
    BR: ["R' U' R", "R' U R", "R' U2 R"],
    BL: ["L U L'", "L U' L'", "L U2 L'"],
  };

  let best: Candidate | null = null;

  for (const trapSlot of unsolved) {
    for (const ext of extractTriggers[trapSlot]) {
      const mid = cube.clone().applyAlg(ext);
      if (!mid.isCrossSolved()) continue;
      if (alreadySolved.some((s) => !mid.isSlotSolved(s))) continue;

      const direct = findDirectSlotCandidates(mid, slot, alreadySolved, isLastSlot, method, false);
      if (direct.length === 0) continue;
      const d = direct[0];
      const combined = simplifyAlg(`${ext} ${d.moves}`);
      const stats = countMoves(combined);
      const score = stats.htm + stats.rotations * 2.4 + 0.5;
      if (!best || score < best.score) {
        best = {
          ...d,
          moves: combined,
          htm: stats.htm,
          rotations: stats.rotations,
          score,
          trickBadge: d.stage === 'ZBLS' ? '⚡ Rút mảnh + ZBLS' : '🧩 Rút mảnh thông minh (Smart Extract)',
          explanation: `Mảnh của slot ${slot} bị kẹt ở slot ${trapSlot} → rút bằng (${ext}) để tách/ghép gọn vào case ${d.caseName}, rồi giải tiếp!`,
        };
      }
    }
  }

  // Rare edge case: BOTH corner & edge trapped in TWO different unsolved slots -> extract both cleanly
  if (!best) {
    for (const s1 of unsolved) {
      for (const e1 of extractTriggers[s1]) {
        const m1 = cube.clone().applyAlg(e1);
        if (!m1.isCrossSolved() || alreadySolved.some((s) => !m1.isSlotSolved(s))) continue;
        for (const s2 of unsolved) {
          if (s2 === s1) continue;
          for (const e2 of extractTriggers[s2]) {
            const m2 = m1.clone().applyAlg(e2);
            if (!m2.isCrossSolved() || alreadySolved.some((s) => !m2.isSlotSolved(s))) continue;
            const direct = findDirectSlotCandidates(m2, slot, alreadySolved, isLastSlot, method, false);
            if (direct.length === 0) continue;
            const d = direct[0];
            const combined = simplifyAlg(`${e1} ${e2} ${d.moves}`);
            const stats = countMoves(combined);
            const score = stats.htm + stats.rotations * 2.4 + 1.0;
            if (!best || score < best.score) {
              best = {
                ...d,
                moves: combined,
                htm: stats.htm,
                rotations: stats.rotations,
                score,
                trickBadge: '🧩 Rút 2 mảnh bị kẹt',
                explanation: `Góc và cạnh của ${slot} bị kẹt ở 2 slot khác nhau (${s1}, ${s2}) → tách lần lượt (${e1} ${e2}) rồi giải ${d.caseName}.`,
              };
            }
          }
        }
      }
    }
  }

  return best;
}

/**
 * Solves all remaining F2L slots one by one, picking the smartest order (Free pairs, Keyhole, Back-slots first, ZBLS/WV on last slot).
 */
export function solveF2L(
  startCube: CubeState,
  method: SolveMethod,
  preferBackSlots: boolean
): { steps: SolveStep[]; endCube: CubeState } {
  let cur = startCube.clone();
  const steps: SolveStep[] = [];
  let pairIndex = 1;

  for (let iter = 0; iter < 4; iter++) {
    const solvedSlots = ALL_SLOTS.filter((s) => cur.isSlotSolved(s));
    const unsolvedSlots = ALL_SLOTS.filter((s) => !cur.isSlotSolved(s));
    if (unsolvedSlots.length === 0) break;

    const isLastSlot = unsolvedSlots.length === 1;
    const allCandidates: Candidate[] = [];

    for (const slot of unsolvedSlots) {
      const otherEmpty = unsolvedSlots.filter((s) => s !== slot);

      // 1. Keyhole trick (available when at least 1 other slot is empty & tricks/pro mode!)
      if (!isLastSlot && method !== 'cfop_2look') {
        const kh = findKeyholeCandidate(cur, slot, solvedSlots, otherEmpty);
        if (kh) allCandidates.push(kh);
      }

      // 2. Direct F2L / ZBLS / WV lookup
      const direct = findDirectSlotCandidates(
        cur,
        slot,
        solvedSlots,
        isLastSlot,
        method,
        preferBackSlots
      );
      if (direct.length > 0) {
        allCandidates.push(...direct);
      } else {
        // 3. Piece trapped in another slot -> smart extract + solve
        const trapped = findTrappedSlotCandidate(cur, slot, solvedSlots, isLastSlot, method);
        if (trapped) allCandidates.push(trapped);
      }
    }

    if (allCandidates.length === 0) {
      throw new Error(`F2L solver could not find candidate for remaining slots: ${unsolvedSlots.join(',')}`);
    }

    allCandidates.sort((a, b) => a.score - b.score);
    const chosen = allCandidates[0];
    const before = cur.stickers.slice();
    cur.applyAlg(chosen.moves);

    const slotLabel =
      chosen.stage === 'ZBLS'
        ? `F2L #${pairIndex} · ZBLS (${chosen.slot})`
        : chosen.stage === 'WV'
        ? `F2L #${pairIndex} · Winter Variation (${chosen.slot})`
        : `F2L #${pairIndex} (Slot ${chosen.slot})`;

    steps.push({
      id: `f2l-${pairIndex}`,
      stage: chosen.stage,
      title: slotLabel,
      caseId: chosen.caseId,
      caseName: chosen.caseName,
      slot: chosen.slot,
      moves: chosen.moves,
      htm: chosen.htm,
      rotations: chosen.rotations,
      trickBadge: chosen.trickBadge,
      explanation: chosen.explanation,
      alternatives: chosen.alternatives,
      setupForPractice: chosen.setupForPractice,
      stateBefore: before,
      stateAfter: cur.stickers.slice(),
    });

    pairIndex++;
  }

  return { steps, endCube: cur };
}
