use std::{
    collections::HashSet,
    path::{Component, Path, PathBuf},
    sync::Mutex,
};

use serde::Deserialize;
use tauri::{
    ipc::{InvokeBody, Request},
    AppHandle, Manager, State,
};

use crate::{
    system::{
        dialogs::{run_platform_dialog, save_file_dialog, SaveFileFilter},
        fs_utils::{is_windows_reserved_name, sanitize_file_name_core, write_bytes_atomic},
    },
    video_export::{decode_hex_utf8, header_str, parse_json_byte_array},
};

const MAX_APPROVED_SAVE_PATHS: usize = 64;

#[derive(Default)]
pub(crate) struct ApprovedSaveFileRuntime {
    approved_paths: Mutex<HashSet<PathBuf>>,
}

impl ApprovedSaveFileRuntime {
    pub(crate) fn approve_path(&self, path: &Path) -> Result<(), String> {
        let key = normalized_save_key(path);
        let mut guard = self
            .approved_paths
            .lock()
            .map_err(|_| "保存路径状态不可用".to_string())?;
        if guard.len() >= MAX_APPROVED_SAVE_PATHS {
            guard.clear();
        }
        guard.insert(key);
        Ok(())
    }

    pub(crate) fn take_approved_path(&self, path: &Path) -> Result<bool, String> {
        let key = normalized_save_key(path);
        let mut guard = self
            .approved_paths
            .lock()
            .map_err(|_| "保存路径状态不可用".to_string())?;
        Ok(guard.remove(&key) || guard.remove(path))
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SaveFileFilterInput {
    pub(crate) description: String,
    pub(crate) extensions: Vec<String>,
}

fn normalized_save_key(path: &Path) -> PathBuf {
    if let (Some(parent), Some(file_name)) = (path.parent(), path.file_name()) {
        if let Ok(canonical_parent) = parent.canonicalize() {
            return canonical_parent.join(file_name);
        }
    }
    path.to_path_buf()
}

fn sanitize_extension(raw: &str) -> Option<String> {
    let ext = raw.trim().trim_start_matches('.').trim();
    if ext.is_empty() || ext.len() > 24 {
        return None;
    }
    if !ext
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return None;
    }
    Some(ext.to_ascii_lowercase())
}

fn normalize_save_filters(filters: Option<Vec<SaveFileFilterInput>>) -> Vec<SaveFileFilter> {
    let Some(filters) = filters else {
        return Vec::new();
    };
    filters
        .into_iter()
        .filter_map(|filter| {
            let mut seen = HashSet::new();
            let extensions: Vec<String> = filter
                .extensions
                .into_iter()
                .filter_map(|ext| sanitize_extension(&ext))
                .filter(|ext| seen.insert(ext.clone()))
                .collect();
            if extensions.is_empty() {
                None
            } else {
                Some(SaveFileFilter {
                    description: filter.description.trim().to_string(),
                    extensions,
                })
            }
        })
        .collect()
}

fn normalize_default_save_filename(raw: &str, fallback_ext: Option<&str>) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return match fallback_ext {
            Some(ext) => format!("export.{ext}"),
            None => "export.txt".to_string(),
        };
    }

    let (stem_raw, ext_raw) = match trimmed.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem, sanitize_extension(ext)),
        _ => (trimmed, None),
    };

    let clean_stem = sanitize_file_name_core(stem_raw).unwrap_or_else(|| "export".to_string());
    match ext_raw.as_deref().or(fallback_ext) {
        Some(ext) => format!("{clean_stem}.{ext}"),
        None => clean_stem,
    }
}

pub(crate) fn validate_save_file_path(path: &str) -> Result<PathBuf, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() || path.contains('\0') {
        return Err("保存文件路径不能为空或包含空字符".to_string());
    }
    let path_buf = PathBuf::from(path);
    if !path_buf.is_absolute() {
        return Err("保存文件路径必须是绝对路径".to_string());
    }
    if path_buf
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return Err("保存文件路径不能包含 .. 路径段".to_string());
    }
    let Some(file_name) = path_buf.file_name().and_then(|name| name.to_str()) else {
        return Err("保存文件路径缺少文件名".to_string());
    };
    if is_windows_reserved_name(file_name) {
        return Err("保存文件名不能使用系统保留设备名".to_string());
    }
    if path_buf.is_dir() {
        return Err(format!("保存路径不能是目录: {}", path_buf.display()));
    }
    Ok(path_buf)
}

#[tauri::command]
pub(crate) async fn choose_save_file_path(
    app: AppHandle,
    default_file_name: String,
    title: Option<String>,
    filters: Option<Vec<SaveFileFilterInput>>,
) -> Result<Option<String>, String> {
    let normalized_filters = normalize_save_filters(filters);
    let fallback_ext = normalized_filters
        .first()
        .and_then(|filter| filter.extensions.first())
        .map(String::as_str);
    let resolved_name = normalize_default_save_filename(&default_file_name, fallback_ext);
    let resolved_title = title
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("保存文件")
        .to_string();

    let selected = run_platform_dialog(
        &app,
        move || save_file_dialog(&resolved_title, &resolved_name, &normalized_filters, true),
        "保存文件对话框",
    )
    .await?;

    let Some(path) = selected else {
        return Ok(None);
    };

    let path_str = path.to_string_lossy().into_owned();
    let validated = validate_save_file_path(&path_str)?;
    let runtime = app.state::<ApprovedSaveFileRuntime>();
    runtime.approve_path(&validated)?;
    Ok(Some(validated.to_string_lossy().into_owned()))
}

fn write_approved_save_file_inner(
    runtime: &ApprovedSaveFileRuntime,
    path_str: &str,
    bytes: &[u8],
) -> Result<u64, String> {
    let path = validate_save_file_path(path_str)?;
    if !runtime.take_approved_path(&path)? {
        return Err("未授权的保存文件路径，请先通过系统保存对话框选择路径".to_string());
    }
    write_bytes_atomic(&path, bytes)
}

#[tauri::command]
pub(crate) fn write_saved_file(
    runtime: State<'_, ApprovedSaveFileRuntime>,
    request: Request<'_>,
) -> Result<u64, String> {
    let (path_str, owned_json_data): (String, Option<Vec<u8>>) = match request.body() {
        InvokeBody::Raw(_) => {
            let path_hex = header_str(&request, "x-file-path-hex")?;
            let path = decode_hex_utf8(path_hex)?;
            (path, None)
        }
        InvokeBody::Json(value) => {
            let path = value
                .get("path")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "缺少保存文件路径".to_string())?
                .to_string();
            let data_value = value
                .get("data")
                .ok_or_else(|| "缺少保存文件字节数据".to_string())?;
            let data = parse_json_byte_array(data_value, "保存文件字节数据")?;
            (path, Some(data))
        }
    };

    let bytes: &[u8] = match (&owned_json_data, request.body()) {
        (Some(vec), _) => vec.as_slice(),
        (None, InvokeBody::Raw(raw)) => raw.as_slice(),
        _ => unreachable!(),
    };

    write_approved_save_file_inner(&runtime, &path_str, bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::system::fs_utils::unique_test_dir;
    use std::fs;

    #[test]
    fn normalize_default_save_filename_sanitizes_and_preserves_extension() {
        assert_eq!(
            normalize_default_save_filename("danmaku.xml", Some("xml")),
            "danmaku.xml"
        );
        assert_eq!(
            normalize_default_save_filename("bad:name/v1.bas", Some("bas")),
            "bad_name_v1.bas"
        );
        assert_eq!(
            normalize_default_save_filename("CON.json", Some("json")),
            "_CON.json"
        );
        assert_eq!(
            normalize_default_save_filename("   ", Some("prs")),
            "export.prs"
        );
    }

    #[test]
    fn normalize_save_filters_strips_dots_and_rejects_invalid_extensions() {
        let filters = normalize_save_filters(Some(vec![SaveFileFilterInput {
            description: "  BAS 文件 ".to_string(),
            extensions: vec![
                ".bas".to_string(),
                "BAS".to_string(),
                ".txt".to_string(),
                "../bad".to_string(),
                "".to_string(),
            ],
        }]));
        assert_eq!(filters.len(), 1);
        assert_eq!(filters[0].description, "BAS 文件");
        assert_eq!(filters[0].extensions, vec!["bas", "txt"]);
    }

    #[test]
    fn approved_save_file_writes_once_and_rejects_unapproved_paths() {
        let root = unique_test_dir("m7_editor_save_file_test");
        fs::create_dir_all(&root).unwrap();
        let target = root.join("export.xml");
        let target_str = target.to_string_lossy().to_string();

        let runtime = ApprovedSaveFileRuntime::default();
        assert!(write_approved_save_file_inner(&runtime, &target_str, b"<i/>").is_err());

        runtime.approve_path(&target).unwrap();
        let written = write_approved_save_file_inner(&runtime, &target_str, b"<i/>").unwrap();
        assert_eq!(written, 4);
        assert_eq!(fs::read(&target).unwrap(), b"<i/>");

        // Second write without re-approval must fail
        assert!(write_approved_save_file_inner(&runtime, &target_str, b"again").is_err());

        // Empty payload works too
        runtime.approve_path(&target).unwrap();
        assert_eq!(
            write_approved_save_file_inner(&runtime, &target_str, b"").unwrap(),
            0
        );
        assert_eq!(fs::read(&target).unwrap(), b"");

        let _ = fs::remove_dir_all(&root);
    }
}
