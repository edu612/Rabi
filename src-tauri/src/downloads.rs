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
            CreateFileW, ReadDirectoryChangesW, FILE_ACTION_ADDED, FILE_ACTION_MODIFIED,
            FILE_ACTION_RENAMED_NEW_NAME, FILE_FLAG_BACKUP_SEMANTICS, FILE_LIST_DIRECTORY,
            FILE_NOTIFY_CHANGE_FILE_NAME, FILE_NOTIFY_CHANGE_LAST_WRITE, FILE_NOTIFY_CHANGE_SIZE,
            FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
        },
    },
};

const MAX_RECENT: usize = 12;
const RETRY: Duration = Duration::from_millis(800);
const TIMEOUT: Duration = Duration::from_secs(120);
const FALLBACK_INTERVAL: Duration = Duration::from_secs(8);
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
pub async fn recent_downloads(app: AppHandle) -> DownloadStatus {
    let items = if enabled(&app) {
        let recent: Vec<_> = RECENT
            .lock()
            .map(|recent| recent.iter().cloned().collect())
            .unwrap_or_default();
        tauri::async_runtime::spawn_blocking(move || {
            recent
                .into_iter()
                .filter(|item| item.path.is_file())
                .collect()
        })
        .await
        .unwrap_or_default()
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
    file_signature(&metadata)
}

fn file_signature(metadata: &fs::Metadata) -> Option<(u64, u64)> {
    let modified = metadata.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
    Some((metadata.len(), modified.as_millis() as u64))
}

fn queue_names(directory: &Path, buffer: &[u8], events: &SyncSender<PathBuf>) {
    let mut offset = 0;
    while let Some(header) = buffer.get(offset..offset + 12) {
        let next = u32::from_le_bytes(header[0..4].try_into().unwrap()) as usize;
        let action = u32::from_le_bytes(header[4..8].try_into().unwrap());
        let len = u32::from_le_bytes(header[8..12].try_into().unwrap()) as usize;
        if (action == FILE_ACTION_ADDED.0
            || action == FILE_ACTION_RENAMED_NEW_NAME.0
            || action == FILE_ACTION_MODIFIED.0)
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

fn set_watching(app: &AppHandle, available: bool) {
    if WATCHING.swap(available, Ordering::Relaxed) != available {
        let _ = app.emit("rabi-download-watcher", available);
    }
}

fn watch(directory: &Path, app: &AppHandle, events: &SyncSender<PathBuf>) {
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
        set_watching(app, true);
        let mut buffer = [0u32; 2048];
        loop {
            let mut bytes = 0;
            if ReadDirectoryChangesW(
                handle,
                buffer.as_mut_ptr().cast(),
                std::mem::size_of_val(&buffer) as u32,
                false,
                FILE_NOTIFY_CHANGE_FILE_NAME
                    | FILE_NOTIFY_CHANGE_LAST_WRITE
                    | FILE_NOTIFY_CHANGE_SIZE,
                Some(&mut bytes),
                None,
                None,
            )
            .is_err()
            {
                break;
            }
            if enabled(app) && (bytes as usize) <= std::mem::size_of_val(&buffer) {
                let raw = std::slice::from_raw_parts(buffer.as_ptr().cast::<u8>(), bytes as usize);
                queue_names(directory, raw, events);
            }
        }
        let _ = CloseHandle(handle);
    }
}

type FolderSnapshot = HashMap<PathBuf, (u64, u64)>;

fn snapshot(directory: &Path) -> std::io::Result<FolderSnapshot> {
    let mut files = HashMap::new();
    for entry in fs::read_dir(directory)?.flatten() {
        if !candidate(Path::new(&entry.file_name())) {
            continue;
        }
        if let Ok(metadata) = entry.metadata() {
            if metadata.is_file() {
                if let Some(signature) = file_signature(&metadata) {
                    files.insert(entry.path(), signature);
                }
            }
        }
    }
    Ok(files)
}

// Redirected folders can be readable even when their provider doesn't support
// change notifications. Seed from existing files so old downloads stay quiet.
fn poll_folder(directory: &Path, app: &AppHandle, events: &SyncSender<PathBuf>) {
    let mut previous = None;
    while !crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
        if !enabled(app) {
            previous = None;
        } else {
            match snapshot(directory) {
                Ok(current) => {
                    set_watching(app, true);
                    if let Some(before) = &previous {
                        queue_changed_files(before, &current, events);
                    }
                    previous = Some(current);
                }
                Err(_) => set_watching(app, false),
            }
        }
        std::thread::sleep(FALLBACK_INTERVAL);
    }
}

fn queue_changed_files(
    before: &FolderSnapshot,
    now: &FolderSnapshot,
    events: &SyncSender<PathBuf>,
) {
    for (path, signature) in now {
        if before.get(path) != Some(signature) {
            let _ = events.try_send(path.clone());
        }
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
                let added = RECENT.lock().is_ok_and(|mut recent| {
                    if recent.iter().any(|old| {
                        old.path == item.path
                            && old.modified_at == modified_at
                            && old.bytes == bytes
                    }) {
                        return false;
                    }
                    recent.retain(|old| old.path != item.path);
                    recent.push_front(item.clone());
                    recent.truncate(MAX_RECENT);
                    true
                });
                if added {
                    let _ = app.emit_to("main", "rabi-download-ready", item);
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
    std::thread::spawn(move || {
        watch(&directory, &listener, &send);
        poll_folder(&directory, &listener, &send);
    });
    std::thread::spawn(move || dispatch(app, receive));
}

#[cfg(test)]
mod tests {
    use super::{candidate, completed_file, queue_changed_files, queue_names, snapshot};
    use std::{fs::File, io::Write, path::Path, sync::mpsc::sync_channel};
    use windows::Win32::Storage::FileSystem::FILE_ACTION_MODIFIED;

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

    #[test]
    fn saving_over_an_existing_capture_queues_the_modified_file() {
        let name = "Captura.png";
        let encoded: Vec<u8> = name.encode_utf16().flat_map(u16::to_le_bytes).collect();
        let mut record = vec![0; 4];
        record.extend(FILE_ACTION_MODIFIED.0.to_le_bytes());
        record.extend((encoded.len() as u32).to_le_bytes());
        record.extend(encoded);
        let (send, receive) = sync_channel(4);
        let directory = Path::new("Downloads");
        queue_names(directory, &record, &send);
        assert_eq!(receive.try_recv().unwrap(), directory.join(name));
    }

    #[test]
    fn polling_notices_new_and_replaced_files_without_alerting_for_old_files() {
        let directory = tempfile::tempdir().unwrap();
        let unchanged = directory.path().join("old.pdf");
        let replaced = directory.path().join("capture.png");
        let added = directory.path().join("new.pdf");
        std::fs::write(&unchanged, b"existing").unwrap();
        std::fs::write(&replaced, b"older").unwrap();
        let before = snapshot(directory.path()).unwrap();
        std::fs::write(&replaced, b"new capture").unwrap();
        std::fs::write(&added, b"new").unwrap();
        std::fs::write(directory.path().join("still.part"), b"unfinished").unwrap();
        let after = snapshot(directory.path()).unwrap();
        let (send, receive) = sync_channel(4);
        queue_changed_files(&before, &after, &send);
        let found: std::collections::HashSet<_> = receive.try_iter().collect();
        assert_eq!(found, [replaced, added].into());
    }
}
