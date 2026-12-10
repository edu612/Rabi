use std::{
    fs::{self, Metadata, OpenOptions},
    os::windows::{
        fs::{MetadataExt, OpenOptionsExt},
        io::AsRawHandle,
    },
    path::PathBuf,
    sync::Mutex,
    time::{Duration, SystemTime},
};
use windows::Win32::{
    Foundation::HANDLE,
    Storage::FileSystem::{
        FileDispositionInfo, GetFinalPathNameByHandleW, SetFileInformationByHandle, DELETE,
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_DISPOSITION_INFO, FILE_FLAG_OPEN_REPARSE_POINT,
        FILE_READ_ATTRIBUTES, FILE_SHARE_READ, VOLUME_NAME_DOS,
    },
    System::Com::CoTaskMemFree,
    UI::Shell::{FOLDERID_LocalAppData, SHGetKnownFolderPath, KF_FLAG_DEFAULT},
};

const MIN_AGE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const MAX_ENTRIES: usize = 5000;

struct Candidate {
    path: PathBuf,
    modified: SystemTime,
    bytes: u64,
}
static CLEANUP: Mutex<()> = Mutex::new(());

#[derive(Default, serde::Serialize)]
pub struct TempSummary {
    files: usize,
    bytes: u64,
    skipped: usize,
}

fn temp_folder() -> Result<PathBuf, &'static str> {
    let base = unsafe {
        let folder = SHGetKnownFolderPath(&FOLDERID_LocalAppData, KF_FLAG_DEFAULT, None)
            .map_err(|_| "unavailable")?;
        let path = folder.to_string();
        CoTaskMemFree(Some(folder.0.cast()));
        path.map_err(|_| "unavailable")?
    };
    let root = PathBuf::from(base).join("Temp");
    let metadata = fs::symlink_metadata(&root).map_err(|_| "unavailable")?;
    if !root.is_absolute()
        || !metadata.is_dir()
        || metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0
    {
        return Err("unavailable");
    }
    root.canonicalize().map_err(|_| "unavailable")
}

fn eligible(meta: &Metadata, now: SystemTime) -> Option<SystemTime> {
    if !meta.is_file() || meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0 {
        return None;
    }
    let modified = meta.modified().ok()?;
    now.duration_since(modified)
        .ok()
        .filter(|age| *age >= MIN_AGE)
        .map(|_| modified)
}

#[tauri::command]
pub async fn boost_temporary_files() -> Result<TempSummary, &'static str> {
    tauri::async_runtime::spawn_blocking(|| {
        let _guard = CLEANUP.try_lock().map_err(|_| "busy")?;
        let root = temp_folder()?;
        let files = fs::read_dir(&root).map_err(|_| "unavailable")?;
        let now = SystemTime::now();
        let mut summary = TempSummary::default();
        for entry in files.take(MAX_ENTRIES).flatten() {
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            if let Some(modified) = eligible(&meta, now) {
                let candidate = Candidate {
                    path,
                    modified,
                    bytes: meta.len(),
                };
                if let Some(bytes) = remove_candidate(candidate, &root) {
                    summary.files += 1;
                    summary.bytes += bytes;
                } else {
                    summary.skipped += 1;
                }
            }
        }
        Ok(summary)
    })
    .await
    .map_err(|_| "unavailable")?
}

fn remove_candidate(entry: Candidate, root: &std::path::Path) -> Option<u64> {
    if entry.path.parent()? != root {
        return None;
    }
    let file = OpenOptions::new()
        .access_mode(DELETE.0 | FILE_READ_ATTRIBUTES.0)
        .share_mode(FILE_SHARE_READ.0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0)
        .open(&entry.path)
        .ok()?;
    let meta = file.metadata().ok()?;
    if eligible(&meta, SystemTime::now())? != entry.modified || meta.len() != entry.bytes {
        return None;
    }
    let handle = HANDLE(file.as_raw_handle().cast());
    let mut path = vec![0u16; 32768];
    let length = unsafe { GetFinalPathNameByHandleW(handle, &mut path, VOLUME_NAME_DOS) } as usize;
    if length == 0 || length >= path.len() {
        return None;
    }
    let resolved = PathBuf::from(String::from_utf16(&path[..length]).ok()?);
    if resolved.parent()? != root {
        return None;
    }
    let disposition = FILE_DISPOSITION_INFO { DeleteFile: true };
    unsafe {
        SetFileInformationByHandle(
            handle,
            FileDispositionInfo,
            std::ptr::from_ref(&disposition).cast(),
            std::mem::size_of_val(&disposition) as u32,
        )
        .ok()?;
    }
    Some(entry.bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::{File, FileTimes};

    fn sample(path: PathBuf) -> Candidate {
        fs::write(&path, b"rabi test").unwrap();
        File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_times(FileTimes::new().set_modified(SystemTime::now() - MIN_AGE * 2))
            .unwrap();
        let meta = fs::metadata(&path).unwrap();
        Candidate {
            path,
            modified: meta.modified().unwrap(),
            bytes: meta.len(),
        }
    }

    #[test]
    fn only_old_unchanged_top_level_files_are_removed() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        let valid = sample(root.join("old.tmp"));
        let changed = sample(root.join("changed.tmp"));
        fs::write(&changed.path, b"file was updated").unwrap();
        let sub = root.join("sub");
        fs::create_dir(&sub).unwrap();
        let nested = sample(sub.join("nested.tmp"));
        assert_eq!(remove_candidate(valid, &root), Some(9));
        assert_eq!(remove_candidate(changed, &root), None);
        assert_eq!(remove_candidate(nested, &root), None);
        assert!(!root.join("old.tmp").exists());
        assert!(root.join("changed.tmp").exists());
        assert!(sub.join("nested.tmp").exists());
    }
}
