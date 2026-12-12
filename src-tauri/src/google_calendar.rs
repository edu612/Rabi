use std::{
    fs,
    path::PathBuf,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::Mutex;

static CALENDAR: Mutex<Option<(Instant, String)>> = Mutex::const_new(None);
const MAX_FEED_BYTES: usize = 4 * 1024 * 1024;

fn path(app: &AppHandle) -> Result<PathBuf, &'static str> {
    app.path()
        .app_local_data_dir()
        .map(|dir| dir.join("google-calendar.dpapi"))
        .map_err(|_| "storage")
}

fn preferred_path(app: &AppHandle) -> Result<PathBuf, &'static str> {
    Ok(path(app)?.with_file_name("google-calendar-source"))
}

pub(crate) fn prefer_account(app: &AppHandle) -> Result<(), &'static str> {
    match fs::remove_file(preferred_path(app)?) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err("storage"),
    }
}

#[tauri::command]
pub fn calendar_source(app: AppHandle) -> Result<Option<&'static str>, &'static str> {
    let linked = path(&app)?.is_file();
    if linked && preferred_path(&app)?.is_file() {
        Ok(Some("ical"))
    } else if crate::google_calendar_account::connected(&app).unwrap_or(false) {
        Ok(Some("account"))
    } else {
        Ok(linked.then_some("ical"))
    }
}

fn google_url(value: &str) -> Result<reqwest::Url, &'static str> {
    let value = value.trim().trim_matches(['"', '<', '>']).trim();
    let mut url = reqwest::Url::parse(value).map_err(|_| "address")?;
    if url.scheme() == "webcal" {
        let (_, address) = value.split_once(':').ok_or("address")?;
        url = reqwest::Url::parse(&format!("https:{address}")).map_err(|_| "address")?;
    }
    if url.scheme() != "https"
        || !matches!(
            url.host_str(),
            Some("calendar.google.com" | "www.google.com")
        )
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !url.path().starts_with("/calendar/ical/")
        || !url.path().ends_with("/basic.ics")
    {
        return Err("address");
    }
    url.set_host(Some("calendar.google.com"))
        .map_err(|_| "address")?;
    Ok(url)
}

async fn download(url: reqwest::Url) -> Result<String, &'static str> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(25))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 3 && google_url(attempt.url().as_str()).is_ok() {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|_| "network")?;
    let mut response = client.get(url).send().await.map_err(|_| "network")?;
    if response.status().is_client_error() || response.status().is_redirection() {
        return Err("access");
    }
    if !response.status().is_success() {
        return Err("unavailable");
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "network")? {
        if bytes.len() + chunk.len() > MAX_FEED_BYTES {
            return Err("size");
        }
        bytes.extend_from_slice(&chunk);
    }
    let feed = String::from_utf8(bytes).map_err(|_| "format")?;
    if !feed
        .trim_start_matches(|character: char| character == '\u{feff}' || character.is_whitespace())
        .starts_with("BEGIN:VCALENDAR")
    {
        return Err("format");
    }
    Ok(feed
        .trim_start_matches(|character: char| character == '\u{feff}' || character.is_whitespace())
        .to_owned())
}

#[tauri::command]
pub fn calendar_connected(app: AppHandle) -> Result<bool, &'static str> {
    Ok(path(&app)?.is_file() || crate::google_calendar_account::connected(&app)?)
}

#[tauri::command]
pub async fn calendar_connect(app: AppHandle, address: String) -> Result<(), &'static str> {
    let url = google_url(&address)?;
    let mut cache = CALENDAR.lock().await;
    let feed = download(url.clone()).await?;
    crate::chatgpt::save_protected(&path(&app)?, url.as_str().as_bytes())?;
    fs::write(preferred_path(&app)?, b"ical").map_err(|_| "storage")?;
    *cache = Some((Instant::now(), feed));
    let _ = app.emit("google-calendar-changed", ());
    Ok(())
}

#[tauri::command]
pub async fn calendar_disconnect(app: AppHandle) -> Result<(), &'static str> {
    crate::google_calendar_account::disconnect(&app).await?;
    let mut cache = CALENDAR.lock().await;
    match fs::remove_file(path(&app)?) {
        Ok(()) => (),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => (),
        Err(_) => return Err("storage"),
    }
    prefer_account(&app)?;
    *cache = None;
    let _ = app.emit("google-calendar-changed", ());
    Ok(())
}

#[tauri::command]
pub async fn calendar_feed(app: AppHandle, refresh: bool) -> Result<Option<String>, &'static str> {
    let mut cache = CALENDAR.lock().await;
    if let Some((at, feed)) = cache.as_ref() {
        if !refresh && at.elapsed() < Duration::from_secs(600) {
            return Ok(Some(feed.clone()));
        }
    }
    let bytes = match fs::read(path(&app)?) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("storage"),
    };
    let address = crate::chatgpt::protect(&bytes, false)?;
    let address = std::str::from_utf8(&address).map_err(|_| "storage")?;
    match download(google_url(address)?).await {
        Ok(feed) => {
            *cache = Some((Instant::now(), feed.clone()));
            Ok(Some(feed))
        }
        Err(_) if !refresh && cache.is_some() => Ok(cache.as_ref().map(|(_, feed)| feed.clone())),
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_google_calendar_feeds_are_allowed() {
        assert!(google_url(
            "https://calendar.google.com/calendar/ical/example/private-test/basic.ics"
        )
        .is_ok());
        assert!(google_url("http://calendar.google.com/calendar/ical/example/basic.ics").is_err());
        assert!(google_url(
            "https://calendar.google.com.example.org/calendar/ical/example/basic.ics"
        )
        .is_err());
        assert!(google_url("https://calendar.google.com/redirect/basic.ics").is_err());
        assert_eq!(
            google_url("<webcal://www.google.com/calendar/ical/example/private-test/basic.ics>")
                .unwrap()
                .as_str(),
            "https://calendar.google.com/calendar/ical/example/private-test/basic.ics"
        );
    }
}
