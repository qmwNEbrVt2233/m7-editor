use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::{
    projects::{project_summary, ProjectSummary, PROJECT_CONFIG_FILE},
    system::fs_utils::{backup_timestamp, now_millis, read_json, write_json},
    APP_VERSION,
};

const APP_DIR_NAME: &str = "m7-editor";
const APP_CONFIG_FILE: &str = "config.json";

#[derive(Default)]
pub(crate) struct FileSystemRuntime {
    pub(crate) log_file: Mutex<Option<File>>,
    pub(crate) config_lock: Mutex<()>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AppConfig {
    pub(crate) version: String,
    pub(crate) projects: Vec<String>,
    #[serde(default)]
    pub(crate) global_settings: GlobalSettings,
}

fn default_true() -> bool {
    true
}

fn default_preview_renderer() -> String {
    "webgl".to_string()
}

fn default_video_export_encoder() -> String {
    "auto".to_string()
}

fn normalize_video_export_encoder(value: &str) -> String {
    match value.trim() {
        "webcodecs" => "webcodecs".to_string(),
        "ffmpeg" => "ffmpeg".to_string(),
        _ => "auto".to_string(),
    }
}

fn default_video_export_container() -> String {
    "mp4".to_string()
}

fn normalize_video_export_container(value: &str) -> String {
    match value.trim() {
        "webm" => "webm".to_string(),
        "mkv" => "mkv".to_string(),
        "mov" => "mov".to_string(),
        _ => "mp4".to_string(),
    }
}

fn default_video_export_codec() -> String {
    "avc".to_string()
}

fn normalize_video_export_codec(container: &str, value: &str) -> String {
    let candidate = value.trim();
    let valid = match container {
        "mp4" => matches!(candidate, "avc" | "hevc" | "vp9" | "av1"),
        "webm" => matches!(candidate, "vp9" | "av1" | "vp8"),
        "mkv" => matches!(candidate, "avc" | "hevc" | "vp9" | "av1" | "vp8" | "prores"),
        "mov" => matches!(candidate, "avc" | "hevc" | "prores"),
        _ => matches!(candidate, "avc" | "hevc" | "vp9" | "av1"),
    };
    if valid {
        candidate.to_string()
    } else if container == "webm" {
        "vp9".to_string()
    } else {
        "avc".to_string()
    }
}

fn normalize_preview_renderer(value: &str) -> String {
    match value {
        "dom" => "dom".to_string(),
        _ => "webgl".to_string(),
    }
}

fn default_auto_save_interval() -> serde_json::Value {
    serde_json::Value::from(60_u64)
}

fn normalize_auto_save_interval(value: &serde_json::Value) -> serde_json::Value {
    match value {
        serde_json::Value::String(s) => match s.trim() {
            "off" | "0" => serde_json::Value::String("off".to_string()),
            "30" => serde_json::Value::from(30_u64),
            "60" => serde_json::Value::from(60_u64),
            "180" => serde_json::Value::from(180_u64),
            _ => default_auto_save_interval(),
        },
        serde_json::Value::Number(n) => {
            if let Some(v) = n.as_u64() {
                match v {
                    0 => serde_json::Value::String("off".to_string()),
                    30 | 60 | 180 => serde_json::Value::from(v),
                    _ => default_auto_save_interval(),
                }
            } else if let Some(v) = n.as_f64() {
                if v == 0.0 {
                    serde_json::Value::String("off".to_string())
                } else if v == 30.0 {
                    serde_json::Value::from(30_u64)
                } else if v == 180.0 {
                    serde_json::Value::from(180_u64)
                } else {
                    default_auto_save_interval()
                }
            } else {
                default_auto_save_interval()
            }
        }
        _ => default_auto_save_interval(),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GlobalSettings {
    pub(crate) playhead_step_ms: f64,
    pub(crate) danmaku_duration: DanmakuDurationSettings,
    #[serde(default)]
    pub(crate) selected_danmaku_template_name: Option<String>,
    #[serde(default)]
    pub(crate) replace_default_danmaku_with_template: bool,
    #[serde(default = "default_true")]
    pub(crate) use_webgl_video_export: bool,
    #[serde(default = "default_video_export_encoder")]
    pub(crate) video_export_encoder: String,
    #[serde(default = "default_video_export_container")]
    pub(crate) video_export_container: String,
    #[serde(default = "default_video_export_codec")]
    pub(crate) video_export_codec: String,
    #[serde(default = "default_preview_renderer")]
    pub(crate) preview_renderer: String,
    #[serde(default = "default_auto_save_interval")]
    pub(crate) auto_save_interval: serde_json::Value,
}

impl Default for GlobalSettings {
    fn default() -> Self {
        Self {
            playhead_step_ms: 16.666667,
            danmaku_duration: DanmakuDurationSettings::default(),
            selected_danmaku_template_name: None,
            replace_default_danmaku_with_template: false,
            use_webgl_video_export: true,
            video_export_encoder: default_video_export_encoder(),
            video_export_container: default_video_export_container(),
            video_export_codec: default_video_export_codec(),
            preview_renderer: default_preview_renderer(),
            auto_save_interval: default_auto_save_interval(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DanmakuDurationSettings {
    pub(crate) mode: String,
    pub(crate) value: f64,
}

impl Default for DanmakuDurationSettings {
    fn default() -> Self {
        Self {
            mode: "ms".to_string(),
            value: 1000.0,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FileSystemStateDto {
    pub(crate) config_path: String,
    pub(crate) documents_data_dir: String,
    pub(crate) logs_dir: String,
    pub(crate) default_projects_dir: String,
    pub(crate) projects: Vec<ProjectSummary>,
    pub(crate) global_settings: GlobalSettings,
}

pub(crate) fn app_config_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("无法获取应用配置目录: {error}"))?;
    fs::create_dir_all(&dir).map_err(|error| format!("无法创建应用配置目录: {error}"))?;
    Ok(dir.join(APP_CONFIG_FILE))
}

pub(crate) fn documents_data_dirs(app: &AppHandle) -> Result<(PathBuf, PathBuf, PathBuf), String> {
    let documents = app
        .path()
        .document_dir()
        .map_err(|error| format!("无法获取 Documents 目录: {error}"))?;
    let data_dir = documents.join(APP_DIR_NAME);
    let logs_dir = data_dir.join("logs");
    let projects_dir = data_dir.join("projects");
    let templates_dir = data_dir.join("templates");
    let presets_dir = data_dir.join("presets");

    fs::create_dir_all(&logs_dir).map_err(|error| format!("无法创建日志目录: {error}"))?;
    fs::create_dir_all(&projects_dir).map_err(|error| format!("无法创建默认工程目录: {error}"))?;
    fs::create_dir_all(&templates_dir).map_err(|error| format!("无法创建模板目录: {error}"))?;
    fs::create_dir_all(&presets_dir).map_err(|error| format!("无法创建预设目录: {error}"))?;

    Ok((data_dir, logs_dir, projects_dir))
}

fn default_app_config() -> AppConfig {
    AppConfig {
        version: APP_VERSION.to_string(),
        projects: Vec::new(),
        global_settings: GlobalSettings::default(),
    }
}

fn with_app_config_lock<T>(
    app: &AppHandle,
    operation: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    if let Some(runtime) = app.try_state::<FileSystemRuntime>() {
        let _guard = runtime
            .config_lock
            .lock()
            .map_err(|_| "应用配置状态锁定失败".to_string())?;
        operation()
    } else {
        operation()
    }
}

fn read_and_clean_app_config(path: &Path) -> Result<(AppConfig, bool), String> {
    let raw = read_json::<serde_json::Value>(path)?;
    let has_legacy_aggressive = raw
        .get("globalSettings")
        .and_then(|value| value.as_object())
        .is_some_and(|settings| settings.contains_key("aggressiveOptimization"));

    let mut config: AppConfig = serde_json::from_value(raw)
        .map_err(|error| format!("无法解析应用配置 {}: {error}", path.display()))?;
    let normalized_renderer = normalize_preview_renderer(&config.global_settings.preview_renderer);
    let renderer_changed = config.global_settings.preview_renderer != normalized_renderer;
    config.global_settings.preview_renderer = normalized_renderer;
    let normalized_encoder =
        normalize_video_export_encoder(&config.global_settings.video_export_encoder);
    let encoder_changed = config.global_settings.video_export_encoder != normalized_encoder;
    config.global_settings.video_export_encoder = normalized_encoder;
    let normalized_container =
        normalize_video_export_container(&config.global_settings.video_export_container);
    let container_changed = config.global_settings.video_export_container != normalized_container;
    config.global_settings.video_export_container = normalized_container.clone();
    let normalized_codec =
        normalize_video_export_codec(&normalized_container, &config.global_settings.video_export_codec);
    let codec_changed = config.global_settings.video_export_codec != normalized_codec;
    config.global_settings.video_export_codec = normalized_codec;
    let normalized_autosave = normalize_auto_save_interval(&config.global_settings.auto_save_interval);
    let autosave_changed = config.global_settings.auto_save_interval != normalized_autosave;
    config.global_settings.auto_save_interval = normalized_autosave;
    config.projects.sort();
    config.projects.dedup();
    Ok((
        config,
        has_legacy_aggressive
            || renderer_changed
            || encoder_changed
            || container_changed
            || codec_changed
            || autosave_changed,
    ))
}

fn load_app_config_unlocked(app: &AppHandle) -> Result<AppConfig, String> {
    let path = app_config_path(app)?;

    if !path.exists() {
        let config = default_app_config();
        write_json(&path, &config)?;
        return Ok(config);
    }

    let (config, needs_cleanup) = read_and_clean_app_config(&path)?;
    if needs_cleanup {
        save_app_config_unlocked(app, &config)?;
    }
    Ok(config)
}

fn save_app_config_unlocked(app: &AppHandle, config: &AppConfig) -> Result<(), String> {
    let path = app_config_path(app)?;
    write_json(&path, config)
}

pub(crate) fn add_project_to_app_config(app: &AppHandle, project_path: &Path) -> Result<(), String> {
    let canonical = project_path
        .canonicalize()
        .map_err(|error| format!("无法读取工程路径: {error}"))?;
    let path_text = canonical.to_string_lossy().into_owned();
    with_app_config_lock(app, || {
        let mut config = load_app_config_unlocked(app)?;
        if !config.projects.iter().any(|path| path == &path_text) {
            config.projects.push(path_text);
            config.projects.sort();
            save_app_config_unlocked(app, &config)?;
        }
        Ok(())
    })
}

pub(crate) fn remove_project_from_app_config(
    app: &AppHandle,
    project_path: &Path,
) -> Result<(), String> {
    let candidate = project_path.to_string_lossy().into_owned();
    let canonical = project_path
        .canonicalize()
        .ok()
        .map(|path| path.to_string_lossy().into_owned());
    with_app_config_lock(app, || {
        let mut config = load_app_config_unlocked(app)?;
        config.projects.retain(|path| {
            path != &candidate
                && canonical
                    .as_ref()
                    .is_none_or(|canonical_path| path != canonical_path)
        });
        save_app_config_unlocked(app, &config)
    })
}

pub(crate) fn replace_project_in_app_config(
    app: &AppHandle,
    old_project_path: &Path,
    new_project_path: &Path,
) -> Result<(), String> {
    let old_candidate = old_project_path.to_string_lossy().into_owned();
    let old_canonical = old_project_path
        .canonicalize()
        .ok()
        .map(|path| path.to_string_lossy().into_owned());
    let new_canonical = new_project_path
        .canonicalize()
        .map_err(|error| format!("无法读取工程路径: {error}"))?;
    let new_text = new_canonical.to_string_lossy().into_owned();
    with_app_config_lock(app, || {
        let mut config = load_app_config_unlocked(app)?;
        config.projects.retain(|path| {
            path != &old_candidate
                && old_canonical
                    .as_ref()
                    .is_none_or(|canonical_path| path != canonical_path)
        });
        if !config.projects.iter().any(|path| path == &new_text) {
            config.projects.push(new_text);
        }
        config.projects.sort();
        config.projects.dedup();
        save_app_config_unlocked(app, &config)
    })
}

pub(crate) fn initialize_file_system(app: &AppHandle) -> Result<File, String> {
    let (_data_dir, logs_dir, _projects_dir) = documents_data_dirs(app)?;
    let mut config = load_app_config_unlocked(app)?;
    if config.version != APP_VERSION {
        config.version = APP_VERSION.to_string();
        save_app_config_unlocked(app, &config)?;
    }
    let log_path = logs_dir.join(format!("m7-editor_{}.log", backup_timestamp(now_millis())));
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map_err(|error| format!("无法创建日志文件: {error}"))?;
    writeln!(file, "m7-editor {APP_VERSION} log started")
        .map_err(|error| format!("无法写入日志文件: {error}"))?;

    Ok(file)
}

#[tauri::command]
pub(crate) async fn get_file_system_state(app: AppHandle) -> Result<FileSystemStateDto, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let config_path = app_config_path(&app)?;
        let (documents_data_dir, logs_dir, default_projects_dir) = documents_data_dirs(&app)?;
        let mut config = with_app_config_lock(&app, || {
            let mut config = load_app_config_unlocked(&app)?;
            let mut normalized_projects: Vec<String> = Vec::with_capacity(config.projects.len());
            let mut changed = false;

            for path_text in &config.projects {
                let path = Path::new(path_text);
                if let Ok(canonical) = path.canonicalize() {
                    if canonical.is_dir() && canonical.join(PROJECT_CONFIG_FILE).is_file() {
                        let canonical_text = canonical.to_string_lossy().into_owned();
                        if &canonical_text != path_text {
                            changed = true;
                        }
                        if !normalized_projects.contains(&canonical_text) {
                            normalized_projects.push(canonical_text);
                        } else {
                            changed = true;
                        }
                        continue;
                    }
                }
                changed = true;
            }

            if changed {
                normalized_projects.sort();
                config.projects = normalized_projects;
                save_app_config_unlocked(&app, &config)?;
            }
            Ok(config)
        })?;

        let projects = config
            .projects
            .drain(..)
            .filter_map(|path| project_summary(Path::new(&path)).ok())
            .collect();

        Ok(FileSystemStateDto {
            config_path: config_path.to_string_lossy().into_owned(),
            documents_data_dir: documents_data_dir.to_string_lossy().into_owned(),
            logs_dir: logs_dir.to_string_lossy().into_owned(),
            default_projects_dir: default_projects_dir.to_string_lossy().into_owned(),
            projects,
            global_settings: config.global_settings,
        })
    })
    .await
    .map_err(|error| format!("读取文件系统状态失败: {error}"))?
}

#[tauri::command]
pub(crate) async fn update_global_settings(
    app: AppHandle,
    settings: GlobalSettings,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_app_config_lock(&app, || {
            let mut config = load_app_config_unlocked(&app)?;
            let mut normalized = settings;
            normalized.preview_renderer = normalize_preview_renderer(&normalized.preview_renderer);
            normalized.video_export_encoder =
                normalize_video_export_encoder(&normalized.video_export_encoder);
            normalized.video_export_container =
                normalize_video_export_container(&normalized.video_export_container);
            normalized.video_export_codec = normalize_video_export_codec(
                &normalized.video_export_container,
                &normalized.video_export_codec,
            );
            normalized.auto_save_interval = normalize_auto_save_interval(&normalized.auto_save_interval);
            config.global_settings = normalized;
            save_app_config_unlocked(&app, &config)
        })
    })
    .await
    .map_err(|error| format!("保存全局设置失败: {error}"))?
}

#[tauri::command]
pub(crate) fn append_log(
    runtime: State<'_, FileSystemRuntime>,
    line: String,
) -> Result<(), String> {
    let mut guard = runtime
        .log_file
        .lock()
        .map_err(|_| "日志状态锁定失败".to_string())?;
    let Some(file) = guard.as_mut() else {
        return Ok(());
    };

    let mut buffer = Vec::with_capacity(line.len() + 1);
    buffer.extend_from_slice(line.as_bytes());
    buffer.push(b'\n');
    file.write_all(&buffer)
        .map_err(|error| format!("无法写入日志文件: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::system::fs_utils::unique_test_dir;

    #[test]
    fn global_settings_defaults_use_webgl_video_export_to_true_for_legacy_configs() {
        let legacy_json = r#"{
            "playheadStepMs": 16.666667,
            "danmakuDuration": { "mode": "ms", "value": 5000 },
            "aggressiveOptimization": true
        }"#;
        let parsed: GlobalSettings = serde_json::from_str(legacy_json).unwrap();
        assert!(parsed.use_webgl_video_export);
        assert_eq!(parsed.video_export_encoder, "auto");
        assert_eq!(parsed.video_export_container, "mp4");
        assert_eq!(parsed.video_export_codec, "avc");
        assert_eq!(parsed.preview_renderer, "webgl");
        assert_eq!(parsed.auto_save_interval, serde_json::json!(60));
        let reserialized = serde_json::to_value(&parsed).unwrap();
        assert!(reserialized.get("aggressiveOptimization").is_none());
        assert_eq!(reserialized.get("previewRenderer").and_then(|v| v.as_str()), Some("webgl"));
        assert_eq!(reserialized.get("videoExportEncoder").and_then(|v| v.as_str()), Some("auto"));
        assert_eq!(reserialized.get("videoExportContainer").and_then(|v| v.as_str()), Some("mp4"));
        assert_eq!(reserialized.get("videoExportCodec").and_then(|v| v.as_str()), Some("avc"));
        assert_eq!(reserialized.get("autoSaveInterval").and_then(|v| v.as_u64()), Some(60));
        assert_eq!(normalize_video_export_codec("webm", "avc"), "vp9");
        assert_eq!(normalize_video_export_codec("mov", "prores"), "prores");

        let disabled_json = r#"{
            "playheadStepMs": 16.666667,
            "danmakuDuration": { "mode": "ms", "value": 5000 },
            "aggressiveOptimization": false,
            "useWebglVideoExport": false,
            "previewRenderer": "dom",
            "autoSaveInterval": "off"
        }"#;
        let disabled: GlobalSettings = serde_json::from_str(disabled_json).unwrap();
        assert!(!disabled.use_webgl_video_export);
        assert_eq!(disabled.preview_renderer, "dom");
        assert_eq!(disabled.auto_save_interval, serde_json::json!("off"));
        assert_eq!(normalize_auto_save_interval(&serde_json::json!(0)), serde_json::json!("off"));
        assert_eq!(normalize_auto_save_interval(&serde_json::json!("30")), serde_json::json!(30));
        assert_eq!(normalize_auto_save_interval(&serde_json::json!(180)), serde_json::json!(180));
        assert_eq!(normalize_auto_save_interval(&serde_json::json!("invalid")), serde_json::json!(60));
    }

    #[test]
    fn read_and_clean_app_config_flags_and_strips_legacy_aggressive_optimization() {
        let root = unique_test_dir("m7_editor_config_cleanup_test");
        fs::create_dir_all(&root).unwrap();
        let config_path = root.join(APP_CONFIG_FILE);

        let legacy_config = r#"{
            "version": "2.1.0",
            "projects": [],
            "globalSettings": {
                "playheadStepMs": 20.0,
                "danmakuDuration": { "mode": "ms", "value": 1500 },
                "aggressiveOptimization": true,
                "useWebglVideoExport": true
            }
        }"#;
        fs::write(&config_path, legacy_config).unwrap();

        let (config, needs_cleanup) = read_and_clean_app_config(&config_path).unwrap();
        assert!(needs_cleanup);
        assert_eq!(config.global_settings.playhead_step_ms, 20.0);
        assert_eq!(config.global_settings.danmaku_duration.value, 1500.0);

        write_json(&config_path, &config).unwrap();
        let (_, needs_cleanup_after) = read_and_clean_app_config(&config_path).unwrap();
        assert!(!needs_cleanup_after);

        let raw_after = fs::read_to_string(&config_path).unwrap();
        assert!(!raw_after.contains("aggressiveOptimization"));

        let _ = fs::remove_dir_all(&root);
    }
}
