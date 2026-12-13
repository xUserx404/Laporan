use serde::{Deserialize, Serialize};

pub const MONTHLY_SHEET_MODE: &str = "AUTO_MONTHLY";
pub const DEFAULT_TEAM_HEADER: &str = "Team TNL-7 & Team GMF CGK.";
pub const DEFAULT_COMPANY_NAME: &str = "PT. GDPS";
pub const DEFAULT_STATION_CODE: &str = "Sta. PLM";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Airline {
    Citilink,
    Garuda,
}

impl Airline {
    pub fn as_str(&self) -> &'static str {
        match self {
            Airline::Citilink => "Citilink",
            Airline::Garuda => "Garuda",
        }
    }

    pub fn from_str_lossy(input: &str) -> Self {
        match input.trim().to_ascii_lowercase().as_str() {
            "garuda" | "garuda indonesia" | "ga" => Airline::Garuda,
            _ => Airline::Citilink,
        }
    }

    pub fn defaults(&self) -> AirlineDefaults {
        match self {
            Airline::Citilink => AirlineDefaults {
                flight_prefix: "QG ",
                job: "Daily Interior Cleaning",
                vacuum: "Dry Vacuuming",
                sample_reg: "PK-GLR",
            },
            Airline::Garuda => AirlineDefaults {
                flight_prefix: "GA ",
                job: "Interior Cleaning",
                vacuum: "Dry Vacuuming",
                sample_reg: "PK-GUH",
            },
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AirlineDefaults {
    pub flight_prefix: &'static str,
    pub job: &'static str,
    pub vacuum: &'static str,
    pub sample_reg: &'static str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Greeting {
    #[serde(rename = "Selamat Pagi")]
    SelamatPagi,
    #[serde(rename = "Selamat Siang")]
    SelamatSiang,
    #[serde(rename = "Selamat Sore")]
    SelamatSore,
    #[serde(rename = "Selamat Malam")]
    SelamatMalam,
}

impl Greeting {
    pub fn as_str(&self) -> &'static str {
        match self {
            Greeting::SelamatPagi => "Selamat Pagi",
            Greeting::SelamatSiang => "Selamat Siang",
            Greeting::SelamatSore => "Selamat Sore",
            Greeting::SelamatMalam => "Selamat Malam",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TaskStatus {
    #[serde(rename = "COMPLETED")]
    Completed,
    #[serde(rename = "IN PROGRESS")]
    InProgress,
    #[serde(rename = "PENDING")]
    Pending,
}

impl TaskStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            TaskStatus::Completed => "COMPLETED",
            TaskStatus::InProgress => "IN PROGRESS",
            TaskStatus::Pending => "PENDING",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RecapStatus {
    #[serde(rename = "Closed")]
    Closed,
    #[serde(rename = "Open")]
    Open,
}

impl RecapStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            RecapStatus::Closed => "Closed",
            RecapStatus::Open => "Open",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReportLifecycleStatus {
    Draft,
    Ready,
    Archived,
}

impl ReportLifecycleStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            ReportLifecycleStatus::Draft => "draft",
            ReportLifecycleStatus::Ready => "ready",
            ReportLifecycleStatus::Archived => "archived",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AircraftEntry {
    pub id: String,
    #[serde(default)]
    pub sort_order: usize,
    pub airline: Airline,
    pub ac_reg: String,
    pub flight: String,
    pub parking_stand: String,
    pub job: String,
    pub vacuum: String,
    pub start_time: String,
    pub finish_time: String,
    pub status: TaskStatus,
    pub recap_status: RecapStatus,
}

impl AircraftEntry {
    pub fn new_for_airline(id: impl Into<String>, sort_order: usize, airline: Airline) -> Self {
        let defs = airline.defaults();
        Self {
            id: id.into(),
            sort_order,
            airline,
            ac_reg: String::new(),
            flight: defs.flight_prefix.to_string(),
            parking_stand: String::new(),
            job: defs.job.to_string(),
            vacuum: defs.vacuum.to_string(),
            start_time: String::new(),
            finish_time: String::new(),
            status: TaskStatus::Completed,
            recap_status: RecapStatus::Closed,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyReportMeta {
    pub id: String,
    pub date_str: String, // YYYY-MM-DD
    pub greeting: Greeting,
    pub team_header: String,
    pub company_name: String,
    pub station_code: String,
    pub status: ReportLifecycleStatus,
    #[serde(default)]
    pub sheets_synced_at: String,
    #[serde(default)]
    pub entry_count: usize,
    #[serde(default)]
    pub updated_at_ms: u64,
}

impl Default for DailyReportMeta {
    fn default() -> Self {
        Self {
            id: "draft-2026-12-01".to_string(),
            date_str: "2026-12-01".to_string(),
            greeting: Greeting::SelamatMalam,
            team_header: DEFAULT_TEAM_HEADER.to_string(),
            company_name: DEFAULT_COMPANY_NAME.to_string(),
            station_code: DEFAULT_STATION_CODE.to_string(),
            status: ReportLifecycleStatus::Draft,
            sheets_synced_at: String::new(),
            entry_count: 0,
            updated_at_ms: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyReportBundle {
    pub meta: DailyReportMeta,
    pub entries: Vec<AircraftEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomTemplates {
    pub start_template: String,
    pub finish_template: String,
    pub cleaning_header_template: String,
    pub cleaning_group_template: String,
    pub cleaning_item_template: String,
    pub cleaning_footer_template: String,
}

impl Default for CustomTemplates {
    fn default() -> Self {
        Self {
            start_template: [
                "*{{date}}*",
                "*START REPORT – AIRCRAFT CLEANING*",
                "",
                "{{greeting}} {{teamHeader}}",
                "",
                "Izin menginformasikan bahwa pekerjaan Aircraft Cleaning akan dimulai dengan detail sebagai berikut:",
                "",
                "*A/C Reg*       : {{acReg}}",
                "*Flight*            : {{flight}}",
                "*Parking Stand* : {{parkingStand}}",
                "*Job*                : {{job}}",
                "*Vacuum*         : {{vacuum}}",
                "*Start Time*    : {{startTime}} WIB",
                "",
                "Demikian informasi dimulainya pekerjaan kami sampaikan.",
                "Terima kasih.",
                "",
                "*{{companyName}}*",
                "*{{stationCode}}*",
            ]
            .join("\n"),
            finish_template: [
                "*{{date}}*",
                "*FINISH REPORT – AIRCRAFT CLEANING*",
                "",
                "{{greeting}} {{teamHeader}}",
                "",
                "Izin menginformasikan bahwa pekerjaan Aircraft Cleaning telah selesai dilaksanakan dengan detail sebagai berikut:",
                "",
                "*A/C Reg*       : {{acReg}}",
                "*Flight*            : {{flight}}",
                "*Parking Stand* : {{parkingStand}}",
                "*Job*                : {{job}}",
                "*Vacuum*         : {{vacuum}}",
                "*Start Time*    : {{startTime}} WIB",
                "*Finish Time*   : {{finishTime}} WIB",
                "*Status*            : {{status}}",
                "",
                "Dokumentasi pelaksanaan dan hasil pekerjaan akan disampaikan pada akhir shift.",
                "",
                "Demikian informasi penyelesaian pekerjaan kami sampaikan.",
                "Terima kasih.",
                "",
                "*{{companyName}}*",
                "*{{stationCode}}*",
            ]
            .join("\n"),
            cleaning_header_template: "*_CLEANING REPORT_* \n_*{{date}}*_".to_string(),
            cleaning_group_template: "*{{job}}*\n===================".to_string(),
            cleaning_item_template:
                "{{index}}.{{acReg}} x{{flight}}\nStart/Finish({{startTime}}/{{finishTime}}) {{recapStatus}} "
                    .to_string(),
            cleaning_footer_template: "Terima kasih\nSta, GDPS PLM".to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserSettings {
    pub spreadsheet_id: String,
    pub spreadsheet_title: String,
    pub sheet_name: String,
    pub apps_script_url: String,
    pub auto_save_enabled: bool,
    pub auto_sync_sheets: bool,
    pub whatsapp_phone: String,
    pub default_greeting: Greeting,
}

impl Default for UserSettings {
    fn default() -> Self {
        Self {
            spreadsheet_id: String::new(),
            spreadsheet_title: String::new(),
            sheet_name: MONTHLY_SHEET_MODE.to_string(),
            apps_script_url: String::new(),
            auto_save_enabled: true,
            auto_sync_sheets: false,
            whatsapp_phone: String::new(),
            default_greeting: Greeting::SelamatMalam,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum IssueSeverity {
    Error,
    Warning,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryValidationIssue {
    pub entry_id: String,
    pub row_number: usize,
    pub ac_reg_label: String,
    pub field: String,
    pub field_label: String,
    pub severity: IssueSeverity,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidationSummary {
    pub issues: Vec<EntryValidationIssue>,
    pub error_count: usize,
    pub warning_count: usize,
    pub missing_fields_count: usize,
    pub is_ready_for_start: bool,
    pub is_ready_for_finish: bool,
    pub ready_for_start_count: usize,
    pub ready_for_finish_count: usize,
}

/// Returns the standard 3-aircraft GDPS PLM sample shift used for demos & tests.
pub fn sample_shift_bundle() -> DailyReportBundle {
    let entries = vec![
        AircraftEntry {
            id: "ac-1".to_string(),
            sort_order: 0,
            airline: Airline::Citilink,
            ac_reg: "PK-GLR".to_string(),
            flight: "QG 998".to_string(),
            parking_stand: "2".to_string(),
            job: "Daily Interior Cleaning".to_string(),
            vacuum: "Dry Vacuuming".to_string(),
            start_time: "22:30".to_string(),
            finish_time: "23:45".to_string(),
            status: TaskStatus::Completed,
            recap_status: RecapStatus::Closed,
        },
        AircraftEntry {
            id: "ac-2".to_string(),
            sort_order: 1,
            airline: Airline::Citilink,
            ac_reg: "PK-GQN".to_string(),
            flight: "QG 990".to_string(),
            parking_stand: "3".to_string(),
            job: "Daily Interior Cleaning".to_string(),
            vacuum: "Dry Vacuuming".to_string(),
            start_time: "23:55".to_string(),
            finish_time: "01:15".to_string(),
            status: TaskStatus::Completed,
            recap_status: RecapStatus::Closed,
        },
        AircraftEntry {
            id: "ac-3".to_string(),
            sort_order: 2,
            airline: Airline::Garuda,
            ac_reg: "PK-GUH".to_string(),
            flight: "GA 118".to_string(),
            parking_stand: "5".to_string(),
            job: "Interior Cleaning".to_string(),
            vacuum: "Dry Vacuuming".to_string(),
            start_time: "21:40".to_string(),
            finish_time: "22:25".to_string(),
            status: TaskStatus::Completed,
            recap_status: RecapStatus::Closed,
        },
    ];

    let meta = DailyReportMeta {
        id: "draft-2026-12-01".to_string(),
        date_str: "2026-12-01".to_string(),
        greeting: Greeting::SelamatMalam,
        team_header: DEFAULT_TEAM_HEADER.to_string(),
        company_name: DEFAULT_COMPANY_NAME.to_string(),
        station_code: DEFAULT_STATION_CODE.to_string(),
        status: ReportLifecycleStatus::Draft,
        sheets_synced_at: String::new(),
        entry_count: entries.len(),
        updated_at_ms: 1_796_169_000_000,
    };

    DailyReportBundle { meta, entries }
}
