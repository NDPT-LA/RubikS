import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  CubeState,
  countMoves,
  formatAlg,
  getAlgOrder,
  invertAlg,
  parseAlg,
  simplifyAlg,
} from '../src/cube/cubeState';
import {
  getCOLLSignature,
  getF2LFRSignature,
  getOLLSignature,
  getPLLSignature,
  getWVFRSignature,
  getZBLLSignature,
  getZBLSFRSignature,
} from '../src/cube/signatures';

const ALG_LIST_URL =
  'https://raw.githubusercontent.com/tao-yu/Alg-Trainer/master/js/alg_list.js';
const OUT_DIR = path.resolve(process.cwd(), 'src/data');
fs.mkdirSync(OUT_DIR, { recursive: true });

async function loadAlgListSource(): Promise<string> {
  const localPath = process.argv[2];
  if (localPath && fs.existsSync(localPath)) {
    return fs.readFileSync(localPath, 'utf8');
  }
  const res = await fetch(ALG_LIST_URL);
  if (!res.ok) throw new Error(`Failed to fetch ${ALG_LIST_URL}: HTTP ${res.status}`);
  return await res.text();
}

// Load MIT-licensed alg_list.js into isolated VM context
const code = await loadAlgListSource();
const ctx: Record<string, any> = { window: {} };
vm.runInNewContext(code, ctx);

function splitAlgs(raw: string): string[] {
  return raw
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      // Remove optional parenthesized pre-AUF only if valid tokens remain
      const normalized = formatAlg(parseAlg(s));
      return normalized;
    })
    .filter((s) => s.length > 0);
}

/**
 * Strips leading U/U'/U2 moves from an LL alg (since AUF is handled dynamically).
 */
function stripLeadingU(alg: string): string {
  const moves = parseAlg(alg);
  let i = 0;
  while (i < moves.length && moves[i].base === 'U') i++;
  return formatAlg(moves.slice(i));
}

function stripTrailingU(alg: string): string {
  const moves = parseAlg(alg);
  let end = moves.length;
  while (end > 0 && moves[end - 1].base === 'U') end--;
  return formatAlg(moves.slice(0, end));
}

/**
 * Computes canonical AUF-invariant key by taking lexicographically smallest signature across 4 U turns.
 */
function canonicalLLKey(cube: CubeState, sigFn: (c: CubeState) => string): string {
  const sigs: string[] = [];
  const cur = cube.clone();
  for (let k = 0; k < 4; k++) {
    sigs.push(sigFn(cur));
    cur.applyMove('U', 1);
  }
  sigs.sort();
  return sigs[0];
}

function canonicalF2LKey(cube: CubeState, sigFn: (c: CubeState) => string | null): string | null {
  const sigs: string[] = [];
  const cur = cube.clone();
  for (let k = 0; k < 4; k++) {
    const s = sigFn(cur);
    if (s) sigs.push(s);
    cur.applyMove('U', 1);
  }
  if (sigs.length === 0) return null;
  sigs.sort();
  return sigs[0];
}

function isSolvedModuloU(cube: CubeState): boolean {
  const cur = cube.clone();
  for (let k = 0; k < 4; k++) {
    if (cur.isSolved()) return true;
    cur.applyMove('U', 1);
  }
  return false;
}

function isCornersSolvedModuloU(cube: CubeState): boolean {
  const cur = cube.clone();
  for (let k = 0; k < 4; k++) {
    const s = cur.stickers;
    // Check 4 U corners match centers: URF(8,9,20), UFL(6,18,38), ULB(0,36,47), UBR(2,45,11)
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

/**
 * Deduplicate algs keeping cleanest order.
 */
function dedupAlgs(algs: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const a of algs) {
    const norm = formatAlg(parseAlg(a));
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
  }
  return out;
}

// =========================================================================
// 1. OLL (57 cases)
// =========================================================================
const OLL_GROUP_VI: Record<string, string> = {
  'All Edges Oriented Correctly': 'Chữ thập sẵn (OCLL / 2-Look)',
  'T-Shapes': 'Hình chữ T',
  'Squares': 'Hình vuông (Square)',
  'C-Shapes': 'Hình chữ C',
  'W-Shapes': 'Hình chữ W',
  'Corners Correct, Edges Flipped': 'Góc đúng, lật cạnh',
  'P-Shapes': 'Hình chữ P',
  'I-Shapes': 'Hình chữ I (Thanh ngang)',
  'Fish Shapes': 'Hình con cá (Fish)',
  'Knight Move Shapes': 'Hình nước mã (Knight)',
  'Awkward Shapes': 'Hình dị (Awkward)',
  'L-Shapes': 'Hình chữ L nhỏ',
  'Lightning Bolts': 'Hình tia sét (Lightning)',
  'No Edges Flipped Correctly': 'Hình chấm (Dot OLL)',
};

// Official Speedsolving Wiki OLL 1..57 numbering matched via canonical OLL signature
// Standard reference algs from ctx.OLL.OLL (ordered 1..57 in tao-yu/Alg-Trainer!)
const ollWikiCanonToNum = new Map<string, number>();
const ollWikiAlgsByNum = new Map<number, string[]>();

ctx.OLL.OLL.forEach((raw: string, idx: number) => {
  const num = idx + 1;
  const cands = splitAlgs(raw);
  const valid: string[] = [];
  let canon = '';
  for (const cand of cands) {
    const clean = stripTrailingU(stripLeadingU(cand));
    if (!clean) continue;
    const setup = CubeState.solvedCFOP().applyAlg(invertAlg(clean));
    if (!setup.isF2LSolved() || setup.isOLLSolved()) continue;
    const after = setup.clone().applyAlg(clean);
    if (!after.isF2LSolved() || !after.isOLLSolved()) continue;
    if (!canon) canon = canonicalLLKey(setup, getOLLSignature);
    valid.push(clean);
  }
  if (canon) {
    ollWikiCanonToNum.set(canon, num);
    ollWikiAlgsByNum.set(num, valid);
  }
});

interface OLLCaseEntry {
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
  sig: string; // signature at exact alg angle
  canon: string;
}

const ollCases: OLLCaseEntry[] = [];
const seenOLLCanon = new Set<string>();

// First extract curated CubeSkills grouped OLLs (best speedsolving algs!)
for (const [group, list] of Object.entries(ctx.oll_cubeskills as Record<string, string[]>)) {
  for (const raw of list) {
    const cands = splitAlgs(raw);
    const valid: string[] = [];
    let canon = '';
    let mainSig = '';
    let mainSetup = '';

    for (const cand of cands) {
      const clean = stripTrailingU(stripLeadingU(cand));
      if (!clean) continue;
      const setup = CubeState.solvedCFOP().applyAlg(invertAlg(clean));
      if (!setup.isF2LSolved() || setup.isOLLSolved()) continue;
      const after = setup.clone().applyAlg(clean);
      if (!after.isF2LSolved() || !after.isOLLSolved()) continue;
      const cKey = canonicalLLKey(setup, getOLLSignature);
      if (!canon) {
        canon = cKey;
        mainSig = getOLLSignature(setup);
        mainSetup = simplifyAlg(invertAlg(clean));
      }
      if (cKey === canon) valid.push(clean);
    }

    if (!canon || seenOLLCanon.has(canon)) continue;
    seenOLLCanon.add(canon);
    const num = ollWikiCanonToNum.get(canon) ?? ollCases.length + 1;
    const wikiExtra = ollWikiAlgsByNum.get(num) ?? [];
    const allAlgs = dedupAlgs([...valid, ...wikiExtra]);
    const mainAlg = allAlgs[0];
    const setupState = CubeState.solvedCFOP().applyAlg(invertAlg(mainAlg));
    const isTwoLook =
      group === 'All Edges Oriented Correctly' || num === 45 || num === 44 || num === 2;

    ollCases.push({
      id: `OLL-${num}`,
      num,
      name: `OLL ${num}`,
      group,
      groupVi: OLL_GROUP_VI[group] ?? group,
      isTwoLook,
      alg: mainAlg,
      alts: allAlgs.slice(1, 5),
      setup: simplifyAlg(invertAlg(mainAlg)),
      htm: countMoves(mainAlg).htm,
      order: getAlgOrder(mainAlg),
      sig: getOLLSignature(setupState),
      canon,
    });
  }
}

ollCases.sort((a, b) => a.num - b.num);
console.log(`OLL verified: ${ollCases.length} / 57 distinct cases`);

// =========================================================================
// 2. PLL (21 cases)
// =========================================================================
const PLL_META: Record<string, { group: string; groupVi: string; isTwoLook: boolean; cue: string }> = {
  Ua: { group: 'EPLL', groupVi: 'Hoán vị cạnh (EPLL)', isTwoLook: true, cue: '1 mặt full thanh 3 + 3 cạnh xoay ngược chiều kim đồng hồ' },
  Ub: { group: 'EPLL', groupVi: 'Hoán vị cạnh (EPLL)', isTwoLook: true, cue: '1 mặt full thanh 3 + 3 cạnh xoay cùng chiều kim đồng hồ' },
  H: { group: 'EPLL', groupVi: 'Hoán vị cạnh (EPLL)', isTwoLook: true, cue: '4 mặt đối xứng — mỗi cạnh giữa đối màu với 2 góc hai bên' },
  Z: { group: 'EPLL', groupVi: 'Hoán vị cạnh (EPLL)', isTwoLook: true, cue: '2 cặp cạnh kề đổi chỗ — mẫu caro đối xứng chéo' },
  Aa: { group: 'CPLL', groupVi: 'Hoán vị góc (CPLL)', isTwoLook: false, cue: 'Đèn pha (headlights) + khối 2x2 góc liền kề' },
  Ab: { group: 'CPLL', groupVi: 'Hoán vị góc (CPLL)', isTwoLook: false, cue: 'Đèn pha + khối 2x2 nằm đối xứng gương với Aa' },
  E: { group: 'CPLL', groupVi: 'Hoán vị góc (CPLL)', isTwoLook: false, cue: 'Không có đèn pha, không có block 2 — 4 cạnh đều đúng vị trí' },
  T: { group: 'Adjacent', groupVi: 'Đổi góc kề (Adj)', isTwoLook: true, cue: 'Đèn pha bên trái + 2 thanh 2x1 song song ở mặt trước và sau' },
  Jb: { group: 'Adjacent', groupVi: 'Đổi góc kề (Adj)', isTwoLook: false, cue: '1 thanh full 3 bên trái + 1 block 2x1 ở mặt trước-phải' },
  Ja: { group: 'Adjacent', groupVi: 'Đổi góc kề (Adj)', isTwoLook: false, cue: '1 thanh full 3 + block 2x1 nằm bên trái (gương của Jb)' },
  Ra: { group: 'Adjacent', groupVi: 'Đổi góc kề (Adj)', isTwoLook: false, cue: 'Đèn pha mặt trước + block 2x1 nối liền bên phải đèn pha' },
  Rb: { group: 'Adjacent', groupVi: 'Đổi góc kề (Adj)', isTwoLook: false, cue: 'Đèn pha mặt trước + block 2x1 nối liền bên trái đèn pha' },
  F: { group: 'Adjacent', groupVi: 'Đổi góc kề (Adj)', isTwoLook: false, cue: '1 thanh full 3 bên trái, 3 mặt còn lại không có đèn pha hay block' },
  Ga: { group: 'G-Perms', groupVi: 'Nhóm G-Perm', isTwoLook: false, cue: 'Đèn pha bên trái + block 2x1 ở mặt trước-phải (góc xa)' },
  Gb: { group: 'G-Perms', groupVi: 'Nhóm G-Perm', isTwoLook: false, cue: 'Đèn pha bên trái + block 2x1 ở mặt sau-phải' },
  Gc: { group: 'G-Perms', groupVi: 'Nhóm G-Perm', isTwoLook: false, cue: 'Đèn pha bên trái + block 2x1 ở mặt sau-trái (gần sau)' },
  Gd: { group: 'G-Perms', groupVi: 'Nhóm G-Perm', isTwoLook: false, cue: 'Đèn pha bên trái + block 2x1 ở mặt trước-trái (gần trước)' },
  Y: { group: 'Diagonal', groupVi: 'Đổi góc chéo (Diag)', isTwoLook: true, cue: '2 block 2x1 kề nhau tạo hình chữ L, không có đèn pha' },
  V: { group: 'Diagonal', groupVi: 'Đổi góc chéo (Diag)', isTwoLook: false, cue: '1 khối 2x2 ở góc trước-trái, 2 mặt còn lại không đèn pha' },
  Na: { group: 'Diagonal', groupVi: 'Đổi góc chéo (Diag)', isTwoLook: false, cue: '4 mặt đều có block 2x1 nằm bên PHẢI mỗi mặt' },
  Nb: { group: 'Diagonal', groupVi: 'Đổi góc chéo (Diag)', isTwoLook: false, cue: '4 mặt đều có block 2x1 nằm bên TRÁI mỗi mặt' },
};

interface PLLCaseEntry {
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

const pllCases: PLLCaseEntry[] = [];
const seenPLLCanon = new Set<string>();

for (const [name, arr] of Object.entries(ctx.PLL as Record<string, string[]>)) {
  const cands = arr.flatMap(splitAlgs);
  const valid: string[] = [];
  let canon = '';

  for (const cand of cands) {
    const clean = stripTrailingU(stripLeadingU(cand));
    if (!clean) continue;
    const setup = CubeState.solvedCFOP().applyAlg(invertAlg(clean));
    if (!setup.isF2LSolved() || !setup.isOLLSolved() || isSolvedModuloU(setup)) continue;
    const after = setup.clone().applyAlg(clean);
    if (!isSolvedModuloU(after)) continue;
    const cKey = canonicalLLKey(setup, getPLLSignature);
    if (!canon) canon = cKey;
    if (cKey === canon) valid.push(clean);
  }

  if (!canon || seenPLLCanon.has(canon) || valid.length === 0) {
    console.warn('PLL issue:', name);
    continue;
  }
  seenPLLCanon.add(canon);

  // Prefer rotationless / standard speedsolving alg (e.g. M-slice or RU for Ua/Ub/H/Z, classic T/Jb/Y)
  const deduped = dedupAlgs(valid);
  const mainAlg = deduped[0];
  const setupState = CubeState.solvedCFOP().applyAlg(invertAlg(mainAlg));
  const meta = PLL_META[name] ?? { group: 'PLL', groupVi: 'PLL', isTwoLook: false, cue: '' };

  pllCases.push({
    id: `PLL-${name}`,
    name: `${name}-Perm`,
    group: meta.group,
    groupVi: meta.groupVi,
    isTwoLook: meta.isTwoLook,
    cue: meta.cue,
    alg: mainAlg,
    alts: deduped.slice(1, 5),
    setup: simplifyAlg(invertAlg(mainAlg)),
    htm: countMoves(mainAlg).htm,
    order: getAlgOrder(mainAlg),
    sig: getPLLSignature(setupState),
    canon,
  });
}
console.log(`PLL verified: ${pllCases.length} / 21 distinct cases`);

// =========================================================================
// 3. F2L (41 standard cases + curated trick variants)
// =========================================================================
interface F2LCaseEntry {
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

function classifyF2LGroup(setup: CubeState): { group: string; groupVi: string } {
  const sig = getF2LFRSignature(setup) ?? '';
  const cInSlot = sig.startsWith('C4.');
  const eInSlot = sig.includes('_E8.');
  if (cInSlot && eInSlot) return { group: 'Both in Slot', groupVi: 'Cả 2 nằm trong slot' };
  if (cInSlot) return { group: 'Corner in Slot', groupVi: 'Góc nằm trong slot' };
  if (eInSlot) return { group: 'Edge in Slot', groupVi: 'Cạnh nằm trong slot' };
  if (sig.startsWith('C0.0') || sig.startsWith('C1.0') || sig.startsWith('C2.0') || sig.startsWith('C3.0')) {
    return { group: 'White Facing Up', groupVi: 'Mặt trắng hướng lên U' };
  }
  return { group: 'Free in U Layer', groupVi: 'Cả 2 ở tầng U' };
}

const f2lCases: F2LCaseEntry[] = [];
const seenF2LCanon = new Set<string>();

ctx.F2L.F2L.forEach((raw: string, idx: number) => {
  const num = idx + 1;
  const cands = splitAlgs(raw);
  const valid: string[] = [];
  let canon = '';

  for (const cand of cands) {
    const clean = formatAlg(parseAlg(cand));
    if (!clean) continue;
    const setup = CubeState.solvedCFOP().applyAlg(invertAlg(clean));
    if (
      !setup.isCrossSolved() ||
      !setup.isSlotSolved('FL') ||
      !setup.isSlotSolved('BR') ||
      !setup.isSlotSolved('BL') ||
      setup.isSlotSolved('FR')
    ) {
      continue;
    }
    const sig = getF2LFRSignature(setup);
    if (!sig) continue;
    const after = setup.clone().applyAlg(clean);
    if (!after.isF2LSolved()) continue;
    const cKey = canonicalF2LKey(setup, getF2LFRSignature)!;
    if (!canon) canon = cKey;
    if (cKey === canon) valid.push(clean);
  }

  if (!canon || seenF2LCanon.has(canon) || valid.length === 0) {
    console.warn('F2L skipped:', num, raw);
    return;
  }
  seenF2LCanon.add(canon);

  const deduped = dedupAlgs(valid);
  // Sort to prefer rotationless primary if close in length, else keep curated order
  const mainAlg = deduped[0];
  const setupState = CubeState.solvedCFOP().applyAlg(invertAlg(mainAlg));
  const grp = classifyF2LGroup(setupState);
  const rotless = deduped.find((a) => countMoves(a).rotations === 0);
  const hasSledge = deduped.some((a) => a.includes("R' F R F'") || a.includes("F R' F' R"));

  let tip = 'Nhớ nhìn vị trí màu trắng của góc và hướng màu mặt U của cạnh để nhận diện tức thì.';
  if (num <= 4) tip = 'Case nhét cơ bản (Basic Insert) — thành thạo cả 4 góc FR, FL, BR, BL không xoay cube!';
  else if (hasSledge) tip = 'Có biến thể Sledgehammer/Hedge giúp kiểm soát cạnh vàng (Edge Control) ở cặp cuối!';
  else if (rotless && countMoves(mainAlg).rotations > 0) tip = `Có biến thể không xoay cube: ${rotless}`;
  else if (grp.group === 'Corner in Slot') tip = 'Góc đã ở trong slot — tách/ghép nhanh bằng Sexy Move hoặc Keyhole nếu slot kế bên trống!';
  else if (grp.group === 'Edge in Slot') tip = 'Cạnh đã ở trong slot — nếu slot khác đang trống có thể dùng Keyhole cực ngắn!';

  f2lCases.push({
    id: `F2L-${num}`,
    num,
    name: `F2L ${num}`,
    group: grp.group,
    groupVi: grp.groupVi,
    alg: mainAlg,
    alts: deduped.slice(1, 5),
    setup: simplifyAlg(invertAlg(mainAlg)),
    htm: countMoves(mainAlg).htm,
    tip,
    sig: getF2LFRSignature(setupState)!,
    canon,
  });
});
console.log(`F2L verified: ${f2lCases.length} / 41 distinct cases`);

// =========================================================================
// 4. COLL (40 cases)
// =========================================================================
interface COLLCaseEntry {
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

const collCases: COLLCaseEntry[] = [];
const seenCOLLCanon = new Set<string>();

for (const [group, arr] of Object.entries(ctx.taoCOLL as Record<string, string[]>)) {
  arr.forEach((raw, idx) => {
    const cands = splitAlgs(raw);
    const valid: string[] = [];
    let canon = '';
    for (const cand of cands) {
      const clean = stripTrailingU(stripLeadingU(cand));
      if (!clean) continue;
      const setup = CubeState.solvedCFOP().applyAlg(invertAlg(clean));
      if (!setup.isF2LSolved() || !setup.isLLEdgesOriented() || setup.isOLLSolved()) continue;
      const after = setup.clone().applyAlg(clean);
      if (!after.isF2LSolved() || !after.isOLLSolved() || !isCornersSolvedModuloU(after)) continue;
      const cKey = canonicalLLKey(setup, getCOLLSignature);
      if (!canon) canon = cKey;
      if (cKey === canon) valid.push(clean);
    }
    if (!canon || seenCOLLCanon.has(canon) || valid.length === 0) return;
    seenCOLLCanon.add(canon);
    const deduped = dedupAlgs(valid);
    const mainAlg = deduped[0];
    const setupState = CubeState.solvedCFOP().applyAlg(invertAlg(mainAlg));
    collCases.push({
      id: `COLL-${group}-${idx + 1}`,
      name: `COLL ${group} #${idx + 1}`,
      group,
      alg: mainAlg,
      alts: deduped.slice(1, 4),
      setup: simplifyAlg(invertAlg(mainAlg)),
      htm: countMoves(mainAlg).htm,
      sig: getCOLLSignature(setupState),
      canon,
    });
  });
}
console.log(`COLL verified: ${collCases.length} / 40 distinct cases`);

// =========================================================================
// 5. Winter Variation (WVLS - 27 FR cases)
// =========================================================================
interface WVCaseEntry {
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

const wvCases: WVCaseEntry[] = [];
const seenWVCanon = new Set<string>();

(ctx.WVLS.FR as string[]).forEach((raw, idx) => {
  const cands = splitAlgs(raw);
  const valid: string[] = [];
  let canon = '';
  for (const cand of cands) {
    const clean = formatAlg(parseAlg(cand));
    if (!clean) continue;
    const setup = CubeState.solvedCFOP().applyAlg(invertAlg(clean));
    if (
      !setup.isCrossSolved() ||
      !setup.isSlotSolved('FL') ||
      !setup.isSlotSolved('BR') ||
      !setup.isSlotSolved('BL') ||
      setup.isSlotSolved('FR')
    ) continue;
    const sig = getWVFRSignature(setup);
    if (!sig) continue;
    const after = setup.clone().applyAlg(clean);
    if (!after.isF2LSolved() || !after.isOLLSolved()) continue;
    const cKey = canonicalF2LKey(setup, getWVFRSignature)!;
    if (!canon) canon = cKey;
    if (cKey === canon) valid.push(clean);
  }
  if (!canon || seenWVCanon.has(canon) || valid.length === 0) return;
  seenWVCanon.add(canon);
  const deduped = dedupAlgs(valid);
  const mainAlg = deduped[0];
  const setupState = CubeState.solvedCFOP().applyAlg(invertAlg(mainAlg));
  wvCases.push({
    id: `WV-${idx + 1}`,
    num: idx + 1,
    name: `WV #${idx + 1}`,
    alg: mainAlg,
    alts: deduped.slice(1, 4),
    setup: simplifyAlg(invertAlg(mainAlg)),
    htm: countMoves(mainAlg).htm,
    sig: getWVFRSignature(setupState)!,
    canon,
  });
});
console.log(`WVLS (FR) verified: ${wvCases.length} / 27 distinct cases`);

// =========================================================================
// 6. VHLS (32 cases)
// =========================================================================
interface VHLSCaseEntry {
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

const vhlsCases: VHLSCaseEntry[] = [];
const seenVHLSCanon = new Set<string>();

for (const [grp, arr] of Object.entries(ctx.VHLS as Record<string, string[]>)) {
  arr.forEach((raw, idx) => {
    const cands = splitAlgs(raw);
    const valid: string[] = [];
    let canon = '';
    for (const cand of cands) {
      const clean = formatAlg(parseAlg(cand));
      if (!clean) continue;
      const setup = CubeState.solvedCFOP().applyAlg(invertAlg(clean));
      if (
        !setup.isCrossSolved() ||
        !setup.isSlotSolved('FL') ||
        !setup.isSlotSolved('BR') ||
        !setup.isSlotSolved('BL') ||
        setup.isSlotSolved('FR')
      ) continue;
      const sig = getZBLSFRSignature(setup);
      if (!sig) continue;
      const after = setup.clone().applyAlg(clean);
      if (!after.isF2LSolved() || !after.isLLEdgesOriented()) continue;
      const cKey = canonicalF2LKey(setup, getZBLSFRSignature)!;
      if (!canon) canon = cKey;
      if (cKey === canon) valid.push(clean);
    }
    if (!canon || seenVHLSCanon.has(canon) || valid.length === 0) return;
    seenVHLSCanon.add(canon);
    const deduped = dedupAlgs(valid);
    const mainAlg = deduped[0];
    const setupState = CubeState.solvedCFOP().applyAlg(invertAlg(mainAlg));
    vhlsCases.push({
      id: `VHLS-${grp}-${idx + 1}`,
      name: `VHLS F2L-${grp} #${idx + 1}`,
      group: `F2L ${grp}`,
      alg: mainAlg,
      alts: deduped.slice(1, 4),
      setup: simplifyAlg(invertAlg(mainAlg)),
      htm: countMoves(mainAlg).htm,
      sig: getZBLSFRSignature(setupState)!,
      canon,
    });
  });
}
console.log(`VHLS verified: ${vhlsCases.length} / 32 distinct cases`);

// =========================================================================
// 7. ZBLS (Full 302 cases)
// =========================================================================
interface ZBLSCaseEntry {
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

const zblsCases: ZBLSCaseEntry[] = [];
const seenZBLSCanon = new Set<string>();
let zblsFailed = 0;

for (const [grpStr, arr] of Object.entries(ctx.ZBLS as Record<string, string[]>)) {
  const f2lGroup = parseInt(grpStr, 10);
  arr.forEach((raw, idx) => {
    const cands = splitAlgs(raw);
    const valid: string[] = [];
    let canon = '';
    for (const cand of cands) {
      const clean = formatAlg(parseAlg(cand));
      if (!clean) continue;
      const setup = CubeState.solvedCFOP().applyAlg(invertAlg(clean));
      if (
        !setup.isCrossSolved() ||
        !setup.isSlotSolved('FL') ||
        !setup.isSlotSolved('BR') ||
        !setup.isSlotSolved('BL') ||
        setup.isSlotSolved('FR')
      ) continue;
      const sig = getZBLSFRSignature(setup);
      if (!sig) continue;
      const after = setup.clone().applyAlg(clean);
      if (!after.isF2LSolved() || !after.isLLEdgesOriented()) continue;
      const cKey = canonicalF2LKey(setup, getZBLSFRSignature)!;
      if (!canon) canon = cKey;
      if (cKey === canon) valid.push(clean);
    }
    if (!canon || valid.length === 0) {
      zblsFailed++;
      return;
    }
    if (seenZBLSCanon.has(canon)) {
      // Merge extra algs into existing case
      const existing = zblsCases.find((z) => z.canon === canon);
      if (existing) {
        existing.alts = dedupAlgs([existing.alg, ...existing.alts, ...valid]).slice(1, 5);
      }
      return;
    }
    seenZBLSCanon.add(canon);
    const deduped = dedupAlgs(valid);
    const mainAlg = deduped[0];
    const setupState = CubeState.solvedCFOP().applyAlg(invertAlg(mainAlg));
    zblsCases.push({
      id: `ZBLS-${f2lGroup}-${idx + 1}`,
      name: `ZBLS ${f2lGroup}.${idx + 1}`,
      f2lGroup,
      alg: mainAlg,
      alts: deduped.slice(1, 4),
      setup: simplifyAlg(invertAlg(mainAlg)),
      htm: countMoves(mainAlg).htm,
      sig: getZBLSFRSignature(setupState)!,
      canon,
    });
  });
}
console.log(`ZBLS verified: ${zblsCases.length} distinct cases (skipped/failed: ${zblsFailed})`);

// =========================================================================
// 8. ZBLL (Full 472 non-PLL cases, merged from Jabari/Justin/Tao + Juliette + Full + AlgDB!)
// =========================================================================
interface ZBLLCaseEntry {
  id: string;
  name: string;
  ocll: string;     // T, U, L, H, Pi, S, AS
  collGroup: string; // e.g. T1..T6
  alg: string;
  alts: string[];
  setup: string;
  htm: number;
  sig: string;
  canon: string;
}

const zbllByCanon = new Map<string, {
  ocll: string;
  collGroup: string;
  algs: string[];
}>();

function normalizeOCLL(key: string): { ocll: string; collGroup: string } {
  const m = key.match(/^(AS|Pi|PI|T|U|L|H|S)(\d*)$/);
  if (!m) return { ocll: key, collGroup: key };
  const ocll = m[1] === 'PI' ? 'Pi' : m[1];
  const collGroup = m[2] ? `${ocll}${m[2]}` : ocll;
  return { ocll, collGroup };
}

function ingestZBLLSource(src: Record<string, string[]>, isPrimary: boolean) {
  let ok = 0;
  let bad = 0;
  for (const [key, arr] of Object.entries(src)) {
    const { ocll, collGroup } = normalizeOCLL(key);
    for (const raw of arr) {
      const cands = splitAlgs(raw);
      for (const cand of cands) {
        const clean = stripTrailingU(stripLeadingU(cand));
        if (!clean) continue;
        const setup = CubeState.solvedCFOP().applyAlg(invertAlg(clean));
        if (!setup.isF2LSolved() || !setup.isLLEdgesOriented() || setup.isOLLSolved()) {
          bad++;
          continue;
        }
        const after = setup.clone().applyAlg(clean);
        if (!isSolvedModuloU(after)) {
          bad++;
          continue;
        }
        const canon = canonicalLLKey(setup, getZBLLSignature);
        if (!canon) {
          bad++;
          continue;
        }
        ok++;
        const existing = zbllByCanon.get(canon);
        if (!existing) {
          zbllByCanon.set(canon, { ocll, collGroup, algs: [clean] });
        } else {
          if (isPrimary && existing.collGroup === existing.ocll && collGroup !== ocll) {
            existing.collGroup = collGroup;
          }
          if (!existing.algs.includes(clean)) {
            existing.algs.push(clean);
          }
        }
      }
    }
  }
  console.log(`  ZBLL source ingested: ${ok} valid algs, ${bad} invalid/non-ZBLL`);
}

// Primary order: Jabari/Justin/Tao (world-class speedsolving), Juliette (world-record ZBLL sheet), Full, AlgDB
ingestZBLLSource(ctx.zbll_jabari_justin_tao, true);
ingestZBLLSource(ctx.zbll_juliette, false);
ingestZBLLSource(ctx.zbll_full, false);
ingestZBLLSource(ctx.algdbZBLL, false);

const zbllCases: ZBLLCaseEntry[] = [];
const perGroupCounter = new Map<string, number>();

const OCLL_ORDER = ['T', 'U', 'L', 'H', 'Pi', 'S', 'AS'];
const sortedEntries = Array.from(zbllByCanon.entries()).sort((a, b) => {
  const oa = OCLL_ORDER.indexOf(a[1].ocll);
  const ob = OCLL_ORDER.indexOf(b[1].ocll);
  if (oa !== ob) return oa - ob;
  return a[1].collGroup.localeCompare(b[1].collGroup);
});

for (const [canon, data] of sortedEntries) {
  const deduped = dedupAlgs(data.algs);
  // Prefer rotationless concise speedsolving alg among top primary algs
  const mainAlg = deduped[0];
  const setupState = CubeState.solvedCFOP().applyAlg(invertAlg(mainAlg));
  const idx = (perGroupCounter.get(data.collGroup) ?? 0) + 1;
  perGroupCounter.set(data.collGroup, idx);

  zbllCases.push({
    id: `ZBLL-${data.collGroup}-${idx}`,
    name: `ZBLL ${data.collGroup} #${idx}`,
    ocll: data.ocll,
    collGroup: data.collGroup,
    alg: mainAlg,
    alts: deduped.slice(1, 4),
    setup: simplifyAlg(invertAlg(mainAlg)),
    htm: countMoves(mainAlg).htm,
    sig: getZBLLSignature(setupState),
    canon,
  });
}

const zbllByOcll: Record<string, number> = {};
for (const z of zbllCases) zbllByOcll[z.ocll] = (zbllByOcll[z.ocll] ?? 0) + 1;
console.log(`ZBLL verified: ${zbllCases.length} / 472 distinct pure ZBLL cases (+ 21 PLL = ${zbllCases.length + pllCases.length} / 493)`, zbllByOcll);

// Write verified JSON databases
fs.writeFileSync(path.join(OUT_DIR, 'oll.json'), JSON.stringify(ollCases, null, 2));
fs.writeFileSync(path.join(OUT_DIR, 'pll.json'), JSON.stringify(pllCases, null, 2));
fs.writeFileSync(path.join(OUT_DIR, 'f2l.json'), JSON.stringify(f2lCases, null, 2));
fs.writeFileSync(path.join(OUT_DIR, 'coll.json'), JSON.stringify(collCases, null, 2));
fs.writeFileSync(path.join(OUT_DIR, 'wv.json'), JSON.stringify(wvCases, null, 2));
fs.writeFileSync(path.join(OUT_DIR, 'vhls.json'), JSON.stringify(vhlsCases, null, 2));
fs.writeFileSync(path.join(OUT_DIR, 'zbls.json'), JSON.stringify(zblsCases));
fs.writeFileSync(path.join(OUT_DIR, 'zbll.json'), JSON.stringify(zbllCases));

console.log('Successfully generated all verified JSON databases in src/data/!');
