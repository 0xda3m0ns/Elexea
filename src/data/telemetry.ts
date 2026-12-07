import { useEffect, useState } from 'react';
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getDatabase, limitToLast, onValue, push, query, ref, type Database } from 'firebase/database';

export const CELL_COUNT = 8;
const HISTORY_LIMIT = 2880;
/** The device reports every 3 min; more than two missed reports means it is offline. */
export const STALE_AFTER_SECONDS = 10 * 60;

export interface Reading {
  ts: number;
  cells: (number | null)[];
  total: number | null;
  current_mA: number | null;
  power_mW: number | null;
  energy_mWh: number | null;
  temp_C: number | null;
  ph: number | null;
}

export interface HistoryPoint extends Reading {
  key: string;
}

export type FeedState = 'connecting' | 'live' | 'error';

export type MaintenanceType = 'elektrolit' | 'elektroda' | 'baseline';

export interface MaintenanceRecord {
  id: string;
  ts: number;
  cell: number;
  type: MaintenanceType;
}

export interface Feed {
  state: FeedState;
  error: string | null;
  latest: Reading | null;
  history: HistoryPoint[];
  maintenance: MaintenanceRecord[];
}

export interface FeedSnapshot {
  savedAt: number;
  latest: Reading | null;
  history: HistoryPoint[];
  maintenance: MaintenanceRecord[];
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Keeps the last readings available when the app opens without a network. */
export const FEED_SNAPSHOT_VERSION = 1;
export const FEED_SNAPSHOT_MAX_AGE_SECONDS = 30 * 86400;

function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function snapshotKey(): string {
  return `elexea-feed-v${FEED_SNAPSHOT_VERSION}:${deviceId || 'default'}`;
}

const env = import.meta.env;
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  databaseURL: env.VITE_FIREBASE_DATABASE_URL,
};
const email = env.VITE_FIREBASE_EMAIL as string | undefined;
const password = env.VITE_FIREBASE_PASSWORD as string | undefined;
export const deviceId = (env.VITE_FIREBASE_DEVICE_ID as string | undefined) ?? '';
export const databaseHost = firebaseConfig.databaseURL ? new URL(firebaseConfig.databaseURL).hostname : '';

const initialState: Feed = { state: 'connecting', error: null, latest: null, history: [], maintenance: [] };

/** Start from the last saved feed so an offline launch still shows readings while Firebase reconnects. */
function restoredFeed(): Feed {
  const snapshot = loadFeedSnapshot();
  if (!snapshot) return initialState;
  return {
    state: 'connecting',
    error: null,
    latest: snapshot.latest,
    history: snapshot.history,
    maintenance: snapshot.maintenance,
  };
}

let database: Database | null = null;

export async function logMaintenance(cell: number, type: MaintenanceType): Promise<void> {
  if (!database) throw new Error('Belum terhubung ke Firebase');
  await push(ref(database, `devices/${deviceId}/maintenance`), {
    ts: Math.floor(Date.now() / 1000),
    cell,
    type,
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalize(value: unknown): Reading | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.ts !== 'number') return null;
  const rawCells = Array.isArray(record.cells) ? record.cells : [];
  const cells = Array.from({ length: CELL_COUNT }, (_, index) => {
    const cell = rawCells[index];
    return typeof cell === 'number' && Number.isFinite(cell) ? cell : null;
  });
  return {
    ts: record.ts,
    cells,
    total: typeof record.total === 'number' && Number.isFinite(record.total) ? record.total : null,
    current_mA: typeof record.current_mA === 'number' && Number.isFinite(record.current_mA) ? record.current_mA : null,
    power_mW: typeof record.power_mW === 'number' && Number.isFinite(record.power_mW) ? record.power_mW : null,
    energy_mWh: typeof record.energy_mWh === 'number' && Number.isFinite(record.energy_mWh) ? record.energy_mWh : null,
    temp_C: typeof record.temp_C === 'number' && Number.isFinite(record.temp_C) ? record.temp_C : null,
    ph: typeof record.ph === 'number' && Number.isFinite(record.ph) ? record.ph : null,
  };
}

function normalizeMaintenance(value: unknown): MaintenanceRecord[] {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value as Record<string, unknown>)
    .map(([id, raw]) => {
      if (!raw || typeof raw !== 'object') return null;
      const record = raw as Record<string, unknown>;
      if (typeof record.ts !== 'number' || typeof record.cell !== 'number') return null;
      const type = record.type;
      if (type !== 'elektrolit' && type !== 'elektroda' && type !== 'baseline') return null;
      return { id, ts: record.ts, cell: record.cell, type } satisfies MaintenanceRecord;
    })
    .filter((record): record is MaintenanceRecord => record !== null)
    .sort((a, b) => b.ts - a.ts);
}

function normalizeHistory(value: unknown): HistoryPoint[] {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value as Record<string, unknown>)
    .map(([key, raw]) => {
      const reading = normalize(raw);
      return reading ? { ...reading, key } : null;
    })
    .filter((point): point is HistoryPoint => point !== null)
    .sort((a, b) => a.ts - b.ts);
}

function normalizeHistoryList(value: unknown): HistoryPoint[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((raw) => {
      const reading = normalize(raw);
      const key = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).key : null;
      return reading && typeof key === 'string' ? { ...reading, key } : null;
    })
    .filter((point): point is HistoryPoint => point !== null)
    .sort((a, b) => a.ts - b.ts);
}

function normalizeMaintenanceList(value: unknown): MaintenanceRecord[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const record = raw as Record<string, unknown>;
      if (typeof record.id !== 'string' || typeof record.ts !== 'number' || typeof record.cell !== 'number') return null;
      const type = record.type;
      if (type !== 'elektrolit' && type !== 'elektroda' && type !== 'baseline') return null;
      return { id: record.id, ts: record.ts, cell: record.cell, type } satisfies MaintenanceRecord;
    })
    .filter((record): record is MaintenanceRecord => record !== null)
    .sort((a, b) => b.ts - a.ts);
}

/** Writes the newest feed to localStorage so it can be restored on the next offline start. */
export function saveFeedSnapshot(
  feed: Pick<Feed, 'latest' | 'history' | 'maintenance'>,
  storage: StorageLike | null = browserStorage(),
  now = Math.floor(Date.now() / 1000),
): void {
  if (!storage) return;
  const snapshot: FeedSnapshot & { version: number } = {
    version: FEED_SNAPSHOT_VERSION,
    savedAt: now,
    latest: feed.latest,
    history: feed.history,
    maintenance: feed.maintenance,
  };
  try {
    storage.setItem(snapshotKey(), JSON.stringify(snapshot));
  } catch {
    // Quota is tight: keep the newest part of the history instead of failing silently.
    try {
      storage.setItem(snapshotKey(), JSON.stringify({ ...snapshot, history: feed.history.slice(-720) }));
    } catch {
      // Storage can be full or blocked; offline mode then falls back to the live Firebase cache.
    }
  }
}

/** Reads the stored feed, dropping anything older than the retention window or malformed. */
export function loadFeedSnapshot(
  storage: StorageLike | null = browserStorage(),
  now = Math.floor(Date.now() / 1000),
): FeedSnapshot | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(snapshotKey());
  } catch {
    return null;
  }
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as Record<string, unknown>;
    if (record.version !== FEED_SNAPSHOT_VERSION) return null;
    if (typeof record.savedAt !== 'number' || !Number.isFinite(record.savedAt)) return null;
    if (now - record.savedAt > FEED_SNAPSHOT_MAX_AGE_SECONDS) return null;

    const history = normalizeHistoryList(record.history);
    const latest = normalize(record.latest);
    if (!latest && !history.length) return null;
    return {
      savedAt: record.savedAt,
      latest: latest ?? (history.length ? history[history.length - 1] : null),
      history,
      maintenance: normalizeMaintenanceList(record.maintenance),
    };
  } catch {
    return null;
  }
}

export function useBatteryFeed(): Feed {
  const [feed, setFeed] = useState<Feed>(restoredFeed);

  // Persist a little after the last change so a burst of history updates is written only once.
  useEffect(() => {
    if (!feed.latest && !feed.history.length && !feed.maintenance.length) return;
    const timer = window.setTimeout(() => saveFeedSnapshot(feed), 1200);
    return () => window.clearTimeout(timer);
  }, [feed.latest, feed.history, feed.maintenance]);

  useEffect(() => {
    if (!firebaseConfig.apiKey || !firebaseConfig.databaseURL || !deviceId) {
      setFeed(current => ({
        ...current,
        state: 'error',
        error: 'Konfigurasi Firebase belum lengkap; isi berkas .env (lihat .env.example)',
      }));
      return;
    }

    let cancelled = false;
    let stopLatest: (() => void) | undefined;
    let stopHistory: (() => void) | undefined;
    let stopMaintenance: (() => void) | undefined;
    let app: FirebaseApp;

    try {
      app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    } catch (error) {
      setFeed(current => ({ ...current, state: 'error', error: errorMessage(error) }));
      return;
    }

    const auth = getAuth(app);
    const db = getDatabase(app);
    database = db;
    const base = `devices/${deviceId}`;

    async function start() {
      try {
        if (email && password) await signInWithEmailAndPassword(auth, email, password);
      } catch (error) {
        if (!cancelled) setFeed(current => ({ ...current, state: 'error', error: errorMessage(error) }));
        return;
      }
      if (cancelled) return;

      stopLatest = onValue(
        ref(db, `${base}/latest`),
        (snapshot) => {
          setFeed((current) => ({
            ...current,
            state: 'live',
            error: null,
            latest: normalize(snapshot.val()) ?? current.latest,
          }));
        },
        (error) => {
          if (!cancelled) setFeed((current) => ({ ...current, state: 'error', error: error.message }));
        },
      );

      stopHistory = onValue(
        query(ref(db, `${base}/history`), limitToLast(HISTORY_LIMIT)),
        (snapshot) => {
          setFeed((current) => ({ ...current, state: 'live', history: normalizeHistory(snapshot.val()) }));
        },
        (error) => {
          if (!cancelled) setFeed((current) => ({ ...current, state: 'error', error: error.message }));
        },
      );

      stopMaintenance = onValue(
        ref(db, `${base}/maintenance`),
        (snapshot) => {
          setFeed((current) => ({ ...current, maintenance: normalizeMaintenance(snapshot.val()) }));
        },
        (error) => {
          if (!cancelled) setFeed((current) => ({ ...current, state: 'error', error: error.message }));
        },
      );
    }

    void start();

    return () => {
      cancelled = true;
      stopLatest?.();
      stopHistory?.();
      stopMaintenance?.();
    };
  }, []);

  return feed;
}

/** Number with an Indonesian decimal comma and a typographic minus sign. */
export function formatNumber(value: number, digits = 2): string {
  return value.toFixed(digits).replace('.', ',').replace('-', '−');
}

export function formatVoltage(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${formatNumber(value)} V` : '--';
}

export function formatCurrent(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${formatNumber(value)} mA` : '--';
}

export function formatEnergy(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${formatNumber(value)} mWh` : '--';
}

export function formatAge(ts: number, now = Math.floor(Date.now() / 1000)): string {
  const seconds = Math.max(0, now - ts);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  if (days > 0) return `${days} hari ${hours} jam`;
  if (hours > 0) return `${hours} jam`;
  return `${Math.max(1, Math.floor(seconds / 60))} menit`;
}

/** Current unix time in seconds, refreshed periodically so "x ago" labels stay current. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** Browser connectivity, kept in sync with the online/offline events. */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/**
 * Start of the current run of reports: walks back from the newest reading until a gap longer
 * than the offline threshold, so a restart or power loss starts a new run.
 */
export function sessionStart(history: { ts: number }[], latest: { ts: number } | null): number | null {
  const times = history.map(point => point.ts);
  if (latest) times.push(latest.ts);
  if (!times.length) return null;
  const sorted = [...new Set(times)].sort((a, b) => a - b);
  let start = sorted[sorted.length - 1];
  for (let i = sorted.length - 2; i >= 0; i--) {
    if (start - sorted[i] > STALE_AFTER_SECONDS) break;
    start = sorted[i];
  }
  return start;
}

export const DEFAULT_REPORT_INTERVAL = 180;
/** ESP needs a little time to wake, join WiFi and log in before a late report counts as late. */
export const REPORT_GRACE_SECONDS = 30;

/** Typical gap between reports: median of the last 10 gaps of the current run (stops at the first outage). */
export function reportInterval(history: { ts: number }[]): number {
  const sorted = [...new Set(history.map(point => point.ts))].sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = sorted.length - 1; i > 0 && gaps.length < 10; i--) {
    const gap = sorted[i] - sorted[i - 1];
    if (gap > STALE_AFTER_SECONDS) break;   // older runs may have used another send mode
    gaps.push(gap);
  }
  if (gaps.length < 3) return DEFAULT_REPORT_INTERVAL;
  gaps.sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const median = gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
  return Math.round(Math.min(600, Math.max(10, median)));
}

export type NextReport = { state: 'counting' | 'waiting' | 'late'; seconds: number; progress: number };

/** Where we are in the wait for the next report. */
export function nextReport(latestTs: number, now: number, interval: number): NextReport {
  const elapsed = Math.max(0, now - latestTs);
  if (elapsed < interval) return { state: 'counting', seconds: interval - elapsed, progress: elapsed / interval };
  if (elapsed < interval + REPORT_GRACE_SECONDS) return { state: 'waiting', seconds: 0, progress: 1 };
  return { state: 'late', seconds: elapsed - interval, progress: 1 };
}

/** Seconds as 02:14. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Elapsed seconds as 01:23:45, with a day count once it passes 24 hours. */
export function formatUptime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  const clock = [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':');
  return days ? `${days} hari ${clock}` : clock;
}

export function isStale(ts: number, now: number): boolean {
  return now - ts > STALE_AFTER_SECONDS;
}

/**
 * The device sleeps between reports, so it counts as offline once a scheduled report is missed
 * (interval plus a short grace), not only after the long gap that splits sessions.
 */
export function isOffline(latestTs: number, now: number, interval: number): boolean {
  return now - latestTs > interval + REPORT_GRACE_SECONDS;
}

/** Time of a reading; adds the date when it is not from today. */
export function formatReadingTime(ts: number, now = Math.floor(Date.now() / 1000)): string {
  const sameDay = new Date(ts * 1000).toDateString() === new Date(now * 1000).toDateString();
  return formatTime(ts, !sameDay);
}

/** Coarse age for tight spaces: "9 hari", "5 jam", "12 menit". */
export function formatAgeShort(ts: number, now = Math.floor(Date.now() / 1000)): string {
  const seconds = Math.max(0, now - ts);
  if (seconds >= 86400) return `${Math.floor(seconds / 86400)} hari`;
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)} jam`;
  return `${Math.max(1, Math.floor(seconds / 60))} menit`;
}

export function formatTime(ts: number, withDate = false): string {
  const date = new Date(ts * 1000);
  return date.toLocaleString('id-ID', withDate
    ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }
    : { hour: '2-digit', minute: '2-digit' });
}
