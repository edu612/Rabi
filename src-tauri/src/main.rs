#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agent_alerts;
mod agent_completion;
mod autostart;
mod battery;
mod bluetooth;
mod brightness;
mod buds;
mod chat_pdf;
mod chat_usage;
mod chatgpt;
mod clipboard_history;
mod commands;
mod diagnostics;
mod document_tools;
mod downloads;
mod free_chat;
mod google_calendar;
mod google_calendar_account;
mod i18n;
mod island_privacy;
mod jack;
mod mascot;
mod media;
mod onboarding;
mod pdf_word;
mod services;
mod settings_window;
mod shelf;
mod shelf_image;
mod shelf_preview;
mod shelf_share;
mod state;
mod temp_cleanup;
mod tray;
mod types;
mod updater;
mod usb;
mod utils;
mod wifi;
mod window_region;
mod windows_alerts;
mod workspace_bridge;

use std::sync::atomic::Ordering;
use tauri::Manager;
use windows::core::BOOL;
use windows::Win32::System::Console::SetConsoleCtrlHandler;
use windows::Win32::System::Console::{CTRL_BREAK_EVENT, CTRL_CLOSE_EVENT, CTRL_C_EVENT};

use crate::commands::*;
use crate::services::*;
use crate::state::*;
use crate::utils::*;

unsafe extern "system" fn ctrl_handler(ctrl_type: u32) -> BOOL {
    if ctrl_type == CTRL_C_EVENT || ctrl_type == CTRL_BREAK_EVENT || ctrl_type == CTRL_CLOSE_EVENT {
        if taskbar_marker_exists() {
            restore_taskbar_after_crash();
        }
        set_native_osd_suppressed(false);
    }
    BOOL(0)
}

fn main() {
    unsafe {
        let _ = SetConsoleCtrlHandler(Some(ctrl_handler), true);
    }

    // Single-instance enforcement
    unsafe {
        use windows::Win32::Foundation::{CloseHandle, GetLastError};
        use windows::Win32::System::Threading::{
            CreateEventW, CreateMutexW, OpenEventW, SetEvent, SYNCHRONIZATION_ACCESS_RIGHTS,
        };

        let mutex_name: Vec<u16> = "BloomSingleInstance"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        let event_name: Vec<u16> = "BloomOpenSettings"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();

        let h_mutex = CreateMutexW(None, true, windows::core::PCWSTR(mutex_name.as_ptr())).ok();
        let err = GetLastError();

        if err.0 == 183 {
            // Another instance is already running — signal it to open settings
            if let Ok(h_event) = OpenEventW(
                SYNCHRONIZATION_ACCESS_RIGHTS(0x00100002),
                false,
                windows::core::PCWSTR(event_name.as_ptr()),
            ) {
                let _ = SetEvent(h_event);
                let _ = CloseHandle(h_event);
            }
            if let Some(h) = h_mutex {
                let _ = CloseHandle(h);
            }
            return;
        }

        if let Ok(h_event) = CreateEventW(
            None,
            false,
            false,
            windows::core::PCWSTR(event_name.as_ptr()),
        ) {
            let _ = SINGLE_INSTANCE_EVENT_HANDLE.set(h_event.0 as isize);
        }
        if let Some(h) = h_mutex {
            let _ = SINGLE_INSTANCE_MUTEX_HANDLE.set(h.0 as isize);
        }
    }

    diagnostics::initialize();
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_drag::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .invoke_handler(tauri::generate_handler![
            autostart::repair_autostart,
            agent_alerts::agent_alert_status,
            agent_alerts::configure_agent_alert,
            agent_alerts::test_agent_alert,
            agent_alerts::agent_alerts_quiet,
            chatgpt::chatgpt_status,
            chatgpt::chatgpt_avatar,
            chatgpt::open_chat_settings,
            chatgpt::take_chat_settings_request,
            chatgpt::chatgpt_sign_in,
            chatgpt::chatgpt_sign_out,
            chatgpt::chatgpt_models,
            chatgpt::chatgpt_usage,
            chat_pdf::chat_export_pdf,
            chatgpt::chatgpt_send,
            chatgpt::chatgpt_stop,
            chatgpt::chatgpt_history_list,
            chatgpt::chatgpt_history_open,
            chatgpt::chatgpt_history_save,
            chatgpt::chatgpt_history_delete,
            open_settings_window,
            close_settings_window,
            open_wifi_settings,
            open_sound_settings,
            open_notification_center,
            set_ignore_cursor_events,
            set_window_height,
            resize_settings_window,
            hide_overlay,
            set_splash_fullscreen,
            onboarding::get_onboarding_completed,
            onboarding::complete_onboarding,
            onboarding::open_onboarding,
            onboarding::set_onboarding_active,
            sync_overlay_position,
            media_play_pause,
            get_media_state,
            media_next,
            media_previous,
            media_seek,
            open_media_source_app,
            change_notch_mode,
            sync_appbar,
            open_app,
            update_notch_rect,
            window_region::set_window_region,
            set_notch_hovered,
            set_notch_visible,
            services::notch_surface_visible,
            setup_shelf_drop,
            shelf_thumbnail,
            shelf_drag_icon,
            shelf_prune,
            shelf_open,
            shelf_image::shelf_image_preview,
            shelf_image::shelf_export_image,
            document_tools::document_run,
            pdf_word::document_to_word,
            clipboard_history::clipboard_history_read,
            clipboard_history::clipboard_history_use_image,
            clipboard_history::clipboard_history_prune,
            island_privacy::island_privacy_snapshot,
            windows_alerts::island_notifications_request,
            windows_alerts::island_notifications_list,
            windows_alerts::windows_notice_apps,
            windows_alerts::island_notification_action,
            windows_alerts::island_notifications_clear,
            shelf_share::shelf_share_start,
            shelf_share::shelf_share_stop,
            downloads::recent_downloads,
            workspace_bridge::shelf_capture_image,
            workspace_bridge::workspace_windows,
            workspace_bridge::workspace_park,
            workspace_bridge::workspace_reopen,
            free_chat::rabi_free_status,
            free_chat::rabi_free_login,
            free_chat::rabi_free_logout,
            free_chat::rabi_free_models,
            get_tray_apps,
            show_tray_context_menu,
            activate_tray_icon,
            get_app_icon,
            quit_bloom,
            restart_bloom,
            get_volume,
            get_volume_state,
            get_brightness,
            set_volume,
            get_audio_sessions,
            google_calendar::calendar_connected,
            google_calendar::calendar_connect,
            google_calendar::calendar_disconnect,
            google_calendar::calendar_feed,
            google_calendar::calendar_source,
            google_calendar_account::calendar_account_status,
            google_calendar_account::calendar_import_client,
            google_calendar_account::calendar_sign_in,
            google_calendar_account::calendar_account_events,
            temp_cleanup::boost_temporary_files,
            set_app_volume,
            set_app_mute,
            set_volume_mixer_rect,
            clear_volume_mixer_rect,
            save_setting,
            i18n::set_tray_language,
            load_settings,
            settings_file_readable,
            get_wifi_status,
            set_wifi_state,
            get_bluetooth_state,
            set_bluetooth_state,
            open_bluetooth_settings,
            open_airplane_mode_settings,
            set_brightness,
            get_battery_saver_state,
            open_battery_saver_settings,
            battery::get_battery_details,
            get_system_accent_color,
            get_cpu_usage,
            get_idle_seconds,
            mascot::mascot_player_audible,
            mascot::mascot_window_sync,
            mascot::mascot_avoid_fullscreen,
            get_ram_usage,
            get_disk_space,
            get_network_speed,
            export_settings_to_file,
            import_settings_from_file,
            reset_settings,
            updater::check_for_updates,
            updater::install_update,
            updater::get_update_state,
            updater::open_update_settings,
            updater::take_update_settings_request,
            updater::release_feed_configured,
            wifi::wifi_list_networks,
            wifi::wifi_scan,
            wifi::wifi_connect,
            wifi::wifi_disconnect,
            wifi::wifi_forget,
            wifi::wifi_open_settings,
            bluetooth::bluetooth_list_devices,
            bluetooth::bluetooth_set_connected,
            bluetooth::bluetooth_discovery,
            bluetooth::bluetooth_pair,
            bluetooth::bluetooth_pairing_respond,
            bluetooth::bluetooth_unpair,
            bluetooth::bluetooth_refresh_buds,
            usb::usb_list_devices,
            jack::jack_list_devices
        ])
        .setup(|app| {
            autostart::repair_autostart(app.handle().clone());
            workspace_bridge::start_shortcut(app.handle().clone());
            if let Err(error) = onboarding::initialize(app.handle()) {
                crate::diagnostics::record("onboarding_state", &error);
            }
            init_taskbar_marker(app.handle());
            // Populate the settings cache before anything else: a webview can
            // invoke save_setting as soon as it loads, which happens before the
            // rest of this hook runs.
            crate::utils::init_settings_cache(app.handle());
            downloads::start(app.handle().clone());
            agent_alerts::setup(app.handle());
            // Crash-recovery: if a previous session was force-killed while the native
            // taskbar was hidden by an older installation, restore it once.
            if taskbar_marker_exists() {
                restore_taskbar_after_crash();
            }

            // Keep the update badge fresh even when Rabi stays open for days.
            {
                let app_handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    updater::run_update_monitor(app_handle).await;
                });
            }

            let window = app.get_webview_window("main").unwrap();
            // tao rebuilds the extended style from its own flags whenever one
            // changes (show, hide, ...). With its ignore-cursor flag on, every
            // rebuild keeps the notch window layered, which its window region
            // needs to stay transparent; set_click_through then drives the
            // click-through bit directly. The worst a rebuild does is make the
            // window click-through until the next cursor update.
            let _ = window.set_ignore_cursor_events(true);
            watch_layered_surface(&window);
            // Sync window rects initially and on event
            let win_clone = window.clone();
            let update_main_rect = move || {
                if let (Ok(p), Ok(s)) = (win_clone.outer_position(), win_clone.outer_size()) {
                    if let Ok(mut lock) = MAIN_WINDOW_RECT.lock() {
                        *lock = Some((p, s));
                    }
                }
            };

            update_main_rect();

            let u_main = update_main_rect.clone();
            let handle_for_events = app.handle().clone();
            window.on_window_event(move |e| match e {
                tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
                    u_main();
                    sync_overlays(&handle_for_events);
                }
                tauri::WindowEvent::ScaleFactorChanged { .. } => {
                    // Re-evaluate against the configured notch mode instead of
                    // registering unconditionally: on wake / display re-init a
                    // scale change in smart/peek mode must not reserve the top
                    // strip (issue #109).
                    let h = handle_for_events.clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                        reconcile_main_appbar(&h);
                        sync_overlays(&h);
                    });
                }
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    restore_taskbar_and_exit(&handle_for_events);
                }
                _ => {}
            });

            // Size the overlay before it becomes layered below:
            // watch_layered_surface's listener misses resizes made during setup.
            sync_overlays(app.handle());

            // Initialize the overlay window — on Windows, set_position doesn't
            // take effect on a window that has never been shown. Show it once
            // to register it with the compositor, then hide immediately.
            if let Some(ov_win) = app.get_webview_window("overlay") {
                // Layered from the start, like the notch (see
                // set_click_through): the overlay has a window region too.
                let _ = ov_win.set_ignore_cursor_events(true);
                watch_layered_surface(&ov_win);
                let _ = ov_win.show();
                let _ = ov_win.hide();
                let overlay_handle = app.handle().clone();
                ov_win.on_window_event(move |e| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                        api.prevent_close();
                        restore_taskbar_and_exit(&overlay_handle);
                    }
                });
            }

            watch_webview_processes(app.handle());
            setup_mouse_hook(app.handle().clone());
            setup_display_change_monitor(app.handle().clone());
            setup_window_change_hook();
            {
                // Initialize before the scan so its results are actually stored.
                let _ = crate::state::INSTALLED_APPS_CACHE.set(std::sync::Mutex::new(Vec::new()));
            }
            trigger_app_scan();
            brightness::start(app.handle().clone());
            let tx = setup_system_worker(app.handle().clone());
            let _ = COMMAND_SENDER.set(tx.clone());

            setup_audio_visualization(app.handle().clone());
            mascot::watch_players(app.handle().clone());
            setup_settings_watcher(app.handle().clone());
            diagnostics::record("services_ready", "hooks and settings watcher initialized");
            wifi::setup_wifi_notifications(app.handle().clone());
            bluetooth::setup_bluetooth_notifications(app.handle().clone());
            usb::setup_usb_notifications(app.handle().clone());
            jack::setup_jack_notifications(app.handle().clone());

            // Listen for second-instance signal to open settings
            if let Some(&h_event) = SINGLE_INSTANCE_EVENT_HANDLE.get() {
                if h_event != 0 {
                    let app_handle = app.handle().clone();
                    std::thread::spawn(move || {
                        use windows::Win32::Foundation::{HANDLE, WAIT_OBJECT_0};
                        use windows::Win32::System::Threading::{WaitForSingleObject, INFINITE};
                        let h_event = HANDLE(h_event as *mut _);
                        loop {
                            let result = unsafe { WaitForSingleObject(h_event, INFINITE) };
                            if result == WAIT_OBJECT_0 {
                                crate::commands::open_settings_window(app_handle.clone());
                            }
                        }
                    });
                }
            }

            {
                use tauri::menu::{Menu, MenuItem};
                use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
                let quit_item = MenuItem::with_id(app, "quit", "Quit Rabi", true, None::<&str>)?;
                let restart_item =
                    MenuItem::with_id(app, "restart", "Restart Rabi", true, None::<&str>)?;
                let settings_item =
                    MenuItem::with_id(app, "settings", "Open Settings", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&settings_item, &restart_item, &quit_item])?;
                app.manage(i18n::TrayMessages {
                    settings: settings_item,
                    restart: restart_item,
                    quit: quit_item,
                });
                let locale = get_setting_str(app.handle(), "bloom-language").unwrap_or_default();
                let _ = i18n::set_tray_language(app.handle().clone(), locale);
                let ah = app.handle().clone();
                TrayIconBuilder::new()
                    .icon(app.default_window_icon().unwrap().clone())
                    .tooltip("Rabi")
                    .menu(&menu)
                    .on_menu_event(move |_, event| match event.id().as_ref() {
                        "quit" => {
                            diagnostics::record("shutdown", "source=tray");
                            SHUTTING_DOWN.store(true, Ordering::Relaxed);
                            crate::commands::release_appbars(&ah);
                            if taskbar_marker_exists() {
                                restore_taskbar_after_crash();
                            }
                            set_native_osd_suppressed(false);

                            ah.exit(0);
                        }
                        "restart" => {
                            diagnostics::record("restart", "source=tray");
                            SHUTTING_DOWN.store(true, Ordering::Relaxed);
                            crate::commands::release_appbars(&ah);
                            if let Some(w) = ah.get_webview_window("settings") {
                                let _ = w.destroy();
                            }
                            if taskbar_marker_exists() {
                                restore_taskbar_after_crash();
                            }
                            set_native_osd_suppressed(false);
                            close_single_instance_handles();

                            ah.restart();
                        }
                        "settings" => {
                            crate::commands::open_settings_window(ah.clone());
                        }
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            crate::commands::open_settings_window(tray.app_handle().clone());
                        }
                    })
                    .build(app)?;
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");
    app.run(|_, event| {
        if let tauri::RunEvent::Exit = event {
            diagnostics::record("exit", "restoring native taskbar");
            if taskbar_marker_exists() {
                restore_taskbar_after_crash();
            }
            set_native_osd_suppressed(false);
        }
    });
}
