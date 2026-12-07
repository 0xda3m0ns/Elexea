import { describe, expect, it } from 'vitest';
import { axisTickCount, axisTicks, chartScale, tickDigits, tickLabel } from './chartScale';

describe('chartScale', () => {
  it('covers values outside the old 0.35–1.05 V window instead of clamping them', () => {
    const scale = chartScale([2.553, 1.993, -1.089, -0.058, 0.385]);
    expect(scale.min).toBeLessThanOrEqual(-1.089);
    expect(scale.max).toBeGreaterThanOrEqual(2.553);
    expect(scale.ticks).toContain(0);
  });

  it('keeps a readable span when readings are almost flat', () => {
    const scale = chartScale([0.6, 0.601]);
    expect(scale.max - scale.min).toBeGreaterThanOrEqual(0.2);
    expect(scale.ticks.length).toBeGreaterThanOrEqual(2);
  });

  it('accepts a metric-specific minimum span', () => {
    const scale = chartScale([8.1, 8.12], { minSpan: 0.05 });
    expect(scale.max - scale.min).toBeGreaterThanOrEqual(0.05);
  });

  it('does not drift on decimal steps', () => {
    const scale = chartScale([0.95, 1.35]);
    for (const tick of scale.ticks) {
      expect(tick).toBe(Math.round(tick * 1000) / 1000);
    }
  });
});

describe('tickLabel', () => {
  it('formats voltage without a space and with a decimal comma', () => {
    expect(tickLabel(0.45, 0.05, 'V')).toBe('0,45V');
  });

  it('formats temperature with a space', () => {
    expect(tickLabel(27.5, 0.5, '°C', { space: true })).toBe('27,5 °C');
  });

  it('drops decimals for whole steps', () => {
    expect(tickLabel(100, 5, '')).toBe('100');
  });

  it('picks digits from the tick step', () => {
    expect(tickDigits(0.05)).toBe(2);
    expect(tickDigits(0.5)).toBe(1);
    expect(tickDigits(5)).toBe(0);
  });
});

describe('axis ticks', () => {
  it('reduces the tick count on narrow widths', () => {
    const wide = axisTicks(0, 3600, 900);
    const narrow = axisTicks(0, 3600, 240);
    expect(narrow.length).toBeLessThan(wide.length);
    expect(narrow.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps the first and last tick on the plot edges', () => {
    const ticks = axisTicks(1000, 2000, 600);
    expect(ticks[0].position).toBe(0);
    expect(ticks[ticks.length - 1].position).toBe(1);
  });

  it('shows date and time for multi-day spans', () => {
    const ticks = axisTicks(0, 7 * 86400, 600);
    expect(ticks.length).toBeGreaterThanOrEqual(2);
    expect(ticks[1].label).toMatch(/\d/);
  });

  it('reduces multi-day tick labels enough to fit a phone-width plot', () => {
    const ticks = axisTicks(0, 7 * 86400, 240);
    expect(ticks).toHaveLength(2);
    expect(ticks.every(tick => tick.label.includes(','))).toBe(true);
  });

  it('never returns fewer than two ticks', () => {
    expect(axisTickCount(10)).toBe(2);
    expect(axisTickCount(0)).toBe(2);
  });
});
