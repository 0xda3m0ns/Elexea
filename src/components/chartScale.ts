import { formatNumber } from "../data/telemetry";

/** Shared chart scaling helpers; used by every chart so ticks read the same way. */

export interface ChartScale {
  min: number;
  max: number;
  ticks: number[];
}

/** Smallest window shown when every reading is nearly identical. */
export const DEFAULT_MIN_SPAN = 0.2;

function niceStep(span: number, maxTicks: number): number {
  const rough = span / Math.max(1, maxTicks - 1);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10]
    .map((factor) => factor * magnitude)
    .find((candidate) => candidate >= rough);
  return step ?? 10 * magnitude;
}

/**
 * Y-axis domain fitted to the plotted values, rounded to readable ticks; nothing is clamped
 * or hidden. `minSpan` keeps flat data from collapsing into a single line.
 */
export function chartScale(
  values: number[],
  {
    maxTicks = 5,
    minSpan = DEFAULT_MIN_SPAN,
  }: { maxTicks?: number; minSpan?: number } = {},
): ChartScale {
  if (!values.length) return { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] };
  let low = Math.min(...values);
  let high = Math.max(...values);
  if (high - low < minSpan) {
    const middle = (high + low) / 2;
    low = middle - minSpan / 2;
    high = middle + minSpan / 2;
  }
  const step = niceStep(high - low, maxTicks);
  const min = Math.floor(low / step) * step;
  const max = Math.ceil(high / step) * step;
  const ticks: number[] = [];
  for (let tick = min; tick <= max + step / 2; tick += step) {
    ticks.push(Math.round(tick * 1000) / 1000);
    // Re-round the accumulator so 0.1 steps do not drift into 0.30000000000000004.
    tick = Math.round(tick * 1e6) / 1e6;
  }
  return { min, max, ticks };
}

export function tickDigits(step: number, maxDigits = 2): number {
  if (step >= 1) return 0;
  if (step >= 0.1 && Math.abs(step * 10 - Math.round(step * 10)) < 1e-9)
    return 1;
  return Math.min(maxDigits, 2);
}

/** Tick text, e.g. `0.45V`, `27.5 °C`, `8.1`. */
export function tickLabel(
  value: number,
  step: number,
  unit = "",
  {
    space = false,
    maxDigits = 2,
  }: { space?: boolean; maxDigits?: number } = {},
): string {
  const digits = tickDigits(step, maxDigits);
  const suffix = unit ? `${space ? " " : ""}${unit}` : "";
  return `${formatNumber(value, digits)}${suffix}`;
}

export interface AxisTick {
  ts: number;
  /** 0 at the left edge, 1 at the right edge. */
  position: number;
  label: string;
}

/** Wider plots get more ticks; narrow phones get fewer so labels never collide. */
export function axisTickCount(
  width: number,
  { minTickWidth = 72, max = 6 }: { minTickWidth?: number; max?: number } = {},
): number {
  const fit = Math.floor(Math.max(0, width) / Math.max(1, minTickWidth)) + 1;
  return Math.max(2, Math.min(max, fit));
}

/** Time labels shrink or grow with the visible span. */
export function formatAxisTime(ts: number, span: number): string {
  const date = new Date(ts * 1000);
  if (span <= 15 * 60)
    return date.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  if (span <= 86400)
    return date.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    });
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Evenly spaced x-axis ticks with labels matched to the span. */
export function axisTicks(
  start: number,
  end: number,
  width: number,
  options: { minTickWidth?: number; max?: number } = {},
): AxisTick[] {
  const span = Math.max(1, end - start);
  const count = axisTickCount(width, {
    ...options,
    minTickWidth: options.minTickWidth ?? (span > 86400 ? 128 : 72),
  });
  return Array.from({ length: count }, (_, index) => {
    const position = index / (count - 1);
    const ts = start + position * span;
    return { ts, position, label: formatAxisTime(ts, span) };
  });
}
