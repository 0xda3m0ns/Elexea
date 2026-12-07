<div align="center">

# Elexea

**Adaptive Multi-Cell Saltwater Battery Matrix with Intelligent Voltage Collapse Prevention for Marine IoT**

Baterai air laut delapan sel berbasis *Hardware-Software Co-Design* dengan pemantauan telemetri dan estimasi perawatan melalui web dashboard (PWA).

![Status](https://img.shields.io/badge/status-prototype-orange)
![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-20232A?logo=react&logoColor=61DAFB)
![Firebase](https://img.shields.io/badge/Firebase-RTDB-FFCA28?logo=firebase&logoColor=black)
![ESP32-C3](https://img.shields.io/badge/ESP32--C3-E7352C?logo=espressif&logoColor=white)
![Arduino](https://img.shields.io/badge/Arduino-00979D?logo=arduino&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?logo=pwa&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

</div>

---

## Daftar Isi

- [Tentang Proyek](#tentang-proyek)
- [Screenshots](#screenshots)
- [Fitur Utama](#fitur-utama)
- [Arsitektur & Cara Kerja](#arsitektur--cara-kerja)
  - [Diagram Sistem](#diagram-sistem)
  - [Alur Pemantauan](#alur-pemantauan)
  - [Struktur Data Firebase](#struktur-data-firebase)
- [Estimasi Perawatan Sel](#estimasi-perawatan-sel)
- [Web Dashboard](#web-dashboard)
  - [Halaman dan Tampilan](#halaman-dan-tampilan)
  - [Mode Offline dan PWA](#mode-offline-dan-pwa)
- [Tech Stack](#tech-stack)
- [Memulai](#memulai)
  - [Prasyarat](#prasyarat)
  - [Instalasi](#instalasi)
  - [Konfigurasi Firebase](#konfigurasi-firebase)
  - [Menjalankan Web Dashboard](#menjalankan-web-dashboard)
  - [Firmware (ESP32-C3)](#firmware-esp32-c3)
- [Struktur Proyek](#struktur-proyek)
- [Pengujian](#pengujian)
- [Keterbatasan](#keterbatasan)
- [Tim & Peran](#tim--peran)
- [Kontributor](#kontributor)
- [Lisensi](#lisensi)

---

## Tentang Proyek

Elexea adalah prototipe sumber daya air laut portabel berbasis *Hardware-Software Co-Design*. Sistem ini terdiri atas **delapan sel independen** (anoda Aluminium, katoda Karbon, elektrolit air laut) yang dapat diaktifkan cukup dengan menuangkan air laut ke dalam tabung sel.

### Masalah yang Diselesaikan

Di kawasan pesisir dan wilayah 3T, perangkat pemantauan seperti sensor kualitas air pada keramba jaring apung sulit dielektrifikasi secara berkelanjutan:

| Sumber Daya | Kendala di Lapangan |
|---|---|
| Panel surya | Rentan biofouling dan kerak garam, efisiensi menurun cepat, memerlukan pembersihan rutin |
| Baterai litium sekali pakai | Penggantian berkala di lokasi terpencil membutuhkan biaya logistik dan transportasi laut |

Baterai air laut murah dan aman, namun setiap sel rentan terhadap polarisasi serta pasivasi (terbentuknya lapisan hidroksida pada elektroda) yang memicu *voltage collapse*.

### Pendekatan Elexea

Riset baterai air laut umumnya berfokus pada material dan kimia sel tunggal. Elexea menargetkan **manajemen di tingkat sistem (array)**: kondisi tiap sel dipantau secara individual lalu dibandingkan terhadap *baseline* awal, median antarsel, dan laju penurunan tegangan. Dashboard menerjemahkan pola tersebut menjadi status kesehatan dan rekomendasi perawatan (penggantian elektrolit, pemeriksaan elektroda, atau pengecekan sensor) sehingga keputusan perawatan berbasis data tetap dapat diambil meski tanpa aktuasi otomatis.

Target kinerja bertingkat: minimal menyalakan lampu LED penerangan perahu, dan maksimal mengisi daya ponsel melalui keluaran USB 5 V.

---

## Screenshots

<p align="center">
  <img src="docs/screenshots/dashboard.png" alt="Dashboard Elexea halaman Beranda: tegangan paket 3,28 V, kontribusi 8 sel, suhu air, pH, dan daftar tindakan perawatan" width="100%">
</p>

*Halaman Beranda: tegangan paket, kontribusi 8 sel, metrik arus/daya/energi, suhu air, pH, serta matriks status sel dan rekomendasi perawatan.*

Diagram arsitektur sistem tersedia pada bagian [Diagram Sistem](#diagram-sistem).

---

## Fitur Utama

- **Pemantauan telemetri 8 sel**: tegangan tiap sel, tegangan total paket, arus, daya, energi kumulatif, suhu air, dan pH dikirim tiap ~3 menit sebelum perangkat masuk *deep sleep*.
- **Indikator status koneksi langsung**: menampilkan status koneksi perangkat (gelombang aktif/datar), waktu aktif sesi (*uptime*), serta hitung mundur ke pengiriman data berikutnya.
- **Grafik interaktif & tabel data**: grafik SVG responsif untuk tegangan 8 sel, arus, daya, energi kumulatif, suhu air (pita acuan 26–31 °C), dan pH (pita acuan 7,5–8,4) dengan rentang 1 menit–7 hari, sumbu X/Y, legenda yang dapat disembunyikan/ditampilkan per sel, serta tabel data yang dapat dibuka.
- **Estimasi perawatan per sel**: evaluasi otomatis berdasarkan tegangan absolut, penurunan terhadap *baseline*, selisih terhadap median 8 sel, laju penurunan 6 jam, serta deteksi anomali pembacaan negatif (indikasi gangguan kabel/sensor).
- **Pencatatan perawatan & reset *baseline***: mencatat ganti elektrolit, ganti elektroda, atau reset *baseline* per sel ke Firebase sebagai riwayat umur pakai.
- **Desain responsif & tema terang/gelap**: tata letak mulai lebar 320 px tanpa *horizontal overflow*, navigasi bawah di ponsel dan *sidebar* mulai 1024 px, target sentuh minimal 44 px, dukungan *safe-area* iOS, serta tema terang/gelap.
- **Mode offline & PWA**: *app shell* di-cache melalui *service worker* dan snapshot telemetri disimpan di `localStorage` (retensi 30 hari) agar pembacaan terakhir, grafik, dan riwayat tetap dapat dibuka saat koneksi terputus.

> **Status implementasi:** Firmware dan dashboard saat ini berfokus pada pemantauan, pencatatan perawatan, dan estimasi kesehatan sel; aktuasi atau rotasi sel otomatis belum diimplementasikan.

---

## Arsitektur & Cara Kerja

### Diagram Sistem

```mermaid
flowchart TD
    subgraph CELLS[Matriks 8 Sel Air Laut]
        C1[Sel 1]
        C2[Sel 2]
        C3[Sel 3]
        C4[Sel 4]
        C5[Sel 5]
        C6[Sel 6]
        C7[Sel 7]
        C8[Sel 8]
    end

    CELLS --> SENS[Sensor: ADS1115 ×2,<br/>INA226 I2C, DS18B20, pH analog]
    CELLS --> BOOST[Boost Converter]
    BOOST --> SC[Superkapasitor]
    SC --> CHG[Modul Pengisian + Baterai Penyangga]
    CHG --> OUT[Output USB 5 V / LED]

    SENS --> MCU[ESP32-C3]
    MCU <-->|Firebase Realtime Database| WEB[Web Dashboard PWA]
```

| Lapisan | Tanggung Jawab |
|---|---|
| **Hardware** | Jalur daya 8 sel (boost converter, superkapasitor, penyangga) dan akuisisi sensor tegangan, arus, suhu, serta pH |
| **Firmware** | Membaca sensor, menghitung tegangan murni per sel, daya/energi, sinkronisasi waktu NTP, mengirim data ke Firebase tiap ~3 menit, lalu *deep sleep* |
| **Web Dashboard** | Berlangganan data *real-time* dari Firebase, menyimpan snapshot offline, menghitung estimasi perawatan sel, menampilkan grafik dan log perawatan |

### Alur Pemantauan

1. ESP32-C3 bangun dari *deep sleep*, membaca tegangan kumulatif Sel 1–4 (`ADS1115 #1`) dan Sel 5–8 melalui pembagi tegangan 1:2 (`ADS1115 #2`), arus & tegangan bus (`INA226`), suhu air (`DS18B20`), serta pH analog.
2. Firmware menghitung tegangan murni tiap sel (dikoreksi dengan `KALIBRASI_SEL[8]`), daya, dan akumulasi energi (`RTC_DATA_ATTR`), lalu mengirim JSON ke `devices/<DEVICE_ID>/latest` dan mendorong entri baru ke `devices/<DEVICE_ID>/history`.
3. Dashboard memuat hingga 2.880 pembacaan terakhir, menghaluskan nilai tiap sel, lalu membandingkannya dengan *baseline*, median antarsel, dan laju 6 jam untuk menetapkan status dan rekomendasi.
4. Saat pengguna mencatat perawatan (*Ganti elektrolit*, *Ganti elektroda*, atau *Reset baseline*) di halaman detail sel, catatan disimpan ke `devices/<DEVICE_ID>/maintenance` dan *baseline* sel dihitung ulang dari data 1 jam setelah pencatatan.

### Struktur Data Firebase

Perangkat menulis telemetri ke `devices/<DEVICE_ID>/latest` dan `devices/<DEVICE_ID>/history/<pushId>`:

```json
{
  "ts": 1733300000,
  "cells": [0.612, 0.605, 0.598, 0.610, 0.595, 0.602, 0.589, 0.608],
  "total": 4.819,
  "current_mA": 12.345,
  "power_mW": 59.491,
  "energy_mWh": 148.725,
  "temp_C": 28.45,
  "ph": 8.05
}
```

Dashboard hanya menulis catatan perawatan ke `devices/<DEVICE_ID>/maintenance/<pushId>` (tidak mengirim perintah ke perangkat):

```json
{
  "ts": 1733300000,
  "cell": 3,
  "type": "elektrolit"
}
```

Nilai `type` yang didukung: `"elektrolit"`, `"elektroda"`, atau `"baseline"`.

---

## Estimasi Perawatan Sel

Status tiap sel dihitung di sisi dashboard dari riwayat tegangan menggunakan konfigurasi `HEALTH_CFG` di [`src/data/health.ts`](src/data/health.ts). Tegangan tiap sel terlebih dahulu dihaluskan dengan **median dari 15 pembacaan terakhir**, sedangkan *baseline* diambil dari median 1 jam pertama setelah catatan perawatan terakhir (atau 1 jam pertama riwayat yang tersedia).

| Sinyal | Waspada | Ganti | Keterangan |
|---|---|---|---|
| Pembacaan negatif (`< 0 V`) | — | — | Memicu status **Cek sensor** (*Periksa kabel tap dan sensor ADC*) |
| Tegangan absolut | `< 0,45 V` | `< 0,40 V` | Berdasarkan nilai median 15 data |
| Penurunan dari *baseline* | `> 20%` | `> 30%` | `(baseline − V) ÷ baseline × 100%` |
| Di bawah median 8 sel | `> 15%` | `> 25%` | `(median − V) ÷ median × 100%` |
| Laju penurunan 6 jam | `< −20 mV/jam` | — | Regresi linear (min. 10 titik, rentang min. 3 jam) |
| Persistensi minimum | 6 jam | 24 jam | Minimal 80% pembacaan pada jendela waktu memenuhi syarat |

**Logika keputusan tambahan:**
- **Riwayat belum cukup**: jika ambang terlewati namun rentang data belum cukup untuk membuktikan persistensi, sel tetap ditandai **Waspada** dengan keterangan *"data belum cukup untuk memastikan"*.
- **Histeresis**: status **Ganti** dipertahankan selama kondisi peringatan masih terpenuhi agar status tidak berkedip; pengecekan persistensi direset mulai dari waktu perawatan terakhir.
- **Prioritas rekomendasi**: laju turun tajam (`< −20 mV/jam`) merekomendasikan *Periksa / ganti elektroda*; ketertinggalan dari median sel merekomendasikan *Periksa sel / ganti elektrolit*; penurunan bertahap lainnya merekomendasikan *Ganti elektrolit*.

> Ambang pada `HEALTH_CFG` merupakan titik awal dan perlu dikalibrasi ulang setelah terkumpul data beberapa siklus pemakaian nyata pada kondisi beban yang konsisten.

---

## Web Dashboard

### Halaman dan Tampilan

| Halaman | Rute Hash | Isi |
|---|---|---|
| **Beranda** | `#/beranda` | Tegangan paket, bar kontribusi 8 sel, arus/daya/energi, kartu suhu air & pH, matriks 8 tabung sel, dan daftar tindakan perawatan |
| **Detail sel** | `#/sel/1` – `#/sel/8` | Pembacaan terakhir, median 15 data, *baseline*, % turun, selisih median, laju 6 jam, grafik tren 1 jam, dan tombol pencatatan perawatan |
| **Grafik** | `#/grafik` | Pemilih metrik (*Tegangan sel*, *Arus*, *Daya*, *Energi*, *Suhu air*, *pH*), rentang `1 mnt`–`7 hari`, grafik SVG bersumbu X/Y, legenda interaktif, dan tabel data |
| **Riwayat** | `#/riwayat` | Log kronologis penggantian elektrolit, elektroda, dan reset *baseline* (terbaru di atas) |
| **Info** | `#/info` | Penjelasan metode perhitungan, rumus sinyal, ambang keputusan, info koneksi database/perangkat, dan cara kerja mode offline |

Tata letak responsif mulai lebar 320 px tanpa *horizontal scroll*. Pada layar `< 1024 px`, navigasi ditempatkan di bagian bawah (dipangkas pada *landscape* berlayar pendek); mulai `1024 px`, navigasi beralih menjadi *sidebar*. Semua kontrol interaktif memenuhi target sentuh minimal 44 px dan mendukung *safe-area* iOS.

### Mode Offline dan PWA

- **App shell**: `vite-plugin-pwa` (Workbox) melakukan *precache* HTML, JS, CSS, font, ikon, dan manifest sehingga aplikasi tetap dapat dibuka tanpa jaringan.
- **Snapshot data**: pembacaan terbaru, riwayat (hingga 2.880 titik; dipangkas ke 720 titik terbaru jika kuota penyimpanan penuh), dan log perawatan disimpan otomatis ke `localStorage` dengan masa simpan 30 hari.
- **Banner offline**: saat koneksi terputus, dashboard menampilkan banner *"Mode offline — menampilkan data tersimpan"* beserta waktu pembacaan terakhir. Pembaruan data dan pencatatan perawatan tetap membutuhkan koneksi ke Firebase.
- **Instalasi PWA**: dapat dipasang ke layar utama melalui menu browser (dilengkapi `public/manifest.webmanifest` serta ikon 192/512/maskable/Apple Touch).

---

## Tech Stack

| Lapisan | Teknologi |
|---|---|
| Sel elektrokimia | Aluminium (anoda), Karbon (katoda), elektrolit air laut |
| Mikrokontroler | ESP32-C3 Mini |
| Manajemen daya | Boost converter, superkapasitor, modul pengisian + baterai penyangga |
| Sensor | ADS1115 ×2 (ADC 16-bit I2C), INA226 (arus/tegangan I2C), DS18B20 (suhu 1-Wire), sensor pH analog |
| Konektivitas & Backend | WiFi 2.4 GHz, NTP, Firebase Authentication & Firebase Realtime Database |
| Frontend & PWA | Vite 7, TypeScript 5.9, React 19, CSS Modules, Geist / Geist Mono (`@fontsource-variable`), `vite-plugin-pwa` |
| Pengujian | Vitest 5 (unit & SSR render) |

---

## Memulai

### Prasyarat

- [Node.js](https://nodejs.org/) (disarankan versi LTS) dan npm
- [Arduino IDE](https://www.arduino.cc/en/software) dengan board **ESP32-C3** dan pustaka berikut:
  - `Adafruit ADS1X15`
  - `INA226_WE`
  - `OneWire` (diuji pada v2.3.8)
  - `DallasTemperature` (diuji pada v4.0.3)
  - `Firebase ESP Client`

### Instalasi

```bash
# Clone repositori
git clone https://github.com/Elexeaa/App.git
cd App

# Pasang dependensi web dashboard
npm install
```

### Konfigurasi Firebase

Salin berkas contoh environment lalu isi sesuai konfigurasi proyek Firebase Anda:

```bash
cp .env.example .env
```

| Variabel | Keterangan |
|---|---|
| `VITE_FIREBASE_API_KEY` | Web API key proyek Firebase |
| `VITE_FIREBASE_AUTH_DOMAIN` | Auth domain Firebase |
| `VITE_FIREBASE_PROJECT_ID` | ID proyek Firebase |
| `VITE_FIREBASE_DATABASE_URL` | URL Firebase Realtime Database |
| `VITE_FIREBASE_EMAIL` / `VITE_FIREBASE_PASSWORD` | Akun autentikasi Email/Password untuk membaca & mencatat perawatan |
| `VITE_FIREBASE_DEVICE_ID` | ID perangkat di bawah node `/devices/<DEVICE_ID>` |

> `.env` sudah terdaftar di `.gitignore`. Karena variabel `VITE_*` dibundel ke sisi klien (browser), batasi hak akses akun melalui Firebase Realtime Database Security Rules (izinkan baca `/devices/<DEVICE_ID>` dan tulis hanya pada `/maintenance`).

### Menjalankan Web Dashboard

```bash
# Mode pengembangan (tersedia di jaringan lokal lewat --host 0.0.0.0)
npm run dev

# Cek tipe TypeScript dan build produksi (termasuk precache service worker PWA)
npm run build

# Pratinjau hasil build produksi dan pengujian service worker offline
npm run preview
```

### Firmware (ESP32-C3)

Kode firmware berada di [`firmware/elexea.ino`](firmware/elexea.ino) dan diunggah melalui Arduino IDE ke board ESP32-C3.

#### Kredensial Firmware (wajib, sebelum build)

Kredensial **tidak** disimpan di `elexea.ino`. Firmware memuat `secrets.h` yang diabaikan oleh `.gitignore`:

```bash
cd firmware
cp secrets.example.h secrets.h    # lalu isi WiFi + Firebase asli
```

| Makro di `secrets.h` | Keterangan |
|---|---|
| `WIFI_SSID` / `WIFI_PASSWORD` | Kredensial WiFi 2.4 GHz |
| `API_KEY` / `DATABASE_URL` | Konfigurasi proyek Firebase |
| `DEVICE_EMAIL` / `DEVICE_PASS` | Akun autentikasi perangkat |
| `DEVICE_ID` | Node tujuan: `/devices/<DEVICE_ID>/...` |

Jika `secrets.h` tidak ada atau tidak lengkap, kompilasi berhenti dengan `#error` yang menyebut berkas mana yang harus dibuat. Yang boleh ikut repo hanya `secrets.example.h` (placeholder).

> **Catatan:** menyembunyikan kredensial dari repo **tidak** membuat firmware aman dari pembongkaran. String tetap tertanam di binary `.bin`, jadi jangan commit hasil build dan batasi dampaknya lewat Firebase Rules + kredensial per perangkat yang bisa dicabut.

#### Pemetaan Pin & Alamat I2C

| Komponen | Pin / Alamat | Keterangan |
|---|---|---|
| Bus I2C | `GPIO 8` (SDA), `GPIO 9` (SCL) | Digunakan bersama ADS1115 ×2 dan INA226 |
| `ADS1115 #1` | `0x48` (ADDR → GND) | Tegangan kumulatif Sel 1–4 (langsung) |
| `ADS1115 #2` | `0x49` (ADDR → 3.3V) | Tegangan kumulatif Sel 5–8 (pembagi tegangan 1:2) |
| `INA226` | `0x44` | Arus & tegangan bus (`shunt 0,1 Ω`, maks `0,4 A`, rata-rata 64 sampel) |
| `DS18B20` | `GPIO 3` | Data suhu 1-Wire (+ resistor pull-up 4,7 kΩ ke 3,3 V) |
| Sensor pH | `GPIO 4` (`ADC1_CH4`) | Output analog PO (10 sampel, buang 2 terendah & 2 tertinggi) |

#### Parameter Utama di Awal File

| Parameter | Keterangan |
|---|---|
| `MODE_HEMAT` | `true`: bangun → baca → kirim → *deep sleep*; `false`: menyala terus (baca tiap 1 dtk) untuk kalibrasi via Serial Monitor |
| `INTERVAL_TIDUR_DETIK` | Jeda antar kirim pada `MODE_HEMAT` (default `180` detik) |
| `MODE_KIRIM_3_MENIT` | Berlaku saat `MODE_HEMAT false`: `true` kirim tiap 3 menit, `false` kirim tiap ~1 detik |
| `KALIBRASI_SEL[8]` | Offset koreksi tegangan per sel (V) |
| `calibration_value` | Konstanta kalibrasi sensor pH (`ph = -5,70 × V + calibration_value`) |

> **Kebijakan keamanan:** kredensial firmware hanya boleh berada di `secrets.h` (diabaikan Git). Jangan commit hasil build seperti `dist/`, `*.bin`, atau `*.elf` karena string kredensial ikut tertanam di binary. Lihat [`SECURITY.md`](SECURITY.md) untuk detail dan cara melaporkan masalah keamanan.

---

## Struktur Proyek

```text
App/
├── firmware/
│   ├── elexea.ino            # Firmware ESP32-C3 (Arduino)
│   ├── secrets.example.h     # Template kredensial (aman di-commit)
│   └── secrets.h             # Kredensial asli (lokal, di-.gitignore)
├── public/
│   ├── assets/icons/         # Aset ikon SVG antarmuka
│   ├── icons/                # Ikon PWA (192, 512, maskable, apple-touch)
│   ├── favicon.svg
│   └── manifest.webmanifest
├── docs/
│   └── screenshots/          # Tangkapan layar dashboard untuk README
├── src/
│   ├── components/           # LineChart, VoltageChart, WaterChart, Icon & utilitas skala/label/seri
│   ├── data/                 # Telemetri Firebase & snapshot offline, evaluasi kesehatan sel, routing sel
│   ├── styles/               # Token warna terang/gelap (tokens.css) & gaya global
│   ├── App.tsx               # Halaman Beranda, Detail Sel, Grafik, Riwayat, Info
│   ├── App.module.css
│   └── main.tsx
├── .env.example              # Template konfigurasi Firebase
├── .gitignore
├── index.html
├── package.json
├── package-lock.json
├── tsconfig.json
├── vite.config.ts            # Konfigurasi Vite, Vitest, dan vite-plugin-pwa
├── SECURITY.md               # Kebijakan keamanan & pelaporan
└── README.md
```

---

## Pengujian

```bash
# Jalankan seluruh 108 tes unit dan render SSR (Vitest)
npm test

# Verifikasi tipe TypeScript dan build produksi beserta precache PWA
npm run build
```

Cakupan pengujian unit & SSR pada `src/**/*.test.ts`:
- **Grafik**: skala sumbu otomatis (`chartScale`), pemotongan rentang waktu & *downsampling* (`chartSeries`), tata letak label ujung tanpa tumpang tindih (`chartLabels`), serta render komponen `LineChart`, `VoltageChart`, `UsageChart`, dan `WaterChart`.
- **Data & Kesehatan Sel**: evaluasi ambang `Normal` / `Waspada` / `Ganti` / `Cek sensor` (`health`), pemulihan snapshot offline `localStorage`, hitung mundur interval laporan, sesi *uptime* (`telemetry`), serta *routing* hash halaman & sel (`cells`).
- **Audit responsif**: diverifikasi pada lebar 320, 360, 390, 414, 768 px, dan 844×390 (*landscape*) di seluruh halaman tanpa *horizontal overflow* dan dengan target sentuh minimal 44 px.

---

## Keterbatasan

- Daya keluaran masih terbatas; sesuai untuk beban berdaya rendah.
- Estimasi kesehatan sel berbasis pola tegangan, bukan sensor kimia langsung; ambang masih bersifat awal dan memerlukan kalibrasi setelah beberapa siklus nyata.
- Interval pengiriman ~3 menit (saat mode hemat daya) membatasi resolusi grafik untuk perubahan transien yang sangat cepat.
- Belum tersedia aktuasi atau isolasi sel otomatis; tindakan perawatan dilakukan secara manual oleh pengguna.
- Belum ada komitmen pembelian dari calon pengguna; ketertarikan masih berupa indikasi awal.
- Validasi pakar baru mencakup kelayakan prinsip reaksi elektrokimia, belum perbandingan kinerja terhadap riset lain.

---

## Tim & Peran

Elexea dikembangkan sebagai proyek kolaboratif lintas disiplin. Kontribusi dibagi berdasarkan peran berikut:

| Peran | Tanggung Jawab |
|---|---|
| **Riset & Konsep** | Kajian baterai air laut, perumusan masalah, dan penetapan target kinerja |
| **Hardware** | Rangkaian 8 sel, jalur daya (boost converter, superkapasitor, penyangga), dan integrasi sensor |
| **Firmware** | Akuisisi sensor, kalibrasi, manajemen daya/*deep sleep*, dan pengiriman data ke Firebase |
| **Web Dashboard** | Antarmuka PWA, grafik telemetri, estimasi kesehatan sel, dan mode offline |
| **Pengujian & Dokumentasi** | Uji unit/SSR, audit responsif, validasi lapangan, dan penulisan dokumentasi |

---

## Kontributor

Terima kasih kepada anggota tim yang telah berkontribusi pada pengembangan Elexea:

| No. | Nama |
|---|---|
| 1 | Akbar Permana |
| 2 | Rio Tona Aurora Romei Harahap |
| 3 | Ziyad Al Waddi |
| 4 | Sayidil Anam |

---

## Lisensi

Dirilis di bawah lisensi **MIT**.

Copyright (c) 2026 Elexea Contributors.
