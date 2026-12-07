import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { HistoryPoint } from '../data/telemetry';
import WaterChart, { waterMetricConfig, type WaterMetric } from './WaterChart';

function reading(ts: number, overrides: Partial<HistoryPoint> = {}): HistoryPoint {
  return {
    key: String(ts),
    ts,
    cells: [0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6],
    total: 4.8,
    current_mA: 100,
    power_mW: 480,
    energy_mWh: 1000,
    temp_C: 27.4,
    ph: 8.1,
    ...overrides,
  };
}

const history = [reading(1000), reading(1060, { temp_C: 27.6, ph: 8.2 })];

function render(metric: WaterMetric, data: HistoryPoint[] = history): string {
  return renderToStaticMarkup(createElement(WaterChart, { metric, history: data, range: '1h' }));
}

describe('WaterChart', () => {
  it('plots temperature with an unlabeled reference band and unit', () => {
    const html = render('temp');
    expect(html).toContain('data-series="temp"');
    expect(html).toContain('data-band="range"');
    expect(html).toContain('°C');
    expect(html).toContain('Suhu air');
    expect(html).not.toMatch(/normal/i);
  });

  it('plots pH with its own unlabeled band and values', () => {
    const html = render('ph');
    expect(html).toContain('data-series="ph"');
    expect(html).toContain('data-band="range"');
    expect(html).toContain('8,10');
    expect(html).not.toMatch(/normal/i);
  });

  it('shows a metric-specific empty state', () => {
    expect(render('temp', [])).toContain('Belum ada data suhu air');
    expect(render('ph', [])).toContain('Belum ada data pH');
  });

  it('skips missing readings without breaking the line', () => {
    const sparse = [reading(1000, { ph: null }), reading(1060, { ph: 8.2 }), reading(1120, { ph: null })];
    const html = render('ph', sparse);
    expect(html).toContain('data-series="ph"');
    expect(html).not.toContain('NaN');
  });

  it('keeps both reference ranges in configuration', () => {
    expect(waterMetricConfig.temp.band).toMatchObject({ from: 26, to: 31 });
    expect(waterMetricConfig.ph.band).toMatchObject({ from: 7.5, to: 8.4 });
  });
});
