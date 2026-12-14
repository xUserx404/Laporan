use std::env;
use std::fs;
use std::io::{self, Write};
use std::path::PathBuf;
use std::process;

use gdps_plm_cleaning_bot::models::{sample_shift_bundle, CustomTemplates, DailyReportBundle};
use gdps_plm_cleaning_bot::server::ApiServer;
use gdps_plm_cleaning_bot::sheets::{
    append_daily_log_via_apps_script, build_sheets_payload, test_apps_script_connection,
};
use gdps_plm_cleaning_bot::storage::LocalStore;
use gdps_plm_cleaning_bot::templates::{
    build_daily_csv, format_cleaning_report, format_finish_report, format_indonesian_date,
    format_start_report, get_monthly_sheet_name,
};
use gdps_plm_cleaning_bot::tui::run_tui;
use gdps_plm_cleaning_bot::validation::{format_cleaning_duration, validate_entries};

/// Prints a line to stdout safely without panicking on Unix `BrokenPipe` (e.g. `| head`).
fn out_line(text: &str) {
    let mut stdout = io::stdout().lock();
    if let Err(err) = writeln!(stdout, "{}", text) {
        if err.kind() == io::ErrorKind::BrokenPipe {
            process::exit(0);
        }
        eprintln!("Gagal menulis stdout: {}", err);
        process::exit(1);
    }
}

fn default_data_dir() -> PathBuf {
    env::var("GDPS_DATA_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(".gdps_data"))
}

fn load_bundle_from_file(path: &str) -> Result<DailyReportBundle, String> {
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Gagal membaca file '{}': {}", path, e))?;
    serde_json::from_str(&raw)
        .map_err(|e| format!("Format JSON pada '{}' tidak valid: {}", path, e))
}

fn print_help() {
    out_line(
        r#"GDPS PLM Aircraft Cleaning Report Bot — 100% Native Rust Edition
=================================================================
Perintah yang tersedia:
  ui                                Jalankan aplikasi interaktif Native TUI (CardView, Expand Detail, Scroll bebas saat Edit, Live Preview)
  gui                               Jalankan aplikasi Native Desktop GUI (compile dengan: cargo run --features gui -- gui)
  demo                              Tampilkan contoh laporan lengkap 3 pesawat (Start, Finish, Cleaning)
  validate <file.json>              Validasi daftar pesawat (cek error, duplikat, format waktu/registrasi)
  generate <file.json>              Generate semua Start Report, Finish Report, & Cleaning Report
  csv <file.json> [out.csv]         Export data laporan ke format CSV (stdout atau file)
  draft list                        Daftar semua draft lokal yang tersimpan
  draft init-demo                   Simpan contoh shift 3 pesawat ke penyimpanan lokal
  draft date <id> <YYYY-MM-DD>      Edit tanggal draft secara in-place
  draft archive <id>                Kunci draft sebagai arsip (read-only)
  draft delete <id>                 Hapus draft non-arsip
  sheets test <web_app_url>         Tes koneksi HTTPS native (rustls) ke Google Apps Script Web App (/exec)
  sheets sync <web_app_url> <json>  Kirim laporan harian ke tab bulanan Google Sheets via HTTPS native
  serve [host:port]                 Jalankan HTTP JSON API lokal (default: 127.0.0.1:8085)
  help                              Tampilkan bantuan ini

Variabel Lingkungan:
  GDPS_DATA_DIR                     Direktori penyimpanan lokal draft (default: .gdps_data)"#,
    );
}

fn run_demo() {
    let bundle = sample_shift_bundle();
    let templates = CustomTemplates::default();
    let validation = validate_entries(&bundle.entries);

    out_line("============================================================");
    out_line(&format!(
        "GDPS PLM AIRCRAFT CLEANING BOT (NATIVE RUST) — {}",
        format_indonesian_date(&bundle.meta.date_str)
    ));
    out_line(&format!(
        "Tab Google Sheets Bulanan: {}",
        get_monthly_sheet_name(&bundle.meta.date_str)
    ));
    out_line(&format!(
        "Validasi: {} error, {} warning | Siap Start: {}/{} | Siap Finish: {}/{}",
        validation.error_count,
        validation.warning_count,
        validation.ready_for_start_count,
        bundle.entries.len(),
        validation.ready_for_finish_count,
        bundle.entries.len()
    ));
    out_line("============================================================\n");

    for (idx, entry) in bundle.entries.iter().enumerate() {
        let dur = format_cleaning_duration(&entry.start_time, &entry.finish_time)
            .unwrap_or_else(|| "-".to_string());
        out_line(&format!(
            "--- [{}] {} ({}) | Durasi: {} ---",
            idx + 1,
            entry.ac_reg,
            entry.flight,
            dur
        ));
        out_line(&format!(
            "[START REPORT]\n{}\n",
            format_start_report(entry, &bundle.meta, &templates)
        ));
        out_line(&format!(
            "[FINISH REPORT]\n{}\n",
            format_finish_report(entry, &bundle.meta, &templates)
        ));
    }

    out_line("--- [REKAP CLEANING REPORT] ---");
    out_line(&format!(
        "{}\n",
        format_cleaning_report(&bundle.entries, &bundle.meta, &templates)
    ));
}

fn run() -> Result<(), String> {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() {
        #[cfg(feature = "gui")]
        {
            let store = LocalStore::new(default_data_dir())?;
            return gdps_plm_cleaning_bot::gui::run_gui(store);
        }
        #[cfg(not(feature = "gui"))]
        {
            print_help();
            return Ok(());
        }
    }

    match args[0].as_str() {
        "help" | "-h" | "--help" => {
            print_help();
            Ok(())
        }
        "ui" | "tui" => {
            let store = LocalStore::new(default_data_dir())?;
            run_tui(store)
        }
        "gui" => {
            #[cfg(feature = "gui")]
            {
                let store = LocalStore::new(default_data_dir())?;
                gdps_plm_cleaning_bot::gui::run_gui(store)
            }
            #[cfg(not(feature = "gui"))]
            {
                Err("Mode GUI memerlukan kompilasi dengan fitur '--features gui' (contoh: cargo run --features gui -- gui). Untuk terminal interaktif langsung, jalankan: ui".to_string())
            }
        }
        "demo" => {
            run_demo();
            Ok(())
        }
        "validate" => {
            let path = args.get(1).ok_or("Gunakan: validate <file.json>")?;
            let bundle = load_bundle_from_file(path)?;
            let summary = validate_entries(&bundle.entries);
            out_line(&serde_json::to_string_pretty(&summary).unwrap_or_default());
            if summary.error_count > 0 {
                return Err(format!(
                    "Validasi menemukan {} error yang harus diperbaiki.",
                    summary.error_count
                ));
            }
            Ok(())
        }
        "generate" => {
            let path = args.get(1).ok_or("Gunakan: generate <file.json>")?;
            let bundle = load_bundle_from_file(path)?;
            let store = LocalStore::new(default_data_dir())?;
            let templates = store.load_templates();

            for entry in &bundle.entries {
                out_line(&format!("=== START: {} ({}) ===", entry.ac_reg, entry.flight));
                out_line(&format!(
                    "{}\n",
                    format_start_report(entry, &bundle.meta, &templates)
                ));
                out_line(&format!("=== FINISH: {} ({}) ===", entry.ac_reg, entry.flight));
                out_line(&format!(
                    "{}\n",
                    format_finish_report(entry, &bundle.meta, &templates)
                ));
            }
            out_line("=== CLEANING REPORT ===");
            out_line(&format_cleaning_report(
                &bundle.entries,
                &bundle.meta,
                &templates,
            ));
            Ok(())
        }
        "csv" => {
            let path = args.get(1).ok_or("Gunakan: csv <file.json> [out.csv]")?;
            let bundle = load_bundle_from_file(path)?;
            let csv = build_daily_csv(&bundle.entries, &bundle.meta);
            if let Some(out_path) = args.get(2) {
                fs::write(out_path, &csv)
                    .map_err(|e| format!("Gagal menulis CSV ke '{}': {}", out_path, e))?;
                out_line(&format!("CSV berhasil disimpan ke {}", out_path));
            } else {
                out_line(&csv);
            }
            Ok(())
        }
        "draft" => {
            let sub = args
                .get(1)
                .map(String::as_str)
                .ok_or("Gunakan: draft <list|init-demo|date|archive|delete>")?;
            let store = LocalStore::new(default_data_dir())?;

            match sub {
                "list" => {
                    let drafts = store.list_drafts()?;
                    if drafts.is_empty() {
                        out_line(&format!(
                            "Belum ada draft tersimpan di {:?}.",
                            default_data_dir()
                        ));
                    } else {
                        for d in drafts {
                            out_line(&format!(
                                "- {} | {} ({}) | {} pesawat | status: {}",
                                d.meta.id,
                                d.meta.date_str,
                                get_monthly_sheet_name(&d.meta.date_str),
                                d.entries.len(),
                                d.meta.status.as_str()
                            ));
                        }
                    }
                    Ok(())
                }
                "init-demo" => {
                    let sample = sample_shift_bundle();
                    let saved = store.save_draft(&sample)?;
                    out_line(&format!("Draft demo '{}' berhasil disimpan.", saved.meta.id));
                    Ok(())
                }
                "date" => {
                    let id = args
                        .get(2)
                        .ok_or("Gunakan: draft date <id> <YYYY-MM-DD>")?;
                    let new_date = args
                        .get(3)
                        .ok_or("Gunakan: draft date <id> <YYYY-MM-DD>")?;
                    let updated = store.update_draft_date(id, new_date)?;
                    out_line(&format!(
                        "Tanggal draft '{}' diubah menjadi {} ({}).",
                        updated.meta.id,
                        updated.meta.date_str,
                        format_indonesian_date(&updated.meta.date_str)
                    ));
                    Ok(())
                }
                "archive" => {
                    let id = args.get(2).ok_or("Gunakan: draft archive <id>")?;
                    let archived = store.archive_draft(id)?;
                    out_line(&format!(
                        "Draft '{}' berhasil diarsipkan (status: {}).",
                        archived.meta.id,
                        archived.meta.status.as_str()
                    ));
                    Ok(())
                }
                "delete" => {
                    let id = args.get(2).ok_or("Gunakan: draft delete <id>")?;
                    store.delete_draft(id)?;
                    out_line(&format!("Draft '{}' berhasil dihapus.", id));
                    Ok(())
                }
                other => Err(format!("Sub-perintah draft tidak dikenal: {}", other)),
            }
        }
        "sheets" => {
            let sub = args
                .get(1)
                .map(String::as_str)
                .ok_or("Gunakan: sheets <test|sync> ...")?;
            match sub {
                "test" => {
                    let url = args
                        .get(2)
                        .ok_or("Gunakan: sheets test <web_app_url>")?;
                    let resp = test_apps_script_connection(url)?;
                    out_line(&format!("Koneksi HTTPS native berhasil: {}", resp));
                    Ok(())
                }
                "sync" => {
                    let url = args
                        .get(2)
                        .ok_or("Gunakan: sheets sync <web_app_url> <file.json>")?;
                    let file = args
                        .get(3)
                        .ok_or("Gunakan: sheets sync <web_app_url> <file.json>")?;
                    let bundle = load_bundle_from_file(file)?;
                    let store = LocalStore::new(default_data_dir())?;
                    let settings = store.load_settings();
                    let payload = build_sheets_payload(
                        &bundle.entries,
                        &bundle.meta,
                        Some(&settings.sheet_name),
                    );
                    let result = append_daily_log_via_apps_script(url, &payload)?;
                    out_line(&serde_json::to_string_pretty(&result).unwrap_or_default());
                    Ok(())
                }
                other => Err(format!("Sub-perintah sheets tidak dikenal: {}", other)),
            }
        }
        "serve" => {
            let addr = args
                .get(1)
                .map(String::as_str)
                .unwrap_or("127.0.0.1:8085");
            let store = LocalStore::new(default_data_dir())?;
            let server = ApiServer::bind(addr, store)?;
            out_line(&format!(
                "GDPS PLM Cleaning Bot (Native Rust API) berjalan di http://{}",
                server.local_addr()?
            ));
            server.run_forever()
        }
        other => Err(format!(
            "Perintah '{}' tidak dikenal. Jalankan 'help' untuk melihat daftar perintah.",
            other
        )),
    }
}

fn main() {
    if let Err(err) = run() {
        eprintln!("Error: {}", err);
        process::exit(1);
    }
}
