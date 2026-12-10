use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicU32, Ordering},
    mpsc::{channel, RecvTimeoutError, Sender},
    OnceLock,
};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use windows::core::BOOL;
use windows::Win32::Devices::Display::*;
use windows::Win32::Foundation::{HANDLE, LPARAM, RECT};
use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, HDC, HMONITOR};
use wmi::{COMLibrary, WMIConnection};

const UNKNOWN: u32 = 101;
const VCP_BRIGHTNESS: u8 = 0x10;
static LEVEL: AtomicU32 = AtomicU32::new(UNKNOWN);
static SENDER: OnceLock<Sender<Command>> = OnceLock::new();

enum Command {
    Refresh,
    Set(u32),
}

pub fn level() -> Option<u32> {
    let value = LEVEL.load(Ordering::Relaxed);
    (value <= 100).then_some(value)
}

pub fn refresh() {
    if let Some(sender) = SENDER.get() {
        let _ = sender.send(Command::Refresh);
    }
}

pub fn set(percent: u32) {
    if let Some(sender) = SENDER.get() {
        let _ = sender.send(Command::Set(percent.min(100)));
    }
}

fn publish(app: &AppHandle, percent: Option<u32>, reconcile: bool) {
    let value = percent.unwrap_or(UNKNOWN);
    let previous = LEVEL.swap(value, Ordering::Relaxed);
    if previous != value || reconcile {
        let _ = app.emit("brightness-state", percent);
    }
}

#[derive(Deserialize)]
#[serde(rename = "WmiMonitorBrightness", rename_all = "PascalCase")]
struct InternalBrightness {
    current_brightness: u8,
    #[serde(default)]
    level: Vec<u8>,
}

#[derive(Deserialize)]
#[serde(rename = "WmiMonitorBrightnessMethods", rename_all = "PascalCase")]
struct InternalMethod {
    instance_name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "PascalCase")]
struct InternalInput {
    brightness: u8,
    timeout: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct InternalOutput {
    return_value: u32,
}

fn internal_panel(wmi: &WMIConnection) -> Option<InternalBrightness> {
    wmi.raw_query("SELECT CurrentBrightness, Level FROM WmiMonitorBrightness WHERE Active = TRUE")
        .or_else(|_| {
            wmi.raw_query("SELECT CurrentBrightness FROM WmiMonitorBrightness WHERE Active = TRUE")
        })
        .ok()
        .and_then(|panels: Vec<InternalBrightness>| panels.into_iter().next())
}

fn internal_method_path(instance: &str) -> String {
    let escaped = instance.replace('\\', "\\\\").replace('"', "\\\"");
    format!("WmiMonitorBrightnessMethods.InstanceName=\"{escaped}\"")
}

fn nearest_level(levels: &[u8], requested: u8) -> u8 {
    levels
        .iter()
        .copied()
        .filter(|level| *level <= 100)
        .min_by_key(|level| (level.abs_diff(requested), *level))
        .unwrap_or(requested)
}

fn set_internal(wmi: &WMIConnection, percent: u8) -> bool {
    let Ok(monitors) = wmi.raw_query::<InternalMethod>(
        "SELECT InstanceName FROM WmiMonitorBrightnessMethods WHERE Active = TRUE",
    ) else {
        return false;
    };
    let mut changed = false;
    for monitor in monitors {
        let result = wmi.exec_instance_method::<InternalMethod, _, InternalOutput>(
            "WmiSetBrightness",
            internal_method_path(&monitor.instance_name),
            InternalInput {
                brightness: percent,
                timeout: 0,
            },
        );
        changed |= result.is_ok_and(|output| output.return_value == 0);
    }
    changed
}

pub fn start(app: AppHandle) {
    let (sender, receiver) = channel();
    if SENDER.set(sender).is_err() {
        return;
    }
    refresh();
    std::thread::spawn(move || {
        let wmi = COMLibrary::new()
            .ok()
            .and_then(|com| WMIConnection::with_namespace_path("root\\WMI", com).ok());
        let mut watch_internal = false;
        loop {
            let command = if watch_internal {
                match receiver.recv_timeout(Duration::from_millis(1600)) {
                    Ok(command) => command,
                    Err(RecvTimeoutError::Timeout) => {
                        if let Some(panel) = wmi.as_ref().and_then(internal_panel) {
                            publish(
                                &app,
                                Some(u32::from(panel.current_brightness).min(100)),
                                false,
                            );
                        } else {
                            watch_internal = false;
                            publish(&app, external_brightness(None).level, false);
                        }
                        continue;
                    }
                    Err(RecvTimeoutError::Disconnected) => break,
                }
            } else if let Ok(command) = receiver.recv() {
                command
            } else {
                break;
            };
            let mut requested = None;
            for command in std::iter::once(command).chain(receiver.try_iter()) {
                if let Command::Set(percent) = command {
                    requested = Some(percent);
                }
            }
            let panel = wmi.as_ref().and_then(internal_panel);
            watch_internal = panel.is_some();
            let internal = panel
                .as_ref()
                .map(|panel| u32::from(panel.current_brightness).min(100));
            if let (Some(wmi), Some(percent)) = (&wmi, requested) {
                let levels = panel
                    .as_ref()
                    .map_or(&[][..], |panel| panel.level.as_slice());
                let target = nearest_level(levels, percent as u8);
                if set_internal(wmi, target) {
                    watch_internal = true;
                    publish(&app, Some(u32::from(target)), true);
                    continue;
                }
            }
            let actual = if requested.is_none() && internal.is_some() {
                internal
            } else {
                let external = external_brightness(requested);
                if external.changed {
                    external.level
                } else {
                    internal.or(external.level)
                }
            };
            publish(&app, actual, requested.is_some());
        }
    });
}

#[derive(Default)]
struct ExternalBrightness {
    level: Option<u32>,
    changed: bool,
}

fn percent_from_raw(min: u32, max: u32, current: u32) -> u32 {
    let range = u64::from(max - min);
    ((u64::from(current.clamp(min, max) - min) * 100 + range / 2) / range) as u32
}

fn raw_from_percent(min: u32, max: u32, percent: u32) -> u32 {
    min + ((u64::from(max - min) * u64::from(percent.min(100)) + 50) / 100) as u32
}

unsafe fn monitor_brightness(handle: HANDLE, requested: Option<u32>) -> Option<(u32, bool)> {
    let (mut min, mut current, mut max) = (0, 0, 0);
    let high_level =
        GetMonitorBrightness(handle, &mut min, &mut current, &mut max) != 0 && max > min;
    if !high_level {
        min = 0;
        let mut kind = MC_VCP_CODE_TYPE::default();
        if GetVCPFeatureAndVCPFeatureReply(
            handle,
            VCP_BRIGHTNESS,
            Some(&mut kind),
            &mut current,
            Some(&mut max),
        ) == 0
            || kind != MC_SET_PARAMETER
            || max == 0
        {
            return None;
        }
    }
    let mut changed = false;
    if let Some(percent) = requested {
        let raw = raw_from_percent(min, max, percent);
        changed = raw == current
            || if high_level {
                SetMonitorBrightness(handle, raw) != 0
            } else {
                SetVCPFeature(handle, VCP_BRIGHTNESS, raw) != 0
            };
        if changed {
            current = raw;
        }
    }
    Some((percent_from_raw(min, max, current), changed))
}

fn external_brightness(requested: Option<u32>) -> ExternalBrightness {
    struct Scan {
        requested: Option<u32>,
        result: ExternalBrightness,
    }
    unsafe extern "system" fn visit(
        monitor: HMONITOR,
        _dc: HDC,
        _rect: *mut RECT,
        data: LPARAM,
    ) -> BOOL {
        let scan = &mut *(data.0 as *mut Scan);
        let mut count = 0;
        if GetNumberOfPhysicalMonitorsFromHMONITOR(monitor, &mut count).is_err() || count == 0 {
            return true.into();
        }
        let mut monitors = vec![PHYSICAL_MONITOR::default(); count as usize];
        if GetPhysicalMonitorsFromHMONITOR(monitor, &mut monitors).is_ok() {
            for physical in &monitors {
                let handle = physical.hPhysicalMonitor;
                if let Some((percent, changed)) = monitor_brightness(handle, scan.requested) {
                    if scan.result.level.is_none() || (changed && !scan.result.changed) {
                        scan.result.level = Some(percent);
                    }
                    scan.result.changed |= changed;
                }
            }
            let _ = DestroyPhysicalMonitors(&monitors);
        }
        true.into()
    }
    let mut scan = Scan {
        requested,
        result: ExternalBrightness::default(),
    };
    unsafe {
        let _ = EnumDisplayMonitors(
            None,
            None,
            Some(visit),
            LPARAM(&mut scan as *mut Scan as isize),
        );
    }
    scan.result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_internal_levels_and_escapes_the_wmi_instance_key() {
        assert_eq!(nearest_level(&[0, 25, 50, 75, 100], 68), 75);
        assert_eq!(nearest_level(&[], 68), 68);
        assert_eq!(
            internal_method_path(r"DISPLAY\INTERNAL\panel_0"),
            r#"WmiMonitorBrightnessMethods.InstanceName="DISPLAY\\INTERNAL\\panel_0""#
        );
    }

    #[test]
    fn scales_brightness_to_the_monitors_native_range() {
        assert_eq!(raw_from_percent(20, 220, 50), 120);
        assert_eq!(raw_from_percent(20, 220, 0), 20);
        assert_eq!(raw_from_percent(20, 220, 100), 220);
        assert_eq!(percent_from_raw(20, 220, 120), 50);
        assert_eq!(percent_from_raw(10, 1010, 2), 0);
    }

    #[test]
    #[ignore = "reads the connected displays without writing a brightness value"]
    fn connected_external_brightness() {
        println!(
            "External DDC/CI brightness: {:?}",
            external_brightness(None).level
        );
    }
}
