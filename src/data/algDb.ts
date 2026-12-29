import f2lRaw from './f2l.json';
import ollRaw from './oll.json';
import pllRaw from './pll.json';
import collRaw from './coll.json';
import wvRaw from './wv.json';
import vhlsRaw from './vhls.json';
import zblsRaw from './zbls.json';
import zbllRaw from './zbll.json';
import { CubeState } from '../cube/cubeState';
import {
  getCOLLSignature,
  getF2LFRSignature,
  getOLLSignature,
  getPLLSignature,
  getWVFRSignature,
  getZBLLSignature,
  getZBLSFRSignature,
} from '../cube/signatures';

export type AlgCategory = 'F2L' | 'OLL' | 'PLL' | 'ZBLS' | 'ZBLL' | 'COLL' | 'WV' | 'VHLS';

export interface OLLCase {
  id: string;
  num: number;
  name: string;
  group: string;
  groupVi: string;
  isTwoLook: boolean;
  alg: string;
  alts: string[];
  setup: string;
  htm: number;
  order: number;
  sig: string;
  canon: string;
}

export interface PLLCase {
  id: string;
  name: string;
  group: string;
  groupVi: string;
  isTwoLook: boolean;
  cue: string;
  alg: string;
  alts: string[];
  setup: string;
  htm: number;
  order: number;
  sig: string;
  canon: string;
}

export interface F2LCase {
  id: string;
  num: number;
  name: string;
  group: string;
  groupVi: string;
  alg: string;
  alts: string[];
  setup: string;
  htm: number;
  tip: string;
  sig: string;
  canon: string;
}

export interface COLLCase {
  id: string;
  name: string;
  group: string;
  alg: string;
  alts: string[];
  setup: string;
  htm: number;
  sig: string;
  canon: string;
}

export interface WVCase {
  id: string;
  num: number;
  name: string;
  alg: string;
  alts: string[];
  setup: string;
  htm: number;
  sig: string;
  canon: string;
}

export interface VHLSCase {
  id: string;
  name: string;
  group: string;
  alg: string;
  alts: string[];
  setup: string;
  htm: number;
  sig: string;
  canon: string;
}

export interface ZBLSCase {
  id: string;
  name: string;
  f2lGroup: number;
  alg: string;
  alts: string[];
  setup: string;
  htm: number;
  sig: string;
  canon: string;
}

export interface ZBLLCase {
  id: string;
  name: string;
  ocll: string;
  collGroup: string;
  alg: string;
  alts: string[];
  setup: string;
  htm: number;
  sig: string;
  canon: string;
}

export interface UnifiedAlgItem {
  id: string;
  category: AlgCategory;
  name: string;
  group: string;
  alg: string;
  alts: string[];
  setup: string;
  htm: number;
  note?: string;
  isTwoLook?: boolean;
}

export const OLL_CASES = ollRaw as OLLCase[];
export const PLL_CASES = pllRaw as PLLCase[];
export const F2L_CASES = f2lRaw as F2LCase[];
export const COLL_CASES = collRaw as COLLCase[];
export const WV_CASES = wvRaw as WVCase[];
export const VHLS_CASES = vhlsRaw as VHLSCase[];
export const ZBLS_CASES = zblsRaw as ZBLSCase[];
export const ZBLL_CASES = zbllRaw as ZBLLCase[];

export interface SigMatch<T> {
  entry: T;
  preAUF: '' | 'U' | "U'" | 'U2';
}

const PRE_AUFS: Array<'' | 'U' | "U'" | 'U2'> = ['', 'U', 'U2', "U'"];
const INV_PRE_AUF: Array<'' | 'U' | "U'" | 'U2'> = ['', "U'", 'U2', 'U'];

// Lazy-built O(1) lookup tables (indexed across all 4 pre-AUF angles!)
let _ollMap: Map<string, SigMatch<OLLCase>> | null = null;
let _pllMap: Map<string, SigMatch<PLLCase>> | null = null;
let _collMap: Map<string, SigMatch<COLLCase>> | null = null;
let _zbllMap: Map<string, SigMatch<ZBLLCase>> | null = null;
let _f2lMap: Map<string, SigMatch<F2LCase>> | null = null;
let _zblsMap: Map<string, SigMatch<ZBLSCase>> | null = null;
let _wvMap: Map<string, SigMatch<WVCase>> | null = null;

function buildLLIndex<T extends { setup: string }>(
  list: T[],
  sigFn: (c: CubeState) => string
): Map<string, SigMatch<T>> {
  const map = new Map<string, SigMatch<T>>();
  for (const entry of list) {
    const base = CubeState.solvedCFOP().applyAlg(entry.setup);
    // If we apply U^k to base, then to return to base we need preAUF = U^(-k)
    const cur = base.clone();
    for (let k = 0; k < 4; k++) {
      const sig = sigFn(cur);
      if (sig && !map.has(sig)) {
        map.set(sig, { entry, preAUF: INV_PRE_AUF[k] });
      }
      cur.applyMove('U', 1);
    }
  }
  return map;
}

function buildF2LIndex<T extends { setup: string }>(
  list: T[],
  sigFn: (c: CubeState) => string | null
): Map<string, SigMatch<T>> {
  const map = new Map<string, SigMatch<T>>();
  for (const entry of list) {
    const base = CubeState.solvedCFOP().applyAlg(entry.setup);
    const cur = base.clone();
    for (let k = 0; k < 4; k++) {
      const sig = sigFn(cur);
      if (sig && !map.has(sig)) {
        map.set(sig, { entry, preAUF: INV_PRE_AUF[k] });
      }
      cur.applyMove('U', 1);
    }
  }
  return map;
}

export function lookupOLL(cube: CubeState): SigMatch<OLLCase> | undefined {
  if (!_ollMap) _ollMap = buildLLIndex(OLL_CASES, getOLLSignature);
  return _ollMap.get(getOLLSignature(cube));
}

export function lookupPLL(cube: CubeState): SigMatch<PLLCase> | undefined {
  if (!_pllMap) _pllMap = buildLLIndex(PLL_CASES, getPLLSignature);
  return _pllMap.get(getPLLSignature(cube));
}

export function lookupCOLL(cube: CubeState): SigMatch<COLLCase> | undefined {
  if (!_collMap) _collMap = buildLLIndex(COLL_CASES, getCOLLSignature);
  return _collMap.get(getCOLLSignature(cube));
}

export function lookupZBLL(cube: CubeState): SigMatch<ZBLLCase> | undefined {
  if (!_zbllMap) _zbllMap = buildLLIndex(ZBLL_CASES, getZBLLSignature);
  return _zbllMap.get(getZBLLSignature(cube));
}

export function lookupF2LFR(cube: CubeState): SigMatch<F2LCase> | undefined {
  if (!_f2lMap) _f2lMap = buildF2LIndex(F2L_CASES, getF2LFRSignature);
  const sig = getF2LFRSignature(cube);
  return sig ? _f2lMap.get(sig) : undefined;
}

export function lookupZBLSFR(cube: CubeState): SigMatch<ZBLSCase> | undefined {
  if (!_zblsMap) _zblsMap = buildF2LIndex(ZBLS_CASES, getZBLSFRSignature);
  const sig = getZBLSFRSignature(cube);
  return sig ? _zblsMap.get(sig) : undefined;
}

export function lookupWVFR(cube: CubeState): SigMatch<WVCase> | undefined {
  if (!_wvMap) _wvMap = buildF2LIndex(WV_CASES, getWVFRSignature);
  const sig = getWVFRSignature(cube);
  return sig ? _wvMap.get(sig) : undefined;
}

export function getAllUnifiedAlgs(): UnifiedAlgItem[] {
  const items: UnifiedAlgItem[] = [];
  for (const c of F2L_CASES) {
    items.push({
      id: c.id, category: 'F2L', name: c.name, group: c.groupVi,
      alg: c.alg, alts: c.alts, setup: c.setup, htm: c.htm, note: c.tip,
    });
  }
  for (const c of OLL_CASES) {
    items.push({
      id: c.id, category: 'OLL', name: c.name, group: c.groupVi,
      alg: c.alg, alts: c.alts, setup: c.setup, htm: c.htm, isTwoLook: c.isTwoLook,
    });
  }
  for (const c of PLL_CASES) {
    items.push({
      id: c.id, category: 'PLL', name: c.name, group: c.groupVi,
      alg: c.alg, alts: c.alts, setup: c.setup, htm: c.htm, note: c.cue, isTwoLook: c.isTwoLook,
    });
  }
  for (const c of ZBLS_CASES) {
    items.push({
      id: c.id, category: 'ZBLS', name: c.name, group: `F2L ${c.f2lGroup}`,
      alg: c.alg, alts: c.alts, setup: c.setup, htm: c.htm,
      note: 'Giải slot cuối đồng thời định hướng cả 4 cạnh vàng → vào thẳng ZBLL!',
    });
  }
  for (const c of ZBLL_CASES) {
    items.push({
      id: c.id, category: 'ZBLL', name: c.name, group: `Nhóm ${c.ocll} (${c.collGroup})`,
      alg: c.alg, alts: c.alts, setup: c.setup, htm: c.htm,
      note: 'Giải toàn bộ tầng cuối trong 1 bước duy nhất khi đã có Chữ Thập Vàng!',
    });
  }
  for (const c of COLL_CASES) {
    items.push({
      id: c.id, category: 'COLL', name: c.name, group: `Nhóm ${c.group}`,
      alg: c.alg, alts: c.alts, setup: c.setup, htm: c.htm,
      note: 'Giải cả 4 góc tầng cuối cùng lúc khi đã có Chữ Thập Vàng → chỉ còn EPLL (Ua/Ub/H/Z)!',
    });
  }
  for (const c of WV_CASES) {
    items.push({
      id: c.id, category: 'WV', name: c.name, group: 'Winter Variation (FR)',
      alg: c.alg, alts: c.alts, setup: c.setup, htm: c.htm,
      note: 'Nhét cặp F2L cuối đồng thời bỏ qua hoàn toàn bước OLL (OLL Skip)!',
    });
  }
  for (const c of VHLS_CASES) {
    items.push({
      id: c.id, category: 'VHLS', name: c.name, group: c.group,
      alg: c.alg, alts: c.alts, setup: c.setup, htm: c.htm,
      note: 'Tập con ZBLS thiết thực nhất (32 case) cho các cặp đã ghép sẵn.',
    });
  }
  return items;
}

export function findUnifiedAlgById(id: string): UnifiedAlgItem | undefined {
  return getAllUnifiedAlgs().find((x) => x.id === id);
}

export const ALG_COUNTS = {
  F2L: F2L_CASES.length,
  OLL: OLL_CASES.length,
  PLL: PLL_CASES.length,
  ZBLS: ZBLS_CASES.length,
  ZBLL: ZBLL_CASES.length,
  COLL: COLL_CASES.length,
  WV: WV_CASES.length,
  VHLS: VHLS_CASES.length,
  TOTAL:
    F2L_CASES.length +
    OLL_CASES.length +
    PLL_CASES.length +
    ZBLS_CASES.length +
    ZBLL_CASES.length +
    COLL_CASES.length +
    WV_CASES.length +
    VHLS_CASES.length,
};

export interface FingertrickDrill {
  id: string;
  title: string;
  category: 'Trigger' | 'F2L' | 'OLL' | 'PLL' | 'ZB';
  alg: string;
  cycleCount: number;
  focus: string;
  setupNote: string;
}

export const FINGERTRICK_DRILLS: FingertrickDrill[] = [
  {
    id: 'drill-sexy',
    title: 'Sexy Move (R U R\' U\') × 6',
    category: 'Trigger',
    alg: "R U R' U'",
    cycleCount: 6,
    focus: 'Tốc độ ngón trỏ phải/trái & giữ ngón cái phải cố định ở mặt F',
    setupNote: 'Bắt đầu từ cục đã giải — lặp đúng 6 lần cục sẽ tự quay về đã giải!',
  },
  {
    id: 'drill-left-sexy',
    title: 'Left Sexy (L\' U\' L U) × 6',
    category: 'Trigger',
    alg: "L' U' L U",
    cycleCount: 6,
    focus: 'Cân bằng tay trái để nhét F2L slot FL không cần xoay cube y',
    setupNote: 'Bắt đầu từ cục đã giải — lặp 6 lần tự hồi.',
  },
  {
    id: 'drill-sledge',
    title: 'Sledgehammer (R\' F R F\') × 6',
    category: 'Trigger',
    alg: "R' F R F'",
    cycleCount: 6,
    focus: 'Ngón trỏ phải đẩy F, ngón cái phải đẩy F\' — nền tảng của Edge Control & ZBLS',
    setupNote: 'Từ cục đã giải lặp 6 lần tự hồi.',
  },
  {
    id: 'drill-back-f2l',
    title: 'Back-Slot F2L Flow (BR ↔ BL)',
    category: 'F2L',
    alg: "R' U' R U R' U R U' L U L' U' L U' L' U",
    cycleCount: 3,
    focus: 'Luyện phản xạ nhét slot sau phải (BR) và sau trái (BL) 0 rotation để giữ mặt trước thoáng lookahead',
    setupNote: 'Từ cục đã giải — lặp 3 lần hoặc tách riêng R\' U\' R / L U L\' để tập tay.',
  },
  {
    id: 'drill-sune',
    title: 'Sune + Anti-Sune 2-Gen Flow',
    category: 'OLL',
    alg: "R U R' U R U2 R' R U2 R' U' R U' R'",
    cycleCount: 1,
    focus: 'Double-flick U2 mượt (trỏ + giữa trái), nối liền Sune & Anti-Sune không khựng',
    setupNote: 'Sune xong làm ngay Anti-Sune sẽ tự hồi về cục đã giải sau đúng 1 nhịp!',
  },
  {
    id: 'drill-tperm',
    title: 'T-Perm Loop × 2',
    category: 'PLL',
    alg: "R U R' U' R' F R2 U' R' U' R U R' F'",
    cycleCount: 2,
    focus: 'Liên kết Sexy Move + R\' F R2 + hủy nhịp F\' bằng ngón cái',
    setupNote: 'Từ cục đã giải — lặp 2 lần cục tự hồi hoàn toàn! Cực tốt để warm-up trước giờ giải.',
  },
  {
    id: 'drill-jbperm',
    title: 'Jb-Perm Loop × 2',
    category: 'PLL',
    alg: "R U R' F' R U R' U' R' F R2 U' R' U'",
    cycleCount: 2,
    focus: 'PLL nhanh nhất trong 21 PLL — luyện sub-0.8s!',
    setupNote: 'Từ cục đã giải — lặp 2 lần tự hồi.',
  },
  {
    id: 'drill-mslice',
    title: 'M-Slice Ua-Perm Loop × 3',
    category: 'PLL',
    alg: "M2 U M U2 M' U M2",
    cycleCount: 3,
    focus: 'Double-flick M2 (áp út + giữa trái) kết hợp đẩy U bằng ngón trỏ phải',
    setupNote: 'Từ cục đã giải — lặp 3 lần tự hồi! Chú ý giữ 2 ngón cái kẹp 2 bên mặt L/R chắc chắn.',
  },
  {
    id: 'drill-hperm',
    title: 'H-Perm M2 Rhythm × 2',
    category: 'PLL',
    alg: "M2 U' M2 U2 M2 U' M2",
    cycleCount: 2,
    focus: 'Luyện nhịp M2 liên tục không bị lockup',
    setupNote: 'Từ cục đã giải — lặp 2 lần tự hồi.',
  },
  {
    id: 'drill-zbll-2gen',
    title: 'ZBLL 2-Gen <R, U> Speed Drill',
    category: 'ZB',
    alg: "R U2 R' U' R U' R2 U2 R U R' U R",
    cycleCount: 3,
    focus: 'Sune + Back-Sune cancel thành 13 nước 2-Gen siêu nhanh (ZBLL T1)',
    setupNote: 'Lặp 3 lần tự hồi về cục đã giải — luyện TPS 2-Gen đỉnh cao!',
  },
];

export { PRE_AUFS };
