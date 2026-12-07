import { describe, expect, it } from 'vitest';
import { CELL_IDS, maintenanceTasks, makeCells, parseRoute, statuses } from './cells';

const reading = { ts: 1793483779, cells: [0.61, 0.557, 0.521, 0.517, 0.6, 0.58, 0.55, 0.53], total: 2.205, current_mA: 40, power_mW: 88.2, energy_mWh: 1.47, temp_C: 28.5, ph: 7.9 };

describe('route parsing', () => {
  it.each(['', '#/', '#/beranda', '#/unknown', '#/sel/0', '#/sel/9', '#/sel/01', '#/sel/3/extra', '#/sel/nope'])('safely falls back for %s', hash => {
    expect(parseRoute(hash)).toEqual({ page: 'beranda' });
  });
  it.each(['grafik', 'riwayat', 'info'])('recognizes %s', page => {
    expect(parseRoute(`#/${page}`)).toEqual({ page });
  });
  it('maps the old parameter route to info', () => {
    expect(parseRoute('#/parameter')).toEqual({ page: 'info' });
  });
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('retains selected cell %s', id => {
    expect(parseRoute(`#/sel/${id}`)).toEqual({ page: 'detail', cellId: id });
  });
});

describe('cell mapping', () => {
  it('maps the live reading onto eight cells', () => {
    const cells = makeCells(reading);
    expect(cells.map(cell => cell.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(cells.map(cell => cell.voltage)).toEqual(reading.cells);
    expect(cells.map(cell => cell.status)).toEqual(Array(8).fill('unknown'));
    expect(CELL_IDS).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('leaves fields the device does not send empty', () => {
    for (const cell of makeCells(reading)) {
      expect(cell.minutesInStatus).toBeNull();
      expect(cell.rotationCountdown).toBeNull();
      expect(cell.restCycles).toBeNull();
      expect(cell.recoveryPercent).toBeNull();
      expect(statuses[cell.status]).toBeDefined();
    }
  });

  it('returns empty voltages before the first reading', () => {
    expect(makeCells(null).map(cell => cell.voltage)).toEqual(Array(8).fill(null));
  });

  it('retains all three unscheduled tasks', () => {
    expect(maintenanceTasks).toEqual(['Ganti air', 'Cek elektroda', 'Ganti elektroda']);
  });
});
