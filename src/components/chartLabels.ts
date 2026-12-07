export interface EndLabelPoint {
  id: string;
  /** Desired vertical position of the label, in plot pixels. */
  y: number;
}

export interface EndLabelPlacement {
  id: string;
  y: number;
  /** True when there is no room to place the label without a large displacement. */
  hidden: boolean;
}

export interface EndLabelOptions {
  top: number;
  bottom: number;
  minGap?: number;
  /** Largest vertical nudge allowed before a label is dropped, like Power BI's maximum offset. */
  maxOffset?: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Direct end-of-line label layout. Labels keep `minGap` between them, stay inside the plot,
 * and are hidden once they would need more than `maxOffset` pixels of nudging.
 */
export function endLabelLayout(labels: EndLabelPoint[], { top, bottom, minGap = 14, maxOffset = Number.POSITIVE_INFINITY }: EndLabelOptions): EndLabelPlacement[] {
  const low = Math.min(top, bottom);
  const high = Math.max(top, bottom);
  const entries = labels.map((label, order) => ({
    order,
    id: label.id,
    desired: clamp(label.y, low, high),
    y: clamp(label.y, low, high),
    hidden: false,
  }));

  const sorted = [...entries].sort((a, b) => a.desired - b.desired);

  for (let pass = 0; pass < 5; pass += 1) {
    const visible = sorted.filter(entry => !entry.hidden);

    for (let index = 1; index < visible.length; index += 1) {
      if (visible[index].y - visible[index - 1].y < minGap) visible[index].y = visible[index - 1].y + minGap;
    }

    const overflow = visible.length ? visible[visible.length - 1].y - high : 0;
    if (overflow > 0) for (const entry of visible) entry.y -= overflow;

    for (let index = visible.length - 2; index >= 0; index -= 1) {
      if (visible[index + 1].y - visible[index].y < minGap) visible[index].y = visible[index + 1].y - minGap;
    }

    const underflow = visible.length ? low - visible[0].y : 0;
    if (underflow > 0) for (const entry of visible) entry.y += underflow;

    let changed = false;
    for (const entry of visible) {
      const outside = entry.y < low - 0.01 || entry.y > high + 0.01;
      const displaced = Math.abs(entry.y - entry.desired) > maxOffset + 0.01;
      if (outside || displaced) {
        entry.hidden = true;
        changed = true;
      }
    }
    if (!changed) break;
  }

  return entries
    .sort((a, b) => a.order - b.order)
    .map(entry => ({ id: entry.id, y: entry.y, hidden: entry.hidden }));
}
