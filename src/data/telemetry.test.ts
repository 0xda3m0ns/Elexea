import { describe, expect, it } from 'vitest';
import { FEED_SNAPSHOT_MAX_AGE_SECONDS, formatClock, formatNumber, formatUptime, isOffline, loadFeedSnapshot, nextReport, reportInterval, saveFeedSnapshot, sessionStart, type HistoryPoint, type MaintenanceRecord } from './telemetry';

type MemoryStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

function memoryStorage(failFirstWrite = false): MemoryStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  let writes = 0;
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => {
      if (failFirstWrite && writes++ === 0) throw new Error('QuotaExceededError');
      data.set(key, value);
    },
    removeItem: key => { data.delete(key); },
  };
}

function reading(ts: number, ph: number | null = 8.1): HistoryPoint {
  return {
    key: String(ts),
    ts,
    cells: [0.6, 0.61, 0.59, 0.6, 0.62, 0.58, 0.6, 0.61],
    total: 4.81,
    current_mA: 100,
    power_mW: 480,
    energy_mWh: 1000,
    temp_C: 27.4,
    ph,
  };
}

const latest = reading(1_120);
const history = [reading(1_000), reading(1_060), latest];
const maintenance: MaintenanceRecord[] = [{ id: 'a', ts: 900, cell: 3, type: 'elektrolit' }];

describe('sessionStart', () => {
  it('returns null without data', () => {
    expect(sessionStart([], null)).toBeNull();
  });

  it('walks back over reports sent every 3 minutes', () => {
    const history = [0, 180, 360, 540].map(ts => ({ ts: 10_000 + ts }));
    expect(sessionStart(history, { ts: 10_720 })).toBe(10_000);
  });

  it('starts a new run after a gap longer than the offline threshold', () => {
    const history = [{ ts: 1_000 }, { ts: 1_180 }, { ts: 5_000 }, { ts: 5_180 }];
    expect(sessionStart(history, { ts: 5_360 })).toBe(5_000);
  });
});

describe('formatNumber', () => {
  it('uses an Indonesian decimal comma', () => {
    expect(formatNumber(27.4, 1)).toBe('27,4');
    expect(formatNumber(8.1, 2)).toBe('8,10');
  });

  it('uses a typographic minus sign', () => {
    expect(formatNumber(-0.2, 1)).toBe('−0,2');
  });
});

describe('formatUptime', () => {
  it('formats as hh:mm:ss', () => {
    expect(formatUptime(3_725)).toBe('01:02:05');
  });

  it('adds days past 24 hours', () => {
    expect(formatUptime(90_061)).toBe('1 hari 01:01:01');
  });
});

describe('reportInterval', () => {
  it('falls back to 3 minutes without enough history', () => {
    expect(reportInterval([{ ts: 0 }, { ts: 180 }])).toBe(180);
  });

  it('uses the median gap of the current run only', () => {
    const ts = [0, 1, 2, 3, 4, 5, 5_000, 5_180, 5_362, 5_540, 5_720];
    expect(reportInterval(ts.map(t => ({ ts: t })))).toBe(180);
  });
});

describe('nextReport', () => {
  it('counts down inside the interval', () => {
    expect(nextReport(1_000, 1_046, 180)).toEqual({ state: 'counting', seconds: 134, progress: 46 / 180 });
  });

  it('waits briefly once the interval has passed', () => {
    expect(nextReport(1_000, 1_190, 180).state).toBe('waiting');
  });

  it('reports how late the next report is after the grace period', () => {
    expect(nextReport(1_000, 1_220, 180)).toEqual({ state: 'late', seconds: 40, progress: 1 });
  });
});

describe('formatClock', () => {
  it('formats as mm:ss', () => {
    expect(formatClock(134)).toBe('02:14');
  });
});

describe('isOffline', () => {
  it('stays online until one report is missed', () => {
    expect(isOffline(1_000, 1_180, 180)).toBe(false);
    expect(isOffline(1_000, 1_209, 180)).toBe(false);
    expect(isOffline(1_000, 1_211, 180)).toBe(true);
  });

  it('follows a shorter report interval', () => {
    expect(isOffline(1_000, 1_040, 10)).toBe(false);
    expect(isOffline(1_000, 1_041, 10)).toBe(true);
  });
});

describe('feed snapshot', () => {
  it('restores the latest reading, history, and maintenance log', () => {
    const storage = memoryStorage();
    saveFeedSnapshot({ latest, history, maintenance }, storage, 2_000);

    const snapshot = loadFeedSnapshot(storage, 2_100);
    expect(snapshot?.savedAt).toBe(2_000);
    expect(snapshot?.latest?.ts).toBe(1_120);
    expect(snapshot?.history.map(point => point.ts)).toEqual([1_000, 1_060, 1_120]);
    expect(snapshot?.maintenance).toEqual(maintenance);
  });

  it('keeps the newest history when storage is nearly full', () => {
    const storage = memoryStorage(true);
    const long = Array.from({ length: 1_000 }, (_, index) => reading(1_000 + index * 60));
    saveFeedSnapshot({ latest: long[long.length - 1], history: long, maintenance: [] }, storage, 2_000);

    const snapshot = loadFeedSnapshot(storage, 2_100);
    expect(snapshot?.history).toHaveLength(720);
    expect(snapshot?.history[0].ts).toBe(1_000 + 280 * 60);
  });

  it('rejects malformed, unknown, and expired snapshots', () => {
    const storage = memoryStorage();
    expect(loadFeedSnapshot(storage, 2_000)).toBeNull();

    saveFeedSnapshot({ latest, history, maintenance }, storage, 2_000);
    const key = [...storage.data.keys()][0];
    storage.setItem(key, '{oops');
    expect(loadFeedSnapshot(storage, 2_000)).toBeNull();

    saveFeedSnapshot({ latest, history, maintenance }, storage, 2_000);
    expect(loadFeedSnapshot(storage, 2_000 + FEED_SNAPSHOT_MAX_AGE_SECONDS + 1)).toBeNull();
  });

  it('drops malformed points and falls back to the newest valid history entry', () => {
    const storage = memoryStorage();
    saveFeedSnapshot({ latest, history, maintenance }, storage, 2_000);
    const key = [...storage.data.keys()][0];
    storage.setItem(key, JSON.stringify({
      version: 1,
      savedAt: 2_000,
      latest: null,
      history: [history[0], { key: 'bad', ts: 'x' }, history[2]],
      maintenance: [{ id: 'a', ts: 900, cell: 3, type: 'elektrolit' }, { id: 'b', ts: 901, cell: 2, type: 'salah' }],
    }));

    const snapshot = loadFeedSnapshot(storage, 2_100);
    expect(snapshot?.latest?.ts).toBe(1_120);
    expect(snapshot?.history).toHaveLength(2);
    expect(snapshot?.maintenance).toHaveLength(1);
  });
});
