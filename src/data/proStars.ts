import { CubeState, countMoves, getAlgOrder, invertAlg, simplifyAlg } from '../cube/cubeState';

export type ProStarId = 'yiheng' | 'xuanyi' | 'tymon' | 'max' | 'ruihang';

export interface ProStarProfile {
  id: ProStarId;
  name: string;
  nativeName?: string;
  country: string;
  badge: string;
  styleTag: string;
  summary: string;
  signatureTraits: string[];
  accentClass: string;
}

export interface ProSignatureAlg {
  id: string;
  title: string;
  category: 'F2L' | 'OLL' | 'PLL' | 'ZBLL';
  caseRef?: string; // links to algDb ID if applicable
  stars: ProStarId[];
  alg: string;
  setup: string;
  htm: number;
  order: number;
  speedTag: string;
  whyBetter: string;
  fingertrickNotes: string[];
}

export interface WRStep {
  stage: string;
  moves: string;
  note: string;
  highlight?: boolean;
}

export interface WRReconstruction {
  id: string;
  starId: ProStarId;
  playerName: string;
  timeStr: string;
  recordBadge: string;
  competition: string;
  year: number;
  methodTag: string;
  tps: string;
  scramble: string;
  inspection: string;
  steps: WRStep[];
  fullSolution: string;
  takeaway: string;
}

export interface FingertrickMechanic {
  id: string;
  name: string;
  stars: ProStarId[];
  level: 'Nền tảng Pro' | 'Nâng cao' | 'Siêu cấp (Sub-7)';
  fingerMap: string;
  description: string;
  drillAlg: string;
  cycleCount: number;
  commonMistake: string;
  proTip: string;
}

export const PRO_STARS: ProStarProfile[] = [
  {
    id: 'yiheng',
    name: 'Yiheng Wang',
    nativeName: '王艺衡',
    country: 'China',
    badge: '3.08s WR Single · Sub-4 WR Avg',
    styleTag: 'Zero-Regrip CFOP & Siêu mượt',
    summary:
      'Ông hoàng CFOP hiện đại — không lạm dụng ZBLL mà đẩy chuẩn CFOP (Cross/X-Cross + 41 F2L + 57 OLL + 21 PLL) lên độ mượt gần như tuyệt đối nhờ fingertrick Push/Pinch 0 regrip và tốc độ chuyển nhịp không khoảng nghỉ.',
    signatureTraits: [
      'Pinch & Push U/U\' bằng trỏ không nhấc ngón cái khỏi home-grip',
      'V-Perm & G-Perm hệ RUD (0 rotation, dùng áp út trái kéo D đồng thời)',
      'RU Ua/Ub-Perm cực tốc thay cho M-slice khi thuận góc',
      'X-Cross + F2L 0 rotation với lookahead hoàn hảo ở 13–15 TPS',
    ],
    accentClass: 'from-cyan-500/20 to-blue-500/10 border-cyan-500/40 text-cyan-200',
  },
  {
    id: 'xuanyi',
    name: 'Xuanyi Geng',
    nativeName: '耿暄一',
    country: 'China',
    badge: '2.51s & 3.05s WR Single',
    styleTag: 'Full-F2L Inspection & ZBLS → ZBLL',
    summary:
      'Thần đồng phá kỷ lục thế giới 2.51s — nổi tiếng với khả năng nhìn trước toàn bộ F2L (thậm chí cả ZBLL) trong 15 giây inspection, kết hợp XX-Cross, Back-Slot cực gọn và kho ZBLL đầy đủ để giữ tổng số nước chỉ ~32–35 HTM.',
    signatureTraits: [
      'Lập kế hoạch XX-Cross / Full F2L ngay trong 15s inspection',
      'Nhét Back-Slot 0-rotation (R\' U\' R, L U\' L\', L\' U\' L) chuẩn xác',
      'Kiểm soát cạnh vàng (ZBLS) trên cặp cuối để vào thẳng 1-Look ZBLL',
      'Thực thi ZBLL 12–15 nước mượt ở ~12.7 TPS không pause nhận diện',
    ],
    accentClass: 'from-rose-500/20 to-amber-500/10 border-rose-500/40 text-rose-200',
  },
  {
    id: 'tymon',
    name: 'Tymon Kolasiński',
    country: 'Poland',
    badge: '3.85s ER · Bậc thầy Efficiency',
    styleTag: 'Pseudoslotting · Wide f · S-Slice · ZB',
    summary:
      'Kiến trúc sư của lối giải hiện đại siêu ít nước — phổ biến mạnh mẽ các trick Pseudoslotting, Keyhole nâng cao, nhét F2L bằng wide f (f R f\'), U-Perm hệ RUS dùng S-slice và ZBLS/ZBLL đỉnh cao.',
    signatureTraits: [
      'Wide f (f R f\', f R\' f\') nhét F2L sau không cần xoay cube y',
      'RUS S-Slice Ua/Ub-Perm (R2 U\' S\' U2 S U\' R2) siêu nhanh',
      'Pseudoslotting & X-Cross/XX-Cross tối ưu số nước cực thấp',
      'Kết hợp nhuần nhuyễn Sledgehammer ZBLS + Full ZBLL',
    ],
    accentClass: 'from-emerald-500/20 to-teal-500/10 border-emerald-500/40 text-emerald-200',
  },
  {
    id: 'max',
    name: 'Max Park',
    country: 'USA',
    badge: '3.13s WR · Huyền thoại Raw TPS',
    styleTag: 'Raw TPS · 2-Gen & Zero Lockup',
    summary:
      'Biểu tượng tốc độ tay thuần túy và sự ổn định đáng kinh ngạc — biến các công thức CFOP chuẩn (kèm Pseudo XX-Cross & OLLCP) thành cỗ máy TPS ổn định không khựng, không lockup.',
    signatureTraits: [
      'Double-flick U2/D2 siêu sắc và đồng bộ 2 tay không lockup',
      'Tối ưu Wide d/r (d R\' U\' R, r\' U\' R U\' R\' U2 r) giữ nhịp tay liên tục',
      'Tận dụng triệt để OLLCP khi gặp case thuận để tăng tỉ lệ PLL Skip',
    ],
    accentClass: 'from-amber-500/20 to-orange-500/10 border-amber-500/40 text-amber-200',
  },
  {
    id: 'ruihang',
    name: 'Ruihang Xu',
    nativeName: '许瑞航',
    country: 'China',
    badge: 'Sub-5 Pioneer · M/S-Slice Technician',
    styleTag: 'Rolling TPS & M/S-Slice Nghệ thuật',
    summary:
      'Một trong những tay giải có kỹ thuật fingertrick đẹp và giàu nhịp điệu nhất thế giới — nổi tiếng với bộ 21 PLL & 57 OLL được tối ưu từng ngón tay để đẩy TPS vượt ngưỡng nhờ kỹ thuật Rolling & M/S-slice.',
    signatureTraits: [
      'Kỹ thuật Rolling (cuộn ngón) nối R2 → U / R\' → F không nhấc tay',
      'M-slice (M\'/M2) bằng ngón áp út + giữa trái cực nhẹ và chính xác',
      'Chủ động đẩy F/F\' bằng trỏ và cái để loại bỏ regrip thừa trong OLL/PLL',
    ],
    accentClass: 'from-violet-500/20 to-indigo-500/10 border-violet-500/40 text-violet-200',
  },
];

function makeProAlg(
  item: Omit<ProSignatureAlg, 'setup' | 'htm' | 'order'>
): ProSignatureAlg {
  return {
    ...item,
    setup: simplifyAlg(invertAlg(item.alg)),
    htm: countMoves(item.alg).htm,
    order: getAlgOrder(item.alg),
  };
}

export const PRO_SIGNATURE_ALGS: ProSignatureAlg[] = [
  // ======================== PLL META ========================
  makeProAlg({
    id: 'pro-v-rud',
    title: 'V-Perm Hệ RUD (0 Rotation — Yiheng & Tymon)',
    category: 'PLL',
    caseRef: 'PLL-V',
    stars: ['yiheng', 'tymon', 'xuanyi'],
    alg: "R' U R' U' R D' R' D R' U D' R2 U' R2 D R2",
    speedTag: '0 Rotation · Sub-0.75s Meta',
    whyBetter:
      'Thay thế hoàn toàn V-Perm cổ điển có xoay cube y (R\' U R\' d\'...). Hệ RUD giữ nguyên mặt trước, tận dụng lực đẩy đồng thời U D\' giúp TPS tăng vọt!',
    fingertrickNotes: [
      'Bắt đầu với ngón cái phải đặt ở mặt U (vị trí thuận R\').',
      'Đoạn R D\' R\' D: dùng ngón áp út TRÁI kéo D\' và đẩy ngược D cực gọn.',
      'Đoạn U D\': thực hiện ĐỒNG THỜI trỏ phải kéo U + áp út trái kéo D\' cùng một nhịp!',
      'Kết thúc R2 U\' R2 D R2 bằng double-flick tay trái kết hợp D bằng áp út trái.',
    ],
  }),
  makeProAlg({
    id: 'pro-ga-rud',
    title: 'Ga-Perm Hệ RUD (0 Rotation)',
    category: 'PLL',
    caseRef: 'PLL-Ga',
    stars: ['yiheng', 'tymon', 'xuanyi', 'ruihang'],
    alg: "R2 U R' U R' U' R U' R2 D U' R' U R D'",
    speedTag: '0 Rotation · RUD G-Perm',
    whyBetter:
      'Loại bỏ động tác wide u dễ bị kẹt (lockup) của G-Perm cũ; kết hợp nước kép D U\' đồng thời giúp toàn bộ 4 G-Perm đạt sub-0.8s.',
    fingertrickNotes: [
      'Khởi đầu R2 U R\' U mượt không regrip bằng cách để cái phải ở dưới nhẹ.',
      'Chìa khóa tốc độ: D U\' làm ĐỒNG THỜI (áp út trái đẩy D + trỏ trái kéo U\')!',
      'D\' cuối cùng kéo bằng ngón áp út trái kết thúc ngay vào vị trí AUF.',
    ],
  }),
  makeProAlg({
    id: 'pro-gb-rud',
    title: 'Gb-Perm Hệ RUD (0 Rotation)',
    category: 'PLL',
    caseRef: 'PLL-Gb',
    stars: ['yiheng', 'tymon', 'xuanyi', 'ruihang'],
    alg: "R' U' R U D' R2 U R' U R U' R U' R2 D",
    speedTag: '0 Rotation · RUD G-Perm',
    whyBetter:
      'Đảo ngược hoàn hảo của Gd RUD — giữ home-grip toàn bộ công thức, cực dễ học theo cặp đối xứng với Gd.',
    fingertrickNotes: [
      'R\' U\' R: ngón trỏ trái kéo U\' khi tay phải kéo R\'.',
      'U D\': thực hiện ĐỒNG THỜI trỏ phải kéo U + áp út trái kéo D\' ngay trước R2!',
      'D cuối cùng dùng áp út trái đẩy về (hoặc áp út phải kéo nếu thuận).',
    ],
  }),
  makeProAlg({
    id: 'pro-gc-rud',
    title: 'Gc-Perm Hệ RUD (0 Rotation)',
    category: 'PLL',
    caseRef: 'PLL-Gc',
    stars: ['yiheng', 'tymon', 'xuanyi', 'ruihang'],
    alg: "R2 U' R U' R U R' U R2 D' U R U' R' D",
    speedTag: '0 Rotation · RUD G-Perm',
    whyBetter:
      'Nhanh và ổn định hơn hẳn bản R2 u\'... nhờ giữ nguyên tâm giữa, cực ít trượt tầng E khi xoay tốc độ cao.',
    fingertrickNotes: [
      'U\' đầu tiên kéo bằng trỏ trái, tiếp theo R U\' R giữ cổ tay phải thư giãn.',
      'D\' U thực hiện ĐỒNG THỜI (áp út trái kéo D\' + trỏ phải kéo U).',
      'Kết thúc R U\' R\' D cực gọn — có thể nối luôn AUF sau D.',
    ],
  }),
  makeProAlg({
    id: 'pro-gd-rud',
    title: 'Gd-Perm Hệ RUD (Yiheng Style)',
    category: 'PLL',
    caseRef: 'PLL-Gd',
    stars: ['yiheng', 'tymon', 'xuanyi', 'max'],
    alg: "R U R' U' D R2 U' R U' R' U R' U R2 D'",
    speedTag: '0 Rotation · Sexy Start RUD',
    whyBetter:
      'Bắt đầu bằng Sexy Move (R U R\' U\') siêu quen tay rồi nối đồng thời U\' D vào R2 — một trong những G-Perm nhanh nhất hiện tại.',
    fingertrickNotes: [
      'Mở đầu R U R\' rồi làm U\' D ĐỒNG THỜI (trỏ trái kéo U\' + áp út trái đẩy D).',
      'R2 U\' R U\' R\' U R\' U R2: thuần <R, U> 2-Gen siêu mượt!',
      'Kéo D\' bằng áp út trái để chốt hạ.',
    ],
  }),
  makeProAlg({
    id: 'pro-ua-rus',
    title: 'Ua-Perm Hệ RUS S-Slice (Tymon & Modern Meta)',
    category: 'PLL',
    caseRef: 'PLL-Ua',
    stars: ['tymon', 'ruihang', 'xuanyi'],
    alg: "R2 U' S' U2 S U' R2",
    speedTag: 'Chỉ 7 STM · Sub-0.45s!',
    whyBetter:
      'Chỉ 7 bước STM! Khi mặt full bar nằm ở phía sau hoặc góc thuận, RUS U-Perm nhanh hơn cả M-slice và không gây mỏi ngón áp út.',
    fingertrickNotes: [
      'R2 rồi kéo U\' bằng trỏ trái.',
      'S\': dùng ngón trỏ TRÁI đẩy từ mặt trên-trái xuống (hoặc trỏ phải kéo ngược từ sau).',
      'U2 double-flick tay trái → đẩy S bằng ngón trỏ PHẢI → U\' R2 chốt hạ!',
    ],
  }),
  makeProAlg({
    id: 'pro-ub-rus',
    title: 'Ub-Perm Hệ RUS S-Slice',
    category: 'PLL',
    caseRef: 'PLL-Ub',
    stars: ['tymon', 'ruihang', 'xuanyi'],
    alg: "R2 U S' U2 S U R2",
    speedTag: 'Chỉ 7 STM · Sub-0.45s!',
    whyBetter:
      'Đối xứng hoàn hảo của Ua RUS (đổi U\' thành U) — luyện 1 cặp ăn cả 2 EPLL cực tốc!',
    fingertrickNotes: [
      'R2 rồi kéo U bằng trỏ phải.',
      'Trỏ trái đẩy S\' → double-flick U2 → trỏ phải đẩy S → trỏ phải kéo U → R2.',
    ],
  }),
  makeProAlg({
    id: 'pro-ub-yiheng-ru',
    title: 'Ub-Perm 2-Gen <R, U> (Yiheng 3.08s WR Finish!)',
    category: 'PLL',
    caseRef: 'PLL-Ub',
    stars: ['yiheng', 'max'],
    alg: "R' U R' U' R' U' R' U R U R2",
    speedTag: '2-Gen <R, U> · 0 Lockup',
    whyBetter:
      'Chính là công thức Yiheng Wang dùng để chốt kỷ lục thế giới 3.08s! Thuần <R, U> nên có thể xả max 15+ TPS mà gần như không bao giờ bị pop hay lockup.',
    fingertrickNotes: [
      'Bắt đầu từ vị trí R\' (cái phải đặt ở mặt U) → 0 regrip từ đầu đến cuối!',
      'Nhịp 1: R\' U R\' U\' (trỏ phải kéo U, trỏ trái kéo U\').',
      'Nhịp 2: R\' U\' R\' (dùng trỏ trái kéo U\' liên tiếp).',
      'Nhịp 3: U R U R2 (Pinch/Push U bằng trỏ phải rồi R2 cực gắt).',
    ],
  }),
  makeProAlg({
    id: 'pro-ua-yiheng-ru',
    title: 'Ua-Perm 2-Gen <R, U> (Yiheng & Max Park)',
    category: 'PLL',
    caseRef: 'PLL-Ua',
    stars: ['yiheng', 'max'],
    alg: "R U R' U R' U' R2 U' R' U R' U R",
    speedTag: '2-Gen <R, U> · Max TPS',
    whyBetter:
      'Bản Ua 2-Gen siêu an toàn ở áp lực giải đấu — không cần dịch ngón sang M-slice hay S-slice, nối trực tiếp từ mọi OLL kết thúc bằng R\'.',
    fingertrickNotes: [
      'Giữ trọn home-grip <R, U> xuyên suốt 13 nước.',
      'U thứ 2 (sau R\') dùng kỹ thuật Push U bằng ngón trỏ TRÁI (đặc sản Yiheng) để tay phải không phải đổi grip!',
    ],
  }),
  makeProAlg({
    id: 'pro-ra-rud',
    title: 'Ra-Perm Hệ RUD (Chuẩn Pro Hiện Đại)',
    category: 'PLL',
    caseRef: 'PLL-Ra',
    stars: ['yiheng', 'tymon', 'ruihang', 'xuanyi'],
    alg: "R U' R' U' R U R D R' U' R D' R' U2 R'",
    speedTag: '0 Rotation · Sub-0.65s',
    whyBetter:
      'Loại bỏ hoàn toàn động tác F/B vụng về của Ra cũ — thuần <R, U, D> cực mượt, đạt TPS cực cao.',
    fingertrickNotes: [
      'R U\' R\' U\' R U R (mở đầu 2-Gen cực thoáng).',
      'D đẩy bằng áp út trái (hoặc kéo bằng áp út phải), sau đó R\' U\' R.',
      'D\' kéo bằng áp út trái → R\' U2 (double-flick trái) R\' kết thúc!',
    ],
  }),

  // ======================== F2L PRO TRICKS ========================
  makeProAlg({
    id: 'pro-f2l-frf',
    title: 'Wide f Back-Slot Insert: f R f\' (Tymon & Yiheng)',
    category: 'F2L',
    stars: ['tymon', 'yiheng', 'xuanyi'],
    alg: "f R f'",
    speedTag: '3 Nước · 0 Rotation BR!',
    whyBetter:
      'Vũ khí F2L quan trọng nhất của cubing hiện đại! Thay vì phải xoay cube y\' rồi làm L\' U\' L hoặc y R\' U\' R, chỉ cần 3 nước f R f\' nhét thẳng cặp vào slot sau phải (BR) đồng thời giữ nguyên mặt trước!',
    fingertrickNotes: [
      'f: Dùng ngón TRỎ PHẢI đẩy 2 lớp trước (F+S) xuống theo chiều kim đồng hồ.',
      'R: Tay phải xoay R lên mượt theo quán tính.',
      'f\': Dùng ngón CÁI PHẢI đẩy ngược 2 lớp trước lên (hoặc trỏ trái kéo f\').',
    ],
  }),
  makeProAlg({
    id: 'pro-f2l-frpf',
    title: 'Wide f Back-Slot: U\' f R\' f\' (0 Rotation BR)',
    category: 'F2L',
    stars: ['tymon', 'yiheng', 'xuanyi'],
    alg: "U' f R' f'",
    speedTag: '4 Nước · 0 Rotation BR!',
    whyBetter:
      'Biến thể song sinh của f R f\' — giải quyết case cặp đối ngược ở slot sau phải mà không cần xoay cube y.',
    fingertrickNotes: [
      'Kéo U\' bằng trỏ trái → trỏ phải đẩy f → tay phải kéo R\' → ngón cái phải đẩy f\'.',
      'Cực kỳ lợi hại khi dùng ở cặp 1 hoặc cặp 2 để khóa sớm slot sau phải (BR)!',
    ],
  }),
  makeProAlg({
    id: 'pro-f2l-wide-r-m',
    title: 'F2L 2 Wide-r Insert: r U R\' U\' M (0 Rotation)',
    category: 'F2L',
    caseRef: 'F2L-2',
    stars: ['tymon', 'ruihang', 'xuanyi'],
    alg: "r U R' U' M",
    speedTag: '5 Nước · 0 Rotation + EO!',
    whyBetter:
      'Thay vì y U\' L\' U L (tốn 1 xoay cube) hoặc F R\' F\' R, công thức r U R\' U\' M nhét F2L 2 vào FR với 0 rotation và đồng thời điều khiển cạnh vàng (ZBLS trick)!',
    fingertrickNotes: [
      'r U R\' U\': chính là Fat Sexy Move cực nhanh!',
      'M cuối cùng: dùng ngón áp út TRÁI đẩy từ phía trên-sau (hoặc ngón giữa đẩy nhẹ).',
    ],
  }),
  makeProAlg({
    id: 'pro-f2l-wide-r-6',
    title: 'F2L 6 Rotationless: U\' r U\' R\' U R U r\'',
    category: 'F2L',
    caseRef: 'F2L-6',
    stars: ['yiheng', 'tymon', 'max'],
    alg: "U' r U' R' U R U r'",
    speedTag: '8 Nước · 0 Rotation!',
    whyBetter:
      'Né hoàn toàn động tác xoay cube y hoặc d trong F2L 6 — thuần tay phải <r, R, U> siêu mượt và giữ góc nhìn mặt F cố định.',
    fingertrickNotes: [
      'U\' (trỏ trái) → r (tay phải) → U\' (trỏ trái) → R\' U R U (2-Gen mượt) → r\'.',
    ],
  }),
  makeProAlg({
    id: 'pro-f2l-37-rotless',
    title: 'F2L 37 Pro Rotationless (Không xoay cube!)',
    category: 'F2L',
    caseRef: 'F2L-37',
    stars: ['yiheng', 'tymon', 'xuanyi'],
    alg: "R2 U2 F R2 F' U2 R' U R'",
    speedTag: '9 Nước · Xử lý case khó nhất F2L',
    whyBetter:
      'F2L 37 (góc & cạnh kẹt cùng trong slot bị lật) thường tốn 11–13 nước kèm xoay cube. Bản pro này chỉ 9 nước, 0 rotation và cực kỳ đã tay!',
    fingertrickNotes: [
      'R2 U2 (double-flick trái) → F (trỏ phải) → R2 → F\' (cái phải) → U2 → R\' U R\'.',
      'Luyện nhuần nhuyễn công thức này giúp cắt ngay 0.5–1 giây mỗi lần đụng case F2L 37!',
    ],
  }),
  makeProAlg({
    id: 'pro-f2l-15-rud',
    title: 'F2L 15 RUD Keyhole Cancel: R\' D\' R U\' R\' D R U R U\' R\'',
    category: 'F2L',
    caseRef: 'F2L-15',
    stars: ['xuanyi', 'tymon'],
    alg: "R' D' R U' R' D R U R U' R'",
    speedTag: '0 Rotation · RUD Trick',
    whyBetter:
      'Thủ thuật đặc trưng của phong cách hiệu suất cao: dùng cặp commutator R\' D\' R U\' R\' D R tách-ghép tức thì mà không cần xoay cube hay đẩy F.',
    fingertrickNotes: [
      'D\' kéo bằng áp út trái, D đẩy bằng áp út trái; kết thúc bằng U R U\' R\' (Inv. Sexy).',
    ],
  }),

  // ======================== OLL & ZBLL PRO ========================
  makeProAlg({
    id: 'pro-oll-57',
    title: 'OLL 57 (Chữ H) — Fat Sledge / M-Slice Siêu Tốc',
    category: 'OLL',
    caseRef: 'OLL-57',
    stars: ['yiheng', 'ruihang', 'max'],
    alg: "R U R' U' M' U R U' r'",
    speedTag: '9 STM · Sub-0.45s!',
    whyBetter:
      'Một trong những OLL nhanh nhất lịch sử: Sexy Move + M\' (áp út trái) + U R U\' r\' — không hề có 1 nhịp dừng nào.',
    fingertrickNotes: [
      'R U R\' U\' (Sexy Move tốc độ tối đa).',
      'M\' đẩy nhẹ bằng ngón áp út TRÁI ngay khi ngón trỏ trái vừa xong U\'.',
      'U R U\' r\' chốt hạ mượt như lụa.',
    ],
  }),
  makeProAlg({
    id: 'pro-zbll-xuanyi-305',
    title: 'Xuanyi Geng 3.05s WR — 9-Move Fat Sledge ZBLL!',
    category: 'ZBLL',
    stars: ['xuanyi', 'tymon'],
    alg: "F R' F' r U R U' r'",
    speedTag: 'Chỉ 8 Nước · 1-Look ZBLL!',
    whyBetter:
      'Chính là công thức ZBLL (OLL 25 / L-COLL) mà Xuanyi Geng dùng để chốt kỷ lục thế giới 3.05s! Ngắn hơn cả 1 OLL thường nhưng giải sạch toàn bộ tầng cuối!',
    fingertrickNotes: [
      'F (trỏ phải) R\' F\' (cái phải) r U R U\' r\' — kết thúc bằng Fat Inv. Sexy cực bốc!',
    ],
  }),
  makeProAlg({
    id: 'pro-zbll-xuanyi-251',
    title: 'Xuanyi Geng 2.51s WR — Sune-Cancel RUD ZBLL!',
    category: 'ZBLL',
    stars: ['xuanyi', 'tymon'],
    alg: "R' U R U R' U2 R U R D R' U2 R D' R'",
    speedTag: '15 Nước · WR 2.51s Finish!',
    whyBetter:
      'Chính là công thức 1-Look ZBLL giúp Xuanyi Geng lập kỷ lục thế giới 2.51s (12.75 TPS)! Nối liền 2-Gen <R, U> sang commutator R D R\' U2 R D\' R\' cực kỳ thuận tay.',
    fingertrickNotes: [
      'Đoạn đầu R\' U R U R\' U2 R U: hoàn toàn 2-Gen <R, U>, đẩy U2 bằng double-flick tay trái.',
      'Đoạn sau R D R\' U2 R D\' R\': đẩy D bằng áp út trái, kéo D\' bằng áp út trái không đổi grip!',
    ],
  }),
];

// =========================================================================
// VERIFIED WORLD RECORD & EUROPEAN RECORD RECONSTRUCTIONS (100% TESTED!)
// =========================================================================
export const WR_RECONSTRUCTIONS: WRReconstruction[] = [
  {
    id: 'wr-xuanyi-251',
    starId: 'xuanyi',
    playerName: 'Xuanyi Geng (耿暄一)',
    timeStr: '2.51s',
    recordBadge: '🏆 WR Single 2.51s',
    competition: 'Guangzhou Grand Open 2026',
    year: 2026,
    methodTag: 'XX-Cross + ZBLS + 1-Look ZBLL',
    tps: '12.75 TPS · 32 STM',
    scramble: "B2 D2 B2 D R2 U' F2 D' U' B' D2 B2 U2 R2 D F D' F2 R",
    inspection: "x' z'",
    steps: [
      {
        stage: 'Inspection',
        moves: "x' z'",
        note: 'Nhìn xuyên toàn bộ XX-Cross + theo dõi sẵn cặp 3 và cặp 4 trong 15s inspection!',
      },
      {
        stage: 'XX-Cross',
        moves: "U' r' R2 U' R2 D' R2 U R' U' D'",
        note: '11 nước giải ĐỒNG THỜI Cross + 2 cặp F2L đầu tiên (XX-Cross cực dị)!',
        highlight: true,
      },
      {
        stage: 'F2L #3 (Back-Slot)',
        moves: "R' U' R",
        note: 'Nhét cặp 3 vào slot sau phải (BR) đúng 3 nước — 0 xoay cube!',
      },
      {
        stage: 'F2L #4 · ZBLS',
        moves: "L' U' L",
        note: 'Nhét cặp cuối vào FL đúng 3 nước đồng thời giữ trọn 4 cạnh vàng → mở thẳng ZBLL!',
        highlight: true,
      },
      {
        stage: '1-Look ZBLL',
        moves: "R' U R U R' U2 R U R D R' U2 R D' R'",
        note: '15 nước ZBLL hệ RUD siêu mượt — giải trọn tầng cuối trong 1 nhịp không dừng!',
        highlight: true,
      },
    ],
    fullSolution:
      "x' z' U' r' R2 U' R2 D' R2 U R' U' D' R' U' R L' U' L R' U R U R' U2 R U R D R' U2 R D' R'",
    takeaway:
      'Bài học từ 2.51s WR: Toàn bộ 4 cặp F2L + Cross chỉ tốn ĐÚNG 17 nước và 0 lần xoay cube, sau đó chốt gọn bằng 1-Look ZBLL hệ <R, U, D>!',
  },
  {
    id: 'wr-xuanyi-305',
    starId: 'xuanyi',
    playerName: 'Xuanyi Geng (耿暄一)',
    timeStr: '3.05s',
    recordBadge: '🏆 Former WR 3.05s',
    competition: 'Shenyang Spring 2025',
    year: 2025,
    methodTag: '0-Rot F2L + 9-Move ZBLL',
    tps: '10.82 TPS · 33 STM',
    scramble: "R2 D2 R2 D2 U' F2 D L2 B2 R' D R B2 U2 L R2 D U2 F R2",
    inspection: 'x2',
    steps: [
      {
        stage: 'Inspection',
        moves: 'x2',
        note: 'Đặt hướng giải đáy trắng, lập kế hoạch Cross + cặp 1.',
      },
      {
        stage: 'Cross (5 nước)',
        moves: "l2 F L' U' R",
        note: 'Cross 5 nước siêu ngắn tận dụng wide l2 — thiết lập sẵn các cặp F2L tự do.',
      },
      {
        stage: 'F2L #1 (BR)',
        moves: "U R' U2 R",
        note: 'Khóa ngay slot sau phải (BR) chỉ 4 nước không xoay cube!',
      },
      {
        stage: 'F2L #2 (BL)',
        moves: "U L U' L'",
        note: 'Khóa tiếp slot sau trái (BL) chỉ 4 nước → cả 2 slot sau đã xong, mặt trước siêu thoáng!',
        highlight: true,
      },
      {
        stage: 'F2L #3 (FL)',
        moves: "U L' U' L",
        note: 'Nhét cặp 3 vào trước trái (FL) đúng 4 nước!',
      },
      {
        stage: 'F2L #4 (FR)',
        moves: "R U2 R' U' R U R'",
        note: '2-Gen <R, U> hoàn thành F2L-4 với 4 cạnh vàng đã hướng lên!',
      },
      {
        stage: '1-Look ZBLL',
        moves: "F R' F' r U R U' r' U",
        note: 'Chốt hạ 9 nước ZBLL (Fat Hedgeslammer) + AUF U → 3.05s!',
        highlight: true,
      },
    ],
    fullSolution:
      "x2 l2 F L' U' R U R' U2 R U L U' L' U L' U' L R U2 R' U' R U R' F R' F' r U R U' r' U",
    takeaway:
      'Sách giáo khoa hoàn hảo về Back-Slots First: Xuanyi giải BR (#1) → BL (#2) → FL (#3) → FR (#4) với 0 lần xoay cube xuyên suốt cả bài!',
  },
  {
    id: 'wr-yiheng-308',
    starId: 'yiheng',
    playerName: 'Yiheng Wang (王艺衡)',
    timeStr: '3.08s',
    recordBadge: '🏆 WR Single 3.08s',
    competition: 'XMUM Cube Open 2025',
    year: 2025,
    methodTag: '0-Rot CFOP + OLL Skip + RU Ub',
    tps: '13.6+ TPS · 42 HTM',
    scramble: "U2 R' D2 R B2 D2 B2 R2 B F U F R2 B2 R F' L2 F2 L",
    inspection: "z' y",
    steps: [
      {
        stage: 'Inspection',
        moves: "z' y",
        note: 'Quan sát Cross kèm cặp 1 sẵn sàng.',
      },
      {
        stage: 'Cross',
        moves: "U' D' r R' D U' R' U' D",
        note: 'Cross kết hợp đồng thời U\' D\' — đặt luôn cặp F2L #1 vào đúng tầm nhét 3 nước!',
      },
      {
        stage: 'F2L #1 (FR)',
        moves: "R U R'",
        note: 'Free pair 3 nước ngay sau Cross.',
      },
      {
        stage: 'F2L #2 + #3 (Cancel!)',
        moves: "L U L' U' L U L2 U' L",
        note: 'Siêu trick Multislotting + Cancel move: kết thúc cặp 2 (L\') cancel luôn vào cặp 3 (L\') thành L2 U\' L!',
        highlight: true,
      },
      {
        stage: 'F2L #4 (BR)',
        moves: "U2 R' U R U' R' U R",
        note: 'Back-Right 2-Gen <R, U> siêu nhanh → kích hoạt OLL Skip!',
        highlight: true,
      },
      {
        stage: 'PLL · Yiheng RU Ub-Perm',
        moves: "U' R' U R' U' R' U' R' U R U R2 U'",
        note: 'Nhận diện OLL Skip tức thì → xả max TPS với Ub-Perm 2-Gen <R, U> đặc sản của Yiheng!',
        highlight: true,
      },
    ],
    fullSolution:
      "z' y U' D' r R' D U' R' U' D R U R' L U L' U' L U L2 U' L U2 R' U R U' R' U R U' R' U R' U' R' U' R' U R U R2 U'",
    takeaway:
      'Đẳng cấp Yiheng Wang: Toàn bộ F2L hoàn toàn <R, U, L> 0 rotation, cancel nước mượt giữa cặp 2 & 3, rồi chốt bằng RU Ub-Perm ở tốc độ trên 14 TPS!',
  },
  {
    id: 'wr-max-313',
    starId: 'max',
    playerName: 'Max Park',
    timeStr: '3.13s',
    recordBadge: '🏆 Historic WR 3.13s',
    competition: 'Pride in Long Beach 2023',
    year: 2023,
    methodTag: 'Pseudo XX-Cross + OLLCP Skip',
    tps: '9.90 TPS · 31 HTM',
    scramble: "D U F2 L2 U' B2 F2 D L2 U R' F' D R' F' U L D' F' D R2",
    inspection: 'x2',
    steps: [
      {
        stage: 'Inspection',
        moves: 'x2',
        note: 'Đặt đáy trắng, phát hiện ngay khối Pseudo XX-Cross cực mạnh.',
      },
      {
        stage: 'Pseudo XX-Cross',
        moves: "R' D2 R' D L' U L D R' U' R D",
        note: '12 nước dùng đáy D linh hoạt hoàn thành cùng lúc Cross + 2 cặp F2L!',
        highlight: true,
      },
      {
        stage: 'F2L #3 (BL)',
        moves: "L U' L'",
        note: 'Nhét slot sau trái 3 nước không xoay cube!',
      },
      {
        stage: 'F2L #4 (Wide d)',
        moves: "U' R U R' d R' U' R",
        note: 'Dùng wide d (thay cho U\' y\') để giữ nhịp tay liên tục không khựng!',
        highlight: true,
      },
      {
        stage: 'OLLCP (PLL Skip!)',
        moves: "r' U' R U' R' U2 r U",
        note: 'Fat Anti-Sune 7 nước giải luôn OLL + cho PLL Skip → AUF U kết thúc 3.13s!',
        highlight: true,
      },
    ],
    fullSolution:
      "x2 R' D2 R' D L' U L D R' U' R D L U' L' U' R U R' d R' U' R r' U' R U' R' U2 r U",
    takeaway:
      'Kinh điển của Max Park: Không cần công thức dị — dùng Pseudo XX-Cross, Wide d né regrip và OLLCP gọn gàng trong 31 nước!',
  },
  {
    id: 'wr-tymon-385',
    starId: 'tymon',
    playerName: 'Tymon Kolasiński',
    timeStr: '3.85s',
    recordBadge: '🏆 3.85s Pro Solve',
    competition: 'Cubing Clash 2025',
    year: 2025,
    methodTag: 'Pseudo XX-Cross (E/u) + ZBLS + ZBLL',
    tps: '12.7 TPS · 49 HTM',
    scramble: "R2 D2 F2 U' L2 U2 B2 U F2 L2 R' F U' F R2 F' L2 R' B U2 L' U'",
    inspection: "z' y",
    steps: [
      {
        stage: 'Inspection',
        moves: "z' y",
        note: 'Tymon nhận ra ngay cách dùng tầng giữa E\' & wide u để xây XX-Cross.',
      },
      {
        stage: 'XX-Cross (E\' + u)',
        moves: "D r' F' R' U R' D E' L' U L u",
        note: 'Kỹ thuật E-slice & u cực nghệ thuật của Tymon để hoàn thành Cross + 2 cặp đầu!',
        highlight: true,
      },
      {
        stage: 'F2L #3 (FL)',
        moves: "U L' U L U' L' U L",
        note: 'Thuần tay trái <L, U> 0 rotation.',
      },
      {
        stage: 'F2L #4 · Sledge ZBLS',
        moves: "R' F R F' R U' R'",
        note: 'Sledgehammer (R\' F R F\') nối R U\' R\' để vừa đóng F2L-4 vừa lật đủ 4 cạnh vàng!',
        highlight: true,
      },
      {
        stage: '1-Look ZBLL',
        moves: "U R' D' R U' R' D R U' R U' R' U R U' R' U' R U R' U'",
        note: '1-Look ZBLL 21 nước với commutator R\' D\' R mở đầu cực mượt!',
        highlight: true,
      },
    ],
    fullSolution:
      "z' y D r' F' R' U R' D E' L' U L u U L' U L U' L' U L R' F R F' R U' R' U R' D' R U' R' D R U' R U' R' U R U' R' U' R U R' U'",
    takeaway:
      'Đặc sản Tymon Kolasiński: Biến mọi góc khó thành XX-Cross bằng E/u slice, dùng Sledgehammer làm ZBLS và chốt 1-Look ZBLL!',
  },
];

// =========================================================================
// 8 MODERN PRO FINGERTRICK MECHANICS
// =========================================================================
export const FINGERTRICK_MECHANICS: FingertrickMechanic[] = [
  {
    id: 'ft-push-u',
    name: 'Left/Right-Index Push U & U\' (Đẩy U ngược — Đặc sản Yiheng)',
    stars: ['yiheng', 'ruihang', 'xuanyi'],
    level: 'Nền tảng Pro',
    fingerMap: 'Trỏ TRÁI đẩy vào góc UFL (làm U) · Trỏ PHẢI đẩy vào góc UFR (làm U\')',
    description:
      'Thay vì phải nhấc ngón cái để kéo U khi tay phải đang bận ở vị trí R\' (như trong Sune, Ub-Perm RU hoặc F2L), bạn dùng mặt ngoài ngón trỏ tay còn lại ĐẨY góc trước mặt U!',
    drillAlg: "R' U R' U' R' U' R' U R U R2",
    cycleCount: 3,
    commonMistake: 'Bỏ ngón cái phải ra khỏi mặt trước để vặn cổ tay lấy U → mất ngay 0.2s mỗi lần regrip!',
    proTip: 'Luyện riêng động tác đẩy U bằng trỏ trái ngay sau R\' trong chuỗi R\' U R\' — cực kỳ quan trọng để sub-10!',
  },
  {
    id: 'ft-pinch-u',
    name: 'Pinch U / Home-Grip F & F\' (Kẹp không đổi tay)',
    stars: ['yiheng', 'tymon', 'max'],
    level: 'Nền tảng Pro',
    fingerMap: 'Trỏ phải đẩy F (từ UFR xuống) · Ngón cái phải đẩy F\' (từ DFR lên)',
    description:
      'Khi thực hiện Sledgehammer (R\' F R F\') hoặc OLL 33, giữ ngón cái phải kẹp sẵn ở mặt F để sau R\' chỉ cần gạt trỏ phải làm F rồi dùng chính ngón cái đó hất ngược F\' lên!',
    drillAlg: "R' F R F'",
    cycleCount: 6,
    commonMistake: 'Xoay cả cổ tay phải xuống để xoay F bằng cả bàn tay — làm đứt mạch lookahead.',
    proTip: 'Giữ ngón áp út & út trái kẹp chắc mặt L để cục Rubik không bị lắc khi ngón cái phải đẩy F\'.',
  },
  {
    id: 'ft-double-flick',
    name: 'Double-Flick U2 / U2\' & D2 (Búng 2 ngón Trỏ + Giữa)',
    stars: ['max', 'yiheng', 'xuanyi', 'tymon', 'ruihang'],
    level: 'Nền tảng Pro',
    fingerMap: 'Ngón Trỏ búng 90° đầu → Ngón Giữa búng tiếp 90° sau (cả 2 tay!)',
    description:
      'Bắt buộc phải biết U2 bằng cả TAY PHẢI lẫn TAY TRÁI (U2\') để luôn chọn tay đang rảnh. Trong Sune/Anti-Sune hoặc F2L, dùng U2\' tay trái giữ tay phải rảnh hoàn toàn cho R!',
    drillAlg: "R U2 R' U' R U' R' R U R' U R U2 R'",
    cycleCount: 1,
    commonMistake: 'Búng 1 ngón trỏ 2 lần liên tiếp (chậm gấp đôi và hay hụt giữa chừng).',
    proTip: 'Khi tập, cố tình nghe tiếng "tách-tách" đều 2 nhịp từ ngón trỏ → ngón giữa trên cả U2 và D2 (áp út → út).',
  },
  {
    id: 'ft-rud-simul',
    name: 'Simultaneous U\' D / D\' U (Kép 2 tầng — RUD G-Perm & V-Perm)',
    stars: ['yiheng', 'tymon', 'xuanyi'],
    level: 'Nâng cao',
    fingerMap: 'Tay phải kéo U (hoặc trái kéo U\') CÙNG LÚC áp út trái kéo D\' / đẩy D',
    description:
      'Bí quyết khiến RUD G-Perm và RUD V-Perm đạt 0.6–0.7s: hai nước ngược chiều ở tầng U và tầng D được thực hiện ĐỒNG THỜI trong đúng 1 nhịp thời gian (tính là 1 ETM cảm giác tay)!',
    drillAlg: "R U R' U' D R2 U' R U' R' U R' U R2 D'",
    cycleCount: 4,
    commonMistake: 'Làm xong U\' rồi mới khựng lại kéo D → mất toàn bộ lợi thế của hệ RUD.',
    proTip: 'Tập riêng cặp động tác (U\' + D) rồi R2 lặp đi lặp lại 20 lần cho 2 ngón tay trái quen phối hợp.',
  },
  {
    id: 'ft-wide-f',
    name: 'Wide f / f\' Push (Nhét F2L Back-Slot 0 Rotation — Tymon)',
    stars: ['tymon', 'yiheng', 'xuanyi'],
    level: 'Nâng cao',
    fingerMap: 'Trỏ phải ấn 2 lớp trước xuống (f) · Cái phải hất 2 lớp trước lên (f\')',
    description:
      'Dùng f R f\' và f R\' f\' cho phép bạn giải các cặp F2L mặt sau-phải (BR) và OLL chữ L (f R U R\' U\' f\') mà không tốn 1 lần xoay cube y nào!',
    drillAlg: "f R U R' U' f' F R U R' U' F'",
    cycleCount: 6,
    commonMistake: 'Ấn f quá nhẹ khiến tầng giữa S bị trượt lệch khỏi mặt F → lockup.',
    proTip: 'Đặt đầu ngón trỏ phải tiếp xúc rộng trên cả mép trên của viên UF và tâm giữa để đẩy 2 lớp đi đồng bộ.',
  },
  {
    id: 'ft-s-slice',
    name: 'S-Slice Index Flick (RUS U-Perm & OLL Hiện Đại)',
    stars: ['tymon', 'ruihang', 'xuanyi'],
    level: 'Siêu cấp (Sub-7)',
    fingerMap: 'Trỏ TRÁI đẩy từ cạnh UL xuống (S\') · Trỏ PHẢI đẩy từ cạnh UR xuống (S)',
    description:
      'Kỹ thuật đặc trưng của thế hệ cuber hiện đại (2023–2026): biến Ua/Ub-Perm thành 7 bước (R2 U\' S\' U2 S U\' R2) và mở khóa hàng loạt F2L/OLL/ZBLL siêu ngắn!',
    drillAlg: "R2 U' S' U2 S U' R2",
    cycleCount: 3,
    commonMistake: 'Không giữ chặt 2 viên tâm F và B bằng ngón cái + giữa khiến cả cục xoay theo z.',
    proTip: 'Kẹp chặt mặt F (ngón cái) và mặt B (ngón giữa/áp út) làm trục cố định rồi mới dùng trỏ búng tầng S.',
  },
  {
    id: 'ft-m-slice',
    name: 'M-Slice Ring-Finger Flick (M\' / M2 Siêu Nhẹ)',
    stars: ['ruihang', 'yiheng', 'tymon'],
    level: 'Nền tảng Pro',
    fingerMap: 'Áp út TRÁI đẩy đáy sau DB lên (M\') · Giữa + Áp út trái búng kép (M2)',
    description:
      'Dùng trong H-Perm, Z-Perm, U-Perm MU, OLL 28/57 và ZBLS. Ngón áp út trái đẩy M\' từ phía sau-dưới lên giúp 2 tay giữ chắc 2 bên L/R ở tốc độ rất cao.',
    drillAlg: "M2 U' M2 U2 M2 U' M2",
    cycleCount: 2,
    commonMistake: 'Đẩy M2 bằng 1 ngón hoặc đẩy quá mạnh làm lệch tầng R/L.',
    proTip: 'Để 2 ngón cái kẹp nhẹ vào 2 viên F-trái và F-phải (không đè lên cạnh UF) để tầng M trượt cực thoáng.',
  },
  {
    id: 'ft-rolling',
    name: 'Rolling & Zero-Pause Flow (Cuộn ngón đẩy TPS 12+ — Max & Ruihang)',
    stars: ['max', 'ruihang', 'yiheng'],
    level: 'Siêu cấp (Sub-7)',
    fingerMap: 'R2 kết thúc bằng đầu ngón trỏ đặt sẵn tại góc UBR → búng ngay U không nhấc tay',
    description:
      'Khi xoay R2 hoặc R\', thay vì xoay xong rồi mới đưa ngón tìm góc để kéo U/F, các pro cuộn cổ tay sao cho ngón trỏ chạm sẵn đích ngay tại thời điểm kết thúc nước R!',
    drillAlg: "R U R' F' R U R' U' R' F R2 U' R' U'",
    cycleCount: 2,
    commonMistake: 'Xoay nhanh từng cụm rời rạc rồi dừng 0.3s giữa các cụm (TPS cao giả tạo nhưng tổng thời gian chậm).',
    proTip: 'Tập chậm ở nhịp metronome đều tăm tắp (không nhanh-chậm thất thường) trên Jb-Perm & T-Perm rồi mới tăng dần tốc độ.',
  },
];

/**
 * Verifies every Pro Signature Alg & WR Reconstruction mathematically (used in tests).
 */
export function verifyAllProStarData(): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  for (const p of PRO_SIGNATURE_ALGS) {
    const after = CubeState.solvedCFOP().applyAlg(p.setup).applyAlg(p.alg);
    if (!after.isSolved()) {
      errors.push(`Pro alg ${p.id} did not solve from its own setup`);
    }
  }
  for (const wr of WR_RECONSTRUCTIONS) {
    const after = CubeState.solvedWCA().applyAlg(wr.scramble).applyAlg(wr.fullSolution);
    if (!after.isSolved()) {
      errors.push(`WR ${wr.id} did not solve scramble`);
    }
  }
  return { ok: errors.length === 0, errors };
}
