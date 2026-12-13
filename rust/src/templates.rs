use std::collections::HashMap;

use crate::models::{
    AircraftEntry, CustomTemplates, DailyReportMeta, DEFAULT_COMPANY_NAME, DEFAULT_STATION_CODE,
    DEFAULT_TEAM_HEADER, MONTHLY_SHEET_MODE,
};

const INDONESIAN_DAYS: [&str; 7] = [
    "Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu",
];

const INDONESIAN_MONTHS: [&str; 12] = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
];

const PRIORITY_JOBS: [&str; 2] = ["Daily Interior Cleaning", "Interior Cleaning"];

/// Parses and validates an ISO date string "YYYY-MM-DD" into (year, month, day).
pub fn parse_iso_date(date_iso: &str) -> Option<(i32, u32, u32)> {
    let parts: Vec<&str> = date_iso.trim().split('-').collect();
    if parts.len() != 3 {
        return None;
    }
    let year: i32 = parts[0].parse().ok()?;
    let month: u32 = parts[1].parse().ok()?;
    let day: u32 = parts[2].parse().ok()?;
    if !(1..=12).contains(&month) || !(1900..=9999).contains(&year) {
        return None;
    }
    let max_day = days_in_month(year, month);
    if day < 1 || day > max_day {
        return None;
    }
    Some((year, month, day))
}

fn is_leap_year(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)
}

fn days_in_month(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap_year(year) {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

/// Sakamoto's algorithm returning 0 = Sunday .. 6 = Saturday.
fn day_of_week(year: i32, month: u32, day: u32) -> usize {
    const OFFSETS: [i32; 12] = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
    let y = if month < 3 { year - 1 } else { year };
    let dow = (y + y / 4 - y / 100 + y / 400 + OFFSETS[(month - 1) as usize] + day as i32) % 7;
    dow.rem_euclid(7) as usize
}

/// Formats "2026-12-01" -> "Selasa, 1 Desember 2026".
pub fn format_indonesian_date(date_iso: &str) -> String {
    let Some((year, month, day)) = parse_iso_date(date_iso) else {
        return date_iso.trim().to_string();
    };
    let day_name = INDONESIAN_DAYS[day_of_week(year, month, day)];
    let month_name = INDONESIAN_MONTHS[(month - 1) as usize];
    format!("{}, {} {} {}", day_name, day, month_name, year)
}

/// Formats "2026-12-01" -> "Desember 2026" for monthly Google Sheets tabs.
pub fn get_monthly_sheet_name(date_iso: &str) -> String {
    let Some((year, month, _day)) = parse_iso_date(date_iso) else {
        return "Daily_Log".to_string();
    };
    let month_name = INDONESIAN_MONTHS[(month - 1) as usize];
    format!("{} {}", month_name, year)
}

/// Resolves target Google Sheets tab name (monthly auto tab vs custom static tab name).
pub fn resolve_target_sheet_name(date_iso: &str, configured_sheet_name: Option<&str>) -> String {
    match configured_sheet_name.map(str::trim) {
        None | Some("") | Some(MONTHLY_SHEET_MODE) | Some("Log Harian Cleaning") => {
            get_monthly_sheet_name(date_iso)
        }
        Some(custom) => custom.to_string(),
    }
}

/// Safely interpolates `{{key}}` placeholders without panicking on missing values.
pub fn interpolate(template: &str, vars: &HashMap<&str, String>) -> String {
    let mut output = String::with_capacity(template.len() + 64);
    let mut rest = template;

    while let Some(start) = rest.find("{{") {
        output.push_str(&rest[..start]);
        let after_open = &rest[start + 2..];
        if let Some(end) = after_open.find("}}") {
            let key = after_open[..end].trim();
            if let Some(val) = vars.get(key) {
                output.push_str(val);
            }
            rest = &after_open[end + 2..];
        } else {
            output.push_str("{{");
            rest = after_open;
        }
    }
    output.push_str(rest);
    output
}

fn non_empty_or(value: &str, fallback: &str) -> String {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.to_string()
    }
}

/// Generates exact verbatim Start Report WhatsApp message for an aircraft entry.
pub fn format_start_report(
    entry: &AircraftEntry,
    meta: &DailyReportMeta,
    templates: &CustomTemplates,
) -> String {
    let mut vars = HashMap::new();
    vars.insert("date", format_indonesian_date(&meta.date_str));
    vars.insert("greeting", meta.greeting.as_str().to_string());
    vars.insert(
        "teamHeader",
        non_empty_or(&meta.team_header, DEFAULT_TEAM_HEADER),
    );
    vars.insert("airline", entry.airline.as_str().to_string());
    vars.insert("acReg", non_empty_or(&entry.ac_reg, "-"));
    vars.insert("flight", non_empty_or(&entry.flight, "-"));
    vars.insert("parkingStand", non_empty_or(&entry.parking_stand, "-"));
    vars.insert("job", non_empty_or(&entry.job, entry.airline.defaults().job));
    vars.insert(
        "vacuum",
        non_empty_or(&entry.vacuum, entry.airline.defaults().vacuum),
    );
    vars.insert("startTime", non_empty_or(&entry.start_time, "--:--"));
    vars.insert(
        "companyName",
        non_empty_or(&meta.company_name, DEFAULT_COMPANY_NAME),
    );
    vars.insert(
        "stationCode",
        non_empty_or(&meta.station_code, DEFAULT_STATION_CODE),
    );
    interpolate(&templates.start_template, &vars)
}

/// Generates exact verbatim Finish Report WhatsApp message for an aircraft entry.
pub fn format_finish_report(
    entry: &AircraftEntry,
    meta: &DailyReportMeta,
    templates: &CustomTemplates,
) -> String {
    let mut vars = HashMap::new();
    vars.insert("date", format_indonesian_date(&meta.date_str));
    vars.insert("greeting", meta.greeting.as_str().to_string());
    vars.insert(
        "teamHeader",
        non_empty_or(&meta.team_header, DEFAULT_TEAM_HEADER),
    );
    vars.insert("airline", entry.airline.as_str().to_string());
    vars.insert("acReg", non_empty_or(&entry.ac_reg, "-"));
    vars.insert("flight", non_empty_or(&entry.flight, "-"));
    vars.insert("parkingStand", non_empty_or(&entry.parking_stand, "-"));
    vars.insert("job", non_empty_or(&entry.job, entry.airline.defaults().job));
    vars.insert(
        "vacuum",
        non_empty_or(&entry.vacuum, entry.airline.defaults().vacuum),
    );
    vars.insert("startTime", non_empty_or(&entry.start_time, "--:--"));
    vars.insert("finishTime", non_empty_or(&entry.finish_time, "--:--"));
    vars.insert("status", entry.status.as_str().to_string());
    vars.insert(
        "companyName",
        non_empty_or(&meta.company_name, DEFAULT_COMPANY_NAME),
    );
    vars.insert(
        "stationCode",
        non_empty_or(&meta.station_code, DEFAULT_STATION_CODE),
    );
    interpolate(&templates.finish_template, &vars)
}

/// Generates exact verbatim grouped Cleaning Report recap message.
pub fn format_cleaning_report(
    entries: &[AircraftEntry],
    meta: &DailyReportMeta,
    templates: &CustomTemplates,
) -> String {
    let date_label = format_indonesian_date(&meta.date_str);
    let mut header_vars = HashMap::new();
    header_vars.insert("date", date_label.clone());
    header_vars.insert(
        "companyName",
        non_empty_or(&meta.company_name, DEFAULT_COMPANY_NAME),
    );
    header_vars.insert(
        "stationCode",
        non_empty_or(&meta.station_code, DEFAULT_STATION_CODE),
    );
    let header = interpolate(&templates.cleaning_header_template, &header_vars);

    let mut grouped: HashMap<String, Vec<&AircraftEntry>> = HashMap::new();
    let mut discovered_order: Vec<String> = Vec::new();

    for entry in entries {
        let job_name = non_empty_or(&entry.job, entry.airline.defaults().job);
        if !grouped.contains_key(&job_name) {
            discovered_order.push(job_name.clone());
        }
        grouped.entry(job_name).or_default().push(entry);
    }

    let mut ordered_jobs: Vec<String> = Vec::new();
    for priority in PRIORITY_JOBS {
        if grouped.contains_key(priority) {
            ordered_jobs.push(priority.to_string());
        }
    }
    for job in discovered_order {
        if !PRIORITY_JOBS.contains(&job.as_str()) {
            ordered_jobs.push(job);
        }
    }

    let mut blocks: Vec<String> = vec![header];

    for job in ordered_jobs {
        if let Some(items) = grouped.get(&job) {
            let mut group_vars = HashMap::new();
            group_vars.insert("job", job.clone());
            group_vars.insert("date", date_label.clone());
            let group_header = interpolate(&templates.cleaning_group_template, &group_vars);

            let mut lines: Vec<String> = Vec::with_capacity(items.len() + 1);
            lines.push(group_header);

            for (idx, item) in items.iter().enumerate() {
                let mut item_vars = HashMap::new();
                item_vars.insert("index", (idx + 1).to_string());
                item_vars.insert("acReg", non_empty_or(&item.ac_reg, "-"));
                item_vars.insert("flight", non_empty_or(&item.flight, "-"));
                item_vars.insert("startTime", non_empty_or(&item.start_time, "--:--"));
                item_vars.insert("finishTime", non_empty_or(&item.finish_time, "--:--"));
                item_vars.insert("recapStatus", item.recap_status.as_str().to_string());
                item_vars.insert("parkingStand", non_empty_or(&item.parking_stand, "-"));
                item_vars.insert(
                    "vacuum",
                    non_empty_or(&item.vacuum, item.airline.defaults().vacuum),
                );
                lines.push(interpolate(&templates.cleaning_item_template, &item_vars));
            }
            blocks.push(lines.join("\n"));
        }
    }

    let footer = interpolate(&templates.cleaning_footer_template, &header_vars);
    blocks.push(footer);
    blocks.join("\n\n")
}

/// Percent-encodes text for a `https://wa.me/?text=...` share URL (optional phone).
pub fn build_whatsapp_url(text: &str, phone: Option<&str>) -> String {
    let mut encoded = String::with_capacity(text.len() * 2);
    for byte in text.as_bytes() {
        match *byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(*byte as char);
            }
            other => {
                encoded.push_str(&format!("%{:02X}", other));
            }
        }
    }
    let digits: String = phone
        .unwrap_or("")
        .chars()
        .filter(|c| c.is_ascii_digit())
        .collect();
    if digits.is_empty() {
        format!("https://wa.me/?text={}", encoded)
    } else {
        format!("https://wa.me/{}?text={}", digits, encoded)
    }
}

fn csv_escape(value: &str) -> String {
    let escaped = value.replace('"', "\"\"");
    format!("\"{}\"", escaped)
}

/// Builds an RFC-4180 CSV export matching the GDPS PLM monthly Google Sheets schema.
pub fn build_daily_csv(entries: &[AircraftEntry], meta: &DailyReportMeta) -> String {
    let headers = [
        "Tanggal (ISO)",
        "Hari & Tanggal",
        "Tab Bulan",
        "Maskapai",
        "A/C Reg",
        "Flight",
        "Parking Stand",
        "Job",
        "Vacuum",
        "Start Time (WIB)",
        "Finish Time (WIB)",
        "Status",
        "Recap Status",
    ];
    let date_formatted = format_indonesian_date(&meta.date_str);
    let month_tab = get_monthly_sheet_name(&meta.date_str);

    let mut lines: Vec<String> = Vec::with_capacity(entries.len() + 1);
    lines.push(
        headers
            .iter()
            .map(|h| csv_escape(h))
            .collect::<Vec<_>>()
            .join(","),
    );

    for entry in entries {
        let start_wib = if entry.start_time.trim().is_empty() {
            String::new()
        } else {
            format!("{} WIB", entry.start_time.trim())
        };
        let finish_wib = if entry.finish_time.trim().is_empty() {
            String::new()
        } else {
            format!("{} WIB", entry.finish_time.trim())
        };
        let cols = [
            meta.date_str.as_str(),
            date_formatted.as_str(),
            month_tab.as_str(),
            entry.airline.as_str(),
            entry.ac_reg.as_str(),
            entry.flight.as_str(),
            entry.parking_stand.as_str(),
            entry.job.as_str(),
            entry.vacuum.as_str(),
            start_wib.as_str(),
            finish_wib.as_str(),
            entry.status.as_str(),
            entry.recap_status.as_str(),
        ];
        lines.push(
            cols.iter()
                .map(|c| csv_escape(c))
                .collect::<Vec<_>>()
                .join(","),
        );
    }

    lines.join("\n")
}
