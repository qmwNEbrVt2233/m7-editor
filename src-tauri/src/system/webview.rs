use tauri::WebviewWindow;

#[cfg(windows)]
fn collect_app_origins(window: &WebviewWindow) -> Vec<String> {
    let mut origins = vec![
        "http://tauri.localhost".to_string(),
        "https://tauri.localhost".to_string(),
    ];

    if let Ok(url) = window.url() {
        let scheme = url.scheme();
        if (scheme == "http" || scheme == "https") && url.host_str().is_some() {
            let origin = url.origin().ascii_serialization();
            if origin != "null" && !origins.iter().any(|item| item.eq_ignore_ascii_case(&origin)) {
                origins.push(origin);
            }
        }
    }

    origins
}

#[cfg(windows)]
pub(crate) fn configure_webview_permissions(window: &WebviewWindow) {
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2Profile4, ICoreWebView2_13, COREWEBVIEW2_PERMISSION_KIND,
            COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ,
            COREWEBVIEW2_PERMISSION_KIND_FILE_READ_WRITE,
            COREWEBVIEW2_PERMISSION_KIND_LOCAL_FONTS,
            COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS,
            COREWEBVIEW2_PERMISSION_STATE_ALLOW,
        },
        PermissionRequestedEventHandler, SetPermissionStateCompletedHandler,
    };
    use windows::core::{Interface, HSTRING};

    const AUTO_ALLOW_KINDS: [COREWEBVIEW2_PERMISSION_KIND; 4] = [
        COREWEBVIEW2_PERMISSION_KIND_LOCAL_FONTS,
        COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS,
        COREWEBVIEW2_PERMISSION_KIND_FILE_READ_WRITE,
        COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ,
    ];

    let origins = collect_app_origins(window);

    let _ = window.with_webview(move |platform_webview| unsafe {
        let Ok(core) = platform_webview.controller().CoreWebView2() else {
            return;
        };

        let mut token: i64 = 0;
        let handler = PermissionRequestedEventHandler::create(Box::new(|_, args| {
            let Some(args) = args else {
                return Ok(());
            };
            let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
            args.PermissionKind(&mut kind)?;
            if AUTO_ALLOW_KINDS.contains(&kind) {
                args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
            }
            Ok(())
        }));
        let _ = core.add_PermissionRequested(&handler, &mut token);

        if let Ok(core13) = core.cast::<ICoreWebView2_13>() {
            if let Ok(profile4) = core13
                .Profile()
                .and_then(|profile| profile.cast::<ICoreWebView2Profile4>())
            {
                for origin in &origins {
                    let origin_h = HSTRING::from(origin);
                    for kind in AUTO_ALLOW_KINDS {
                        let done = SetPermissionStateCompletedHandler::create(Box::new(|_| Ok(())));
                        let _ = profile4.SetPermissionState(
                            kind,
                            &origin_h,
                            COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                            &done,
                        );
                    }
                }
            }
        }
    });
}

#[cfg(not(windows))]
pub(crate) fn configure_webview_permissions(window: &WebviewWindow) {
    let _ = window;
}
