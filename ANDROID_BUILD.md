# Panduan Build & Install Langsung APK Android (Non-PWA)

Proyek ini sudah dikonfigurasi dengan **Capacitor Android** (`capacitor.config.json`), **Native Google Sign-In Android** (`@capgo/capacitor-social-login`), dan workflow otomatis **GitHub Actions** (`.github/workflows/build-android-apk.yml`) agar dapat di-build menjadi file `.apk` native untuk Android.

---

## Cara 1: Build APK Otomatis via GitHub Actions (Tanpa Install Android Studio)

1. Ekspor/push proyek ini ke repositori **GitHub** Anda.
2. Buka repositori di GitHub lalu masuk ke tab **Actions**.
3. Pilih workflow **Build Android APK** → klik **Run workflow** (atau otomatis berjalan setiap kali push ke branch `main`).
4. Tunggu proses build selesai (~2–3 menit), lalu klik hasil run tersebut.
5. Di bagian **Artifacts**, unduh **`gdps-plm-cleaning-bot-apk`** (berisi `app-debug.apk`).
6. Ekstrak ZIP tersebut di HP Android Anda, tap `app-debug.apk`, dan pilih **Install** (izinkan *Install unknown apps* jika diminta).

---

## Cara Mengaktifkan Login Google Native & Sinkronisasi Cloud di APK Android

Login Google di APK Android memakai **Android Credential Manager native** (bukan WebView popup) agar bebas dari error `missing initial state` / `sessionStorage`. Cukup lakukan 1 kali pendaftaran SHA-1 di Firebase Console:

1. Buka hasil run **Build Android APK** di tab **Actions** GitHub — di halaman Summary paling atas akan tampil **SHA-1** debug APK Anda (keystore di-cache otomatis agar SHA-1 tetap konsisten).
2. Buka **Firebase Console → Project Settings** (`https://console.firebase.google.com/project/ethereal-song-gr5vm/settings/general`).
3. Klik **Add app → Android**, lalu isi:
   - **Android package name**: `id.co.gdps.plm.cleaningbot`
   - **Debug signing certificate SHA-1**: tempel nilai **SHA-1** dari GitHub Actions Summary.
4. Klik **Register app** (Anda tidak perlu mengunduh `google-services.json`, cukup klik Next/Continue hingga selesai).
5. Selesai! Tombol **Sign in with Google** di APK Android akan langsung membuka pemilih akun Google native Android, mengaktifkan **Cloud Sync Firestore**, dan memberi akses **Google Sheets**.

---

## Cara 2: Build APK di Komputer Lokal (Android Studio)

Prasyarat: **Node.js 20+**, **Java 21 (JDK)**, dan **Android Studio**.

1. Install dependensi dan sinkronisasi proyek Android:
   ```bash
   npm install --legacy-peer-deps
   npm run android:sync
   ```
2. Bangun file `.apk` langsung lewat terminal:
   ```bash
   npm run android:apk
   ```
   Atau buka di Android Studio untuk build APK / Release Signed APK:
   ```bash
   npm run android:open
   ```
3. File APK hasil build tersedia di:
   ```
   android/app/build/outputs/apk/debug/app-debug.apk
   ```
