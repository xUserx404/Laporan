#![cfg(feature = "gui")]

use std::collections::HashSet;

use eframe::egui;

use crate::models::{
    sample_shift_bundle, AircraftEntry, Airline, CustomTemplates, DailyReportBundle, Greeting,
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
enum GuiTab {
    Workspace,
    History,
    Sheets,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum GuiPreviewMode {
    Start,
    Finish,
    Cleaning,
}

pub struct NativeDesktopApp {
    store: LocalStore,
    bundle: DailyReportBundle,
    templates: CustomTemplates,
    settings: UserSettings,
    history: Vec<DailyReportBundle>,

    tab: GuiTab,
    preview_mode: GuiPreviewMode,
    selected_id: Option<String>,
    expanded_ids: HashSet<String>,
    editing_ids: HashSet<String>,
    quick_airline: Airline,
    search_query: String,
    status_toast: String,
}

impl NativeDesktopApp {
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
        let selected_id = bundle.entries.first().map(|e| e.id.clone());
        let history = store.list_drafts().unwrap_or_else(|_| vec![bundle.clone()]);

        Self {
            store,
            bundle,
            templates,
            settings,
            history,
            tab: GuiTab::Workspace,
            preview_mode: GuiPreviewMode::Start,
            selected_id,
            expanded_ids: HashSet::new(),
            editing_ids: HashSet::new(),
            quick_airline: Airline::Citilink,
            search_query: String::new(),
            status_toast: "Aplikasi Native Rust Desktop siap digunakan.".to_string(),
        }
    }
}

impl eframe::App for NativeDesktopApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        egui::TopBottomPanel::top("top_bar").show(ctx, |ui| {
            ui.horizontal_wrapped(|ui| {
                ui.heading("GDPS PLM Aircraft Cleaning Bot (Native Rust)");
                ui.separator();
                if ui
                    .selectable_label(self.tab == GuiTab::Workspace, "Input & Laporan")
                    .clicked()
                {
                    self.tab = GuiTab::Workspace;
                }
                if ui
                    .selectable_label(self.tab == GuiTab::History, "Riwayat & Draf")
                    .clicked()
                {
                    self.history = self.store.list_drafts().unwrap_or_default();
                    self.tab = GuiTab::History;
                }
                if ui
                    .selectable_label(self.tab == GuiTab::Sheets, "Google Sheets")
                    .clicked()
                {
                    self.tab = GuiTab::Sheets;
                }
                ui.separator();
                if ui.button("Simpan Draf").clicked() {
                    match self.store.save_draft(&self.bundle) {
                        Ok(saved) => {
                            self.bundle = saved;
                            self.status_toast = "Draf tersimpan.".to_string();
                        }
                        Err(e) => self.status_toast = e,
                    }
                }
                if ui.button("Export CSV").clicked() {
                    let path = format!("cleaning-report-{}.csv", self.bundle.meta.date_str);
                    let csv = build_daily_csv(&self.bundle.entries, &self.bundle.meta);
                    self.status_toast = match std::fs::write(&path, csv) {
                        Ok(()) => format!("CSV disimpan ke {}", path),
                        Err(e) => format!("Gagal tulis CSV: {}", e),
                    };
                }
            });
        });

        egui::TopBottomPanel::bottom("status_bar").show(ctx, |ui| {
            ui.horizontal(|ui| {
                ui.label(&self.status_toast);
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.label(format!(
                        "Tab Bulanan: {} | {}",
                        get_monthly_sheet_name(&self.bundle.meta.date_str),
                        format_indonesian_date(&self.bundle.meta.date_str)
                    ));
                });
            });
        });

        match self.tab {
            GuiTab::Workspace => self.render_workspace(ctx),
            GuiTab::History => self.render_history(ctx),
            GuiTab::Sheets => self.render_sheets_settings(ctx),
        }
    }
}

impl NativeDesktopApp {
    fn render_workspace(&mut self, ctx: &egui::Context) {
        let validation = validate_entries(&self.bundle.entries);
        let is_archived = self.bundle.meta.status == ReportLifecycleStatus::Archived;

        egui::SidePanel::right("preview_panel")
            .default_width(420.0)
            .resizable(true)
            .show(ctx, |ui| {
                ui.heading("Live Preview WhatsApp");
                ui.horizontal(|ui| {
                    ui.selectable_value(&mut self.preview_mode, GuiPreviewMode::Start, "Start");
                    ui.selectable_value(&mut self.preview_mode, GuiPreviewMode::Finish, "Finish");
                    ui.selectable_value(
                        &mut self.preview_mode,
                        GuiPreviewMode::Cleaning,
                        "Cleaning",
                    );
                });
                ui.separator();

                let active_entry = self
                    .selected_id
                    .as_deref()
                    .and_then(|id| self.bundle.entries.iter().find(|e| e.id == id))
                    .or_else(|| self.bundle.entries.first());

                let mut preview = match self.preview_mode {
                    GuiPreviewMode::Start => active_entry
                        .map(|e| format_start_report(e, &self.bundle.meta, &self.templates))
                        .unwrap_or_else(|| "Belum ada pesawat.".to_string()),
                    GuiPreviewMode::Finish => active_entry
                        .map(|e| format_finish_report(e, &self.bundle.meta, &self.templates))
                        .unwrap_or_else(|| "Belum ada pesawat.".to_string()),
                    GuiPreviewMode::Cleaning => format_cleaning_report(
                        &self.bundle.entries,
                        &self.bundle.meta,
                        &self.templates,
                    ),
                };

                if ui.button("Salin Teks Laporan").clicked() {
                    ui.ctx().copy_text(preview.clone());
                    self.status_toast = "Laporan disalin ke clipboard.".to_string();
                }

                egui::ScrollArea::vertical().show(ui, |ui| {
                    ui.add(
                        egui::TextEdit::multiline(&mut preview)
                            .font(egui::TextStyle::Monospace)
                            .desired_width(f32::INFINITY)
                            .interactive(false),
                    );
                });
            });

        egui::CentralPanel::default().show(ctx, |ui| {
            ui.horizontal_wrapped(|ui| {
                ui.label("Tanggal (YYYY-MM-DD):");
                ui.add_enabled(
                    !is_archived,
                    egui::TextEdit::singleline(&mut self.bundle.meta.date_str).desired_width(110.0),
                );
                egui::ComboBox::from_id_salt("greeting_box")
                    .selected_text(self.bundle.meta.greeting.as_str())
                    .show_ui(ui, |ui| {
                        for g in [
                            Greeting::SelamatMalam,
                            Greeting::SelamatPagi,
                            Greeting::SelamatSiang,
                            Greeting::SelamatSore,
                        ] {
                            ui.selectable_value(&mut self.bundle.meta.greeting, g, g.as_str());
                        }
                    });
                ui.separator();
                egui::ComboBox::from_id_salt("quick_airline_box")
                    .selected_text(self.quick_airline.as_str())
                    .show_ui(ui, |ui| {
                        ui.selectable_value(&mut self.quick_airline, Airline::Citilink, "Citilink");
                        ui.selectable_value(&mut self.quick_airline, Airline::Garuda, "Garuda");
                    });
                if ui
                    .add_enabled(!is_archived, egui::Button::new("+ Add Aircraft"))
                    .clicked()
                {
                    let next_id = format!("ac-{}", self.bundle.entries.len() + 1);
                    let mut entry = AircraftEntry::new_for_airline(
                        next_id.clone(),
                        self.bundle.entries.len(),
                        self.quick_airline,
                    );
                    entry.ac_reg = "PK-".to_string();
                    self.bundle.entries.push(entry);
                    self.selected_id = Some(next_id.clone());
                    self.editing_ids.insert(next_id.clone());
                    self.expanded_ids.insert(next_id);
                }
            });

            ui.horizontal(|ui| {
                ui.label("Cari:");
                ui.text_edit_singleline(&mut self.search_query);
                ui.label(format!(
                    "Total: {} | Error: {} | Warning: {}",
                    self.bundle.entries.len(),
                    validation.error_count,
                    validation.warning_count
                ));
            });

            ui.separator();

            // Free native GPU-accelerated vertical ScrollArea (zero scroll lock during edit!)
            let mut to_delete: Option<String> = None;
            let mut to_duplicate: Option<String> = None;
            let query = self.search_query.trim().to_lowercase();

            egui::ScrollArea::vertical()
                .auto_shrink([false; 2])
                .show(ui, |ui| {
                    for (idx, entry) in self.bundle.entries.iter_mut().enumerate() {
                        if !query.is_empty()
                            && !entry.ac_reg.to_lowercase().contains(&query)
                            && !entry.flight.to_lowercase().contains(&query)
                            && !entry.parking_stand.to_lowercase().contains(&query)
                        {
                            continue;
                        }

                        let is_editing = !is_archived && self.editing_ids.contains(&entry.id);
                        let is_expanded = is_editing || self.expanded_ids.contains(&entry.id);
                        let dur = format_cleaning_duration(&entry.start_time, &entry.finish_time)
                            .unwrap_or_else(|| "-".to_string());

                        egui::Frame::group(ui.style())
                            .inner_margin(egui::Margin::same(10))
                            .show(ui, |ui| {
                                ui.horizontal_wrapped(|ui| {
                                    let title = format!(
                                        "#{}  {} · {} · {} · Stand {} · {}-{} WIB ({}) · {}",
                                        idx + 1,
                                        entry.ac_reg,
                                        entry.flight,
                                        entry.airline.as_str(),
                                        entry.parking_stand,
                                        entry.start_time,
                                        entry.finish_time,
                                        dur,
                                        entry.status.as_str()
                                    );
                                    if ui
                                        .selectable_label(
                                            self.selected_id.as_deref() == Some(entry.id.as_str()),
                                            title,
                                        )
                                        .clicked()
                                    {
                                        self.selected_id = Some(entry.id.clone());
                                        if !is_editing {
                                            if self.expanded_ids.contains(&entry.id) {
                                                self.expanded_ids.remove(&entry.id);
                                            } else {
                                                self.expanded_ids.insert(entry.id.clone());
                                            }
                                        }
                                    }

                                    ui.with_layout(
                                        egui::Layout::right_to_left(egui::Align::Center),
                                        |ui| {
                                            if !is_archived {
                                                if ui
                                                    .button(if is_editing {
                                                        "Selesai"
                                                    } else {
                                                        "Edit"
                                                    })
                                                    .clicked()
                                                {
                                                    self.selected_id = Some(entry.id.clone());
                                                    if is_editing {
                                                        entry.ac_reg =
                                                            normalize_ac_reg(&entry.ac_reg);
                                                        entry.flight =
                                                            normalize_flight(&entry.flight);
                                                        entry.parking_stand = normalize_stand(
                                                            &entry.parking_stand,
                                                        );
                                                        self.editing_ids.remove(&entry.id);
                                                    } else {
                                                        self.editing_ids.insert(entry.id.clone());
                                                        self.expanded_ids.insert(entry.id.clone());
                                                    }
                                                }
                                            }
                                        },
                                    );
                                });

                                if is_editing {
                                    ui.separator();
                                    egui::Grid::new(format!("edit_grid_{}", entry.id))
                                        .num_columns(4)
                                        .spacing([8.0, 6.0])
                                        .show(ui, |ui| {
                                            ui.label("A/C Reg *");
                                            ui.text_edit_singleline(&mut entry.ac_reg);
                                            ui.label("Flight *");
                                            ui.text_edit_singleline(&mut entry.flight);
                                            ui.end_row();

                                            ui.label("Stand *");
                                            ui.text_edit_singleline(&mut entry.parking_stand);
                                            ui.label("Airline");
                                            egui::ComboBox::from_id_salt(format!(
                                                "air_{}",
                                                entry.id
                                            ))
                                            .selected_text(entry.airline.as_str())
                                            .show_ui(ui, |ui| {
                                                ui.selectable_value(
                                                    &mut entry.airline,
                                                    Airline::Citilink,
                                                    "Citilink",
                                                );
                                                ui.selectable_value(
                                                    &mut entry.airline,
                                                    Airline::Garuda,
                                                    "Garuda",
                                                );
                                            });
                                            ui.end_row();

                                            ui.label("Start (HH:MM) *");
                                            ui.text_edit_singleline(&mut entry.start_time);
                                            ui.label("Finish (HH:MM)");
                                            ui.text_edit_singleline(&mut entry.finish_time);
                                            ui.end_row();

                                            ui.label("Job *");
                                            ui.text_edit_singleline(&mut entry.job);
                                            ui.label("Vacuum *");
                                            ui.text_edit_singleline(&mut entry.vacuum);
                                            ui.end_row();

                                            ui.label("Status");
                                            egui::ComboBox::from_id_salt(format!(
                                                "st_{}",
                                                entry.id
                                            ))
                                            .selected_text(entry.status.as_str())
                                            .show_ui(ui, |ui| {
                                                ui.selectable_value(
                                                    &mut entry.status,
                                                    TaskStatus::Completed,
                                                    "COMPLETED",
                                                );
                                                ui.selectable_value(
                                                    &mut entry.status,
                                                    TaskStatus::InProgress,
                                                    "IN PROGRESS",
                                                );
                                                ui.selectable_value(
                                                    &mut entry.status,
                                                    TaskStatus::Pending,
                                                    "PENDING",
                                                );
                                            });
                                            ui.label("Recap");
                                            egui::ComboBox::from_id_salt(format!(
                                                "rc_{}",
                                                entry.id
                                            ))
                                            .selected_text(entry.recap_status.as_str())
                                            .show_ui(ui, |ui| {
                                                ui.selectable_value(
                                                    &mut entry.recap_status,
                                                    RecapStatus::Closed,
                                                    "Closed",
                                                );
                                                ui.selectable_value(
                                                    &mut entry.recap_status,
                                                    RecapStatus::Open,
                                                    "Open",
                                                );
                                            });
                                            ui.end_row();
                                        });

                                    ui.horizontal(|ui| {
                                        if ui.button("Duplikat").clicked() {
                                            to_duplicate = Some(entry.id.clone());
                                        }
                                        if ui.button("Hapus").clicked() {
                                            to_delete = Some(entry.id.clone());
                                        }
                                    });
                                } else if is_expanded {
                                    ui.separator();
                                    ui.label(format!(
                                        "Job: {} | Vacuum: {} | Recap: {}",
                                        entry.job,
                                        entry.vacuum,
                                        entry.recap_status.as_str()
                                    ));
                                }

                                for issue in validation
                                    .issues
                                    .iter()
                                    .filter(|i| i.entry_id == entry.id)
                                {
                                    let color = if issue.severity == IssueSeverity::Error {
                                        egui::Color32::from_rgb(248, 113, 113)
                                    } else {
                                        egui::Color32::from_rgb(251, 191, 36)
                                    };
                                    ui.colored_label(color, format!("• {}", issue.message));
                                }
                            });
                        ui.add_space(6.0);
                    }
                });

            if let Some(id) = to_delete {
                self.bundle.entries.retain(|e| e.id != id);
                self.editing_ids.remove(&id);
                self.expanded_ids.remove(&id);
            }
            if let Some(id) = to_duplicate {
                if let Some(src) = self.bundle.entries.iter().find(|e| e.id == id).cloned() {
                    let mut copy = src;
                    copy.id = format!("ac-dup-{}", self.bundle.entries.len() + 1);
                    copy.ac_reg = "PK-".to_string();
                    self.editing_ids.insert(copy.id.clone());
                    self.expanded_ids.insert(copy.id.clone());
                    self.bundle.entries.push(copy);
                }
            }
        });
    }

    fn render_history(&mut self, ctx: &egui::Context) {
        egui::CentralPanel::default().show(ctx, |ui| {
            ui.heading("Riwayat & Draf Tersimpan");
            ui.separator();
            egui::ScrollArea::vertical().show(ui, |ui| {
                let mut open_bundle: Option<DailyReportBundle> = None;
                for item in &self.history {
                    egui::Frame::group(ui.style()).show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.label(format!(
                                "{} ({}) — {} pesawat [{}]",
                                format_indonesian_date(&item.meta.date_str),
                                item.meta.date_str,
                                item.entries.len(),
                                item.meta.status.as_str()
                            ));
                            if ui.button("Buka").clicked() {
                                open_bundle = Some(item.clone());
                            }
                        });
                    });
                }
                if let Some(b) = open_bundle {
                    self.selected_id = b.entries.first().map(|e| e.id.clone());
                    self.bundle = b;
                    self.tab = GuiTab::Workspace;
                }
            });
        });
    }

    fn render_sheets_settings(&mut self, ctx: &egui::Context) {
        egui::CentralPanel::default().show(ctx, |ui| {
            ui.heading("Integrasi Google Sheets (Native HTTPS Rust)");
            ui.separator();
            ui.label("URL Web App Google Apps Script (/exec):");
            ui.text_edit_singleline(&mut self.settings.apps_script_url);
            ui.label("Mode Tab Sheet (kosongkan atau AUTO_MONTHLY untuk tab per bulan):");
            ui.text_edit_singleline(&mut self.settings.sheet_name);

            ui.horizontal(|ui| {
                if ui.button("Simpan Pengaturan").clicked() {
                    self.status_toast = match self.store.save_settings(&self.settings) {
                        Ok(()) => "Pengaturan Google Sheets tersimpan.".to_string(),
                        Err(e) => e,
                    };
                }
                if ui.button("Kirim Laporan Hari Ini ke Sheets").clicked() {
                    let payload = build_sheets_payload(
                        &self.bundle.entries,
                        &self.bundle.meta,
                        Some(&self.settings.sheet_name),
                    );
                    self.status_toast = match append_daily_log_via_apps_script(
                        &self.settings.apps_script_url,
                        &payload,
                    ) {
                        Ok(res) => format!(
                            "Sukses kirim {} baris ke tab '{}'.",
                            res.rows_sent, res.sheet_name
                        ),
                        Err(e) => e,
                    };
                }
            });
        });
    }
}

pub fn run_gui(store: LocalStore) -> Result<(), String> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1180.0, 760.0])
            .with_title("GDPS PLM Aircraft Cleaning Bot — Native Rust"),
        ..Default::default()
    };
    eframe::run_native(
        "GDPS PLM Aircraft Cleaning Bot",
        options,
        Box::new(move |_cc| Ok(Box::new(NativeDesktopApp::new(store)))),
    )
    .map_err(|e| format!("Gagal menjalankan Native Desktop GUI: {}", e))
}
