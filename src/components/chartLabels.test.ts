import { describe, expect, it } from 'vitest';
import { endLabelLayout } from './chartLabels';

describe('endLabelLayout', () => {
  it('pushes overlapping labels apart', () => {
    const result = endLabelLayout([{ id: 'a', y: 10 }, { id: 'b', y: 12 }], { top: 0, bottom: 100, minGap: 14 });
    expect(result[1].y - result[0].y).toBeGreaterThanOrEqual(14);
  });

  it('keeps every visible label inside the plot', () => {
    const labels = Array.from({ length: 12 }, (_, index) => ({ id: `s${index}`, y: 20 + index * 2 }));
    const result = endLabelLayout(labels, { top: 0, bottom: 60, minGap: 12 });
    for (const label of result.filter(item => !item.hidden)) {
      expect(label.y).toBeGreaterThanOrEqual(0);
      expect(label.y).toBeLessThanOrEqual(60);
    }
    expect(result.some(label => label.hidden)).toBe(true);
  });

  it('hides a label that would need a large nudge', () => {
    const result = endLabelLayout([{ id: 'a', y: 40 }, { id: 'b', y: 41 }], {
      top: 0,
      bottom: 100,
      minGap: 20,
      maxOffset: 5,
    });
    expect(result.find(label => label.id === 'a')?.hidden).toBe(false);
    expect(result.find(label => label.id === 'b')?.hidden).toBe(true);
  });

  it('returns labels in the same order they were given', () => {
    const result = endLabelLayout([{ id: 'b', y: 80 }, { id: 'a', y: 10 }], { top: 0, bottom: 100 });
    expect(result.map(label => label.id)).toEqual(['b', 'a']);
  });

  it('handles an empty list', () => {
    expect(endLabelLayout([], { top: 0, bottom: 100 })).toEqual([]);
  });
});
