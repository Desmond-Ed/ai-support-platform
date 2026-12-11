export type ConfidenceBand = 'Low' | 'Medium' | 'High';

export const CONFIDENCE_THRESHOLDS = {
  HIGH: 0.8,
  MEDIUM: 0.5,
} as const;

export function getConfidenceBand(score: number | null | undefined): ConfidenceBand | null {
  if (typeof score !== 'number' || Number.isNaN(score)) return null;
  if (score >= CONFIDENCE_THRESHOLDS.HIGH) return 'High';
  if (score >= CONFIDENCE_THRESHOLDS.MEDIUM) return 'Medium';
  return 'Low';
}
