#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <SoftwareSerial.h>
#include <Servo.h>

// LCD 16x2 I2C alamat 0x27 (SDA -> A4, SCL -> A5)
LiquidCrystal_I2C lcd(0x27, 16, 2);

// Serial ke Logic Level Converter (LLC):
// RX = D2 (dari HV3 <- LV3 <- GPIO17 ESP32)
// TX = D11 (ke HV1 -> LV1 -> GPIO16 ESP32)
SoftwareSerial espSerial(2, 11);

Servo servoPilah;

// Pin 3 sensor ultrasonik HC-SR04
const int TRIG_ORG   = 3;  // Ultrasonik 1: Kapasitas wadah Organik
const int ECHO_ORG   = 5;
const int TRIG_ANORG = 4;  // Ultrasonik 2: Kapasitas wadah Anorganik
const int ECHO_ANORG = 6;
const int TRIG_MASUK = 12; // Ultrasonik 3: Deteksi sampah masuk di atas plat pemilah
const int ECHO_MASUK = 9;

// Pin Soil Moisture & Servo MG996R
const int PIN_MOISTURE = A0;
const int PIN_SERVO    = 10;

// Pin Jalur Status ke LLC HV4 -> LV4 -> GPIO18 ESP32
const int PIN_STATUS_ESP = 8; // HIGH saat servo memilah, LOW saat standby

// Buzzer aktif 5V: (+) ke D7, (-) ke GND
const int PIN_BUZZER = A1;

// Kalibrasi Soil Moisture & Ambang Batas
int ADC_KERING             = 550; // diukur otomatis saat menyala (papan harus KOSONG dan KERING)
const int ADC_BASAH        = 300; // ganti dengan RAW saat sensor ditempel kain basah
const bool SOIL_TERBALIK   = false; // ubah jadi true HANYA jika RAW naik saat basah
const int BATAS_ORGANIK    = 20;  // di atas ini = ORGANIK. Sesuaikan setelah melihat nilai MOIST
const int JARAK_PENUH_CM   = 5;  // Wadah dianggap penuh jika jarak <= ini
const int JARAK_DETEKSI_CM = 8;  // sensor masuk aktif jika jarak DI BAWAH ini
const int JARAK_KOSONG_CM  = 20; // jarak sensor ke dasar saat wadah organik/anorganik kosong

// Sudut servo pemilah (tengah = 90 derajat)
const int SUDUT_NETRAL      = 90;
const int SUDUT_ORGANIK     = 45;  // Putar ke KIRI untuk Organik
const int SUDUT_NON_ORGANIK = 135; // Putar ke KANAN untuk Anorganik

// ---------- WAKTU (milidetik) ----------
const unsigned long T_PING   = 50;    // jeda antar bacaan ultrasonik
const unsigned long T_SOIL   = 10;    // jeda antar bacaan soil
const unsigned long T_LAYAR  = 500;   // perbarui LCD saat standby
const unsigned long T_KIRIM  = 1000;  // kirim data rutin ke ESP32
const unsigned long T_TETAP  = 5000;  // benda tinggi dianggap sudah diam di papan
const unsigned long T_DIAM   = 500;   // tunggu sampah diam setelah tangan pergi
const unsigned long T_BUKA   = 1200;  // papan miring
const unsigned long T_TUTUP  = 1200;  // papan kembali ke tengah
const unsigned long T_PENUH  = 3000;  // lama pesan "WADAH PENUH!"
const unsigned long T_GERAK  = 900;   // waktu servo mencapai sudut dari web

// ---------- URUTAN KERJA ----------
// STANDBY -> TUNGGU_TANGAN -> MENUNGGU_STABIL -> BACA -> MEMBUKA_KATUP -> MENUTUP_KATUP -> STANDBY
//                                   BACA -> WADAH_PENUH -> STANDBY
// STANDBY -> MANUAL (servo dikendalikan dari web) -> STANDBY
enum Tahap { STANDBY, TUNGGU_TANGAN, MENUNGGU_STABIL, BACA, MEMBUKA_KATUP, MENUTUP_KATUP, WADAH_PENUH, MANUAL };
Tahap tahap = STANDBY;
unsigned long mulaiTahap = 0;

long jarakOrg = -1, jarakAnorg = -1, jarakMasuk = -1;
int rawMoist = 0, moistPct = 0;
bool masukBaru = false, soilBaru = false;   // true sekali tiap ada bacaan baru
byte hitungAda = 0, hitungKosong = 0;
long jarakAcuan = -1;
unsigned long mulaiTetap = 0;

long totalSoil = 0;
byte jumlahSoil = 0;
int rawDasar = 550;                 // nilai soil saat papan kosong, ikut berubah kalau ada sisa air
unsigned long batasDasar = 0;       // sampai kapan sisa air baru boleh dicatat
const int RENTANG_MIN = 80;         // di bawah ini sensor terlalu basah, perlu dilap
unsigned long waktuPing = 0, waktuSoil = 0, waktuLayar = 0, waktuKirim = 0;
byte giliran = 0;
char layar[2][17];
// Kendali dari web, diterima lewat ESP32
bool mintaManual = false;           // mode yang diminta web
int sudutDiminta = SUDUT_NETRAL;    // sudut yang diminta web
int sudutServo   = SUDUT_NETRAL;    // sudut servo saat ini dalam mode manual
bool servoBergerak = false;
char perintah[24];
byte panjangPerintah = 0;

byte sisaBunyi = 0;
unsigned long waktuBunyi = 0;

// Riwayat bacaan jarak tiap wadah
struct Wadah {
  long data[5];
  byte posisi;
  long tengah;   // nilai tengah, dipakai untuk cek penuh
};
Wadah wadahOrg   = {{-1, -1, -1, -1, -1}, 0, -1};
Wadah wadahAnorg = {{-1, -1, -1, -1, -1}, 0, -1};

// Hanya menunggu pantulan sampai sekitar 1,5 meter, supaya tidak menahan program
long bacaJarakCm(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(3);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(12);
  digitalWrite(trigPin, LOW);

  long durasi = pulseIn(echoPin, HIGH, 10000);
  if (durasi <= 0) return -1;
  long jarak = (durasi * 0.0343) / 2.0;
  return jarak < 2 ? -1 : jarak;
}

// Penyaring jarak wadah: nilai tengah dari 5 bacaan, lalu perubahan kecil diabaikan
long saringWadah(Wadah &w, long baru, long tampil) {
  w.data[w.posisi] = baru;
  w.posisi = (w.posisi + 1) % 5;

  long u[5];
  byte n = 0;
  for (byte i = 0; i < 5; i++) {            // urutkan bacaan yang sah saja
    if (w.data[i] < 0) continue;
    byte k = n++;
    while (k > 0 && u[k - 1] > w.data[i]) { u[k] = u[k - 1]; k--; }
    u[k] = w.data[i];
  }
  if (n < 3) { w.tengah = -1; return -1; }  // sensor tidak terbaca
  w.tengah = u[n / 2];

  if (w.tengah >= JARAK_KOSONG_CM - 2) return JARAK_KOSONG_CM;                      // 18 ke atas = kosong
  if (tampil == JARAK_KOSONG_CM && w.tengah >= JARAK_KOSONG_CM - 3) return tampil;  // tidak bolak-balik
  if (tampil >= 0 && abs(w.tengah - tampil) < 2) return tampil;                     // goyang 1 cm diabaikan
  return w.tengah;
}

int bacaSoil() {
  int v = analogRead(PIN_MOISTURE);
  return SOIL_TERBALIK ? 1023 - v : v;
}

bool adaObjek(long jarak) {
  return jarak > 0 && jarak < JARAK_DETEKSI_CM;
}

// LCD hanya ditulis kalau isinya berubah
void barisLCD(byte y, const char* teks) {
  char b[17];
  snprintf(b, sizeof(b), "%-16s", teks);
  if (strcmp(b, layar[y]) == 0) return;
  strcpy(layar[y], b);
  lcd.setCursor(0, y);
  lcd.print(b);
}

void teksJarak(char* b, long cm) {
  if (cm < 0) strcpy(b, "--");
  else sprintf(b, "%ldcm", cm);
}

void tampilkanLCD(const char* statusTeks) {
  char o[8], a[8], b[24];
  teksJarak(o, jarakOrg);
  teksJarak(a, jarakAnorg);
  snprintf(b, sizeof(b), "O:%-6sA:%s", o, a);
  barisLCD(0, b);
  snprintf(b, sizeof(b), "M:%d%% %s", moistPct, statusTeks);
  barisLCD(1, b);
}

// EVT = DETEKSI saat ada sampah di papan, ORGANIK / ANORGANIK saat dipilah, "-" saat standby
// MODE = A (otomatis) / M (manual dari web), SUDUT = sudut servo
void kirimPaket(const char* evt) {
  char p[110];
  snprintf(p, sizeof(p), "ORG:%ld,ANORG:%ld,MASUK:%ld,MOIST:%d,RAW:%d,MODE:%c,SUDUT:%d,EVT:%s",
           jarakOrg, jarakAnorg, jarakMasuk, moistPct, rawMoist, tahap == MANUAL ? 'M' : 'A', sudutServo, evt);
  espSerial.println(p);
  Serial.println(p);
}

void pindah(Tahap baru) {
  tahap = baru;
  mulaiTahap = millis();
  hitungAda = 0;
  hitungKosong = 0;
  jarakAcuan = -1;
  totalSoil = 0;
  jumlahSoil = 0;
  soilBaru = false;
}

bool sudah(unsigned long lama) {
  return millis() - mulaiTahap >= lama;
}

// ---------- BUZZER: 1x organik, 2x anorganik, 4x wadah penuh ----------
void bunyi(byte kali) {
  sisaBunyi = kali * 2;
}

void tugasBuzzer() {
  if (sisaBunyi == 0 || millis() - waktuBunyi < 120) return;
  waktuBunyi = millis();
  sisaBunyi--;
  digitalWrite(PIN_BUZZER, sisaBunyi % 2 ? HIGH : LOW);
}

// ---------- KENDALI DARI WEB ----------
// Perintah dari ESP32 (D2): CMD:A,90,90 = otomatis, CMD:M,120,120 = manual 120 derajat, CMD:R,1,1 = mulai ulang.
// Angkanya dikirim dua kali; kalau tidak sama berarti rusak di kabel dan diabaikan. ESP32 akan mengirim lagi.
void jalankanPerintah() {
  char mode;
  int a, b;
  if (sscanf(perintah, "CMD:%c,%d,%d", &mode, &a, &b) != 3 || a != b) return;
  if (mode == 'A') {
    mintaManual = false;
    sudutDiminta = SUDUT_NETRAL;
  } else if (mode == 'M' && a >= SUDUT_ORGANIK && a <= SUDUT_NON_ORGANIK) {
    mintaManual = true;
    sudutDiminta = a;
  } else if (mode == 'R') {
    servoPilah.detach();
    noInterrupts();
    asm volatile("jmp 0");          // program mulai lagi dari awal
  }
}

void tugasPerintah() {
  while (espSerial.available()) {
    char c = espSerial.read();
    if (c == '\n') {
      perintah[panjangPerintah] = '\0';
      panjangPerintah = 0;
      jalankanPerintah();
    } else if (c != '\r') {
      if (panjangPerintah >= sizeof(perintah) - 1) panjangPerintah = 0; // hanya derau di kabel
      perintah[panjangPerintah++] = c;
    }
  }
}

// Servo hanya diberi sinyal selama bergerak, supaya tidak bentrok dengan SoftwareSerial
void tugasManual() {
  if (sudutServo != sudutDiminta) {
    sudutServo = sudutDiminta;
    servoBergerak = true;
    digitalWrite(PIN_STATUS_ESP, HIGH);
    if (!servoPilah.attached()) servoPilah.attach(PIN_SERVO, 500, 2400);
    servoPilah.write(sudutServo);
    mulaiTahap = millis();
    return;
  }
  if (servoBergerak) {
    if (!sudah(T_GERAK)) return;
    servoPilah.detach();
    digitalWrite(PIN_STATUS_ESP, LOW);
    servoBergerak = false;
    waktuKirim = millis();
    kirimPaket("-");                 // web langsung tahu servo sudah sampai
    return;
  }
  if (!mintaManual) {                // servo sudah kembali ke tengah
    batasDasar = millis() + 3000;
    pindah(STANDBY);
    waktuKirim = millis();
    kirimPaket("-");
    return;
  }
  if (millis() - waktuLayar >= T_LAYAR) {
    waktuLayar = millis();
    char b[17];
    snprintf(b, sizeof(b), "Servo: %d", sudutServo);
    barisLCD(0, "MODE MANUAL WEB");
    barisLCD(1, b);
  }
  if (millis() - waktuKirim >= T_KIRIM) {
    waktuKirim = millis();
    kirimPaket("-");
  }
}

// ---------- TUGAS SENSOR: satu bacaan pendek tiap giliran ----------
void tugasUltrasonik() {
  masukBaru = false;
  if (tahap == MEMBUKA_KATUP || tahap == MENUTUP_KATUP || servoBergerak) return; // papan sedang bergerak
  if (millis() - waktuPing < T_PING) return;
  waktuPing = millis();

  giliran = (giliran + 1) % 4;
  bool bacaWadah = tahap == STANDBY || tahap == MANUAL;
  if (bacaWadah && giliran == 1) {
    jarakOrg = saringWadah(wadahOrg, bacaJarakCm(TRIG_ORG, ECHO_ORG), jarakOrg);
  } else if (bacaWadah && giliran == 3) {
    jarakAnorg = saringWadah(wadahAnorg, bacaJarakCm(TRIG_ANORG, ECHO_ANORG), jarakAnorg);
  } else {
    jarakMasuk = bacaJarakCm(TRIG_MASUK, ECHO_MASUK);
    masukBaru = true;
  }
}

void tugasSoil() {
  if (millis() - waktuSoil < T_SOIL) return;
  waktuSoil = millis();
  totalSoil += bacaSoil();
  if (++jumlahSoil < 10) return;
  rawMoist = totalSoil / 10;                        // rata-rata 10 bacaan
  moistPct = constrain(map(rawMoist, ADC_KERING, ADC_BASAH, 0, 100), 0, 100);
  totalSoil = 0;
  jumlahSoil = 0;
  soilBaru = true;
}

// Dipanggil saat papan kosong: mencatat sisa air, lalu mengikuti sensor yang mengering
void perbaruiDasar() {
  if ((long)(batasDasar - millis()) > 0) {
    rawDasar = rawMoist;                             // 3 detik setelah membuang: catat sisa airnya
  } else if (rawMoist > rawDasar) {
    rawDasar += (rawMoist - rawDasar + 3) / 4;       // mengering: nilai dasar ikut naik
  }
  // kalau tiba-tiba lebih basah, dasar TIDAK ikut turun, karena itu mungkin sampah baru
}

// Kenaikan basah akibat sampah saja, 0 sampai 100%
int persenSampah() {
  int rentang = max(rawDasar - ADC_BASAH, RENTANG_MIN);
  return constrain((long)(rawDasar - rawMoist) * 100 / rentang, 0L, 100L);
}

// ---------- TUGAS UTAMA: menjalankan tahap secara berurutan ----------
void tugasUtama() {
  switch (tahap) {
    case STANDBY:
      if (mintaManual) {                             // pemilahan yang sedang berjalan selalu diselesaikan dulu
        pindah(MANUAL);
        waktuKirim = millis();
        kirimPaket("-");
        break;
      }
      if (soilBaru) {
        soilBaru = false;
        if (hitungAda == 0) perbaruiDasar();
      }
      if (masukBaru) hitungAda = adaObjek(jarakMasuk) ? hitungAda + 1 : 0;
      if (hitungAda >= 2) {
        barisLCD(0, "Ada sampah");
        barisLCD(1, "Lepaskan tangan");
        pindah(TUNGGU_TANGAN);
        waktuKirim = millis();
        kirimPaket("DETEKSI");                       // web langsung menampilkan "Terdeteksi"
        break;
      }
      if (millis() - waktuLayar >= T_LAYAR) {
        waktuLayar = millis();
        tampilkanLCD(rawDasar - ADC_BASAH < RENTANG_MIN ? "LAP SENSOR" : "STANDBY");
      }
      if (hitungAda == 0 && millis() - waktuKirim >= T_KIRIM) {
        waktuKirim = millis();
        kirimPaket("-");
      }
      break;

    case TUNGGU_TANGAN:   // sampai tangan pergi, atau benda tinggi diam 5 detik
      if (millis() - waktuKirim >= T_KIRIM) {        // web tetap terhubung selama menunggu
        waktuKirim = millis();
        kirimPaket("DETEKSI");
      }
      if (!masukBaru) break;
      if (!adaObjek(jarakMasuk)) {
        if (++hitungKosong >= 5) pindah(MENUNGGU_STABIL);
        break;
      }
      hitungKosong = 0;
      if (jarakAcuan < 0 || abs(jarakMasuk - jarakAcuan) > 1) {
        jarakAcuan = jarakMasuk;
        mulaiTetap = millis();
      }
      if (millis() - mulaiTetap >= T_TETAP) pindah(MENUNGGU_STABIL);
      break;

    case MENUNGGU_STABIL:
      if (sudah(T_DIAM)) pindah(BACA);              // pindah() mengulang rata-rata soil dari nol
      break;

    case BACA: {
      if (!soilBaru) break;
      // Sensor jadi lebih kering: berarti baru dilap, bukan sampah
      if (rawMoist > rawDasar + 20) {
        barisLCD(0, "Sensor dilap");
        barisLCD(1, "Tidak dihitung");
        batasDasar = millis() + T_PENUH + 3000;
        pindah(WADAH_PENUH);          // jeda 3 detik, papan tidak bergerak
        break;
      }
      moistPct = persenSampah();
      bool organik = moistPct > BATAS_ORGANIK;
      const char* jenis = organik ? "ORGANIK" : "ANORGANIK";
      long isi = organik ? wadahOrg.tengah : wadahAnorg.tengah;

      if (isi > 0 && isi <= JARAK_PENUH_CM) {
        barisLCD(0, jenis);
        barisLCD(1, "WADAH PENUH!");
        bunyi(4);
        kirimPaket("-");
        pindah(WADAH_PENUH);
        break;
      }
      tampilkanLCD(jenis);
      bunyi(organik ? 1 : 2);
      kirimPaket(jenis);                            // selesai dikirim, baru servo bergerak
      digitalWrite(PIN_STATUS_ESP, HIGH);
      servoPilah.attach(PIN_SERVO, 500, 2400);
      servoPilah.write(organik ? SUDUT_ORGANIK : SUDUT_NON_ORGANIK);
      pindah(MEMBUKA_KATUP);
      break;
    }

    case MEMBUKA_KATUP:
      if (sudah(T_BUKA)) {
        servoPilah.write(SUDUT_NETRAL);
        pindah(MENUTUP_KATUP);
      }
      break;

    case MENUTUP_KATUP:
      if (sudah(T_TUTUP)) {
        servoPilah.detach();
        digitalWrite(PIN_STATUS_ESP, LOW);
        batasDasar = millis() + 3000;
        pindah(STANDBY);
      }
      break;

    case WADAH_PENUH:
      if (sudah(T_PENUH)) pindah(STANDBY);
      break;

    case MANUAL:
      tugasManual();
      break;
  }
}

// Sekali saat menyala, papan harus kosong dan kering
void kalibrasiSoil() {
  long total = 0;
  for (byte i = 0; i < 20; i++) {
    total += bacaSoil();
    delay(10);
  }
  int raw = total / 20;
  if (raw > 400) ADC_KERING = raw; // kalau lebih kecil, sensor mungkin masih basah: pakai 550
  Serial.print("RAW kering: ");
  Serial.println(ADC_KERING);
}

void setup() {
  Serial.begin(9600);
  espSerial.begin(9600);

  pinMode(TRIG_ORG, OUTPUT);
  pinMode(ECHO_ORG, INPUT);
  pinMode(TRIG_ANORG, OUTPUT);
  pinMode(ECHO_ANORG, INPUT);
  pinMode(TRIG_MASUK, OUTPUT);
  pinMode(ECHO_MASUK, INPUT);

  pinMode(PIN_STATUS_ESP, OUTPUT);
  digitalWrite(PIN_STATUS_ESP, LOW);
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);

  digitalWrite(TRIG_ORG, LOW);
  digitalWrite(TRIG_ANORG, LOW);
  digitalWrite(TRIG_MASUK, LOW);

  // Posisi awal servo netral 90 derajat
  servoPilah.attach(PIN_SERVO, 500, 2400);
  servoPilah.write(SUDUT_NETRAL);
  delay(500);
  servoPilah.detach();

  lcd.init();
  lcd.backlight();
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("     PILAH      ");
  lcd.setCursor(0, 1);
  lcd.print("Jangan disentuh ");
  kalibrasiSoil();
  lcd.setCursor(0, 1);
  lcd.print("Sistem Siap!    ");
  delay(1200);
  lcd.clear();
  while (espSerial.available()) espSerial.read(); // buang sisa perintah mulai ulang
  rawDasar = ADC_KERING;
  batasDasar = millis() + 3000;
}

// Tidak ada delay() di sini: tiap tugas hanya sebentar, lalu bergantian
void loop() {
  tugasPerintah();
  tugasUltrasonik();
  tugasSoil();
  tugasUtama();
  tugasBuzzer();
}
