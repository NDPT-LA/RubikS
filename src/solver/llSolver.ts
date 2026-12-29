import { CubeState, countMoves, simplifyAlg } from '../cube/cubeState';
import {
  lookupCOLL,
  lookupOLL,
  lookupPLL,
  lookupZBLL,
} from '../data/algDb';
import type { AlternativeAlg, SolveMethod, SolveStep } from './types';

function findFinalAUF(cube: CubeState): string {
  const aufs = ['', 'U', "U'", 'U2'];
  for (const a of aufs) {
    if (cube.clone().applyAlg(a).isSolved()) return a;
  }
  return '';
}

function get2LookEOAlg(cube: CubeState): { moves: string; name: string; explanation: string } | null {
  if (cube.isLLEdgesOriented()) return null;
  const aufs = ['', 'U', "U'", 'U2'];
  const [ub, ur, uf, ul] = cube.getLLEOPattern();
  const count = ub + ur + uf + ul;

  if (count === 0) {
    return {
      moves: "F R U R' U' F' f R U R' U' f'",
      name: '2-Look EO: Dot (Chấm)',
      explanation: '0 cạnh vàng đúng hướng → làm Line + L-Shape để tạo Chữ Thập Vàng.',
    };
  }

  // Try Line (horizontal: UL & UR oriented) -> F R U R' U' F'
  for (const auf of aufs) {
    const t = cube.clone().applyAlg(auf);
    const [b, r, f, l] = t.getLLEOPattern();
    if (l === 1 && r === 1 && b === 0 && f === 0) {
      return {
        moves: simplifyAlg(`${auf} F R U R' U' F'`),
        name: '2-Look EO: Line (Thanh ngang)',
        explanation: '2 cạnh vàng thẳng hàng ngang → F (Sexy Move) F\' tạo Chữ Thập Vàng.',
      };
    }
  }

  // Try L-Shape (UF & UR oriented in front-right, OR UB & UL in back-left -> f R U R' U' f')
  for (const auf of aufs) {
    const t = cube.clone().applyAlg(auf);
    const [b, r, f, l] = t.getLLEOPattern();
    if (f === 1 && r === 1 && b === 0 && l === 0) {
      return {
        moves: simplifyAlg(`${auf} f R U R' U' f'`),
        name: '2-Look EO: L-Shape (Chữ L)',
        explanation: '2 cạnh vàng tạo góc L ở trước-phải → dùng wide f (Sexy Move) f\' tạo Chữ Thập Vàng nhanh gọn.',
      };
    }
  }
  return null;
}

function areLLCornersSolvedModuloU(cube: CubeState): boolean {
  const cur = cube.clone();
  for (let k = 0; k < 4; k++) {
    const s = cur.stickers;
    const u = s[4], r = s[13], f = s[22], l = s[40], b = s[49];
    if (
      s[8] === u && s[9] === r && s[20] === f &&
      s[6] === u && s[18] === f && s[38] === l &&
      s[0] === u && s[36] === l && s[47] === b &&
      s[2] === u && s[45] === b && s[11] === r
    ) {
      return true;
    }
    cur.applyMove('U', 1);
  }
  return false;
}

function find2LookCPLL(cube: CubeState): { moves: string; name: string; explanation: string } | null {
  if (areLLCornersSolvedModuloU(cube)) return null;
  const aufs = ['', 'U', "U'", 'U2'];
  // Check for headlights on L (L0 === L2, i.e. sticker 36 === 38) -> T-Perm!
  for (const auf of aufs) {
    const t = cube.clone().applyAlg(auf);
    if (t.stickers[36] === t.stickers[38]) {
      return {
        moves: simplifyAlg(`${auf} R U R' U' R' F R2 U' R' U' R U R' F'`),
        name: '2-Look CPLL: Đèn pha (T-Perm)',
        explanation: 'Đặt cặp đèn pha (2 góc cùng màu) sang bên TRÁI → chạy T-Perm giải cả 4 góc.',
      };
    }
  }
  // No headlights -> diagonal swap with Y-Perm!
  return {
    moves: "F R U' R' U' R U R' F' R U R' U' R' F R F'",
    name: '2-Look CPLL: Đổi góc chéo (Y-Perm)',
    explanation: 'Không có cặp đèn pha nào → chạy Y-Perm từ bất kỳ góc nào để giải cả 4 góc.',
  };
}

/**
 * Helper: computes what OLL + PLL would cost from a given LL state (used for ZBLL savings comparison!).
 */
function simulateOLLPlusPLL(cube: CubeState): { htm: number; label: string } {
  const c = cube.clone();
  let htm = 0;
  const parts: string[] = [];
  if (!c.isOLLSolved()) {
    const om = lookupOLL(c);
    if (om) {
      const m = simplifyAlg(`${om.preAUF} ${om.entry.alg}`);
      c.applyAlg(m);
      htm += countMoves(m).htm;
      parts.push(om.entry.name);
    }
  }
  const auf0 = findFinalAUF(c);
  if (!c.clone().applyAlg(auf0).isSolved()) {
    const pm = lookupPLL(c);
    if (pm) {
      const m = simplifyAlg(`${pm.preAUF} ${pm.entry.alg}`);
      c.applyAlg(m);
      htm += countMoves(m).htm;
      parts.push(pm.entry.name);
    }
  }
  const auf1 = findFinalAUF(c);
  if (auf1) htm += 1;
  return { htm, label: parts.join(' + ') || 'Skip' };
}

export function solveLastLayer(
  startCube: CubeState,
  method: SolveMethod
): { steps: SolveStep[]; endCube: CubeState } {
  const cur = startCube.clone();
  const steps: SolveStep[] = [];

  // Already solved (LL Skip!)?
  const immediateAUF = findFinalAUF(cur);
  if (cur.clone().applyAlg(immediateAUF).isSolved()) {
    if (immediateAUF) {
      const before = cur.stickers.slice();
      cur.applyAlg(immediateAUF);
      steps.push({
        id: 'll-skip-auf',
        stage: 'AUF',
        title: 'Last Layer Skip! · AUF',
        moves: immediateAUF,
        htm: 1,
        rotations: 0,
        trickBadge: '🎉 LL Skip!',
        explanation: 'Tầng cuối tự hoàn thành — chỉ cần xoay AUF cuối!',
        alternatives: [],
        stateBefore: before,
        stateAfter: cur.stickers.slice(),
      });
    }
    return { steps, endCube: cur };
  }

  // =========================================================================
  // PATH 1: ZBLL (1-Look Last Layer when LL edges are oriented!)
  // =========================================================================
  if (method === 'zbls_zbll' && cur.isLLEdgesOriented()) {
    if (!cur.isOLLSolved()) {
      const zm = lookupZBLL(cur);
      if (zm) {
        const ollPllCompare = simulateOLLPlusPLL(cur);
        const before = cur.stickers.slice();
        const fullMove = simplifyAlg(`${zm.preAUF} ${zm.entry.alg}`);
        cur.applyAlg(fullMove);
        const postAUF = findFinalAUF(cur);
        const finalWithAUF = simplifyAlg(`${fullMove} ${postAUF}`);
        if (postAUF) cur.applyAlg(postAUF);

        const stats = countMoves(finalWithAUF);
        const saved = ollPllCompare.htm - stats.htm;

        const alts: AlternativeAlg[] = zm.entry.alts.slice(0, 3).map((a, idx) => ({
          label: `Biến thể Pro #${idx + 2}`,
          alg: a,
          htm: countMoves(a).htm,
          rotations: countMoves(a).rotations,
          note: 'Công thức ZBLL thay thế (Jabari / Juliette / AlgDB)',
        }));
        alts.push({
          label: `So sánh OLL+PLL: ${ollPllCompare.label}`,
          alg: `~${ollPllCompare.htm} HTM (2 bước)`,
          htm: ollPllCompare.htm,
          rotations: 0,
          note: saved > 0 ? `ZBLL tiết kiệm ${saved} nước và bỏ hoàn toàn 1 lần nhận diện!` : 'ZBLL bỏ được 1 nhịp dừng nhận diện PLL!',
        });

        steps.push({
          id: 'll-zbll',
          stage: 'ZBLL',
          title: `1-Look ZBLL · ${zm.entry.name}`,
          caseId: zm.entry.id,
          caseName: zm.entry.name,
          moves: finalWithAUF,
          htm: stats.htm,
          rotations: stats.rotations,
          trickBadge: saved > 0 ? `🚀 1-Look ZBLL (-${saved} HTM)` : '🚀 1-Look ZBLL',
          explanation: `Giải trọn tầng cuối trong ĐÚNG 1 công thức (${zm.entry.ocll}-subset / ${zm.entry.collGroup})! ${
            saved > 0
              ? `Tiết kiệm ${saved} nước so với ${ollPllCompare.label} (${ollPllCompare.htm} HTM) và không bị khựng nhận diện PLL.`
              : `Gộp cả ${ollPllCompare.label} thành 1 nhịp liền mạch không pause!`
          }`,
          alternatives: alts,
          setupForPractice: zm.entry.setup,
          stateBefore: before,
          stateAfter: cur.stickers.slice(),
        });
        return { steps, endCube: cur };
      }
    }
    // If OLL is already solved -> falls right through to PLL (the other 21 cases of the 493 ZBLL!)
  }

  // =========================================================================
  // PATH 2: COLL + EPLL (when LL edges are oriented in cfop_coll mode)
  // =========================================================================
  if (method === 'cfop_coll' && cur.isLLEdgesOriented() && !cur.isOLLSolved()) {
    const cm = lookupCOLL(cur);
    if (cm) {
      const before = cur.stickers.slice();
      const moveStr = simplifyAlg(`${cm.preAUF} ${cm.entry.alg}`);
      cur.applyAlg(moveStr);
      const stats = countMoves(moveStr);

      steps.push({
        id: 'll-coll',
        stage: 'COLL',
        title: `COLL · ${cm.entry.name}`,
        caseId: cm.entry.id,
        caseName: cm.entry.name,
        moves: moveStr,
        htm: stats.htm,
        rotations: stats.rotations,
        trickBadge: '💎 COLL (Giải 4 góc → EPLL)',
        explanation: `Định hướng + hoán vị luôn 4 góc tầng cuối (${cm.entry.group}) → đảm bảo PLL chỉ rơi vào 4 case EPLL siêu nhanh (Ua/Ub/H/Z) hoặc Skip (tỉ lệ 1/12)!`,
        alternatives: cm.entry.alts.slice(0, 3).map((a, idx) => ({
          label: `Biến thể COLL #${idx + 2}`,
          alg: a,
          htm: countMoves(a).htm,
          rotations: countMoves(a).rotations,
          note: 'Công thức COLL thay thế',
        })),
        setupForPractice: cm.entry.setup,
        stateBefore: before,
        stateAfter: cur.stickers.slice(),
      });
    }
  }

  // =========================================================================
  // PATH 3: 2-Look OLL + 2-Look PLL
  // =========================================================================
  if (method === 'cfop_2look') {
    if (!cur.isOLLSolved()) {
      const eo = get2LookEOAlg(cur);
      if (eo) {
        const before = cur.stickers.slice();
        cur.applyAlg(eo.moves);
        const stats = countMoves(eo.moves);
        steps.push({
          id: 'll-2look-eo',
          stage: 'OLL',
          title: eo.name,
          moves: eo.moves,
          htm: stats.htm,
          rotations: stats.rotations,
          explanation: eo.explanation,
          alternatives: [],
          stateBefore: before,
          stateAfter: cur.stickers.slice(),
        });
      }
      if (!cur.isOLLSolved()) {
        const om = lookupOLL(cur);
        if (om) {
          const before = cur.stickers.slice();
          const m = simplifyAlg(`${om.preAUF} ${om.entry.alg}`);
          cur.applyAlg(m);
          const stats = countMoves(m);
          steps.push({
            id: 'll-2look-ocll',
            stage: 'OLL',
            title: `2-Look OCLL · ${om.entry.name}`,
            caseId: om.entry.id,
            caseName: om.entry.name,
            moves: m,
            htm: stats.htm,
            rotations: stats.rotations,
            explanation: `Giải 4 góc vàng bằng 1 trong 7 công thức OCLL nền tảng (${om.entry.name}).`,
            alternatives: om.entry.alts.slice(0, 2).map((a, i) => ({
              label: `Cách #${i + 2}`,
              alg: a,
              htm: countMoves(a).htm,
              rotations: countMoves(a).rotations,
              note: 'Biến thể OCLL',
            })),
            setupForPractice: om.entry.setup,
            stateBefore: before,
            stateAfter: cur.stickers.slice(),
          });
        }
      }
    }

    // 2-Look PLL: CPLL -> EPLL
    const cpll = find2LookCPLL(cur);
    if (cpll) {
      const before = cur.stickers.slice();
      cur.applyAlg(cpll.moves);
      const stats = countMoves(cpll.moves);
      steps.push({
        id: 'll-2look-cpll',
        stage: 'PLL',
        title: cpll.name,
        moves: cpll.moves,
        htm: stats.htm,
        rotations: stats.rotations,
        explanation: cpll.explanation,
        alternatives: [],
        stateBefore: before,
        stateAfter: cur.stickers.slice(),
      });
    }
    // Now EPLL (Ua/Ub/H/Z) or Skip -> handled by PLL block below!
  }

  // =========================================================================
  // PATH 4: Full OLL (57 cases)
  // =========================================================================
  if (!cur.isOLLSolved()) {
    const om = lookupOLL(cur);
    if (om) {
      const before = cur.stickers.slice();
      const moveStr = simplifyAlg(`${om.preAUF} ${om.entry.alg}`);

      // Bonus Pro Comparison if LL edges happened to be oriented!
      const alts: AlternativeAlg[] = om.entry.alts.slice(0, 3).map((a, idx) => ({
        label: `Biến thể OLL #${idx + 2}`,
        alg: a,
        htm: countMoves(a).htm,
        rotations: countMoves(a).rotations,
        note: 'Công thức OLL thay thế',
      }));

      let proHint = '';
      if (cur.isLLEdgesOriented()) {
        const zb = lookupZBLL(cur);
        if (zb) {
          const zAlg = simplifyAlg(`${zb.preAUF} ${zb.entry.alg}`);
          proHint = ` 💡 Mẹo Pro: 4 cạnh vàng đã sẵn → bạn có thể 1-Look toàn tầng cuối bằng ${zb.entry.name}!`;
          alts.push({
            label: `🚀 1-Look ${zb.entry.name} (Skip luôn PLL!)`,
            alg: zAlg,
            htm: countMoves(zAlg).htm,
            rotations: countMoves(zAlg).rotations,
            note: 'Giải gọn cả OLL + PLL trong 1 công thức ZBLL!',
          });
        }
      }

      cur.applyAlg(moveStr);
      const stats = countMoves(moveStr);

      steps.push({
        id: 'll-oll',
        stage: 'OLL',
        title: `OLL · ${om.entry.name} (${om.entry.groupVi})`,
        caseId: om.entry.id,
        caseName: om.entry.name,
        moves: moveStr,
        htm: stats.htm,
        rotations: stats.rotations,
        trickBadge: om.entry.isTwoLook ? '⭐ OCLL (Chữ thập sẵn)' : undefined,
        explanation: `Nhóm ${om.entry.groupVi} — định hướng toàn bộ mặt vàng trong 1 look.${proHint}`,
        alternatives: alts,
        setupForPractice: om.entry.setup,
        stateBefore: before,
        stateAfter: cur.stickers.slice(),
      });
    }
  }

  // =========================================================================
  // PATH 5: Full PLL (21 cases) + final AUF
  // =========================================================================
  const pllSkipAUF = findFinalAUF(cur);
  if (cur.clone().applyAlg(pllSkipAUF).isSolved()) {
    if (pllSkipAUF) {
      const before = cur.stickers.slice();
      cur.applyAlg(pllSkipAUF);
      steps.push({
        id: 'll-pll-skip',
        stage: 'AUF',
        title: 'PLL Skip! · AUF cuối',
        moves: pllSkipAUF,
        htm: 1,
        rotations: 0,
        trickBadge: '🎉 PLL Skip!',
        explanation: 'Hoán vị tầng cuối tự khớp — chỉ cần chỉnh AUF cuối!',
        alternatives: [],
        stateBefore: before,
        stateAfter: cur.stickers.slice(),
      });
    }
    return { steps, endCube: cur };
  }

  const pm = lookupPLL(cur);
  if (pm) {
    const before = cur.stickers.slice();
    const pllMoves = simplifyAlg(`${pm.preAUF} ${pm.entry.alg}`);
    cur.applyAlg(pllMoves);
    const postAUF = findFinalAUF(cur);
    const combined = simplifyAlg(`${pllMoves} ${postAUF}`);
    if (postAUF) cur.applyAlg(postAUF);
    const stats = countMoves(combined);

    steps.push({
      id: 'll-pll',
      stage: 'PLL',
      title: `PLL · ${pm.entry.name} (${pm.entry.groupVi})`,
      caseId: pm.entry.id,
      caseName: pm.entry.name,
      moves: combined,
      htm: stats.htm,
      rotations: stats.rotations,
      trickBadge: pm.entry.group === 'EPLL' ? '⚡ EPLL Siêu Nhanh' : undefined,
      explanation: `Nhận diện: ${pm.entry.cue}.${postAUF ? ` Kết thúc bằng AUF (${postAUF}).` : ' Không cần AUF cuối!'}`,
      alternatives: pm.entry.alts.slice(0, 3).map((a, idx) => ({
        label: `Biến thể ${pm.entry.name} #${idx + 2}`,
        alg: a,
        htm: countMoves(a).htm,
        rotations: countMoves(a).rotations,
        note: 'Công thức thay thế (khác grip / M-slice / RU)',
      })),
      setupForPractice: pm.entry.setup,
      stateBefore: before,
      stateAfter: cur.stickers.slice(),
    });
  }

  return { steps, endCube: cur };
}
