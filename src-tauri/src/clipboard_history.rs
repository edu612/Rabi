use base64::Engine;
use serde::Serialize;
use std::{io::Cursor, path::PathBuf};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;
use windows::core::w;
use windows::Win32::System::DataExchange::{
    GetClipboardSequenceNumber, IsClipboardFormatAvailable, RegisterClipboardFormatW,
};

const MAX_PIXELS: u64 = 8_000_000;
const MAX_TEXT_BYTES: usize = 40_000;

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum Entry {
    Text { text: String },
    Image { id: String, preview: String },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    sequence: u32,
    entry: Option<Entry>,
}

fn dir(app: &AppHandle) -> Result<PathBuf, &'static str> {
    app.path()
        .app_local_data_dir()
        .map_err(|_| "storage")
        .map(|p| p.join("clipboard-history"))
}

fn valid_image_id(id: &str) -> bool {
    id.len() == 64
        && id
            .bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

#[tauri::command]
pub async fn clipboard_history_read(
    window: WebviewWindow,
    app: AppHandle,
    previous: Option<u32>,
) -> Result<Snapshot, &'static str> {
    if window.label() != "main" {
        return Err("unavailable");
    }
    tauri::async_runtime::spawn_blocking(move || {
        let sequence = unsafe { GetClipboardSequenceNumber() };
        let mut result = Snapshot {
            sequence,
            entry: None,
        };
        // Starting to listen must not import whatever was already on the clipboard.
        if previous.is_none_or(|old| old == sequence) || sequence == 0 {
            return Ok(result);
        }
        let exclusion =
            unsafe { RegisterClipboardFormatW(w!("ExcludeClipboardContentFromMonitorProcessing")) };
        if exclusion != 0 && unsafe { IsClipboardFormatAvailable(exclusion) }.is_ok() {
            return Ok(result);
        }

        if let Ok(image) = app.clipboard().read_image() {
            let (width, height) = (image.width(), image.height());
            if u64::from(width) * u64::from(height) > MAX_PIXELS {
                return Ok(result);
            }
            let pixels =
                image::RgbaImage::from_raw(width, height, image.rgba().to_vec()).ok_or("image")?;
            if unsafe { GetClipboardSequenceNumber() } != sequence {
                return Ok(Snapshot {
                    sequence: previous.unwrap_or(sequence),
                    entry: None,
                });
            }
            let image = image::DynamicImage::ImageRgba8(pixels);
            let mut bytes = Cursor::new(Vec::new());
            image
                .write_to(&mut bytes, image::ImageFormat::Png)
                .map_err(|_| "image")?;
            let digest = ring::digest::digest(&ring::digest::SHA256, bytes.get_ref());
            let id: String = digest
                .as_ref()
                .iter()
                .map(|byte| format!("{byte:02x}"))
                .collect();
            let folder = dir(&app)?;
            std::fs::create_dir_all(&folder).map_err(|_| "storage")?;
            let path = folder.join(format!("{id}.png"));
            if !path.exists() {
                std::fs::write(path, bytes.into_inner()).map_err(|_| "storage")?;
            }
            let mut preview = Cursor::new(Vec::new());
            image
                .thumbnail(112, 84)
                .write_to(&mut preview, image::ImageFormat::Png)
                .map_err(|_| "image")?;
            let data = base64::engine::general_purpose::STANDARD.encode(preview.into_inner());
            result.entry = Some(Entry::Image {
                id,
                preview: format!("data:image/png;base64,{data}"),
            });
            return Ok(result);
        }

        if let Ok(text) = app.clipboard().read_text() {
            if unsafe { GetClipboardSequenceNumber() } == sequence
                && !text.trim().is_empty()
                && text.len() <= MAX_TEXT_BYTES
            {
                result.entry = Some(Entry::Text { text });
            }
        }
        Ok(result)
    })
    .await
    .map_err(|_| "storage")?
}

#[tauri::command]
pub async fn clipboard_history_use_image(
    window: WebviewWindow,
    app: AppHandle,
    id: String,
    to_shelf: bool,
) -> Result<Option<String>, &'static str> {
    if window.label() != "main" || !valid_image_id(&id) {
        return Err("image");
    }
    tauri::async_runtime::spawn_blocking(move || {
        let source = dir(&app)?.join(format!("{id}.png"));
        if to_shelf {
            let shelf = app
                .path()
                .app_cache_dir()
                .map_err(|_| "storage")?
                .join("shelf");
            std::fs::create_dir_all(&shelf).map_err(|_| "storage")?;
            let path = shelf.join(format!("Rabi-{id}.png"));
            if !path.exists() {
                std::fs::copy(source, &path).map_err(|_| "storage")?;
            }
            return Ok(Some(path.to_string_lossy().into_owned()));
        }
        let pixels = image::open(source).map_err(|_| "image")?.into_rgba8();
        let (width, height) = pixels.dimensions();
        app.clipboard()
            .write_image(&tauri::image::Image::new_owned(
                pixels.into_raw(),
                width,
                height,
            ))
            .map_err(|_| "image")?;
        Ok(None)
    })
    .await
    .map_err(|_| "storage")?
}

#[tauri::command]
pub async fn clipboard_history_prune(window: WebviewWindow, app: AppHandle, keep: Vec<String>) {
    if window.label() != "main" {
        return;
    }
    let _ = tauri::async_runtime::spawn_blocking(move || {
        let Ok(folder) = dir(&app) else {
            return;
        };
        let Ok(files) = std::fs::read_dir(folder) else {
            return;
        };
        for file in files.flatten() {
            let name = file.file_name();
            let Some(id) = name.to_str().and_then(|name| name.strip_suffix(".png")) else {
                continue;
            };
            if valid_image_id(id) && !keep.iter().any(|saved| saved == id) {
                let _ = std::fs::remove_file(file.path());
            }
        }
    })
    .await;
}
