use std::{
    collections::{HashMap, VecDeque},
    ffi::OsString,
    fs,
    os::windows::{ffi::OsStringExt, fs::OpenOptionsExt},
    path::{Component, Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, RecvTimeoutError, SyncSender},
        Mutex,
    },
    time::{Duration, Instant, UNIX_EPOCH},
};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use windows::{
    core::HSTRING,
    Win32::{
        Foundation::CloseHandle,
        Storage::FileSystem::{
            CreateFileW, ReadDirectoryChangesW, FILE_ACTION_ADDED, FILE_ACTION_RENAMED_NEW_NAME,
            FILE_FLAG_BACKUP_SEMANTICS, FILE_LIST_DIRECTORY, FILE_NOTIFY_CHANGE_FILE_NAME,
            FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
        },
    },
};

const MAX_RECENT: usize = 12;
const RETRY: Duration = Duration::from_millis(800);
const TIMEOUT: Duration = Duration::from_secs(120);
static WATCHING: AtomicBool = AtomicBool::new(false);
static RECENT: Mutex<VecDeque<Download>> = Mutex::new(VecDeque::new());

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Download {
    path: PathBuf,
    name: String,
    bytes: u64,
    modified_at: u64,
}

#[derive(Serialize)]
pub struct DownloadStatus {
    available: bool,
    items: Vec<Download>,
}

#[tauri::command]
pub fn recent_downloads(app: AppHandle) -> DownloadStatus {
    let items = if enabled(&app) {
        RECENT.lock().map_or_else(
            |_| Vec::new(),
            |recent| {
                recent
                    .iter()
                    .filter(|item| item.path.is_file())
                    .cloned()
                    .collect()
            },
        )
    } else {
        Vec::new()
    };
    DownloadStatus {
        available: WATCHING.load(Ordering::Relaxed),
        items,
    }
}

fn enabled(app: &AppHandle) -> bool {
    crate::utils::get_setting_str(app, "bloom-download-notices").as_deref() != Some("false")
}

fn candidate(name: &Path) -> bool {
    let mut components = name.components();
    if !matches!(components.next(), Some(Component::Normal(_))) || components.next().is_some() {
        return false;
    }
    let filename = name.to_string_lossy().to_ascii_lowercase();
    !filename.starts_with('.')
        && !matches!(filename.as_str(), "desktop.ini" | "thumbs.db")
        && ![
            ".crdownload",
            ".part",
            ".partial",
            ".download",
            ".tmp",
            ".opdownload",
            ".filepart",
        ]
        .iter()
        .any(|ext| filename.ends_with(ext))
}

fn completed_file(path: &Path) -> Option<(u64, u64)> {
    let metadata = fs::symlink_metadata(path).ok()?;
    if !metadata.is_file() || metadata.len() == 0 {
        return None;
    }
    // Opening without write sharing rejects a file that another process is
    // still writing. Also check for browsers' zero-byte destination placeholders.
    let _file = fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ.0)
        .open(path)
        .ok()?;
    if [".part", ".crdownload", ".partial"].iter().any(|suffix| {
        let mut name = path.as_os_str().to_os_string();
        name.push(suffix);
        Path::new(&name).exists()
    }) {
        return None;
    }
    let modified = metadata.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
    Some((metadata.len(), modified.as_millis() as u64))
}

fn queue_names(directory: &Path, buffer: &[u8], events: &SyncSender<PathBuf>) {
    let mut offset = 0;
    while let Some(header) = buffer.get(offset..offset + 12) {
        let next = u32::from_le_bytes(header[0..4].try_into().unwrap()) as usize;
        let action = u32::from_le_bytes(header[4..8].try_into().unwrap());
        let len = u32::from_le_bytes(header[8..12].try_into().unwrap()) as usize;
        if (action == FILE_ACTION_ADDED.0 || action == FILE_ACTION_RENAMED_NEW_NAME.0)
            && len.is_multiple_of(2)
        {
            if let Some(encoded) = buffer.get(offset + 12..offset + 12 + len) {
                let words: Vec<u16> = encoded
                    .chunks_exact(2)
                    .map(|chunk| u16::from_le_bytes([chunk[0], chunk[1]]))
                    .collect();
                let name = OsString::from_wide(&words);
                if candidate(Path::new(&name)) {
                    let _ = events.try_send(directory.join(name));
                }
            }
        }
        if next < 12 || next > buffer.len() - offset {
            break;
        }
        offset += next;
    }
}

fn watch(directory: PathBuf, app: AppHandle, events: SyncSender<PathBuf>) {
    unsafe {
        let Ok(handle) = CreateFileW(
            &HSTRING::from(directory.as_os_str()),
            FILE_LIST_DIRECTORY.0,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            None,
            OPEN_EXISTING,
            FILE_FLAG_BACKUP_SEMANTICS,
            None,
        ) else {
            return;
        };
        WATCHING.store(true, Ordering::Relaxed);
        let _ = app.emit("rabi-download-watcher", true);
        let mut buffer = [0u32; 2048];
        loop {
            let mut bytes = 0;
            if ReadDirectoryChangesW(
                handle,
                buffer.as_mut_ptr().cast(),
                std::mem::size_of_val(&buffer) as u32,
                false,
                FILE_NOTIFY_CHANGE_FILE_NAME,
                Some(&mut bytes),
                None,
                None,
            )
            .is_err()
            {
                break;
            }
            if enabled(&app) && (bytes as usize) <= std::mem::size_of_val(&buffer) {
                let raw = std::slice::from_raw_parts(buffer.as_ptr().cast::<u8>(), bytes as usize);
                queue_names(&directory, raw, &events);
            }
        }
        let _ = CloseHandle(handle);
        WATCHING.store(false, Ordering::Relaxed);
        let _ = app.emit("rabi-download-watcher", false);
    }
}

struct Pending {
    expires: Instant,
    previous: Option<(u64, u64)>,
}

fn dispatch(app: AppHandle, incoming: Receiver<PathBuf>) {
    let mut pending: HashMap<PathBuf, Pending> = HashMap::new();
    let mut next_probe = Instant::now();
    let mut disconnected = false;
    loop {
        if pending.is_empty() && disconnected {
            return;
        }
        let event = if pending.is_empty() {
            incoming.recv().map_err(|_| RecvTimeoutError::Disconnected)
        } else if disconnected {
            std::thread::sleep(next_probe.saturating_duration_since(Instant::now()));
            Err(RecvTimeoutError::Timeout)
        } else {
            incoming.recv_timeout(next_probe.saturating_duration_since(Instant::now()))
        };
        match event {
            Ok(path) if pending.len() < 64 => {
                if pending.is_empty() {
                    next_probe = Instant::now() + RETRY;
                }
                pending.entry(path).or_insert(Pending {
                    expires: Instant::now() + TIMEOUT,
                    previous: None,
                });
            }
            Err(RecvTimeoutError::Disconnected) => disconnected = true,
            _ => {}
        }
        if Instant::now() >= next_probe {
            let now = Instant::now();
            next_probe = now + RETRY;
            pending.retain(|path, file| {
                if now >= file.expires || !enabled(&app) {
                    return false;
                }
                let signature = completed_file(path);
                if signature != file.previous || signature.is_none() {
                    file.previous = signature;
                    return true;
                }
                let Some((bytes, modified_at)) = signature else {
                    return true;
                };
                let item = Download {
                    path: path.clone(),
                    name: path
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned(),
                    bytes,
                    modified_at,
                };
                if let Ok(mut recent) = RECENT.lock() {
                    if !recent
                        .iter()
                        .any(|old| old.path == item.path && old.modified_at == modified_at)
                    {
                        recent.retain(|old| old.path != item.path);
                        recent.push_front(item.clone());
                        recent.truncate(MAX_RECENT);
                        let _ = app.emit_to("main", "rabi-download-ready", item);
                    }
                }
                false
            });
        }
    }
}

pub fn start(app: AppHandle) {
    let Ok(directory) = app.path().download_dir() else {
        return;
    };
    let (send, receive) = mpsc::sync_channel(128);
    let listener = app.clone();
    std::thread::spawn(move || watch(directory, listener, send));
    std::thread::spawn(move || dispatch(app, receive));
}

#[cfg(test)]
mod tests {
    use super::{candidate, completed_file};
    use std::{fs::File, io::Write, path::Path};

    #[test]
    fn only_final_top_level_names_qualify() {
        assert!(candidate(Path::new("Captura 01.png")));
        for name in [
            "a.png.crdownload",
            "a.part",
            "desktop.ini",
            "../a.zip",
            "x/a.zip",
        ] {
            assert!(!candidate(Path::new(name)));
        }
    }

    #[test]
    fn a_download_is_ready_after_the_writer_and_partial_file_are_gone() {
        let directory = tempfile::tempdir().unwrap();
        let complete = directory.path().join("example.pdf");
        let partial = directory.path().join("example.pdf.part");
        let mut writer = File::create(&complete).unwrap();
        writer.write_all(b"example").unwrap();
        assert!(completed_file(&complete).is_none());
        drop(writer);
        File::create(&partial).unwrap();
        assert!(completed_file(&complete).is_none());
        std::fs::remove_file(&partial).unwrap();
        assert_eq!(completed_file(&complete).map(|value| value.0), Some(7));
    }
}
