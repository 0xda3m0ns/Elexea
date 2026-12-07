import { useMemo, useRef } from 'react';
import { CELL_IDS, type CellId } from './cells';
import type { Feed, HistoryPoint, MaintenanceRecord } from './telemetry';

export const HEALTH_CFG = {
  warnAbs: 0.45,
  replaceAbs: 0.40,
  warnDrop: 0.20,
  replaceDrop: 0.30,
  peerDrop: 0.15,
  peerReplaceDrop: 0.25,
  warnHoldMinutes: 6 * 60,
  replaceHoldMinutes: 24 * 60,
  smoothN: 15,
  slopeWindowHours: 6,
  slopeMinPoints: 10,
  slopeMinSpanHours: 3,
  slopeWarn: -20,
  recoverDrop: 0.10,
};

export type HealthStatus = 'normal' | 'waspada' | 'ganti' | 'sensor' | 'unknown';

export const healthLabels: Record<HealthStatus, string> = {
  normal: 'Normal',
  waspada: 'Waspada',
  ganti: 'Ganti',
  sensor: 'Cek sensor',
  unknown: '—',
};

export interface CellHealth {
  id: CellId;
  /** Median of the last readings; the value the status is based on. */
  voltage: number | null;
  /** Most recent raw reading. */
  latest: number | null;
  baseline: number | null;
  dropPct: number | null;
  peerPct: number | null;
  slope: number | null;
  status: HealthStatus;
  recommendation: string | null;
  reason: string | null;
  lastMaintenance: number | null;
  /** False when a threshold is crossed but there is not enough history to confirm it persisted. */
  confirmed: boolean;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function seriesFor(history: HistoryPoint[], cell: number): { ts: number; value: number }[] {
  return history
    .map(point => ({ ts: point.ts, value: point.cells[cell - 1] }))
    .filter((point): point is { ts: number; value: number } => typeof point.value === 'number')
    .sort((a, b) => a.ts - b.ts);
}

function baselineFor(series: { ts: number; value: number }[], resetAt: number | null): number | null {
  if (!series.length) return null;
  const start = resetAt ?? series[0].ts;
  const window = series.filter(point => point.ts >= start && point.ts <= start + 3600).map(point => point.value);
  if (window.length) return median(window);
  const afterReset = series.filter(point => point.ts >= start).map(point => point.value);
  if (afterReset.length) return median(afterReset);
  return median(series.slice(-HEALTH_CFG.smoothN).map(point => point.value));
}

function slopeFor(series: { ts: number; value: number }[], now: number): number | null {
  const cutoff = now - HEALTH_CFG.slopeWindowHours * 3600;
  const window = series.filter(point => point.ts >= cutoff);
  if (window.length < HEALTH_CFG.slopeMinPoints) return null;
  const spanHours = (window[window.length - 1].ts - window[0].ts) / 3600;
  if (spanHours < HEALTH_CFG.slopeMinSpanHours) return null;
  const t0 = window[0].ts;
  const xs = window.map(point => (point.ts - t0) / 3600);
  const ys = window.map(point => point.value * 1000);
  const meanX = xs.reduce((sum, value) => sum + value, 0) / xs.length;
  const meanY = ys.reduce((sum, value) => sum + value, 0) / ys.length;
  let numerator = 0;
  let denominator = 0;
  for (let index = 0; index < xs.length; index += 1) {
    numerator += (xs[index] - meanX) * (ys[index] - meanY);
    denominator += (xs[index] - meanX) ** 2;
  }
  return denominator ? numerator / denominator : null;
}

type Held = 'yes' | 'no' | 'insufficient';

function held(series: { ts: number; value: number }[], now: number, minutes: number, predicate: (value: number) => boolean, since: number | null = null): Held {
  const cutoff = Math.max(now - minutes * 60, since ?? Number.NEGATIVE_INFINITY);
  const window = series.filter(point => point.ts >= cutoff);
  if (window.length < 2) return 'insufficient';
  const spanMinutes = (window[window.length - 1].ts - window[0].ts) / 60;
  if (spanMinutes < minutes * 0.8) return 'insufficient';
  const matching = window.filter(point => predicate(point.value)).length;
  return matching >= window.length * 0.8 ? 'yes' : 'no';
}

function lastTimes(records: MaintenanceRecord[], cell: number): { baselineAt: number | null; replacedAt: number | null } {
  const mine = records.filter(record => record.cell === cell);
  return {
    baselineAt: mine.reduce<number | null>((latest, record) => latest === null || record.ts > latest ? record.ts : latest, null),
    replacedAt: mine
      .filter(record => record.type !== 'baseline')
      .reduce<number | null>((latest, record) => latest === null || record.ts > latest ? record.ts : latest, null),
  };
}

function formatThreshold(value: number): string {
  return `${value.toFixed(2).replace('.', ',')} V`;
}

export function evaluateCells(feed: Feed, previous: Partial<Record<number, HealthStatus>> = {}): CellHealth[] {
  const history = [...(feed.history ?? [])].sort((a, b) => a.ts - b.ts);
  const now = feed.latest?.ts ?? history[history.length - 1]?.ts ?? Math.floor(Date.now() / 1000);
  const series = new Map(CELL_IDS.map(id => [id, seriesFor(history, id)]));

  const smoothed = new Map<number, number | null>();
  for (const id of CELL_IDS) {
    const values = series.get(id)!.slice(-HEALTH_CFG.smoothN).map(point => point.value);
    smoothed.set(id, median(values));
  }
  const peerMedian = median([...smoothed.values()].filter((value): value is number => value !== null && value > 0));

  return CELL_IDS.map((id) => {
    const points = series.get(id)!;
    const value = smoothed.get(id) ?? null;
    const { baselineAt, replacedAt } = lastTimes(feed.maintenance ?? [], id);
    const baseline = baselineFor(points, baselineAt);
    const slope = slopeFor(points, now);
    const raw = feed.latest?.cells[id - 1];
    const latest = typeof raw === 'number' && Number.isFinite(raw) ? raw : points[points.length - 1]?.value ?? null;
    const lastMaintenance = replacedAt ?? baselineAt;

    // A cell in this pack cannot produce a negative voltage; treat it as a wiring/sensor fault, not as a healthy cell.
    if ((latest !== null && latest < 0) || (value !== null && value < 0)) {
      const shown = latest !== null && latest < 0 ? latest : value!;
      return {
        id, voltage: value, latest, baseline, dropPct: null, peerPct: null, slope,
        status: 'sensor',
        recommendation: 'Periksa kabel tap dan sensor ADC',
        reason: `Pembacaan negatif (${formatThreshold(shown)}); tidak mungkin dari sel yang sehat`,
        lastMaintenance, confirmed: true,
      };
    }

    if (value === null || baseline === null || baseline <= 0) {
      return {
        id, voltage: value, latest, baseline, dropPct: null, peerPct: null, slope,
        status: 'unknown', recommendation: null, reason: null,
        lastMaintenance, confirmed: true,
      };
    }

    const drop = (baseline - value) / baseline;
    const peer = peerMedian && peerMedian > 0 ? (peerMedian - value) / peerMedian : null;
    const steep = slope !== null && slope < HEALTH_CFG.slopeWarn;
    const lowAbs = value < HEALTH_CFG.warnAbs;
    const criticalAbs = value < HEALTH_CFG.replaceAbs;
    const dropWarn = drop > HEALTH_CFG.warnDrop;
    const dropReplace = drop > HEALTH_CFG.replaceDrop;
    const peerWarn = peer !== null && peer > HEALTH_CFG.peerDrop;
    const peerReplace = peer !== null && peer > HEALTH_CFG.peerReplaceDrop;
    const peerDropAt = (point: number) => peerMedian && peerMedian > 0 ? (peerMedian - point) / peerMedian : 0;
    const warnHeld = held(points, now, HEALTH_CFG.warnHoldMinutes, point => point < HEALTH_CFG.warnAbs || (baseline - point) / baseline > HEALTH_CFG.warnDrop || peerDropAt(point) > HEALTH_CFG.peerDrop, baselineAt);
    const replaceHeld = held(points, now, HEALTH_CFG.replaceHoldMinutes, point => point < HEALTH_CFG.replaceAbs || (baseline - point) / baseline > HEALTH_CFG.replaceDrop || peerDropAt(point) > HEALTH_CFG.peerReplaceDrop, baselineAt);

    const warnNow = lowAbs || dropWarn || peerWarn;
    let status: HealthStatus = 'normal';
    let confirmed = true;
    if (replaceHeld === 'yes' && (criticalAbs || dropReplace || peerReplace)) {
      status = 'ganti';
    } else if (previous[id] === 'ganti' && warnNow) {
      status = 'ganti';
    } else if ((warnHeld === 'yes' && warnNow) || steep) {
      status = 'waspada';
    } else if (warnHeld === 'insufficient' && warnNow) {
      // Too little history to prove the drop persisted; warn instead of silently calling the cell healthy.
      status = 'waspada';
      confirmed = false;
    }

    let reason: string | null = null;
    if (criticalAbs) reason = `Median tegangan di bawah ${formatThreshold(HEALTH_CFG.replaceAbs)}`;
    else if (peerReplace) reason = `Lebih rendah ${Math.round(peer! * 100)}% dari median sel`;
    else if (dropReplace) reason = `Median tegangan turun ${Math.round(drop * 100)}% dari baseline`;
    else if (lowAbs) reason = `Median tegangan di bawah ${formatThreshold(HEALTH_CFG.warnAbs)}`;
    else if (dropWarn) reason = `Median tegangan turun ${Math.round(drop * 100)}% dari baseline`;
    else if (peerWarn) reason = `Lebih rendah ${Math.round(peer! * 100)}% dari median sel`;
    else if (steep) reason = `Turun cepat (${Math.round(slope!)} mV/jam)`;
    if (status === 'normal') reason = null;
    if (!confirmed && reason) reason += '; data belum cukup untuk memastikan';

    const recommendation = status === 'normal'
      ? null
      : steep ? 'Periksa / ganti elektroda'
        : peerWarn || peerReplace ? 'Periksa sel / ganti elektrolit'
          : 'Ganti elektrolit';

    return {
      id,
      voltage: value,
      latest,
      baseline,
      dropPct: drop * 100,
      peerPct: peer === null ? null : peer * 100,
      slope,
      status,
      recommendation,
      reason,
      lastMaintenance,
      confirmed,
    };
  });
}

export function useCellHealth(feed: Feed): CellHealth[] {
  const previous = useRef<Partial<Record<number, HealthStatus>>>({});
  return useMemo(() => {
    const result = evaluateCells(feed, previous.current);
    for (const cell of result) previous.current[cell.id] = cell.status;
    return result;
  }, [feed.latest, feed.history, feed.maintenance]);
}
