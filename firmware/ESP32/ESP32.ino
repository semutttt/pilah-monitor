#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Preferences.h>

// ISI DULU ketiga nilai ini dengan nilai dari kode ESP32 lama sebelum upload ke alat.
// Jangan mengunggah berkas yang sudah berisi kata sandi dan token ke GitHub.
const char* WIFI_SSID     = "ISI_NAMA_WIFI";
const char* WIFI_PASSWORD = "ISI_KATA_SANDI_WIFI";
const char* DEVICE_TOKEN  = "ISI_TOKEN_ALAT";
const char* API_URL       = "https://pilah-monitor.vercel.app/api/telemetry";
const char* DEVICE_ID     = "PILAH-001";

// Serial2 ke Logic Level Converter (LLC):
// RX2 = GPIO16 (dari LV1 <- HV1 <- D11 Nano)
// TX2 = GPIO17 (ke LV3 -> HV3 -> D2 Nano)
constexpr int RXD2 = 16;
constexpr int TXD2 = 17;

// Pin Status Digital dari LLC LV4 <- HV4 <- D8 Nano
constexpr int PIN_STATUS_NANO = 18;

// Kejadian dari Nano (deteksi, pemilahan) dikirim saat itu juga. Waktu di bawah hanya untuk bacaan biasa.
constexpr uint32_t JEDA_PERUBAHAN_MS = 2000;  // angka sensor berubah
constexpr uint32_t JEDA_RUTIN_MS     = 5000;  // tidak ada perubahan, hanya memberi tahu alat masih hidup
constexpr uint32_t JEDA_MANUAL_MS    = 700;   // mode manual: sering bertanya ke server agar servo cepat mengikuti web
constexpr uint32_t JEDA_GAGAL_MS     = 2000;  // sebelum mencoba lagi setelah gagal
constexpr uint32_t WEB_HILANG_MS     = 60000; // mode manual dihentikan jika server tidak menjawab selama ini
constexpr uint32_t NANO_DIAM_MS      = 10000; // Nano dianggap terputus jika diam selama ini
constexpr int MAKS_ANTREAN = 16;

struct Bacaan {
  long organik;
  long anorganik;
  long masuk;
  int moisture;
  int raw;
  String evt;      // "-", "DETEKSI", "ORGANIK", atau "ANORGANIK"
  char mode;       // 'A' otomatis, 'M' manual, '?' jika kode Nano belum mendukung kendali web
  int sudut;
  uint32_t nomor;  // agar kiriman ulang tidak dicatat dua kali oleh server
};

// Setiap pemilahan masuk antrean agar tidak tertimpa bacaan berikutnya
Bacaan antrean[MAKS_ANTREAN];
int awalAntrean = 0;
int isiAntrean  = 0;

Bacaan bacaanTerakhir;
Bacaan bacaanTerkirim;
bool adaDataDariNano   = false;
uint32_t waktuNano     = 0;
uint32_t lastSendMs    = 0;
uint32_t lastWaitLogMs = 0;
bool kirimanGagal      = false;
uint32_t nomorBerikut  = 1;
String kodeNyala;               // berbeda setiap kali ESP32 menyala
String bufferSerial    = "";

// Keadaan yang diminta web. Diulang ke Nano sampai Nano melaporkan hal yang sama.
char modeDiminta       = 'A';
int sudutDiminta       = 90;
uint32_t waktuJawaban  = 0;     // jawaban server terakhir yang berhasil
Preferences memori;             // tetap tersimpan setelah mulai ulang

// Satu koneksi HTTPS dipakai terus, karena membuka koneksi baru memakan 1-2 detik
WiFiClientSecure tls;
HTTPClient http;

bool adalahPemilahan(const Bacaan& b) {
  return b.evt == "ORGANIK" || b.evt == "ANORGANIK";
}

void tambahAntrean(const Bacaan& b) {
  if (isiAntrean == MAKS_ANTREAN) {
    Serial.println("[PERINGATAN] Antrean penuh, pemilahan terlama dibuang.");
    awalAntrean = (awalAntrean + 1) % MAKS_ANTREAN;
    isiAntrean--;
  }
  antrean[(awalAntrean + isiAntrean) % MAKS_ANTREAN] = b;
  isiAntrean++;
}

// Contoh paket: ORG:20,ANORG:20,MASUK:37,MOIST:0,RAW:510,MODE:A,SUDUT:90,EVT:-
bool parsePaketNano(const String& line, Bacaan& b) {
  int idxOrg   = line.indexOf("ORG:");
  int idxAnorg = line.indexOf(",ANORG:");
  int idxMasuk = line.indexOf(",MASUK:");
  int idxMoist = line.indexOf(",MOIST:");
  int idxRaw   = line.indexOf(",RAW:");
  int idxEvt   = line.indexOf(",EVT:");

  if (idxOrg != 0 || idxAnorg < 0 || idxMasuk < idxAnorg || idxMoist < idxMasuk || idxRaw < idxMoist || idxEvt < idxRaw) {
    return false;
  }

  b.organik   = line.substring(idxOrg + 4, idxAnorg).toInt();
  b.anorganik = line.substring(idxAnorg + 7, idxMasuk).toInt();
  b.masuk     = line.substring(idxMasuk + 7, idxMoist).toInt();
  b.moisture  = constrain(line.substring(idxMoist + 7, idxRaw).toInt(), 0, 100);
  b.raw       = line.substring(idxRaw + 5, idxEvt).toInt();
  b.evt       = line.substring(idxEvt + 5);
  b.nomor     = 0;
  const int idxMode  = line.indexOf(",MODE:");
  const int idxSudut = line.indexOf(",SUDUT:");
  const bool adaMode = idxMode > idxRaw && idxSudut > idxMode && idxSudut < idxEvt;
  b.mode      = adaMode ? line.charAt(idxMode + 6) : '?';
  b.sudut     = adaMode ? line.substring(idxSudut + 7, idxEvt).toInt() : 90;
  return b.evt == "-" || b.evt == "DETEKSI" || adalahPemilahan(b);
}

// Angka dikirim dua kali agar Nano bisa mengenali perintah yang rusak di kabel
void kirimPerintahNano(char mode, int angka) {
  Serial2.printf("CMD:%c,%d,%d\n", mode, angka, angka);
  Serial.printf("[ESP32 -> NANO] CMD:%c,%d\n", mode, angka);
}

void samakanNano(const Bacaan& b) {
  if (b.mode == '?') return;
  if (b.mode != modeDiminta || (modeDiminta == 'M' && b.sudut != sudutDiminta)) {
    kirimPerintahNano(modeDiminta, sudutDiminta);
  }
}

// Perintah server: "<A|M>,<sudut>,<id mulai ulang atau 0>", misalnya "M,120,0"
void prosesPerintah(const String& jawaban) {
  const String kunci = "\"perintah\":\"";
  const int awal = jawaban.indexOf(kunci);
  if (awal < 0) return;
  const int mulai = awal + kunci.length();
  const String isi = jawaban.substring(mulai, jawaban.indexOf('"', mulai));
  const int koma1 = isi.indexOf(',');
  const int koma2 = isi.indexOf(',', koma1 + 1);
  const char mode = isi.charAt(0);
  if (koma1 != 1 || koma2 < 0 || (mode != 'A' && mode != 'M')) return;

  const int sudut = constrain(isi.substring(koma1 + 1, koma2).toInt(), 45, 135);
  const bool berubah = mode != modeDiminta || sudut != sudutDiminta;
  modeDiminta = mode;
  sudutDiminta = sudut;
  if (berubah) kirimPerintahNano(modeDiminta, sudutDiminta);

  // Id disimpan dulu, karena server mengulang perintah yang sama selama satu menit
  const String idUlang = isi.substring(koma2 + 1);
  if (idUlang != "0" && idUlang != memori.getString("ulang", "")) {
    memori.putString("ulang", idUlang);
    Serial.println("Mulai ulang diminta dari web...");
    for (int i = 0; i < 3; i++) {
      kirimPerintahNano('R', 1);
      delay(150);
    }
    ESP.restart();
  }
}

bool connectWiFi(uint32_t timeoutMs = 10000) {
  if (WiFi.status() == WL_CONNECTED) {
    return true;
  }

  tls.stop();
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  delay(300);
  WiFi.setSleep(false); // Mode hemat daya menambah jeda pada setiap kiriman

  Serial.print("Menyambung ke Wi-Fi ");
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  const uint32_t startedAt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startedAt < timeoutMs) {
    delay(250);
    Serial.print('.');
  }
  Serial.println();

  if (WiFi.status() != WL_CONNECTED) {
    Serial.print("Gagal tersambung. Status Wi-Fi: ");
    Serial.println(WiFi.status());
    return false;
  }

  Serial.print("Wi-Fi tersambung. IP ESP32: ");
  Serial.println(WiFi.localIP());
  return true;
}

bool sendTelemetry(const Bacaan& b, int statusServo, bool nanoAktif) {
  if (!connectWiFi()) {
    return false;
  }
  if (!http.begin(tls, API_URL)) {
    Serial.println("Gagal memulai koneksi HTTPS.");
    return false;
  }

  http.setConnectTimeout(8000);
  http.setTimeout(8000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);

  String body = "{\"moisture\":" + String(b.moisture);
  body += ",\"raw\":" + String(b.raw);
  body += ",\"organik\":" + String(b.organik);
  body += ",\"anorganik\":" + String(b.anorganik);
  body += ",\"masuk\":" + String(b.masuk);
  body += ",\"event\":\"" + b.evt + "\"";
  if (adalahPemilahan(b)) {
    body += ",\"event_id\":\"" + kodeNyala + "-" + String(b.nomor) + "\"";
  }
  body += ",\"servo_active\":" + String(statusServo);
  if (b.mode != '?') {
    body += String(",\"automatic\":") + (b.mode == 'A' ? "true" : "false");
    body += ",\"angle\":" + String(b.sudut);
  }
  body += String(",\"arduino\":") + (nanoAktif ? "true" : "false");
  body += String(",\"uart\":") + (nanoAktif ? "true" : "false");
  body += String(",\"device_id\":\"") + DEVICE_ID + "\"}";

  const uint32_t mulai = millis();
  const int status = http.POST(body);
  const String jawaban = status > 0 ? http.getString() : http.errorToString(status); // harus dibaca habis agar koneksi bisa dipakai lagi
  http.end();

  const bool berhasil = status >= 200 && status < 300;
  Serial.printf("[ESP32 -> WEB] EVT:%s | HTTP %d | %lu ms\n", b.evt.c_str(), status, (unsigned long)(millis() - mulai));
  if (berhasil) {
    waktuJawaban = millis();
    prosesPerintah(jawaban);
  } else {
    Serial.println("Respons API: " + jawaban);
    tls.stop(); // Koneksi lama mungkin sudah ditutup server
  }
  return berhasil;
}

void bacaSerialNano() {
  while (Serial2.available()) {
    char c = static_cast<char>(Serial2.read());
    if (c == '\n') {
      bufferSerial.trim();
      Bacaan b;
      if (parsePaketNano(bufferSerial, b)) {
        adaDataDariNano = true;
        waktuNano = millis();
        if (adalahPemilahan(b)) {
          b.nomor = nomorBerikut++;
          tambahAntrean(b);
        }
        bacaanTerakhir = b;
        samakanNano(b);
        Serial.printf("[NANO -> ESP32] Org: %ld cm | Anorg: %ld cm | Masuk: %ld cm | Moist: %d%% (raw: %d) | EVT: %s | Antrean: %d\n",
                      b.organik, b.anorganik, b.masuk, b.moisture, b.raw, b.evt.c_str(), isiAntrean);
      } else if (bufferSerial.length() > 0) {
        Serial.println("[PERINGATAN] Paket Nano tidak dikenali: " + bufferSerial);
      }
      bufferSerial = "";
    } else if (c != '\r') {
      bufferSerial += c;
      if (bufferSerial.length() > 120) bufferSerial = ""; // Hanya derau di kabel
    }
  }
}

bool angkaBerubah(const Bacaan& a, const Bacaan& b) {
  return a.organik != b.organik || a.anorganik != b.anorganik
      || labs(a.masuk - b.masuk) >= 3 || abs(a.moisture - b.moisture) >= 2;
}

void catatKiriman(const Bacaan& b, bool berhasil) {
  lastSendMs = millis();
  kirimanGagal = !berhasil;
  if (berhasil) bacaanTerkirim = b;
}

void setup() {
  Serial.begin(115200);
  Serial2.setRxBufferSize(1024); // Menampung paket Nano selama ESP32 sibuk mengirim. Harus sebelum begin()
  Serial2.begin(9600, SERIAL_8N1, RXD2, TXD2);
  pinMode(PIN_STATUS_NANO, INPUT);
  delay(300);

  tls.setInsecure();
  http.setReuse(true);
  WiFi.setAutoReconnect(true);
  connectWiFi();
  kodeNyala = String(esp_random(), HEX);
  memori.begin("pilah", false);
  Serial.println("ESP32 siap menerima data dari Nano (GPIO16)...");
}

void loop() {
  bacaSerialNano();

  const uint32_t now = millis();

  if (!adaDataDariNano) {
    if (now - lastWaitLogMs >= 5000) {
      lastWaitLogMs = now;
      Serial.println("[INFO] Belum ada data masuk di GPIO16 (RX2)...");
    }
    return;
  }

  if (modeDiminta == 'M' && now - waktuJawaban >= WEB_HILANG_MS) {
    Serial.println("[PERINGATAN] Web tidak terjangkau, kembali ke mode otomatis.");
    modeDiminta = 'A';
    sudutDiminta = 90;
    kirimPerintahNano(modeDiminta, sudutDiminta);
  }

  const uint32_t sejakKirim = now - lastSendMs;
  if (kirimanGagal && sejakKirim < JEDA_GAGAL_MS) return;

  // Pemilahan didahulukan, dan tetap di antrean sampai server menerimanya
  if (isiAntrean > 0) {
    const Bacaan b = antrean[awalAntrean];
    const bool berhasil = sendTelemetry(b, 1, true);
    if (berhasil) {
      awalAntrean = (awalAntrean + 1) % MAKS_ANTREAN;
      isiAntrean--;
    }
    catatKiriman(b, berhasil);
    return;
  }

  // Pemilahan yang sudah terkirim lewat antrean tidak boleh dikirim lagi sebagai bacaan biasa
  if (adalahPemilahan(bacaanTerakhir)) {
    if (sejakKirim < JEDA_RUTIN_MS) return;
    bacaanTerakhir.evt = "-";
  }

  if (bacaanTerakhir.evt != bacaanTerkirim.evt
      || bacaanTerakhir.mode != bacaanTerkirim.mode
      || bacaanTerakhir.sudut != bacaanTerkirim.sudut
      || (modeDiminta == 'M' && sejakKirim >= JEDA_MANUAL_MS)
      || (sejakKirim >= JEDA_PERUBAHAN_MS && angkaBerubah(bacaanTerakhir, bacaanTerkirim))
      || sejakKirim >= JEDA_RUTIN_MS) {
    const bool nanoAktif = now - waktuNano < NANO_DIAM_MS;
    if (!nanoAktif) bacaanTerakhir.evt = "-"; // Deteksi terakhir sudah usang
    const Bacaan b = bacaanTerakhir;
    catatKiriman(b, sendTelemetry(b, digitalRead(PIN_STATUS_NANO), nanoAktif));
  }
}
