import { PARAMETER_MAP, ParameterCode, QaqcStatus } from '../constants/prd';

export type TrafficLightStatus = 'GREEN' | 'YELLOW' | 'RED' | 'NO_DATA';

export interface ThresholdCheckInput {
  parameterCode: string;
  value?: number | null;
  textValue?: string | null;
  minValue?: number | null;
  maxValue?: number | null;
  exclusiveMax?: boolean;
  textRule?: string | null;
}

export function evaluateCompliance(input: ThresholdCheckInput): boolean {
  const def = PARAMETER_MAP[input.parameterCode];
  const minVal = input.minValue !== undefined ? input.minValue : def?.minValue ?? null;
  const maxVal = input.maxValue !== undefined ? input.maxValue : def?.maxValue ?? null;
  const exclusiveMax = input.exclusiveMax ?? def?.exclusiveMax ?? false;
  const textRule = input.textRule !== undefined ? input.textRule : def?.textRule ?? null;

  if (textRule) {
    if (!input.textValue) return false;
    const normalized = input.textValue.trim().toLowerCase();
    return (
      normalized === textRule.toLowerCase() ||
      normalized === 'không mùi lạ' ||
      normalized === 'đạt' ||
      normalized === 'khong co mui la'
    );
  }

  if (input.value === null || input.value === undefined || Number.isNaN(input.value)) {
    return false;
  }

  if (minVal !== null && input.value < minVal) {
    return false;
  }
  if (maxVal !== null) {
    if (exclusiveMax) {
      if (input.value >= maxVal) return false;
    } else {
      if (input.value > maxVal) return false;
    }
  }
  return true;
}

export interface WqciRecordInput {
  parameterCode: string;
  qaqcStatus: string;
  isCompliant: boolean;
}

export interface WqciResult {
  score: number | null;
  weightedScore: number | null;
  validCount: number;
  compliantCount: number;
  excludedCount: number;
  status: TrafficLightStatus;
}

/**
 * K1 – WQCI:
 * - Chỉ tính bản ghi QA/QC hợp lệ (VALID).
 * - Thiếu dữ liệu (validCount === 0) => score = null, status = NO_DATA ("Không đủ dữ liệu").
 * - Xanh >= 98%, Vàng 95% đến < 98%, Đỏ < 95%.
 * - Đồng thời tính điểm có trọng số đề xuất (vi sinh: 3; pH/clo dư/độ đục: 2; nhóm A còn lại: 1).
 */
export function calculateWqci(records: WqciRecordInput[]): WqciResult {
  let validCount = 0;
  let compliantCount = 0;
  let excludedCount = 0;
  let totalWeight = 0;
  let compliantWeight = 0;

  for (const r of records) {
    if (r.qaqcStatus !== QaqcStatus.VALID) {
      excludedCount++;
      continue;
    }
    const weight = PARAMETER_MAP[r.parameterCode]?.wqciWeight ?? 1;
    validCount++;
    totalWeight += weight;
    if (r.isCompliant) {
      compliantCount++;
      compliantWeight += weight;
    }
  }

  if (validCount === 0) {
    return {
      score: null,
      weightedScore: null,
      validCount: 0,
      compliantCount: 0,
      excludedCount,
      status: 'NO_DATA',
    };
  }

  const score = Number(((compliantCount / validCount) * 100).toFixed(2));
  const weightedScore = Number(((compliantWeight / totalWeight) * 100).toFixed(2));
  const status = getWqciStatus(score);

  return {
    score,
    weightedScore,
    validCount,
    compliantCount,
    excludedCount,
    status,
  };
}

export function getWqciStatus(score: number | null): TrafficLightStatus {
  if (score === null || Number.isNaN(score)) return 'NO_DATA';
  if (score >= 98) return 'GREEN';
  if (score >= 95) return 'YELLOW';
  return 'RED';
}

export function getUptimeStatus(uptimePercent: number | null): TrafficLightStatus {
  if (uptimePercent === null || Number.isNaN(uptimePercent)) return 'NO_DATA';
  if (uptimePercent >= 95) return 'GREEN';
  if (uptimePercent >= 85) return 'YELLOW';
  return 'RED';
}

/**
 * Chuẩn hóa MTTR (giờ) về thang 0-100:
 * <= 2 giờ => 100 điểm; >= 48 giờ => 0 điểm; 24 giờ (ngưỡng đỏ nhóm A) => ~50 điểm.
 */
export function normalizeMttrScore(mttrHours: number | null): number {
  if (mttrHours === null || mttrHours <= 0) return 100;
  if (mttrHours <= 2) return 100;
  if (mttrHours >= 48) return 0;
  return Number((100 - ((mttrHours - 2) / 46) * 100).toFixed(1));
}

/**
 * Chuẩn hóa K8 (tỷ lệ mẫu tự báo cáo lệch > 2x sai số thiết bị) về thang 0-100:
 * 0% lệch => 100 điểm; >= 50% lệch => 0 điểm.
 */
export function normalizeK8Score(discrepancyRatePercent: number | null): number {
  if (discrepancyRatePercent === null || discrepancyRatePercent <= 0) return 100;
  if (discrepancyRatePercent >= 50) return 0;
  return Number((100 - discrepancyRatePercent * 2).toFixed(1));
}

export interface UtilityRankingInput {
  k1Wqci: number | null;
  k4MttrHours: number | null;
  k7ObligationPercent: number;
  k8DiscrepancyRatePercent: number | null;
}

/**
 * Điểm xếp hạng đề xuất (PRD mục 3.2):
 * 50% K1 + 20% K4 + 20% K7 + 10% K8 (thang 0-100)
 */
export function calculateUtilityRankingScore(input: UtilityRankingInput): {
  totalScore: number;
  k1Component: number;
  k4Score: number;
  k7Score: number;
  k8Score: number;
} {
  const k1Score = input.k1Wqci ?? 0;
  const k4Score = normalizeMttrScore(input.k4MttrHours);
  const k7Score = Math.max(0, Math.min(100, input.k7ObligationPercent));
  const k8Score = normalizeK8Score(input.k8DiscrepancyRatePercent);

  const totalScore = Number(
    (0.5 * k1Score + 0.2 * k4Score + 0.2 * k7Score + 0.1 * k8Score).toFixed(1),
  );

  return {
    totalScore,
    k1Component: Number(k1Score.toFixed(1)),
    k4Score,
    k7Score: Number(k7Score.toFixed(1)),
    k8Score,
  };
}

export function isMicrobiologyParameter(code: string): boolean {
  return code === ParameterCode.TOTAL_COLIFORM || code === ParameterCode.ECOLI;
}

export function isK8Discrepancy(
  parameterCode: string,
  independentValue: number,
  selfReportedValue: number,
  customErrorMargin?: number | null,
): { absDiff: number; limit: number | null; isWarning: boolean } {
  const margin = customErrorMargin ?? PARAMETER_MAP[parameterCode]?.deviceErrorMargin ?? null;
  const absDiff = Number(Math.abs(independentValue - selfReportedValue).toFixed(4));
  if (margin === null) {
    return { absDiff, limit: null, isWarning: false };
  }
  const limit = Number((2 * margin).toFixed(4));
  return { absDiff, limit, isWarning: absDiff > limit };
}
