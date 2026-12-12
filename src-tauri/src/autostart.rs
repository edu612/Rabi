use std::{os::windows::ffi::OsStrExt, path::Path};
use tauri::AppHandle;
use windows::core::{w, HSTRING, PCWSTR};
use windows::ApplicationModel::{StartupTask, StartupTaskState};
use windows::Win32::System::Registry::{
    RegCloseKey, RegGetValueW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
    HKEY_LOCAL_MACHINE, KEY_QUERY_VALUE, KEY_SET_VALUE, REG_SZ, RRF_RT_REG_SZ,
};

fn repair_registered_path(root: HKEY, name: PCWSTR, path: &Path) {
    let mut key = HKEY::default();
    unsafe {
        if !RegOpenKeyExW(
            root,
            w!("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run"),
            None,
            KEY_QUERY_VALUE | KEY_SET_VALUE,
            &mut key,
        )
        .is_ok()
        {
            return;
        }
        let mut size = 0;
        if RegGetValueW(
            key,
            PCWSTR::null(),
            name,
            RRF_RT_REG_SZ,
            None,
            None,
            Some(&mut size),
        )
        .is_ok()
        {
            let command: Vec<u8> = [34]
                .into_iter()
                .chain(path.as_os_str().encode_wide())
                .chain([34, 0])
                .flat_map(u16::to_le_bytes)
                .collect();
            let mut old = vec![0u8; size as usize];
            let existing = RegGetValueW(
                key,
                PCWSTR::null(),
                name,
                RRF_RT_REG_SZ,
                None,
                Some(old.as_mut_ptr().cast()),
                Some(&mut size),
            );
            if existing.is_ok() && old != command {
                let _ = RegSetValueExW(key, name, None, REG_SZ, Some(&command));
            }
        }
        let _ = RegCloseKey(key);
    }
}

#[tauri::command]
pub fn repair_autostart(app: AppHandle) {
    if app.config().identifier != "app.rabi.desktop" {
        return;
    }
    let Ok(path) = std::env::current_exe() else {
        return;
    };
    if !path.with_file_name("uninstall.exe").is_file() {
        return;
    }
    let name = app
        .package_info()
        .name
        .encode_utf16()
        .chain([0])
        .collect::<Vec<_>>();
    for root in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        repair_registered_path(root, PCWSTR(name.as_ptr()), &path);
    }
}

#[tauri::command]
pub async fn store_startup(app: AppHandle, enabled: Option<bool>) -> Result<bool, String> {
    if app.config().identifier != "app.rabi.store" {
        return Err("Windows startup tasks require the Microsoft Store build".into());
    }

    tauri::async_runtime::spawn_blocking(move || -> windows::core::Result<bool> {
        let task = StartupTask::GetAsync(&HSTRING::from("RabiStartup"))?.join()?;
        let state = match enabled {
            Some(true) if task.State()? == StartupTaskState::Disabled => {
                task.RequestEnableAsync()?.join()?
            }
            Some(false) if task.State()? == StartupTaskState::Enabled => {
                task.Disable()?;
                task.State()?
            }
            _ => task.State()?,
        };
        Ok(matches!(
            state,
            StartupTaskState::Enabled | StartupTaskState::EnabledByPolicy
        ))
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}
