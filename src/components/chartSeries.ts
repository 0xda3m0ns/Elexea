import type { HistoryPoint } from '../data/telemetry';

export type TimeRange = '1m' | '5m' | '1h' | '24h' | '7d';

export const RANGE_SECONDS: Record<TimeRange, number> = { '1m': 60, '5m': 300, '1h': 3600, '24h': 86400, '7d': 604800 };
export const RANGE_LABELS: Record<TimeRange, string> = { '1m': '1 menit', '5m': '5 menit', '1h': '1 jam', '24h': '24 jam', '7d': '7 hari' };

/** Which reading a chart line should plot. Cell numbers are 1-based, like the UI. */
export type SeriesKey =
  | { kind: 'cell'; cell: number }
  | { kind: 'temp' }
  | { kind: 'ph' }
  | { kind: 'current' }
  | { kind: 'power' }
  | { kind: 'energy' };

export interface SeriesPoint {
  ts: number;
  value: number;
}

export interface PixelPoint {
  x: number;
  y: number;
}

export interface CubicSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  x3: number;
  y3: number;
}

function valueFor(point: HistoryPoint, key: SeriesKey): number | null {
  let raw: number | null | undefined;
  switch (key.kind) {
    case 'cell': raw = point.cells[key.cell - 1]; break;
    case 'temp': raw = point.temp_C; break;
    case 'ph': raw = point.ph; break;
    case 'current': raw = point.current_mA; break;
    case 'power': raw = point.power_mW; break;
    case 'energy': raw = point.energy_mWh; break;
  }
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

/**
 * Readings for one line, oldest first. Missing values are skipped (the line joins the points
 * around the gap) and duplicate timestamps keep the last reading.
 */
export function buildSeries(history: HistoryPoint[], key: SeriesKey): SeriesPoint[] {
  const sorted = [...history].sort((a, b) => a.ts - b.ts);
  const points: SeriesPoint[] = [];
  for (const point of sorted) {
    const value = valueFor(point, key);
    if (value === null) continue;
    const last = points[points.length - 1];
    if (last && last.ts === point.ts) last.value = value;
    else points.push({ ts: point.ts, value });
  }
  return points;
}

/**
 * Min/max decimation: keeps the first and last reading plus the extremes of every bucket, so
 * spikes survive even when a long history is squeezed into a few hundred pixels.
 */
export function downsample(points: SeriesPoint[], maxPoints: number): SeriesPoint[] {
  if (!Number.isFinite(maxPoints) || maxPoints < 3 || points.length <= maxPoints) return points;
  const buckets = Math.max(1, Math.floor((maxPoints - 2) / 2));
  const out: SeriesPoint[] = [points[0]];
  const bucketSize = (points.length - 2) / buckets;

  for (let bucket = 0; bucket < buckets; bucket += 1) {
    const start = Math.floor(1 + bucket * bucketSize);
    const end = Math.floor(1 + (bucket + 1) * bucketSize);
    if (start >= end) continue;
    let low = points[start];
    let high = points[start];
    for (let index = start + 1; index < end; index += 1) {
      if (points[index].value < low.value) low = points[index];
      if (points[index].value > high.value) high = points[index];
    }
    if (low.ts === high.ts) out.push(low);
    else if (low.ts < high.ts) out.push(low, high);
    else out.push(high, low);
  }

  const last = points[points.length - 1];
  if (out[out.length - 1].ts !== last.ts) out.push(last);
  return out;
}

/**
 * Monotone cubic segments (Fritsch–Carlson). The curve is smooth but never overshoots the
 * readings, which matters for pH and temperature where a fake peak would mislead.
 */
export function smoothSegments(points: PixelPoint[]): CubicSegment[] {
  // Strictly increasing x is required; drop duplicates or out-of-order points defensively.
  const ordered = points.filter((point, index) => index === 0 || point.x > points[index - 1].x);
  const n = ordered.length;
  if (n < 2) return [];

  const dx: number[] = [];
  const slope: number[] = [];
  for (let index = 0; index < n - 1; index += 1) {
    dx[index] = ordered[index + 1].x - ordered[index].x;
    slope[index] = (ordered[index + 1].y - ordered[index].y) / dx[index];
  }

  const tangent = new Array<number>(n);
  tangent[0] = slope[0];
  tangent[n - 1] = slope[n - 2];
  for (let index = 1; index < n - 1; index += 1) {
    if (slope[index - 1] * slope[index] <= 0) tangent[index] = 0;
    else {
      const common = dx[index - 1] + dx[index];
      tangent[index] = (3 * common) / ((common + dx[index]) / slope[index - 1] + (common + dx[index - 1]) / slope[index]);
    }
  }

  // Fritsch–Carlson limiter guarantees monotonicity on each segment (no overshoot).
  for (let index = 0; index < n - 1; index += 1) {
    if (slope[index] === 0) {
      tangent[index] = 0;
      tangent[index + 1] = 0;
      continue;
    }
    const alpha = tangent[index] / slope[index];
    const beta = tangent[index + 1] / slope[index];
    const magnitude = alpha * alpha + beta * beta;
    if (magnitude > 9) {
      const tau = 3 / Math.sqrt(magnitude);
      tangent[index] = tau * alpha * slope[index];
      tangent[index + 1] = tau * beta * slope[index];
    }
  }

  return Array.from({ length: n - 1 }, (_, index) => {
    const h = dx[index];
    return {
      x0: ordered[index].x,
      y0: ordered[index].y,
      x1: ordered[index].x + h / 3,
      y1: ordered[index].y + (tangent[index] * h) / 3,
      x2: ordered[index + 1].x - h / 3,
      y2: ordered[index + 1].y - (tangent[index + 1] * h) / 3,
      x3: ordered[index + 1].x,
      y3: ordered[index + 1].y,
    };
  });
}

const round = (value: number) => Math.round(value * 100) / 100;

/** SVG path for the smooth line; a single point becomes a move command the caller can dot. */
export function smoothPath(points: PixelPoint[]): string {
  if (!points.length) return '';
  if (points.length === 1) return `M${round(points[0].x)},${round(points[0].y)}`;
  const segments = smoothSegments(points);
  if (!segments.length) return `M${round(points[0].x)},${round(points[0].y)}`;
  return `M${round(segments[0].x0)},${round(segments[0].y0)} ${segments
    .map(segment => `C${round(segment.x1)},${round(segment.y1)} ${round(segment.x2)},${round(segment.y2)} ${round(segment.x3)},${round(segment.y3)}`)
    .join(' ')}`;
}
