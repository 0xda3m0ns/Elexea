#include <Wire.h>
#include <WiFi.h>
#include <time.h>
#include <Adafruit_ADS1X15.h>
#include <INA226_WE.h>
#include <OneWire.h>            // V.2.3.8
#include <DallasTemperature.h>  // V.4.0.3
#include <Firebase_ESP_Client.h>
#include "addons/TokenHelper.h"
#include "addons/RTDBHelper.h"

// ===== WIFI & FIREBASE (KREDENSIAL LOKAL) =====
// Kredensial asli TIDAK boleh ditulis di file ini.
// Salin firmware/secrets.example.h menjadi firmware/secrets.h, lalu isi nilainya.
// firmware/secrets.h sudah di-.gitignore sehingga aman untuk repo publik.
#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "secrets.h tidak ditemukan. Salin firmware/secrets.example.h menjadi firmware/secrets.h lalu isi kredensialnya."
#endif

#if !defined(WIFI_SSID) || !defined(WIFI_PASSWORD) || !defined(API_KEY) || \
    !defined(DATABASE_URL) || !defined(DEVICE_EMAIL) || !defined(DEVICE_PASS) || \
    !defined(DEVICE_ID)
#error "secrets.h belum lengkap: butuh WIFI_SSID, WIFI_PASSWORD, API_KEY, DATABASE_URL, DEVICE_EMAIL, DEVICE_PASS, DEVICE_ID."
#endif
// ==============================================

// true  = HEMAT: bangun -> baca -> kirim -> deep sleep (untuk pemakaian dari baterai)
// false = ESP menyala terus, baca tiap ~1 detik (untuk kalibrasi lewat Serial Monitor)
#define MODE_HEMAT true
const uint32_t INTERVAL_TIDUR_DETIK = 180;   // MODE_HEMAT: jeda antar kirim (180 = 3 menit)

// Hanya berlaku saat MODE_HEMAT false:
// true  = kirim ke Firebase tiap 3 menit
// false = kirim terus (setiap pembacaan, ~1 detik)
#define MODE_KIRIM_3_MENIT true

const uint32_t INTERVAL_KIRIM_MS = MODE_KIRIM_3_MENIT ? 180000 : 0;
const uint32_t INTERVAL_BACA_MS  = 1000;

// --- ALAMAT I2C ---
#define ADDR_ADS1 0x48    // ADS1115 #1 (Sel 1 - 4, ADDR ke GND)
#define ADDR_ADS2 0x49    // ADS1115 #2 (Sel 5 - 8, ADDR ke 3.3V)
#define ADDR_INA  0x44    // INA226 (Terdeteksi di 0x44)

// --- PIN I2C ESP32-C3 MINI ---
#define I2C_SDA 8
#define I2C_SCL 9

// --- PIN SENSOR SUHU & pH ---
#define DS18B20_PIN   3   // Pin data DS18B20 (+ resistor pull-up 4.7k ke 3.3V)
#define PH_SENSOR_PIN 4   // Pin analog ADC1_CH4 untuk output PO sensor pH

// --- OBJEK SENSOR ---
Adafruit_ADS1115 ads1;
Adafruit_ADS1115 ads2;
INA226_WE ina226 = INA226_WE(ADDR_INA);
OneWire oneWire(DS18B20_PIN);
DallasTemperature DS18B20(&oneWire);

// --- OBJEK FIREBASE ---
FirebaseData fbdo;
FirebaseAuth auth;
FirebaseConfig config;

// --- PARAMETER KALIBRASI ---
const float FAKTOR_PEMBAGI     = 2.0;
const float OFFSET_ARUS_MA     = -0.073;
const float FAKTOR_KOREKSI_INA = 1.00;

// --- KALIBRASI PER SEL (selisih saat step up) ---
//                               Sel1  Sel2  Sel3  Sel4  Sel5  Sel6  Sel7  Sel8
const float KALIBRASI_SEL[8] = {0.19, 0.19, 0.20, 0.18, 0.14, 0.20, 0.13, 0.21};

// --- KALIBRASI pH ---
float calibration_value = 21.34 + 0.0; // Sesuaikan nilai kalibrasi pH di sini

// --- STATUS ---
RTC_DATA_ATTR float energi_mWh = 0.0;        // RTC: tidak hilang saat deep sleep
RTC_DATA_ATTR uint32_t jumlahBangun = 0;
uint32_t terakhirBaca = 0;
uint32_t terakhirKirim = 0;
uint32_t terakhirCobaWiFi = 0;
bool firebaseMulai = false;
bool waktuSinkron = false;

// Hasil satu kali baca semua sensor (didefinisikan di atas semua fungsi untuk Arduino IDE)
struct Bacaan {
  float vSel[8];
  float vTotalADS;
  float arus_mA;
  float daya_mW;
  float tempC;
  float nilaiPH;
};

float bulat3(float v) { return roundf(v * 1000.0f) / 1000.0f; }

float bacaTapRataRata(Adafruit_ADS1115 &adsObj, int channel) {
  long totalADC = 0;
  for (int i = 0; i < 5; i++) {
    totalADC += adsObj.readADC_SingleEnded(channel);
    delay(2);
  }
  int16_t rataADC = totalADC / 5;
  return adsObj.computeVolts(rataADC);
}

// Fungsi baca sensor pH (10 sampel, buang 2 terendah & 2 tertinggi)
void bacaSensorPH(float &voltOut, float &phOut) {
  int buffer_arr[10], temp;
  unsigned long int avgval = 0;

  for (int i = 0; i < 10; i++) {
    buffer_arr[i] = analogRead(PH_SENSOR_PIN);
    delay(30);
  }

  for (int i = 0; i < 9; i++) {
    for (int j = i + 1; j < 10; j++) {
      if (buffer_arr[i] > buffer_arr[j]) {
        temp = buffer_arr[i];
        buffer_arr[i] = buffer_arr[j];
        buffer_arr[j] = temp;
      }
    }
  }

  for (int i = 2; i < 8; i++) {
    avgval += buffer_arr[i];
  }

  voltOut = (float)avgval * 3.3 / 4095.0 / 6.0;
  phOut   = -5.70 * voltOut + calibration_value;
}

// ---------- BACA SEMUA SENSOR ----------

// Isi fungsi ini sama dengan langkah 1-5 kode kalibrasi (tidak diubah).
// dtJam = waktu sejak pembacaan sebelumnya, untuk menghitung energi.
Bacaan bacaSemuaSensor(float dtJam) {
  float vTap[8];
  float vSel[8];

  // --- 1. BACA TEGANGAN KUMULATIF SEL 1 - 4 (LANGSUNG) ---
  for (int i = 0; i < 4; i++) {
    vTap[i] = bacaTapRataRata(ads1, i);
  }

  // --- 2. BACA TEGANGAN KUMULATIF SEL 5 - 8 (PEMBAGI TEGANGAN 1:2) ---
  for (int i = 0; i < 4; i++) {
    vTap[i + 4] = bacaTapRataRata(ads2, i) * FAKTOR_PEMBAGI;
  }

  // --- 3. HITUNG TEGANGAN MURNI TIAP SEL ---
  vSel[0] = vTap[0];
  for (int i = 1; i < 8; i++) {
    vSel[i] = vTap[i] - vTap[i - 1];
  }
  float vTotalADS = 0.0;
  for (int i = 0; i < 8; i++) {
    vSel[i] += KALIBRASI_SEL[i];
    vTotalADS += vSel[i];   // total = jumlah sel yang sudah dikalibrasi
  }

  // --- 4. BACA ARUS & TEGANGAN BUS MURNI DARI INA226 ---
  float arusMentah_mA = ina226.getCurrent_mA();
  float arus_mA = arusMentah_mA - OFFSET_ARUS_MA;

  if (abs(arus_mA) < 0.02) {
    arus_mA = 0.000;
  }

  float vBus_INA = ina226.getBusVoltage_V();
  float daya_mW  = vTotalADS * arus_mA;
  energi_mWh += daya_mW * dtJam;

  // --- 4b. BACA SUHU DS18B20 & pH ---
  DS18B20.requestTemperatures();
  float tempC = DS18B20.getTempCByIndex(0);
  float tempF = tempC * 9.0 / 5.0 + 32.0;

  float voltPH  = 0.0;
  float nilaiPH = 0.0;
  bacaSensorPH(voltPH, nilaiPH);

  // --- 5. TAMPILKAN HASIL DI SERIAL MONITOR ---
  Serial.println("======== MONITORING 8 SEL AIR LAUT ========");
  for (int i = 0; i < 8; i++) {
    Serial.print("Sel ");
    Serial.print(i + 1);
    Serial.print("          : ");
    Serial.print(vSel[i], 3);
    if (vSel[i] < 0.0) {
      Serial.println(" V  <-- [DROP / REVERSAL!]");
    } else {
      Serial.println(" V");
    }
  }
  Serial.println("-------------------------------------------");
  Serial.print("Total (ADS1115): "); Serial.print(vTotalADS, 3); Serial.println(" V");
  Serial.print("VBUS  (INA226) : "); Serial.print(vBus_INA, 3);  Serial.println(" V");
  Serial.print("Arus  (INA226) : "); Serial.print(arus_mA, 3);   Serial.println(" mA");
  Serial.print("Daya Keluaran  : "); Serial.print(daya_mW, 3);   Serial.println(" mW");
  Serial.print("Energi         : "); Serial.print(energi_mWh, 3); Serial.println(" mWh");
  Serial.println("-------------------------------------------");
  if (tempC == DEVICE_DISCONNECTED_C) {
    Serial.println("Suhu : [ERROR! Cek kabel DAT & resistor 4.7k]");
  } else {
    Serial.print("Suhu : ");
    Serial.print(tempC, 2);
    Serial.print(" °C | ");
    Serial.print(tempF, 2);
    Serial.println(" °F");
  }
  Serial.print("pH   : ");
  Serial.print(nilaiPH, 2);
  Serial.print(" (Tegangan PO: ");
  Serial.print(voltPH, 3);
  Serial.println(" V)");
  Serial.println("===========================================\n");

  Bacaan b;
  for (int i = 0; i < 8; i++) b.vSel[i] = vSel[i];
  b.vTotalADS = vTotalADS;
  b.arus_mA = arus_mA;
  b.daya_mW = daya_mW;
  b.tempC = tempC;
  b.nilaiPH = nilaiPH;
  return b;
}

// ---------- DEEP SLEEP ----------

void tidur(uint32_t detik) {
  Serial.printf("[HEMAT] Tidur %lu detik...\n", (unsigned long)detik);
  Serial.flush();
  WiFi.disconnect(true);
  WiFi.mode(WIFI_OFF);
  esp_sleep_enable_timer_wakeup((uint64_t)detik * 1000000ULL);
  esp_deep_sleep_start();
}

// Sensor gagal: mode hemat tidur lalu coba lagi nanti (tidak menguras baterai),
// mode normal berhenti seperti kode aslinya.
void berhentiKarenaGagal() {
  if (MODE_HEMAT) tidur(INTERVAL_TIDUR_DETIK);
  while (1) { delay(100); }
}

// ---------- WIFI, WAKTU, FIREBASE ----------

void mulaiWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.setTxPower(WIFI_POWER_8_5dBm);   // ESP32-C3 Mini sering gagal konek di daya penuh
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  terakhirCobaWiFi = millis();
  Serial.print("[WIFI] Menghubungkan ke ");
  Serial.println(WIFI_SSID);
}

// Dipanggil tiap loop: tidak memblokir pembacaan sensor.
void jagaKoneksi() {
  if (WiFi.status() != WL_CONNECTED) {
    if (millis() - terakhirCobaWiFi > 20000) {
      Serial.printf("[WIFI] Belum terhubung (status %d), coba lagi...\n", WiFi.status());
      WiFi.disconnect();
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
      terakhirCobaWiFi = millis();
    }
    return;
  }

  if (!waktuSinkron) {
    static bool ntpDiminta = false;
    if (!ntpDiminta) {
      Serial.print("[WIFI] Terhubung, IP: ");
      Serial.println(WiFi.localIP());
      configTime(0, 0, "pool.ntp.org", "time.google.com");
      ntpDiminta = true;
    }
    if (time(nullptr) > 1700000000) {
      waktuSinkron = true;
      Serial.println("[NTP] Waktu tersinkron.");
    }
    return;
  }

  if (!firebaseMulai) mulaiFirebase();
}

void mulaiFirebase() {
  config.api_key = API_KEY;
  config.database_url = DATABASE_URL;
  auth.user.email = DEVICE_EMAIL;
  auth.user.password = DEVICE_PASS;
  config.token_status_callback = tokenStatusCallback;
  Firebase.reconnectWiFi(true);
  fbdo.setResponseSize(1024);
  Firebase.begin(&config, &auth);
  firebaseMulai = true;
  Serial.println("[FIREBASE] Login...");
}

bool kirimFirebase(const float vSel[8], float total, float arus_mA, float daya_mW, float tempC, float nilaiPH) {
  if (!firebaseMulai || !Firebase.ready()) return false;

  FirebaseJson json;
  FirebaseJsonArray arr;
  for (int i = 0; i < 8; i++) arr.add(bulat3(vSel[i]));
  json.set("ts", (int)time(nullptr));
  json.set("cells", arr);
  json.set("total", bulat3(total));
  json.set("current_mA", bulat3(arus_mA));
  json.set("power_mW", bulat3(daya_mW));
  json.set("energy_mWh", bulat3(energi_mWh));
  if (tempC == DEVICE_DISCONNECTED_C) json.set("temp_C");   // null jika sensor suhu terputus
  else json.set("temp_C", roundf(tempC * 100.0f) / 100.0f);
  json.set("ph", roundf(nilaiPH * 100.0f) / 100.0f);

  String base = String("/devices/") + DEVICE_ID;
  bool ok1 = Firebase.RTDB.setJSON(&fbdo, base + "/latest", &json);
  if (!ok1) Serial.println("[FIREBASE] latest gagal: " + fbdo.errorReason());
  bool ok2 = Firebase.RTDB.pushJSON(&fbdo, base + "/history", &json);
  if (!ok2) Serial.println("[FIREBASE] history gagal: " + fbdo.errorReason());
  return ok1 && ok2;
}

// MODE_HEMAT: satu siklus bangun -> baca -> kirim -> tidur.
void siklusHemat() {
  uint32_t mulaiSiklus = millis();

  // Energi: daya saat ini dianggap berlaku selama satu jeda tidur (perkiraan).
  float dtJam = jumlahBangun == 0 ? 0 : INTERVAL_TIDUR_DETIK / 3600.0;
  jumlahBangun++;
  Bacaan b = bacaSemuaSensor(dtJam);

  // WiFi (maks 20 detik)
  mulaiWiFi();
  while (WiFi.status() != WL_CONNECTED) {
    if (millis() - terakhirCobaWiFi > 20000) {
      Serial.printf("[WIFI] Gagal (status %d), data siklus ini dilewati.\n", WiFi.status());
      tidur(INTERVAL_TIDUR_DETIK);
    }
    delay(100);
  }
  Serial.print("[WIFI] Terhubung, IP: ");
  Serial.println(WiFi.localIP());

  // Jam ESP tetap jalan saat deep sleep; sinkron ulang saat belum valid atau tiap ~1 jam.
  if (time(nullptr) < 1700000000 || jumlahBangun % 20 == 1) {
    configTime(0, 0, "pool.ntp.org", "time.google.com");
    uint32_t t0 = millis();
    while (time(nullptr) < 1700000000) {
      if (millis() - t0 > 15000) {
        Serial.println("[NTP] Gagal, data siklus ini dilewati.");
        tidur(INTERVAL_TIDUR_DETIK);
      }
      delay(100);
    }
    Serial.println("[NTP] Waktu tersinkron.");
  }

  // Firebase (maks 20 detik untuk login)
  mulaiFirebase();
  uint32_t t1 = millis();
  while (!Firebase.ready()) {
    if (millis() - t1 > 20000) {
      Serial.println("[FIREBASE] Gagal login, data siklus ini dilewati.");
      tidur(INTERVAL_TIDUR_DETIK);
    }
    delay(100);
  }

  for (int i = 0; i < 3; i++) {
    if (kirimFirebase(b.vSel, b.vTotalADS, b.arus_mA, b.daya_mW, b.tempC, b.nilaiPH)) {
      Serial.println("[FIREBASE] Terkirim.");
      break;
    }
    delay(2000);
  }

  // Kurangi waktu bangun supaya jeda antar kirim tetap ~INTERVAL_TIDUR_DETIK.
  uint32_t bangunDetik = (millis() - mulaiSiklus) / 1000;
  tidur(bangunDetik < INTERVAL_TIDUR_DETIK - 10 ? INTERVAL_TIDUR_DETIK - bangunDetik : 10);
}


// ---------- SETUP ----------

void setup() {
  Serial.begin(115200);
  delay(MODE_HEMAT ? 200 : 2000); // Jeda agar Serial Monitor (USB CDC) siap; dipersingkat di mode hemat

  Serial.println("\n=============================================");
  Serial.println("  MONITORING 8 SEL BATERAI AIR LAUT (ESP32-C3)");
  Serial.println("=============================================");

  Wire.begin(I2C_SDA, I2C_SCL);

  // 1. Inisialisasi ADS1115 #1 (0x48)
  if (!ads1.begin(ADDR_ADS1)) {
    Serial.println("[GAGAL] ADS1115 #1 (0x48) tidak merespons! Cek kabel & pin ADDR ke GND.");
    berhentiKarenaGagal();
  }
  ads1.setGain(GAIN_ONE);
  Serial.println("[OK] ADS1115 #1 (0x48) Siap (Sel 1-4).");

  // 2. Inisialisasi ADS1115 #2 (0x49)
  if (!ads2.begin(ADDR_ADS2)) {
    Serial.println("[GAGAL] ADS1115 #2 (0x49) tidak merespons! Cek kabel & pin ADDR ke 3.3V.");
    berhentiKarenaGagal();
  }
  ads2.setGain(GAIN_ONE);
  Serial.println("[OK] ADS1115 #2 (0x49) Siap (Sel 5-8).");

  // 3. Inisialisasi INA226 (0x44)
  if (!ina226.init()) {
    Serial.println("[GAGAL] INA226 (0x44) tidak merespons! Cek kabel I2C & VCC.");
    berhentiKarenaGagal();
  }
  ina226.setResistorRange(0.1, 0.4);
  ina226.setCorrectionFactor(FAKTOR_KOREKSI_INA);
  ina226.setAverage(INA226_AVERAGE_64);
  Serial.println("[OK] INA226 (0x44) Siap.");

  // 4. Sensor suhu DS18B20 & pH
  DS18B20.begin();
  pinMode(PH_SENSOR_PIN, INPUT);
  Serial.println("[OK] DS18B20 (GPIO 3) & pH (GPIO 4) Siap.");
  Serial.println("=============================================\n");

  if (MODE_HEMAT) siklusHemat();   // tidak kembali: diakhiri deep sleep

  // 5. WiFi (lanjut di loop tanpa menunggu)
  mulaiWiFi();
  terakhirKirim = millis() - INTERVAL_KIRIM_MS;  // kirim segera setelah Firebase siap
}

// ---------- LOOP ----------

void loop() {
  jagaKoneksi();

  if (millis() - terakhirBaca < INTERVAL_BACA_MS) return;
  uint32_t sekarang = millis();
  float dtJam = terakhirBaca == 0 ? 0 : (sekarang - terakhirBaca) / 3600000.0;
  terakhirBaca = sekarang;

  Bacaan b = bacaSemuaSensor(dtJam);

  // --- 6. KIRIM KE FIREBASE (LIHAT MODE_KIRIM_3_MENIT) ---
  if (waktuSinkron && millis() - terakhirKirim >= INTERVAL_KIRIM_MS) {
    if (kirimFirebase(b.vSel, b.vTotalADS, b.arus_mA, b.daya_mW, b.tempC, b.nilaiPH)) {
      terakhirKirim = millis();
      Serial.println("[FIREBASE] Terkirim.\n");
    } else {
      terakhirKirim = millis() - INTERVAL_KIRIM_MS + 10000;  // gagal: coba lagi 10 detik
    }
  }
}
