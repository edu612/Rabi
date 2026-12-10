use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

/// Minimum time between background update checks. Manual checks bypass this.
const CHECK_INTERVAL_SECS: i64 = 10 * 60;
/// Network timeout for a single manifest request. Generous on purpose: a
/// stalled TCP connect to github.com can burn ~21s in SYN retries before
/// succeeding, and the previous 10s cap made every check time out on such
/// routes (no update found / no badge).
const CHECK_TIMEOUT_SECS: u64 = 60;
/// A release must be at least this old before auto-update installs it, so a
/// broken release cannot reach everyone within minutes of being published.
const MIN_AUTO_INSTALL_AGE_SECS: i64 = 24 * 60 * 60;
/// Minimum time before an auto-install retries a version whose installer was
/// already launched. Without it, a failed install would re-download and exit
/// on every startup, because the process exits from inside the install path.
const AUTO_INSTALL_RETRY_SECS: i64 = 24 * 60 * 60;
const STATE_FILE: &str = "update-state.json";

/// Serializes manifest requests so concurrent callers share a single network hit.
static CHECK_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static UPDATE_BUSY: AtomicBool = AtomicBool::new(false);
static LAST_CHECK: Mutex<Option<UpdateCheckResult>> = Mutex::new(None);
pub(crate) static UPDATE_SETTINGS_REQUESTED: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn open_update_settings(app: AppHandle, window: tauri::WebviewWindow) {
    if window.label() == "main" {
        UPDATE_SETTINGS_REQUESTED.store(true, Ordering::Release);
        crate::commands::open_settings_window(app);
    }
}

#[tauri::command]
pub fn take_update_settings_request(window: tauri::WebviewWindow) -> bool {
    window.label() == "settings" && UPDATE_SETTINGS_REQUESTED.swap(false, Ordering::AcqRel)
}

#[tauri::command]
pub fn release_feed_configured(app: AppHandle) -> bool {
    has_release_feed(&app)
}

fn has_release_feed(app: &AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|config| config.get("endpoints"))
        .and_then(serde_json::Value::as_array)
        .is_some_and(|endpoints| !endpoints.is_empty())
}

#[derive(Clone, Default, Serialize)]
pub struct UpdateCheckResult {
    pub available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
}

#[derive(Default, Serialize, Deserialize)]
struct PersistedUpdateState {
    last_check: i64,
    app_version: String,
    version: String,
    date: String,
    #[serde(default)]
    body: Option<String>,
    /// Version whose installer was last launched, auto or manual.
    #[serde(default)]
    attempted_version: String,
    /// Unix seconds of the last install attempt.
    #[serde(default)]
    attempted_at: i64,
}

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn state_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join(STATE_FILE))
}

fn read_state(app: &AppHandle) -> PersistedUpdateState {
    state_path(app)
        .and_then(|path| std::fs::read_to_string(path).ok())
        .and_then(|content| serde_json::from_str(&content).ok())
        .unwrap_or_default()
}

fn write_state(app: &AppHandle, state: &PersistedUpdateState) {
    if let Some(path) = state_path(app) {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(content) = serde_json::to_string(state) {
            let _ = std::fs::write(path, content);
        }
    }
}

fn result_from_state(state: &PersistedUpdateState) -> UpdateCheckResult {
    if state.version.is_empty() {
        return UpdateCheckResult::default();
    }
    UpdateCheckResult {
        available: true,
        version: Some(state.version.clone()),
        date: (!state.date.is_empty()).then(|| state.date.clone()),
        body: state.body.clone(),
    }
}

/// Persisted state only describes the version that wrote it: after an update it
/// still names the old version and the update it found, which must never be
/// shown against the newly installed one.
fn state_is_current(state: &PersistedUpdateState, current_version: &str) -> bool {
    state.app_version == current_version
}

fn cache_remaining(
    state: &PersistedUpdateState,
    current_version: &str,
    now: i64,
) -> Option<Duration> {
    if state.last_check <= 0 || !state_is_current(state, current_version) {
        return None;
    }
    let age = now.saturating_sub(state.last_check);
    (0..CHECK_INTERVAL_SECS)
        .contains(&age)
        .then(|| Duration::from_secs((CHECK_INTERVAL_SECS - age) as u64))
}

fn cached_result(app: &AppHandle) -> Option<UpdateCheckResult> {
    let state = read_state(app);
    cache_remaining(&state, &app.package_info().version.to_string(), now_secs())?;
    Some(result_from_state(&state))
}

pub fn release_is_old_enough(result: &UpdateCheckResult) -> bool {
    match result.date.as_deref().and_then(parse_rfc3339_utc) {
        Some(published) => now_secs() - published >= MIN_AUTO_INSTALL_AGE_SECS,
        None => false,
    }
}

/// True when an installer was already launched for this exact version recently.
/// On Windows the process exits from inside the install path, so without this
/// a failed install would relaunch the installer on every startup.
fn install_attempted_recently(state: &PersistedUpdateState, version: &str, now: i64) -> bool {
    state.attempted_version == version
        && state.attempted_at > 0
        && now - state.attempted_at < AUTO_INSTALL_RETRY_SECS
}

/// Checks for an update at most once per `CHECK_INTERVAL_SECS` unless `force`
/// is set. Development builds skip the automatic network check because their
/// version never tracks releases; manual checks still work.
pub async fn check(app: &AppHandle, force: bool) -> Result<UpdateCheckResult, String> {
    if !has_release_feed(app) {
        return Ok(UpdateCheckResult::default());
    }
    if !force {
        if let Some(cached) = cached_result(app) {
            return Ok(cached);
        }
        #[cfg(debug_assertions)]
        {
            return Ok(UpdateCheckResult::default());
        }
    }

    let _guard = CHECK_LOCK.lock().await;

    // Another caller may have completed a check while we waited for the lock.
    if !force {
        if let Some(cached) = cached_result(app) {
            return Ok(cached);
        }
    }

    let updater = app.updater().map_err(|e| e.to_string())?;
    let update = tokio::time::timeout(Duration::from_secs(CHECK_TIMEOUT_SECS), updater.check())
        .await
        .map_err(|_| "update check timed out".to_string())?
        .map_err(|e| e.to_string())?;

    let result = match &update {
        Some(update) => UpdateCheckResult {
            available: true,
            version: Some(update.version.clone()),
            date: update
                .raw_json
                .get("pub_date")
                .and_then(|value| value.as_str())
                .map(str::to_string),
            body: update
                .body
                .as_ref()
                .map(|notes| notes.chars().take(12_000).collect()),
        },
        None => UpdateCheckResult::default(),
    };

    let previous = read_state(app);
    write_state(
        app,
        &PersistedUpdateState {
            last_check: now_secs(),
            app_version: app.package_info().version.to_string(),
            version: result.version.clone().unwrap_or_default(),
            date: result.date.clone().unwrap_or_default(),
            body: result.body.clone(),
            attempted_version: previous.attempted_version,
            attempted_at: previous.attempted_at,
        },
    );
    let changed = LAST_CHECK.lock().map_or(true, |mut cached| {
        let changed = cached.as_ref().is_none_or(|last| {
            last.available != result.available || last.version != result.version
        });
        *cached = Some(result.clone());
        changed
    });
    if changed {
        let _ = app.emit("update-available", &result);
    }
    Ok(result)
}

/// Downloads and installs the available update. On Windows the updater plugin
/// launches the NSIS installer and terminates this process, which then
/// relaunches the app; on other platforms this returns after restarting.
pub async fn install(app: &AppHandle) -> Result<(), String> {
    if !has_release_feed(app) {
        return Err("Rabi has no update feed configured".to_owned());
    }
    if UPDATE_BUSY.swap(true, Ordering::SeqCst) {
        return Err("an update is already in progress".to_string());
    }
    let result = install_inner(app).await;
    if result.is_err() {
        let _ = app.emit(
            "auto-update-status",
            serde_json::json!({ "status": "failed" }),
        );
    }
    UPDATE_BUSY.store(false, Ordering::SeqCst);
    result
}

async fn install_inner(app: &AppHandle) -> Result<(), String> {
    // Hold the check lock so a concurrent check cannot mutate state mid-install.
    let _guard = CHECK_LOCK.lock().await;

    let hook_handle = app.clone();
    let updater = app
        .updater_builder()
        .on_before_exit(move || {
            // The installer exits the process without going through
            // restore_taskbar_and_exit, so do the same teardown here.
            crate::state::SHUTTING_DOWN.store(true, Ordering::Relaxed);
            crate::commands::release_appbars(&hook_handle);
            if crate::utils::taskbar_marker_exists() {
                crate::utils::restore_taskbar_after_crash();
            }
            crate::services::set_native_osd_suppressed(false);
            let _ = hook_handle.emit(
                "auto-update-status",
                serde_json::json!({ "status": "installing" }),
            );
            hook_handle.cleanup_before_exit();
        })
        .build()
        .map_err(|e| e.to_string())?;

    let update = updater
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "no update available".to_string())?;

    let _ = app.emit(
        "auto-update-status",
        serde_json::json!({ "status": "downloading", "progress": 0 }),
    );

    let progress_handle = app.clone();
    let mut downloaded = 0_u64;
    let mut last_progress = 0;
    let bytes = update
        .download(
            move |chunk_len, total| {
                downloaded = downloaded.saturating_add(chunk_len as u64);
                let Some(progress) =
                    total.and_then(|total| downloaded.saturating_mul(100).checked_div(total))
                else {
                    return;
                };
                let progress = progress.min(100);
                if progress > last_progress {
                    last_progress = progress;
                    let _ = progress_handle.emit(
                        "auto-update-status",
                        serde_json::json!({ "status": "downloading", "progress": progress }),
                    );
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;

    // Record the attempt before the installer is launched: on Windows the
    // process exits from inside `install`, so a failed install would otherwise
    // re-download and exit on every startup.
    {
        let mut state = read_state(app);
        state.attempted_version = update.version.clone();
        state.attempted_at = now_secs();
        write_state(app, &state);
    }

    update.install(bytes).map_err(|e| e.to_string())?;

    // Windows: `install` launches the installer and exits inside the plugin,
    // so this is only reached on other platforms.
    #[cfg(not(windows))]
    {
        let _ = app.emit(
            "auto-update-status",
            serde_json::json!({ "status": "done" }),
        );
        app.restart()
    }

    #[cfg(windows)]
    Ok(())
}

pub async fn run_update_monitor(app: AppHandle) {
    if cfg!(debug_assertions) || !has_release_feed(&app) {
        return;
    }
    run_startup_check(&app).await;

    let version = app.package_info().version.to_string();
    loop {
        // If a check failed, wait a full interval before retrying. When a
        // fresh result exists (including a manual check), reuse its lifetime.
        let delay = cache_remaining(&read_state(&app), &version, now_secs())
            .unwrap_or_else(|| Duration::from_secs(CHECK_INTERVAL_SECS as u64));
        tokio::time::sleep(delay).await;
        let _ = check(&app, false).await;
    }
}

/// Only the startup check can install updates automatically.
async fn run_startup_check(app: &AppHandle) {
    let auto_update =
        crate::utils::get_setting_str(app, "bloom-auto-update").as_deref() == Some("true");

    let Ok(result) = check(app, false).await else {
        return;
    };

    if !result.available {
        return;
    }

    let attempted_version = result.version.clone().unwrap_or_default();
    let attempted_recently =
        install_attempted_recently(&read_state(app), &attempted_version, now_secs());

    if auto_update
        && !crate::state::ONBOARDING_ACTIVE.load(Ordering::Relaxed)
        && release_is_old_enough(&result)
        && !attempted_recently
    {
        // On Windows this never returns: the installer exits the process.
        let _ = install(app).await;
    }
}

#[tauri::command]
pub async fn check_for_updates(app: AppHandle, force: bool) -> Result<UpdateCheckResult, String> {
    check(&app, force).await
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    install(&app).await
}

#[tauri::command]
pub fn get_update_state(app: AppHandle) -> UpdateCheckResult {
    if !has_release_feed(&app) {
        return UpdateCheckResult::default();
    }
    if let Ok(cached) = LAST_CHECK.lock() {
        if let Some(result) = cached.as_ref() {
            return result.clone();
        }
    }
    let state = read_state(&app);
    if !state_is_current(&state, &app.package_info().version.to_string()) {
        return UpdateCheckResult::default();
    }
    result_from_state(&state)
}

fn parse_rfc3339_utc(value: &str) -> Option<i64> {
    if value.len() < 20 || !value.ends_with('Z') {
        return None;
    }
    let bytes = value.as_bytes();
    if bytes[4] != b'-' || bytes[7] != b'-' || bytes[10] != b'T' {
        return None;
    }
    let year: i64 = value.get(0..4)?.parse().ok()?;
    let month: i64 = value.get(5..7)?.parse().ok()?;
    let day: i64 = value.get(8..10)?.parse().ok()?;
    let hour: i64 = value.get(11..13)?.parse().ok()?;
    let minute: i64 = value.get(14..16)?.parse().ok()?;
    let second: i64 = value.get(17..19)?.parse().ok()?;
    if !(1..=12).contains(&month)
        || !(1..=31).contains(&day)
        || hour > 23
        || minute > 59
        || second > 60
    {
        return None;
    }
    let days = days_from_civil(year, month, day);
    Some(days * 86_400 + hour * 3_600 + minute * 60 + second)
}

/// Howard Hinnant's days-from-civil algorithm.
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = if year >= 0 { year } else { year - 399 } / 400;
    let year_of_era = year - era * 400;
    let shifted_month = if month > 2 { month - 3 } else { month + 9 };
    let day_of_year = (153 * shifted_month + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

#[cfg(test)]
mod tests {
    use super::{
        cache_remaining, days_from_civil, install_attempted_recently, parse_rfc3339_utc,
        state_is_current, PersistedUpdateState, CHECK_INTERVAL_SECS,
    };
    use std::time::Duration;

    #[test]
    fn a_negative_result_expires_while_the_same_version_is_running() {
        let state = PersistedUpdateState {
            last_check: 1_000,
            app_version: "3.10.6".into(),
            ..Default::default()
        };
        assert_eq!(
            cache_remaining(&state, "3.10.6", 1_000),
            Some(Duration::from_secs(600))
        );
        assert_eq!(
            cache_remaining(&state, "3.10.6", 1_000 + CHECK_INTERVAL_SECS - 1),
            Some(Duration::from_secs(1))
        );
        assert_eq!(
            cache_remaining(&state, "3.10.6", 1_000 + CHECK_INTERVAL_SECS),
            None
        );
    }

    #[test]
    fn ignores_cached_results_from_other_versions_or_future_timestamps() {
        let state = PersistedUpdateState {
            last_check: 1_000,
            app_version: "3.10.6".into(),
            version: "3.10.7".into(),
            ..Default::default()
        };
        assert_eq!(cache_remaining(&state, "3.10.7", 1_001), None);
        assert_eq!(cache_remaining(&state, "3.10.6", 999), None);
        assert_eq!(
            cache_remaining(&PersistedUpdateState::default(), "3.10.6", 1_000),
            None
        );
    }

    #[test]
    fn parses_tauri_action_pub_date() {
        assert_eq!(parse_rfc3339_utc("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(
            parse_rfc3339_utc("2026-09-13T18:14:46Z"),
            Some(1_789_323_286)
        );
        assert_eq!(
            parse_rfc3339_utc("2026-09-13T18:14:46.123Z"),
            Some(1_789_323_286)
        );
    }

    #[test]
    fn rejects_non_utc_and_malformed_dates() {
        assert_eq!(parse_rfc3339_utc("2026-09-13T18:14:46+02:00"), None);
        assert_eq!(parse_rfc3339_utc("not-a-date"), None);
        assert_eq!(parse_rfc3339_utc("2026-13-40T99:99:99Z"), None);
    }

    #[test]
    fn computes_civil_days() {
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(days_from_civil(2026, 9, 13), 20_709);
    }

    #[test]
    fn parses_legacy_update_state_without_attempt_fields() {
        let state: PersistedUpdateState = serde_json::from_str(
            r#"{"last_check":1,"app_version":"3.8.7","version":"3.8.8","date":"2026-09-13T18:14:46Z"}"#,
        )
        .expect("legacy state parses");
        assert_eq!(state.attempted_version, "");
        assert_eq!(state.attempted_at, 0);
    }

    #[test]
    fn skips_recent_install_attempts_only() {
        let state = PersistedUpdateState {
            attempted_version: "3.8.8".into(),
            attempted_at: 1_000,
            ..Default::default()
        };

        assert!(install_attempted_recently(&state, "3.8.8", 1_000 + 3_600));
        assert!(!install_attempted_recently(
            &state,
            "3.8.8",
            1_000 + 24 * 60 * 60
        ));
        assert!(!install_attempted_recently(&state, "3.8.9", 1_000 + 3_600));

        let empty = PersistedUpdateState::default();
        assert!(!install_attempted_recently(&empty, "3.8.8", 1_000));
    }

    #[test]
    fn persisted_state_only_applies_to_the_version_that_wrote_it() {
        // State written by 3.8.7 saying "3.9.1 is available" must not surface
        // once 3.9.1 is installed, or the badge sticks for a whole session.
        let state = PersistedUpdateState {
            app_version: "3.8.7".into(),
            version: "3.9.1".into(),
            ..Default::default()
        };

        assert!(state_is_current(&state, "3.8.7"));
        assert!(!state_is_current(&state, "3.9.1"));
    }
}
