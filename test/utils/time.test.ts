import { describe, expect, it } from 'vitest';
import { toUtcTimestamp } from '../../src/index.js';

describe('toUtcTimestamp', () => {
  it('formats as YYYYMMDD-HH:MM:SS.sss in UTC with zero padding', () => {
    expect(toUtcTimestamp(new Date(Date.UTC(2026, 0, 2, 3, 4, 5, 7)))).toBe(
      '20260102-03:04:05.007',
    );
    expect(toUtcTimestamp(new Date(Date.UTC(2026, 11, 31, 23, 59, 59, 999)))).toBe(
      '20261231-23:59:59.999',
    );
  });

  it('defaults to now', () => {
    expect(toUtcTimestamp()).toMatch(/^\d{8}-\d{2}:\d{2}:\d{2}\.\d{3}$/);
  });
});
