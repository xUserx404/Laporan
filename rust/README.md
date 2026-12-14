# GDPS PLM Aircraft Cleaning Report Bot — 100% Native Rust

Aplikasi native Rust mandiri tanpa Node.js, tanpa browser, dan tanpa ketergantungan `curl` eksternal (menggunakan HTTPS native `ureq` + `rustls`).

## Fitur Utama
- **Interactive Native TUI (`ui`)**: CardView, Expand Detail, Virtualized RecyclerView (scroll mouse & keyboard tetap bebas saat mode Edit), Inline Card Editor, Live Preview Start/Finish/Cleaning Report, Riwayat & Draf lokal.
- **Native GPU Desktop GUI (`--features gui`)**: Jendela aplikasi native Windows (`.exe`), macOS, dan Linux desktop berbasis `eframe`/`egui` dengan scroll native tanpa kunci.
- **Pure-Rust HTTPS Sync (`sheets`)**: Sinkronisasi langsung ke Google Apps Script (`/exec`) dengan pemisahan tab otomatis per bulan (`Desember 2026`, `Januari 2027`, dst.).
- **CLI & HTTP JSON API (`serve`)**: Otomasi validasi, ekspor CSV, manajemen draf/arsip lokal, dan server API ringan.

## Cara Menjalankan
```bash
# 1. Jalankan seluruh unit & TUI test
cargo test

# 2. Jalankan aplikasi interaktif Native TUI (Linux / macOS / Windows / Android Termux)
cargo run --release -- ui

# 3. Jalankan aplikasi Native Desktop GUI (Windows / macOS / Linux Desktop)
cargo run --release --features gui -- gui

# 4. Demo cepat output 3 pesawat di terminal
cargo run --release -- demo
```
