# Kebijakan Keamanan

Elexea adalah prototipe riset. Dokumen ini menjelaskan cara menangani kredensial dan melaporkan masalah keamanan.

## Kredensial

- Semua kredensial firmware (WiFi, Firebase, dan `DEVICE_ID`) hanya disimpan di `firmware/secrets.h`.
- `secrets.h` diabaikan oleh Git. Yang boleh ikut repositori hanya `firmware/secrets.example.h` berisi placeholder.
- Konfigurasi dashboard disimpan di `.env` (juga diabaikan Git). Salin dari `.env.example` lalu isi secara lokal.
- Jangan pernah menulis kredensial asli di kode, dokumentasi, issue, atau commit message.

## Binary dan Artefak Build

- Jangan commit `dist/`, `*.bin`, `*.elf`, atau artefak build lainnya.
- String kredensial ikut tertanam di dalam binary, sehingga membagikan hasil build sama dengan membagikan kredensial.

## Firebase

- Variabel `VITE_*` dibundel ke sisi klien (browser). Batasi hak akses akun melalui Firebase Realtime Database Security Rules: izinkan baca `/devices/<DEVICE_ID>` dan tulis hanya pada node yang diperlukan.
- Gunakan akun perangkat terpisah dari akun dashboard, dan aktifkan Firebase App Check bila memungkinkan.

## Melaporkan Masalah

- Laporkan bug atau masalah keamanan melalui [GitHub Issues](https://github.com/0xda3m0ns/Elexea/issues).
- Jangan menyertakan kredensial, token, atau data pribadi asli di dalam laporan. Gunakan nilai contoh.
- Sertakan langkah reproduksi dan dampak yang teramati agar masalah dapat diverifikasi.

## Sebelum Push

- [ ] `firmware/secrets.h` dan `.env` tidak muncul di `git status`.
- [ ] Tidak ada kredensial asli di diff.
- [ ] `dist/` dan file binary tidak ikut ter-commit.
