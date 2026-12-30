export const WRM_V11_SIZE_MM = 55.5;
export const WRM_V11_NAME = 'MoYu WeiLong WRM V11';
/** 3×3 cube spans 3.0 Three.js units = 55.5 mm (1 cubie pitch = 1.0 unit = 18.5 mm) */
export const MM_TO_THREE = 3.0 / WRM_V11_SIZE_MM;

export type HandSizePresetId = 'xs' | 's' | 'm' | 'l' | 'xl' | 'custom';

export interface HandDimensionsMm {
  preset: HandSizePresetId;
  /** Total hand length: wrist crease to tip of middle finger (mm) */
  lengthMm: number;
  /** Palm breadth across MCP knuckles (mm) */
  widthMm: number;
}

export interface HandSizePreset {
  id: Exclude<HandSizePresetId, 'custom'>;
  shortLabel: string;
  labelVi: string;
  lengthMm: number;
  widthMm: number;
  descVi: string;
}

/**
 * Anthropometric hand presets (NASA / ANSUR II / Asian adult averages) scaled directly
 * against a 55.5 mm MoYu WeiLong WRM V11 flagship 3×3 speedcube.
 */
export const HAND_SIZE_PRESETS: HandSizePreset[] = [
  {
    id: 'xs',
    shortLabel: 'XS',
    labelVi: 'XS · Nhỏ',
    lengthMm: 155,
    widthMm: 71,
    descVi: 'Thiếu niên / bàn tay nhỏ (155 × 71 mm)',
  },
  {
    id: 's',
    shortLabel: 'S',
    labelVi: 'S · Gọn',
    lengthMm: 170,
    widthMm: 77,
    descVi: 'Nữ / tay thon gọn (170 × 77 mm)',
  },
  {
    id: 'm',
    shortLabel: 'M (TB)',
    labelVi: 'M · Trung bình',
    lengthMm: 183,
    widthMm: 83,
    descVi: 'TB người lớn VN / Châu Á (183 × 83 mm)',
  },
  {
    id: 'l',
    shortLabel: 'L',
    labelVi: 'L · Lớn',
    lengthMm: 196,
    widthMm: 89,
    descVi: 'Nam tay lớn / TB Âu-Mỹ (196 × 89 mm)',
  },
  {
    id: 'xl',
    shortLabel: 'XL',
    labelVi: 'XL · Rất to',
    lengthMm: 212,
    widthMm: 96,
    descVi: 'Bàn tay rất to cỡ Max Park (212 × 96 mm)',
  },
];

export const DEFAULT_HAND_DIMENSIONS: HandDimensionsMm = {
  preset: 'm',
  lengthMm: 183,
  widthMm: 83,
};

export function clampHandDimensions(lengthMm: number, widthMm: number): { lengthMm: number; widthMm: number } {
  const safeL = Math.round(Math.max(135, Math.min(235, Number.isFinite(lengthMm) ? lengthMm : 183)));
  const safeW = Math.round(Math.max(60, Math.min(115, Number.isFinite(widthMm) ? widthMm : Math.round(safeL * 0.454))));
  return { lengthMm: safeL, widthMm: safeW };
}

export function estimatePalmWidthMm(lengthMm: number): number {
  return Math.round(Math.max(60, Math.min(115, lengthMm * 0.454)));
}

export function getHandFitAdviceVi(dim: HandDimensionsMm): { ratioLabel: string; tipVi: string } {
  const ratio = dim.lengthMm / WRM_V11_SIZE_MM;
  const ratioLabel = `${ratio.toFixed(2)}× WRM V11`;
  if (dim.lengthMm <= 162) {
    return {
      ratioLabel,
      tipVi: `Tay gọn (${dim.lengthMm}mm) cầm WRM V11 (55.5mm): nên tận dụng Push U/U' và Wide f để giữ Home Grip khỏi phải với ngón trỏ quá xa.`,
    };
  }
  if (dim.lengthMm <= 176) {
    return {
      ratioLabel,
      tipVi: `Tay vừa gọn (${dim.lengthMm}mm) ôm rất khít WRM V11 (55.5mm): siêu hợp Double-Flick U2/D2 và nhịp Rolling tốc độ cao.`,
    };
  }
  if (dim.lengthMm <= 192) {
    return {
      ratioLabel,
      tipVi: `Tỷ lệ vàng (${dim.lengthMm}mm vs 55.5mm): ngón trỏ & áp út ôm tự nhiên các góc sau UBR/DBL, triển khai mượt cả Push U, Pinch U lẫn RUD kép.`,
    };
  }
  return {
    ratioLabel,
    tipVi: `Tay lớn (${dim.lengthMm}mm) so với WRM V11 (55.5mm): giữ khớp ngón cong thoáng để tránh chạm góc U/D, rất lợi thế cho M2/U2 kép & xoay 2-Gen siêu nhanh!`,
  };
}
