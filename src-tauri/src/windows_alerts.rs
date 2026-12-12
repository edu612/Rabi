use serde::Serialize;
use tauri::WebviewWindow;
use windows::UI::Notifications::{
    KnownNotificationBindings,
    Management::{UserNotificationListener, UserNotificationListenerAccessStatus},
    NotificationKinds, UserNotification,
};

fn interpret(status: UserNotificationListenerAccessStatus) -> &'static str {
    match status {
        UserNotificationListenerAccessStatus::Allowed => "allowed",
        UserNotificationListenerAccessStatus::Denied => "denied",
        _ => "prompt",
    }
}

fn listener() -> Result<(UserNotificationListener, &'static str), &'static str> {
    let listener = UserNotificationListener::Current().map_err(|_| "unsupported")?;
    let status = interpret(listener.GetAccessStatus().map_err(|_| "unsupported")?);
    Ok((listener, status))
}

fn allowed() -> Result<UserNotificationListener, &'static str> {
    let (listener, status) = listener()?;
    if status == "allowed" {
        Ok(listener)
    } else {
        Err(status)
    }
}

#[tauri::command]
pub async fn island_notifications_request(window: WebviewWindow) -> &'static str {
    if !matches!(window.label(), "main" | "settings") {
        return "unsupported";
    }
    let (send, receive) = tokio::sync::oneshot::channel();
    if window
        .run_on_main_thread(move || {
            let listener = match listener() {
                Ok((listener, "prompt")) => listener,
                Ok((_, status)) | Err(status) => {
                    let _ = send.send(status);
                    return;
                }
            };
            let result = listener.RequestAccessAsync().map_err(|_| "unsupported");
            match result {
                Ok(operation) => {
                    std::thread::spawn(move || {
                        let _ = send.send(operation.join().map(interpret).unwrap_or("unsupported"));
                    });
                }
                Err(reason) => {
                    let _ = send.send(reason);
                }
            }
        })
        .is_err()
    {
        return "unsupported";
    }
    receive.await.unwrap_or("unsupported")
}

#[derive(Serialize)]
pub struct Notice {
    id: u32,
    app: String,
    title: String,
    body: String,
    time: u64,
}

fn read_notice(item: UserNotification) -> Option<Notice> {
    let info = item.AppInfo().ok()?;
    let app = info.DisplayInfo().ok()?.DisplayName().ok()?.to_string();
    let visual = item.Notification().ok()?.Visual().ok()?;
    let binding = visual
        .GetBinding(&KnownNotificationBindings::ToastGeneric().ok()?)
        .ok()?;
    let lines = binding.GetTextElements().ok()?;
    let mut lines = lines
        .into_iter()
        .filter_map(|line| line.Text().ok().map(|text| text.to_string()));
    let title = lines.next()?.chars().take(150).collect();
    let body = lines
        .take(5)
        .collect::<Vec<_>>()
        .join("\n")
        .chars()
        .take(700)
        .collect();
    let time = item
        .CreationTime()
        .ok()?
        .UniversalTime
        .saturating_sub(116_444_736_000_000_000)
        / 10_000;
    Some(Notice {
        id: item.Id().ok()?,
        app,
        title,
        body,
        time: time.max(0) as u64,
    })
}

#[tauri::command]
pub async fn island_notifications_list(window: WebviewWindow) -> Result<Vec<Notice>, &'static str> {
    if window.label() != "main" {
        return Err("unsupported");
    }
    tauri::async_runtime::spawn_blocking(move || {
        let listener = allowed()?;
        let items = listener
            .GetNotificationsAsync(NotificationKinds::Toast)
            .map_err(|_| "failed")?
            .join()
            .map_err(|_| "failed")?;
        let mut visible: Vec<_> = items.into_iter().filter_map(read_notice).collect();
        visible.sort_by_key(|notice| std::cmp::Reverse(notice.time));
        visible.truncate(24);
        Ok(visible)
    })
    .await
    .map_err(|_| "failed")?
}

#[tauri::command]
pub async fn windows_notice_apps(window: WebviewWindow) -> Result<Vec<String>, &'static str> {
    if window.label() != "settings" {
        return Err("unsupported");
    }
    tauri::async_runtime::spawn_blocking(|| {
        let listener = allowed()?;
        let items = listener
            .GetNotificationsAsync(NotificationKinds::Toast)
            .map_err(|_| "failed")?
            .join()
            .map_err(|_| "failed")?;
        let mut apps: Vec<_> = items
            .into_iter()
            .filter_map(|notice| {
                notice
                    .AppInfo()
                    .ok()?
                    .DisplayInfo()
                    .ok()?
                    .DisplayName()
                    .ok()
            })
            .map(|name| name.to_string())
            .collect();
        apps.sort_unstable();
        apps.dedup();
        Ok(apps)
    })
    .await
    .map_err(|_| "failed")?
}

#[tauri::command]
pub fn island_notification_action(
    window: WebviewWindow,
    id: u32,
    dismiss: bool,
) -> Result<(), &'static str> {
    if window.label() != "main" {
        return Err("unsupported");
    }
    let listener = allowed()?;
    if dismiss {
        return listener.RemoveNotification(id).map_err(|_| "failed");
    }
    let app = listener
        .GetNotification(id)
        .and_then(|notice| notice.AppInfo())
        .and_then(|app| app.AppUserModelId())
        .map_err(|_| "failed")?;
    let id = app.to_string();
    if id.is_empty()
        || id
            .chars()
            .any(|character| character.is_control() || matches!(character, '\\' | '/' | '"'))
    {
        return Err("failed");
    }
    std::process::Command::new("explorer.exe")
        .arg(format!(r"shell:AppsFolder\{id}"))
        .spawn()
        .map(|_| ())
        .map_err(|_| "failed")
}

#[tauri::command]
pub async fn island_notifications_clear(window: WebviewWindow) -> Result<bool, &'static str> {
    if window.label() != "main" {
        return Err("unsupported");
    }
    tauri::async_runtime::spawn_blocking(|| {
        let listener = allowed()?;
        if listener.ClearNotifications().is_ok() {
            return Ok(true);
        }
        let toasts = listener
            .GetNotificationsAsync(NotificationKinds::Toast)
            .map_err(|_| "failed")?
            .join()
            .map_err(|_| "failed")?;
        let mut complete = true;
        for item in toasts {
            if item
                .Id()
                .and_then(|id| listener.RemoveNotification(id))
                .is_err()
            {
                complete = false;
            }
        }
        Ok(complete)
    })
    .await
    .map_err(|_| "failed")?
}
