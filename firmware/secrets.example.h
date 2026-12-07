// ============================================================
//  secrets.example.h  —  TEMPLATE, AMAN DI-COMMIT
// ------------------------------------------------------------
//  Cara pakai:
//    1. Di folder yang sama:  cp secrets.example.h secrets.h
//    2. Isi setiap nilai di secrets.h dengan kredensial asli.
//    3. Jangan commit secrets.h (sudah di-.gitignore).
// ============================================================
#pragma once

// --- WiFi 2.4 GHz ---
#define WIFI_SSID      "nama-wifi-kamu"
#define WIFI_PASSWORD  "password-wifi-kamu"

// --- Firebase ---
#define API_KEY        "API_KEY_FIREBASE_KAMU"
#define DATABASE_URL   "https://PROJECT_ID-default-rtdb.REGION.firebasedatabase.app/"
#define DEVICE_EMAIL   "akun-perangkat@contoh.com"
#define DEVICE_PASS    "password-akun-perangkat"

// --- Path database: /devices/<DEVICE_ID>/... ---
#define DEVICE_ID      "DEVICE_ID_KAMU"
