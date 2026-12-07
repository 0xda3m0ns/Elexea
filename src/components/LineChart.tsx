import { useEffect, useId, useMemo, useState } from 'react';
import styles from './LineChart.module.css';
import { axisTicks, chartScale, tickLabel } from './chartScale';
import { endLabelLayout } from './chartLabels';
import { downsample, RANGE_LABELS, RANGE_SECONDS, smoothPath, type SeriesPoint, type TimeRange } from './chartSeries';
import { formatNumber, formatTime } from '../data/telemetry';

export interface LineSeries {
  id: string;
  label: string;
  color: string;
  values: SeriesPoint[];
  dash?: string;
}

export interface NormalBand {
  from: number;
  to: number;
  label?: string;
}

export interface LineChartProps {
  title: string;
  series: LineSeries[];
  range: TimeRange;
  unit?: string;
  /** Put a space before the unit in tick labels (`27.5 °C` instead of `27.5°C`). */
  unitSpace?: boolean;
  /** Decimals used in the data table. */
  digits?: number;
  minSpan?: number;
  /** Shaded normal range; its edges are always kept inside the y-domain. */
  band?: NormalBand;
  stale?: boolean;
  height?: number;
  mini?: boolean;
  zeroLine?: boolean;
  emptyText?: string;
  showEndLabels?: boolean;
  showLegend?: boolean;
  showTable?: boolean;
  /** Rotated y-axis caption; defaults to the chart title with its unit. */
  yAxisTitle?: string;
  /** Caption under the x-axis; pass an empty string to hide it. */
  xAxisTitle?: string;
}

interface PreparedSeries extends LineSeries {
  points: SeriesPoint[];
}

export default function LineChart({
  title,
  series,
  range,
  unit = '',
  unitSpace = false,
  digits = 2,
  minSpan = 0.2,
  band,
  stale = false,
  height,
  mini = false,
  zeroLine = false,
  emptyText,
  showEndLabels = true,
  showLegend = true,
  showTable = true,
  yAxisTitle,
  xAxisTitle = 'Waktu',
}: LineChartProps) {
  const id = useId();
  // The plot is drawn at the container's real width so it fills wide screens without distorting text.
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(322);
  useEffect(() => {
    if (!frame || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(frame);
    return () => observer.disconnect();
  }, [frame]);

  // Hidden rather than visible ids: when the series list changes (cell chart vs water chart),
  // every new series starts visible without a reset effect.
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const visibleCount = series.filter(item => !hiddenIds.includes(item.id)).length;

  const rangeSeconds = RANGE_SECONDS[range];
  const hasEndLabels = showEndLabels && !mini && visibleCount > 1;
  const yTitle = mini ? '' : (yAxisTitle ?? (unit ? `${title} (${unit})` : title));
  const xTitle = mini ? '' : xAxisTitle;
  // Padding leaves room for axis captions, tick labels, and end-of-line labels; mini uses compact axes.
  const padding = mini
    ? { top: 8, right: hasEndLabels ? 36 : 8, bottom: 22, left: unit ? 46 : 34 }
    : { top: 18, right: hasEndLabels ? 60 : 16, bottom: xTitle ? 46 : 32, left: yTitle ? 58 : 46 };
  const plotHeight = height ?? (mini ? 118 : Math.min(480, Math.max(360, Math.round(width * 0.62))));
  const left = padding.left;
  const right = Math.max(left + 20, width - padding.right);
  const top = padding.top;
  const bottom = Math.max(top + 24, plotHeight - padding.bottom);

  const prepared = useMemo<PreparedSeries[]>(() => {
    const shown = series.filter(item => !hiddenIds.includes(item.id));
    const lastTs = shown.reduce((latest, item) => {
      const final = item.values[item.values.length - 1];
      return final && final.ts > latest ? final.ts : latest;
    }, 0);
    const firstTs = lastTs - rangeSeconds;
    return shown.map(item => ({
      ...item,
      points: item.values.filter(point => point.ts >= firstTs).sort((a, b) => a.ts - b.ts),
    }));
  }, [series, hiddenIds, rangeSeconds]);

  const { start, end } = useMemo(() => {
    const times = prepared.flatMap(item => item.points.map(point => point.ts));
    const last = times.length ? Math.max(...times) : Math.floor(Date.now() / 1000);
    const first = last - rangeSeconds;
    const earliest = times.length ? Math.min(...times) : first;
    // Fit the x-axis to the readings actually in range, so a short session is not squeezed against the right edge.
    return { start: times.length > 1 ? Math.max(first, earliest) : first, end: last };
  }, [prepared, rangeSeconds]);

  const values = prepared.flatMap(item => item.points.map(point => point.value));
  const scaleValues = band ? [...values, band.from, band.to] : values;
  const scale = chartScale(scaleValues, { maxTicks: mini ? 3 : 6, minSpan });
  const yStep = scale.ticks.length > 1 ? scale.ticks[1] - scale.ticks[0] : 1;

  const xFor = (ts: number) => left + ((ts - start) / Math.max(1, end - start)) * (right - left);
  const yFor = (value: number) => bottom - ((value - scale.min) / Math.max(1e-9, scale.max - scale.min)) * (bottom - top);

  const xTicks = axisTicks(start, end, right - left, { max: mini ? 2 : 6 });
  const maxPoints = Math.max(60, Math.round((right - left) * 1.5));

  const endLabels = useMemo(() => {
    if (!hasEndLabels) return [];
    const labels = prepared
      .filter(item => item.points.length > 0)
      .map(item => ({ id: item.id, y: yFor(item.points[item.points.length - 1].value) }));
    return endLabelLayout(labels, { top: top + 6, bottom: bottom - 6, minGap: 13, maxOffset: (bottom - top) * 0.1 });
  }, [prepared, hasEndLabels, top, bottom, scale.min, scale.max]);

  const rows = useMemo(() => {
    const merged = new Map<number, Map<string, number>>();
    for (const item of prepared) {
      for (const point of item.points) {
        const row = merged.get(point.ts) ?? new Map<string, number>();
        row.set(item.id, point.value);
        merged.set(point.ts, row);
      }
    }
    return [...merged.entries()].sort((a, b) => a[0] - b[0]);
  }, [prepared]);

  const hasData = prepared.some(item => item.points.length > 0);

  if (!hasData) {
    return (
      <section className={mini ? styles.mini : styles.panel} aria-label={title}>
        {!mini && <h2 className={styles.emptyTitle}>{title}</h2>}
        <p className={styles.empty}>{emptyText ?? `Belum ada data pada rentang ${RANGE_LABELS[range]} terakhir`}</p>
      </section>
    );
  }

  const description = `Grafik ${title}. Rentang ${RANGE_LABELS[range]}, ${rows.length} pembacaan.`
    + (prepared.length ? ` Seri: ${prepared.map(item => item.label).join(', ')}.` : '');

  return (
    <section className={mini ? styles.mini : styles.panel} aria-label={title}>
      {!mini && (
        <header className={styles.header}>
          <h2>{title}</h2>
          {stale && <span data-stale="true"><i aria-hidden="true" />{`Data terakhir ${formatTime(end, true)}`}</span>}
        </header>
      )}
      <div ref={setFrame} className={styles.frame}>
        <svg
          className={mini ? styles.miniPlot : styles.plot}
          viewBox={`0 0 ${width} ${plotHeight}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-labelledby={`${id}-title ${id}-description`}
        >
          <title id={`${id}-title`}>{title}</title>
          <desc id={`${id}-description`}>{description}</desc>

          {band && (
            <rect
              data-band="range"
              className={styles.band}
              x={left}
              y={Math.min(yFor(band.from), yFor(band.to))}
              width={right - left}
              height={Math.abs(yFor(band.from) - yFor(band.to))}
            />
          )}
          {band?.label && (
            <text className={styles.bandLabel} x={right - 4} y={Math.min(yFor(band.from), yFor(band.to)) + 11} textAnchor="end">{band.label}</text>
          )}

          {scale.ticks.map(value => {
            const y = yFor(value);
            return (
              <g key={value}>
                <line className={value === 0 && zeroLine ? styles.zero : styles.grid} x1={left} x2={right} y1={y} y2={y} />
                <line className={styles.tickMark} x1={left - 4} x2={left} y1={y} y2={y} />
                <text className={styles.axis} data-tick="y" x={left - 8} y={y + 4} textAnchor="end">
                  {tickLabel(value, yStep, unit, { space: unitSpace })}
                </text>
              </g>
            );
          })}

          <line data-axis="y" className={styles.axisLine} x1={left} x2={left} y1={top} y2={bottom} />

          {zeroLine && scale.min < 0 && scale.max > 0 && (
            <line className={styles.zero} x1={left} x2={right} y1={yFor(0)} y2={yFor(0)} />
          )}

          {prepared.map(item => {
            const pixels = downsample(item.points, maxPoints).map(point => ({ x: xFor(point.ts), y: yFor(point.value) }));
            if (pixels.length === 0) return null;
            if (pixels.length === 1) {
              return <circle key={item.id} data-series={item.id} cx={pixels[0].x} cy={pixels[0].y} r={mini ? 3 : 4} fill={item.color}><title>{item.label}</title></circle>;
            }
            return (
              <path
                key={item.id}
                data-series={item.id}
                className={styles.line}
                d={smoothPath(pixels)}
                fill="none"
                stroke={item.color}
                strokeWidth={mini ? 2 : 2.25}
                strokeDasharray={item.dash}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              >
                <title>{item.label}</title>
              </path>
            );
          })}

          <line data-axis="x" className={styles.axisLine} x1={left} x2={right} y1={bottom} y2={bottom} />

          {xTicks.map(tick => {
            const x = left + tick.position * (right - left);
            return (
              <g key={tick.position}>
                <line className={styles.tickMark} x1={x} x2={x} y1={bottom} y2={bottom + 4} />
                <text
                  className={styles.axis}
                  data-tick="x"
                  x={x}
                  y={bottom + 15}
                  textAnchor={tick.position === 0 ? 'start' : tick.position === 1 ? 'end' : 'middle'}
                >{tick.label}</text>
              </g>
            );
          })}

          {xTitle && (
            <text className={styles.axisTitle} data-axis-title="x" x={(left + right) / 2} y={plotHeight - 8} textAnchor="middle">{xTitle}</text>
          )}
          {yTitle && (
            <text
              className={styles.axisTitle}
              data-axis-title="y"
              transform={`translate(12 ${(top + bottom) / 2}) rotate(-90)`}
              textAnchor="middle"
            >{yTitle}</text>
          )}

          {hasEndLabels && endLabels.filter(label => !label.hidden).map(label => {
            const item = prepared.find(entry => entry.id === label.id);
            if (!item) return null;
            return <text key={label.id} data-endlabel={label.id} className={styles.endLabel} x={right + 6} y={label.y + 3.5} fill={item.color}>{item.label}</text>;
          })}
        </svg>
      </div>

      {!mini && showLegend && series.length > 1 && (
        <div className={styles.legend} role="group" aria-label={`Tampilkan seri ${title}`}>
          {series.map(item => {
            const selected = !hiddenIds.includes(item.id);
            return (
              <button
                className={styles.legendButton}
                key={item.id}
                type="button"
                aria-pressed={selected}
                disabled={selected && visibleCount === 1}
                title={selected && visibleCount === 1 ? 'Minimal satu seri harus ditampilkan' : `Tampilkan atau sembunyikan ${item.label}`}
                onClick={() => setHiddenIds(current => current.includes(item.id)
                  ? current.filter(value => value !== item.id)
                  : [...current, item.id])}
              >
                <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden="true">
                  <line x1="1" x2="17" y1="4" y2="4" stroke={item.color} strokeWidth="3" strokeDasharray={item.dash} />
                </svg>
                {item.label}
              </button>
            );
          })}
        </div>
      )}

      {showTable && (
        <details className={styles.data}>
          <summary>Lihat data<span className={styles.srOnly}>: {title}</span></summary>
          <p className={styles.dataNote}>Pembacaan langsung dari Firebase{!mini && series.length > 1 && '; minimal satu seri tetap ditampilkan'}</p>
          <div className={styles.tableScroll} role="region" aria-label={`Tabel ${title}`} tabIndex={0}>
            <table>
              <caption>{title} / {rows.length} pembacaan</caption>
              <thead>
                <tr>
                  <th scope="col">Waktu</th>
                  {prepared.map(item => <th key={item.id} scope="col">{item.label}{unit ? ` (${unit})` : ''}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map(([ts, valuesAt]) => (
                  <tr key={ts}>
                    <th scope="row">{formatTime(ts, true)}</th>
                    {prepared.map(item => {
                      const value = valuesAt.get(item.id);
                      return <td key={item.id}>{typeof value === 'number' ? formatNumber(value, digits) : '--'}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
