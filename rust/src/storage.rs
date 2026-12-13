use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::models::{CustomTemplates, DailyReportBundle, ReportLifecycleStatus, UserSettings};
use crate::templates::parse_iso_date;

/// File-backed JSON persistence store for drafts, custom templates, and settings.
#[derive(Debug, Clone)]
pub struct LocalStore {
    root_dir: PathBuf,
}

impl LocalStore {
    pub fn new(root_dir: impl AsRef<Path>) -> Result<Self, String> {
        let root = root_dir.as_ref().to_path_buf();
        fs::create_dir_all(root.join("drafts"))
            .map_err(|e| format!("Gagal membuat direktori penyimpanan: {}", e))?;
        Ok(Self { root_dir: root })
    }

    fn now_ms() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }

    fn sanitize_id(id: &str) -> Result<String, String> {
        let trimmed = id.trim();
        if trimmed.is_empty() {
            return Err("ID draft tidak boleh kosong.".to_string());
        }
        if !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(format!(
                "ID draft '{}' mengandung karakter tidak valid (hanya huruf, angka, '-', '_').",
                trimmed
            ));
        }
        Ok(trimmed.to_string())
    }

    fn draft_path(&self, id: &str) -> Result<PathBuf, String> {
        let safe = Self::sanitize_id(id)?;
        Ok(self.root_dir.join("drafts").join(format!("{}.json", safe)))
    }

    fn templates_path(&self) -> PathBuf {
        self.root_dir.join("templates.json")
    }

    fn settings_path(&self) -> PathBuf {
        self.root_dir.join("settings.json")
    }

    /// Saves or updates a daily report draft. Archived drafts are locked against edits.
    pub fn save_draft(&self, bundle: &DailyReportBundle) -> Result<DailyReportBundle, String> {
        let path = self.draft_path(&bundle.meta.id)?;
        if path.exists() {
            if let Ok(existing) = self.load_draft(&bundle.meta.id) {
                if existing.meta.status == ReportLifecycleStatus::Archived {
                    return Err(format!(
                        "Draft '{}' sudah berstatus archived dan terkunci dari perubahan.",
                        bundle.meta.id
                    ));
                }
            }
        }

        let mut normalized = bundle.clone();
        normalized.meta.entry_count = normalized.entries.len();
        if normalized.meta.updated_at_ms == 0 {
            normalized.meta.updated_at_ms = Self::now_ms();
        }

        let json = serde_json::to_string_pretty(&normalized)
            .map_err(|e| format!("Gagal serialisasi draft JSON: {}", e))?;
        fs::write(&path, json).map_err(|e| format!("Gagal menulis file draft: {}", e))?;
        Ok(normalized)
    }

    pub fn load_draft(&self, id: &str) -> Result<DailyReportBundle, String> {
        let path = self.draft_path(id)?;
        let content = fs::read_to_string(&path)
            .map_err(|e| format!("Draft '{}' tidak ditemukan: {}", id, e))?;
        serde_json::from_str(&content)
            .map_err(|e| format!("File draft '{}' korup/tidak valid: {}", id, e))
    }

    /// Lists all drafts sorted newest date first, then updated_at_ms descending.
    pub fn list_drafts(&self) -> Result<Vec<DailyReportBundle>, String> {
        let dir = self.root_dir.join("drafts");
        let entries =
            fs::read_dir(&dir).map_err(|e| format!("Gagal membaca folder drafts: {}", e))?;
        let mut results = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) == Some("json") {
                if let Ok(content) = fs::read_to_string(&path) {
                    if let Ok(bundle) = serde_json::from_str::<DailyReportBundle>(&content) {
                        results.push(bundle);
                    }
                }
            }
        }
        results.sort_by(|a, b| {
            b.meta
                .date_str
                .cmp(&a.meta.date_str)
                .then_with(|| b.meta.updated_at_ms.cmp(&a.meta.updated_at_ms))
        });
        Ok(results)
    }

    /// Edits the operational date of an existing non-archived draft in-place.
    pub fn update_draft_date(
        &self,
        id: &str,
        new_date_str: &str,
    ) -> Result<DailyReportBundle, String> {
        if parse_iso_date(new_date_str).is_none() {
            return Err(format!(
                "Format tanggal '{}' tidak valid. Gunakan YYYY-MM-DD.",
                new_date_str
            ));
        }
        let mut draft = self.load_draft(id)?;
        if draft.meta.status == ReportLifecycleStatus::Archived {
            return Err(format!(
                "Draft '{}' sudah berstatus archived dan tanggalnya tidak dapat diubah.",
                id
            ));
        }
        draft.meta.date_str = new_date_str.trim().to_string();
        draft.meta.updated_at_ms = Self::now_ms();
        self.save_draft(&draft)
    }

    /// Locks a draft as archived (read-only).
    pub fn archive_draft(&self, id: &str) -> Result<DailyReportBundle, String> {
        let mut draft = self.load_draft(id)?;
        if draft.meta.status == ReportLifecycleStatus::Archived {
            return Ok(draft);
        }
        draft.meta.status = ReportLifecycleStatus::Archived;
        draft.meta.updated_at_ms = Self::now_ms();
        let path = self.draft_path(&draft.meta.id)?;
        let json = serde_json::to_string_pretty(&draft)
            .map_err(|e| format!("Gagal serialisasi arsip JSON: {}", e))?;
        fs::write(&path, json).map_err(|e| format!("Gagal menyimpan arsip: {}", e))?;
        Ok(draft)
    }

    /// Deletes a non-archived draft. Refuses deletion if status is Archived.
    pub fn delete_draft(&self, id: &str) -> Result<(), String> {
        let draft = self.load_draft(id)?;
        if draft.meta.status == ReportLifecycleStatus::Archived {
            return Err(format!(
                "Draft '{}' berstatus archived dan tidak dapat dihapus.",
                id
            ));
        }
        let path = self.draft_path(id)?;
        fs::remove_file(&path).map_err(|e| format!("Gagal menghapus draft '{}': {}", id, e))
    }

    pub fn save_templates(&self, templates: &CustomTemplates) -> Result<(), String> {
        let json = serde_json::to_string_pretty(templates)
            .map_err(|e| format!("Gagal serialisasi template: {}", e))?;
        fs::write(self.templates_path(), json)
            .map_err(|e| format!("Gagal menyimpan template: {}", e))
    }

    pub fn load_templates(&self) -> CustomTemplates {
        fs::read_to_string(self.templates_path())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save_settings(&self, settings: &UserSettings) -> Result<(), String> {
        let json = serde_json::to_string_pretty(settings)
            .map_err(|e| format!("Gagal serialisasi pengaturan: {}", e))?;
        fs::write(self.settings_path(), json)
            .map_err(|e| format!("Gagal menyimpan pengaturan: {}", e))
    }

    pub fn load_settings(&self) -> UserSettings {
        fs::read_to_string(self.settings_path())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }
}
