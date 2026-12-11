use serde::Serialize;
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{ERROR_NO_MORE_ITEMS, ERROR_SUCCESS};
use windows::Win32::System::Registry::{
    RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_READ,
    RRF_RT_REG_QWORD,
};

struct Key(HKEY);

impl Drop for Key {
    fn drop(&mut self) {
        unsafe {
            let _ = RegCloseKey(self.0);
        }
    }
}

fn open(parent: HKEY, name: &str) -> Option<Key> {
    let name: Vec<_> = name.encode_utf16().chain([0]).collect();
    let mut key = HKEY::default();
    (unsafe { RegOpenKeyExW(parent, PCWSTR(name.as_ptr()), None, KEY_READ, &mut key) }
        == ERROR_SUCCESS)
        .then(|| Key(key))
}

fn children(key: &Key) -> Vec<String> {
    let mut names = Vec::new();
    for idx in 0..2048 {
        let mut name = [0u16; 256];
        let mut len = name.len() as u32;
        match unsafe {
            RegEnumKeyExW(
                key.0,
                idx,
                Some(PWSTR(name.as_mut_ptr())),
                &mut len,
                None,
                None,
                None,
                None,
            )
        } {
            ERROR_SUCCESS => names.push(String::from_utf16_lossy(&name[..len as usize])),
            ERROR_NO_MORE_ITEMS => break,
            _ => continue,
        }
    }
    names
}

fn time(key: &Key, value: PCWSTR) -> Option<u64> {
    let mut ticks = 0u64;
    let mut size = size_of::<u64>() as u32;
    let status = unsafe {
        RegGetValueW(
            key.0,
            PCWSTR::null(),
            value,
            RRF_RT_REG_QWORD,
            None,
            Some((&mut ticks as *mut u64).cast()),
            Some(&mut size),
        )
    };
    (status == ERROR_SUCCESS && size == 8).then_some(ticks)
}

fn device_users(root: &Key, device: &str) -> Vec<String> {
    let Some(device) = open(root.0, device) else {
        return Vec::new();
    };
    let mut apps = Vec::new();
    for (key, desktop) in [(&device, false)].into_iter().chain(
        open(device.0, "NonPackaged")
            .as_ref()
            .map(|key| (key, true)),
    ) {
        for id in children(key) {
            let Some(app) = open(key.0, &id) else {
                continue;
            };
            if time(&app, windows::core::w!("LastUsedTimeStop")) == Some(0)
                && time(&app, windows::core::w!("LastUsedTimeStart"))
                    .is_some_and(|start| start != 0)
            {
                apps.push(app_label(&id, desktop));
            }
        }
    }
    apps.sort_unstable();
    apps.dedup();
    apps
}

fn app_label(id: &str, desktop: bool) -> String {
    if desktop {
        return id.rsplit('#').next().unwrap_or(id).to_owned();
    }
    id.rsplit_once('_').map_or(id, |(name, _)| name).to_owned()
}

#[derive(Default, Serialize)]
pub struct PrivacySnapshot {
    camera: Vec<String>,
    microphone: Vec<String>,
}

#[tauri::command]
pub async fn island_privacy_snapshot() -> PrivacySnapshot {
    tauri::async_runtime::spawn_blocking(|| {
        let Some(root) = open(
            HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore",
        ) else {
            return PrivacySnapshot::default();
        };
        PrivacySnapshot {
            camera: device_users(&root, "webcam"),
            microphone: device_users(&root, "microphone"),
        }
    })
    .await
    .unwrap_or_default()
}
