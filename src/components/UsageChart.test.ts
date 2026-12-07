import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { HistoryPoint } from '../data/telemetry';
import UsageChart, { usageMetricConfig, type UsageMetric } from './UsageChart';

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

const history = [reading(1000), reading(1060, { current_mA: 120, power_mW: 576, energy_mWh: 1010 })];

function render(metric: UsageMetric, data: HistoryPoint[] = history): string {
  return renderToStaticMarkup(createElement(UsageChart, { metric, history: data, range: '1h' }));
}

describe('UsageChart', () => {
  it('plots current with its unit and axis title', () => {
    const html = render('current');
    expect(html).toContain('data-series="current"');
    expect(html).toContain('mA');
    expect(html).toContain('Arus');
  });

  it('plots power and energy as single series without a reference band', () => {
    const power = render('power');
    expect(power).toContain('data-series="power"');
    expect(power).toContain('mW');
    expect(power).not.toContain('data-band="range"');

    const energy = render('energy');
    expect(energy).toContain('data-series="energy"');
    expect(energy).toContain('mWh');
    expect(energy).not.toContain('data-band="range"');
  });

  it('shows a metric-specific empty state', () => {
    expect(render('current', [])).toContain('Belum ada data arus');
    expect(render('power', [])).toContain('Belum ada data daya');
    expect(render('energy', [])).toContain('Belum ada data energi');
  });

  it('skips missing readings without breaking the line', () => {
    const sparse = [reading(1000, { power_mW: null }), reading(1060, { power_mW: 500 }), reading(1120, { power_mW: null })];
    const html = render('power', sparse);
    expect(html).toContain('data-series="power"');
    expect(html).not.toContain('NaN');
  });

  it('keeps units and digits in configuration', () => {
    expect(usageMetricConfig.current).toMatchObject({ unit: 'mA', digits: 1 });
    expect(usageMetricConfig.power).toMatchObject({ unit: 'mW', digits: 1 });
    expect(usageMetricConfig.energy).toMatchObject({ unit: 'mWh', digits: 1 });
  });
});
