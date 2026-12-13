use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::models::{AircraftEntry, CustomTemplates, DailyReportBundle, DailyReportMeta};
use crate::storage::LocalStore;
use crate::templates::{
    build_daily_csv, build_whatsapp_url, format_cleaning_report, format_finish_report,
    format_indonesian_date, format_start_report, get_monthly_sheet_name,
};
use crate::validation::validate_entries;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReportRequest {
    meta: DailyReportMeta,
    entries: Vec<AircraftEntry>,
    #[serde(default)]
    templates: Option<CustomTemplates>,
    #[serde(default)]
    whatsapp_phone: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PerAircraftReport {
    entry_id: String,
    ac_reg: String,
    flight: String,
    start_report: String,
    start_whatsapp_url: String,
    finish_report: String,
    finish_whatsapp_url: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GeneratedReportsResponse {
    date_formatted: String,
    monthly_sheet_name: String,
    aircraft_reports: Vec<PerAircraftReport>,
    cleaning_report: String,
    cleaning_whatsapp_url: String,
}

/// Lightweight local JSON HTTP API server powered purely by `std::net::TcpListener`.
pub struct ApiServer {
    listener: TcpListener,
    store: Arc<LocalStore>,
}

impl ApiServer {
    pub fn bind(addr: &str, store: LocalStore) -> Result<Self, String> {
        let listener = TcpListener::bind(addr)
            .map_err(|e| format!("Gagal membuka server pada {}: {}", addr, e))?;
        Ok(Self {
            listener,
            store: Arc::new(store),
        })
    }

    pub fn local_addr(&self) -> Result<SocketAddr, String> {
        self.listener
            .local_addr()
            .map_err(|e| format!("Gagal membaca alamat lokal: {}", e))
    }

    /// Handles a single incoming HTTP connection (used for deterministic integration tests).
    pub fn accept_one(&self) -> Result<(), String> {
        let (stream, _) = self
            .listener
            .accept()
            .map_err(|e| format!("Gagal menerima koneksi: {}", e))?;
        handle_connection(stream, &self.store);
        Ok(())
    }

    /// Runs the server loop indefinitely.
    pub fn run_forever(&self) -> Result<(), String> {
        for incoming in self.listener.incoming() {
            match incoming {
                Ok(stream) => {
                    let store = Arc::clone(&self.store);
                    std::thread::spawn(move || handle_connection(stream, &store));
                }
                Err(err) => {
                    eprintln!("Error koneksi HTTP: {}", err);
                }
            }
        }
        Ok(())
    }
}

fn handle_connection(mut stream: TcpStream, store: &LocalStore) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));

    let Some((method, path, body)) = read_http_request(&mut stream) else {
        write_response(
            &mut stream,
            400,
            "Bad Request",
            "application/json",
            r#"{"ok":false,"error":"Malformed HTTP request"}"#,
        );
        return;
    };

    let (status, reason, content_type, response_body) = route_request(&method, &path, &body, store);
    write_response(&mut stream, status, reason, content_type, &response_body);
}

fn read_http_request(stream: &mut TcpStream) -> Option<(String, String, String)> {
    let mut buffer = Vec::with_capacity(4096);
    let mut chunk = [0u8; 2048];
    let mut header_end: Option<usize> = None;
    let mut content_length: usize = 0;

    loop {
        let n = stream.read(&mut chunk).ok()?;
        if n == 0 {
            break;
        }
        buffer.extend_from_slice(&chunk[..n]);
        if buffer.len() > 2 * 1024 * 1024 {
            return None;
        }
        if header_end.is_none() {
            if let Some(pos) = find_subsequence(&buffer, b"\r\n\r\n") {
                header_end = Some(pos + 4);
                let header_str = String::from_utf8_lossy(&buffer[..pos]);
                for line in header_str.lines().skip(1) {
                    if let Some((k, v)) = line.split_once(':') {
                        if k.trim().eq_ignore_ascii_case("content-length") {
                            content_length = v.trim().parse().unwrap_or(0);
                        }
                    }
                }
            }
        }
        if let Some(end) = header_end {
            if buffer.len() >= end + content_length {
                break;
            }
        }
    }

    let end = header_end?;
    let header_text = String::from_utf8_lossy(&buffer[..end - 4]);
    let request_line = header_text.lines().next()?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next()?.to_string();
    let path = parts.next()?.split('?').next().unwrap_or("/").to_string();
    let body_slice = &buffer[end..buffer.len().min(end + content_length)];
    let body = String::from_utf8_lossy(body_slice).to_string();
    Some((method, path, body))
}

fn find_subsequence(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

fn route_request(
    method: &str,
    path: &str,
    body: &str,
    store: &LocalStore,
) -> (u16, &'static str, &'static str, String) {
    match (method, path) {
        ("GET", "/health") => (
            200,
            "OK",
            "application/json",
            r#"{"ok":true,"service":"gdps_plm_cleaning_bot","runtime":"rust"}"#.to_string(),
        ),
        ("POST", "/api/validate") => match serde_json::from_str::<Vec<AircraftEntry>>(body) {
            Ok(entries) => {
                let summary = validate_entries(&entries);
                let json = serde_json::to_string(&summary).unwrap_or_else(|_| "{}".to_string());
                (200, "OK", "application/json", json)
            }
            Err(err) => json_error(400, "Bad Request", &format!("JSON tidak valid: {}", err)),
        },
        ("POST", "/api/reports") => match serde_json::from_str::<ReportRequest>(body) {
            Ok(req) => {
                let tpl = req.templates.unwrap_or_else(|| store.load_templates());
                let phone = req.whatsapp_phone.as_deref();
                let aircraft_reports = req
                    .entries
                    .iter()
                    .map(|entry| {
                        let start = format_start_report(entry, &req.meta, &tpl);
                        let finish = format_finish_report(entry, &req.meta, &tpl);
                        PerAircraftReport {
                            entry_id: entry.id.clone(),
                            ac_reg: entry.ac_reg.clone(),
                            flight: entry.flight.clone(),
                            start_whatsapp_url: build_whatsapp_url(&start, phone),
                            start_report: start,
                            finish_whatsapp_url: build_whatsapp_url(&finish, phone),
                            finish_report: finish,
                        }
                    })
                    .collect();
                let cleaning = format_cleaning_report(&req.entries, &req.meta, &tpl);
                let resp = GeneratedReportsResponse {
                    date_formatted: format_indonesian_date(&req.meta.date_str),
                    monthly_sheet_name: get_monthly_sheet_name(&req.meta.date_str),
                    aircraft_reports,
                    cleaning_whatsapp_url: build_whatsapp_url(&cleaning, phone),
                    cleaning_report: cleaning,
                };
                let json = serde_json::to_string(&resp).unwrap_or_else(|_| "{}".to_string());
                (200, "OK", "application/json", json)
            }
            Err(err) => json_error(400, "Bad Request", &format!("JSON tidak valid: {}", err)),
        },
        ("POST", "/api/csv") => match serde_json::from_str::<ReportRequest>(body) {
            Ok(req) => {
                let csv = build_daily_csv(&req.entries, &req.meta);
                (200, "OK", "text/csv; charset=utf-8", csv)
            }
            Err(err) => json_error(400, "Bad Request", &format!("JSON tidak valid: {}", err)),
        },
        ("GET", "/api/drafts") => match store.list_drafts() {
            Ok(list) => {
                let json = serde_json::to_string(&list).unwrap_or_else(|_| "[]".to_string());
                (200, "OK", "application/json", json)
            }
            Err(err) => json_error(500, "Internal Server Error", &err),
        },
        ("POST", "/api/drafts") => match serde_json::from_str::<DailyReportBundle>(body) {
            Ok(bundle) => match store.save_draft(&bundle) {
                Ok(saved) => {
                    let json = serde_json::to_string(&saved).unwrap_or_else(|_| "{}".to_string());
                    (201, "Created", "application/json", json)
                }
                Err(err) => json_error(409, "Conflict", &err),
            },
            Err(err) => json_error(400, "Bad Request", &format!("JSON draft tidak valid: {}", err)),
        },
        ("DELETE", p) if p.starts_with("/api/drafts/") => {
            let id = &p["/api/drafts/".len()..];
            match store.delete_draft(id) {
                Ok(()) => (
                    200,
                    "OK",
                    "application/json",
                    format!(r#"{{"ok":true,"deleted":"{}"}}"#, id),
                ),
                Err(err) => json_error(400, "Bad Request", &err),
            }
        }
        _ => json_error(404, "Not Found", "Endpoint tidak ditemukan."),
    }
}

fn json_error(
    status: u16,
    reason: &'static str,
    message: &str,
) -> (u16, &'static str, &'static str, String) {
    let body = serde_json::json!({
        "ok": false,
        "error": message,
    })
    .to_string();
    (status, reason, "application/json", body)
}

fn write_response(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    content_type: &str,
    body: &str,
) {
    let response = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        status,
        reason,
        content_type,
        body.len(),
        body
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}
