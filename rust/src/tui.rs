use std::collections::HashSet;
use std::io;
use std::time::Duration;

use crossterm::event::{
    self, DisableMouseCapture, EnableMouseCapture, Event, KeyCode, KeyEvent, KeyEventKind,
    KeyModifiers, MouseEventKind,
};
use crossterm::execute;
use crossterm::terminal::{
    disable_raw_mode, enable_raw_mode, EnterAlternateScreen, LeaveAlternateScreen,
};
use ratatui::backend::CrosstermBackend;
use ratatui::layout::{Constraint, Direction, Layout, Rect};
use ratatui::style::{Color, Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, Borders, Paragraph, Wrap};
use ratatui::{Frame, Terminal};

use crate::models::{
    sample_shift_bundle, AircraftEntry, Airline, CustomTemplates, DailyReportBundle,
    IssueSeverity, RecapStatus, ReportLifecycleStatus, TaskStatus, UserSettings,
};
use crate::sheets::{append_daily_log_via_apps_script, build_sheets_payload};
use crate::storage::LocalStore;
use crate::templates::{
    build_daily_csv, format_cleaning_report, format_finish_report, format_indonesian_date,
    format_start_report, get_monthly_sheet_name,
};
use crate::validation::{
    format_cleaning_duration, normalize_ac_reg, normalize_flight, normalize_stand,
    validate_entries,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PreviewTab {
    Start,
    Finish,
    Cleaning,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ActiveScreen {
    Workspace,
    History,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EditField {
    Airline,
    AcReg,
    Flight,
    ParkingStand,
    StartTime,
    FinishTime,
    Job,
    Vacuum,
    Status,
    RecapStatus,
}

impl EditField {
    pub const ALL: [EditField; 10] = [
        EditField::Airline,
        EditField::AcReg,
        EditField::Flight,
        EditField::ParkingStand,
        EditField::StartTime,
        EditField::FinishTime,
        EditField::Job,
        EditField::Vacuum,
        EditField::Status,
        EditField::RecapStatus,
    ];

    pub fn label(&self) -> &'static str {
        match self {
            EditField::Airline => "Airline      (Space/←→ ubah)",
            EditField::AcReg => "A/C Reg      *",
            EditField::Flight => "Flight       *",
            EditField::ParkingStand => "Stand        *",
            EditField::StartTime => "Start (WIB)  *",
            EditField::FinishTime => "Finish (WIB)  ",
            EditField::Job => "Job Type     *",
            EditField::Vacuum => "Vacuum       *",
            EditField::Status => "Status       (Space/←→ ubah)",
            EditField::RecapStatus => "Recap Status (Space/←→ ubah)",
        }
    }

    pub fn next(&self) -> Self {
        let idx = Self::ALL.iter().position(|f| f == self).unwrap_or(0);
        Self::ALL[(idx + 1) % Self::ALL.len()]
    }

    pub fn prev(&self) -> Self {
        let idx = Self::ALL.iter().position(|f| f == self).unwrap_or(0);
        Self::ALL[(idx + Self::ALL.len() - 1) % Self::ALL.len()]
    }
}

/// Pure-Rust interactive state engine for CardView + Expand Detail + Virtualized Scrollable List.
pub struct TuiApp {
    pub store: LocalStore,
    pub bundle: DailyReportBundle,
    pub templates: CustomTemplates,
    pub settings: UserSettings,
    pub history: Vec<DailyReportBundle>,

    pub screen: ActiveScreen,
    pub preview_tab: PreviewTab,
    pub selected_index: usize,
    pub history_selected: usize,

    pub expanded_ids: HashSet<String>,
    pub editing_id: Option<String>,
    pub active_field: EditField,

    /// Free vertical scroll offset (in rendered rows) — never locked while editing!
    pub list_scroll_y: u16,
    pub preview_scroll_y: u16,
    pub status_banner: String,
    pub should_quit: bool,
}

impl TuiApp {
    pub fn new(store: LocalStore) -> Self {
        let templates = store.load_templates();
        let settings = store.load_settings();
        let history = store.list_drafts().unwrap_or_default();
        let bundle = if let Some(first) = history.first() {
            first.clone()
        } else {
            let sample = sample_shift_bundle();
            let _ = store.save_draft(&sample);
            sample
        };
        let history = store.list_drafts().unwrap_or_else(|_| vec![bundle.clone()]);

        Self {
            store,
            bundle,
            templates,
            settings,
            history,
            screen: ActiveScreen::Workspace,
            preview_tab: PreviewTab::Start,
            selected_index: 0,
            history_selected: 0,
            expanded_ids: HashSet::new(),
            editing_id: None,
            active_field: EditField::AcReg,
            list_scroll_y: 0,
            preview_scroll_y: 0,
            status_banner: "Siap. ↑/↓/Scroll gulir kartu · Enter Expand · e Edit · a Tambah · s Simpan · q Keluar".to_string(),
            should_quit: false,
        }
    }

    pub fn is_editing(&self) -> bool {
        self.editing_id.is_some()
    }

    pub fn selected_entry(&self) -> Option<&AircraftEntry> {
        self.bundle.entries.get(self.selected_index)
    }

    pub fn scroll_list_down(&mut self, lines: u16) {
        self.list_scroll_y = self.list_scroll_y.saturating_add(lines);
    }

    pub fn scroll_list_up(&mut self, lines: u16) {
        self.list_scroll_y = self.list_scroll_y.saturating_sub(lines);
    }

    pub fn toggle_expand_selected(&mut self) {
        if let Some(entry) = self.bundle.entries.get(self.selected_index) {
            let id = entry.id.clone();
            if self.expanded_ids.contains(&id) {
                self.expanded_ids.remove(&id);
                self.status_banner = format!("Detail kartu {} ditutup.", entry.ac_reg);
            } else {
                self.expanded_ids.insert(id);
                self.status_banner = format!("Detail kartu {} dibuka.", entry.ac_reg);
            }
        }
    }

    pub fn toggle_edit_selected(&mut self) {
        if self.bundle.meta.status == ReportLifecycleStatus::Archived {
            self.status_banner = "Laporan berstatus Arsip (terkunci) — tidak dapat diedit.".to_string();
            return;
        }
        if let Some(entry) = self.bundle.entries.get(self.selected_index) {
            let id = entry.id.clone();
            if self.editing_id.as_deref() == Some(id.as_str()) {
                self.normalize_entry_by_id(&id);
                self.editing_id = None;
                self.status_banner = "Selesai mengedit kartu. Tekan s untuk simpan draf.".to_string();
            } else {
                self.expanded_ids.insert(id.clone());
                self.editing_id = Some(id);
                self.active_field = EditField::AcReg;
                self.status_banner =
                    "Mode Edit aktif — Tab/Shift+Tab pindah kolom · Mouse/PgUp/PgDn tetap bebas scroll · Esc selesai"
                        .to_string();
            }
        }
    }

    fn normalize_entry_by_id(&mut self, id: &str) {
        if let Some(e) = self.bundle.entries.iter_mut().find(|item| item.id == id) {
            e.ac_reg = normalize_ac_reg(&e.ac_reg);
            e.flight = normalize_flight(&e.flight);
            e.parking_stand = normalize_stand(&e.parking_stand);
        }
    }

    pub fn add_aircraft(&mut self, airline: Airline) {
        if self.bundle.meta.status == ReportLifecycleStatus::Archived {
            self.status_banner = "Laporan arsip terkunci.".to_string();
            return;
        }
        let next_num = self.bundle.entries.len() + 1;
        let id = format!("ac-{}", next_num);
        let mut entry = AircraftEntry::new_for_airline(id.clone(), self.bundle.entries.len(), airline);
        entry.ac_reg = "PK-".to_string();
        self.bundle.entries.push(entry);
        self.bundle.meta.entry_count = self.bundle.entries.len();
        self.selected_index = self.bundle.entries.len() - 1;
        self.expanded_ids.insert(id.clone());
        self.editing_id = Some(id);
        self.active_field = EditField::AcReg;
        self.status_banner = format!("Pesawat #{} ({}) ditambahkan & siap diedit.", next_num, airline.as_str());
    }

    pub fn duplicate_selected(&mut self) {
        if self.bundle.meta.status == ReportLifecycleStatus::Archived {
            self.status_banner = "Laporan arsip terkunci.".to_string();
            return;
        }
        if let Some(src) = self.bundle.entries.get(self.selected_index).cloned() {
            let next_num = self.bundle.entries.len() + 1;
            let mut copy = src;
            copy.id = format!("ac-dup-{}", next_num);
            copy.sort_order = self.bundle.entries.len();
            copy.ac_reg = "PK-".to_string();
            self.bundle.entries.push(copy.clone());
            self.bundle.meta.entry_count = self.bundle.entries.len();
            self.selected_index = self.bundle.entries.len() - 1;
            self.expanded_ids.insert(copy.id.clone());
            self.editing_id = Some(copy.id);
            self.active_field = EditField::AcReg;
            self.status_banner = "Kartu pesawat diduplikat. Silakan isi A/C Reg baru.".to_string();
        }
    }

    pub fn delete_selected(&mut self) {
        if self.bundle.meta.status == ReportLifecycleStatus::Archived {
            self.status_banner = "Laporan arsip terkunci.".to_string();
            return;
        }
        if self.bundle.entries.is_empty() {
            return;
        }
        let removed = self.bundle.entries.remove(self.selected_index);
        self.expanded_ids.remove(&removed.id);
        if self.editing_id.as_deref() == Some(removed.id.as_str()) {
            self.editing_id = None;
        }
        for (i, e) in self.bundle.entries.iter_mut().enumerate() {
            e.sort_order = i;
        }
        self.bundle.meta.entry_count = self.bundle.entries.len();
        if self.selected_index >= self.bundle.entries.len() && !self.bundle.entries.is_empty() {
            self.selected_index = self.bundle.entries.len() - 1;
        }
        self.status_banner = format!("Kartu {} dihapus.", removed.ac_reg);
    }

    pub fn save_current_draft(&mut self) {
        if let Some(id) = self.editing_id.clone() {
            self.normalize_entry_by_id(&id);
        }
        match self.store.save_draft(&self.bundle) {
            Ok(saved) => {
                self.bundle = saved;
                self.history = self.store.list_drafts().unwrap_or_default();
                self.status_banner = format!(
                    "Draf {} ({} pesawat) tersimpan ke penyimpanan lokal.",
                    self.bundle.meta.date_str,
                    self.bundle.entries.len()
                );
            }
            Err(err) => {
                self.status_banner = format!("Gagal simpan: {}", err);
            }
        }
    }

    pub fn export_csv_file(&mut self) {
        let filename = format!("cleaning-report-{}.csv", self.bundle.meta.date_str);
        let csv = build_daily_csv(&self.bundle.entries, &self.bundle.meta);
        match std::fs::write(&filename, csv) {
            Ok(()) => {
                self.status_banner = format!("CSV berhasil diekspor ke {}", filename);
            }
            Err(err) => {
                self.status_banner = format!("Gagal ekspor CSV: {}", err);
            }
        }
    }

    pub fn sync_to_google_sheets(&mut self) {
        let url = self.settings.apps_script_url.trim().to_string();
        if url.is_empty() {
            self.status_banner =
                "URL Web App Apps Script belum diset di settings.json (gunakan CLI: sheets sync <url> <file.json>)."
                    .to_string();
            return;
        }
        let summary = validate_entries(&self.bundle.entries);
        if summary.error_count > 0 {
            self.status_banner = format!(
                "Tidak dapat sync: masih ada {} error validasi.",
                summary.error_count
            );
            return;
        }
        let payload = build_sheets_payload(
            &self.bundle.entries,
            &self.bundle.meta,
            Some(&self.settings.sheet_name),
        );
        match append_daily_log_via_apps_script(&url, &payload) {
            Ok(res) => {
                self.status_banner = format!(
                    "Tersimpan {} baris ke Google Sheets tab '{}'.",
                    res.rows_sent, res.sheet_name
                );
            }
            Err(err) => {
                self.status_banner = format!("Sync Sheets gagal: {}", err);
            }
        }
    }

    /// Applies an editing keystroke to the active field without touching `list_scroll_y`.
    pub fn handle_edit_key(&mut self, key: KeyEvent) {
        let Some(edit_id) = self.editing_id.clone() else {
            return;
        };
        match key.code {
            KeyCode::Esc => {
                self.normalize_entry_by_id(&edit_id);
                self.editing_id = None;
                self.status_banner = "Mode Edit ditutup. Tekan s untuk menyimpan.".to_string();
                return;
            }
            KeyCode::Tab | KeyCode::Enter => {
                self.active_field = self.active_field.next();
                return;
            }
            KeyCode::BackTab => {
                self.active_field = self.active_field.prev();
                return;
            }
            KeyCode::PageDown => {
                self.scroll_list_down(6);
                return;
            }
            KeyCode::PageUp => {
                self.scroll_list_up(6);
                return;
            }
            KeyCode::Down if key.modifiers.contains(KeyModifiers::CONTROL) => {
                self.scroll_list_down(3);
                return;
            }
            KeyCode::Up if key.modifiers.contains(KeyModifiers::CONTROL) => {
                self.scroll_list_up(3);
                return;
            }
            KeyCode::Down => {
                self.active_field = self.active_field.next();
                return;
            }
            KeyCode::Up => {
                self.active_field = self.active_field.prev();
                return;
            }
            _ => {}
        }

        let Some(entry) = self.bundle.entries.iter_mut().find(|e| e.id == edit_id) else {
            return;
        };

        match self.active_field {
            EditField::Airline => {
                if matches!(key.code, KeyCode::Char(' ') | KeyCode::Left | KeyCode::Right) {
                    let next_airline = match entry.airline {
                        Airline::Citilink => Airline::Garuda,
                        Airline::Garuda => Airline::Citilink,
                    };
                    let defs = next_airline.defaults();
                    entry.airline = next_airline;
                    entry.job = defs.job.to_string();
                }
            }
            EditField::Status => {
                if matches!(key.code, KeyCode::Char(' ') | KeyCode::Left | KeyCode::Right) {
                    entry.status = match entry.status {
                        TaskStatus::Completed => TaskStatus::InProgress,
                        TaskStatus::InProgress => TaskStatus::Pending,
                        TaskStatus::Pending => TaskStatus::Completed,
                    };
                    entry.recap_status = if entry.status == TaskStatus::Completed {
                        RecapStatus::Closed
                    } else {
                        RecapStatus::Open
                    };
                }
            }
            EditField::RecapStatus => {
                if matches!(key.code, KeyCode::Char(' ') | KeyCode::Left | KeyCode::Right) {
                    entry.recap_status = match entry.recap_status {
                        RecapStatus::Closed => RecapStatus::Open,
                        RecapStatus::Open => RecapStatus::Closed,
                    };
                }
            }
            field => {
                let target = match field {
                    EditField::AcReg => &mut entry.ac_reg,
                    EditField::Flight => &mut entry.flight,
                    EditField::ParkingStand => &mut entry.parking_stand,
                    EditField::StartTime => &mut entry.start_time,
                    EditField::FinishTime => &mut entry.finish_time,
                    EditField::Job => &mut entry.job,
                    EditField::Vacuum => &mut entry.vacuum,
                    _ => return,
                };
                match key.code {
                    KeyCode::Backspace => {
                        target.pop();
                    }
                    KeyCode::Char(c) if !key.modifiers.contains(KeyModifiers::CONTROL) => {
                        if target.len() < 60 {
                            target.push(c);
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    pub fn handle_key(&mut self, key: KeyEvent) {
        if key.kind != KeyEventKind::Press {
            return;
        }
        if key.modifiers.contains(KeyModifiers::CONTROL) && key.code == KeyCode::Char('c') {
            self.should_quit = true;
            return;
        }

        if self.editing_id.is_some() {
            self.handle_edit_key(key);
            return;
        }

        if self.screen == ActiveScreen::History {
            match key.code {
                KeyCode::Esc | KeyCode::Char('h') => self.screen = ActiveScreen::Workspace,
                KeyCode::Char('q') => self.should_quit = true,
                KeyCode::Down | KeyCode::Char('j') => {
                    if self.history_selected + 1 < self.history.len() {
                        self.history_selected += 1;
                    }
                }
                KeyCode::Up | KeyCode::Char('k') => {
                    self.history_selected = self.history_selected.saturating_sub(1);
                }
                KeyCode::Enter => {
                    if let Some(chosen) = self.history.get(self.history_selected).cloned() {
                        self.bundle = chosen;
                        self.selected_index = 0;
                        self.list_scroll_y = 0;
                        self.expanded_ids.clear();
                        self.editing_id = None;
                        self.screen = ActiveScreen::Workspace;
                        self.status_banner = format!(
                            "Draf {} dibuka.",
                            format_indonesian_date(&self.bundle.meta.date_str)
                        );
                    }
                }
                _ => {}
            }
            return;
        }

        match key.code {
            KeyCode::Char('q') => self.should_quit = true,
            KeyCode::Down | KeyCode::Char('j') => {
                if self.selected_index + 1 < self.bundle.entries.len() {
                    self.selected_index += 1;
                    self.scroll_list_down(3);
                } else {
                    self.scroll_list_down(3);
                }
            }
            KeyCode::Up | KeyCode::Char('k') => {
                if self.selected_index > 0 {
                    self.selected_index -= 1;
                }
                self.scroll_list_up(3);
            }
            KeyCode::PageDown => self.scroll_list_down(8),
            KeyCode::PageUp => self.scroll_list_up(8),
            KeyCode::Home => {
                self.selected_index = 0;
                self.list_scroll_y = 0;
            }
            KeyCode::End => {
                if !self.bundle.entries.is_empty() {
                    self.selected_index = self.bundle.entries.len() - 1;
                }
                self.scroll_list_down(20);
            }
            KeyCode::Enter | KeyCode::Char(' ') => self.toggle_expand_selected(),
            KeyCode::Char('e') => self.toggle_edit_selected(),
            KeyCode::Char('a') => self.add_aircraft(Airline::Citilink),
            KeyCode::Char('A') => self.add_aircraft(Airline::Garuda),
            KeyCode::Char('d') => self.duplicate_selected(),
            KeyCode::Char('x') => self.delete_selected(),
            KeyCode::Char('s') => self.save_current_draft(),
            KeyCode::Char('c') => self.export_csv_file(),
            KeyCode::Char('g') => self.sync_to_google_sheets(),
            KeyCode::Char('h') => {
                self.history = self.store.list_drafts().unwrap_or_default();
                self.screen = ActiveScreen::History;
            }
            KeyCode::Char('1') => {
                self.preview_tab = PreviewTab::Start;
                self.preview_scroll_y = 0;
            }
            KeyCode::Char('2') => {
                self.preview_tab = PreviewTab::Finish;
                self.preview_scroll_y = 0;
            }
            KeyCode::Char('3') => {
                self.preview_tab = PreviewTab::Cleaning;
                self.preview_scroll_y = 0;
            }
            KeyCode::Char(']') => self.preview_scroll_y = self.preview_scroll_y.saturating_add(3),
            KeyCode::Char('[') => self.preview_scroll_y = self.preview_scroll_y.saturating_sub(3),
            _ => {}
        }
    }

    pub fn handle_mouse_scroll(&mut self, kind: MouseEventKind) {
        // Mouse wheel ALWAYS scrolls freely, even when a CardView is in Edit mode!
        match kind {
            MouseEventKind::ScrollDown => self.scroll_list_down(3),
            MouseEventKind::ScrollUp => self.scroll_list_up(3),
            _ => {}
        }
    }

    /// Builds virtualized card lines for the CardView RecyclerView pane.
    pub fn build_cardview_lines(&self) -> Vec<Line<'static>> {
        let validation = validate_entries(&self.bundle.entries);
        let mut lines: Vec<Line<'static>> = Vec::new();

        for (idx, entry) in self.bundle.entries.iter().enumerate() {
            let is_selected = idx == self.selected_index;
            let is_editing = self.editing_id.as_deref() == Some(entry.id.as_str());
            let is_expanded = is_editing || self.expanded_ids.contains(&entry.id);
            let dur = format_cleaning_duration(&entry.start_time, &entry.finish_time)
                .unwrap_or_else(|| "-".to_string());
            let entry_errors: Vec<_> = validation
                .issues
                .iter()
                .filter(|i| i.entry_id == entry.id && i.severity == IssueSeverity::Error)
                .collect();

            let border_color = if !entry_errors.is_empty() {
                Color::Red
            } else if is_editing {
                Color::Green
            } else if is_selected {
                Color::Cyan
            } else {
                Color::DarkGray
            };

            let chevron = if is_expanded { "▼" } else { "▶" };
            let badge = if is_editing {
                " [EDIT]"
            } else if is_selected {
                " [AKTIF]"
            } else {
                ""
            };

            lines.push(Line::from(Span::styled(
                format!(
                    "┌─ #{} {} · {} · {} {}{}",
                    idx + 1,
                    if entry.ac_reg.trim().is_empty() {
                        "(A/C Reg kosong)"
                    } else {
                        &entry.ac_reg
                    },
                    if entry.flight.trim().is_empty() {
                        "(Flight)"
                    } else {
                        &entry.flight
                    },
                    entry.airline.as_str(),
                    chevron,
                    badge
                ),
                Style::default()
                    .fg(border_color)
                    .add_modifier(Modifier::BOLD),
            )));

            lines.push(Line::from(vec![
                Span::styled("│ ", Style::default().fg(border_color)),
                Span::raw(format!(
                    "Stand {} · {}-{} WIB ({}) · {}",
                    if entry.parking_stand.trim().is_empty() {
                        "-"
                    } else {
                        &entry.parking_stand
                    },
                    if entry.start_time.is_empty() {
                        "--:--"
                    } else {
                        &entry.start_time
                    },
                    if entry.finish_time.is_empty() {
                        "--:--"
                    } else {
                        &entry.finish_time
                    },
                    dur,
                    entry.status.as_str()
                )),
            ]));

            if is_editing {
                lines.push(Line::from(Span::styled(
                    "├─ FORM EDIT KARTU (Tab/↑↓ pindah · Esc selesai · Scroll tetap bebas)",
                    Style::default().fg(Color::Green),
                )));
                for field in EditField::ALL {
                    let focused = field == self.active_field;
                    let value = match field {
                        EditField::Airline => entry.airline.as_str().to_string(),
                        EditField::AcReg => entry.ac_reg.clone(),
                        EditField::Flight => entry.flight.clone(),
                        EditField::ParkingStand => entry.parking_stand.clone(),
                        EditField::StartTime => entry.start_time.clone(),
                        EditField::FinishTime => entry.finish_time.clone(),
                        EditField::Job => entry.job.clone(),
                        EditField::Vacuum => entry.vacuum.clone(),
                        EditField::Status => entry.status.as_str().to_string(),
                        EditField::RecapStatus => entry.recap_status.as_str().to_string(),
                    };
                    let marker = if focused { "» " } else { "  " };
                    let val_style = if focused {
                        Style::default()
                            .fg(Color::Black)
                            .bg(Color::Cyan)
                            .add_modifier(Modifier::BOLD)
                    } else {
                        Style::default().fg(Color::White)
                    };
                    lines.push(Line::from(vec![
                        Span::styled("│ ", Style::default().fg(border_color)),
                        Span::styled(
                            format!("{}{}: ", marker, field.label()),
                            Style::default().fg(Color::Gray),
                        ),
                        Span::styled(format!(" {} ", value), val_style),
                    ]));
                }
            } else if is_expanded {
                lines.push(Line::from(Span::styled(
                    "├─ DETAIL LENGKAP",
                    Style::default().fg(Color::Cyan),
                )));
                lines.push(Line::from(vec![
                    Span::styled("│ ", Style::default().fg(border_color)),
                    Span::raw(format!("Job: {} | Vacuum: {}", entry.job, entry.vacuum)),
                ]));
                lines.push(Line::from(vec![
                    Span::styled("│ ", Style::default().fg(border_color)),
                    Span::raw(format!(
                        "Recap: {} | Tekan [e] Edit · [d] Duplikat · [x] Hapus",
                        entry.recap_status.as_str()
                    )),
                ]));
            }

            if !entry_errors.is_empty() {
                for issue in entry_errors {
                    lines.push(Line::from(vec![
                        Span::styled("│ ", Style::default().fg(border_color)),
                        Span::styled(
                            format!("! {}", issue.message),
                            Style::default().fg(Color::Red),
                        ),
                    ]));
                }
            }

            lines.push(Line::from(Span::styled(
                "└──────────────────────────────────────────────────",
                Style::default().fg(border_color),
            )));
        }

        if lines.is_empty() {
            lines.push(Line::from(
                "Belum ada pesawat. Tekan [a] tambah Citilink atau [A] tambah Garuda.",
            ));
        }

        lines
    }

    pub fn active_preview_text(&self) -> String {
        match self.preview_tab {
            PreviewTab::Start => {
                if let Some(entry) = self.selected_entry() {
                    format_start_report(entry, &self.bundle.meta, &self.templates)
                } else {
                    "Pilih kartu pesawat untuk melihat Start Report.".to_string()
                }
            }
            PreviewTab::Finish => {
                if let Some(entry) = self.selected_entry() {
                    format_finish_report(entry, &self.bundle.meta, &self.templates)
                } else {
                    "Pilih kartu pesawat untuk melihat Finish Report.".to_string()
                }
            }
            PreviewTab::Cleaning => {
                format_cleaning_report(&self.bundle.entries, &self.bundle.meta, &self.templates)
            }
        }
    }

    /// Renders the complete interactive native Rust frame (also used by headless `TestBackend` tests).
    pub fn render_frame(&mut self, frame: &mut Frame) {
        let root = Layout::default()
            .direction(Direction::Vertical)
            .constraints([
                Constraint::Length(3),
                Constraint::Min(10),
                Constraint::Length(3),
            ])
            .split(frame.area());

        let validation = validate_entries(&self.bundle.entries);
        let header_text = format!(
            " GDPS PLM AIRCRAFT CLEANING BOT (NATIVE RUST) | {} | Tab Sheets: {} | {} pesawat ({} error) ",
            format_indonesian_date(&self.bundle.meta.date_str),
            get_monthly_sheet_name(&self.bundle.meta.date_str),
            self.bundle.entries.len(),
            validation.error_count
        );
        let header = Paragraph::new(header_text)
            .style(
                Style::default()
                    .fg(Color::White)
                    .bg(Color::Blue)
                    .add_modifier(Modifier::BOLD),
            )
            .block(Block::default().borders(Borders::ALL));
        frame.render_widget(header, root[0]);

        if self.screen == ActiveScreen::History {
            let mut h_lines = Vec::new();
            for (idx, item) in self.history.iter().enumerate() {
                let marker = if idx == self.history_selected { "» " } else { "  " };
                let style = if idx == self.history_selected {
                    Style::default()
                        .fg(Color::Cyan)
                        .add_modifier(Modifier::BOLD)
                } else {
                    Style::default().fg(Color::White)
                };
                h_lines.push(Line::from(Span::styled(
                    format!(
                        "{}{} ({}) · {} pesawat · [{}]",
                        marker,
                        format_indonesian_date(&item.meta.date_str),
                        item.meta.date_str,
                        item.entries.len(),
                        item.meta.status.as_str()
                    ),
                    style,
                )));
            }
            let hist_widget = Paragraph::new(h_lines)
                .block(
                    Block::default()
                        .title(" Riwayat & Draf Lokal (Enter buka · Esc kembali) ")
                        .borders(Borders::ALL),
                )
                .wrap(Wrap { trim: false });
            frame.render_widget(hist_widget, root[1]);
        } else {
            let panes = Layout::default()
                .direction(Direction::Horizontal)
                .constraints([Constraint::Percentage(55), Constraint::Percentage(45)])
                .split(root[1]);

            self.render_cardview_pane(frame, panes[0]);
            self.render_preview_pane(frame, panes[1]);
        }

        let footer = Paragraph::new(self.status_banner.as_str())
            .style(Style::default().fg(Color::Yellow))
            .block(
                Block::default()
                    .title(" Status & Pintasan [1:Start 2:Finish 3:Cleaning h:Riwayat g:Sheets c:CSV] ")
                    .borders(Borders::ALL),
            );
        frame.render_widget(footer, root[2]);
    }

    fn render_cardview_pane(&mut self, frame: &mut Frame, area: Rect) {
        let all_lines = self.build_cardview_lines();
        let viewport_rows = area.height.saturating_sub(2) as usize;
        let max_scroll = all_lines.len().saturating_sub(viewport_rows) as u16;
        if self.list_scroll_y > max_scroll {
            self.list_scroll_y = max_scroll;
        }

        // Virtualized RecyclerView slice: only feed visible viewport lines to the widget!
        let start = self.list_scroll_y as usize;
        let end = (start + viewport_rows.max(1)).min(all_lines.len());
        let visible_lines: Vec<Line<'static>> = all_lines[start..end].to_vec();

        let title = format!(
            " CardView RecyclerView ({} pesawat | Scroll {}/{}) ",
            self.bundle.entries.len(),
            self.list_scroll_y,
            max_scroll
        );
        let list_widget = Paragraph::new(visible_lines).block(
            Block::default()
                .title(title)
                .borders(Borders::ALL)
                .border_style(Style::default().fg(Color::Cyan)),
        );
        frame.render_widget(list_widget, area);
    }

    fn render_preview_pane(&self, frame: &mut Frame, area: Rect) {
        let tab_label = match self.preview_tab {
            PreviewTab::Start => "[1:START]  2:Finish  3:Cleaning",
            PreviewTab::Finish => "1:Start  [2:FINISH]  3:Cleaning",
            PreviewTab::Cleaning => "1:Start  2:Finish  [3:CLEANING]",
        };
        let preview_text = self.active_preview_text();
        let preview_widget = Paragraph::new(preview_text)
            .scroll((self.preview_scroll_y, 0))
            .wrap(Wrap { trim: false })
            .block(
                Block::default()
                    .title(format!(" Preview WhatsApp — {} ", tab_label))
                    .borders(Borders::ALL),
            );
        frame.render_widget(preview_widget, area);
    }
}

/// Runs the native full-screen interactive Rust terminal UI with keyboard & mouse scroll support.
pub fn run_tui(store: LocalStore) -> Result<(), String> {
    enable_raw_mode().map_err(|e| format!("Gagal mengaktifkan mode terminal: {}", e))?;
    let mut stdout = io::stdout();
    execute!(stdout, EnterAlternateScreen, EnableMouseCapture)
        .map_err(|e| format!("Gagal membuka layar TUI: {}", e))?;

    let backend = CrosstermBackend::new(stdout);
    let mut terminal =
        Terminal::new(backend).map_err(|e| format!("Gagal inisialisasi terminal: {}", e))?;

    let mut app = TuiApp::new(store);
    let loop_result = run_event_loop(&mut terminal, &mut app);

    let _ = disable_raw_mode();
    let _ = execute!(
        terminal.backend_mut(),
        LeaveAlternateScreen,
        DisableMouseCapture
    );
    let _ = terminal.show_cursor();

    loop_result
}

fn run_event_loop(
    terminal: &mut Terminal<CrosstermBackend<io::Stdout>>,
    app: &mut TuiApp,
) -> Result<(), String> {
    while !app.should_quit {
        terminal
            .draw(|f| app.render_frame(f))
            .map_err(|e| format!("Gagal menggambar layar TUI: {}", e))?;

        if event::poll(Duration::from_millis(100))
            .map_err(|e| format!("Gagal membaca event terminal: {}", e))?
        {
            match event::read().map_err(|e| format!("Error event input: {}", e))? {
                Event::Key(key) => app.handle_key(key),
                Event::Mouse(mouse) => app.handle_mouse_scroll(mouse.kind),
                _ => {}
            }
        }
    }
    Ok(())
}
