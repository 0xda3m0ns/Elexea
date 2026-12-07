import { useMemo } from 'react';
import LineChart, { type LineSeries } from './LineChart';
import { chartScale, type ChartScale } from './chartScale';
import { buildSeries, type TimeRange } from './chartSeries';
import type { HistoryPoint } from '../data/telemetry';

const CELLS = [
  { id: 1, color: '#22c55e', dash: undefined },
  { id: 2, color: '#3b82f6', dash: '10 3' },
  { id: 3, color: '#8b5cf6', dash: '5 3' },
  { id: 4, color: '#9ca3af', dash: '2 3' },
  { id: 5, color: '#f97316', dash: undefined },
  { id: 6, color: '#ec4899', dash: '10 3' },
  { id: 7, color: '#14b8a6', dash: '5 3' },
  { id: 8, color: '#ca8a04', dash: '2 3' },
] as const;

/** Y-axis domain fitted to the plotted values, rounded to readable ticks; nothing is clamped or hidden. */
export function voltageScale(values: number[], maxTicks = 5): ChartScale {
  return chartScale(values, { maxTicks });
}

export type { TimeRange } from './chartSeries';

/** Cell voltages on the shared line chart; the detail page uses the same component in mini mode. */
export default function VoltageChart({ range = '24h', cellId, history, stale = false }: {
  range?: TimeRange;
  cellId?: number;
  history: HistoryPoint[];
  stale?: boolean;
}) {
  const mini = cellId !== undefined;
  const activeRange: TimeRange = mini ? '1h' : range;

  const series = useMemo<LineSeries[]>(() => {
    const cells = mini ? CELLS.filter(cell => cell.id === cellId) : CELLS;
    return cells.map(cell => ({
      id: `sel-${cell.id}`,
      label: `Sel ${cell.id}`,
      color: cell.color,
      dash: cell.dash,
      values: buildSeries(history, { kind: 'cell', cell: cell.id }),
    }));
  }, [history, mini, cellId]);

  return <LineChart
    title={mini ? `Tegangan Sel ${cellId}` : 'Tegangan sel'}
    series={series}
    range={activeRange}
    unit="V"
    digits={2}
    minSpan={0.2}
    zeroLine
    stale={stale}
    mini={mini}
    showLegend={!mini}
    showEndLabels={!mini}
    yAxisTitle="Tegangan sel (V)"
    emptyText={mini ? 'Belum ada data untuk sel ini' : undefined}
  />;
}
