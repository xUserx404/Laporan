pub mod models;
pub mod server;
pub mod sheets;
pub mod storage;
pub mod templates;
pub mod validation;

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpStream;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    use crate::models::{
        sample_shift_bundle, AircraftEntry, Airline, CustomTemplates, DailyReportMeta, Greeting,
        IssueSeverity, ReportLifecycleStatus, MONTHLY_SHEET_MODE,
    };
    use crate::server::ApiServer;
    use crate::sheets::{build_sheets_payload, is_valid_apps_script_url};
    use crate::storage::LocalStore;
    use crate::templates::{
        build_daily_csv, build_whatsapp_url, format_cleaning_report, format_finish_report,
        format_indonesian_date, format_start_report, get_monthly_sheet_name,
        resolve_target_sheet_name,
    };
    use crate::validation::{
        format_cleaning_duration, is_ready_for_finish, is_ready_for_start, is_valid_time_hhmm,
        normalize_ac_reg, normalize_flight, normalize_stand, validate_entries,
    };

    fn unique_temp_dir(prefix: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("gdps_plm_{}_{}", prefix, nanos))
    }

    #[test]
    fn test_indonesian_date_and_monthly_sheet_names() {
        assert_eq!(
            format_indonesian_date("2026-12-01"),
            "Selasa, 1 Desember 2026"
        );
        assert_eq!(
            format_indonesian_date("2024-02-29"),
            "Kamis, 29 Februari 2024"
        );
        // Invalid non-leap year Feb 29 falls back gracefully
        assert_eq!(format_indonesian_date("2026-02-29"), "2026-02-29");

        assert_eq!(get_monthly_sheet_name("2026-12-10"), "Desember 2026");
        assert_eq!(get_monthly_sheet_name("2027-01-05"), "Januari 2027");
        assert_eq!(get_monthly_sheet_name("invalid"), "Daily_Log");

        assert_eq!(
            resolve_target_sheet_name("2026-12-10", Some(MONTHLY_SHEET_MODE)),
            "Desember 2026"
        );
        assert_eq!(
            resolve_target_sheet_name("2026-12-10", Some("Log Harian Cleaning")),
            "Desember 2026"
        );
        assert_eq!(
            resolve_target_sheet_name("2026-12-10", None),
            "Desember 2026"
        );
        assert_eq!(
            resolve_target_sheet_name("2026-12-10", Some("Custom_Tab")),
            "Custom_Tab"
        );
    }

    #[test]
    fn test_verbatim_start_finish_and_cleaning_reports() {
        let bundle = sample_shift_bundle();
        let templates = CustomTemplates::default();

        let start = format_start_report(&bundle.entries[0], &bundle.meta, &templates);
        let expected_start = [
            "*Selasa, 1 Desember 2026*",
            "*START REPORT – AIRCRAFT CLEANING*",
            "",
            "Selamat Malam Team TNL-7 & Team GMF CGK.",
            "",
            "Izin menginformasikan bahwa pekerjaan Aircraft Cleaning akan dimulai dengan detail sebagai berikut:",
            "",
            "*A/C Reg*       : PK-GLR",
            "*Flight*            : QG 998",
            "*Parking Stand* : 2",
            "*Job*                : Daily Interior Cleaning",
            "*Vacuum*         : Dry Vacuuming",
            "*Start Time*    : 22:30 WIB",
            "",
            "Demikian informasi dimulainya pekerjaan kami sampaikan.",
            "Terima kasih.",
            "",
            "*PT. GDPS*",
            "*Sta. PLM*",
        ]
        .join("\n");
        assert_eq!(start, expected_start);

        let finish = format_finish_report(&bundle.entries[2], &bundle.meta, &templates);
        assert!(finish.contains("*FINISH REPORT – AIRCRAFT CLEANING*"));
        assert!(finish.contains("Selamat Malam Team TNL-7 & Team GMF CGK."));
        assert!(finish.contains("*A/C Reg*       : PK-GUH"));
        assert!(finish.contains("*Finish Time*   : 22:25 WIB"));
        assert!(finish.contains("*Status*            : COMPLETED"));

        let cleaning = format_cleaning_report(&bundle.entries, &bundle.meta, &templates);
        let expected_cleaning = [
            "*_CLEANING REPORT_* \n_*Selasa, 1 Desember 2026*_",
            "*Daily Interior Cleaning*\n===================\n1.PK-GLR xQG 998\nStart/Finish(22:30/23:45) Closed \n2.PK-GQN xQG 990\nStart/Finish(23:55/01:15) Closed ",
            "*Interior Cleaning*\n===================\n1.PK-GUH xGA 118\nStart/Finish(21:40/22:25) Closed ",
            "Terima kasih\nSta, GDPS PLM",
        ]
        .join("\n\n");
        assert_eq!(cleaning, expected_cleaning);

        assert_eq!(
            build_whatsapp_url("Halo GDPS\nPLM", None),
            "https://wa.me/?text=Halo%20GDPS%0APLM"
        );
        assert_eq!(
            build_whatsapp_url("Halo", Some("+62 812-3456")),
            "https://wa.me/628123456?text=Halo"
        );
    }

    #[test]
    fn test_normalization_duration_and_validation_rules() {
        assert_eq!(normalize_ac_reg(" pkglr "), "PK-GLR");
        assert_eq!(normalize_ac_reg("pk  gqn"), "PK-GQN");
        assert_eq!(normalize_flight(" qg  998 "), "QG 998");
        assert_eq!(normalize_stand("  stand  5 "), "STAND 5");

        assert!(is_valid_time_hhmm("00:00"));
        assert!(is_valid_time_hhmm("23:59"));
        assert!(!is_valid_time_hhmm("24:00"));
        assert!(!is_valid_time_hhmm("9:30"));

        assert_eq!(
            format_cleaning_duration("22:30", "23:45").as_deref(),
            Some("1j 15m")
        );
        // Overnight shift rollover: 23:55 -> 01:15 = 1j 20m
        assert_eq!(
            format_cleaning_duration("23:55", "01:15").as_deref(),
            Some("1j 20m")
        );

        let sample = sample_shift_bundle();
        let ok_summary = validate_entries(&sample.entries);
        assert_eq!(ok_summary.error_count, 0);
        assert_eq!(ok_summary.warning_count, 0);
        assert!(ok_summary.is_ready_for_start);
        assert!(ok_summary.is_ready_for_finish);
        assert_eq!(ok_summary.ready_for_start_count, 3);
        assert_eq!(ok_summary.ready_for_finish_count, 3);

        // Edge case: duplicate A/C Reg + Flight, bad time, mismatched airline prefix
        let mut e1 = AircraftEntry::new_for_airline("err-1", 0, Airline::Citilink);
        e1.ac_reg = "PK-GLR".to_string();
        e1.flight = "GA 999".to_string(); // mismatch warning for Citilink
        e1.parking_stand = "2".to_string();
        e1.start_time = "25:99".to_string(); // invalid time error

        let mut e2 = AircraftEntry::new_for_airline("err-2", 1, Airline::Citilink);
        e2.ac_reg = "pkglr".to_string(); // duplicates PK-GLR + GA999
        e2.flight = "ga999".to_string();
        e2.parking_stand = String::new(); // missing stand error
        e2.start_time = "22:00".to_string();

        assert!(!is_ready_for_start(&e1));
        assert!(!is_ready_for_finish(&e2));

        let bad_summary = validate_entries(&[e1, e2]);
        assert!(!bad_summary.is_ready_for_start);
        assert!(!bad_summary.is_ready_for_finish);
        assert!(bad_summary.error_count >= 4);
        assert!(bad_summary
            .issues
            .iter()
            .any(|i| i.severity == IssueSeverity::Error && i.message.contains("Duplikat")));
        assert!(bad_summary
            .issues
            .iter()
            .any(|i| i.severity == IssueSeverity::Warning && i.message.contains("QG")));
    }

    #[test]
    fn test_csv_export_and_sheets_validation() {
        let bundle = sample_shift_bundle();
        let csv = build_daily_csv(&bundle.entries, &bundle.meta);
        assert!(csv.starts_with("\"Tanggal (ISO)\",\"Hari & Tanggal\",\"Tab Bulan\""));
        assert!(csv.contains("\"Desember 2026\""));
        assert!(csv.contains("\"PK-GLR\",\"QG 998\""));
        assert!(csv.contains("\"22:30 WIB\""));

        assert!(is_valid_apps_script_url(
            "https://script.google.com/macros/s/AKfycb123456789/exec"
        )
        .is_ok());
        assert!(is_valid_apps_script_url(
            "https://script.google.com/macros/s/AKfycb123456789/dev"
        )
        .is_err());
        assert!(is_valid_apps_script_url("https://docs.google.com/spreadsheets/d/123").is_err());

        let payload =
            build_sheets_payload(&bundle.entries, &bundle.meta, Some(MONTHLY_SHEET_MODE));
        assert_eq!(payload.sheet_name, "Desember 2026");
        assert_eq!(payload.date_str, "2026-12-01");
        assert_eq!(payload.entries.len(), 3);
    }

    #[test]
    fn test_local_storage_crud_date_edit_and_archive_lock() {
        let temp_dir = unique_temp_dir("storage");
        let store = LocalStore::new(&temp_dir).expect("store init");
        let bundle = sample_shift_bundle();

        store.save_draft(&bundle).expect("save draft");
        let loaded = store.load_draft(&bundle.meta.id).expect("load draft");
        assert_eq!(loaded.entries.len(), 3);

        // Edit date in-place
        let updated = store
            .update_draft_date(&bundle.meta.id, "2027-01-15")
            .expect("edit date");
        assert_eq!(updated.meta.date_str, "2027-01-15");

        // Reject invalid date
        assert!(store
            .update_draft_date(&bundle.meta.id, "2027-02-30")
            .is_err());

        // Archive locks edits and deletes
        let archived = store.archive_draft(&bundle.meta.id).expect("archive");
        assert_eq!(archived.meta.status, ReportLifecycleStatus::Archived);
        assert!(store.delete_draft(&bundle.meta.id).is_err());
        assert!(store
            .update_draft_date(&bundle.meta.id, "2027-01-16")
            .is_err());

        // Path traversal rejected
        assert!(store.load_draft("../etc/passwd").is_err());

        // Non-archived draft can be deleted
        let mut draft2 = sample_shift_bundle();
        draft2.meta = DailyReportMeta {
            id: "draft-temp-2".to_string(),
            greeting: Greeting::SelamatPagi,
            ..Default::default()
        };
        store.save_draft(&draft2).expect("save draft2");
        assert_eq!(store.list_drafts().expect("list").len(), 2);
        store.delete_draft("draft-temp-2").expect("delete draft2");
        assert_eq!(store.list_drafts().expect("list").len(), 1);

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_live_http_api_roundtrip() {
        let temp_dir = unique_temp_dir("http");
        let store = LocalStore::new(&temp_dir).expect("store init");
        let server = ApiServer::bind("127.0.0.1:0", store).expect("bind ephemeral port");
        let addr = server.local_addr().expect("local_addr");

        // Handle 4 sequential HTTP requests in a background thread
        let handle = std::thread::spawn(move || {
            for _ in 0..4 {
                server.accept_one().expect("accept request");
            }
        });

        // 1. GET /health
        let health_resp = send_http(&addr.to_string(), "GET", "/health", "");
        assert!(health_resp.contains("200 OK"));
        assert!(health_resp.contains("\"runtime\":\"rust\""));

        // 2. POST /api/reports
        let bundle = sample_shift_bundle();
        let req_body = serde_json::json!({
            "meta": bundle.meta,
            "entries": bundle.entries,
        })
        .to_string();
        let report_resp = send_http(&addr.to_string(), "POST", "/api/reports", &req_body);
        assert!(report_resp.contains("200 OK"));
        assert!(report_resp.contains("Desember 2026"));
        assert!(report_resp.contains("START REPORT"));
        assert!(report_resp.contains("CLEANING REPORT"));

        // 3. POST /api/drafts
        let draft_body = serde_json::to_string(&bundle).unwrap();
        let draft_resp = send_http(&addr.to_string(), "POST", "/api/drafts", &draft_body);
        assert!(draft_resp.contains("201 Created"));
        assert!(draft_resp.contains("draft-2026-12-01"));

        // 4. DELETE /api/drafts/draft-2026-12-01
        let del_resp = send_http(
            &addr.to_string(),
            "DELETE",
            "/api/drafts/draft-2026-12-01",
            "",
        );
        assert!(del_resp.contains("200 OK"));
        assert!(del_resp.contains("\"deleted\":\"draft-2026-12-01\""));

        handle.join().expect("server thread finished");
        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    fn send_http(addr: &str, method: &str, path: &str, body: &str) -> String {
        let mut stream = TcpStream::connect(addr).expect("connect to local test server");
        let req = format!(
            "{} {} HTTP/1.1\r\nHost: {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            method,
            path,
            addr,
            body.len(),
            body
        );
        stream.write_all(req.as_bytes()).expect("write request");
        stream.flush().expect("flush");
        let mut resp = String::new();
        stream.read_to_string(&mut resp).expect("read response");
        resp
    }
}
