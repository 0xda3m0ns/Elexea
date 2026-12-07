import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Icon, { Wordmark, type IconName } from './components/Icon';
import VoltageChart, { type TimeRange } from './components/VoltageChart';
import UsageChart, { type UsageMetric } from './components/UsageChart';
import WaterChart, { type WaterMetric } from './components/WaterChart';
import { parseRoute, makeCells, type CellId, type Page } from './data/cells';
import { HEALTH_CFG, healthLabels, useCellHealth, type CellHealth, type HealthStatus } from './data/health';
import { CELL_COUNT, databaseHost, deviceId, formatAge, formatAgeShort, formatClock, formatNumber, formatReadingTime, formatTime, formatUptime, isOffline, isStale, nextReport, reportInterval, sessionStart, logMaintenance, useBatteryFeed, useNow, useOnlineStatus, type Feed, type MaintenanceRecord, type MaintenanceType } from './data/telemetry';
import styles from './App.module.css';

function subscribeToRoute(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}
const routeSnapshot = () => window.location.hash;
const tabs: readonly { page: Exclude<Page, 'detail'>; label: string; icon: IconName }[] = [
  { page: 'beranda', label: 'Beranda', icon: 'home' },
  { page: 'grafik', label: 'Grafik', icon: 'chart-line' },
  { page: 'riwayat', label: 'Riwayat', icon: 'clock-arrow-up' },
  { page: 'info', label: 'Info', icon: 'info' },
];

const maintenanceLabels: Record<MaintenanceType, string> = {
  elektrolit: 'Ganti elektrolit',
  elektroda: 'Ganti elektroda',
  baseline: 'Reset baseline',
};

/** Upper end of the tube scale; readings above it show as full with an overflow mark. */
const TUBE_MAX = 0.8;
const tubePosition = (voltage: number) => `${Math.max(0, Math.min(100, (voltage / TUBE_MAX) * 100))}%`;

const pad = (id: number) => String(id).padStart(2, '0');

function FeedNotice({ feed, online }: { feed: Feed; online: boolean }) {
  if (!online) {
    return <p className={styles.notice} role="status">
      {feed.latest
        ? `Mode offline — menampilkan data tersimpan. Pembacaan terakhir ${formatReadingTime(feed.latest.ts)}.`
        : 'Mode offline — belum ada data tersimpan untuk ditampilkan.'}
    </p>;
  }
  if (feed.state === 'live') return null;
  return <p className={feed.state === 'error' ? styles.noticeError : styles.notice} role="status">
    {feed.state === 'error' ? (feed.error ?? 'Tidak dapat terhubung ke Firebase.') : 'Menghubungkan ke Firebase…'}
  </p>;
}

/** A measured value: mono digits with a smaller unit. */
function Readout({ value, unit, digits = 2, className }: { value: number | null | undefined; unit: string; digits?: number; className?: string }) {
  const ok = typeof value === 'number' && Number.isFinite(value);
  return <span className={`${styles.readout} ${className ?? ''}`}>
    <span className={styles.readoutValue}>{ok ? formatNumber(value, digits) : '--'}</span>
    <span className={styles.readoutUnit}>{unit}</span>
  </span>;
}

/** Plain timestamp of the reading being shown. */
function Freshness({ ts, now }: { ts: number; now: number }) {
  return <time className={styles.freshness} dateTime={new Date(ts * 1000).toISOString()} data-stale={isStale(ts, now)}>
    {formatReadingTime(ts, now)}
  </time>;
}

/** How long the device has been reporting without a break; ticks every second while online. */
function Uptime({ feed }: { feed: Feed }) {
  const now = useNow(1000);
  const start = sessionStart(feed.history, feed.latest);
  if (!feed.latest || start === null) return null;
  return <span className={styles.uptime} title={`Terhubung sejak ${formatReadingTime(start, now)} · data terakhir ${formatReadingTime(feed.latest.ts, now)}`}>
    <span className={styles.uptimeLabel}>aktif</span>
    <time dateTime={`PT${now - start}S`}>{formatUptime(now - start)}</time>
  </span>;
}

const nextReportLabel = { counting: 'Kiriman berikutnya', waiting: 'Menunggu kiriman…', late: 'Terlambat' } as const;

/** Countdown to the device's next report, so a quiet screen still shows the link is alive. */
function NextReportBar({ feed }: { feed: Feed }) {
  const now = useNow(1000);
  const latest = feed.latest;
  const interval = reportInterval(feed.history);
  if (!latest || isOffline(latest.ts, now, interval)) return null;
  const next = nextReport(latest.ts, now, interval);
  return <div className={styles.nextReport} data-state={next.state} title={`Kiriman terakhir ${formatReadingTime(latest.ts, now)}`}>
    <div className={styles.nextReportRow}>
      <span className={styles.nextReportLabel}>{nextReportLabel[next.state]}</span>
      {next.state !== 'waiting' && <span className={styles.nextReportTime}>{next.state === 'late' ? '+' : ''}{formatClock(next.seconds)}</span>}
    </div>
    <span className={styles.nextReportBar} aria-hidden="true"><span className={styles.nextReportFill} style={{ width: `${next.progress * 100}%` }} /></span>
  </div>;
}

/** Device link drawn like a scope trace: a moving wave while data arrives, a flat line when it stops. */
function LinkSignal({ feed, online }: { feed: Feed; online: boolean }) {
  const now = useNow(1000);
  const deviceOnline = feed.state === 'live' && feed.latest !== null && !isOffline(feed.latest.ts, now, reportInterval(feed.history));
  const state = !online ? 'offline' : feed.state === 'error' ? 'error' : feed.state === 'connecting' ? 'connecting' : deviceOnline ? 'online' : 'offline';
  const text = state === 'error' ? 'Koneksi gagal'
    : state === 'connecting' ? 'Menghubungkan'
      : state === 'online' ? 'Langsung'
        : feed.latest ? `${formatAgeShort(feed.latest.ts, now)} lalu` : 'Belum ada data';
  const title = !online ? 'Tidak ada koneksi internet; menampilkan pembacaan terakhir'
    : state === 'online' ? 'Perangkat sedang mengirim data'
      : state === 'offline' ? 'Perangkat tidak mengirim data; menampilkan pembacaan terakhir'
        : text;
  return <span className={styles.signal} data-state={state} title={title} role="status" aria-label={`Perangkat: ${title}`}>
    <svg viewBox="0 0 40 16" width="34" height="14" aria-hidden="true" focusable="false">
      {state === 'online' || state === 'connecting'
        ? <path className={styles.signalWave} d="M0 8q2.5-6 5-0t5 0 5 0 5 0 5 0 5 0 5 0 5 0 5 0 5 0 5 0 5 0 5 0 5 0 5 0 5 0" />
        : <path className={styles.signalFlat} d="M1 8h38" />}
    </svg>
    <span>{text}</span>
  </span>;
}

function Measurement({ label, value, unit, digits }: { label: string; value: number | null | undefined; unit: string; digits?: number }) {
  const missing = typeof value !== 'number';
  return <div className={styles.measure} data-missing={missing}>
    <span className={styles.label}>{label}</span>
    {missing ? <span className={styles.measureMissing} title="Belum dikirim perangkat">—</span> : <Readout value={value} unit={unit} digits={digits} />}
  </div>;
}

/** One water reading with a small scale; the shaded band is the usual range for seawater. */
function WaterCard({ label, value, unit, digits = 2, min, max, band }: {
  label: string; value: number | null | undefined; unit: string; digits?: number; min: number; max: number; band: [number, number];
}) {
  const ok = typeof value === 'number' && Number.isFinite(value);
  const at = (v: number) => `${Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100))}%`;
  const inBand = ok && value >= band[0] && value <= band[1];
  return <div className={styles.waterCard} data-state={!ok ? 'missing' : inBand ? 'ok' : 'off'}>
    <span className={styles.label}>{label}</span>
    <Readout value={value} unit={unit} digits={digits} className={styles.waterReadout} />
    <div className={styles.gauge} aria-hidden="true">
      <span className={styles.gaugeBand} style={{ left: at(band[0]), right: `calc(100% - ${at(band[1])})` }} />
      {ok && <span className={styles.gaugeMarker} style={{ left: at(value) }} />}
    </div>
  </div>;
}

const attentionOrder: Partial<Record<HealthStatus, number>> = { sensor: 0, ganti: 1, waspada: 2 };

/** Each cell's share of the pack voltage, as one horizontal bar. */
function PackBar({ cells, health, live }: { cells: { id: number; voltage: number | null }[]; health: CellHealth[]; live: boolean }) {
  const positive = cells.map(cell => (live && cell.voltage !== null && cell.voltage > 0 ? cell.voltage : 0));
  const sum = positive.reduce((total, value) => total + value, 0);
  return <figure className={styles.packBar}>
    <div className={styles.packTrack} role="img" aria-label={`Kontribusi tegangan tiap sel: ${cells.map((cell, index) => `Sel ${cell.id} ${sum > 0 ? Math.round((positive[index] / sum) * 100) : 0}%`).join(', ')}`}>
      {cells.map((cell, index) => {
        const share = sum > 0 ? positive[index] / sum : 0;
        return <span key={cell.id} className={styles.packSegment} data-health={live ? health[index].status : 'unknown'} data-empty={share === 0}
          style={share > 0 ? { flexGrow: share * 100 } : undefined}>{pad(cell.id)}</span>;
      })}
    </div>
  </figure>;
}

function CellTube({ voltage, status }: { voltage: number | null; status: HealthStatus }) {
  const invalid = voltage === null || voltage < 0;
  return <span className={styles.tube} aria-hidden="true" data-health={status}>
    <span className={styles.tubeGlass}>
      {!invalid && <span className={styles.tubeLiquid} style={{ height: tubePosition(voltage) }} />}
      <span className={styles.tubeMark} data-kind="replace" style={{ bottom: tubePosition(HEALTH_CFG.replaceAbs) }} />
      <span className={styles.tubeMark} data-kind="warn" style={{ bottom: tubePosition(HEALTH_CFG.warnAbs) }} />
    </span>
    {!invalid && voltage > TUBE_MAX && <span className={styles.tubeOver}>▲</span>}
  </span>;
}

interface CareGroup { recommendation: string; status: HealthStatus; cells: CellHealth[] }

/** One row per kind of fix, listing the cells that need it; most severe first. */
function careGroups(health: CellHealth[]): CareGroup[] {
  const groups = new Map<string, CareGroup>();
  for (const cell of health) {
    if (!(cell.status in attentionOrder) || !cell.recommendation) continue;
    const group = groups.get(cell.recommendation) ?? { recommendation: cell.recommendation, status: cell.status, cells: [] };
    if (attentionOrder[cell.status]! < attentionOrder[group.status]!) group.status = cell.status;
    group.cells.push(cell);
    groups.set(cell.recommendation, group);
  }
  return [...groups.values()].sort((a, b) => attentionOrder[a.status]! - attentionOrder[b.status]!);
}

function careSummary(group: CareGroup): string {
  if (group.status === 'sensor') return 'Pembacaan negatif';
  const unconfirmed = group.cells.every(cell => !cell.confirmed);
  const label = group.status === 'ganti' ? 'Di bawah batas ganti' : 'Tegangan turun';
  return unconfirmed ? `${label} · belum pasti` : label;
}

function Home({ feed, health }: { feed: Feed; health: CellHealth[] }) {
  const cells = makeCells(feed.latest);
  const ready = feed.latest !== null;
  const connected = feed.state === 'live';
  const now = useNow(1000);
  const groups = ready ? careGroups(health) : [];

  return <div className={styles.home}>
    <section className={styles.hero} aria-labelledby="pack-title">
      <div className={styles.heroTop}>
        <h1 id="pack-title" className={styles.label}>Tegangan paket</h1>
        {ready && feed.latest && (connected && !isOffline(feed.latest.ts, now, reportInterval(feed.history)) ? <Uptime feed={feed} /> : <Freshness ts={feed.latest.ts} now={now} />)}
      </div>
      {connected && <NextReportBar feed={feed} />}
      <Readout value={ready ? feed.latest?.total : null} unit="V" className={styles.heroReadout} />
      <PackBar cells={cells} health={health} live={ready} />
      <div className={styles.measurements} aria-label="Pengukuran listrik">
        <Measurement label="Arus" value={ready ? feed.latest?.current_mA : null} unit="mA" />
        <Measurement label="Daya" value={ready ? feed.latest?.power_mW : null} unit="mW" />
        <Measurement label="Energi" value={ready ? feed.latest?.energy_mWh : null} unit="mWh" />
      </div>
    </section>

    <section className={styles.water} aria-label="Kondisi air laut">
      <WaterCard label="SUHU AIR" value={ready ? feed.latest?.temp_C : null} unit="°C" digits={1} min={20} max={40} band={[26, 31]} />
      <WaterCard label="pH" value={ready ? feed.latest?.ph : null} unit="" min={0} max={14} band={[7.5, 8.4]} />
    </section>

    <section className={styles.cellsSection} aria-labelledby="cell-status-title">
      <header className={styles.sectionHead}>
        <h2 id="cell-status-title">Sel</h2>
        <a href="#/info" className={styles.headLink}>Ambang <Icon name="arrow-right" size={14} /></a>
      </header>
      <div className={styles.matrix}>
        {cells.map((cell, index) => {
          const status = ready ? health[index].status : 'unknown';
          return <a key={cell.id} href={`#/sel/${cell.id}`} className={styles.cellTile} data-health={status}
            style={{ animationDelay: `${index * 40}ms` }}
            aria-label={`Sel ${cell.id}, ${ready && cell.voltage !== null ? `${cell.voltage.toFixed(2)} volt` : 'tanpa data'}, ${healthLabels[status] === '—' ? 'status belum diketahui' : healthLabels[status]}`}>
            <span className={styles.cellHead}><span className={styles.cellName}>{pad(cell.id)}</span><i className={styles.dot} aria-hidden="true" /></span>
            <CellTube voltage={ready ? cell.voltage : null} status={status} />
            <Readout value={ready ? cell.voltage : null} unit="V" className={styles.cellVoltage} />
          </a>;
        })}
      </div>
    </section>

    <section className={styles.careSection} aria-labelledby="care-title">
      <header className={styles.sectionHead}>
        <h2 id="care-title">Tindakan</h2>
      </header>
      {groups.length ? <ol className={styles.careList}>
        {groups.map((group, index) => <li key={group.recommendation} className={styles.careItem} data-health={group.status} style={{ animationDelay: `${index * 60}ms` }}>
          <div className={styles.careBody}>
            <strong>{group.recommendation}</strong>
            <span>{careSummary(group)}</span>
          </div>
          <div className={styles.careTags}>
            {group.cells.map(cell => <a key={cell.id} href={`#/sel/${cell.id}`} className={styles.careTag} data-health={cell.status} title={cell.reason ?? undefined} aria-label={`Buka Sel ${cell.id}`}>{pad(cell.id)}</a>)}
          </div>
        </li>)}
      </ol> : <p className={styles.careEmpty}>{!ready ? 'Menunggu data…'
        : health.every(cell => cell.status === 'unknown') ? 'Data belum cukup' : 'Semua sel normal'}</p>}
    </section>
  </div>;
}

function CellDetail({ id, feed, health, allHealth }: { id: CellId; feed: Feed; health: CellHealth; allHealth: CellHealth[] }) {
  const cells = makeCells(feed.latest);
  const ready = feed.latest !== null;
  const now = useNow();
  const [busy, setBusy] = useState<MaintenanceType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const status = ready ? health.status : 'unknown';

  async function record(type: MaintenanceType) {
    setBusy(type);
    setError(null);
    try {
      await logMaintenance(id, type);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(null);
    }
  }

  const reason = !ready ? 'Menunggu data perangkat'
    : health.latest === null && health.voltage === null ? 'Perangkat belum mengirim data untuk sel ini'
      : health.reason ?? 'Dalam batas normal. Tidak ada peringatan.';

  return <div className={styles.detail}>
    <header className={styles.detailHeader}>
      <a href="#/beranda" className={styles.back}><Icon name="arrow-left" size={16} />Beranda</a>
      <div className={styles.detailTitle}>
        <h1><span className={styles.label}>Detail sel</span><span className={styles.detailIndex}>Sel {id}</span></h1>
        <span className={styles.statusBadge} data-health={status}><i aria-hidden="true" />{healthLabels[status] === '—' ? 'Tanpa data' : healthLabels[status]}</span>
      </div>
    </header>

    <nav className={styles.cellSelector} aria-label="Pilih sel baterai">
      {cells.map((item, index) => <a key={item.id} href={`#/sel/${item.id}`} aria-current={item.id === id ? 'page' : undefined}
        data-health={ready ? allHealth[index].status : 'unknown'} aria-label={`Sel ${item.id}`}>
        <span>S{pad(item.id)}</span>
        <Readout value={ready ? item.voltage : null} unit="V" className={styles.selectorValue} />
      </a>)}
    </nav>

    <section className={styles.voltageCard} aria-label={`Tegangan Sel ${id}`} data-health={status}>
      <div className={styles.voltageMain}>
        <span className={styles.label}>Pembacaan terakhir</span>
        <Readout value={ready ? health.latest : null} unit="V" className={styles.detailReadout} />
        <p className={styles.voltageReason}>{reason}</p>
        {ready && feed.latest && <Freshness ts={feed.latest.ts} now={now} />}
      </div>
      <CellTube voltage={ready ? health.latest : null} status={status} />
    </section>

    <dl className={styles.infoList}>
      <div><dt>Median 15 data</dt><dd>{health.voltage === null ? '--' : <Readout value={health.voltage} unit="V" />}</dd></div>
      <div><dt>Baseline</dt><dd>{health.baseline === null ? '--' : <Readout value={health.baseline} unit="V" />}</dd></div>
      <div><dt>Turun dari baseline</dt><dd>{health.dropPct === null ? '--' : <Readout value={health.dropPct} unit="%" digits={0} />}</dd></div>
      <div><dt>Selisih median sel</dt><dd>{health.peerPct === null ? '--' : <Readout value={health.peerPct} unit="%" digits={0} />}</dd></div>
      <div><dt>Laju 6 jam</dt><dd>{health.slope === null ? '--' : <Readout value={health.slope} unit="mV/j" digits={0} />}</dd></div>
      <div><dt>Terakhir dirawat</dt><dd>{health.lastMaintenance === null ? 'Belum tercatat' : `${formatAge(health.lastMaintenance)} lalu`}</dd></div>
    </dl>

    <section className={styles.miniChart}>
      <h2 className={styles.label}>Tren · 1 jam data terakhir</h2>
      <VoltageChart range="1h" cellId={id} history={feed.history} />
    </section>

    <section className={styles.actionSection} aria-labelledby="action-title">
      <h2 id="action-title" className={styles.label}>Catat perawatan</h2>
      <div className={styles.actionRow}>
        <button disabled={busy !== null} onClick={() => void record('elektrolit')}>{busy === 'elektrolit' ? 'Menyimpan…' : 'Ganti elektrolit'}</button>
        <button disabled={busy !== null} onClick={() => void record('elektroda')}>{busy === 'elektroda' ? 'Menyimpan…' : 'Ganti elektroda'}</button>
        <button className={styles.baselineButton} disabled={busy !== null} onClick={() => void record('baseline')}>{busy === 'baseline' ? 'Menyimpan…' : 'Reset baseline'}</button>
      </div>
      <p className={styles.actionNote}>Baseline dihitung ulang dari data satu jam setelah pencatatan. Waktu ini menjadi awal umur pakai sel.</p>
      {error && <p className={styles.actionError} role="alert">{error}</p>}
    </section>
  </div>;
}

function PageHeader({ index, title, subtitle }: { index: string; title: string; subtitle: string }) {
  return <header className={styles.pageHeader}>
    <span className={styles.label}>{index}</span>
    <h1>{title}</h1>
    <p>{subtitle}</p>
  </header>;
}

type ChartMetric = 'voltage' | UsageMetric | WaterMetric;

const chartMetrics: readonly { value: ChartMetric; label: string; title: string; subtitle: string }[] = [
  { value: 'voltage', label: 'Tegangan sel', title: 'Tegangan per sel', subtitle: 'Ketuk nama sel di legenda untuk menyembunyikan atau menampilkan garisnya.' },
  { value: 'current', label: 'Arus', title: 'Arus', subtitle: 'Grafik menunjukkan arus yang mengalir dari waktu ke waktu.' },
  { value: 'power', label: 'Daya', title: 'Daya', subtitle: 'Grafik menunjukkan daya yang dihitung dari tegangan paket dan arus.' },
  { value: 'energy', label: 'Energi', title: 'Energi', subtitle: 'Grafik menunjukkan energi kumulatif yang dicatat perangkat dari waktu ke waktu.' },
  { value: 'temp', label: 'Suhu air', title: 'Suhu air', subtitle: 'Grafik menunjukkan perubahan suhu air dari waktu ke waktu.' },
  { value: 'ph', label: 'pH', title: 'pH air', subtitle: 'Grafik menunjukkan perubahan pH air dari waktu ke waktu.' },
];

function Charts({ history }: { history: Feed['history'] }) {
  const [range, setRange] = useState<TimeRange>('24h');
  const [metric, setMetric] = useState<ChartMetric>('voltage');
  const now = useNow();
  const lastTs = history.length ? Math.max(...history.map(point => point.ts)) : null;
  const stale = lastTs !== null && isStale(lastTs, now);
  const active = chartMetrics.find(option => option.value === metric)!;
  return <div className={styles.chartPage}>
    <PageHeader index="Grafik" title={active.title} subtitle={active.subtitle} />
    <fieldset className={styles.metricSelector}>
      <legend className="sr-only">Pilih data yang digrafikkan</legend>
      {chartMetrics.map(option =>
        <label key={option.value}><input type="radio" name="metric" value={option.value} checked={metric === option.value} onChange={() => setMetric(option.value)} /><span>{option.label}</span></label>)}
    </fieldset>
    <fieldset className={styles.rangeSelector}>
      <legend className="sr-only">Rentang waktu grafik</legend>
      {([{ value: '1m', label: '1 mnt' }, { value: '5m', label: '5 mnt' }, { value: '1h', label: '1 jam' }, { value: '24h', label: '24 jam' }, { value: '7d', label: '7 hari' }] as const).map(option =>
        <label key={option.value}><input type="radio" name="range" value={option.value} checked={range === option.value} onChange={() => setRange(option.value)} /><span>{option.label}</span></label>)}
    </fieldset>
    <div className={styles.chartWrap}>
      {metric === 'voltage'
        ? <VoltageChart range={range} history={history} stale={stale} />
        : metric === 'temp' || metric === 'ph'
          ? <WaterChart metric={metric} history={history} range={range} stale={stale} />
          : <UsageChart metric={metric} history={history} range={range} stale={stale} />}
    </div>
  </div>;
}

function History({ maintenance }: { maintenance: MaintenanceRecord[] }) {
  return <div className={styles.history}>
    <PageHeader index="Riwayat" title="Log perawatan" subtitle="Penggantian elektrolit, elektroda, dan reset baseline. Terbaru di atas." />
    {maintenance.length ? <ol className={styles.logList} aria-label="Riwayat perawatan, terbaru lebih dulu">
      {maintenance.map((record, index) => <li key={record.id} className={styles.logItem} data-type={record.type} style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }}>
        <time>{formatTime(record.ts, true)}</time>
        <span className={styles.logDot} aria-hidden="true" />
        <div><strong>{maintenanceLabels[record.type]}</strong><span>Sel {record.cell}</span></div>
      </li>)}
    </ol> : <p className={styles.emptyState}>Belum ada catatan perawatan</p>}
  </div>;
}

function Info() {
  const pct = (value: number) => `${Math.round(value * 100)}%`;
  const volts = (value: number) => `${value.toFixed(2).replace('.', ',')} V`;
  const hours = (minutes: number) => minutes >= 1440 ? `${minutes / 1440} hari` : `${minutes / 60} jam`;
  return <div className={styles.info}>
    <PageHeader index="Info" title="Cara kerja sistem" subtitle="Metode perhitungan, ambang keputusan, koneksi perangkat, dan mode offline." />

    <section className={styles.infoSection}>
      <div className={styles.infoIntro}>
        <span className={styles.eyebrow}>Metode perhitungan</span>
        <h2>Status dihitung dari tegangan, bukan sensor kimia</h2>
        <p>Tegangan {CELL_COUNT} sel, arus, daya, dan energi dikirim perangkat ke Firebase. Status kesehatan sel tetap dihitung dari pola tegangan, riwayat pembacaan, dan catatan perawatan; hasilnya adalah estimasi untuk menentukan kapan sel perlu diperiksa</p>
      </div>
    </section>

    <section className={styles.infoSection} aria-labelledby="data-title">
      <h2 id="data-title" className={styles.sectionTitle}>Data yang dipakai</h2>
      <div className={styles.infoGrid}>
        <article className={styles.infoCard}><span className={styles.infoIndex}>01</span><h3>Tegangan {CELL_COUNT} sel</h3><p>Pembacaan terbaru dari perangkat, dikirim sekitar setiap 180 detik (3 menit) sebelum perangkat deep sleep; jeda antar pembacaan adalah hal normal. Tegangan total tidak dipakai untuk menilai satu sel karena sel lemah bisa tertutup oleh sel lain</p></article>
        <article className={styles.infoCard}><span className={styles.infoIndex}>02</span><h3>Arus dan energi</h3><p>INA226 mengirim arus dan tegangan bus. Daya dihitung dari tegangan paket × arus, lalu energi kumulatif (mWh) diakumulasi per interval dan kembali nol saat perangkat di-reset total. Ketiga besaran ini dapat dilihat pada halaman Grafik</p></article>
        <article className={styles.infoCard}><span className={styles.infoIndex}>03</span><h3>Riwayat pembacaan</h3><p>Hingga 2.880 pembacaan terakhir disimpan di aplikasi; riwayat ini dipakai untuk menghitung laju penurunan, persistensi status, dan grafik</p></article>
        <article className={styles.infoCard}><span className={styles.infoIndex}>04</span><h3>Catatan perawatan</h3><p>Waktu ganti elektrolit, ganti elektroda, atau reset baseline menjadi titik awal perhitungan umur pakai sel</p></article>
      </div>
    </section>

    <section className={styles.infoSection} aria-labelledby="connection-title">
      <h2 id="connection-title" className={styles.sectionTitle}>Koneksi perangkat</h2>
      <div className={styles.infoCard}>
        <dl className={styles.connectionList}>
          <div><dt>Alamat Database</dt><dd className={styles.mono}>{databaseHost || '--'}</dd></div>
          <div><dt>ID Perangkat</dt><dd className={styles.mono}>{deviceId || '--'}</dd></div>
          <div><dt>Interval Pembaruan</dt><dd className={styles.mono}>180 detik</dd></div>
        </dl>
        <p className={styles.infoFine}>Aplikasi membaca data perangkat dari Firebase Realtime Database. Satu-satunya yang ditulis aplikasi adalah catatan perawatan; tidak ada perintah yang dikirim ke perangkat.</p>
      </div>
    </section>

    <section className={styles.infoSection} aria-labelledby="display-title">
      <h2 id="display-title" className={styles.sectionTitle}>Tampilan &amp; mode offline</h2>
      <div className={styles.infoGrid}>
        <article className={styles.infoCard}><span className={styles.infoIndex}>01</span><h3>Responsif di semua layar</h3><p>Tata letak menyesuaikan lebar layar mulai dari 320 px. Di ponsel, navigasi berada di bawah; pada layar lebar, navigasi berpindah ke samping. Tombol, chip, dan tautan memiliki area sentuh minimal 44 px</p></article>
        <article className={styles.infoCard}><span className={styles.infoIndex}>02</span><h3>Data tersimpan saat offline</h3><p>Pembacaan terakhir disimpan di perangkat. Saat koneksi terputus, dashboard menampilkan data tersimpan, banner mode offline, dan waktu pembacaan terakhir. Grafik, tabel, dan riwayat tetap bisa dibuka</p></article>
        <article className={styles.infoCard}><span className={styles.infoIndex}>03</span><h3>Bisa dipasang ke layar utama</h3><p>Lewat menu browser, dashboard dapat dipasang seperti aplikasi. Tampilan aplikasi disimpan service worker sehingga tetap terbuka tanpa jaringan; pembaruan data tetap memerlukan koneksi</p></article>
        <article className={styles.infoCard}><span className={styles.infoIndex}>04</span><h3>Format angka lokal</h3><p>Desimal memakai koma dan minus tipografis, misalnya −0,03 V. Satuan mengikuti besaran: V, mA, mW, mWh, °C, dan pH</p></article>
      </div>
    </section>

    <section className={styles.infoSection} aria-labelledby="baseline-title">
      <h2 id="baseline-title" className={styles.sectionTitle}>Baseline dan sinyal</h2>
      <div className={styles.infoCard}>
        <h3>Baseline per sel</h3>
        <p>Baseline adalah nilai median tegangan selama 1 jam pertama setelah perawatan terakhir; kalau belum ada catatan perawatan, aplikasi memakai 1 jam pertama dari riwayat yang tersedia; baseline menjadi pembanding utama, sehingga sel dengan tegangan awal rendah tidak otomatis dianggap rusak</p>
        <div className={styles.formulaList}>
          <div className={styles.formula}><span>Penurunan dari baseline</span><code>(baseline − V) ÷ baseline × 100%</code></div>
          <div className={styles.formula}><span>Jarak dari median sel</span><code>(median − V) ÷ median × 100%</code></div>
          <div className={styles.formula}><span>Laju perubahan</span><code>regresi linear 6 jam, mV/jam</code></div>
        </div>
        <p className={styles.infoFine}>Median {CELL_COUNT} sel dihitung dari nilai terkini yang sudah dihaluskan; laju hanya dihitung jika ada minimal 10 titik dan rentang data minimal 3 jam; nilai laju negatif berarti tegangan sedang turun</p>
      </div>
    </section>

    <section className={styles.infoSection} aria-labelledby="rules-title">
      <h2 id="rules-title" className={styles.sectionTitle}>Ambang keputusan</h2>
      <div className={styles.ruleGrid}>
        <article className={styles.ruleCard} data-health="waspada">
          <header><span>Waspada</span><strong>{hours(HEALTH_CFG.warnHoldMinutes)}</strong></header>
          <ul>
            <li><span>Tegangan</span><b>&lt; {volts(HEALTH_CFG.warnAbs)}</b></li>
            <li><span>Turun dari baseline</span><b>&gt; {pct(HEALTH_CFG.warnDrop)}</b></li>
            <li><span>Di bawah median sel</span><b>&gt; {pct(HEALTH_CFG.peerDrop)}</b></li>
          </ul>
          <p>Cukup salah satu kondisi, lalu bertahan 6 jam; artinya sel mulai perlu dipantau, belum harus diganti</p>
        </article>
        <article className={styles.ruleCard} data-health="ganti">
          <header><span>Ganti</span><strong>{hours(HEALTH_CFG.replaceHoldMinutes)}</strong></header>
          <ul>
            <li><span>Tegangan</span><b>&lt; {volts(HEALTH_CFG.replaceAbs)}</b></li>
            <li><span>Turun dari baseline</span><b>&gt; {pct(HEALTH_CFG.replaceDrop)}</b></li>
            <li><span>Di bawah median sel</span><b>&gt; {pct(HEALTH_CFG.peerReplaceDrop)}</b></li>
          </ul>
          <p>Cukup salah satu kondisi, lalu bertahan 24 jam; tujuannya mencegah penggantian karena lonjakan sesaat</p>
        </article>
      </div>
      <p className={styles.infoNote}>Status “Ganti” juga bisa bertahan sementara setelah sebelumnya aktif, sampai tegangan pulih di atas {volts(HEALTH_CFG.warnAbs)} dan penurunan kembali di bawah {pct(HEALTH_CFG.warnDrop)}; ini disebut histeresis, supaya status tidak berkedip; pengecekan persistensi juga dimulai dari perawatan terakhir, sehingga data sebelum penggantian tidak ikut menahan status baru</p>
    </section>

    <section className={styles.infoSection} aria-labelledby="recommendation-title">
      <h2 id="recommendation-title" className={styles.sectionTitle}>Elektrolit atau elektroda?</h2>
      <div className={styles.recommendGrid}>
        <article className={styles.recommendCard}>
          <span className={styles.recommendLabel}>Elektrolit</span>
          <h3>Ganti elektrolit</h3>
          <p>Dipilih saat tegangan turun perlahan dari baseline, sel lebih rendah dari median, atau tegangan sudah melewati batas aman; pola ini paling sering menunjukkan elektrolit mulai jenuh atau kehilangan kemampuan menghantarkan ion</p>
        </article>
        <article className={styles.recommendCard}>
          <span className={styles.recommendLabel}>Elektroda</span>
          <h3>Periksa / ganti elektroda</h3>
          <p>Dipilih saat laju penurunan sangat cepat (di bawah {HEALTH_CFG.slopeWarn} mV/jam); penurunan tajam lebih mencurigakan untuk korosi, passivation, atau kontak elektroda yang memburuk</p>
        </article>
      </div>
    </section>

    <section className={styles.infoSection} aria-labelledby="flow-title">
      <h2 id="flow-title" className={styles.sectionTitle}>Urutan perhitungan</h2>
      <ol className={styles.flowList}>
        <li><span>1</span><div><strong>Ambil data terbaru</strong><p>{CELL_COUNT} tegangan sel, arus, energi, dan waktu pembacaan dari Firebase</p></div></li>
        <li><span>2</span><div><strong>Hitung baseline</strong><p>Median 1 jam pertama setelah perawatan terakhir masing-masing sel</p></div></li>
        <li><span>3</span><div><strong>Hitung tiga sinyal</strong><p>Penurunan relatif, jarak dari median {CELL_COUNT} sel, dan laju 6 jam</p></div></li>
        <li><span>4</span><div><strong>Cek persistensi</strong><p>6 jam untuk waspada, 24 jam untuk ganti; minimal 80% pembacaan pada jendela waktu harus memenuhi syarat</p></div></li>
        <li><span>5</span><div><strong>Tentukan rekomendasi</strong><p>Prioritaskan laju tajam untuk elektroda, lalu penurunan tegangan untuk elektrolit</p></div></li>
      </ol>
    </section>

    <section className={styles.infoSection} aria-labelledby="limits-title">
      <h2 id="limits-title" className={styles.sectionTitle}>Yang perlu diingat</h2>
      <div className={styles.infoWarning}>
        <p><strong>Bandingkan pada kondisi beban yang sama</strong>: Tegangan saat sel diberi beban bisa lebih rendah daripada saat istirahat; kalibrasi ambang dari 2–3 siklus nyata sebelum mengambil keputusan besar</p>
        <p><strong>Angka ini titik awal</strong>: Setelah data satu minggu terkumpul, sesuaikan ambang pada konfigurasi aplikasi jika penggantian terasa terlalu cepat atau terlalu lambat</p>
      </div>
    </section>
  </div>;
}

export default function App() {
  const hash = useSyncExternalStore(subscribeToRoute, routeSnapshot);
  const route = parseRoute(hash);
  const feed = useBatteryFeed();
  const online = useOnlineStatus();
  const health = useCellHealth(feed);
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  const main = useRef<HTMLElement>(null);
  const activeTab = route.page === 'detail' ? 'beranda' : route.page;
  const pageLabel = route.page === 'detail' ? `Detail Sel ${route.cellId}` : tabs.find(tab => tab.page === route.page)!.label;

  useEffect(() => {
    document.title = `${pageLabel} | Elexea`;
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [hash, pageLabel]);

  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'dark' ? '#071318' : '#edf1f0');
    try { localStorage.setItem('elexea-theme-v1', next); } catch { /* Storage can be blocked; the theme still works for this session. */ }
  }

  return <div className={styles.shell}>
    <a className={styles.skipLink} href="#main-content" onClick={event => { event.preventDefault(); main.current?.focus(); }}>Lewati ke konten</a>
    <header className={styles.topBar}>
      <a href="#/beranda" className={styles.brand} title="Elexea · ke beranda">
        <Wordmark className={styles.wordmark} markClassName={styles.wordmarkE} />
      </a>
      <div className={styles.topActions}>
        <LinkSignal feed={feed} online={online} />
        <button className={styles.themeButton} onClick={toggleTheme} aria-label={`Aktifkan tema ${theme === 'light' ? 'gelap' : 'terang'}`} aria-pressed={theme === 'dark'}>
          <Icon name={theme === 'light' ? 'moon' : 'sun'} size={18} />
        </button>
      </div>
    </header>
    <nav className={styles.bottomNav} aria-label="Navigasi utama">
      {tabs.map(tab => {
        const selected = tab.page === activeTab;
        return <a key={tab.page} href={`#/${tab.page}`} aria-current={selected ? 'page' : undefined}>
          <Icon name={tab.icon} /><span>{tab.label}</span>
        </a>;
      })}
      <p className={styles.navFoot}>Perangkat <code>{deviceId ? `${deviceId.slice(0, 6)}…` : '--'}</code></p>
    </nav>
    <div className={styles.content}>
      <FeedNotice feed={feed} online={online} />
      <p className="sr-only" role="status">{!online ? 'Mode offline, menampilkan data tersimpan' : feed.state === 'live' ? 'Pembacaan dari Firebase' : feed.state === 'error' ? `Koneksi bermasalah: ${feed.error}` : 'Menghubungkan ke Firebase'}</p>
      <main id="main-content" className={styles.main} tabIndex={-1} ref={main}>
        {route.page === 'beranda' && <Home feed={feed} health={health} />}
        {route.page === 'detail' && <CellDetail id={route.cellId!} feed={feed} health={health.find(cell => cell.id === route.cellId)!} allHealth={health} />}
        {route.page === 'grafik' && <Charts history={feed.history} />}
        {route.page === 'riwayat' && <History maintenance={feed.maintenance} />}
        {route.page === 'info' && <Info />}
      </main>
    </div>
  </div>;
}
