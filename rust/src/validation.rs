use std::collections::HashMap;

use crate::models::{
    AircraftEntry, Airline, EntryValidationIssue, IssueSeverity, ValidationSummary,
};

/// Normalizes an aircraft registration string (e.g. "pkglr" -> "PK-GLR", "pk gqn" -> "PK-GQN").
pub fn normalize_ac_reg(value: &str) -> String {
    let mut cleaned = String::new();
    for ch in value.trim().to_ascii_uppercase().chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' {
            cleaned.push(ch);
        } else if ch.is_whitespace() {
            cleaned.push('-');
        }
    }

    let mut collapsed = String::new();
    let mut prev_dash = false;
    for ch in cleaned.chars() {
        if ch == '-' {
            if !prev_dash {
                collapsed.push('-');
                prev_dash = true;
            }
        } else {
            collapsed.push(ch);
            prev_dash = false;
        }
    }

    if collapsed.starts_with("PK") && collapsed.len() > 2 && !collapsed.starts_with("PK-") {
        format!("PK-{}", &collapsed[2..])
    } else {
        collapsed
    }
}

/// Normalizes flight numbers for comparison (e.g. " qg  998 " -> "QG 998").
pub fn normalize_flight(value: &str) -> String {
    value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_uppercase()
}

/// Compact flight key without spaces for duplicate comparison ("QG 998" == "QG998").
fn compact_flight_key(value: &str) -> String {
    value
        .trim()
        .to_ascii_uppercase()
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect()
}

/// Normalizes parking stand values (e.g. "  stand  2 " -> "STAND 2").
pub fn normalize_stand(value: &str) -> String {
    value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_uppercase()
}

/// Validates 24-hour HH:MM time strings (00:00 through 23:59).
pub fn is_valid_time_hhmm(value: &str) -> bool {
    let bytes = value.trim().as_bytes();
    if bytes.len() != 5 || bytes[2] != b':' {
        return false;
    }
    if !bytes[0].is_ascii_digit()
        || !bytes[1].is_ascii_digit()
        || !bytes[3].is_ascii_digit()
        || !bytes[4].is_ascii_digit()
    {
        return false;
    }
    let hours = (bytes[0] - b'0') * 10 + (bytes[1] - b'0');
    let mins = (bytes[3] - b'0') * 10 + (bytes[4] - b'0');
    hours <= 23 && mins <= 59
}

/// Validates standard registration hint format: ^[A-Z]{1,2}-[A-Z0-9]{2,5}$
pub fn is_standard_ac_reg(value: &str) -> bool {
    let trimmed = value.trim();
    let Some((prefix, suffix)) = trimmed.split_once('-') else {
        return false;
    };
    if suffix.contains('-') {
        return false;
    }
    let prefix_ok =
        (1..=2).contains(&prefix.len()) && prefix.chars().all(|c| c.is_ascii_uppercase());
    let suffix_ok = (2..=5).contains(&suffix.len())
        && suffix
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit());
    prefix_ok && suffix_ok
}

/// Calculates cleaning duration between start and finish HH:MM times, supporting overnight rollover.
pub fn format_cleaning_duration(start_time: &str, finish_time: &str) -> Option<String> {
    if !is_valid_time_hhmm(start_time) || !is_valid_time_hhmm(finish_time) {
        return None;
    }
    let parse_mins = |t: &str| -> i32 {
        let s = t.trim();
        let h: i32 = s[0..2].parse().ok().unwrap_or(0);
        let m: i32 = s[3..5].parse().ok().unwrap_or(0);
        h * 60 + m
    };
    let start_mins = parse_mins(start_time);
    let mut finish_mins = parse_mins(finish_time);
    if finish_mins < start_mins {
        finish_mins += 24 * 60;
    }
    let diff = finish_mins - start_mins;
    let hours = diff / 60;
    let mins = diff % 60;
    if hours > 0 && mins > 0 {
        Some(format!("{}j {}m", hours, mins))
    } else if hours > 0 {
        Some(format!("{}j", hours))
    } else {
        Some(format!("{}m", mins))
    }
}

/// Checks if a single aircraft entry has all mandatory fields for a Start Report.
pub fn is_ready_for_start(entry: &AircraftEntry) -> bool {
    !entry.ac_reg.trim().is_empty()
        && !entry.flight.trim().is_empty()
        && !entry.parking_stand.trim().is_empty()
        && !entry.job.trim().is_empty()
        && is_valid_time_hhmm(&entry.start_time)
}

/// Checks if a single aircraft entry has all mandatory fields for a Finish Report.
pub fn is_ready_for_finish(entry: &AircraftEntry) -> bool {
    is_ready_for_start(entry) && is_valid_time_hhmm(&entry.finish_time)
}

/// Runs full operational validation across all aircraft entries in a shift.
pub fn validate_entries(entries: &[AircraftEntry]) -> ValidationSummary {
    let mut issues: Vec<EntryValidationIssue> = Vec::new();
    let mut reg_flight_counts: HashMap<String, usize> = HashMap::new();
    let mut reg_counts: HashMap<String, usize> = HashMap::new();
    let mut missing_fields_count = 0;

    for entry in entries {
        let norm_reg = normalize_ac_reg(&entry.ac_reg);
        let flight_key = compact_flight_key(&entry.flight);

        if !norm_reg.is_empty() {
            *reg_counts.entry(norm_reg.clone()).or_insert(0) += 1;
        }
        if !norm_reg.is_empty() && !flight_key.is_empty() {
            let key = format!("{}|{}", norm_reg, flight_key);
            *reg_flight_counts.entry(key).or_insert(0) += 1;
        }
    }

    let mut ready_for_start_count = 0;
    let mut ready_for_finish_count = 0;

    for (idx, entry) in entries.iter().enumerate() {
        let row_number = idx + 1;
        let norm_reg = normalize_ac_reg(&entry.ac_reg);
        let flight_key = compact_flight_key(&entry.flight);
        let ac_reg_label = if norm_reg.is_empty() {
            format!("Baris #{}", row_number)
        } else {
            norm_reg.clone()
        };

        if norm_reg.is_empty() {
            missing_fields_count += 1;
            issues.push(EntryValidationIssue {
                entry_id: entry.id.clone(),
                row_number,
                ac_reg_label: ac_reg_label.clone(),
                field: "acReg".to_string(),
                field_label: "A/C Reg".to_string(),
                severity: IssueSeverity::Error,
                message: "A/C Reg wajib diisi.".to_string(),
            });
        } else if !is_standard_ac_reg(&norm_reg) {
            issues.push(EntryValidationIssue {
                entry_id: entry.id.clone(),
                row_number,
                ac_reg_label: ac_reg_label.clone(),
                field: "acReg".to_string(),
                field_label: "A/C Reg".to_string(),
                severity: IssueSeverity::Warning,
                message: "Format registrasi tidak standar (contoh: PK-GLR).".to_string(),
            });
        }

        if flight_key.is_empty() {
            missing_fields_count += 1;
            issues.push(EntryValidationIssue {
                entry_id: entry.id.clone(),
                row_number,
                ac_reg_label: ac_reg_label.clone(),
                field: "flight".to_string(),
                field_label: "Flight".to_string(),
                severity: IssueSeverity::Error,
                message: "Nomor Flight wajib diisi.".to_string(),
            });
        } else {
            match entry.airline {
                Airline::Citilink if !flight_key.starts_with("QG") => {
                    issues.push(EntryValidationIssue {
                        entry_id: entry.id.clone(),
                        row_number,
                        ac_reg_label: ac_reg_label.clone(),
                        field: "flight".to_string(),
                        field_label: "Flight".to_string(),
                        severity: IssueSeverity::Warning,
                        message: "Maskapai Citilink biasanya menggunakan kode flight QG."
                            .to_string(),
                    });
                }
                Airline::Garuda if !flight_key.starts_with("GA") => {
                    issues.push(EntryValidationIssue {
                        entry_id: entry.id.clone(),
                        row_number,
                        ac_reg_label: ac_reg_label.clone(),
                        field: "flight".to_string(),
                        field_label: "Flight".to_string(),
                        severity: IssueSeverity::Warning,
                        message: "Maskapai Garuda biasanya menggunakan kode flight GA.".to_string(),
                    });
                }
                _ => {}
            }
        }

        if entry.parking_stand.trim().is_empty() {
            missing_fields_count += 1;
            issues.push(EntryValidationIssue {
                entry_id: entry.id.clone(),
                row_number,
                ac_reg_label: ac_reg_label.clone(),
                field: "parkingStand".to_string(),
                field_label: "Parking Stand".to_string(),
                severity: IssueSeverity::Error,
                message: "Parking Stand wajib diisi.".to_string(),
            });
        }

        if entry.job.trim().is_empty() {
            missing_fields_count += 1;
            issues.push(EntryValidationIssue {
                entry_id: entry.id.clone(),
                row_number,
                ac_reg_label: ac_reg_label.clone(),
                field: "job".to_string(),
                field_label: "Job".to_string(),
                severity: IssueSeverity::Error,
                message: "Jenis Job wajib diisi.".to_string(),
            });
        }

        if entry.start_time.trim().is_empty() {
            missing_fields_count += 1;
            issues.push(EntryValidationIssue {
                entry_id: entry.id.clone(),
                row_number,
                ac_reg_label: ac_reg_label.clone(),
                field: "startTime".to_string(),
                field_label: "Start Time".to_string(),
                severity: IssueSeverity::Error,
                message: "Start Time wajib diisi untuk Start & Finish Report.".to_string(),
            });
        } else if !is_valid_time_hhmm(&entry.start_time) {
            issues.push(EntryValidationIssue {
                entry_id: entry.id.clone(),
                row_number,
                ac_reg_label: ac_reg_label.clone(),
                field: "startTime".to_string(),
                field_label: "Start Time".to_string(),
                severity: IssueSeverity::Error,
                message: "Format Start Time harus HH:MM (00:00–23:59).".to_string(),
            });
        }

        if !entry.finish_time.trim().is_empty() && !is_valid_time_hhmm(&entry.finish_time) {
            issues.push(EntryValidationIssue {
                entry_id: entry.id.clone(),
                row_number,
                ac_reg_label: ac_reg_label.clone(),
                field: "finishTime".to_string(),
                field_label: "Finish Time".to_string(),
                severity: IssueSeverity::Error,
                message: "Format Finish Time harus HH:MM (00:00–23:59).".to_string(),
            });
        }

        if !norm_reg.is_empty() && !flight_key.is_empty() {
            let key = format!("{}|{}", norm_reg, flight_key);
            if reg_flight_counts.get(&key).copied().unwrap_or(0) > 1 {
                issues.push(EntryValidationIssue {
                    entry_id: entry.id.clone(),
                    row_number,
                    ac_reg_label: ac_reg_label.clone(),
                    field: "duplicate".to_string(),
                    field_label: "Duplikat".to_string(),
                    severity: IssueSeverity::Error,
                    message: "Duplikat A/C Reg & Flight terdeteksi dalam hari yang sama."
                        .to_string(),
                });
            } else if reg_counts.get(&norm_reg).copied().unwrap_or(0) > 1 {
                issues.push(EntryValidationIssue {
                    entry_id: entry.id.clone(),
                    row_number,
                    ac_reg_label: ac_reg_label.clone(),
                    field: "duplicate".to_string(),
                    field_label: "Duplikat A/C Reg".to_string(),
                    severity: IssueSeverity::Warning,
                    message: "A/C Reg yang sama muncul lebih dari sekali hari ini (pastikan memang rotasi flight berbeda)."
                        .to_string(),
                });
            }
        }

        if is_ready_for_start(entry) {
            ready_for_start_count += 1;
        }
        if is_ready_for_finish(entry) {
            ready_for_finish_count += 1;
        }
    }

    let error_count = issues
        .iter()
        .filter(|i| i.severity == IssueSeverity::Error)
        .count();
    let warning_count = issues
        .iter()
        .filter(|i| i.severity == IssueSeverity::Warning)
        .count();
    let is_ready_for_start = !entries.is_empty()
        && error_count == 0
        && ready_for_start_count == entries.len();
    let is_ready_for_finish =
        is_ready_for_start && ready_for_finish_count == entries.len();

    ValidationSummary {
        issues,
        error_count,
        warning_count,
        missing_fields_count,
        is_ready_for_start,
        is_ready_for_finish,
        ready_for_start_count,
        ready_for_finish_count,
    }
}
