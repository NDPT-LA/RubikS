import { countMoves, getAlgOrder, parseAlg } from '../cube/cubeState';
import type { ParsedMove } from '../cube/cubeState';

export type HandSide = 'L' | 'R' | 'BOTH';
export type FingerId = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky' | 'wrist';
export type WristGrip = 'home' | 'thumb-top' | 'thumb-bottom';
export type MotionKind =
  | 'flick-left'
  | 'flick-right'
  | 'push'
  | 'pull'
  | 'double-flick'
  | 'wrist-up'
  | 'wrist-down'
  | 'wrist-180'
  | 'rotate';

export interface ActiveFingerSpec {
  hand: 'L' | 'R';
  finger: FingerId;
  order?: 1 | 2; // 1st / 2nd tap on double-flicks (U2, D2, M2)
  label: string;
}

export interface MoveExecutionStep {
  index: number;
  move: string;
  base: ParsedMove['base'];
  amount: 1 | 2 | 3;
  hand: HandSide;
  activeFingers: ActiveFingerSpec[];
  motion: MotionKind;
  techniqueName: string;
  detailVi: string;
  rightGripBefore: WristGrip;
  rightGripAfter: WristGrip;
  leftGripBefore: WristGrip;
  leftGripAfter: WristGrip;
  isRegrip: boolean;
  isProTrick: boolean;
  isSimultaneousWithNext?: boolean;
  isSimultaneousWithPrev?: boolean;
}

export interface AlgFingertrickAnalysis {
  alg: string;
  steps: MoveExecutionStep[];
  htm: number;
  regripCount: number;
  proTrickCount: number;
  simultaneousCount: number;
  smoothnessScore: number; // 0..100
  recommendedStartGrip: string;
  adviceVi: string[];
}

export const GRIP_LABEL_VI: Record<WristGrip, string> = {
  home: 'Home Grip (Cái mặt F)',
  'thumb-top': 'Cái trên U (Sau R / L\')',
  'thumb-bottom': 'Cái dưới D (Sau R\' / L)',
};

export const FINGER_NAME_VI: Record<FingerId, string> = {
  thumb: 'Ngón Cái',
  index: 'Ngón Trỏ',
  middle: 'Ngón Giữa',
  ring: 'Ngón Áp út',
  pinky: 'Ngón Út',
  wrist: 'Cổ tay',
};

function isSimultaneousPair(a: ParsedMove, b: ParsedMove): boolean {
  const pair = `${a.base}:${b.base}`;
  return (
    pair === 'U:D' ||
    pair === 'D:U' ||
    pair === 'R:L' ||
    pair === 'L:R' ||
    pair === 'F:B' ||
    pair === 'B:F'
  );
}

/**
 * Determines optimal starting wrist grips by inspecting the first R/L moves
 * so standard speedcubing pre-grips (e.g. starting thumb-top before R2 or R' U R')
 * are recognized as clean 0-regrip executions!
 */
function inferOptimalStartGrips(moves: ParsedMove[]): { rGrip: WristGrip; lGrip: WristGrip; note: string } {
  let rGrip: WristGrip = 'home';
  let lGrip: WristGrip = 'home';
  const notes: string[] = [];

  const firstR = moves.find((m) => m.base === 'R' || m.base === 'r');
  if (firstR) {
    if (firstR.amount === 2) {
      // Look at next R/r move after R2 to decide whether starting thumb-bottom or thumb-top avoids a regrip
      const idx = moves.indexOf(firstR);
      const nextR = moves.slice(idx + 1).find((m) => m.base === 'R' || m.base === 'r');
      if (nextR && nextR.amount === 3) {
        rGrip = 'thumb-bottom';
        notes.push('Tay phải pre-grip ngón cái ở mặt D trước khi đánh R2');
      } else {
        rGrip = 'thumb-top';
        notes.push('Tay phải pre-grip ngón cái ở mặt U trước khi đánh R2');
      }
    } else if (firstR.amount === 3) {
      const idx = moves.indexOf(firstR);
      const nextR = moves.slice(idx + 1).find((m) => m.base === 'R' || m.base === 'r');
      if (nextR && nextR.amount === 3) {
        // Two consecutive R' (like Yiheng RU Ub-Perm: R' U R' U' R'!) -> start thumb-top!
        rGrip = 'thumb-top';
        notes.push('Tay phải đặt sẵn cái trên mặt U (pre-grip) để xả chuỗi R\' liên tiếp không regrip');
      }
    }
  }

  const firstL = moves.find((m) => m.base === 'L' || m.base === 'l');
  if (firstL && firstL.amount === 2) {
    lGrip = 'thumb-top';
    notes.push('Tay trái pre-grip cái trên mặt U trước khi đánh L2');
  }

  return {
    rGrip,
    lGrip,
    note: notes.length > 0 ? notes.join(' · ') : 'Bắt đầu từ Home Grip chuẩn (2 ngón cái mặt F, 2 ngón trỏ phía sau góc U)',
  };
}

/**
 * Grip-Aware Speedcubing Fingertrick Simulator!
 * Tracks left & right wrist grips dynamically across every move, selects authentic pro fingertricks
 * (Push U/U', Pinch U, Thumb F', Left-Index F', Double-Flick U2/D2/M2, S-Slice, Simultaneous U' D),
 * detects regrips, and outputs a smoothness score + actionable Vietnamese optimization advice.
 */
export function analyzeAlgFingertricks(alg: string): AlgFingertrickAnalysis {
  const moves = parseAlg(alg);
  if (moves.length === 0) {
    return {
      alg: '',
      steps: [],
      htm: 0,
      regripCount: 0,
      proTrickCount: 0,
      simultaneousCount: 0,
      smoothnessScore: 100,
      recommendedStartGrip: 'Nhập hoặc chọn 1 công thức để phân tích ngón tay.',
      adviceVi: [],
    };
  }

  const start = inferOptimalStartGrips(moves);
  let rGrip: WristGrip = start.rGrip;
  let lGrip: WristGrip = start.lGrip;

  const steps: MoveExecutionStep[] = [];
  let regripCount = 0;
  let proTrickCount = 0;
  let simultaneousCount = 0;

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const next = moves[i + 1];
    const rBefore = rGrip;
    const lBefore = lGrip;

    let hand: HandSide = 'R';
    let activeFingers: ActiveFingerSpec[] = [];
    let motion: MotionKind = 'flick-left';
    let techniqueName = '';
    let detailVi = '';
    let isRegrip = false;
    let isProTrick = false;

    const base = m.base;
    const amt = m.amount;

    // -----------------------------------------------------------------------
    // RIGHT WRIST MOVES: R, R', R2, r, r', r2
    // -----------------------------------------------------------------------
    if (base === 'R' || base === 'r') {
      const isWide = base === 'r';
      hand = 'R';
      if (amt === 1) {
        if (rGrip === 'thumb-top') {
          isRegrip = true;
          regripCount++;
          rGrip = 'thumb-top';
          techniqueName = isWide ? '⚠️ Regrip → Wide r' : '⚠️ Regrip → R';
          detailVi = 'Cổ tay phải đang ở đỉnh U nên phải thả tay chỉnh grip trước khi xoay lên.';
        } else {
          rGrip = rGrip === 'thumb-bottom' ? 'home' : 'thumb-top';
          techniqueName = isWide ? 'Wide r (2 lớp phải lên)' : 'Cổ tay phải R';
          detailVi = isWide
            ? 'Xoay đồng thời 2 lớp R + M lên bằng cổ tay phải, giữ nguyên áp lực tay trái.'
            : rBefore === 'thumb-bottom'
            ? 'Đưa cổ tay phải từ dưới D về lại Home Grip chuẩn.'
            : 'Xoay cổ tay phải lên (ngón cái dịch lên mặt U, trỏ xuống sau).';
        }
        motion = 'wrist-up';
        activeFingers = [{ hand: 'R', finger: 'wrist', label: isWide ? 'Cổ tay R+M lên' : 'Cổ tay phải lên' }];
      } else if (amt === 3) {
        if (rGrip === 'thumb-bottom') {
          isRegrip = true;
          regripCount++;
          rGrip = 'thumb-bottom';
          techniqueName = isWide ? '⚠️ Regrip → Wide r\'' : '⚠️ Regrip → R\'';
          detailVi = 'Cổ tay phải đã xoay hết xuống đáy D nên phải đổi grip nhẹ trước khi kéo R\'.';
        } else {
          rGrip = rGrip === 'thumb-top' ? 'home' : 'thumb-bottom';
          techniqueName = isWide ? 'Wide r\' (2 lớp phải xuống)' : 'Cổ tay phải R\'';
          detailVi = isWide
            ? 'Kéo đồng thời 2 lớp R + M xuống bằng cổ tay phải.'
            : rBefore === 'thumb-top'
            ? 'Kéo cổ tay phải từ đỉnh U về lại Home Grip cực mượt.'
            : 'Kéo cổ tay phải xuống (ngón cái dịch xuống mặt D, trỏ lên trên).';
        }
        motion = 'wrist-down';
        activeFingers = [{ hand: 'R', finger: 'wrist', label: isWide ? 'Cổ tay R+M xuống' : 'Cổ tay phải xuống' }];
      } else {
        // R2 / r2
        if (rGrip === 'home') {
          isRegrip = true;
          regripCount++;
          rGrip = next && (next.base === 'R' || next.base === 'r') && next.amount === 3 ? 'thumb-top' : 'thumb-bottom';
          techniqueName = isWide ? 'Wide r2 (180°)' : 'Cổ tay phải R2 (180°)';
          detailVi = 'Xoay 180° từ Home Grip — nếu luyện pre-grip trước sẽ mượt hơn và không bị khựng.';
        } else {
          rGrip = rGrip === 'thumb-top' ? 'thumb-bottom' : 'thumb-top';
          techniqueName = isWide ? 'Wide r2 mượt 0-Regrip' : 'R2 mượt 0-Regrip';
          detailVi = 'Xoay trọn 180° từ thế đang mở cổ tay, cực nhanh và không cần thả tay!';
          isProTrick = true;
          proTrickCount++;
        }
        motion = 'wrist-180';
        activeFingers = [{ hand: 'R', finger: 'wrist', label: 'Cổ tay phải 180°' }];
      }
    }
    // -----------------------------------------------------------------------
    // LEFT WRIST MOVES: L, L', L2, l, l', l2
    // -----------------------------------------------------------------------
    else if (base === 'L' || base === 'l') {
      const isWide = base === 'l';
      hand = 'L';
      if (amt === 1) {
        if (lGrip === 'thumb-bottom') {
          isRegrip = true;
          regripCount++;
          techniqueName = isWide ? '⚠️ Regrip → Wide l' : '⚠️ Regrip → L';
          detailVi = 'Cổ tay trái đang ở đáy D, cần chỉnh grip nhẹ trước khi kéo L xuống.';
        } else {
          lGrip = lGrip === 'thumb-top' ? 'home' : 'thumb-bottom';
          techniqueName = isWide ? 'Wide l (2 lớp trái xuống)' : 'Cổ tay trái L';
          detailVi = 'Kéo cổ tay trái xuống (ngược chiều R) giữ chắc tay phải làm trụ.';
        }
        motion = 'wrist-down';
        activeFingers = [{ hand: 'L', finger: 'wrist', label: 'Cổ tay trái xuống' }];
      } else if (amt === 3) {
        if (lGrip === 'thumb-top') {
          isRegrip = true;
          regripCount++;
          techniqueName = isWide ? '⚠️ Regrip → Wide l\'' : '⚠️ Regrip → L\'';
          detailVi = 'Cổ tay trái đang ở đỉnh U, cần chỉnh grip nhẹ trước khi đẩy L\' lên.';
        } else {
          lGrip = lGrip === 'thumb-bottom' ? 'home' : 'thumb-top';
          techniqueName = isWide ? 'Wide l\' (2 lớp trái lên)' : 'Cổ tay trái L\'';
          detailVi = 'Xoay cổ tay trái lên mượt, ngón cái trái dịch lên mặt U.';
        }
        motion = 'wrist-up';
        activeFingers = [{ hand: 'L', finger: 'wrist', label: 'Cổ tay trái lên' }];
      } else {
        if (lGrip === 'home') {
          isRegrip = true;
          regripCount++;
          lGrip = 'thumb-bottom';
          techniqueName = 'Cổ tay trái L2 (180°)';
          detailVi = 'Xoay 180° bằng cổ tay trái.';
        } else {
          lGrip = lGrip === 'thumb-top' ? 'thumb-bottom' : 'thumb-top';
          techniqueName = 'L2 mượt 0-Regrip';
          detailVi = 'Xoay 180° mượt bằng cổ tay trái không đổi thế.';
          isProTrick = true;
          proTrickCount++;
        }
        motion = 'wrist-180';
        activeFingers = [{ hand: 'L', finger: 'wrist', label: 'Cổ tay trái 180°' }];
      }
    }
    // -----------------------------------------------------------------------
    // UP LAYER: U, U', U2, u, u', u2 (Push / Pinch / Flick / Double-Flick!)
    // -----------------------------------------------------------------------
    else if (base === 'U' || base === 'u') {
      const isWide = base === 'u';
      if (amt === 1) {
        if (rGrip === 'home') {
          hand = 'R';
          motion = 'flick-left';
          activeFingers = [{ hand: 'R', finger: 'index', label: 'Trỏ phải kéo U' }];
          techniqueName = isWide ? 'Trỏ phải kéo u (2 lớp)' : 'Trỏ phải kéo U';
          detailVi = 'Ngón trỏ phải đặt sau góc UBR kéo gãy gọn sang trái — động tác cơ bản nhanh nhất.';
        } else if (rGrip === 'thumb-top' && lGrip === 'home') {
          hand = 'L';
          motion = 'push';
          activeFingers = [{ hand: 'L', finger: 'index', label: 'Trỏ trái đẩy Push U' }];
          techniqueName = '⚡ Push U (Trỏ trái đẩy)';
          detailVi = 'Tay phải đang bận ở thế R (cái trên U) → dùng ngón trỏ TRÁI đẩy vào góc UFL ngược ra sau để giữ 0 regrip!';
          isProTrick = true;
          proTrickCount++;
        } else {
          hand = 'R';
          motion = 'pull';
          activeFingers = [{ hand: 'R', finger: 'index', label: 'Trỏ phải Pinch U' }];
          techniqueName = '⚡ Pinch U (Trỏ phải kéo góc trước)';
          detailVi = 'Tay phải đang ở dưới D (sau R\') → dùng đầu ngón trỏ phải móc kéo góc UFR sang trái cực nhanh (kỹ thuật tủ Yiheng Wang)!';
          isProTrick = true;
          proTrickCount++;
        }
      } else if (amt === 3) {
        if (lGrip === 'home') {
          hand = 'L';
          motion = 'flick-right';
          activeFingers = [{ hand: 'L', finger: 'index', label: 'Trỏ trái kéo U\'' }];
          techniqueName = isWide ? 'Trỏ trái kéo u\' (2 lớp)' : 'Trỏ trái kéo U\'';
          detailVi = 'Ngón trỏ trái đặt sau góc UBL kéo dứt khoát sang phải.';
        } else if (rGrip === 'home') {
          hand = 'R';
          motion = 'push';
          activeFingers = [{ hand: 'R', finger: 'index', label: 'Trỏ phải đẩy Push U\'' }];
          techniqueName = '⚡ Push U\' (Trỏ phải đẩy)';
          detailVi = 'Tay trái đang xoay L → dùng ngón trỏ PHẢI đẩy góc UFR ngược ra sau để 0 regrip!';
          isProTrick = true;
          proTrickCount++;
        } else {
          hand = 'L';
          motion = 'pull';
          activeFingers = [{ hand: 'L', finger: 'index', label: 'Trỏ trái Drag U\'' }];
          techniqueName = '⚡ Drag U\' (Trỏ trái kéo góc)';
          detailVi = 'Kéo góc UFL bằng ngón trỏ trái ngay khi tay trái vừa hoàn thành L.';
          isProTrick = true;
          proTrickCount++;
        }
      } else {
        // U2 / u2 Double-Flick!
        const useLeft = lGrip === 'home' && rGrip !== 'home';
        hand = useLeft ? 'L' : 'R';
        motion = 'double-flick';
        activeFingers = [
          { hand, finger: 'index', order: 1, label: 'Nhịp 1: Ngón Trỏ' },
          { hand, finger: 'middle', order: 2, label: 'Nhịp 2: Ngón Giữa' },
        ];
        techniqueName = `⚡ Double-Flick ${m.raw} (${hand === 'R' ? 'Tay phải' : 'Tay trái'})`;
        detailVi = `Búng liên hoàn Trỏ (nhịp 1) → Giữa (nhịp 2) trên tay ${
          hand === 'R' ? 'PHẢI' : 'TRÁI'
        } chỉ trong 1 cái chớp mắt (nhanh gấp đôi búng trỏ 2 lần)!`;
        isProTrick = true;
        proTrickCount++;
      }
    }
    // -----------------------------------------------------------------------
    // DOWN LAYER: D, D', D2, d, d', d2 (Left/Right Ring & Pinky!)
    // -----------------------------------------------------------------------
    else if (base === 'D' || base === 'd') {
      const isWide = base === 'd';
      if (amt === 1) {
        // D: Left Ring Push (or Right Ring Flick when R is free)
        hand = 'L';
        motion = 'push';
        activeFingers = [{ hand: 'L', finger: 'ring', label: 'Áp út trái đẩy D' }];
        techniqueName = isWide ? 'Áp út trái đẩy d (2 lớp)' : 'Áp út trái đẩy D';
        detailVi = 'Dùng ngón áp út TRÁI đẩy từ sau góc DBL sang phải (hoặc kéo bằng áp út phải nếu tay phải đang rảnh).';
        isProTrick = true;
        proTrickCount++;
      } else if (amt === 3) {
        hand = 'L';
        motion = 'flick-right';
        activeFingers = [{ hand: 'L', finger: 'ring', label: 'Áp út trái kéo D\'' }];
        techniqueName = isWide ? 'Áp út trái kéo d\'' : 'Áp út trái kéo D\'';
        detailVi = 'Dùng ngón áp út TRÁI kéo gãy gọn từ góc DBL sang mặt trước — chìa khóa cho mọi RUD V/G/R-Perm!';
      } else {
        hand = 'L';
        motion = 'double-flick';
        activeFingers = [
          { hand: 'L', finger: 'ring', order: 1, label: 'Nhịp 1: Áp út trái' },
          { hand: 'L', finger: 'pinky', order: 2, label: 'Nhịp 2: Ngón út trái' },
        ];
        techniqueName = '⚡ Double-Flick D2 (Áp út + Út)';
        detailVi = 'Búng liên hoàn ngón Áp út → ngón Út tay trái (hoặc Áp út + Giữa) xoay trọn 180° mặt đáy không nhấc tay!';
        isProTrick = true;
        proTrickCount++;
      }
    }
    // -----------------------------------------------------------------------
    // FRONT LAYER: F, F', F2, f, f', f2 (Right Index / Right Thumb / Left Index!)
    // -----------------------------------------------------------------------
    else if (base === 'F' || base === 'f') {
      const isWide = base === 'f';
      if (amt === 1) {
        hand = 'R';
        motion = 'flick-right';
        activeFingers = [{ hand: 'R', finger: 'index', label: isWide ? 'Trỏ phải đẩy 2 lớp f' : 'Trỏ phải đẩy F' }];
        techniqueName = isWide ? '⚡ Wide f (Trỏ phải đẩy 2 lớp)' : 'Trỏ phải đẩy F xuống';
        detailVi = isWide
          ? 'Đặt ngón trỏ phải lên cạnh trên-phải của 2 lớp F+S rồi đẩy dứt khoát xuống (chiêu f R f\' trứ danh của Tymon)!'
          : rGrip === 'thumb-bottom'
          ? 'Tay phải đang sẵn ở thế R\' → trỏ phải nằm ngay góc UFR, nhấn thẳng xuống làm F cực gọn (chuẩn Sledgehammer)!'
          : 'Dùng ngón trỏ PHẢI đẩy góc UFR xuống theo chiều kim đồng hồ mà không cần rời Home Grip.';
        if (isWide || rGrip === 'thumb-bottom') {
          isProTrick = true;
          proTrickCount++;
        }
      } else if (amt === 3) {
        if (rGrip === 'home' || rGrip === 'thumb-bottom') {
          hand = 'R';
          motion = 'push';
          activeFingers = [{ hand: 'R', finger: 'thumb', label: isWide ? 'Cái phải đẩy ngược f\'' : 'Cái phải đẩy F\'' }];
          techniqueName = isWide ? '⚡ Wide f\' (Ngón cái phải đẩy lên)' : '⚡ Ngón cái phải đẩy F\'';
          detailVi = 'Dùng chính ngón CÁI PHẢI đang đặt trên mặt F đẩy ngược góc DFR lên — 0 regrip (đặc sản chốt Sexy / Sledge / T-Perm)!';
          isProTrick = true;
          proTrickCount++;
        } else {
          hand = 'L';
          motion = 'flick-left';
          activeFingers = [{ hand: 'L', finger: 'index', label: 'Trỏ trái đẩy F\'' }];
          techniqueName = '⚡ Trỏ trái đẩy F\' (0 Regrip)';
          detailVi = 'Tay phải đang ở trên U → dùng ngón trỏ TRÁI đẩy góc UFL xuống để làm F\' cực gọn!';
          isProTrick = true;
          proTrickCount++;
        }
      } else {
        hand = 'R';
        motion = 'double-flick';
        activeFingers = [
          { hand: 'R', finger: 'index', order: 1, label: 'Nhịp 1: Trỏ phải' },
          { hand: 'R', finger: 'middle', order: 2, label: 'Nhịp 2: Giữa phải' },
        ];
        techniqueName = '⚡ Double-Flick F2 (Trỏ + Giữa phải)';
        detailVi = 'Búng liên tiếp Trỏ phải → Giữa phải đẩy mặt F 180°.';
        isProTrick = true;
        proTrickCount++;
      }
    }
    // -----------------------------------------------------------------------
    // BACK LAYER: B, B', B2, b, b', b2
    // -----------------------------------------------------------------------
    else if (base === 'B' || base === 'b') {
      if (amt === 1) {
        hand = 'R';
        motion = 'pull';
        activeFingers = [{ hand: 'R', finger: 'index', label: 'Trỏ phải kéo B' }];
        techniqueName = '⚡ Trỏ phải đẩy/kéo B (0 xoay cube)';
        detailVi = 'Dùng ngón trỏ phải (hoặc áp út phải từ dưới) đẩy mặt B mà không cần xoay cả cục Rubik!';
        isProTrick = true;
        proTrickCount++;
      } else if (amt === 3) {
        hand = 'L';
        motion = 'pull';
        activeFingers = [{ hand: 'L', finger: 'index', label: 'Trỏ trái kéo B\'' }];
        techniqueName = '⚡ Trỏ trái đẩy B\' (0 xoay cube)';
        detailVi = 'Dùng ngón trỏ trái hoặc áp út trái bật mặt B ngược chiều kim đồng hồ không cần regrip.';
        isProTrick = true;
        proTrickCount++;
      } else {
        hand = 'R';
        motion = 'double-flick';
        activeFingers = [
          { hand: 'R', finger: 'index', order: 1, label: 'Nhịp 1: Trỏ phải' },
          { hand: 'R', finger: 'middle', order: 2, label: 'Nhịp 2: Giữa phải' },
        ];
        techniqueName = 'Double-Flick B2';
        detailVi = 'Búng kép Trỏ + Giữa mặt sau B2.';
        isProTrick = true;
        proTrickCount++;
      }
    }
    // -----------------------------------------------------------------------
    // SLICE MOVES: M, E, S
    // -----------------------------------------------------------------------
    else if (base === 'M') {
      hand = 'L';
      if (amt === 3) {
        motion = 'push';
        activeFingers = [{ hand: 'L', finger: 'ring', label: 'Áp út trái đẩy M\'' }];
        techniqueName = '⚡ M\' Áp út trái đẩy từ dưới-sau';
        detailVi = 'Đặt ngón áp út TRÁI vào tâm DB phía sau đáy rồi bật mạnh lên trên (chiêu cốt lõi của H/Z/U-Perm)!';
        isProTrick = true;
        proTrickCount++;
      } else if (amt === 2) {
        motion = 'double-flick';
        activeFingers = [
          { hand: 'L', finger: 'ring', order: 1, label: 'Nhịp 1: Áp út trái' },
          { hand: 'L', finger: 'middle', order: 2, label: 'Nhịp 2: Ngón giữa trái' },
        ];
        techniqueName = '⚡ M2 Double-Flick (Áp út → Giữa trái)';
        detailVi = 'Búng cực nhanh Áp út trái (nhịp 1) nối ngay Ngón giữa trái (nhịp 2) vào đáy DB — xoay 180° M2 dưới 0.12s!';
        isProTrick = true;
        proTrickCount++;
      } else {
        motion = 'pull';
        activeFingers = [{ hand: 'L', finger: 'ring', label: 'Áp út/Trỏ đẩy M xuống' }];
        techniqueName = '⚡ M đẩy từ trên-sau xuống';
        detailVi = 'Dùng ngón áp út trái đẩy ở cạnh UB từ trên-sau xuống trước (giữ tay phải cố định 2 lớp ngoài).';
        isProTrick = true;
        proTrickCount++;
      }
    } else if (base === 'S') {
      if (amt === 1) {
        hand = 'R';
        motion = 'push';
        activeFingers = [{ hand: 'R', finger: 'index', label: 'Trỏ phải đẩy S xuống' }];
        techniqueName = '⚡ S-Slice Trỏ Phải đẩy (RUS Meta)';
        detailVi = 'Giữ ngón cái phải ở mặt F, dùng ngón trỏ PHẢI đẩy lát giữa S ở cạnh UR xuống — đặc sản RUS U-Perm 7 STM!';
        isProTrick = true;
        proTrickCount++;
      } else if (amt === 3) {
        hand = 'L';
        motion = 'push';
        activeFingers = [{ hand: 'L', finger: 'index', label: 'Trỏ trái đẩy S\' xuống' }];
        techniqueName = '⚡ S\'-Slice Trỏ Trái đẩy (RUS Meta)';
        detailVi = 'Dùng ngón trỏ TRÁI đẩy lát giữa S tại cạnh UL xuống theo chiều ngược kim đồng hồ.';
        isProTrick = true;
        proTrickCount++;
      } else {
        hand = 'R';
        motion = 'double-flick';
        activeFingers = [
          { hand: 'R', finger: 'index', order: 1, label: 'Nhịp 1: Trỏ phải' },
          { hand: 'R', finger: 'middle', order: 2, label: 'Nhịp 2: Giữa phải' },
        ];
        techniqueName = '⚡ S2 Double-Flick';
        detailVi = 'Búng kép lát giữa S2 bằng Trỏ + Giữa phải.';
        isProTrick = true;
        proTrickCount++;
      }
    } else if (base === 'E') {
      hand = amt === 1 ? 'L' : 'R';
      motion = amt === 1 ? 'push' : 'flick-left';
      activeFingers = [{ hand, finger: 'index', label: `Trỏ ${hand === 'L' ? 'trái' : 'phải'} đẩy E` }];
      techniqueName = `⚡ E-Slice (${m.raw})`;
      detailVi = 'Đẩy lát ngang giữa E bằng ngón trỏ/áp út trong lúc giữ cố định tầng U và D.';
      isProTrick = true;
      proTrickCount++;
    }
    // -----------------------------------------------------------------------
    // CUBE ROTATIONS: x, y, z
    // -----------------------------------------------------------------------
    else {
      hand = 'BOTH';
      motion = 'rotate';
      rGrip = 'home';
      lGrip = 'home';
      isRegrip = true;
      regripCount++;
      activeFingers = [
        { hand: 'L', finger: 'wrist', label: 'Xoay cả khối' },
        { hand: 'R', finger: 'wrist', label: 'Reset Home Grip' },
      ];
      techniqueName = `Xoay cả khối (${m.raw})`;
      detailVi = 'Xoay toàn bộ khối Rubik bằng 2 tay rồi đặt lại về Home Grip chuẩn.';
    }

    steps.push({
      index: i,
      move: m.raw,
      base,
      amount: amt,
      hand,
      activeFingers,
      motion,
      techniqueName,
      detailVi,
      rightGripBefore: rBefore,
      rightGripAfter: rGrip,
      leftGripBefore: lBefore,
      leftGripAfter: lGrip,
      isRegrip,
      isProTrick,
    });
  }

  // Mark simultaneous move pairs (e.g., U' D in RUD G-Perms / V-Perm!)
  for (let i = 0; i < steps.length - 1; i++) {
    if (isSimultaneousPair(moves[i], moves[i + 1])) {
      steps[i].isSimultaneousWithNext = true;
      steps[i + 1].isSimultaneousWithPrev = true;
      simultaneousCount++;
    }
  }

  const htm = countMoves(alg).htm;
  const regripPenalty = regripCount * 14;
  const proBonus = Math.min(18, proTrickCount * 2.5 + simultaneousCount * 4);
  const smoothnessScore = Math.max(25, Math.min(100, Math.round(92 - regripPenalty + proBonus)));

  const adviceVi: string[] = [];
  if (regripCount === 0) {
    adviceVi.push('🔥 Tuyệt vời: Công thức này chạy 0 Regrip từ đầu đến cuối — xả tốc độ tối đa không bị khựng!');
  } else {
    adviceVi.push(
      `⚠️ Phát hiện ${regripCount} điểm đổi thế / xoay khối — hãy tập pre-grip trước hoặc dùng kỹ thuật Push/Pinch ở các nước cảnh báo vàng.`
    );
  }
  if (simultaneousCount > 0) {
    adviceVi.push(
      `⚡ Có ${simultaneousCount} cặp nước xoay kép đồng thời (vd: U' D / D' U) — tập búng cùng lúc 2 ngón (Trỏ + Áp út) để cắt ngay 0.15s/cặp!`
    );
  }
  if (proTrickCount >= 3) {
    adviceVi.push(
      `✨ Công thức tận dụng ${proTrickCount} động tác Pro (Push / Pinch / Double-Flick / Slice) — rất xứng đáng luyện trên Metronome!`
    );
  }

  return {
    alg,
    steps,
    htm,
    regripCount,
    proTrickCount,
    simultaneousCount,
    smoothnessScore,
    recommendedStartGrip: start.note,
    adviceVi,
  };
}

// ============================================================================
// 20-LESSON STRUCTURED FINGERTRICK CURRICULUM (4 TIERS: SUB-30 -> SUB-7 PRO)
// ============================================================================
export type FingertrickTier = 1 | 2 | 3 | 4;

export interface FingertrickLesson {
  id: string;
  tier: FingertrickTier;
  tierLabel: string;
  title: string;
  subtitle: string;
  keyMoves: string[];
  targetTps: string;
  drillAlg: string;
  drillId?: string; // links to TPS Drill Trainer
  cycleOrder: number;
  summaryVi: string;
  stepsVi: string[];
  commonMistakeVi: string;
  proSecretVi: string;
}

export const TIER_META: Record<
  FingertrickTier,
  { name: string; goal: string; badgeClass: string; dotColor: string }
> = {
  1: {
    name: 'Cấp 1 · Nền tảng',
    goal: 'Sub-30 → Sub-20',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    dotColor: '#34d399',
  },
  2: {
    name: 'Cấp 2 · Mượt tay',
    goal: 'Sub-20 → Sub-12',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35',
    dotColor: '#22d3ee',
  },
  3: {
    name: 'Cấp 3 · Tốc độ cao',
    goal: 'Sub-12 → Sub-8',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    dotColor: '#fbbf24',
  },
  4: {
    name: 'Cấp 4 · Pro Meta',
    goal: 'Sub-8 → Sub-5',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    dotColor: '#fb7185',
  },
};

function makeLesson(
  data: Omit<FingertrickLesson, 'cycleOrder' | 'tierLabel'>
): FingertrickLesson {
  return {
    ...data,
    tierLabel: TIER_META[data.tier].name,
    cycleOrder: getAlgOrder(data.drillAlg),
  };
}

export const FINGERTRICK_LESSONS: FingertrickLesson[] = [
  // ========================== TIER 1: FOUNDATION ==========================
  makeLesson({
    id: 'ft-home-grip',
    tier: 1,
    title: 'Home Grip Chuẩn (Thế cầm gốc 0 đổi tay)',
    subtitle: 'Vị trí 10 ngón tay nền tảng của mọi Pro Sub-5',
    keyMoves: ['R', 'U', "R'", "U'"],
    targetTps: '5–8 TPS',
    drillAlg: "R U R' U'",
    drillId: 'drill-sexy',
    summaryVi:
      'Mọi tốc độ đều bắt đầu từ Home Grip: 2 ngón cái đặt nhẹ ở mặt trước (F), 2 ngón trỏ thả lỏng ở sau cạnh trên (UBR & UBL), 2 ngón giữa đặt tâm sau (B), 2 ngón áp út đặt gần đáy sau (DBR & DBL).',
    stepsVi: [
      'Không bóp chặt cả bàn tay vào Rubik — chỉ giữ bằng đầu ngón cái và ngón giữa/áp út để 2 ngón trỏ luôn tự do.',
      'Giữ tay TRÁI làm trụ cố định trong khi cổ tay PHẢI xoay R / R\'.',
      'Tập lặp Sexy Move (R U R\' U\') ×6 mà không bao giờ nhấc ngón cái trái khỏi mặt F.',
    ],
    commonMistakeVi: 'Cầm bằng cả cổ tay (wrist-turn U bằng nguyên bàn tay) làm mất 0.3s mỗi nước và luôn phải đổi thế.',
    proSecretVi: 'Hãy đặt 2 ngón cái lệch nhẹ lên nửa trên của tâm F — giúp bạn vươn tới đẩy F\' tức thì không cần nhích tay!',
  }),
  makeLesson({
    id: 'ft-u-flick',
    tier: 1,
    title: 'Kéo U & U\' bằng 2 Ngón Trỏ',
    subtitle: 'Phản xạ đối xứng Trỏ Phải (U) ↔ Trỏ Trái (U\')',
    keyMoves: ['U', "U'"],
    targetTps: '6–10 TPS',
    drillAlg: "R U R' U' L' U' L U",
    drillId: 'drill-sexy',
    summaryVi:
      'U luôn do ngón trỏ PHẢI kéo từ sau góc UBR sang trái; U\' luôn do ngón trỏ TRÁI kéo từ sau góc UBL sang phải. Tuyệt đối không dùng 1 tay xoay tầng U.',
    stepsVi: [
      'Đặt phần thịt đốt đầu ngón trỏ lên mép sau viên góc (UBR cho tay phải, UBL cho tay trái).',
      'Bật dứt khoát bằng khớp ngón tay (không lắc cổ tay) sao cho tầng U dừng khít nam châm 90°.',
      'Tập luân phiên Sexy phải (R U R\' U\') rồi Sexy trái (L\' U\' L U) để tay trái linh hoạt ngang tay phải.',
    ],
    commonMistakeVi: 'Bỏ quên tay trái — dùng tay phải xoay cả U lẫn U\' khiến tốc độ F2L bị tắc nghẽn nặng.',
    proSecretVi: 'Tập bài Left Sexy (L\' U\' L U) ×6 mỗi ngày 2 phút trong 1 tuần sẽ nâng phản xạ tay trái lên rõ rệt!',
  }),
  makeLesson({
    id: 'ft-u2-double',
    tier: 1,
    title: 'Double-Flick U2 (Trỏ + Giữa 1 nhịp)',
    subtitle: 'Cắt đôi thời gian xoay 180° tầng trên',
    keyMoves: ['U2'],
    targetTps: '8–12 TPS',
    drillAlg: 'R2 U2',
    drillId: 'drill-u2',
    summaryVi:
      'Thay vì búng ngón trỏ 2 lần (tốn 2 nhịp trả ngón), dùng ngón Trỏ đẩy 90° đầu tiên rồi ngón Giữa kế bên bật tiếp 90° ngay sau đó trong một dòng chảy liên tục.',
    stepsVi: [
      'Ngón trỏ đặt ở góc UBR, ngón giữa đặt sát ngay cạnh phía sau.',
      'Búng trỏ trước (tách 1), ngón giữa bám sát phía sau bật tiếp ngay tức khắc (tách 2) → nghe như 1 tiếng "tách-tách" dính liền.',
      'Luyện được cả Double-Flick tay PHẢI lẫn tay TRÁI (U2\' rất quan trọng khi tay phải đang bận làm R/R\').',
    ],
    commonMistakeVi: 'Búng 2 ngón cùng lúc → ngón giữa va vào ngón trỏ gây lockup. Phải tách nhịp siêu nhỏ: Trỏ trước, Giữa sau!',
    proSecretVi: 'Trong T-Perm / Jb-Perm / PLL, tập Double-Flick U2 bằng tay TRÁI giúp tay phải rảnh hoàn toàn để chốt R\' / R2!',
  }),
  makeLesson({
    id: 'ft-f-thumb',
    tier: 1,
    title: 'Đẩy F (Trỏ phải) & F\' (Ngón cái phải)',
    subtitle: 'Chốt OLL / PLL / Sledgehammer không cần đổi grip',
    keyMoves: ['F', "F'"],
    targetTps: '7–10 TPS',
    drillAlg: "F R U R' U' F'",
    drillId: 'drill-fsexy',
    summaryVi:
      'Động tác F bằng ngón trỏ phải nhấn xuống góc UFR, và F\' bằng ngón cái phải đẩy ngược góc DFR lên — giữ nguyên Home Grip từ đầu đến cuối!',
    stepsVi: [
      'F: Giữ tay trái chắc, ngón trỏ phải vòng nhẹ lên góc UFR rồi nhấn gãy gọn xuống phải.',
      'Trong lúc làm R U R\' U\', ngón cái phải trượt tự nhiên xuống gần góc DFR.',
      'F\': Dùng chính đầu ngón cái phải hất nhẹ góc DFR ngược lên trên để đóng mặt F.',
    ],
    commonMistakeVi: 'Xoay cả cổ tay phải để vặn F\' làm rơi khỏi Home Grip và mất ít nhất 0.25s.',
    proSecretVi: 'Áp dụng ngay vào OLL 45 (F R U R\' U\' F\'), T-Perm và Y-Perm — bạn sẽ thấy công thức mượt hơn hẳn lập tức!',
  }),
  makeLesson({
    id: 'ft-d-ring',
    tier: 1,
    title: 'Kéo & Đẩy D / D\' bằng Ngón Áp Út',
    subtitle: 'Mở khóa toàn bộ hệ RUD (A-Perm, V-Perm, G-Perm, E-Perm)',
    keyMoves: ['D', "D'"],
    targetTps: '6–9 TPS',
    drillAlg: "R' D' R U R' D R U'",
    drillId: 'drill-rud',
    summaryVi:
      'Tầng đáy D được điều khiển hoàn toàn bởi 2 ngón áp út (ring finger) đặt phía sau góc DBL và DBR — hai ngón cái và trỏ vẫn giữ chắc 2 tầng trên.',
    stepsVi: [
      'D\': Đặt ngón áp út TRÁI sau góc DBL rồi kéo về phía trước mặt F (xoay D ngược chiều kim đồng hồ).',
      'D: Dùng ngón áp út PHẢI kéo góc DBR về trước, HOẶC dùng áp út TRÁI đẩy ngược từ trước-trái ra sau.',
      'Tập lặp commutator R\' D\' R U R\' D R U\' để cảm nhận nhịp cổ tay phải kết hợp áp út trái.',
    ],
    commonMistakeVi: 'Dùng ngón út yếu ớt hoặc hạ cả bàn tay xuống cầm tầng D.',
    proSecretVi: 'Nếu tập được cả D (đẩy) và D\' (kéo) bằng duy nhất áp út TRÁI, tay phải bạn sẽ rảnh 100% để đánh <R, U> liên tục!',
  }),

  // ========================== TIER 2: SMOOTHNESS ==========================
  makeLesson({
    id: 'ft-u-push',
    tier: 2,
    title: 'Push U (Trỏ trái) & Push U\' (Trỏ phải)',
    subtitle: 'Kỹ thuật quan trọng nhất giúp xóa sổ Regrip ở mức Sub-15!',
    keyMoves: ['U', "U'"],
    targetTps: '8–12 TPS',
    drillAlg: "R U R' U R U2 R'",
    drillId: 'drill-sune',
    summaryVi:
      'Khi tay phải vừa làm R (ngón trỏ phải tụt xuống sau không kéo U được nữa), dùng đầu ngón trỏ TRÁI đẩy góc UFL ngược ra sau để xoay U mà KHÔNG CẦN nhả tay phải!',
    stepsVi: [
      'Thử làm Sune: R U R\' → ở nước U thứ 2 (sau R U R\'), thử dùng ngón trỏ TRÁI đẩy góc UFL về sau để làm U!',
      'Tương tự, Push U\': dùng ngón trỏ PHẢI đẩy góc UFR ngược ra sau khi tay trái đang bận xoay L/L\'.',
      'Đặt mặt bên đầu ngón trỏ chạm gọn vào góc trước (UFL / UFR), đẩy song song mặt U chứ không ấn xuống.',
    ],
    commonMistakeVi: 'Chờ tay phải chỉnh lại grip sau R\' rồi mới kéo U — gây ra 1 khoảng khựng rõ rệt giữa công thức.',
    proSecretVi: 'Đây là bí kíp số 1 của Yiheng Wang: gần như mọi công thức F2L & OLL/PLL của Yiheng đều dùng Push U/U\' để đạt 0 regrip!',
  }),
  makeLesson({
    id: 'ft-d2-double',
    tier: 2,
    title: 'Double-Flick D2 (Áp út + Út)',
    subtitle: 'Xả A-Perm, E-Perm, ZBLL và Keyhole siêu gọn',
    keyMoves: ['D2'],
    targetTps: '8–11 TPS',
    drillAlg: 'R2 D2',
    drillId: 'drill-d2',
    summaryVi:
      'Giống U2 nhưng thực hiện ở tầng đáy D: búng ngón Áp út trước 90°, ngón Út (hoặc ngón Giữa tùy cỡ tay) bật nối tiếp 90° ngay sau đó.',
    stepsVi: [
      'Kẹp chắc 2 tầng U+E bằng tay phải và ngón cái+trỏ trái để tầng D xoay tự do không lệch.',
      'Búng Áp út trái trước vào góc DBL → ngón Út trái bám sát bật tiếp cú thứ 2.',
      'Tập lặp R2 D2 ×6 giữ sao cho tầng D không bao giờ bị xoay quá 180° (overshoot).',
    ],
    commonMistakeVi: 'Ngón út hơi yếu nên hay trượt cạnh — hãy xoay nhẹ mặt trong đầu ngón út áp sát vào góc.',
    proSecretVi: 'Kết hợp D2 Double-Flick vào Aa/Ab-Perm (x R\' U R\' D2 R U\' R\' D2 R2) sẽ giúp bạn đạt sub-0.7s cực dễ!',
  }),
  makeLesson({
    id: 'ft-m-slice',
    tier: 2,
    title: 'M\' Áp út & M2 Double-Flick (H / Z / U-Perm)',
    subtitle: 'Tốc độ bùng nổ 12+ TPS cho MU PLL & OLL 28/57',
    keyMoves: ["M'", 'M2', 'M'],
    targetTps: '10–14 TPS',
    drillAlg: 'M2 U2',
    drillId: 'drill-m2u2',
    summaryVi:
      'M\' dùng ngón áp út trái bật đáy sau DB lên; M2 dùng liên hoàn Áp út → Giữa trái trên cùng điểm DB; M dùng áp út/trỏ đẩy từ cạnh sau trên UB xuống.',
    stepsVi: [
      'Đặt 2 ngón cái ở 2 góc trước (FL & FR), 2 ngón trỏ phía trên giữ cố định 2 lớp R và L.',
      'M\': ngón áp út trái đặt dưới tâm DB, bật thẳng lên theo khe giữa.',
      'M2: búng Áp út trước → Ngón giữa trái kế bên bật nối tức thì → tạo thành 1 nhịp M2 siêu gắt.',
    ],
    commonMistakeVi: 'Kéo lệch lớp R hoặc L theo lát M do 2 ngón cái không giữ đối xứng 2 bên.',
    proSecretVi: 'Tập H-Perm (M2 U M2 U2 M2 U M2) bằng M2 tay trái + U/U2 tay phải để hai tay tách việc hoàn toàn — sub-0.6s trong tầm tay!',
  }),
  makeLesson({
    id: 'ft-f-left-index',
    tier: 2,
    title: 'Đẩy F\' bằng Ngón Trỏ Trái (Left-Index F\')',
    subtitle: 'Giải phóng hoàn toàn tay phải khi đang ở thế R',
    keyMoves: ["F'"],
    targetTps: '8–11 TPS',
    drillAlg: "R U R' U' R' F R F'",
    drillId: 'drill-sledge',
    summaryVi:
      'Ngoài cách đẩy F\' bằng ngón cái phải, khi tay phải đang ở thế R (hoặc cần vào ngay R/R2), dùng ngón trỏ TRÁI nhấn góc UFL xuống để làm F\' cực sạch!',
    stepsVi: [
      'Giữ tay phải ở vị trí sẵn sàng cho nước R tiếp theo.',
      'Vòng ngón trỏ trái lên góc trên-trái UFL rồi nhấn gãy gọn xuống theo hướng F\'.',
      'Đặc biệt hữu ích trong OLL 33, T-Perm, Y-Perm và các case ZBLL có cụm F\' R.',
    ],
    commonMistakeVi: 'Đẩy quá mạnh làm xoay nhầm cả 2 lớp f\' — chỉ đặt đầu ngón trỏ lên đúng lớp ngoài F.',
    proSecretVi: 'Hãy luyện thuần thục CẢ 2 kiểu F\' (Cái phải & Trỏ trái) để tùy thế cổ tay mà chọn tự nhiên không cần suy nghĩ!',
  }),
  makeLesson({
    id: 'ft-wide-f-r',
    tier: 2,
    title: 'Wide r (Fat Sexy) & Wide f (f R f\' Back-Slot)',
    subtitle: 'Vũ khí 0-Rotation F2L & OLL hiện đại',
    keyMoves: ['r', "r'", 'f', "f'"],
    targetTps: '8–12 TPS',
    drillAlg: "f R f' f R' f'",
    drillId: 'drill-widef',
    summaryVi:
      'Thay vì phải xoay cả khối Rubik y/y\', động tác Wide r (2 lớp R+M) và Wide f (2 lớp F+S) cho phép nhét cặp vào slot sau phải BR và giải OLL trong 3–4 nước!',
    stepsVi: [
      'Wide f: đặt ngón trỏ PHẢI phủ lên cả 2 lớp F và S ở mép trên-phải, nhấn dứt khoát xuống.',
      'R: tay phải kéo lên theo quán tính rất tự nhiên.',
      'Wide f\': dùng ngón cái PHẢI (hoặc trỏ trái) đẩy đồng thời 2 lớp trước ngược lên để đóng.',
    ],
    commonMistakeVi: 'Chỉ đẩy trượt 1 lớp F mà quên kéo theo lớp giữa S khi làm f.',
    proSecretVi: 'f R f\' và U\' f R\' f\' là hai chiêu Tymon Kolasiński & Yiheng Wang dùng gần như mỗi lần solve để khóa slot BR mà không xoay y!',
  }),

  // ========================== TIER 3: HIGH SPEED ==========================
  makeLesson({
    id: 'ft-sledge',
    tier: 3,
    title: 'Sledgehammer & Hedge Không Regrip',
    subtitle: 'R\' F R F\' (nhét F2L + lật 2 cạnh vàng cực tốc)',
    keyMoves: ["R'", 'F', 'R', "F'"],
    targetTps: '9–13 TPS',
    drillAlg: "R' F R F'",
    drillId: 'drill-sledge',
    summaryVi:
      'Sledgehammer (R\' F R F\') vừa nhét cặp F2L vừa kiểm soát cạnh vàng (né Dot OLL / mở ZBLL). Bí quyết tốc độ cao nằm ở chỗ KHÔNG BAO GIỜ regrip giữa R\' và F!',
    stepsVi: [
      'R\': kéo cổ tay phải xuống — lúc này ngón trỏ phải tự động nằm ngay phía trên góc UFR!',
      'F: dùng chính ngón trỏ phải đó nhấn thẳng xuống làm F (0 tốn thời gian đưa ngón!).',
      'R: đưa cổ tay phải lên lại Home Grip.',
      'F\': dùng ngón cái phải đẩy ngược lên (hoặc trỏ trái nhấn xuống) → kết thúc chuẩn Home Grip!',
    ],
    commonMistakeVi: 'Nhấc tay phải ra để xoay F sau R\' khiến Sledgehammer chậm hơn nhét R U\' R\' thông thường.',
    proSecretVi: 'Hedgeslammer (F R\' F\' R) làm ngược lại: Trỏ phải F → cổ tay phải R\' → Cái phải đẩy F\' → cổ tay phải R!',
  }),
  makeLesson({
    id: 'ft-s-slice',
    tier: 3,
    title: 'S / S\' Slice (RUS U-Perm chỉ 7 STM!)',
    subtitle: 'Động tác lát giữa mặt trước của Tymon, Ruihang & Xuanyi',
    keyMoves: ['S', "S'"],
    targetTps: '9–13 TPS',
    drillAlg: "R2 U' S' U2 S U' R2",
    drillId: 'drill-rus-ua',
    summaryVi:
      'Lát giữa S (giữa F và B) mở ra công thức Ua/Ub-Perm chỉ 7 nước STM (R2 U\' S\' U2 S U\' R2) và hàng loạt OLL/F2L siêu ngắn không xoay cube!',
    stepsVi: [
      'S\': dùng ngón trỏ TRÁI đặt lên cạnh giữa UL rồi nhấn thẳng xuống về phía trái.',
      'S: dùng ngón trỏ PHẢI đặt lên cạnh giữa UR rồi nhấn thẳng xuống về phía phải.',
      'Trong RUS Ua: R2 → U\' (trỏ trái) → S\' (trỏ trái đẩy tiếp!) → U2 (double-flick trái) → S (trỏ phải) → U\' → R2.',
    ],
    commonMistakeVi: 'Khóa quá chặt mặt F/B bằng ngón cái khiến lát S bị kẹt cứng hoặc pop mảnh cạnh.',
    proSecretVi: 'Nới nhẹ lực kẹp của ngón cái và đặt ngón cái hơi nghiêng về tâm F để lát S trượt ngọt như bơ!',
  }),
  makeLesson({
    id: 'ft-b-moves',
    tier: 3,
    title: 'Đẩy B & B\' Không Xoay Cube',
    subtitle: 'Chốt gọn OLL / F2L / Cross mà vẫn giữ nguyên góc nhìn',
    keyMoves: ['B', "B'"],
    targetTps: '7–10 TPS',
    drillAlg: "R' U' R' F R F' U R",
    drillId: 'drill-backslot',
    summaryVi:
      'Thay vì xoay cube để biến B thành F, tập dùng ngón trỏ (khi đang ở thế R/R\') hoặc ngón áp út từ phía dưới để đẩy mặt sau B/B\' mượt mà.',
    stepsVi: [
      'Khi tay phải vừa làm R\' (cổ tay ở dưới D), ngón trỏ phải hoặc áp út phải nằm sát mặt B — đẩy gọn lên làm B\'.',
      'Khi tay phải vừa làm R (cổ tay ở trên U), dùng ngón trỏ phải kéo/đẩy cạnh UB xuống làm B.',
      'Áp dụng cực mạnh trong bước Cross tối ưu (không cần xoay y2 giữa Cross) và 1 số OLL/ZBLL.',
    ],
    commonMistakeVi: 'Xoay cube x hoặc y chỉ để né 1 nước B duy nhất trong Cross.',
    proSecretVi: 'Nếu nước B nằm ở đầu Cross, chỉ cần giữ ngón cái ở mặt D trong 1 nước đó rồi kéo B bằng trỏ phải cực mượt!',
  }),
  makeLesson({
    id: 'ft-simul-ud',
    tier: 3,
    title: 'Xoay Kép Đồng Thời U\' D / D\' U (RUD Meta)',
    subtitle: 'Bí quyết Sub-0.6s cho trọn bộ V-Perm & 4 G-Perm RUD!',
    keyMoves: ["U'", 'D', 'U', "D'"],
    targetTps: '10–14 TPS',
    drillAlg: "R' U R' U' R D' R' D R' U D' R2 U' R2 D R2",
    drillId: 'drill-rud-v',
    summaryVi:
      'Trong các công thức hệ RUD (V-Perm, Ga/Gb/Gc/Gd-Perm, Ra-Perm), các cặp U\' D hoặc U D\' được thực hiện CÙNG MỘT LÚC bằng 2 ngón khác nhau — giảm 2 nhịp thành 1 nhịp duy nhất!',
    stepsVi: [
      'Cặp U D\' (trong RUD V-Perm): Trỏ PHẢI kéo U đồng thời Áp út TRÁI kéo D\' trong cùng 1 khoảnh khắc!',
      'Cặp U\' D (trong RUD G-Perm): Trỏ TRÁI kéo U\' đồng thời Áp út TRÁI (hoặc PHẢI) đẩy D!',
      'Luyện chậm 0.4x để 2 tầng xoay song song ăn khớp nam châm cùng lúc, sau đó mới tăng dần tốc độ.',
    ],
    commonMistakeVi: 'Đánh rời từng nước U rồi mới tới D làm mất đi lợi thế tốc độ lớn nhất của hệ RUD.',
    proSecretVi: 'Chỉ cần làm thuần thục 1 cặp xoay kép U D\' trên V-Perm, bạn sẽ cắt ngay 0.2–0.3s thời gian PLL!',
  }),
  makeLesson({
    id: 'ft-back-slot',
    tier: 3,
    title: 'Nhét Back-Slot 0-Rotation (BR & BL)',
    subtitle: 'Giữ trống 2 slot trước để Lookahead xuyên suốt F2L',
    keyMoves: ["R'", "U'", 'R', 'L', 'U', "L'"],
    targetTps: '9–12 TPS',
    drillAlg: "R' U' R U L U L' U'",
    drillId: 'drill-backslot',
    summaryVi:
      'Ưu tiên nhét 2 slot phía sau (BR bằng R\' U\' R / R\' U R, BL bằng L U L\' / L U\' L\') giúp toàn bộ phần chưa giải nằm gọn trước mắt, lookahead không góc khuất!',
    stepsVi: [
      'Slot BR: kéo cổ tay phải xuống R\', dùng trỏ trái kéo U\' (hoặc trỏ phải kéo U), đưa cổ tay lên R — 0 xoay cube!',
      'Slot BL: kéo cổ tay trái xuống L, dùng trỏ phải kéo U (hoặc trỏ trái U\'), đưa cổ tay trái lên L\'.',
      'Luyện bài lặp luân phiên BR ↔ BL để 2 tay chuyển nhịp trơn tru không bị lệch khối.',
    ],
    commonMistakeVi: 'Hễ thấy cặp cho slot sau là tự động xoay y2 đưa ra mặt trước — vừa tốn xoay cube vừa mất tầm nhìn cặp kế tiếp.',
    proSecretVi: 'Thử ép bản thân giải 10 cục chậm (slow-turning) mà luôn giải BR & BL trước — độ mượt F2L sẽ tăng vọt!',
  }),

  // ========================== TIER 4: PRO META ==========================
  makeLesson({
    id: 'ft-pinch-u',
    tier: 4,
    title: 'Pinch U (Đặc sản Yiheng Wang & Max Park)',
    subtitle: 'Kéo U ngay khi cổ tay đang mở ở dưới D (sau R\')',
    keyMoves: ['U', "R'"],
    targetTps: '11–15 TPS',
    drillAlg: "R' U R' U' R' U' R' U R U R2",
    drillId: 'drill-yiheng-ub',
    summaryVi:
      'Khi vừa làm R\' (cổ tay phải hạ xuống D), ngón trỏ phải đang nằm ngay góc trước UFR — dùng đầu ngón trỏ "kẹp kéo" (pinch) góc UFR sang trái để xoay U siêu tốc!',
    stepsVi: [
      'Bắt đầu Ub-Perm 2-Gen của Yiheng (R\' U R\' U\' R\' U\' R\' U R U R2) với cái phải đặt sẵn trên mặt U.',
      'Ở đoạn cuối (R\' U R U R2), thay vì regrip, dùng trỏ phải Pinch góc UFR sang trái làm U cực gọn.',
      'Giữ cổ tay thật thả lỏng để ngón trỏ bật qua cạnh mà không vướng góc.',
    ],
    commonMistakeVi: 'Gồng cứng ngón trỏ khiến góc trên bị kẹt vào thân ngón tay.',
    proSecretVi: 'Pinch U kết hợp Push U là lý do Yiheng Wang có thể xả các công thức <R, U> ở 15 TPS mà 0 lần regrip!',
  }),
  makeLesson({
    id: 'ft-drag-u',
    tier: 4,
    title: 'Drag U\' & Overwork <R, U> Liên Hoàn',
    subtitle: 'Kéo góc trước bằng trỏ phải/trái trong chuỗi 2-Gen',
    keyMoves: ["U'", 'R', "R'"],
    targetTps: '11–15 TPS',
    drillAlg: "R U R' U R' U' R2 U' R' U R' U R",
    drillId: 'drill-sune',
    summaryVi:
      'Trong những chuỗi 2-Gen dài (như ZBLL 2-Gen hay RU Ua-Perm), kỹ thuật Drag U\' (kéo bề mặt sticker UFR/UFL bằng phần thịt đầu ngón trỏ) giúp bạn không bị hết góc mở cổ tay.',
    stepsVi: [
      'Dùng phần vân đầu ngón trỏ chạm mặt trên góc UFR rồi quẹt sang phải (Drag U\') thay vì phải đưa ngón ra sau.',
      'Luyện chuyển mượt giữa Flick truyền thống, Push và Drag trên cùng 1 công thức 2-Gen.',
      'Cố giữ âm thanh xoay đều như tiếng máy khâu, không có khoảng lặng giữa các cụm 4 nước.',
    ],
    commonMistakeVi: 'Quẹt quá mạnh khiến mặt U bị xoay lố (overshoot) gây kẹt nước R kế tiếp.',
    proSecretVi: 'Cube có nam châm cạnh/góc rõ ràng (như GAN / MoYu RS3M / Tornado) giúp Drag U\' bắt điểm cực chuẩn!',
  }),
  makeLesson({
    id: 'ft-e-u-slice',
    tier: 4,
    title: 'Wide u / u\' & E-Slice (Pseudoslotting & ZBLL)',
    subtitle: 'Kỹ thuật xoay tầng giữa ngang của Tymon & Xuanyi',
    keyMoves: ['u', "u'", 'E', "E'"],
    targetTps: '9–12 TPS',
    drillAlg: "u' R U R' u",
    drillId: 'drill-sexy',
    summaryVi:
      'Xoay đồng thời 2 tầng trên (u / u\') bằng ngón trỏ hoặc dùng lát giữa E cho phép nhét cặp F2L lệch tầng (Pseudoslotting) và xử lý nhiều case ZBLL ngắn hơn 3–4 nước!',
    stepsVi: [
      'u: đặt ngón trỏ PHẢI hơi thấp xuống vắt ngang cả 2 lớp U+E ở góc phải-sau rồi kéo dứt khoát sang trái.',
      'u\': tương tự với ngón trỏ TRÁI ở góc trái-sau kéo sang phải.',
      'Trong Pseudoslotting: xoay lệch đáy D hoặc u để ghép sẵn góc của slot này với cạnh của slot kia rồi trả lại!',
    ],
    commonMistakeVi: 'Lớp giữa E trượt chậm hơn lớp U làm tách đôi 2 tầng khi làm u/u\'.',
    proSecretVi: 'Xem ngay bài tái hiện 3.85s của Tymon trong tab Sao & Tricks để thấy ứng dụng thực chiến của E\'/u trong XX-Cross!',
  }),
  makeLesson({
    id: 'ft-rolling',
    tier: 4,
    title: 'Rolling TPS (Lăn nhịp không khoảng nghỉ)',
    subtitle: 'Biến Sexy Move / Sune / T-Perm từ 7 TPS lên 12+ TPS',
    keyMoves: ['R', 'U', "R'", "U'"],
    targetTps: '12–16 TPS',
    drillAlg: "R U R' U' R' F R2 U' R' U' R U R' F'",
    drillId: 'drill-tperm',
    summaryVi:
      'Rolling TPS là nghệ thuật bắt đầu di chuyển ngón tay của nước N+1 ngay khi nước N mới đi được 70% hành trình (tận dụng tính năng Corner-Cutting của speedcube hiện đại).',
    stepsVi: [
      'Tập trên Metronome bắt đầu từ 5 TPS — đảm bảo 100% đều nhịp, KHÔNG bị khựng giữa cụm.',
      'Tăng dần +1 TPS mỗi khi đạt 3 lần liên tiếp không lockup (6 → 7 → 8 → 10 → 12 TPS).',
      'Khi xả T-Perm / Jb-Perm, nối liền R\' U\' R U thành 1 làn sóng cổ tay thay vì 4 nước rời.',
    ],
    commonMistakeVi: 'Cố vặn thật nhanh nhưng tay gồng cứng dẫn đến lockup liên tục — chậm mà mượt luôn nhanh hơn nhanh mà vấp!',
    proSecretVi: '80% tốc độ của Sub-7 đến từ việc "không pause" và "không lockup", chứ không phải dùng lực tay mạnh hơn.',
  }),
  makeLesson({
    id: 'ft-zero-regrip-ll',
    tier: 4,
    title: 'Chuỗi 0-Regrip Toàn Tầng Cuối (Pre-Grip Mastery)',
    subtitle: 'Đọc trước hướng tay ngay khi kết thúc F2L-4',
    keyMoves: ['R', 'U', "R'", "F'"],
    targetTps: '11–14 TPS',
    drillAlg: "R U R' F' R U R' U' R' F R2 U' R' U'",
    drillId: 'drill-jbperm',
    summaryVi:
      'Pro không bao giờ hoàn thành OLL rồi mới nghĩ cách đặt tay cho PLL — họ điều chỉnh vị trí ngón cái ngay ở 2 nước cuối OLL để vào thẳng nước đầu PLL với 0 regrip!',
    stepsVi: [
      'Trước khi xả bất kỳ công thức nào, dùng tab "Phân tích Công thức" kiểm tra xem có điểm regrip vàng nào không.',
      'Tập pre-grip (đặt sẵn cái trên U hoặc dưới D) nếu công thức mở đầu bằng R2 hoặc chuỗi R\'.',
      'Thực hiện AUF trước (U / U\' / U2) bằng ngón trỏ của tay RẢNH để tay chính giữ nguyên tư thế vào công thức.',
    ],
    commonMistakeVi: 'Làm AUF bằng chính tay sắp phải xoay R/R2 làm lệch grip ngay trước nước đầu tiên.',
    proSecretVi: 'Thử dán 5 công thức OLL/PLL bạn hay bị vấp nhất vào máy Phân tích bên cạnh để tìm đúng chỗ bị regrip và sửa dứt điểm!',
  }),
];

// ============================================================================
// 14 VERIFIED SELF-RESETTING TPS DRILLS (Cube returns to solved after `reps`!)
// ============================================================================
export interface FingertrickDrill {
  id: string;
  name: string;
  tier: FingertrickTier;
  focusTag: string;
  unitAlg: string;
  reps: number;
  fullAlg: string;
  totalMoves: number;
  targetTpsGood: number;
  targetTpsPro: number;
  targetTpsAsian: number;
  tipVi: string;
}

function makeDrill(
  data: Omit<FingertrickDrill, 'fullAlg' | 'totalMoves'>
): FingertrickDrill {
  const fullAlg = Array.from({ length: data.reps }, () => data.unitAlg).join(' ');
  const totalMoves = countMoves(fullAlg).stm;
  return {
    ...data,
    fullAlg,
    totalMoves,
  };
}

export const FINGERTRICK_DRILLS: FingertrickDrill[] = [
  makeDrill({
    id: 'drill-sexy',
    name: 'Sexy Move ×6 (Tự hồi)',
    tier: 1,
    focusTag: 'Home Grip · R/U Cơ bản',
    unitAlg: "R U R' U'",
    reps: 6,
    targetTpsGood: 6,
    targetTpsPro: 9.5,
    targetTpsAsian: 13,
    tipVi: 'Giữ ngón cái trái cố định mặt F, búng U bằng trỏ phải và U\' bằng trỏ trái liên hoàn!',
  }),
  makeDrill({
    id: 'drill-left-sexy',
    name: 'Left Sexy ×6 (Luyện tay trái)',
    tier: 1,
    focusTag: 'Tay trái · L/U\' Đối xứng',
    unitAlg: "L' U' L U",
    reps: 6,
    targetTpsGood: 5.5,
    targetTpsPro: 8.5,
    targetTpsAsian: 11.5,
    tipVi: 'Giữ tay phải làm trụ chắc, rèn phản xạ tay trái mượt ngang tay phải.',
  }),
  makeDrill({
    id: 'drill-u2',
    name: 'Double-Flick U2 (R2 U2 ×6)',
    tier: 1,
    focusTag: 'Double-Flick Trỏ + Giữa',
    unitAlg: 'R2 U2',
    reps: 6,
    targetTpsGood: 5.5,
    targetTpsPro: 8,
    targetTpsAsian: 11,
    tipVi: 'Đánh R2 không đổi chiều + búng kép Trỏ → Giữa tay trái cho U2!',
  }),
  makeDrill({
    id: 'drill-fsexy',
    name: 'F (Sexy) F\' ×6 (Cái phải F\')',
    tier: 1,
    focusTag: 'Trỏ phải F · Ngón cái F\'',
    unitAlg: "F R U R' U' F'",
    reps: 6,
    targetTpsGood: 5.5,
    targetTpsPro: 8.5,
    targetTpsAsian: 11.5,
    tipVi: 'Mở F bằng trỏ phải, chốt F\' bằng ngón cái phải đẩy ngược — 0 lần rời Home Grip!',
  }),
  makeDrill({
    id: 'drill-rud',
    name: 'RUD Commutator ×3 (Áp út D/D\')',
    tier: 1,
    focusTag: 'Ngón Áp út trái D / D\'',
    unitAlg: "R' D' R U R' D R U'",
    reps: 3,
    targetTpsGood: 5,
    targetTpsPro: 7.5,
    targetTpsAsian: 10.5,
    tipVi: 'D\' kéo bằng áp út trái, D đẩy bằng áp út trái (hoặc kéo áp út phải) giữ khối thật êm.',
  }),
  makeDrill({
    id: 'drill-sune',
    name: 'Sune + Anti-Sune (Push U)',
    tier: 2,
    focusTag: 'Push U Trỏ trái · U2 kép',
    unitAlg: "R U R' U R U2 R' R U2 R' U' R U' R'",
    reps: 1,
    targetTpsGood: 6,
    targetTpsPro: 9,
    targetTpsAsian: 12.5,
    tipVi: 'Chú ý nước U thứ 2 dùng Trỏ trái Push U để tay phải không phải regrip!',
  }),
  makeDrill({
    id: 'drill-d2',
    name: 'Double-Flick D2 (R2 D2 ×6)',
    tier: 2,
    focusTag: 'Double-Flick Áp út + Út',
    unitAlg: 'R2 D2',
    reps: 6,
    targetTpsGood: 5,
    targetTpsPro: 7.5,
    targetTpsAsian: 10,
    tipVi: 'Búng D2 bằng Áp út → Út trái sát nhau, giữ chắc 2 tầng trên không lệch.',
  }),
  makeDrill({
    id: 'drill-m2u2',
    name: 'M2 U2 ×4 (M-Slice Siêu Tốc)',
    tier: 2,
    focusTag: 'M2 Áp út+Giữa · U2 kép',
    unitAlg: 'M2 U2',
    reps: 4,
    targetTpsGood: 6,
    targetTpsPro: 9.5,
    targetTpsAsian: 13,
    tipVi: 'Lặp 4 lần (M2 U2 ×4) về đúng khối giải bằng M2 tay trái + U2 tay phải tách việc hoàn toàn!',
  }),
  makeDrill({
    id: 'drill-widef',
    name: 'Wide f Back-Slot (f R f\' f R\' f\') ×2',
    tier: 2,
    focusTag: 'Wide f Trỏ phải · f\' Cái phải',
    unitAlg: "f R f' f R' f'",
    reps: 2,
    targetTpsGood: 5,
    targetTpsPro: 7.5,
    targetTpsAsian: 10.5,
    tipVi: 'Tập cảm giác đẩy 2 lớp F+S cùng lúc không tách lớp.',
  }),
  makeDrill({
    id: 'drill-sledge',
    name: 'Sledgehammer ×6 (0 Regrip)',
    tier: 3,
    focusTag: 'R\' F R F\' · Edge Control',
    unitAlg: "R' F R F'",
    reps: 6,
    targetTpsGood: 6,
    targetTpsPro: 9,
    targetTpsAsian: 12.5,
    tipVi: 'Nhấn F ngay khi vừa kéo R\' xong (trỏ phải đang nằm sẵn trên UFR), đóng F\' bằng cái phải!',
  }),
  makeDrill({
    id: 'drill-rus-ua',
    name: 'RUS Ua-Perm ×3 (S-Slice 7 STM)',
    tier: 3,
    focusTag: 'S-Slice Trỏ Trái/Phải',
    unitAlg: "R2 U' S' U2 S U' R2",
    reps: 3,
    targetTpsGood: 6,
    targetTpsPro: 9,
    targetTpsAsian: 12,
    tipVi: 'Đẩy S\' bằng trỏ trái, U2 double-flick trái, rồi S bằng trỏ phải cực gọn!',
  }),
  makeDrill({
    id: 'drill-backslot',
    name: 'Back-Slot BR ×6 (0-Rotation)',
    tier: 3,
    focusTag: '0-Rotation Slot sau',
    unitAlg: "R' U' R U",
    reps: 6,
    targetTpsGood: 6,
    targetTpsPro: 8.5,
    targetTpsAsian: 11.5,
    tipVi: 'Back Sexy (R\' U\' R U) ×6 rèn cổ tay nhét slot sau phải BR cực mượt 0-rotation!',
  }),
  makeDrill({
    id: 'drill-tperm',
    name: 'T-Perm ×2 (Rolling PLL)',
    tier: 4,
    focusTag: 'Rolling TPS · Cái phải F\'',
    unitAlg: "R U R' U' R' F R2 U' R' U' R U R' F'",
    reps: 2,
    targetTpsGood: 7,
    targetTpsPro: 10.5,
    targetTpsAsian: 14,
    tipVi: 'Chuẩn mực đo TPS tay thực chiến của speedcuber — nối mượt Sexy → R\' F R2 → kết bằng cái phải F\'!',
  }),
  makeDrill({
    id: 'drill-jbperm',
    name: 'Jb-Perm ×2 (Tốc độ tối đa)',
    tier: 4,
    focusTag: '0-Regrip · Max TPS',
    unitAlg: "R U R' F' R U R' U' R' F R2 U' R' U'",
    reps: 2,
    targetTpsGood: 7.5,
    targetTpsPro: 11,
    targetTpsAsian: 14.5,
    tipVi: 'Công thức PLL đạt đỉnh TPS cao nhất (Pro có thể xả 15–17 TPS)!',
  }),
  makeDrill({
    id: 'drill-rud-v',
    name: 'RUD V-Perm ×2 (Xoay kép U D\')',
    tier: 4,
    focusTag: '⚡ Simultaneous U D\'',
    unitAlg: "R' U R' U' R D' R' D R' U D' R2 U' R2 D R2",
    reps: 2,
    targetTpsGood: 6,
    targetTpsPro: 9,
    targetTpsAsian: 12.5,
    tipVi: 'Tập trung tuyệt đối vào cặp U D\' đánh đồng thời bằng Trỏ phải + Áp út trái!',
  }),
  makeDrill({
    id: 'drill-yiheng-ub',
    name: 'Yiheng RU Ub-Perm ×3 (Pinch U)',
    tier: 4,
    focusTag: '2-Gen <R, U> · Pinch U',
    unitAlg: "R' U R' U' R' U' R' U R U R2",
    reps: 3,
    targetTpsGood: 7,
    targetTpsPro: 10.5,
    targetTpsAsian: 14,
    tipVi: 'Bắt đầu đặt sẵn cái phải trên mặt U → xả nguyên chuỗi 2-Gen 0 regrip đúng chất Yiheng Wang!',
  }),
];

/**
 * Plays a crisp WebAudio metronome click (accented pitch on downbeat!).
 */
export function playMetronomeClick(accent = false): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = accent ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(accent ? 1320 : 880, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(accent ? 0.16 : 0.09, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
    window.setTimeout(() => ctx.close().catch(() => {}), 150);
  } catch {
    // optional audio
  }
}
