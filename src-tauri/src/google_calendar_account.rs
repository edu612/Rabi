use crate::chatgpt::{client, now, protect, save_protected, secret, wait_callback, CALLBACK_PATH};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ring::digest::{digest, SHA256};
use serde::{Deserialize, Serialize};
use std::{fs, io::Read, path::PathBuf};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;
use tokio::{net::TcpListener, sync::Mutex};

const SCOPE: &str = "https://www.googleapis.com/auth/calendar.events.readonly";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const EVENTS: &str = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
static ACCOUNT: Mutex<()> = Mutex::const_new(());
static SIGNIN: Mutex<()> = Mutex::const_new(());

#[derive(Serialize, Deserialize)]
struct DesktopClient {
    client_id: String,
    client_secret: String,
}

#[derive(Deserialize)]
struct DesktopFile {
    installed: DesktopClient,
}

#[derive(Serialize, Deserialize)]
struct SavedAccount {
    client: DesktopClient,
    grant: Option<SavedGrant>,
}

#[derive(Serialize, Deserialize)]
struct SavedGrant {
    access_token: String,
    refresh_token: String,
    expires_at: u64,
}

#[derive(Deserialize)]
struct Grant {
    access_token: Option<String>,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
    scope: Option<String>,
    error: Option<String>,
}

#[derive(Serialize)]
pub struct CalendarAccountStatus {
    configured: bool,
    connected: bool,
}

fn path(app: &AppHandle) -> Result<PathBuf, &'static str> {
    app.path()
        .app_local_data_dir()
        .map(|dir| dir.join("google-calendar-account.dpapi"))
        .map_err(|_| "storage")
}

fn load(app: &AppHandle) -> Result<Option<SavedAccount>, &'static str> {
    let bytes = match fs::read(path(app)?) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            let resource = app
                .path()
                .resource_dir()
                .map_err(|_| "storage")?
                .join("google-oauth-client.json");
            return match fs::read(resource) {
                Ok(bytes) => read_desktop_client(&bytes).map(|client| {
                    Some(SavedAccount {
                        client,
                        grant: None,
                    })
                }),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
                Err(_) => Err("storage"),
            };
        }
        Err(_) => return Err("storage"),
    };
    serde_json::from_slice(&protect(&bytes, false)?)
        .map(Some)
        .map_err(|_| "storage")
}

fn save(app: &AppHandle, data: &SavedAccount) -> Result<(), &'static str> {
    save_protected(
        &path(app)?,
        &serde_json::to_vec(data).map_err(|_| "storage")?,
    )
}

fn read_desktop_client(bytes: &[u8]) -> Result<DesktopClient, &'static str> {
    let file: DesktopFile =
        serde_json::from_slice(bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes))
            .map_err(|_| "desktopClient")?;
    let id = &file.installed.client_id;
    let secret = &file.installed.client_secret;
    if !id.ends_with(".apps.googleusercontent.com")
        || id.len() > 256
        || secret.is_empty()
        || secret.len() > 256
        || id.chars().any(char::is_whitespace)
        || secret.chars().any(char::is_whitespace)
    {
        return Err("desktopClient");
    }
    Ok(file.installed)
}

#[tauri::command]
pub fn calendar_account_status(app: AppHandle) -> Result<CalendarAccountStatus, &'static str> {
    let account = load(&app)?;
    Ok(CalendarAccountStatus {
        configured: account.is_some(),
        connected: account.is_some_and(|data| data.grant.is_some()),
    })
}

pub(crate) fn connected(app: &AppHandle) -> Result<bool, &'static str> {
    Ok(load(app)?.is_some_and(|account| account.grant.is_some()))
}

#[tauri::command]
pub async fn calendar_import_client(app: AppHandle, file: PathBuf) -> Result<(), &'static str> {
    let _signin = SIGNIN.try_lock().map_err(|_| "busy")?;
    let _account = ACCOUNT.lock().await;
    if file
        .extension()
        .and_then(|value| value.to_str())
        .is_none_or(|extension| !extension.eq_ignore_ascii_case("json"))
    {
        return Err("desktopClient");
    }
    let mut bytes = Vec::new();
    fs::File::open(file)
        .map_err(|_| "desktopClient")?
        .take(32_769)
        .read_to_end(&mut bytes)
        .map_err(|_| "desktopClient")?;
    if bytes.len() > 32_768 {
        return Err("desktopClient");
    }
    let client = read_desktop_client(&bytes)?;
    let existing = load(&app)?;
    let grant = existing.and_then(|account| {
        (account.client.client_id == client.client_id)
            .then_some(account.grant)
            .flatten()
    });
    save(&app, &SavedAccount { client, grant })?;
    let _ = app.emit("google-calendar-changed", ());
    Ok(())
}

async fn exchange(
    http: &reqwest::Client,
    fields: &[(&str, &str)],
    previous: Option<String>,
) -> Result<SavedGrant, &'static str> {
    let response = http
        .post(TOKEN)
        .form(fields)
        .send()
        .await
        .map_err(|_| "network")?;
    let status = response.status();
    let grant: Grant = response.json().await.map_err(|_| "signin")?;
    if grant.error.as_deref() == Some("invalid_grant") {
        return Err("reconnect");
    }
    if !status.is_success() || grant.error.is_some() {
        return Err("signin");
    }
    if grant
        .scope
        .as_deref()
        .is_some_and(|scopes| !scopes.split_ascii_whitespace().any(|scope| scope == SCOPE))
    {
        return Err("scope");
    }
    Ok(SavedGrant {
        access_token: grant
            .access_token
            .filter(|value| !value.is_empty())
            .ok_or("signin")?,
        refresh_token: grant
            .refresh_token
            .or(previous)
            .filter(|value| !value.is_empty())
            .ok_or("signin")?,
        expires_at: now().saturating_add(grant.expires_in.unwrap_or(3600)),
    })
}

#[tauri::command]
pub async fn calendar_sign_in(app: AppHandle, return_message: String) -> Result<(), &'static str> {
    let _signin = SIGNIN.try_lock().map_err(|_| "busy")?;
    let mut account = load(&app)?.ok_or("desktopClient")?;
    let http = client()?;
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|_| "signin")?;
    let port = listener.local_addr().map_err(|_| "signin")?.port();
    let callback_url = format!("http://127.0.0.1:{port}{CALLBACK_PATH}");
    let state = secret()?;
    let verifier = secret()?;
    let challenge = URL_SAFE_NO_PAD.encode(digest(&SHA256, verifier.as_bytes()));
    let mut authorize = reqwest::Url::parse("https://accounts.google.com/o/oauth2/v2/auth")
        .map_err(|_| "signin")?;
    authorize.query_pairs_mut().extend_pairs([
        ("client_id", account.client.client_id.as_str()),
        ("redirect_uri", &callback_url),
        ("response_type", "code"),
        ("scope", SCOPE),
        ("state", &state),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
        ("access_type", "offline"),
        ("prompt", "select_account consent"),
    ]);
    app.opener()
        .open_url(authorize.as_str(), None::<&str>)
        .map_err(|_| "signin")?;
    let callback = wait_callback(
        listener,
        &state,
        &return_message.chars().take(250).collect::<String>(),
    )
    .await?;
    let code = callback
        .query_pairs()
        .find_map(|(key, value)| (key == "code").then_some(value))
        .ok_or("signin")?;
    let grant = exchange(
        &http,
        &[
            ("client_id", &account.client.client_id),
            ("client_secret", &account.client.client_secret),
            ("code", &code),
            ("code_verifier", &verifier),
            ("redirect_uri", &callback_url),
            ("grant_type", "authorization_code"),
        ],
        None,
    )
    .await?;
    let _account = ACCOUNT.lock().await;
    account.grant = Some(grant);
    save(&app, &account)?;
    crate::google_calendar::prefer_account(&app)?;
    let _ = app.emit("google-calendar-changed", ());
    Ok(())
}

pub(crate) async fn disconnect(app: &AppHandle) -> Result<(), &'static str> {
    let _signin = SIGNIN.try_lock().map_err(|_| "busy")?;
    let _account = ACCOUNT.lock().await;
    let Some(mut account) = load(app)? else {
        return Ok(());
    };
    let Some(grant) = account.grant.take() else {
        return Ok(());
    };
    save(app, &account)?;
    if let Ok(http) = client() {
        tauri::async_runtime::spawn(async move {
            let _ = http
                .post("https://oauth2.googleapis.com/revoke")
                .timeout(std::time::Duration::from_secs(8))
                .form(&[("token", grant.refresh_token)])
                .send()
                .await;
        });
    }
    Ok(())
}

async fn access_token(
    app: &AppHandle,
    http: &reqwest::Client,
    refresh: bool,
) -> Result<Option<String>, &'static str> {
    let _account = ACCOUNT.lock().await;
    let Some(mut account) = load(app)? else {
        return Ok(None);
    };
    let Some(grant) = account.grant.take() else {
        return Ok(None);
    };
    if !refresh && grant.expires_at > now().saturating_add(60) {
        return Ok(Some(grant.access_token));
    }
    let renewed = exchange(
        http,
        &[
            ("client_id", &account.client.client_id),
            ("client_secret", &account.client.client_secret),
            ("refresh_token", &grant.refresh_token),
            ("grant_type", "refresh_token"),
        ],
        Some(grant.refresh_token.clone()),
    )
    .await?;
    let access = renewed.access_token.clone();
    account.grant = Some(renewed);
    save(app, &account)?;
    Ok(Some(access))
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct EventTime {
    date: Option<String>,
    date_time: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEvent {
    id: String,
    summary: Option<String>,
    start: Option<EventTime>,
    end: Option<EventTime>,
    location: Option<String>,
    description: Option<String>,
    hangout_link: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EventPage {
    #[serde(default)]
    items: Vec<CalendarEvent>,
    next_page_token: Option<String>,
}

#[tauri::command]
pub async fn calendar_account_events(
    app: AppHandle,
    start: String,
    end: String,
) -> Result<Option<Vec<CalendarEvent>>, &'static str> {
    if !connected(&app)? {
        return Ok(None);
    }
    let http = client()?;
    let Some(mut token) = access_token(&app, &http, false).await? else {
        return Ok(None);
    };
    let mut events_url = reqwest::Url::parse(EVENTS).map_err(|_| "unavailable")?;
    events_url.query_pairs_mut().extend_pairs([
        ("timeMin", start.as_str()),
        ("timeMax", end.as_str()),
        ("singleEvents", "true"),
        ("orderBy", "startTime"),
        ("maxResults", "250"),
        (
            "fields",
            "nextPageToken,items(id,summary,start,end,location,description,hangoutLink)",
        ),
    ]);
    let mut page_token: Option<String> = None;
    let mut events = Vec::new();
    let mut retried = false;
    for _ in 0..10 {
        let mut url = events_url.clone();
        if let Some(page) = page_token.as_deref() {
            url.query_pairs_mut().append_pair("pageToken", page);
        }
        let response = http
            .get(url)
            .bearer_auth(&token)
            .send()
            .await
            .map_err(|_| "network")?;
        if response.status() == 401 && !retried {
            retried = true;
            let Some(renewed) = access_token(&app, &http, true).await? else {
                return Ok(None);
            };
            token = renewed;
            continue;
        }
        if response.status() == 401 {
            return Err("reconnect");
        }
        let page: EventPage = response
            .error_for_status()
            .map_err(|_| "unavailable")?
            .json()
            .await
            .map_err(|_| "format")?;
        events.extend(page.items);
        match page.next_page_token {
            Some(next) => page_token = Some(next),
            None => return Ok(Some(events)),
        }
    }
    Ok(Some(events))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imports_only_google_desktop_credentials() {
        assert!(read_desktop_client(br#"{"installed":{"client_id":"mock.apps.googleusercontent.com","client_secret":"test-only"}}"#).is_ok());
        assert!(read_desktop_client(br#"{"web":{"client_id":"mock.apps.googleusercontent.com","client_secret":"test-only"}}"#).is_err());
        assert!(read_desktop_client(
            br#"{"installed":{"client_id":"mock.example.com","client_secret":"test-only"}}"#
        )
        .is_err());
    }
}
