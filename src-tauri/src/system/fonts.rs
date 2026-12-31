use std::collections::HashSet;
#[cfg(target_os = "macos")]
use std::{sync::mpsc, time::Duration};

use tauri::AppHandle;

fn normalize_font_families(raw: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut seen = HashSet::<String>::new();
    let mut families = Vec::<String>::new();

    for entry in raw {
        let trimmed = entry.trim();
        if trimmed.is_empty() || trimmed.starts_with('.') || trimmed.starts_with('@') {
            continue;
        }
        let key = trimmed.to_lowercase();
        if seen.insert(key) {
            families.push(trimmed.to_string());
        }
    }

    families.sort_by(|left, right| {
        left.to_lowercase()
            .cmp(&right.to_lowercase())
            .then_with(|| left.cmp(right))
    });
    families
}

#[cfg(windows)]
fn list_windows_local_fonts() -> Result<Vec<String>, String> {
    use windows::core::{w, BOOL, HSTRING};
    use windows::Win32::Globalization::GetUserDefaultLocaleName;
    use windows::Win32::Graphics::DirectWrite::{
        DWriteCreateFactory, IDWriteFactory, IDWriteFontCollection, IDWriteLocalizedStrings,
        DWRITE_FACTORY_TYPE_SHARED,
    };

    const LOCALE_NAME_MAX_LENGTH: usize = 85;

    unsafe fn read_localized_string(
        names: &IDWriteLocalizedStrings,
        index: u32,
    ) -> Option<String> {
        let len = names.GetStringLength(index).ok()? as usize;
        if len == 0 {
            return None;
        }
        let mut buffer = vec![0u16; len + 1];
        names.GetString(index, &mut buffer).ok()?;
        let value = String::from_utf16_lossy(&buffer[..len]);
        let trimmed = value.trim();
        (!trimmed.is_empty()).then(|| trimmed.to_string())
    }

    unsafe fn pick_family_name(
        names: &IDWriteLocalizedStrings,
        user_locale: Option<&HSTRING>,
    ) -> Option<String> {
        let mut index = 0u32;
        let mut exists = BOOL(0);

        if names.FindLocaleName(w!("en-us"), &mut index, &mut exists).is_ok() && exists.as_bool() {
            if let Some(name) = read_localized_string(names, index) {
                return Some(name);
            }
        }

        if let Some(locale) = user_locale {
            exists = BOOL(0);
            if names.FindLocaleName(locale, &mut index, &mut exists).is_ok() && exists.as_bool() {
                if let Some(name) = read_localized_string(names, index) {
                    return Some(name);
                }
            }
        }

        if names.GetCount() > 0 {
            return read_localized_string(names, 0);
        }

        None
    }

    unsafe {
        let factory: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)
            .map_err(|error| format!("初始化 DirectWrite 工厂失败: {error}"))?;
        let mut collection: Option<IDWriteFontCollection> = None;
        factory
            .GetSystemFontCollection(&mut collection, false)
            .map_err(|error| format!("读取系统字体集合失败: {error}"))?;
        let collection = collection.ok_or_else(|| "系统字体集合为空".to_string())?;

        let mut locale_buf = [0u16; LOCALE_NAME_MAX_LENGTH];
        let locale_len = GetUserDefaultLocaleName(&mut locale_buf);
        let user_locale = if locale_len > 1 {
            let end = (locale_len as usize)
                .saturating_sub(1)
                .min(locale_buf.len());
            let locale_text = String::from_utf16_lossy(&locale_buf[..end]);
            let trimmed = locale_text.trim();
            (!trimmed.is_empty()).then(|| HSTRING::from(trimmed))
        } else {
            None
        };

        let count = collection.GetFontFamilyCount();
        let mut raw_families = Vec::with_capacity(count as usize);
        for family_index in 0..count {
            let Ok(family) = collection.GetFontFamily(family_index) else {
                continue;
            };
            let Ok(names) = family.GetFamilyNames() else {
                continue;
            };
            if let Some(name) = pick_family_name(&names, user_locale.as_ref()) {
                raw_families.push(name);
            }
        }

        Ok(normalize_font_families(raw_families))
    }
}

#[cfg(target_os = "macos")]
fn list_macos_local_fonts_on_main_thread() -> Result<Vec<String>, String> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::NSFontManager;

    let Some(mtm) = MainThreadMarker::new() else {
        return Err("macOS 字体枚举必须在主线程调用".to_string());
    };

    let font_manager = NSFontManager::sharedFontManager(mtm);
    let families = font_manager.availableFontFamilies();
    let count = families.count();
    let mut raw_families = Vec::with_capacity(count);
    for index in 0..count {
        raw_families.push(families.objectAtIndex(index).to_string());
    }

    Ok(normalize_font_families(raw_families))
}

#[cfg(not(any(windows, target_os = "macos")))]
fn list_linux_local_fonts() -> Result<Vec<String>, String> {
    use std::process::Command;

    let output = Command::new("fc-list")
        .args([":", "family"])
        .output()
        .map_err(|error| format!("调用 fc-list 获取系统字体失败: {error}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("fc-list 执行失败: {}", stderr.trim()));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let raw_families = stdout
        .lines()
        .flat_map(|line| line.split(','))
        .map(str::to_string);

    Ok(normalize_font_families(raw_families))
}

#[tauri::command]
pub(crate) async fn list_local_fonts(app: AppHandle) -> Result<Vec<String>, String> {
    #[cfg(windows)]
    {
        let _ = app;
        tauri::async_runtime::spawn_blocking(list_windows_local_fonts)
            .await
            .map_err(|error| format!("读取本地字体任务失败: {error}"))?
    }

    #[cfg(target_os = "macos")]
    {
        let (sender, receiver) = mpsc::sync_channel(1);
        app.run_on_main_thread(move || {
            let _ = sender.send(list_macos_local_fonts_on_main_thread());
        })
        .map_err(|error| format!("调度 macOS 字体枚举失败: {error}"))?;

        tauri::async_runtime::spawn_blocking(move || {
            receiver.recv_timeout(Duration::from_secs(15))
        })
        .await
        .map_err(|error| format!("等待 macOS 字体枚举失败: {error}"))?
        .map_err(|error| format!("等待 macOS 字体枚举超时或失败: {error}"))?
    }

    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = app;
        tauri::async_runtime::spawn_blocking(list_linux_local_fonts)
            .await
            .map_err(|error| format!("读取本地字体任务失败: {error}"))?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_font_families_trims_filters_hidden_and_deduplicates() {
        let input = vec![
            "  Microsoft YaHei  ".to_string(),
            "microsoft yahei".to_string(),
            ".AppleSystemUIFont".to_string(),
            "@SimSun".to_string(),
            "".to_string(),
            "   ".to_string(),
            "Arial".to_string(),
            "KaiTi".to_string(),
        ];

        assert_eq!(
            normalize_font_families(input),
            vec![
                "Arial".to_string(),
                "KaiTi".to_string(),
                "Microsoft YaHei".to_string(),
            ]
        );
    }

    #[cfg(windows)]
    #[test]
    fn list_windows_local_fonts_returns_system_families() {
        let families = list_windows_local_fonts().expect("DirectWrite enumeration should succeed");
        assert!(
            !families.is_empty(),
            "expected at least one installed font family on Windows"
        );
        assert!(
            families.iter().all(|name| !name.starts_with('.') && !name.starts_with('@')),
            "hidden or vertical font names should be filtered out"
        );
    }
}
