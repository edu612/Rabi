use std::path::Path;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;
use windows::{
    core::BOOL,
    Win32::{
        Foundation::{HWND, LPARAM},
        UI::WindowsAndMessaging::{
            EnumWindows, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible,
            SetForegroundWindow, ShowWindowAsync, SW_MINIMIZE, SW_RESTORE,
        },
    },
};

#[derive(Clone, Deserialize, Serialize)]
pub struct WorkWindow {
    title: String,
    path: String,
    window_id: Option<String>,
    pid: Option<u32>,
}

fn same_window(current: &WorkWindow, saved: &WorkWindow) -> bool {
    saved.window_id.is_some()
        && saved.window_id == current.window_id
        && saved.pid == current.pid
        && saved.path.eq_ignore_ascii_case(&current.path)
}

pub fn start_shortcut(app: AppHandle) {
    use windows::Win32::UI::{
        Input::KeyboardAndMouse::{RegisterHotKey, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT},
        WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY},
    };
    std::thread::spawn(move || unsafe {
        if RegisterHotKey(
            None,
            1,
            MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT,
            u32::from(b'M'),
        )
        .is_err()
        {
            return;
        }
        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).0 > 0 {
            if message.message == WM_HOTKEY
                && !crate::state::CURRENT_FOREGROUND_FULLSCREEN
                    .load(std::sync::atomic::Ordering::Relaxed)
            {
                let _ = app.emit_to("main", "rabi-workspace-shortcut", ());
            }
        }
    });
}

fn windows() -> Vec<(HWND, WorkWindow)> {
    unsafe extern "system" fn visit(hwnd: HWND, data: LPARAM) -> BOOL {
        let list = &mut *(data.0 as *mut Vec<(HWND, WorkWindow)>);
        if list.len() >= 40 {
            return false.into();
        }
        if !IsWindowVisible(hwnd).as_bool() {
            return true.into();
        }
        let mut text = [0u16; 256];
        let len = GetWindowTextW(hwnd, &mut text);
        if len == 0 {
            return true.into();
        }
        let mut pid = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid != std::process::id() {
            if let Some(path) = crate::commands::process_image_path(pid) {
                let title = String::from_utf16_lossy(&text[..len as usize]);
                if !matches!(
                    title.as_str(),
                    "Program Manager" | "Windows Input Experience"
                ) {
                    list.push((
                        hwnd,
                        WorkWindow {
                            title,
                            path,
                            window_id: Some((hwnd.0 as isize).to_string()),
                            pid: Some(pid),
                        },
                    ));
                }
            }
        }
        true.into()
    }
    let mut matches = Vec::new();
    unsafe {
        let _ = EnumWindows(Some(visit), LPARAM(&mut matches as *mut _ as isize));
    }
    matches
}

#[tauri::command]
pub async fn workspace_windows(window: WebviewWindow) -> Result<Vec<WorkWindow>, String> {
    if window.label() != "main" {
        return Err("unavailable".into());
    }
    Ok(windows().into_iter().map(|(_, item)| item).collect())
}

#[tauri::command]
pub async fn workspace_park(
    window: WebviewWindow,
    items: Vec<WorkWindow>,
) -> Result<usize, String> {
    if window.label() != "main" || items.len() > 40 {
        return Err("unavailable".into());
    }
    Ok(windows()
        .into_iter()
        .filter(|(_, current)| items.iter().any(|item| same_window(current, item)))
        .filter(|(hwnd, _)| unsafe {
            IsIconic(*hwnd).as_bool() || ShowWindowAsync(*hwnd, SW_MINIMIZE).as_bool()
        })
        .count())
}

#[tauri::command]
pub async fn workspace_reopen(window: WebviewWindow, item: WorkWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("unavailable".into());
    }
    let open = windows();
    if let Some((hwnd, _)) = open
        .iter()
        .find(|(_, entry)| same_window(entry, &item))
        .or_else(|| {
            open.iter().find(|(_, entry)| {
                entry.title == item.title && entry.path.eq_ignore_ascii_case(&item.path)
            })
        })
        .or_else(|| {
            open.iter()
                .find(|(_, entry)| entry.path.eq_ignore_ascii_case(&item.path))
        })
    {
        unsafe {
            if IsIconic(*hwnd).as_bool() {
                let _ = ShowWindowAsync(*hwnd, SW_RESTORE);
            }
            let _ = SetForegroundWindow(*hwnd);
        }
        return Ok(());
    }
    let path = Path::new(&item.path);
    if !path.is_absolute()
        || !path.is_file()
        || !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
    {
        return Err("unavailable".into());
    }
    tauri_plugin_opener::open_path(&item.path, None::<&str>).map_err(|_| "unavailable".into())
}

#[tauri::command]
pub async fn shelf_capture_image(window: WebviewWindow, app: AppHandle) -> Result<String, String> {
    if window.label() != "main" {
        return Err("unavailable".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let image = app.clipboard().read_image().map_err(|_| "image")?;
        if u64::from(image.width()) * u64::from(image.height()) > 24_000_000 {
            return Err("image");
        }
        let pixels =
            image::RgbaImage::from_raw(image.width(), image.height(), image.rgba().to_vec())
                .ok_or("image")?;
        let dir = app
            .path()
            .app_cache_dir()
            .map_err(|_| "storage")?
            .join("shelf");
        std::fs::create_dir_all(&dir).map_err(|_| "storage")?;
        let path = dir.join(format!("Rabi-{}.png", uuid::Uuid::new_v4()));
        pixels.save(&path).map_err(|_| "storage")?;
        Ok(path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|_| "storage")?
    .map_err(str::to_owned)
}
