use serde::Serialize;
use std::collections::{HashMap, HashSet};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{
    CloseHandle, ERROR_NO_MORE_ITEMS, ERROR_SUCCESS, FILETIME, HANDLE,
};
use windows::Win32::Storage::Packaging::Appx::GetPackageFamilyName;
use windows::Win32::System::Registry::{
    RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_READ,
    RRF_RT_REG_QWORD,
};
use windows::Win32::System::Threading::{
    GetProcessTimes, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION,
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

struct DeviceUse {
    id: String,
    desktop: bool,
    started: u64,
}

fn device_uses(root: &Key, device: &str) -> Vec<DeviceUse> {
    let Some(device) = open(root.0, device) else {
        return Vec::new();
    };
    let desktop_key = open(device.0, "NonPackaged");
    let mut uses = Vec::new();
    for (key, desktop) in [(&device, false)]
        .into_iter()
        .chain(desktop_key.as_ref().map(|key| (key, true)))
    {
        for id in children(key) {
            let Some(app) = open(key.0, &id) else {
                continue;
            };
            let stopped = time(&app, windows::core::w!("LastUsedTimeStop"));
            if let Some(started) = time(&app, windows::core::w!("LastUsedTimeStart"))
                .filter(|&started| started != 0 && stopped.is_none_or(|end| end < started))
            {
                uses.push(DeviceUse {
                    id,
                    desktop,
                    started,
                });
            }
        }
    }
    uses
}

#[derive(Default)]
struct RunningApps {
    desktop: HashMap<String, u64>,
    packaged: HashMap<String, u64>,
}

impl RunningApps {
    fn users(&self, uses: Vec<DeviceUse>) -> Vec<String> {
        let mut apps = Vec::new();
        for usage in uses {
            let running = if usage.desktop {
                &self.desktop
            } else {
                &self.packaged
            };
            // ConsentStore can leave LastUsedTimeStop at zero after a process exits.
            // A new instance of the same app cannot own an older access.
            if running
                .get(&usage_key(&usage.id, usage.desktop))
                .is_some_and(|&created| created <= usage.started)
            {
                apps.push(app_label(&usage.id, usage.desktop));
            }
        }
        apps.sort_unstable();
        apps.dedup();
        apps
    }
}

fn keep_earliest(apps: &mut HashMap<String, u64>, id: String, created: u64) {
    let entry = apps.entry(id).or_insert(created);
    *entry = (*entry).min(created);
}

fn running_apps<'a>(uses: impl Iterator<Item = &'a DeviceUse> + Clone) -> RunningApps {
    let desktop_names: HashSet<String> = uses
        .clone()
        .filter(|usage| usage.desktop)
        .map(|usage| app_label(&usage.id, true).to_lowercase())
        .collect();
    let has_packaged = uses.filter(|usage| !usage.desktop).count() > 0;
    if desktop_names.is_empty() && !has_packaged {
        return RunningApps::default();
    }
    let mut apps = RunningApps::default();
    for (pid, (_, name)) in crate::utils::process_table() {
        let check_desktop = desktop_names.contains(&name.to_lowercase());
        if !check_desktop && !has_packaged {
            continue;
        }
        let Ok(process) = (unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) })
        else {
            continue;
        };
        record_process(process, check_desktop, has_packaged, &mut apps);
        let _ = unsafe { CloseHandle(process) };
    }
    apps
}

fn record_process(process: HANDLE, desktop: bool, packaged: bool, apps: &mut RunningApps) {
    let mut created = FILETIME::default();
    let mut exited = FILETIME::default();
    let mut kernel = FILETIME::default();
    let mut user = FILETIME::default();
    if unsafe { GetProcessTimes(process, &mut created, &mut exited, &mut kernel, &mut user) }
        .is_err()
        || exited != FILETIME::default()
    {
        return;
    }
    let created = ((created.dwHighDateTime as u64) << 32) | created.dwLowDateTime as u64;
    if desktop {
        let mut name = [0u16; 1024];
        let mut size = name.len() as u32;
        if unsafe {
            QueryFullProcessImageNameW(
                process,
                PROCESS_NAME_WIN32,
                PWSTR(name.as_mut_ptr()),
                &mut size,
            )
        }
        .is_ok()
        {
            let path = String::from_utf16_lossy(&name[..size as usize]);
            keep_earliest(&mut apps.desktop, usage_key(&path, true), created);
        }
    }
    if packaged {
        let mut name = [0u16; 128];
        let mut size = name.len() as u32;
        if unsafe { GetPackageFamilyName(process, &mut size, Some(PWSTR(name.as_mut_ptr()))) }
            == ERROR_SUCCESS
        {
            let package = String::from_utf16_lossy(&name[..size.saturating_sub(1) as usize]);
            keep_earliest(&mut apps.packaged, package.to_lowercase(), created);
        }
    }
}

fn usage_key(id: &str, desktop: bool) -> String {
    if desktop {
        let encoded = id.replace(['\\', '/'], "#");
        encoded
            .strip_prefix("##?#")
            .unwrap_or(&encoded)
            .to_lowercase()
    } else {
        id.split('!').next().unwrap_or(id).to_lowercase()
    }
}

fn app_label(id: &str, desktop: bool) -> String {
    if desktop {
        return id.rsplit('#').next().unwrap_or(id).to_owned();
    }
    let package = id.split('!').next().unwrap_or(id);
    package
        .rsplit_once('_')
        .map_or(package, |(name, _)| name)
        .to_owned()
}

fn capture_sessions() -> Vec<String> {
    use crate::commands::{for_each_audio_session, friendly_process_name, process_image_path};
    use windows::Win32::Media::Audio::{eCapture, AudioSessionStateActive};
    let mut apps = Vec::new();
    let own = std::process::id();
    unsafe {
        let _ = for_each_audio_session(eCapture, |control| {
            if control.GetState().ok() != Some(AudioSessionStateActive) {
                return;
            }
            if let Ok(pid) = control.GetProcessId() {
                if pid != 0 && pid != own {
                    if let Some(path) = process_image_path(pid) {
                        apps.push(friendly_process_name(&path));
                    }
                }
            }
        });
    }
    apps
}

#[derive(Default, Serialize)]
pub struct PrivacySnapshot {
    camera: Vec<String>,
    microphone: Vec<String>,
}

#[tauri::command]
pub async fn island_privacy_snapshot() -> PrivacySnapshot {
    tauri::async_runtime::spawn_blocking(|| {
        let root = open(
            HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore",
        );
        let camera = root
            .as_ref()
            .map_or_else(Vec::new, |root| device_uses(root, "webcam"));
        let microphone = root
            .as_ref()
            .map_or_else(Vec::new, |root| device_uses(root, "microphone"));
        let running = running_apps(camera.iter().chain(&microphone));
        let mut microphone = running.users(microphone);
        if microphone.is_empty() {
            microphone = capture_sessions();
            microphone.sort_unstable();
            microphone.dedup();
        }
        PrivacySnapshot {
            camera: running.users(camera),
            microphone,
        }
    })
    .await
    .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stale_consent_does_not_match_a_closed_or_restarted_app() {
        let running = RunningApps {
            desktop: HashMap::from([
                ("c:#apps#discord.exe".into(), 200),
                ("c:#something#chrome.exe".into(), 20),
            ]),
            packaged: HashMap::from([("camera_pkg".into(), 100)]),
        };
        let uses = vec![
            DeviceUse {
                id: "C:#Apps#Discord.exe".into(),
                desktop: true,
                started: 20,
            },
            DeviceUse {
                id: "C:#Other#chrome.exe".into(),
                desktop: true,
                started: 40,
            },
            DeviceUse {
                id: "C:#Apps#Teams.exe".into(),
                desktop: true,
                started: 40,
            },
            DeviceUse {
                id: "##?#C:#Something#chrome.exe".into(),
                desktop: true,
                started: 40,
            },
            DeviceUse {
                id: "Camera_pkg!Camera".into(),
                desktop: false,
                started: 120,
            },
            DeviceUse {
                id: "OldCamera_pkg".into(),
                desktop: false,
                started: 120,
            },
        ];
        assert_eq!(running.users(uses), vec!["Camera", "chrome.exe"]);
    }
}
