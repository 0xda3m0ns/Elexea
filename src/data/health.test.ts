import { describe, expect, it } from 'vitest';
import { evaluateCells, HEALTH_CFG } from './health';
import { CELL_COUNT, type Feed, type HistoryPoint } from './telemetry';

const STEP = 10 * 60;
const HOURS = 25;

function history(values: number[]): HistoryPoint[] {
  return values.map((value, index) => ({
    key: String(index),
    ts: index * STEP,
    cells: Array(CELL_COUNT).fill(value),
    total: value * CELL_COUNT,
    current_mA: null,
    power_mW: null,
    energy_mWh: null,
    temp_C: null,
    ph: null,
  }));
}

function feed(points: HistoryPoint[]): Feed {
  return { state: 'live', error: null, latest: points[points.length - 1], history: points, maintenance: [] };
}

const count = (HOURS * 3600) / STEP + 1;
const normal = Array.from({ length: count }, () => 0.60);
const lowAbsolute = normal.map((value, index) => index * STEP >= 3600 ? 0.39 : value);
const warnAbsolute = normal.map((value, index) => {
  const elapsed = index * STEP;
  if (elapsed >= 3600 && elapsed < (HOURS - 6) * 3600) return 0.55;
  return elapsed >= (HOURS - 6) * 3600 ? 0.44 : value;
});
const lowRelative = normal.map((value, index) => index * STEP >= 3600 ? 0.41 : value);

describe('cell health thresholds', () => {
  it('keeps a stable cell normal', () => {
    const [cell] = evaluateCells(feed(history(normal)));
    expect(cell.status).toBe('normal');
  });

  it('warns after a low absolute reading persists for the warning window', () => {
    const [cell] = evaluateCells(feed(history(warnAbsolute)));
    expect(cell.voltage).toBeCloseTo(0.44);
    expect(HEALTH_CFG.warnHoldMinutes).toBe(360);
    expect(cell.status).toBe('waspada');
  });

  it('flags replacement after a critical absolute reading persists for a day', () => {
    const [cell] = evaluateCells(feed(history(lowAbsolute)));
    expect(cell.status).toBe('ganti');
    expect(cell.reason).toContain('0,40 V');
  });

  it('flags replacement after a relative drop persists for a day', () => {
    const [cell] = evaluateCells(feed(history(lowRelative)));
    expect(cell.status).toBe('ganti');
    expect(cell.dropPct).toBeGreaterThan(30);
  });

  it('warns, unconfirmed, when a low reading has too little history to prove it persisted', () => {
    const points = history([0.60, 0.60, 0.30, 0.30]);
    const [cell] = evaluateCells(feed(points));
    expect(cell.status).toBe('waspada');
    expect(cell.confirmed).toBe(false);
    expect(cell.reason).toContain('data belum cukup');
  });

  it('keeps a short but healthy history normal', () => {
    const [cell] = evaluateCells(feed(history([0.60, 0.61, 0.60])));
    expect(cell.status).toBe('normal');
    expect(cell.confirmed).toBe(true);
  });

  it('flags a negative reading as a sensor fault, not a healthy cell', () => {
    const points = history(normal);
    const last = points[points.length - 1];
    points[points.length - 1] = { ...last, cells: last.cells.map((value, index) => index === 2 ? -1.09 : value) };
    const cells = evaluateCells(feed(points));
    expect(cells[2].status).toBe('sensor');
    expect(cells[2].latest).toBeCloseTo(-1.09);
    expect(cells[2].reason).toContain('negatif');
    expect(cells[0].status).toBe('normal');
  });
});
