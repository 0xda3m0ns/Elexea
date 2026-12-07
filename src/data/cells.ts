import { CELL_COUNT, type Reading } from './telemetry';

export type CellStatus = 'active' | 'short-rest' | 'deep-rest' | 'ready' | 'problem' | 'unknown';
export type CellId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface Cell {
  id: CellId;
  voltage: number | null;
  status: CellStatus;
  minutesInStatus: number | null;
  rotationCountdown: string | null;
  restCycles: number | null;
  recoveryPercent: number | null;
}

export const CELL_IDS: readonly CellId[] = Array.from({ length: CELL_COUNT }, (_, index) => (index + 1) as CellId);

export const statuses: Record<CellStatus, { label: string; short: string; description: string }> = {
  active: { label: 'Aktif', short: 'Aktif', description: 'Sel sedang menyuplai energi.' },
  'short-rest': { label: 'Short Rest', short: 'S. Rest', description: 'Istirahat Pendek' },
  'deep-rest': { label: 'Deep Rest', short: 'D. Rest', description: 'Istirahat Panjang' },
  ready: { label: 'Siap', short: 'Siap', description: 'Sel siap digunakan kembali.' },
  problem: { label: 'Bermasalah', short: 'Masalah', description: 'Sel memerlukan pemeriksaan.' },
  unknown: { label: '—', short: '—', description: 'Belum dikirim oleh perangkat.' },
};

export const maintenanceTasks = ['Ganti air', 'Cek elektroda', 'Ganti elektroda'] as const;

export function makeCells(reading: Reading | null): Cell[] {
  return CELL_IDS.map(id => ({
    id,
    voltage: reading?.cells[id - 1] ?? null,
    status: 'unknown',
    minutesInStatus: null,
    rotationCountdown: null,
    restCycles: null,
    recoveryPercent: null,
  }));
}

export type Page = 'beranda' | 'grafik' | 'riwayat' | 'info' | 'detail';
export interface Route { page: Page; cellId?: CellId }

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  const cellMatch = /^sel\/([1-9]\d*)$/.exec(path);
  const cellId = cellMatch ? Number(cellMatch[1]) : NaN;
  if (CELL_IDS.includes(cellId as CellId)) return { page: 'detail', cellId: cellId as CellId };
  if (path === 'parameter') return { page: 'info' };
  if (path === 'grafik' || path === 'riwayat' || path === 'info') return { page: path };
  return { page: 'beranda' };
}
