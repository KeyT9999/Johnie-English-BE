export interface GradeLevelMeta {
  code: GradeLevelCode;
  label: string;
  group: 'TIEU_HOC' | 'THCS' | 'THPT' | 'CHUNG_CHI';
  groupLabel: string;
  order: number;
}

export const GRADE_LEVELS = [
  { code: 'LOP_1', label: 'Lớp 1', group: 'TIEU_HOC', groupLabel: 'Tiểu học', order: 1 },
  { code: 'LOP_2', label: 'Lớp 2', group: 'TIEU_HOC', groupLabel: 'Tiểu học', order: 2 },
  { code: 'LOP_3', label: 'Lớp 3', group: 'TIEU_HOC', groupLabel: 'Tiểu học', order: 3 },
  { code: 'LOP_4', label: 'Lớp 4', group: 'TIEU_HOC', groupLabel: 'Tiểu học', order: 4 },
  { code: 'LOP_5', label: 'Lớp 5', group: 'TIEU_HOC', groupLabel: 'Tiểu học', order: 5 },
  { code: 'LOP_6', label: 'Lớp 6', group: 'THCS', groupLabel: 'THCS', order: 6 },
  { code: 'LOP_7', label: 'Lớp 7', group: 'THCS', groupLabel: 'THCS', order: 7 },
  { code: 'LOP_8', label: 'Lớp 8', group: 'THCS', groupLabel: 'THCS', order: 8 },
  { code: 'LOP_9', label: 'Lớp 9', group: 'THCS', groupLabel: 'THCS', order: 9 },
  { code: 'LOP_10', label: 'Lớp 10', group: 'THPT', groupLabel: 'THPT', order: 10 },
  { code: 'LOP_11', label: 'Lớp 11', group: 'THPT', groupLabel: 'THPT', order: 11 },
  { code: 'LOP_12', label: 'Lớp 12', group: 'THPT', groupLabel: 'THPT', order: 12 },
  { code: 'CAMBRIDGE', label: 'Cambridge', group: 'CHUNG_CHI', groupLabel: 'Chứng chỉ quốc tế', order: 13 },
  { code: 'IELTS_60', label: 'IELTS 6.0+', group: 'CHUNG_CHI', groupLabel: 'Chứng chỉ quốc tế', order: 14 },
  { code: 'IELTS_70', label: 'IELTS 7.0+', group: 'CHUNG_CHI', groupLabel: 'Chứng chỉ quốc tế', order: 15 },
] as const;

export type GradeLevelCode = (typeof GRADE_LEVELS)[number]['code'];

export const GRADE_LEVEL_CODES = GRADE_LEVELS.map((g) => g.code) as [
  GradeLevelCode,
  ...GradeLevelCode[],
];

export function getGradeMeta(code: string): GradeLevelMeta | undefined {
  return GRADE_LEVELS.find((g) => g.code === code);
}
