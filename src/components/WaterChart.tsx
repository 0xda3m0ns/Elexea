import { useMemo } from 'react';
import LineChart, { type NormalBand } from './LineChart';
import { buildSeries, type SeriesKey, type TimeRange } from './chartSeries';
import type { HistoryPoint } from '../data/telemetry';

export type WaterMetric = 'temp' | 'ph';

interface WaterMetricConfig {
  key: SeriesKey;
  label: string;
  unit: string;
  digits: number;
  color: string;
  minSpan: number;
  band: NormalBand;
  axisTitle: string;
  emptyText: string;
}

/** Temperature and pH share one chart; only the series, unit, and reference band change. */
export const waterMetricConfig: Record<WaterMetric, WaterMetricConfig> = {
  temp: {
    key: { kind: 'temp' },
    label: 'Suhu air',
    unit: '°C',
    digits: 1,
    color: '#f97316',
    minSpan: 0.5,
    band: { from: 26, to: 31 },
    axisTitle: 'Suhu air (°C)',
    emptyText: 'Belum ada data suhu air pada rentang ini',
  },
  ph: {
    key: { kind: 'ph' },
    label: 'pH',
    unit: '',
    digits: 2,
    color: '#3b82f6',
    minSpan: 0.2,
    band: { from: 7.5, to: 8.4 },
    axisTitle: 'pH',
    emptyText: 'Belum ada data pH pada rentang ini',
  },
};

export default function WaterChart({ metric, history, range, stale = false }: {
  metric: WaterMetric;
  history: HistoryPoint[];
  range: TimeRange;
  stale?: boolean;
}) {
  const config = waterMetricConfig[metric];
  const values = useMemo(() => buildSeries(history, config.key), [history, config.key]);

  return (
    <LineChart
      title={config.label}
      series={[{ id: metric, label: config.label, color: config.color, values }]}
      range={range}
      unit={config.unit}
      unitSpace={metric === 'temp'}
      digits={config.digits}
      minSpan={config.minSpan}
      band={config.band}
      stale={stale}
      showLegend={false}
      yAxisTitle={config.axisTitle}
      emptyText={config.emptyText}
    />
  );
}
