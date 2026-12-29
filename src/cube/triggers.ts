import { parseAlg } from './cubeState';

export type TriggerKind =
  | 'sexy'
  | 'sledge'
  | 'sune'
  | 'insert'
  | 'wide'
  | 'slice'
  | 'rotation'
  | 'plain';

export interface TriggerChunk {
  text: string;
  label?: string;
  tip?: string;
  kind: TriggerKind;
  moveCount: number;
}

interface TriggerPattern {
  seq: string[];
  label: string;
  tip: string;
  kind: TriggerKind;
}

const TRIGGER_PATTERNS: TriggerPattern[] = [
  // 7-move triggers
  {
    seq: ['R', 'U', "R'", 'U', 'R', 'U2', "R'"],
    label: 'Sune',
    tip: 'Trigger Sune kinh điển (ngón trỏ phải kéo U, double-flick U2)',
    kind: 'sune',
  },
  {
    seq: ['R', 'U2', "R'", "U'", 'R', "U'", "R'"],
    label: 'Anti-Sune',
    tip: 'Anti-Sune thuận tay phải, cực nhanh không cần đổi grip',
    kind: 'sune',
  },
  {
    seq: ["R'", "U'", 'R', "U'", "R'", 'U2', 'R'],
    label: 'Back Sune',
    tip: 'Sune ngược (bắt đầu từ R\')',
    kind: 'sune',
  },
  {
    seq: ["L'", "U'", 'L', "U'", "L'", 'U2', 'L'],
    label: 'Left Sune',
    tip: 'Sune tay trái',
    kind: 'sune',
  },
  // 6-move triggers
  {
    seq: ['F', 'R', 'U', "R'", "U'", "F'"],
    label: 'F (Sexy) F\'',
    tip: 'Khối F-Sexy-F\' cơ bản (lật 2 cạnh kề)',
    kind: 'wide',
  },
  {
    seq: ['f', 'R', 'U', "R'", "U'", "f'"],
    label: 'f (Sexy) f\'',
    tip: 'Wide F-Sexy — dùng ngón trỏ phải đẩy f không cần xoay cube',
    kind: 'wide',
  },
  // 4-move core triggers
  {
    seq: ['R', 'U', "R'", "U'"],
    label: 'Sexy Move',
    tip: 'Trigger quan trọng nhất CFOP — giữ ngón cái phải ở mặt F',
    kind: 'sexy',
  },
  {
    seq: ['U', 'R', "U'", "R'"],
    label: 'Inv. Sexy',
    tip: 'Sexy ngược — thường dùng để nhét cặp F2L cơ bản',
    kind: 'sexy',
  },
  {
    seq: ["L'", "U'", 'L', 'U'],
    label: 'Left Sexy',
    tip: 'Sexy tay trái — cực hữu ích để tránh xoay cube y',
    kind: 'sexy',
  },
  {
    seq: ["U'", "L'", 'U', 'L'],
    label: 'Left Inv. Sexy',
    tip: 'Sexy ngược tay trái — nhét cặp vào slot FL',
    kind: 'sexy',
  },
  {
    seq: ["R'", 'F', 'R', "F'"],
    label: 'Sledgehammer',
    tip: 'Búa tạ — nhét F2L đồng thời lật 2 cạnh vàng (Edge Control / ZBLS)!',
    kind: 'sledge',
  },
  {
    seq: ['F', "R'", "F'", 'R'],
    label: 'Hedgeslammer',
    tip: 'Hedge (ngược Sledge) — giữ cạnh vàng hoặc ép EO cực gọn',
    kind: 'sledge',
  },
  {
    seq: ['L', "F'", "L'", 'F'],
    label: 'Left Sledge',
    tip: 'Sledge tay trái cho slot FL',
    kind: 'sledge',
  },
  {
    seq: ['r', 'U', "R'", "U'"],
    label: 'Fat Sexy',
    tip: 'Sexy 2 lớp (r) — xoay 2 lớp phải nhẹ nhàng',
    kind: 'wide',
  },
  {
    seq: ["r'", 'F', 'R', "F'"],
    label: 'Fat Sledge',
    tip: 'Kết thúc của OLL 24/33 hoặc T-Perm/J-Perm',
    kind: 'wide',
  },
  {
    seq: ["R'", "U'", 'R', 'U'],
    label: 'Back Sexy',
    tip: 'Sexy cho slot sau phải (BR)',
    kind: 'sexy',
  },
  {
    seq: ['R', "U'", "R'", 'U'],
    label: 'Split Trigger',
    tip: 'Tách cặp góc-cạnh gọn gàng',
    kind: 'insert',
  },
  // 3-move triggers
  {
    seq: ['R', 'U', "R'"],
    label: 'R U R\'',
    tip: 'Nhét/rút slot FR thuận tay phải',
    kind: 'insert',
  },
  {
    seq: ['R', "U'", "R'"],
    label: 'R U\' R\'',
    tip: 'Nhét cặp F2L vào FR',
    kind: 'insert',
  },
  {
    seq: ['R', 'U2', "R'"],
    label: 'R U2 R\'',
    tip: 'Double-flick U2 bằng tay trái hoặc phải',
    kind: 'insert',
  },
  {
    seq: ["R'", "U'", 'R'],
    label: 'R\' U\' R',
    tip: 'Nhét Back-Right (BR) không cần xoay cube!',
    kind: 'insert',
  },
  {
    seq: ["R'", 'U', 'R'],
    label: 'R\' U R',
    tip: 'Nhét/rút slot sau phải (BR)',
    kind: 'insert',
  },
  {
    seq: ["L'", 'U', 'L'],
    label: 'L\' U L',
    tip: 'Nhét slot trước trái (FL) không xoay cube',
    kind: 'insert',
  },
  {
    seq: ["L'", "U'", 'L'],
    label: 'L\' U\' L',
    tip: 'Rút/nhét slot trước trái (FL)',
    kind: 'insert',
  },
  {
    seq: ['L', "U'", "L'"],
    label: 'L U\' L\'',
    tip: 'Nhét slot sau trái (BL) không xoay cube!',
    kind: 'insert',
  },
  {
    seq: ['L', 'U', "L'"],
    label: 'L U L\'',
    tip: 'Rút/nhét slot sau trái (BL)',
    kind: 'insert',
  },
  {
    seq: ['r', 'U', "r'"],
    label: 'r U r\'',
    tip: 'Wide insert',
    kind: 'wide',
  },
  {
    seq: ['r', "U'", "r'"],
    label: 'r U\' r\'',
    tip: 'Wide insert ngược',
    kind: 'wide',
  },
  {
    seq: ["M'", 'U', 'M'],
    label: 'M\' U M',
    tip: 'M-slice bằng ngón áp út (ring finger)',
    kind: 'slice',
  },
  {
    seq: ["M'", "U'", 'M'],
    label: 'M\' U\' M',
    tip: 'M-slice ngược bằng ngón áp út',
    kind: 'slice',
  },
  {
    seq: ["M'", 'U2', 'M'],
    label: 'M\' U2 M',
    tip: 'M-slice double flick',
    kind: 'slice',
  },
  {
    seq: ['f', 'R', "f'"],
    label: 'f R f\' (Tymon)',
    tip: 'Trick wide f nhét slot sau phải (BR) 0 rotation — đặc sản Tymon & Yiheng!',
    kind: 'wide',
  },
  {
    seq: ['f', "R'", "f'"],
    label: 'f R\' f\' (Tymon)',
    tip: 'Nhét cạnh vào BR không cần xoay cube!',
    kind: 'wide',
  },
  {
    seq: ["S'", 'U2', 'S'],
    label: 'S-Slice RUS',
    tip: 'Búng S\' bằng trỏ trái → U2 double-flick → đẩy S bằng trỏ phải (RUS U-Perm)',
    kind: 'slice',
  },
  {
    seq: ['r', 'U', "R'", "U'", 'M'],
    label: 'Wide-r + M',
    tip: 'Nhét F2L 2 không xoay cube đồng thời lật cạnh vàng (ZBLS trick)',
    kind: 'wide',
  },
  {
    seq: ['D', "U'"],
    label: 'D+U\' Kép',
    tip: 'Thực hiện ĐỒNG THỜI áp út trái đẩy D + trỏ trái kéo U\' (RUD G-Perm)',
    kind: 'sledge',
  },
  {
    seq: ["U'", 'D'],
    label: 'U\'+D Kép',
    tip: 'Thực hiện ĐỒNG THỜI trỏ trái kéo U\' + áp út trái đẩy D (RUD G-Perm)',
    kind: 'sledge',
  },
  {
    seq: ['U', "D'"],
    label: 'U+D\' Kép',
    tip: 'Thực hiện ĐỒNG THỜI trỏ phải kéo U + áp út trái kéo D\' (RUD V/G-Perm)',
    kind: 'sledge',
  },
  {
    seq: ["D'", 'U'],
    label: 'D\'+U Kép',
    tip: 'Thực hiện ĐỒNG THỜI áp út trái kéo D\' + trỏ phải kéo U (RUD G-Perm)',
    kind: 'sledge',
  },
];

export function analyzeTriggers(alg: string): TriggerChunk[] {
  const tokens = parseAlg(alg).map((m) => m.raw);
  const chunks: TriggerChunk[] = [];
  let i = 0;

  while (i < tokens.length) {
    // Rotations stand out clearly
    if (/^[xyz]/.test(tokens[i])) {
      chunks.push({
        text: tokens[i],
        label: 'Xoay cube',
        tip: 'Cube rotation — đổi góc cầm',
        kind: 'rotation',
        moveCount: 1,
      });
      i++;
      continue;
    }

    let matched = false;
    for (const pat of TRIGGER_PATTERNS) {
      if (i + pat.seq.length <= tokens.length) {
        let ok = true;
        for (let k = 0; k < pat.seq.length; k++) {
          if (tokens[i + k] !== pat.seq[k]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          chunks.push({
            text: pat.seq.join(' '),
            label: pat.label,
            tip: pat.tip,
            kind: pat.kind,
            moveCount: pat.seq.length,
          });
          i += pat.seq.length;
          matched = true;
          break;
        }
      }
    }

    if (!matched) {
      const tok = tokens[i];
      const isSlice = /^[MES]/.test(tok);
      const isWide = /^[urfdlb]/.test(tok);
      chunks.push({
        text: tok,
        kind: isSlice ? 'slice' : isWide ? 'wide' : 'plain',
        moveCount: 1,
      });
      i++;
    }
  }

  return chunks;
}

export function getFingertrickSummary(alg: string): string[] {
  const chunks = analyzeTriggers(alg);
  const notes: string[] = [];
  const hasRot = chunks.some((c) => c.kind === 'rotation');
  const hasSledge = chunks.some((c) => c.kind === 'sledge');
  const hasSexy = chunks.some((c) => c.kind === 'sexy');
  const hasSlice = chunks.some((c) => c.kind === 'slice');
  const hasWide = chunks.some((c) => c.kind === 'wide');
  const moves = parseAlg(alg);
  const usesOnlyRU = moves.every((m) => m.base === 'R' || m.base === 'U');
  const usesOnlyRUL = moves.every((m) => m.base === 'R' || m.base === 'U' || m.base === 'L');
  const usesOnlyMU = moves.every((m) => m.base === 'M' || m.base === 'U');

  if (usesOnlyRU && moves.length >= 4) notes.push('2-Gen <R, U> siêu mượt — không cần đổi grip!');
  else if (usesOnlyMU && moves.length >= 4) notes.push('2-Gen <M, U> — dùng ngón áp út đẩy M\'/M2');
  else if (usesOnlyRUL && moves.length >= 5) notes.push('3-Gen <R, U, L> — giữ mặt F cố định, lookahead tốt');

  if (!hasRot) notes.push('0 Rotation (không xoay cube)');
  else notes.push('Có cube rotation — chú ý căn lại tay cầm');

  if (hasSexy) notes.push('Chứa Sexy Move — dễ đạt TPS cao');
  if (hasSledge) notes.push('Chứa Sledge/Hedge — chú ý ngón trỏ đẩy F/F\'');
  if (hasSlice && !usesOnlyMU) notes.push('Có nước M/E/S — tận dụng ngón áp út');
  if (hasWide) notes.push('Có wide move (r/f/u) — giúp né xoay cube');

  return notes.slice(0, 3);
}
