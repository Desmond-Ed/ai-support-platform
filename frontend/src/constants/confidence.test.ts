import { describe, expect, it } from 'vitest';
import { CONFIDENCE_THRESHOLDS, getConfidenceBand } from './confidence';

describe('getConfidenceBand', () => {
  it('returns null for null, undefined, and NaN', () => {
    expect(getConfidenceBand(null)).toBeNull();
    expect(getConfidenceBand(undefined)).toBeNull();
    expect(getConfidenceBand(Number.NaN)).toBeNull();
  });

  it('maps boundary values using CONFIDENCE_THRESHOLDS', () => {
    expect(getConfidenceBand(0)).toBe('Low');
    expect(getConfidenceBand(CONFIDENCE_THRESHOLDS.MEDIUM - 0.01)).toBe('Low');
    expect(getConfidenceBand(CONFIDENCE_THRESHOLDS.MEDIUM)).toBe('Medium');
    expect(getConfidenceBand(CONFIDENCE_THRESHOLDS.HIGH - 0.01)).toBe('Medium');
    expect(getConfidenceBand(CONFIDENCE_THRESHOLDS.HIGH)).toBe('High');
    expect(getConfidenceBand(1)).toBe('High');
  });
});
