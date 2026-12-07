import { useMemo } from 'react';
import LineChart from './LineChart';
import { buildSeries, type SeriesKey, type TimeRange } from './chartSeries';
import type { HistoryPoint } from '../data/telemetry';

export type UsageMetric = 'current' | 'power' | 'energy';

interface UsageMetricConfig {
  key: SeriesKey;
  label: string;
  unit: string;
  digits: number;
  color: string;
  minSpan: number;
  axisTitle: string;
  emptyText: string;
}

/** Current, power, and energy share one single-series chart; only the reading and unit change. */
export const usageMetricConfig: Record<UsageMetric, UsageMetricConfig> = {
  current: {
    key: { kind: 'current' },
    label: 'Arus',
    unit: 'mA',
    digits: 1,
    color: '#06b6d4',
    minSpan: 1,
    axisTitle: 'Arus (mA)',
    emptyText: 'Belum ada data arus pada rentang ini',
  },
  power: {
    key: { kind: 'power' },
    label: 'Daya',
    unit: 'mW',
    digits: 1,
    color: '#a855f7',
    minSpan: 1,
    axisTitle: 'Daya (mW)',
    emptyText: 'Belum ada data daya pada rentang ini',
  },
  energy: {
    key: { kind: 'energy' },
    label: 'Energi',
    unit: 'mWh',
    digits: 1,
    color: '#ca8a04',
    minSpan: 1,
    axisTitle: 'Energi (mWh)',
    emptyText: 'Belum ada data energi pada rentang ini',
  },
};

export default function UsageChart({ metric, history, range, stale = false }: {
  metric: UsageMetric;
  history: HistoryPoint[];
  range: TimeRange;
  stale?: boolean;
}) {
  const config = usageMetricConfig[metric];
  const values = useMemo(() => buildSeries(history, config.key), [history, config.key]);

  return (
    <LineChart
      title={config.label}
      series={[{ id: metric, label: config.label, color: config.color, values }]}
      range={range}
      unit={config.unit}
      unitSpace
      digits={config.digits}
      minSpan={config.minSpan}
      stale={stale}
      showLegend={false}
      yAxisTitle={config.axisTitle}
      emptyText={config.emptyText}
    />
  );
}
