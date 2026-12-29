export type ColorCode = 'W' | 'Y' | 'G' | 'B' | 'R' | 'O';
export type FaceName = 'U' | 'R' | 'F' | 'D' | 'L' | 'B';

export interface ColorMeta {
  code: ColorCode;
  nameVi: string;
  nameEn: string;
  hex: string;
  darkHex: string;
  textClass: string;
  opposite: ColorCode;
}

export const COLORS: Record<ColorCode, ColorMeta> = {
  W: {
    code: 'W',
    nameVi: 'Trắng',
    nameEn: 'White',
    hex: '#f8fafc',
    darkHex: '#cbd5e1',
    textClass: 'text-slate-900',
    opposite: 'Y',
  },
  Y: {
    code: 'Y',
    nameVi: 'Vàng',
    nameEn: 'Yellow',
    hex: '#facc15',
    darkHex: '#ca8a04',
    textClass: 'text-slate-950',
    opposite: 'W',
  },
  G: {
    code: 'G',
    nameVi: 'Xanh lá',
    nameEn: 'Green',
    hex: '#22c55e',
    darkHex: '#15803d',
    textClass: 'text-slate-950',
    opposite: 'B',
  },
  B: {
    code: 'B',
    nameVi: 'Xanh dương',
    nameEn: 'Blue',
    hex: '#2563eb',
    darkHex: '#1d4ed8',
    textClass: 'text-white',
    opposite: 'G',
  },
  R: {
    code: 'R',
    nameVi: 'Đỏ',
    nameEn: 'Red',
    hex: '#ef4444',
    darkHex: '#b91c1c',
    textClass: 'text-white',
    opposite: 'O',
  },
  O: {
    code: 'O',
    nameVi: 'Cam',
    nameEn: 'Orange',
    hex: '#f97316',
    darkHex: '#c2410c',
    textClass: 'text-slate-950',
    opposite: 'R',
  },
};

export const FACE_NAMES: FaceName[] = ['U', 'R', 'F', 'D', 'L', 'B'];

/**
 * Standard CFOP orientation (Yellow on U, White on D, Green on F).
 * Geometrically valid WCA right-handed scheme (z2 from WCA U=W, F=G, R=R):
 * U=Y, R=O, F=G, D=W, L=R, B=B.
 */
export const CFOP_DEFAULT_CENTERS: Record<FaceName, ColorCode> = {
  U: 'Y',
  R: 'O',
  F: 'G',
  D: 'W',
  L: 'R',
  B: 'B',
};

/**
 * Standard WCA scrambling orientation (White on U, Green on F, Red on R).
 */
export const WCA_CENTERS: Record<FaceName, ColorCode> = {
  U: 'W',
  R: 'R',
  F: 'G',
  D: 'Y',
  L: 'O',
  B: 'B',
};

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  colorCounts: Record<ColorCode, number>;
}
