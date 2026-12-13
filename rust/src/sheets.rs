use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::models::{AircraftEntry, DailyReportMeta};
use crate::templates::{get_monthly_sheet_name, resolve_target_sheet_name};

/// Payload schema matching `/Code.gs` (`doPost`) 100% directly.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetsPayload {
    pub date_str: String,
    pub sheet_name: String,
    pub monthly_sheet_name: String,
    pub greeting: String,
    pub team_header: String,
    pub company_name: String,
    pub station_code: String,
    pub entries: Vec<AircraftEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetsSyncResult {
    pub ok: bool,
    pub sheet_name: String,
    pub rows_sent: usize,
    pub response_body: String,
}

/// Validates that a URL is a production Google Apps Script Web App `/exec` URL.
/// Rejects `/dev` test URLs, editor URLs, or non-HTTPS URLs.
pub fn is_valid_apps_script_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err("URL Web App Google Apps Script wajib diisi.".to_string());
    }
    if !trimmed.starts_with("https://script.google.com/") {
        return Err(
            "URL harus diawali https://script.google.com/ (bukan link Google Sheets atau localhost)."
                .to_string(),
        );
    }
    if !trimmed.contains("/macros/s/") {
        return Err("URL harus merupakan URL deployment Web App (/macros/s/.../exec).".to_string());
    }
    if trimmed.ends_with("/dev") || trimmed.contains("/dev?") {
        return Err(
            "URL /dev hanya untuk testing editor. Deploy sebagai Web App dan gunakan URL berakhiran /exec."
                .to_string(),
        );
    }
    let path_without_query = trimmed.split('?').next().unwrap_or(trimmed);
    if !path_without_query.ends_with("/exec") {
        return Err("URL Web App harus berakhiran /exec.".to_string());
    }
    Ok(())
}

/// Builds the exact JSON payload expected by `/Code.gs` (`doPost`) with monthly sheet routing.
pub fn build_sheets_payload(
    entries: &[AircraftEntry],
    meta: &DailyReportMeta,
    configured_sheet_name: Option<&str>,
) -> SheetsPayload {
    let target_sheet = resolve_target_sheet_name(&meta.date_str, configured_sheet_name);
    let monthly_sheet = get_monthly_sheet_name(&meta.date_str);
    SheetsPayload {
        date_str: meta.date_str.clone(),
        sheet_name: target_sheet,
        monthly_sheet_name: monthly_sheet,
        greeting: meta.greeting.as_str().to_string(),
        team_header: meta.team_header.clone(),
        company_name: meta.company_name.clone(),
        station_code: meta.station_code.clone(),
        entries: entries.to_vec(),
    }
}

/// Performs a live GET health check against a deployed Google Apps Script Web App (`/exec`).
pub fn test_apps_script_connection(web_app_url: &str) -> Result<String, String> {
    is_valid_apps_script_url(web_app_url)?;
    let url = web_app_url.trim();
    let separator = if url.contains('?') { '&' } else { '?' };
    let health_url = format!("{}{}ping=1", url, separator);

    let output = Command::new("curl")
        .args([
            "-sS",
            "-L",
            "--max-time",
            "15",
            "-w",
            "\nHTTP_STATUS:%{http_code}",
            &health_url,
        ])
        .output()
        .map_err(|e| format!("Gagal menjalankan curl untuk tes koneksi: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Koneksi gagal: {}", stderr.trim()));
    }

    let raw = String::from_utf8_lossy(&output.stdout).to_string();
    let (body, status_code) = split_curl_status(&raw);
    if status_code >= 400 {
        return Err(format!(
            "Apps Script mengembalikan HTTP {}. Pastikan 'Who has access' diset ke 'Anyone'.",
            status_code
        ));
    }
    if body.contains("<html") || body.contains("ServiceLogin") {
        return Err(
            "Apps Script mengembalikan halaman login HTML. Set 'Who has access: Anyone' lalu Deploy -> New version."
                .to_string(),
        );
    }
    Ok(body.trim().to_string())
}

/// Sends a daily log payload to Google Apps Script Web App (`POST` with `text/plain;charset=utf-8`).
pub fn append_daily_log_via_apps_script(
    web_app_url: &str,
    payload: &SheetsPayload,
) -> Result<SheetsSyncResult, String> {
    is_valid_apps_script_url(web_app_url)?;
    let body_json = serde_json::to_string(payload)
        .map_err(|e| format!("Gagal serialisasi payload Sheets: {}", e))?;

    let output = Command::new("curl")
        .args([
            "-sS",
            "-L",
            "--max-time",
            "20",
            "-X",
            "POST",
            "-H",
            "Content-Type: text/plain;charset=utf-8",
            "--data-raw",
            &body_json,
            "-w",
            "\nHTTP_STATUS:%{http_code}",
            web_app_url.trim(),
        ])
        .output()
        .map_err(|e| format!("Gagal menjalankan curl untuk kirim data: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Pengiriman ke Google Sheets gagal: {}", stderr.trim()));
    }

    let raw = String::from_utf8_lossy(&output.stdout).to_string();
    let (body, status_code) = split_curl_status(&raw);
    if status_code >= 400 {
        return Err(format!(
            "Google Apps Script error HTTP {}: {}",
            status_code,
            body.trim()
        ));
    }
    if body.contains("<html") || body.contains("ServiceLogin") {
        return Err(
            "Apps Script mengembalikan HTML login. Pastikan akses Web App diset ke 'Anyone' dan deploy versi terbaru."
                .to_string(),
        );
    }

    Ok(SheetsSyncResult {
        ok: true,
        sheet_name: payload.sheet_name.clone(),
        rows_sent: payload.entries.len(),
        response_body: body.trim().to_string(),
    })
}

fn split_curl_status(raw: &str) -> (&str, u16) {
    if let Some((body, tail)) = raw.rsplit_once("\nHTTP_STATUS:") {
        let code = tail.trim().parse::<u16>().unwrap_or(0);
        (body, code)
    } else {
        (raw, 200)
    }
}
