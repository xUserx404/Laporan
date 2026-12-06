# Panduan Build & Install Langsung APK Android (Non-PWA)

Proyek ini sudah dikonfigurasi dengan **Capacitor Android** (`capacitor.config.json`) dan workflow otomatis **GitHub Actions** (`.github/workflows/build-android-apk.yml`) agar dapat di-build menjadi file `.apk` native untuk Android.

---

## Cara 1: Build APK Otomatis via GitHub Actions (Tanpa Install Android Studio)

Cocok jika Anda ingin langsung mengunduh file `.apk` dari browser atau HP Android:

1. Ekspor/push proyek ini ke repositori **GitHub** Anda.
2. Buka repositori di GitHub lalu masuk ke tab **Actions**.
3. Pilih workflow **Build Android APK** → klik **Run workflow** (atau otomatis berjalan setiap kali push ke branch `main`).
4. Tunggu proses build selesai (~2–3 menit), lalu klik hasil run tersebut.
5. Di bagian **Artifacts**, unduh **`gdps-plm-cleaning-bot-apk`** (berisi `app-debug.apk`).
6. Ekstrak ZIP tersebut di HP Android Anda, tap `app-debug.apk`, dan pilih **Install** (izinkan *Install unknown apps* jika diminta).

---

## Cara 2: Build APK di Komputer Lokal (Android Studio)

Prasyarat: **Node.js 20+**, **Java 21 (JDK)**, dan **Android Studio**.

1. Install dependensi dan sinkronisasi proyek Android:
   ```bash
   npm install
   npm run android:sync
   ```
   *(Jika folder `android/` belum ada, jalankan `npm run android:init` terlebih dahulu, lalu `npm run android:sync`.)*
2. Bangun file `.apk` langsung lewat terminal:
   ```bash
   npm run android:apk
   ```
   Atau buka di Android Studio untuk build APK / Release Signed APK:
   ```bash
   npm run android:open
   ```
   Di Android Studio: pilih menu **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
3. File APK hasil build tersedia di:
   ```
   android/app/build/outputs/apk/debug/app-debug.apk
   ```

---

## Catatan Konfigurasi Cloud Sync & Google Sheets di Android

- Aplikasi berjalan di origin `https://localhost` di dalam Android WebView (`androidScheme: 'https'`), sehingga penyimpanan draf lokal (`localStorage`), fitur salin teks WhatsApp, mode gelap, dan penyimpanan offline langsung berfungsi penuh.
- Jika ingin menggunakan **Login Google / Sinkronisasi Cloud Firebase** dari dalam APK, pastikan `localhost` terdaftar di **Firebase Console → Authentication → Settings → Authorized domains** (secara default sudah aktif).
