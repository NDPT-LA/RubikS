import { CubeState, countMoves, simplifyAlg } from '../cube/cubeState';
import { COLORS } from '../cube/types';
import type { ColorCode } from '../cube/types';
import { solveCross } from './crossSolver';
import { solveF2L } from './f2lSolver';
import { solveLastLayer } from './llSolver';
import type { CrossColorOption, FullSolveResult, SolveStep, SolverOptions } from './types';

const ALL_COLORS: ColorCode[] = ['W', 'Y', 'G', 'B', 'R', 'O'];

export const DEFAULT_SOLVER_OPTIONS: SolverOptions = {
  method: 'cfop_tricks',
  crossMode: 'white',
  allowXCross: true,
  preferBackSlots: true,
};

export function solveCubeCFOP(
  inputCube: CubeState,
  options: SolverOptions = DEFAULT_SOLVER_OPTIONS
): FullSolveResult {
  const t0 = performance.now();
  const initialStickers = inputCube.stickers.slice();

  // 1. Determine candidate cross colors
  const candidateColors: ColorCode[] =
    options.crossMode === 'white'
      ? ['W']
      : options.crossMode === 'yellow'
      ? ['Y']
      : options.crossMode === 'dual'
      ? ['W', 'Y']
      : ALL_COLORS;

  // Evaluate Cross (+ X-Cross) for each candidate color
  const crossEvaluations: Array<{
    color: ColorCode;
    rot: string;
    orientedCube: CubeState;
    sol: ReturnType<typeof solveCross>;
    option: CrossColorOption;
    rankScore: number;
  }> = [];

  for (const col of candidateColors) {
    const oriented = inputCube.clone();
    // Keep Green in front when solving White/Yellow cross if possible
    const preferredFront: ColorCode | undefined = col === 'W' || col === 'Y' ? 'G' : undefined;
    const rot = oriented.orientTo(col, preferredFront);
    const sol = solveCross(oriented, options.allowXCross && options.method !== 'cfop_2look');
    const rankScore = sol.htm - (sol.isXCross ? 3.5 : 0);

    crossEvaluations.push({
      color: col,
      rot,
      orientedCube: oriented,
      sol,
      rankScore,
      option: {
        color: col,
        colorNameVi: COLORS[col].nameVi,
        moves: sol.moves,
        htm: sol.htm,
        isXCross: sol.isXCross,
        xcrossSlot: sol.xcrossSlot,
      },
    });
  }

  crossEvaluations.sort((a, b) => a.rankScore - b.rankScore);
  const picked = crossEvaluations[0];
  const steps: SolveStep[] = [];

  // Optional inspection rotation step (only if cube wasn't already oriented with chosen cross color on D)
  let workingCube = inputCube.clone();
  if (picked.rot) {
    const before = workingCube.stickers.slice();
    workingCube.applyAlg(picked.rot);
    steps.push({
      id: 'inspection',
      stage: 'Inspection',
      title: `Xoay hướng giải · Đáy ${COLORS[picked.color].nameVi}`,
      moves: picked.rot,
      htm: 0,
      rotations: countMoves(picked.rot).rotations,
      explanation: `Đặt tâm ${COLORS[picked.color].nameVi} xuống mặt đáy (D) để thực hiện toàn bộ CFOP chuẩn tay.`,
      alternatives: [],
      stateBefore: before,
      stateAfter: workingCube.stickers.slice(),
    });
  }

  // 2. Cross / X-Cross step
  if (picked.sol.moves || picked.sol.isXCross) {
    const before = workingCube.stickers.slice();
    workingCube.applyAlg(picked.sol.moves);
    const crossAlts =
      picked.sol.isXCross && picked.sol.normalCrossMoves !== picked.sol.moves
        ? [
            {
              label: 'Cross thường (không X-Cross)',
              alg: picked.sol.normalCrossMoves,
              htm: picked.sol.normalCrossHtm,
              rotations: 0,
              note: `Giải riêng Cross (${picked.sol.normalCrossHtm} HTM) rồi giải tiếp 4 cặp F2L`,
            },
          ]
        : [];

    steps.push({
      id: 'cross',
      stage: picked.sol.isXCross ? 'X-Cross' : 'Cross',
      title: picked.sol.isXCross
        ? `X-Cross (Đáy ${COLORS[picked.color].nameVi} + Slot ${picked.sol.xcrossSlot})`
        : `Cross (Đáy ${COLORS[picked.color].nameVi})`,
      slot: picked.sol.xcrossSlot,
      moves: picked.sol.moves || '(Đã sẵn)',
      htm: picked.sol.htm,
      rotations: 0,
      trickBadge: picked.sol.isXCross ? '🔥 X-Cross Trick' : undefined,
      explanation: picked.sol.explanation,
      alternatives: crossAlts,
      stateBefore: before,
      stateAfter: workingCube.stickers.slice(),
    });
  }

  // 3. F2L (with Keyhole, Back-Slot, Rotationless, WV, Edge Control, ZBLS!)
  const f2lRes = solveF2L(workingCube, options.method, options.preferBackSlots);
  steps.push(...f2lRes.steps);
  workingCube = f2lRes.endCube;

  // 4. Last Layer (2-Look / Full OLL+PLL / COLL+EPLL / 1-Look ZBLL!)
  const llRes = solveLastLayer(workingCube, options.method);
  steps.push(...llRes.steps);
  workingCube = llRes.endCube;

  // Compute totals & verify solved!
  const verifiedSolved = workingCube.isSolved();
  const moveParts = steps
    .map((s) => (s.moves === '(Đã sẵn)' ? '' : s.moves))
    .filter(Boolean);
  const fullAlg = moveParts.join(' ');
  const totalStats = countMoves(fullAlg);
  const tricksUsed = steps.map((s) => s.trickBadge).filter((x): x is string => Boolean(x));

  // Generate personal learning insights ("Nghiệm & Học từ lần giải")
  const insights: string[] = [];
  const f2lSteps = steps.filter((s) => s.stage === 'F2L' || s.stage === 'ZBLS' || s.stage === 'WV');
  const f2lHtm = f2lSteps.reduce((acc, s) => acc + s.htm, 0);
  const f2lRots = f2lSteps.reduce((acc, s) => acc + s.rotations, 0);

  if (picked.sol.isXCross) {
    insights.push(
      `X-Cross hoàn thành luôn cặp ${picked.sol.xcrossSlot} trong bước Cross — giúp tổng nước F2L giảm mạnh chỉ còn ${f2lHtm} HTM.`
    );
  }
  if (f2lRots === 0 && f2lSteps.length > 0) {
    insights.push('Xuất sắc: Toàn bộ F2L giải với 0 lần xoay cube (0 rotations) nhờ kỹ thuật Back-Slot & Left-Slot!');
  } else if (f2lRots <= 1 && f2lSteps.length > 0) {
    insights.push(`F2L cực gọn chỉ xoay cube ${f2lRots} lần — rất tốt để giữ nhịp lookahead.`);
  } else if (f2lRots >= 2) {
    insights.push(`F2L có ${f2lRots} lần xoay cube — hãy bấm xem các biến thể thay thế 0-rotation trong từng cặp để luyện thêm.`);
  }
  if (tricksUsed.some((t) => t.includes('Keyhole'))) {
    insights.push('Đã áp dụng Keyhole Trick tận dụng slot trống — nhớ tập thói quen quan sát góc/cạnh đã ngồi sẵn trong slot!');
  }
  if (steps.some((s) => s.stage === 'ZBLL')) {
    insights.push('Combo ZBLS → ZBLL hoàn chỉnh giải trọn tầng cuối trong 1 look duy nhất!');
  } else if (steps.some((s) => s.stage === 'WV')) {
    insights.push('Winter Variation đã giúp Skip hoàn toàn OLL — cực mạnh khi nhận diện 4 cạnh vàng đã đúng trước cặp cuối!');
  }
  if (totalStats.htm <= 48) {
    insights.push(`Hiệu suất rất cao: chỉ ${totalStats.htm} HTM (mức sub-10 speedcuber thường từ 45–55 HTM).`);
  }

  return {
    method: options.method,
    crossColor: picked.color,
    inspectionRotation: picked.rot,
    steps,
    fullAlg: simplifyAlg(fullAlg),
    totalHTM: totalStats.htm,
    totalSTM: totalStats.stm,
    totalRotations: totalStats.rotations,
    verifiedSolved,
    solveTimeMs: Math.round(performance.now() - t0),
    crossComparison: crossEvaluations.map((e) => e.option),
    tricksUsed,
    insights,
    initialStickers,
  };
}
