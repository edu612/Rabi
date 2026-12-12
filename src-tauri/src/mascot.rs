//! The floating rabbit window, and the sound of players that never report to Windows.
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewWindow,
    WebviewWindowBuilder,
};

/// Set while a known player without media controls is audible.
pub static PLAYER_AUDIBLE: AtomicBool = AtomicBool::new(false);

static WINDOW_LOCK: Mutex<()> = Mutex::new(());

// Windows Media Player Legacy and others never register a media session. Only
// players are listed, so calls, games and notifications don't make Rabi dance.
const PLAYERS: &[&str] = &[
    "wmplayer.exe",
    "microsoft.media.player.exe",
    "vlc.exe",
    "mpc-hc.exe",
    "mpc-hc64.exe",
    "mpc-be.exe",
    "mpc-be64.exe",
    "mpv.exe",
    "potplayer.exe",
    "potplayermini.exe",
    "potplayermini64.exe",
    "foobar2000.exe",
    "winamp.exe",
    "aimp.exe",
    "musicbee.exe",
    "mediamonkey.exe",
    "itunes.exe",
    "mixxx.exe",
];

const SILENCE_HOLD: Duration = Duration::from_secs(3);

fn is_player(path: &str) -> bool {
    let name = path.rsplit(['\\', '/']).next().unwrap_or(path);
    PLAYERS.iter().any(|known| name.eq_ignore_ascii_case(known))
}

fn player_is_audible() -> bool {
    use windows::core::Interface;
    use windows::Win32::Media::Audio::{
        eRender, AudioSessionStateActive, Endpoints::IAudioMeterInformation,
    };
    let mut audible = false;
    unsafe {
        let _ = crate::commands::for_each_audio_session(eRender, |control| {
            if audible || control.GetState() != Ok(AudioSessionStateActive) {
                return;
            }
            let peak = control
                .cast::<IAudioMeterInformation>()
                .and_then(|meter| meter.GetPeakValue())
                .unwrap_or(0.0);
            if peak < 0.001 {
                return;
            }
            audible = control
                .GetProcessId()
                .ok()
                .and_then(|pid| crate::commands::process_image_path(pid))
                .is_some_and(|path| is_player(&path));
        });
    }
    audible
}

pub fn watch_players(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last_sound: Option<Instant> = None;
        loop {
            std::thread::sleep(Duration::from_millis(500));
            let enabled = crate::utils::get_setting_str(&app, "bloom-mascot-enabled").as_deref()
                != Some("false");
            if enabled && player_is_audible() {
                last_sound = Some(Instant::now());
            }
            // Quiet passages and the gap between songs are not a pause.
            let playing = enabled && last_sound.is_some_and(|at| at.elapsed() < SILENCE_HOLD);
            if PLAYER_AUDIBLE.swap(playing, Ordering::Relaxed) != playing {
                let _ = app.emit("mascot-player", playing);
            }
        }
    });
}

#[tauri::command]
pub fn mascot_player_audible() -> bool {
    PLAYER_AUDIBLE.load(Ordering::Relaxed)
}

type Area = (PhysicalPosition<i32>, PhysicalSize<u32>);

/// Top-left corner for a window whose bottom centre is `anchor`, kept inside the
/// monitor holding that point. Without a usable monitor: the fallback's corner.
fn place(
    anchor: Option<(i32, i32)>,
    size: (i32, i32),
    areas: &[Area],
    fallback: Area,
) -> (i32, i32) {
    let found = anchor.and_then(|(x, y)| {
        areas
            .iter()
            .find(|(p, s)| {
                // The bottom edge may touch the monitor's last row.
                (p.x..p.x + s.width as i32).contains(&x)
                    && (p.y..=p.y + s.height as i32).contains(&y)
            })
            .map(|area| (*area, (x - size.0 / 2, y - size.1)))
    });
    let ((origin, extent), (x, y)) = found.unwrap_or_else(|| {
        let (p, s) = fallback;
        let corner = (
            p.x + s.width as i32 - size.0 - 24,
            p.y + s.height as i32 - size.1,
        );
        (fallback, corner)
    });
    let right = (origin.x + extent.width as i32 - size.0).max(origin.x);
    let bottom = (origin.y + extent.height as i32 - size.1).max(origin.y);
    (x.clamp(origin.x, right), y.clamp(origin.y, bottom))
}

fn create(app: &AppHandle) -> Result<WebviewWindow, String> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "mascot")
        .ok_or_else(|| "Missing mascot window template".to_string())?;
    let window = WebviewWindowBuilder::from_config(app, config)
        .and_then(|builder| builder.build())
        .map_err(|e| e.to_string())?;
    window.on_window_event(|event| {
        // Alt+F4 must not remove it behind the setting's back; destroy() skips this.
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
        }
    });
    Ok(window)
}

/// Shows, resizes or removes the floating rabbit. `anchor` (bottom centre, in
/// physical pixels) applies to a new window or with `reposition`.
#[tauri::command]
pub async fn mascot_window_sync(
    app: AppHandle,
    visible: bool,
    size: f64,
    locked: bool,
    anchor: Option<(i32, i32)>,
    reposition: bool,
) -> Result<(), String> {
    let _guard = WINDOW_LOCK.lock().map_err(|e| e.to_string())?;
    let existing = app.get_webview_window("mascot");
    if !visible {
        if let Some(window) = existing {
            window.destroy().map_err(|e| e.to_string())?;
            let started = Instant::now();
            while app.get_webview_window("mascot").is_some() {
                if started.elapsed() > Duration::from_secs(5) {
                    return Err("Mascot window did not finish closing".into());
                }
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        return Ok(());
    }

    let created = existing.is_none();
    let window = match existing {
        Some(window) => window,
        None => create(&app)?,
    };
    let anchor = if created || reposition {
        anchor
    } else {
        let position = window.outer_position().map_err(|e| e.to_string())?;
        let current = window.outer_size().map_err(|e| e.to_string())?;
        Some((
            position.x + current.width as i32 / 2,
            position.y + current.height as i32,
        ))
    };
    let monitors = window.available_monitors().map_err(|e| e.to_string())?;
    let primary = window
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| monitors.first().cloned())
        .ok_or_else(|| "No monitor available".to_string())?;
    let target = anchor
        .and_then(|(x, y)| {
            monitors.iter().find(|m| {
                let (p, s) = (m.position(), m.size());
                (p.x..p.x + s.width as i32).contains(&x)
                    && (p.y..=p.y + s.height as i32).contains(&y)
            })
        })
        .unwrap_or(&primary);
    let size = size.clamp(60.0, 260.0);
    let physical: PhysicalSize<u32> =
        LogicalSize::new(size, size * 1.3).to_physical(target.scale_factor());
    let areas: Vec<Area> = monitors
        .iter()
        .map(|m| (*m.position(), *m.size()))
        .collect();
    let work = primary.work_area();
    let (x, y) = place(
        anchor,
        (physical.width as i32, physical.height as i32),
        &areas,
        (work.position, work.size),
    );
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(|e| e.to_string())?;
    window.set_size(physical).map_err(|e| e.to_string())?;
    window
        .set_ignore_cursor_events(locked)
        .map_err(|e| e.to_string())?;
    if created {
        window.show().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Hides the rabbit while a full-screen app covers its own monitor.
#[tauri::command]
pub fn mascot_avoid_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    use windows::Win32::Graphics::Gdi::{MonitorFromWindow, MONITOR_DEFAULTTONEAREST};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, IsWindowVisible, ShowWindowAsync, SW_HIDE, SW_SHOWNOACTIVATE,
    };
    if window.label() != "mascot" {
        return Err("Only the mascot window can do this".into());
    }
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    unsafe {
        let foreground = GetForegroundWindow();
        let covered = crate::state::CURRENT_FOREGROUND_FULLSCREEN.load(Ordering::Relaxed)
            && foreground != hwnd
            && MonitorFromWindow(foreground, MONITOR_DEFAULTTONEAREST)
                == MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        if covered == IsWindowVisible(hwnd).as_bool() {
            // Never activate it: that would take focus from the user's app.
            let _ = ShowWindowAsync(hwnd, if covered { SW_HIDE } else { SW_SHOWNOACTIVATE });
        }
        Ok(covered)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const AREA: Area = (PhysicalPosition::new(0, 0), PhysicalSize::new(1920, 1080));
    const LEFT: Area = (
        PhysicalPosition::new(-1280, 0),
        PhysicalSize::new(1280, 1024),
    );

    #[test]
    fn recognizes_players_by_executable() {
        assert!(is_player(
            r"C:\Program Files (x86)\Windows Media Player\wmplayer.exe"
        ));
        assert!(is_player("VLC.EXE"));
        assert!(!is_player(r"C:\Discord\Discord.exe"));
        assert!(!is_player(r"C:\wmplayer.exe\game.exe"));
    }

    #[test]
    #[ignore = "needs one of PLAYERS playing sound; run explicitly"]
    fn hears_a_real_player() {
        let heard = (0..40).any(|_| {
            std::thread::sleep(Duration::from_millis(250));
            player_is_audible()
        });
        assert!(heard);
    }

    #[test]
    fn keeps_the_rabbit_on_a_monitor() {
        let areas = [AREA, LEFT];
        let size = (120, 156);
        assert_eq!(place(Some((960, 600)), size, &areas, AREA), (900, 444));
        assert_eq!(place(Some((-600, 1024)), size, &areas, AREA), (-660, 868));
        assert_eq!(place(Some((5, 20)), size, &areas, AREA), (0, 0));
        // Never placed, or its monitor is gone.
        assert_eq!(place(None, size, &areas, AREA), (1776, 924));
        assert_eq!(place(Some((5000, 50)), size, &areas, AREA), (1776, 924));
    }
}
