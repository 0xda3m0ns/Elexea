import { describe, expect, it } from 'vitest';
import type { HistoryPoint } from '../data/telemetry';
import { buildSeries, downsample, smoothPath, smoothSegments, type SeriesPoint } from './chartSeries';

function reading(ts: number, overrides: Partial<HistoryPoint> = {}): HistoryPoint {
  return {
    key: String(ts),
    ts,
    cells: [0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6],
    total: 4.8,
    current_mA: 100,
    power_mW: 480,
    energy_mWh: 1000,
    temp_C: 27,
    ph: 8,
    ...overrides,
  };
}

describe('buildSeries', () => {
  it('sorts by time, skips missing values, and keeps the last duplicate timestamp', () => {
    const history = [
      reading(300, { temp_C: 28 }),
      reading(100, { temp_C: 26 }),
      reading(100, { temp_C: 26.5 }),
      reading(200, { temp_C: null }),
    ];
    expect(buildSeries(history, { kind: 'temp' })).toEqual([
      { ts: 100, value: 26.5 },
      { ts: 300, value: 28 },
    ]);
  });

  it('maps cell numbers from 1-based to the cells array', () => {
    const history = [reading(1, { cells: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8] })];
    expect(buildSeries(history, { kind: 'cell', cell: 3 })).toEqual([{ ts: 1, value: 0.3 }]);
  });

  it('returns an empty series for a metric the device never sent', () => {
    expect(buildSeries([reading(1, { ph: null })], { kind: 'ph' })).toEqual([]);
  });

  it('maps current, power, and energy to their readings', () => {
    const history = [reading(1, { current_mA: 125, power_mW: 600, energy_mWh: 1234 })];
    expect(buildSeries(history, { kind: 'current' })).toEqual([{ ts: 1, value: 125 }]);
    expect(buildSeries(history, { kind: 'power' })).toEqual([{ ts: 1, value: 600 }]);
    expect(buildSeries(history, { kind: 'energy' })).toEqual([{ ts: 1, value: 1234 }]);
  });
});

describe('downsample', () => {
  it('respects the point budget and keeps the first, last, and spikes', () => {
    const points: SeriesPoint[] = Array.from({ length: 1000 }, (_, index) => ({
      ts: index,
      value: index === 500 ? 1000 : index,
    }));
    const result = downsample(points, 100);
    expect(result.length).toBeLessThanOrEqual(102);
    expect(result[0]).toEqual(points[0]);
    expect(result[result.length - 1]).toEqual(points[points.length - 1]);
    expect(result.some(point => point.value === 1000)).toBe(true);
  });

  it('leaves short series untouched', () => {
    const points = [{ ts: 1, value: 1 }, { ts: 2, value: 2 }];
    expect(downsample(points, 100)).toBe(points);
  });
});

describe('smoothSegments', () => {
  it('does not overshoot between readings', () => {
    const points = [100, 100, 110, 108, 108, 120, 90].map((y, x) => ({ x: x * 10, y }));
    for (const segment of smoothSegments(points)) {
      const low = Math.min(segment.y0, segment.y3);
      const high = Math.max(segment.y0, segment.y3);
      expect(segment.y1).toBeGreaterThanOrEqual(low - 0.001);
      expect(segment.y1).toBeLessThanOrEqual(high + 0.001);
      expect(segment.y2).toBeGreaterThanOrEqual(low - 0.001);
      expect(segment.y2).toBeLessThanOrEqual(high + 0.001);
    }
  });

  it('returns no segments for fewer than two points', () => {
    expect(smoothSegments([{ x: 0, y: 0 }])).toEqual([]);
  });
});

describe('smoothPath', () => {
  it('handles empty and single-point input', () => {
    expect(smoothPath([])).toBe('');
    expect(smoothPath([{ x: 10, y: 20 }])).toBe('M10,20');
  });

  it('emits a move command followed by cubic segments', () => {
    const path = smoothPath([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }]);
    expect(path.startsWith('M0,0 ')).toBe(true);
    expect(path.match(/C/g)).toHaveLength(2);
  });
});
