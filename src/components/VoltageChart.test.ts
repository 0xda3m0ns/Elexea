import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { HistoryPoint } from '../data/telemetry';
import VoltageChart, { voltageScale } from './VoltageChart';

function reading(ts: number, cells: number[] = [0.6, 0.61, 0.59, 0.6, 0.62, 0.58, 0.6, 0.61]): HistoryPoint {
  return {
    key: String(ts),
    ts,
    cells,
    total: cells.reduce((sum, value) => sum + value, 0),
    current_mA: 100,
    power_mW: 480,
    energy_mWh: 1000,
    temp_C: 27.4,
    ph: 8.1,
  };
}

const history = [reading(1000), reading(1060), reading(1120)];

describe('voltageScale', () => {
  it('covers values outside the old 0.35–1.05 V window instead of clamping them', () => {
    const scale = voltageScale([2.553, 1.993, -1.089, -0.058, 0.385]);
    expect(scale.min).toBeLessThanOrEqual(-1.089);
    expect(scale.max).toBeGreaterThanOrEqual(2.553);
    expect(scale.ticks).toContain(0);
  });

  it('keeps a readable span when readings are almost flat', () => {
    const scale = voltageScale([0.6, 0.601]);
    expect(scale.max - scale.min).toBeGreaterThanOrEqual(0.2);
    expect(scale.ticks.length).toBeGreaterThanOrEqual(2);
  });
});

describe('VoltageChart', () => {
  it('shows all eight cells with full x and y axes', () => {
    const html = renderToStaticMarkup(createElement(VoltageChart, { range: '1h', history }));
    expect(html.match(/data-series="sel-\d"/g)).toHaveLength(8);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(8);
    expect(html).toContain('data-axis="x"');
    expect(html).toContain('data-axis="y"');
    expect(html).toContain('data-axis-title="x"');
    expect(html).toContain('>Waktu<');
    expect(html).toContain('data-axis-title="y"');
    expect(html).toContain('Tegangan sel (V)');
  });

  it('keeps compact axes without captions in the detail mini chart', () => {
    const html = renderToStaticMarkup(createElement(VoltageChart, { cellId: 3, history }));
    expect(html).toContain('data-series="sel-3"');
    expect(html).not.toContain('data-series="sel-1"');
    expect(html).toContain('data-axis="x"');
    expect(html).toContain('data-axis="y"');
    expect(html).not.toContain('data-axis-title');
    expect(html).not.toContain('aria-pressed');
  });

  it('shows a cell-specific empty state in mini mode', () => {
    const html = renderToStaticMarkup(createElement(VoltageChart, { cellId: 3, history: [] }));
    expect(html).toContain('Belum ada data untuk sel ini');
  });

  it('keeps a faulty negative cell reading finite', () => {
    const faulty = [reading(1000), reading(1060), reading(1120, [0.6, 0.61, -0.5, 0.6, 0.62, 0.58, 0.6, 0.61])];
    const html = renderToStaticMarkup(createElement(VoltageChart, { cellId: 3, history: faulty }));
    expect(html).toContain('data-series="sel-3"');
    expect(html).not.toContain('NaN');
    expect(html).not.toContain('Infinity');
  });
});
