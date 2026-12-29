import { CubeState, parseAlg } from '../cube/cubeState';
import { solveCubeCFOP } from './cfopSolver';
import type { FullSolveResult, SolverOptions } from './types';

export type AIDifficultyId =
  | 'easy'
  | 'medium'
  | 'hard'
  | 'very_hard'
  | 'asian_yiheng'
  | 'asian_xuanyi';

export interface AIOpponentProfile {
  id: AIDifficultyId;
  tierLabel: string;
  name: string;
  subtitle: string;
  avatarEmoji: string;
  targetRange: string;
  colorClass: string;
  badgeClass: string;
  solverOptions: SolverOptions;
  algArsenal: string[];
  thinkingStyle: string;
  /** Execution physics parameters */
  tpsMin: number;
  tpsMax: number;
  f2lPauseMs: [number, number]; // lookahead pause before each F2L pair
  llPauseMs: [number, number];  // recognition pause before OLL/PLL/ZBLL
  rotationPenaltyMs: number;    // extra ms per cube rotation (y/x/z)
  tauntWin: string;
  tauntLose: string;
}

export const AI_OPPONENTS: AIOpponentProfile[] = [
  {
    id: 'easy',
    tierLabel: 'Dễ',
    name: 'Tân Binh CFOP',
    subtitle: '2-Look OLL + 2-Look PLL · ~30s',
    avatarEmoji: '🌱',
    targetRange: '26s – 36s',
    colorClass: 'from-emerald-500/15 to-teal-500/5 border-emerald-500/35',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    solverOptions: {
      method: 'cfop_2look',
      crossMode: 'white',
      allowXCross: false,
      preferBackSlots: false,
    },
    algArsenal: ['Cross Trắng cơ bản', 'F2L trực giác (hay xoay cube)', '2-Look OLL (10 cth)', '2-Look PLL (6 cth)'],
    thinkingStyle:
      'Giải từng bước chắc tay, dừng tìm mảnh F2L khá lâu và nhận diện tầng cuối qua 4 bước (EO → OCLL → CPLL → EPLL).',
    tpsMin: 2.6,
    tpsMax: 3.3,
    f2lPauseMs: [850, 1450],
    llPauseMs: [900, 1350],
    rotationPenaltyMs: 320,
    tauntWin: 'Ồ mình thắng rồi! Thử kiểm tra lại đoạn F2L xem có bị kẹt tìm mảnh không nhé!',
    tauntLose: 'Bạn mượt quá! Lên độ khó Trung Bình để đấu với Full PLL nào!',
  },
  {
    id: 'medium',
    tierLabel: 'Trung Bình',
    name: 'Cuber Phong Trào',
    subtitle: 'Full 21 PLL + 2-Look OLL · ~16s',
    avatarEmoji: '⚡',
    targetRange: '14s – 19s',
    colorClass: 'from-sky-500/15 to-cyan-500/5 border-sky-500/35',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    solverOptions: {
      method: 'cfop_full',
      crossMode: 'white',
      allowXCross: false,
      preferBackSlots: false,
    },
    algArsenal: ['Cross Trắng tối ưu', '41 F2L cơ bản', 'Full 57 OLL (nhịp chậm)', 'Full 21 PLL'],
    thinkingStyle:
      'Bắt đầu thuộc công thức chuẩn và giữ nhịp tay ~4.8 TPS, nhưng vẫn mất 0.4–0.6s khựng giữa các cặp F2L và nhận diện PLL.',
    tpsMin: 4.3,
    tpsMax: 5.2,
    f2lPauseMs: [380, 650],
    llPauseMs: [480, 720],
    rotationPenaltyMs: 210,
    tauntWin: 'Tí nữa là bạn đuổi kịp rồi! Tập giảm pause giữa 4 cặp F2L là vượt mình ngay!',
    tauntLose: 'Đỉnh đấy! Bạn đã sẵn sàng cho mức Khó (Sub-10 Dual CN) rồi!',
  },
  {
    id: 'hard',
    tierLabel: 'Khó',
    name: 'Cao Thủ Giải Đấu',
    subtitle: 'Dual CN · Back-Slot · Full OLL/PLL · ~9.5s',
    avatarEmoji: '🔥',
    targetRange: '8.5s – 11.2s',
    colorClass: 'from-amber-500/15 to-orange-500/5 border-amber-500/35',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    solverOptions: {
      method: 'cfop_full',
      crossMode: 'dual',
      allowXCross: false,
      preferBackSlots: true,
    },
    algArsenal: ['Dual CN (Trắng / Vàng)', 'Back-Slot F2L 0-Rotation', 'Full 57 OLL', 'Full 21 PLL tốc độ'],
    thinkingStyle:
      'Chọn đáy Trắng hoặc Vàng ngắn hơn, khóa sớm các slot mặt sau (BR/BL) để lookahead mượt ở 7 TPS và nhận diện OLL/PLL gần như tức thì.',
    tpsMin: 6.4,
    tpsMax: 7.5,
    f2lPauseMs: [150, 290],
    llPauseMs: [240, 390],
    rotationPenaltyMs: 140,
    tauntWin: 'Căng đấy! Xem lại lời giải của mình xem mình khóa Back-Slot thế nào nhé.',
    tauntLose: 'Chúc mừng Sub-10! Quá chắc tay — dám thử Rất Khó (X-Cross + Keyhole + WV) không?',
  },
  {
    id: 'very_hard',
    tierLabel: 'Rất Khó',
    name: 'Đại Kiện Tướng Efficiency',
    subtitle: 'Full CN · X-Cross · Keyhole · WV · ~6.5s',
    avatarEmoji: '💀',
    targetRange: '5.5s – 7.2s',
    colorClass: 'from-fuchsia-500/15 to-purple-500/5 border-fuchsia-500/40',
    badgeClass: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/40',
    solverOptions: {
      method: 'cfop_tricks',
      crossMode: 'cn',
      allowXCross: true,
      preferBackSlots: true,
    },
    algArsenal: ['Full Color Neutral (6 màu)', 'X-Cross & Keyhole Trick', 'Winter Variation (OLL Skip)', 'Edge Control + Full OLL/PLL'],
    thinkingStyle:
      'Quét cả 6 màu Cross để săn X-Cross, tận dụng Keyhole khi còn slot trống, né Dot OLL bằng Edge Control và bứt tốc 8–10 TPS!',
    tpsMin: 8.8,
    tpsMax: 10.2,
    f2lPauseMs: [55, 135],
    llPauseMs: [150, 240],
    rotationPenaltyMs: 90,
    tauntWin: 'Số nước ít nhờ X-Cross & Keyhole đã tạo ra khác biệt! Bấm xem replay để lấy trick nhé!',
    tauntLose: 'KHÔNG THỂ TIN NỔI! Bạn vừa đánh bại Đại Kiện Tướng — chỉ còn Trùm Cuối Độ Khó Châu Á!',
  },
  {
    id: 'asian_yiheng',
    tierLabel: '👑 Độ Khó Châu Á',
    name: 'BOSS Zero-Regrip (CFOP God)',
    subtitle: 'Full CN · 0-Rot CFOP · 13.5+ TPS · ~4.2s',
    avatarEmoji: '🐉',
    targetRange: '3.6s – 4.7s',
    colorClass: 'from-rose-500/20 via-amber-500/15 to-cyan-500/10 border-rose-400/60',
    badgeClass: 'bg-rose-500/25 text-rose-200 border-rose-400/60',
    solverOptions: {
      method: 'cfop_tricks',
      crossMode: 'cn',
      allowXCross: true,
      preferBackSlots: true,
    },
    algArsenal: ['Full CN + X-Cross', '0-Rotation F2L Siêu Mượt', 'Pinch/Push 0 Regrip · 13.5 TPS', 'RUD G/V-Perm & RU U-Perm'],
    thinkingStyle:
      'Lấy cảm hứng từ trường phái CFOP tốc độ đỉnh cao châu Á: X-Cross + 0-Rotation F2L + Full OLL/PLL ở 13–14.5 TPS và gần như 0 ms pause lookahead!',
    tpsMin: 12.6,
    tpsMax: 14.4,
    f2lPauseMs: [15, 55],
    llPauseMs: [75, 135],
    rotationPenaltyMs: 45,
    tauntWin: 'Quá nhanh, quá mượt! 14 TPS không 1 nhịp khựng — luyện Push U & Back-Slot rồi tái đấu nhé!',
    tauntLose: 'HUYỀN THOẠI!! Bạn vừa hạ gục BOSS Zero-Regrip trên cùng 1 scramble!!',
  },
  {
    id: 'asian_xuanyi',
    tierLabel: '👑 Độ Khó Châu Á',
    name: 'BOSS ZB Prodigy (1-Look LL)',
    subtitle: 'Full CN · X-Cross · 302 ZBLS + 493 ZBLL · ~4.0s',
    avatarEmoji: '⚡',
    targetRange: '3.3s – 4.5s',
    colorClass: 'from-amber-500/20 via-rose-500/15 to-indigo-500/10 border-amber-400/60',
    badgeClass: 'bg-amber-500/25 text-amber-200 border-amber-400/60',
    solverOptions: {
      method: 'zbls_zbll',
      crossMode: 'cn',
      allowXCross: true,
      preferBackSlots: true,
    },
    algArsenal: ['Full CN + X-Cross', 'Keyhole & Back-Slots First', 'Full 302 ZBLS (EO Slot cuối)', 'Full 493 1-Look ZBLL'],
    thinkingStyle:
      'Lấy cảm hứng từ trường phái Full-Inspection ZB châu Á: Nhìn xuyên X-Cross + F2L, ép cạnh vàng bằng ZBLS rồi kết liễu tầng cuối trong ĐÚNG 1 LOOK ZBLL (~47 HTM)!',
    tpsMin: 11.8,
    tpsMax: 13.6,
    f2lPauseMs: [15, 50],
    llPauseMs: [80, 145],
    rotationPenaltyMs: 45,
    tauntWin: 'ZBLS → 1-Look ZBLL đã khép lại ván đấu chỉ dưới 4 giây! Mở xem lời giải ZB của mình ngay!',
    tauntLose: 'ĐỈNH CAO CHÂU Á!! Bạn vừa thắng BOSS ZB Prodigy Full ZBLL — trình độ World Class!',
  },
];

export interface ScheduledAIMove {
  move: string;
  atMs: number;       // timestamp from 0 when this move finishes
  stage: string;
  stepTitle: string;
  stepIdx: number;
  stickersAfter: ReturnType<CubeState['clone']>['stickers'];
}

export interface PlannedAISolve {
  opponent: AIOpponentProfile;
  solveResult: FullSolveResult;
  schedule: ScheduledAIMove[];
  totalTimeMs: number;
  effectiveTps: number;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/**
 * Generates a REAL, 100% mathematically verified CFOP/ZBLL solve for the selected AI opponent
 * on the exact competition scramble, complete with realistic per-move timestamps, lookahead pauses,
 * and live 3D sticker frames!
 */
export function planAISolveForScramble(
  wcaScrambledCube: CubeState,
  opponent: AIOpponentProfile
): PlannedAISolve {
  const solveResult = solveCubeCFOP(wcaScrambledCube, opponent.solverOptions);
  const tps = randRange(opponent.tpsMin, opponent.tpsMax);
  const baseMoveMs = 1000 / tps;

  const schedule: ScheduledAIMove[] = [];
  const cur = wcaScrambledCube.clone();
  let tMs = 0;

  solveResult.steps.forEach((step, stepIdx) => {
    if (!step.moves || step.moves === '(Đã sẵn)') return;

    // Realistic human lookahead / recognition pause BEFORE each stage (except Inspection & Cross)
    if (step.stage === 'F2L' || step.stage === 'ZBLS' || step.stage === 'WV') {
      tMs += randRange(opponent.f2lPauseMs[0], opponent.f2lPauseMs[1]);
    } else if (
      step.stage === 'OLL' ||
      step.stage === 'COLL' ||
      step.stage === 'PLL' ||
      step.stage === 'ZBLL'
    ) {
      tMs += randRange(opponent.llPauseMs[0], opponent.llPauseMs[1]);
    }

    const moves = parseAlg(step.moves);
    for (const m of moves) {
      cur.applyMove(m.base, m.amount);
      if (step.stage === 'Inspection') {
        // Inspection rotation happens right before timer start (0ms!)
        schedule.push({
          move: m.raw,
          atMs: 0,
          stage: step.stage,
          stepTitle: step.title,
          stepIdx,
          stickersAfter: cur.stickers.slice(),
        });
        continue;
      }

      const isRot = m.base === 'x' || m.base === 'y' || m.base === 'z';
      const isDouble = m.amount === 2;
      const jitter = randRange(0.84, 1.18);
      const dt = isRot
        ? opponent.rotationPenaltyMs
        : baseMoveMs * (isDouble ? 1.16 : 1.0) * jitter;
      tMs += dt;

      schedule.push({
        move: m.raw,
        atMs: Math.round(tMs),
        stage: step.stage,
        stepTitle: step.title,
        stepIdx,
        stickersAfter: cur.stickers.slice(),
      });
    }
  });

  const totalTimeMs = Math.max(800, Math.round(tMs));
  const effectiveTps = Number(((solveResult.totalHTM * 1000) / totalTimeMs).toFixed(2));

  return {
    opponent,
    solveResult,
    schedule,
    totalTimeMs,
    effectiveTps,
  };
}
