use std::{
    fs,
    io::{self, Cursor, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex as SyncMutex,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use futures_util::future::{select, Either};
use reqwest::{Client, Response, StatusCode, Url};
use ring::{
    digest::{digest, SHA256},
    rand::{SecureRandom, SystemRandom},
    signature::{RsaPublicKeyComponents, RSA_PKCS1_2048_8192_SHA256},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{ipc::Channel, AppHandle, Manager, WebviewWindow};
use tauri_plugin_opener::OpenerExt;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::{oneshot, Mutex, MutexGuard},
    time::timeout,
};
use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::{LocalFree, HLOCAL},
        Security::Cryptography::{
            CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
    },
};

use crate::chat_usage::{UsageLog, UsageSummary};

const ISSUER: &str = "https://auth.openai.com";
const AUTHORIZE: &str = "https://auth.openai.com/api/accounts/authorize";
const TOKEN: &str = "https://auth.openai.com/api/accounts/oauth/token";
const DISCOVERY: &str = "https://auth.openai.com/.well-known/openid-configuration";
const JWKS: &str = "https://auth.openai.com/.well-known/jwks.json";
const API: &str = "https://api.openai.com/v1";
const SCOPES: &str =
    "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const PLAN_SCOPE: &str = "chatgpt.tokens.use.direct";
pub(crate) const CALLBACK_PATH: &str = "/auth/callback";
const DYNAMIC_CLIENT: &str = "dynamic_agent_client";
const MAX_MESSAGES: usize = 41;
const HISTORY_MAX_BYTES: usize = 32 * 1024 * 1024;
const ATTACHMENT_MAX_BYTES: usize = 8 * 1024 * 1024;
const ATTACHMENT_CONTEXT_MAX_BYTES: usize = 12 * 1024 * 1024;
const ATTACHMENTS_PER_MESSAGE: usize = 4;
const CHAT_INSTRUCTIONS: &str = "If the user requests a PDF, write the complete document in Markdown, \
    without an introductory note or an enclosing code fence. The user can save the response as a PDF in Rabi. \
    Do not claim to have created a file. If the user requests image generation, tell them they can open \
    ChatGPT Images from Rabi's attachment menu.";

type Outcome<T> = Result<T, &'static str>;

// Bloom is already single-instance. This also serializes token rotation, sign-out
// and authorization within this instance; refresh tokens never reach a webview.
static SESSION_LOCK: Mutex<()> = Mutex::const_new(());
static HISTORY_LOCK: Mutex<()> = Mutex::const_new(());
static GENERATION: SyncMutex<Option<Generation>> = SyncMutex::new(None);
pub(crate) static CHAT_SETTINGS_REQUESTED: AtomicBool = AtomicBool::new(false);

#[derive(Serialize, Deserialize)]
struct SessionFile {
    host: String,
    account: Option<Account>,
}

#[derive(Serialize, Deserialize)]
struct Account {
    client_id: String,
    subject: Option<String>,
    email: Option<String>,
    session: Option<Session>,
    #[serde(default, skip_serializing_if = "UsageLog::is_empty")]
    usage: UsageLog,
}

#[derive(Serialize, Deserialize)]
struct Session {
    access_token: String,
    refresh_token: String,
    id_token: String,
    expires_at: u64,
}

#[derive(Deserialize)]
struct Grant {
    access_token: Option<String>,
    refresh_token: Option<String>,
    id_token: Option<String>,
    scope: Option<String>,
    expires_in: Option<u64>,
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountStatus {
    connected: bool,
    initials: Option<String>,
    generation_protocol: u8,
}

fn access(window: &WebviewWindow) -> Outcome<MutexGuard<'static, ()>> {
    if window.label() != "main" {
        return Err("unavailable");
    }
    SESSION_LOCK.try_lock().map_err(|_| "busy")
}

fn chat_data_dir(app: &AppHandle) -> Outcome<PathBuf> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|_| "storage")?
        .join("chatgpt"))
}

fn path_for(app: &AppHandle) -> Outcome<PathBuf> {
    Ok(chat_data_dir(app)?.join("session.dpapi"))
}

pub(crate) fn protect(input: &[u8], encrypt: bool) -> Outcome<Vec<u8>> {
    let source = CRYPT_INTEGER_BLOB {
        cbData: input.len().try_into().map_err(|_| "storage")?,
        pbData: input.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // DPAPI copies the input and allocates its result with the Windows local heap.
    unsafe {
        if encrypt {
            CryptProtectData(
                &source,
                PCWSTR::null(),
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &source,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        }
        .map_err(|_| "storage")?;
        if output.pbData.is_null() {
            return Err("storage");
        }
        let data = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData.cast())));
        Ok(data)
    }
}

fn load(path: &Path) -> Outcome<SessionFile> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&protect(&bytes, false)?).map_err(|_| "storage"),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(SessionFile {
            host: format!("urn:uuid:{}", uuid::Uuid::new_v4()),
            account: None,
        }),
        Err(_) => Err("storage"),
    }
}

fn save(path: &Path, data: &SessionFile) -> Outcome<()> {
    let bytes = serde_json::to_vec(data).map_err(|_| "storage")?;
    save_protected(path, &bytes)
}

pub(crate) fn save_protected(path: &Path, bytes: &[u8]) -> Outcome<()> {
    let directory = path.parent().ok_or("storage")?;
    fs::create_dir_all(directory).map_err(|_| "storage")?;
    let mut file = tempfile::NamedTempFile::new_in(directory).map_err(|_| "storage")?;
    file.write_all(&protect(bytes, true)?)
        .map_err(|_| "storage")?;
    file.as_file().sync_all().map_err(|_| "storage")?;
    file.persist(path).map_err(|_| "storage")?;
    Ok(())
}

fn status(data: &SessionFile) -> AccountStatus {
    let account = data.account.as_ref();
    let initials = stored_profile(data).and_then(|profile| {
        let name = profile.name.filter(|name| !name.contains('@'))?;
        let initials = name
            .split_whitespace()
            .take(2)
            .filter_map(|part| part.chars().next())
            .flat_map(char::to_uppercase)
            .collect::<String>();
        (!initials.is_empty()).then_some(initials)
    });
    AccountStatus {
        connected: account.is_some_and(|account| account.session.is_some()),
        initials,
        generation_protocol: 5,
    }
}

#[derive(Deserialize)]
struct Profile {
    name: Option<String>,
    picture: Option<String>,
}

fn stored_profile(data: &SessionFile) -> Option<Profile> {
    // Only use the ID token validated at sign-in and stored under DPAPI. The
    // access and refresh tokens never leave the native process.
    let token = &data.account.as_ref()?.session.as_ref()?.id_token;
    let payload = token.split('.').nth(1)?;
    serde_json::from_slice(&URL_SAFE_NO_PAD.decode(payload).ok()?).ok()
}

#[tauri::command]
pub async fn chatgpt_avatar(window: WebviewWindow, app: AppHandle) -> Outcome<Option<String>> {
    if window.label() != "main" {
        return Err("unavailable");
    }
    let picture = stored_profile(&load(&path_for(&app)?)?).and_then(|profile| profile.picture);
    let Some(url) = picture
        .and_then(|picture| Url::parse(&picture).ok())
        .filter(|url| {
            url.scheme() == "https"
                && url.port().is_none()
                && url.username().is_empty()
                && url.password().is_none()
                && matches!(
                    url.host_str(),
                    Some(
                        "cdn.openai.com"
                            | "images.openai.com"
                            | "cdn.auth0.com"
                            | "images.auth0.com"
                            | "lh3.googleusercontent.com"
                            | "avatars.githubusercontent.com"
                            | "s.gravatar.com"
                            | "secure.gravatar.com"
                            | "www.gravatar.com"
                    )
                )
        })
    else {
        return Ok(None);
    };
    let mut response = client()?
        .get(url)
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .map_err(|_| "network")?;
    if !response.status().is_success() {
        return Ok(None);
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "network")? {
        if bytes.len() + chunk.len() > 1_000_000 {
            return Ok(None);
        }
        bytes.extend_from_slice(&chunk);
    }
    let mut reader = image::ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| "unavailable")?;
    if !matches!(
        reader.format(),
        Some(image::ImageFormat::Jpeg | image::ImageFormat::Png | image::ImageFormat::WebP)
    ) {
        return Ok(None);
    }
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(2048);
    limits.max_image_height = Some(2048);
    limits.max_alloc = Some(24 * 1024 * 1024);
    reader.limits(limits);
    let portrait = reader
        .decode()
        .map_err(|_| "unavailable")?
        .thumbnail_exact(96, 96);
    let mut output = Cursor::new(Vec::new());
    portrait
        .write_to(&mut output, image::ImageFormat::Png)
        .map_err(|_| "unavailable")?;
    Ok(Some(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(output.into_inner())
    )))
}

#[tauri::command]
pub fn open_chat_settings(window: WebviewWindow, app: AppHandle) -> Outcome<()> {
    if window.label() != "main" {
        return Err("unavailable");
    }
    CHAT_SETTINGS_REQUESTED.store(true, Ordering::Release);
    crate::commands::open_settings_window(app);
    Ok(())
}

#[tauri::command]
pub fn take_chat_settings_request(window: WebviewWindow) -> bool {
    window.label() == "settings" && CHAT_SETTINGS_REQUESTED.swap(false, Ordering::AcqRel)
}

pub(crate) fn client() -> Outcome<Client> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(90))
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|_| "network")
}

pub(crate) fn secret() -> Outcome<String> {
    let mut bytes = [0; 32];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| "unavailable")?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

pub(crate) fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

async fn callback_request(socket: &mut TcpStream, expected_state: &str) -> Option<Url> {
    let mut request = Vec::new();
    let mut buffer = [0; 1024];
    loop {
        let size = socket.read(&mut buffer).await.ok()?;
        if size == 0 || request.len() + size > 8192 {
            return None;
        }
        request.extend_from_slice(&buffer[..size]);
        if request.windows(2).any(|pair| pair == b"\r\n") {
            break;
        }
    }
    let line = std::str::from_utf8(request.split(|byte| *byte == b'\r').next()?).ok()?;
    let mut parts = line.split_ascii_whitespace();
    if parts.next()? != "GET" {
        return None;
    }
    let target = parts.next()?;
    if !target.starts_with("/auth/callback?") {
        return None;
    }
    let url = Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    if url.path() != CALLBACK_PATH {
        return None;
    }
    let mut states = url.query_pairs().filter(|(key, _)| key == "state");
    let (_, state) = states.next()?;
    (state == expected_state && states.next().is_none()).then_some(url)
}

pub(crate) async fn wait_callback(
    listener: TcpListener,
    state: &str,
    return_message: &str,
) -> Outcome<Url> {
    timeout(Duration::from_secs(240), async {
        loop {
            let (mut socket, _) = listener.accept().await.map_err(|_| "signin")?;
            let request = timeout(Duration::from_secs(2), callback_request(&mut socket, state))
                .await
                .ok()
                .flatten();
            let Some(request) = request else {
                let _ = socket.write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                continue;
            };
            let reply = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{}",
                return_message.len(),
                return_message,
            );
            let _ = timeout(Duration::from_secs(2), socket.write_all(reply.as_bytes())).await;
            return Ok(request);
        }
    })
    .await
    .map_err(|_| "signinTimeout")?
}

async fn exchange(client: &Client, form: &[(&str, &str)]) -> Outcome<Grant> {
    let reply = client
        .post(TOKEN)
        .form(form)
        .send()
        .await
        .map_err(|_| "network")?;
    let status = reply.status();
    let grant: Grant = reply.json().await.map_err(|_| "signin")?;
    if grant.error.as_deref() == Some("invalid_grant") {
        return Err("reconnect");
    }
    if !status.is_success() || grant.error.is_some() {
        return Err("signin");
    }
    Ok(grant)
}

#[derive(Deserialize)]
struct IdHeader {
    alg: String,
    kid: String,
}

#[derive(Deserialize)]
struct Claims {
    iss: String,
    aud: Value,
    azp: Option<String>,
    sub: String,
    email: Option<String>,
    nonce: String,
    exp: u64,
    iat: u64,
    nbf: Option<u64>,
}

async fn identity(client: &Client, token: &str, id: &str, nonce: &str) -> Outcome<Claims> {
    let (signed, signature) = token.rsplit_once('.').ok_or("identity")?;
    let (header, payload) = signed.split_once('.').ok_or("identity")?;
    let header: IdHeader =
        serde_json::from_slice(&URL_SAFE_NO_PAD.decode(header).map_err(|_| "identity")?)
            .map_err(|_| "identity")?;
    if header.alg != "RS256" || header.kid.is_empty() {
        return Err("identity");
    }
    let keys: Value = client
        .get(JWKS)
        .send()
        .await
        .map_err(|_| "network")?
        .error_for_status()
        .map_err(|_| "identity")?
        .json()
        .await
        .map_err(|_| "identity")?;
    let key = keys["keys"]
        .as_array()
        .and_then(|keys| {
            keys.iter().find(|key| {
                key["kid"].as_str() == Some(&header.kid)
                    && key["kty"].as_str() == Some("RSA")
                    && key["alg"].as_str().is_none_or(|alg| alg == "RS256")
                    && key["use"].as_str().is_none_or(|usage| usage == "sig")
            })
        })
        .ok_or("identity")?;
    let field = |name: &str| {
        URL_SAFE_NO_PAD
            .decode(key[name].as_str().ok_or("identity")?)
            .map_err(|_| "identity")
    };
    RsaPublicKeyComponents {
        n: &field("n")?,
        e: &field("e")?,
    }
    .verify(
        &RSA_PKCS1_2048_8192_SHA256,
        signed.as_bytes(),
        &URL_SAFE_NO_PAD.decode(signature).map_err(|_| "identity")?,
    )
    .map_err(|_| "identity")?;
    let claims: Claims =
        serde_json::from_slice(&URL_SAFE_NO_PAD.decode(payload).map_err(|_| "identity")?)
            .map_err(|_| "identity")?;
    let time = now();
    let audience_valid = claims.aud.as_str() == Some(id)
        || claims.aud.as_array().is_some_and(|aud| {
            aud.iter().any(|value| value.as_str() == Some(id))
                && (aud.len() == 1 || claims.azp.as_deref() == Some(id))
        });
    if claims.iss != ISSUER
        || !audience_valid
        || claims.azp.as_deref().is_some_and(|party| party != id)
        || claims.exp.saturating_add(5) <= time
        || claims.iat > time + 5
        || claims.nbf.is_some_and(|start| start > time + 5)
        || claims.nonce != nonce
        || claims.sub.trim().is_empty()
    {
        return Err("identity");
    }
    Ok(claims)
}

fn has_plan(scope: &str) -> bool {
    scope
        .split_ascii_whitespace()
        .any(|scope| scope == PLAN_SCOPE)
}

async fn access_token(client: &Client, path: &Path, data: &mut SessionFile) -> Outcome<String> {
    let account = data.account.as_mut().ok_or("reconnect")?;
    let session = account.session.as_mut().ok_or("reconnect")?;
    if session.expires_at > now() + 60 {
        return Ok(session.access_token.clone());
    }
    let grant = exchange(
        client,
        &[
            ("grant_type", "refresh_token"),
            ("client_id", &account.client_id),
            ("refresh_token", &session.refresh_token),
            ("resource", API),
        ],
    )
    .await;
    let grant = match grant {
        Err("reconnect") => {
            account.session = None;
            save(path, data)?;
            return Err("reconnect");
        }
        result => result?,
    };
    if grant.scope.as_deref().is_some_and(|scope| !has_plan(scope)) {
        account.session = None;
        save(path, data)?;
        return Err("plan");
    }
    session.access_token = grant
        .access_token
        .filter(|value| !value.is_empty())
        .ok_or("reconnect")?;
    if let Some(refresh) = grant.refresh_token.filter(|value| !value.is_empty()) {
        session.refresh_token = refresh;
    }
    session.expires_at = now().saturating_add(grant.expires_in.unwrap_or(300));
    let token = session.access_token.clone();
    save(path, data)?;
    Ok(token)
}

#[tauri::command]
pub async fn chatgpt_status(window: WebviewWindow, app: AppHandle) -> Outcome<AccountStatus> {
    let _guard = access(&window)?;
    Ok(status(&load(&path_for(&app)?)?))
}

#[tauri::command]
pub async fn chatgpt_sign_in(
    window: WebviewWindow,
    app: AppHandle,
    return_message: String,
) -> Outcome<AccountStatus> {
    let _guard = access(&window)?;
    let path = path_for(&app)?;
    let mut data = load(&path)?;
    // Persist the installation ID before opening the browser.
    save(&path, &data)?;
    let client = client()?;
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|_| "signin")?;
    let port = listener.local_addr().map_err(|_| "signin")?.port();
    let redirect = format!("http://127.0.0.1:{port}{CALLBACK_PATH}");
    let state = secret()?;
    let nonce = secret()?;
    let verifier = secret()?;
    let challenge = URL_SAFE_NO_PAD.encode(digest(&SHA256, verifier.as_bytes()));
    let mut authorize = Url::parse(AUTHORIZE).map_err(|_| "signin")?;
    let existing = data.account.as_ref();
    authorize.query_pairs_mut().extend_pairs([
        (
            "client_id",
            existing
                .map(|account| account.client_id.as_str())
                .unwrap_or(DYNAMIC_CLIENT),
        ),
        ("ext_agent_host_id", &data.host),
        ("response_type", "code"),
        ("redirect_uri", &redirect),
        ("scope", SCOPES),
        ("resource", API),
        ("state", &state),
        ("nonce", &nonce),
        ("code_challenge_method", "S256"),
        ("code_challenge", &challenge),
    ]);
    if let Some(account) = existing {
        if let Some(session) = &account.session {
            authorize
                .query_pairs_mut()
                .append_pair("id_token_hint", &session.id_token);
        }
        if let Some(email) = &account.email {
            authorize.query_pairs_mut().append_pair("login_hint", email);
        }
    } else {
        authorize
            .query_pairs_mut()
            .append_pair("agent_name_hint", "Rabi");
    }
    app.opener()
        .open_url(authorize.as_str(), None::<&str>)
        .map_err(|_| "signin")?;
    let callback = wait_callback(listener, &state, &return_message).await?;
    let query = |name: &str| {
        callback
            .query_pairs()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.into_owned())
    };
    if query("error").is_some() {
        return Err("denied");
    }
    let code = query("code")
        .filter(|value| !value.is_empty())
        .ok_or("signin")?;
    let returned_id = query("client_id");
    let id = if let Some(account) = &data.account {
        if returned_id
            .as_deref()
            .is_some_and(|id| id != account.client_id)
        {
            return Err("identity");
        }
        account.client_id.clone()
    } else {
        let id = returned_id
            .filter(|id| id.starts_with("oaiapp_"))
            .ok_or("signin")?;
        data.account = Some(Account {
            client_id: id.clone(),
            subject: None,
            email: None,
            session: None,
            usage: UsageLog::default(),
        });
        save(&path, &data)?;
        id
    };
    let grant = exchange(
        &client,
        &[
            ("grant_type", "authorization_code"),
            ("client_id", &id),
            ("code", &code),
            ("code_verifier", &verifier),
            ("redirect_uri", &redirect),
            ("resource", API),
        ],
    )
    .await?;
    let id_token = grant.id_token.ok_or("identity")?;
    let claims = identity(&client, &id_token, &id, &nonce).await?;
    let account = data.account.as_mut().ok_or("signin")?;
    if account
        .subject
        .as_deref()
        .is_some_and(|subject| subject != claims.sub)
    {
        return Err("identity");
    }
    account.subject = Some(claims.sub);
    account.email = claims.email;
    if !grant.scope.as_deref().is_some_and(has_plan) {
        save(&path, &data)?;
        return Err("plan");
    }
    account.session = Some(Session {
        access_token: grant
            .access_token
            .filter(|value| !value.is_empty())
            .ok_or("plan")?,
        refresh_token: grant
            .refresh_token
            .filter(|value| !value.is_empty())
            .ok_or("plan")?,
        id_token,
        expires_at: now().saturating_add(grant.expires_in.unwrap_or(300)),
    });
    save(&path, &data)?;
    Ok(status(&data))
}

#[tauri::command]
pub async fn chatgpt_sign_out(window: WebviewWindow, app: AppHandle) -> Outcome<bool> {
    let _guard = access(&window)?;
    let path = path_for(&app)?;
    let mut data = load(&path)?;
    let Some(account) = data.account.as_mut() else {
        return Ok(true);
    };
    let Some(session) = account.session.take() else {
        return Ok(true);
    };
    let id = account.client_id.clone();
    save(&path, &data)?;
    for delay in [0, 300, 900] {
        if delay != 0 {
            tokio::time::sleep(Duration::from_millis(delay)).await;
        }
        if let Ok(confirmed) = revoke(&id, &session.refresh_token).await {
            return Ok(confirmed);
        }
    }
    Ok(false)
}

async fn revoke(id: &str, token: &str) -> Outcome<bool> {
    let client = client()?;
    let config: Value = client
        .get(DISCOVERY)
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .map_err(|_| "network")?
        .error_for_status()
        .map_err(|_| "network")?
        .json()
        .await
        .map_err(|_| "network")?;
    let endpoint = Url::parse(config["revocation_endpoint"].as_str().ok_or("network")?)
        .map_err(|_| "network")?;
    if endpoint.origin().ascii_serialization() != ISSUER {
        return Err("network");
    }
    let response = client
        .post(endpoint)
        .form(&[
            ("token", token),
            ("token_type_hint", "refresh_token"),
            ("client_id", id),
        ])
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .map_err(|_| "network")?;
    if response.status().is_server_error() {
        return Err("network");
    }
    Ok(response.status().is_success())
}

#[derive(Serialize, Deserialize)]
pub struct ChatModel {
    slug: String,
    display_name: String,
    #[serde(skip_deserializing)]
    reasoning_efforts: Vec<ReasoningEffort>,
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum ReasoningEffort {
    None,
    Minimal,
    Low,
    Medium,
    High,
    Xhigh,
    Max,
}

fn model_from_catalog(entry: &Value) -> Option<ChatModel> {
    let mut model: ChatModel = serde_json::from_value(entry.clone()).ok()?;
    model.reasoning_efforts = if let Some(levels) = entry["supported_reasoning_levels"].as_array() {
        levels
            .iter()
            .filter_map(|level| serde_json::from_value(level["effort"].clone()).ok())
            .collect()
    } else {
        use ReasoningEffort::*;
        // Some catalog entries omit capabilities. Use documented levels for known models.
        match model.slug.as_str() {
            "gpt-6.2-astra" | "gpt-6.2-sol" | "gpt-6.1-sol" | "gpt-6-astra" => {
                vec![Low, Medium, High, Xhigh, Max]
            }
            "gpt-6.1-terra" | "gpt-6-sol" | "gpt-6-luna" | "gpt-5.6-luna" => {
                vec![None, Low, Medium, High, Xhigh, Max]
            }
            _ => Vec::new(),
        }
    };
    Some(model)
}

fn inference_error(code: Option<&str>) -> &'static str {
    match code {
        Some("subscription_sharing_usage_limit_exceeded" | "usage_limit_reached") => "usage",
        Some("insufficient_quota") => "insufficientQuota",
        Some("subscription_sharing_usage_unavailable") => "usageUnavailable",
        Some("rate_limit_exceeded") => "rateLimited",
        Some("model_not_found" | "subscription_sharing_model_not_supported") => "models",
        _ => "response",
    }
}

async fn check_response(
    response: Response,
    path: &Path,
    data: &mut SessionFile,
) -> Outcome<Response> {
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    if status == StatusCode::UNAUTHORIZED {
        if let Some(account) = &mut data.account {
            account.session = None;
            save(path, data)?;
        }
        return Err("reconnect");
    }
    let error: Value = response.json().await.unwrap_or_default();
    if error.pointer("/error/param").and_then(Value::as_str) == Some("reasoning.effort") {
        return Err("reasoningEffort");
    }
    match inference_error(error.pointer("/error/code").and_then(Value::as_str)) {
        "response" if status == StatusCode::TOO_MANY_REQUESTS => Err("rateLimited"),
        "response" if status == StatusCode::FORBIDDEN || status == StatusCode::PAYMENT_REQUIRED => {
            Err("plan")
        }
        code => Err(code),
    }
}

#[tauri::command]
pub async fn chatgpt_models(window: WebviewWindow, app: AppHandle) -> Outcome<Vec<ChatModel>> {
    let _guard = access(&window)?;
    let client = client()?;
    let path = path_for(&app)?;
    let mut session = load(&path)?;
    let token = access_token(&client, &path, &mut session).await?;
    let response = client
        .get(format!("{API}/models"))
        .bearer_auth(token)
        .send()
        .await
        .map_err(|_| "network")?;
    let catalog: Value = check_response(response, &path, &mut session)
        .await?
        .json()
        .await
        .map_err(|_| "models")?;
    let models = catalog["models"]
        .as_array()
        .ok_or("models")?
        .iter()
        .filter(|model| model["visibility"].as_str() == Some("list"))
        .filter_map(model_from_catalog)
        .collect::<Vec<ChatModel>>();
    if models.is_empty() {
        return Err("models");
    }
    Ok(models)
}

#[tauri::command]
pub async fn chatgpt_usage(window: WebviewWindow, app: AppHandle) -> Outcome<UsageSummary> {
    if window.label() != "main" {
        return Err("unavailable");
    }
    let data = load(&path_for(&app)?)?;
    let account = data
        .account
        .filter(|account| account.session.is_some())
        .ok_or("unavailable")?;
    Ok(account.usage.summary(now()))
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Role {
    User,
    Assistant,
}

#[derive(Serialize, Deserialize)]
pub struct ChatMessage {
    role: Role,
    content: String,
    #[serde(default)]
    stopped: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    attachments: Vec<ChatAttachment>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChatAttachment {
    name: String,
    media_type: String,
    data: String,
}

impl ChatAttachment {
    fn is_image(&self) -> bool {
        matches!(
            self.media_type.as_str(),
            "image/jpeg" | "image/png" | "image/webp"
        )
    }

    fn decode(&self, remaining_bytes: &mut usize) -> Outcome<Vec<u8>> {
        let document = matches!(
            self.media_type.as_str(),
            "application/pdf"
                | "text/plain"
                | "text/markdown"
                | "text/csv"
                | "application/json"
                | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                | "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                | "application/vnd.openxmlformats-officedocument.presentationml.presentation"
        );
        if !(self.is_image() || document)
            || self.name.trim().is_empty()
            || self.name.len() > 1024
            || self.name.contains(['/', '\\'])
            || self.name.chars().any(char::is_control)
            || self.data.len() > 4 * ATTACHMENT_MAX_BYTES.div_ceil(3)
        {
            return Err("attachmentInvalid");
        }
        let bytes = STANDARD
            .decode(&self.data)
            .map_err(|_| "attachmentInvalid")?;
        if bytes.is_empty() || bytes.len() > ATTACHMENT_MAX_BYTES {
            return Err("attachmentInvalid");
        }
        *remaining_bytes = remaining_bytes
            .checked_sub(bytes.len())
            .ok_or("attachmentContext")?;
        Ok(bytes)
    }

    fn input(&self, remaining_bytes: &mut usize) -> Outcome<Value> {
        self.decode(remaining_bytes)?;
        let url = format!("data:{};base64,{}", self.media_type, self.data);
        Ok(if self.is_image() {
            json!({ "type": "input_image", "image_url": url, "detail": "auto" })
        } else {
            json!({ "type": "input_file", "filename": self.name, "file_data": url })
        })
    }
}

fn free_turn_input(messages: Vec<ChatMessage>) -> Outcome<Vec<Value>> {
    let mut remaining_bytes = ATTACHMENT_CONTEXT_MAX_BYTES;
    let mut remaining_text = 96_000;
    let mut remaining_pages = 8;
    let mut media_bytes = ATTACHMENT_CONTEXT_MAX_BYTES * 4 / 3 + 64;
    let mut transcript = Vec::with_capacity(messages.len());
    let mut media = Vec::new();
    for message in messages {
        if !message.attachments.is_empty()
            && (!matches!(message.role, Role::User)
                || message.attachments.len() > ATTACHMENTS_PER_MESSAGE)
        {
            return Err("attachmentInvalid");
        }
        let mut files = Vec::with_capacity(message.attachments.len());
        for file in message.attachments {
            let bytes = file.decode(&mut remaining_bytes)?;
            let images = if file.is_image() {
                vec![format!("data:{};base64,{}", file.media_type, file.data)]
            } else if file.media_type == "application/pdf" {
                crate::shelf_preview::pdf_chat_pages(&bytes, &mut remaining_pages)?
            } else {
                let text = if file
                    .media_type
                    .starts_with("application/vnd.openxmlformats-")
                {
                    crate::shelf_preview::office_chat_text(
                        &bytes,
                        &file.media_type,
                        remaining_text,
                    )?
                } else {
                    if bytes.len() > remaining_text {
                        return Err("freeAttachmentLimit");
                    }
                    String::from_utf8(bytes).map_err(|_| "attachmentInvalid")?
                };
                remaining_text -= text.len();
                files.push(json!({ "name": file.name, "text": text }));
                continue;
            };
            let first = media.len() + 1;
            let count = images.len();
            for url in images {
                media_bytes = media_bytes
                    .checked_sub(url.len())
                    .ok_or("freeAttachmentLimit")?;
                media.push(json!({ "type": "image", "url": url }));
            }
            files.push(json!({ "name": file.name, "firstImage": first, "imageCount": count }));
        }
        transcript
            .push(json!({ "role": message.role, "text": message.content, "attachments": files }));
    }
    let text = serde_json::to_string(&transcript).map_err(|_| "input")?;
    let mut input = vec![json!({ "type": "text", "text": text })];
    input.extend(media);
    Ok(input)
}

#[cfg(test)]
mod free_attachment_tests {
    use super::*;

    fn user_message(attachments: Vec<ChatAttachment>) -> ChatMessage {
        ChatMessage {
            role: Role::User,
            content: String::new(),
            stopped: false,
            attachments,
        }
    }

    #[test]
    fn free_turn_links_images_to_the_right_message_and_includes_document_text() {
        let files = vec![
            ChatAttachment {
                name: "sample.txt".into(),
                media_type: "text/plain".into(),
                data: STANDARD.encode("Contenido de prueba"),
            },
            ChatAttachment {
                name: "photo.png".into(),
                media_type: "image/png".into(),
                data: "aW1hZ2U=".into(),
            },
        ];
        let input = free_turn_input(vec![user_message(files), user_message(Vec::new())]).unwrap();
        let transcript: Value = serde_json::from_str(input[0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(
            transcript[0]["attachments"][0]["text"],
            "Contenido de prueba"
        );
        assert_eq!(transcript[0]["attachments"][1]["firstImage"], 1);
        assert_eq!(transcript[1]["attachments"], json!([]));
        assert_eq!(
            input[1],
            json!({ "type": "image", "url": "data:image/png;base64,aW1hZ2U=" })
        );
    }

    #[test]
    fn free_turn_rejects_an_oversized_text_attachment_without_truncating_it() {
        let file = ChatAttachment {
            name: "large.txt".into(),
            media_type: "text/plain".into(),
            data: STANDARD.encode("a".repeat(96_001)),
        };
        assert_eq!(
            free_turn_input(vec![user_message(vec![file])]),
            Err("freeAttachmentLimit")
        );
    }
}

impl ChatMessage {
    fn input(&self, remaining_bytes: &mut usize) -> Outcome<Value> {
        if self.attachments.is_empty() {
            return Ok(json!({ "role": self.role, "content": self.content }));
        }
        if !matches!(self.role, Role::User) || self.attachments.len() > ATTACHMENTS_PER_MESSAGE {
            return Err("attachmentInvalid");
        }
        let mut content = Vec::with_capacity(self.attachments.len() + 1);
        if !self.content.is_empty() {
            content.push(json!({ "type": "input_text", "text": self.content }));
        }
        for attachment in &self.attachments {
            content.push(attachment.input(remaining_bytes)?);
        }
        Ok(json!({ "role": self.role, "content": content }))
    }

    fn history_title(&self) -> String {
        let text = self.content.trim();
        let title = if text.is_empty() {
            self.attachments
                .first()
                .map_or("", |attachment| attachment.name.as_str())
        } else {
            text
        };
        title
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .take(100)
            .collect()
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Conversation {
    id: String,
    updated_at: u64,
    messages: Vec<ChatMessage>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationSummary {
    id: String,
    title: String,
    updated_at: u64,
}

fn history_path(window: &WebviewWindow, app: &AppHandle, free: Option<bool>) -> Outcome<PathBuf> {
    if window.label() != "main" {
        return Err("unavailable");
    }
    Ok(chat_data_dir(app)?.join(if free == Some(true) {
        "history-codex-free.dpapi"
    } else {
        "history.dpapi"
    }))
}

fn read_history(path: &Path) -> Outcome<Vec<Conversation>> {
    match fs::read(path) {
        Ok(encrypted) => {
            let data = protect(&encrypted, false).map_err(|_| "historyStorage")?;
            serde_json::from_slice(&data).map_err(|_| "historyStorage")
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(_) => Err("historyStorage"),
    }
}

fn write_history(path: &Path, conversations: &[Conversation]) -> Outcome<()> {
    let data = serde_json::to_vec(conversations).map_err(|_| "historyStorage")?;
    if data.len() > HISTORY_MAX_BYTES {
        return Err("historyFull");
    }
    save_protected(path, &data).map_err(|_| "historyStorage")
}

#[tauri::command]
pub async fn chatgpt_history_list(
    window: WebviewWindow,
    app: AppHandle,
    free: Option<bool>,
) -> Outcome<Vec<ConversationSummary>> {
    let path = history_path(&window, &app, free)?;
    let _guard = HISTORY_LOCK.lock().await;
    let mut summaries: Vec<_> = read_history(&path)?
        .into_iter()
        .map(|conversation| ConversationSummary {
            id: conversation.id,
            title: conversation
                .messages
                .first()
                .map_or_else(String::new, ChatMessage::history_title),
            updated_at: conversation.updated_at,
        })
        .collect();
    summaries.sort_by_key(|summary| std::cmp::Reverse(summary.updated_at));
    Ok(summaries)
}

#[tauri::command]
pub async fn chatgpt_history_open(
    window: WebviewWindow,
    app: AppHandle,
    id: String,
    free: Option<bool>,
) -> Outcome<Vec<ChatMessage>> {
    let path = history_path(&window, &app, free)?;
    let _guard = HISTORY_LOCK.lock().await;
    read_history(&path)?
        .into_iter()
        .find(|conversation| conversation.id == id)
        .map(|conversation| conversation.messages)
        .ok_or("historyMissing")
}

#[tauri::command]
pub async fn chatgpt_history_save(
    window: WebviewWindow,
    app: AppHandle,
    id: String,
    messages: Vec<ChatMessage>,
    free: Option<bool>,
) -> Outcome<()> {
    let path = history_path(&window, &app, free)?;
    if uuid::Uuid::parse_str(&id).is_err()
        || !messages.first().is_some_and(|message| {
            matches!(message.role, Role::User)
                && (!message.content.trim().is_empty() || !message.attachments.is_empty())
        })
        || !messages
            .last()
            .is_some_and(|message| matches!(message.role, Role::Assistant))
    {
        return Err("historyStorage");
    }
    let _guard = HISTORY_LOCK.lock().await;
    let mut conversations = read_history(&path)?;
    let updated_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let updated = Conversation {
        id,
        updated_at,
        messages,
    };
    if let Some(conversation) = conversations
        .iter_mut()
        .find(|conversation| conversation.id == updated.id)
    {
        *conversation = updated;
    } else {
        conversations.push(updated);
    }
    write_history(&path, &conversations)
}

#[tauri::command]
pub async fn chatgpt_history_delete(
    window: WebviewWindow,
    app: AppHandle,
    id: String,
    free: Option<bool>,
) -> Outcome<()> {
    let path = history_path(&window, &app, free)?;
    let _guard = HISTORY_LOCK.lock().await;
    let mut conversations = read_history(&path)?;
    let previous_len = conversations.len();
    conversations.retain(|conversation| conversation.id != id);
    if conversations.len() != previous_len {
        write_history(&path, &conversations)?;
    }
    Ok(())
}

#[tauri::command]
pub fn chatgpt_stop(window: WebviewWindow, request_id: String) -> Outcome<bool> {
    if window.label() != "main" {
        return Err("unavailable");
    }
    let id = uuid::Uuid::parse_str(&request_id).map_err(|_| "input")?;
    let mut current = GENERATION.lock().map_err(|_| "unavailable")?;
    let Some(generation) = current.as_mut().filter(|generation| generation.id == id) else {
        return Ok(false);
    };
    Ok(generation
        .stop
        .take()
        .is_some_and(|stop| stop.send(()).is_ok()))
}

struct Generation {
    id: uuid::Uuid,
    stop: Option<oneshot::Sender<()>>,
}

struct GenerationGuard(uuid::Uuid);

impl Drop for GenerationGuard {
    fn drop(&mut self) {
        if let Ok(mut current) = GENERATION.lock() {
            if current
                .as_ref()
                .is_some_and(|generation| generation.id == self.0)
            {
                *current = None;
            }
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ChatStream {
    Ready,
    Delta { text: String },
}

#[derive(Serialize)]
pub struct ChatReply {
    answer: String,
    stopped: bool,
}

#[tauri::command]
pub async fn chatgpt_send(
    window: WebviewWindow,
    request_id: String,
    model: String,
    effort: Option<ReasoningEffort>,
    messages: Vec<ChatMessage>,
    stream: Channel<ChatStream>,
    free: Option<bool>,
) -> Outcome<ChatReply> {
    let _guard = access(&window)?;
    let app = window.app_handle().clone();
    if model.is_empty()
        || model.len() > 200
        || messages.is_empty()
        || messages.len() > MAX_MESSAGES
        || !messages.last().is_some_and(|message| {
            matches!(message.role, Role::User)
                && (!message.content.trim().is_empty() || !message.attachments.is_empty())
        })
        || messages
            .iter()
            .map(|message| message.content.len())
            .sum::<usize>()
            > 320_000
    {
        return Err("input");
    }
    let id = uuid::Uuid::parse_str(&request_id).map_err(|_| "input")?;
    let (stop, cancelled) = oneshot::channel();
    *GENERATION.lock().map_err(|_| "unavailable")? = Some(Generation {
        id,
        stop: Some(stop),
    });
    let _generation = GenerationGuard(id);
    stream.send(ChatStream::Ready).map_err(|_| "response")?;

    if free == Some(true) {
        let mut answer = String::new();
        let request = async {
            let input = tauri::async_runtime::spawn_blocking(move || free_turn_input(messages))
                .await
                .map_err(|_| "unavailable")??;
            crate::free_chat::respond(&app, &model, input, |text| {
                answer.push_str(text);
                stream
                    .send(ChatStream::Delta {
                        text: text.to_owned(),
                    })
                    .map_err(|_| "response")
            })
            .await
        };
        let stopped = match select(cancelled, Box::pin(request)).await {
            Either::Left((_, pending)) => {
                drop(pending);
                true
            }
            Either::Right((result, _)) => {
                result?;
                false
            }
        };
        return Ok(ChatReply { answer, stopped });
    }
    let client = client()?;
    let path = path_for(&app)?;
    let mut session = load(&path)?;
    // Starting or stopping a reply must not interrupt an in-flight OAuth token rotation.
    let token = access_token(&client, &path, &mut session).await;
    let mut answer = String::new();
    let request = async {
        let mut remaining_bytes = ATTACHMENT_CONTEXT_MAX_BYTES;
        let input = messages
            .iter()
            .map(|message| message.input(&mut remaining_bytes))
            .collect::<Outcome<Vec<_>>>()?;
        let mut body = json!({
            "model": model,
            "input": input,
            "instructions": CHAT_INSTRUCTIONS,
            "store": false,
            "stream": true
        });
        if let Some(effort) = effort {
            body["reasoning"] = json!({ "effort": effort });
        }
        let response = client
            .post(format!("{API}/responses"))
            .bearer_auth(token?)
            .header(reqwest::header::ACCEPT, "text/event-stream")
            .json(&body)
            .send()
            .await
            .map_err(|_| "network")?;
        let attachment_rejected = remaining_bytes != ATTACHMENT_CONTEXT_MAX_BYTES
            && matches!(
                response.status(),
                StatusCode::BAD_REQUEST | StatusCode::UNPROCESSABLE_ENTITY
            );
        let response = check_response(response, &path, &mut session)
            .await
            .map_err(|error| match error {
                "response" if attachment_rejected => "attachmentRejected",
                _ => error,
            })?;
        read_stream(response, stream, &mut answer).await
    };
    let completed = match select(cancelled, Box::pin(request)).await {
        Either::Left((_, pending)) => {
            // Dropping the request also drops its HTTP response body, ending the local stream.
            drop(pending);
            None
        }
        Either::Right((result, _)) => Some(result?),
    };
    if let (Some(tokens), Some(account)) = (completed, &mut session.account) {
        account.usage.record_reply(now(), tokens);
        if save(&path, &session).is_err() {
            eprintln!("Rabi could not save local chat usage");
        }
    }
    Ok(ChatReply {
        answer,
        stopped: completed.is_none(),
    })
}

async fn read_stream(
    mut response: Response,
    stream: Channel<ChatStream>,
    answer: &mut String,
) -> Outcome<Option<u64>> {
    // SSE framing is by blank line. Buffer bytes rather than strings so a
    // multibyte character or a CRLF can span any two HTTP chunks.
    let mut pending = Vec::new();
    let mut event_data = String::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "network")? {
        pending.extend_from_slice(&chunk);
        let mut consumed = 0;
        for segment in pending.split_inclusive(|byte| *byte == b'\n') {
            let Some(line) = segment.strip_suffix(b"\n") else {
                break;
            };
            consumed += segment.len();
            let line = line.strip_suffix(b"\r").unwrap_or(line);
            if let Some(data) = line.strip_prefix(b"data:") {
                if !event_data.is_empty() {
                    event_data.push('\n');
                }
                event_data.push_str(
                    std::str::from_utf8(data.strip_prefix(b" ").unwrap_or(data))
                        .map_err(|_| "response")?,
                );
            } else if line.is_empty() && !event_data.is_empty() {
                if event_data == "[DONE]" {
                    return Err("response");
                }
                let event: Value = serde_json::from_str(&event_data).map_err(|_| "response")?;
                event_data.clear();
                match event["type"].as_str() {
                    Some("response.output_text.delta" | "response.refusal.delta") => {
                        if let Some(delta) = event["delta"].as_str() {
                            if answer.len() + delta.len() > 2_000_000 {
                                return Err("response");
                            }
                            answer.push_str(delta);
                            stream
                                .send(ChatStream::Delta {
                                    text: delta.to_owned(),
                                })
                                .map_err(|_| "response")?;
                        }
                    }
                    Some("response.completed") => {
                        return if answer.is_empty() {
                            Err("response")
                        } else {
                            Ok(event
                                .pointer("/response/usage/total_tokens")
                                .and_then(Value::as_u64))
                        };
                    }
                    Some("error" | "response.failed" | "response.incomplete") => {
                        let code = event["code"].as_str().or_else(|| {
                            event
                                .pointer("/response/error/code")
                                .and_then(Value::as_str)
                        });
                        return Err(inference_error(code));
                    }
                    _ => {}
                }
            }
            if event_data.len() > 2_000_000 {
                return Err("response");
            }
        }
        pending.drain(..consumed);
        if pending.len() > 2_000_000 {
            return Err("response");
        }
    }
    Err("response")
}
