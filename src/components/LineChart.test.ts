import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import LineChart, { type LineSeries } from './LineChart';

function line(id: string, values: [number, number][], overrides: Partial<LineSeries> = {}): LineSeries {
  return {
    id,
    label: id,
    color: '#22c55e',
    values: values.map(([ts, value]) => ({ ts, value })),
    ...overrides,
  };
}

function render(props: Partial<Parameters<typeof LineChart>[0]> = {}): string {
  return renderToStaticMarkup(createElement(LineChart, {
    title: 'Suhu air',
    range: '1h',
    unit: '°C',
    unitSpace: true,
    series: [line('temp', [[1000, 27.4], [1060, 27.6], [1120, 27.5]])],
    ...props,
  }));
}

describe('LineChart', () => {
  it('shows an empty state when there is no data in range', () => {
    expect(render({ series: [line('temp', [])] })).toContain('Belum ada data');
  });

  it('draws a smooth path and both axes', () => {
    const html = render();
    expect(html).toContain('data-series="temp"');
    expect(html).toContain('<path');
    expect(html).toContain('data-axis="x"');
    expect(html).toContain('data-axis="y"');
    expect(html).toContain('data-tick="x"');
    expect(html).toContain('data-tick="y"');
    expect(html).toContain('°C');
  });

  it('captions both axes', () => {
    const html = render();
    expect(html).toContain('data-axis-title="x"');
    expect(html).toContain('>Waktu<');
    expect(html).toContain('data-axis-title="y"');
    expect(html).toContain('Suhu air (°C)');
  });

  it('lets the caller rename or hide the x-axis caption', () => {
    expect(render({ xAxisTitle: '' })).not.toContain('data-axis-title="x"');
    expect(render({ xAxisTitle: 'Jam' })).toContain('>Jam<');
  });

  it('keeps compact axes without captions in mini mode', () => {
    const html = render({ mini: true });
    expect(html).toContain('data-axis="x"');
    expect(html).toContain('data-axis="y"');
    expect(html).not.toContain('data-axis-title');
  });

  it('renders a single reading as a dot', () => {
    expect(render({ series: [line('temp', [[1000, 27.4]])] })).toContain('<circle');
  });

  it('shades the reference band and keeps its label', () => {
    const html = render({ band: { from: 26, to: 31, label: '26–31 °C' } });
    expect(html).toContain('data-band="range"');
    expect(html).toContain('26–31 °C');
  });

  it('offers a legend toggle only for multiple series', () => {
    const two = [line('temp', [[1000, 27.4], [1060, 27.6]]), line('ph', [[1000, 8.1], [1060, 8.2]])];
    expect(render({ series: two }).match(/aria-pressed="true"/g)).toHaveLength(2);
    expect(render({ series: [line('temp', [[1000, 27.4]])] })).not.toContain('aria-pressed');
  });

  it('labels multi-series lines at the end of the plot', () => {
    const two = [line('temp', [[1000, 27.4], [1060, 27.6]]), line('ph', [[1000, 8.1], [1060, 8.2]])];
    const html = render({ series: two });
    expect(html).toContain('data-endlabel="temp"');
    expect(html).toContain('data-endlabel="ph"');
  });

  it('lists every reading in the data table', () => {
    const two = [line('temp', [[1000, 27.4], [1060, 27.6]]), line('ph', [[1000, 8.1], [1060, 8.2]])];
    const html = render({ series: two });
    expect(html.match(/<tr>/g)).toHaveLength(3);
    expect(html).toContain('27,40');
    expect(html).toContain('8,10');
  });

  it('flags stale data in the header', () => {
    expect(render({ stale: true })).toContain('Data terakhir');
  });

  it('never emits NaN or Infinity geometry for extreme readings', () => {
    const html = render({ series: [line('temp', [[1000, 0], [1060, 1e9], [1120, -1e9]])] });
    expect(html).not.toContain('NaN');
    expect(html).not.toContain('Infinity');
  });

  it('keeps flat readings finite', () => {
    const html = render({ series: [line('temp', [[1000, 27], [1060, 27]])] });
    expect(html).not.toContain('NaN');
    expect(html).not.toContain('Infinity');
  });
});
