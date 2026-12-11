use serde::Serialize;
use std::{
    fs::File,
    io::{self, Read, Seek, Write},
    net::{Ipv4Addr, Shutdown, SocketAddr, TcpListener, TcpStream, UdpSocket},
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, WebviewWindow};

const LIFETIME: Duration = Duration::from_secs(120);
const MAX_FILE: u64 = 512 * 1024 * 1024;
static SHARE: Mutex<Option<(String, Arc<AtomicBool>)>> = Mutex::new(None);

#[derive(Serialize)]
pub struct Offer {
    id: String,
    url: String,
    expires_in: u64,
}

#[derive(Clone, Serialize)]
struct Status {
    id: String,
    status: &'static str,
}

fn local_address() -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    // Selecting a route does not send a UDP packet.
    socket.connect((Ipv4Addr::new(192, 0, 2, 1), 9)).ok()?;
    match socket.local_addr().ok()? {
        SocketAddr::V4(address) if address.ip().is_private() => Some(*address.ip()),
        _ => None,
    }
}

enum Request {
    Page { head: bool },
    File { head: bool },
}

fn read_request(stream: &mut TcpStream, token: &str) -> Option<Request> {
    let until = Instant::now() + Duration::from_secs(2);
    let mut request = Vec::with_capacity(1024);
    let mut chunk = [0u8; 512];
    while request.len() < 4096 {
        let remaining = until.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return None;
        }
        stream.set_read_timeout(Some(remaining)).ok()?;
        let read = stream.read(&mut chunk).ok()?;
        if read == 0 {
            return None;
        }
        request.extend_from_slice(&chunk[..read]);
        if request.windows(4).any(|bytes| bytes == b"\r\n\r\n") {
            let line = std::str::from_utf8(request.split(|byte| *byte == b'\r').next()?).ok()?;
            let mut parts = line.split(' ');
            let head = match parts.next()? {
                "GET" => false,
                "HEAD" => true,
                _ => return None,
            };
            let path = parts.next()?.strip_prefix('/')?.strip_prefix(token)?;
            if !matches!(parts.next()?, "HTTP/1.0" | "HTTP/1.1") || parts.next().is_some() {
                return None;
            }
            return match path {
                "" => Some(Request::Page { head }),
                "/download" => Some(Request::File { head }),
                _ => None,
            };
        }
    }
    None
}

fn encode_filename(name: &str) -> String {
    name.bytes()
        .map(|byte| {
            if byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_') {
                char::from(byte).to_string()
            } else {
                format!("%{byte:02X}")
            }
        })
        .collect()
}

fn html_text(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn landing_page(token: &str, name: &str, download_label: &str) -> String {
    let name = html_text(name);
    let label = html_text(download_label);
    format!(
        r#"<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Rabi</title><style>
html{{color-scheme:dark;background:#100e17;color:#fff;font:16px system-ui}}body{{margin:0;padding:1.25rem;min-height:100svh;box-sizing:border-box;display:grid;place-items:center}}main{{background:#1e192b;padding:1.6rem;border-radius:1.5rem;width:min(24rem,100%);box-sizing:border-box;text-align:center}}h1{{font-size:1.1rem;margin:0 0 .8rem;color:#c7b6fc}}p{{margin:0 0 1.25rem;overflow-wrap:anywhere}}a{{display:block;background:#ded2ff;color:#201538;border-radius:1rem;padding:.8rem;text-decoration:none;font-weight:650}}
</style><main><h1>Rabi</h1><p>{name}</p><a href="/{token}/download">{label}</a></main>"#
    )
}

fn write_headers(
    stream: &mut TcpStream,
    content_type: &str,
    size: u64,
    extra: &str,
) -> io::Result<()> {
    write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {size}\r\n{extra}Connection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\r\n")
}

fn send_file(stream: &mut TcpStream, file: &mut File, size: u64) -> io::Result<()> {
    file.rewind()?;
    if io::copy(&mut file.take(size), stream)? != size {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    stream.shutdown(Shutdown::Write)
}

fn serve(
    listener: TcpListener,
    mut file: File,
    size: u64,
    labels: (&str, &str),
    token: &str,
    revoked: &AtomicBool,
    notify: impl Fn(&'static str),
) -> &'static str {
    let (name, download_label) = labels;
    let deadline = Instant::now() + LIFETIME;
    let disposition = format!(
        "Content-Disposition: attachment; filename*=UTF-8\x27\x27{}\r\nAccept-Ranges: none\r\n",
        encode_filename(name)
    );
    while !revoked.load(Ordering::Acquire) && Instant::now() < deadline {
        match listener.accept() {
            Ok((mut stream, SocketAddr::V4(peer))) if peer.ip().is_private() => {
                if stream.set_nonblocking(false).is_err()
                    || stream
                        .set_write_timeout(Some(Duration::from_secs(20)))
                        .is_err()
                {
                    continue;
                }
                let request = read_request(&mut stream, token);
                if revoked.load(Ordering::Acquire) || Instant::now() >= deadline {
                    break;
                }
                match request {
                    Some(Request::Page { head }) => {
                        let page = landing_page(token, name, download_label);
                        if write_headers(
                            &mut stream,
                            "text/html; charset=utf-8",
                            page.len() as u64,
                            "",
                        )
                        .is_ok()
                            && !head
                        {
                            let _ = stream.write_all(page.as_bytes());
                        }
                    }
                    Some(Request::File { head }) => {
                        if head {
                            let _ = write_headers(
                                &mut stream,
                                "application/octet-stream",
                                size,
                                &disposition,
                            );
                            continue;
                        }
                        notify("transferring");
                        // Revoking an offer stops new requests but lets an accepted download finish.
                        if write_headers(
                            &mut stream,
                            "application/octet-stream",
                            size,
                            &disposition,
                        )
                        .and_then(|()| send_file(&mut stream, &mut file, size))
                        .is_ok()
                        {
                            return "done";
                        }
                        notify("retry");
                    }
                    None => {}
                }
            }
            Ok(_) => {}
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(60));
            }
            Err(_) => return "failed",
        }
    }
    if revoked.load(Ordering::Acquire) {
        "cancelled"
    } else {
        "expired"
    }
}

#[tauri::command]
pub async fn shelf_share_start(
    window: WebviewWindow,
    app: AppHandle,
    path: String,
    download_label: String,
) -> Result<Offer, &'static str> {
    if window.label() != "main" {
        return Err("unavailable");
    }
    tauri::async_runtime::spawn_blocking(move || {
        let path = Path::new(&path);
        let name = path
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or("file")?;
        if !path.is_absolute() || path.to_string_lossy().starts_with(r"\\") {
            return Err("file");
        }
        let metadata = std::fs::symlink_metadata(path).map_err(|_| "file")?;
        if !metadata.is_file() || metadata.len() > MAX_FILE {
            return Err("file");
        }
        let file = File::open(path).map_err(|_| "file")?;
        let local = local_address().ok_or("network")?;
        let listener = TcpListener::bind((local, 0)).map_err(|_| "network")?;
        listener.set_nonblocking(true).map_err(|_| "network")?;
        let port = listener.local_addr().map_err(|_| "network")?.port();
        let token = uuid::Uuid::new_v4().simple().to_string();
        let id = uuid::Uuid::new_v4().simple().to_string();
        let stopped = Arc::new(AtomicBool::new(false));
        {
            let mut sharing = SHARE.lock().map_err(|_| "unavailable")?;
            if let Some((_, active)) = sharing.replace((id.clone(), stopped.clone())) {
                active.store(true, Ordering::Release);
            }
        }
        let offer = Offer {
            id: id.clone(),
            url: format!("http://{local}:{port}/{token}"),
            expires_in: LIFETIME.as_secs(),
        };
        let name = name.to_owned();
        let download_label: String = download_label.chars().take(80).collect();
        let size = metadata.len();
        std::thread::spawn(move || {
            let notify = |status| {
                let _ = app.emit_to(
                    "main",
                    "rabi-share-status",
                    Status {
                        id: id.clone(),
                        status,
                    },
                );
            };
            let status = serve(
                listener,
                file,
                size,
                (&name, &download_label),
                &token,
                &stopped,
                notify,
            );
            if let Ok(mut sharing) = SHARE.lock() {
                if sharing.as_ref().is_some_and(|(active, _)| active == &id) {
                    *sharing = None;
                }
            }
            let _ = app.emit_to("main", "rabi-share-status", Status { id, status });
        });
        Ok(offer)
    })
    .await
    .map_err(|_| "unavailable")?
}

#[tauri::command]
pub fn shelf_share_stop(window: WebviewWindow, id: String) {
    if window.label() != "main" {
        return;
    }
    if let Ok(sharing) = SHARE.lock() {
        if let Some((active, stopped)) = &*sharing {
            if active == &id {
                stopped.store(true, Ordering::Release);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::{self, Receiver};
    use std::thread::JoinHandle;

    type Server = (
        SocketAddr,
        Arc<AtomicBool>,
        Receiver<&'static str>,
        JoinHandle<&'static str>,
    );

    fn setup(data: &[u8]) -> Option<Server> {
        let listener = TcpListener::bind((local_address()?, 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let address = listener.local_addr().unwrap();
        let mut file = tempfile::tempfile().unwrap();
        file.write_all(data).unwrap();
        let size = data.len() as u64;
        let revoked = Arc::new(AtomicBool::new(false));
        let cancel = revoked.clone();
        let (send, events) = mpsc::channel();
        let worker = std::thread::spawn(move || {
            serve(
                listener,
                file,
                size,
                ("Rabi QR & <test>.png", "Descargar"),
                "test-token",
                &cancel,
                |status| {
                    send.send(status).unwrap();
                },
            )
        });
        Some((address, revoked, events, worker))
    }

    fn request(addr: SocketAddr, method: &str, path: &str) -> TcpStream {
        let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(3)).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(4)))
            .unwrap();
        write!(stream, "{method} {path} HTTP/1.1\r\nHost: test\r\n\r\n").unwrap();
        stream
    }

    fn response_body(response: &[u8]) -> &[u8] {
        let separator = response
            .windows(4)
            .position(|bytes| bytes == b"\r\n\r\n")
            .unwrap();
        &response[separator + 4..]
    }

    #[test]
    fn qr_previews_do_not_consume_the_single_download() {
        let sample = b"Rabi image sample";
        let Some((address, _, events, worker)) = setup(sample) else {
            return;
        };
        let mut response = Vec::new();
        request(address, "GET", "/wrong-token")
            .read_to_end(&mut response)
            .unwrap();
        assert!(response.is_empty());
        request(address, "GET", "/test-token")
            .read_to_end(&mut response)
            .unwrap();
        let page = std::str::from_utf8(response_body(&response)).unwrap();
        assert!(page.contains("Rabi QR &amp; &lt;test&gt;.png"));
        assert!(page.contains("/test-token/download"));
        response.clear();
        request(address, "HEAD", "/test-token/download")
            .read_to_end(&mut response)
            .unwrap();
        assert!(response_body(&response).is_empty());
        assert!(events.try_recv().is_err());
        response.clear();
        request(address, "GET", "/test-token/download")
            .read_to_end(&mut response)
            .unwrap();
        assert_eq!(response_body(&response), sample);
        assert_eq!(worker.join().unwrap(), "done");
        assert!(TcpStream::connect_timeout(&address, Duration::from_millis(300)).is_err());
    }

    #[test]
    fn closing_the_panel_does_not_truncate_an_accepted_download() {
        let sample = vec![0x65; 12 * 1024 * 1024];
        let Some((address, revoked, events, worker)) = setup(&sample) else {
            return;
        };
        let mut stream = request(address, "GET", "/test-token/download");
        assert_eq!(
            events.recv_timeout(Duration::from_secs(3)).unwrap(),
            "transferring"
        );
        revoked.store(true, Ordering::Release);
        let mut response = Vec::new();
        stream.read_to_end(&mut response).unwrap();
        assert_eq!(response_body(&response), sample);
        assert_eq!(worker.join().unwrap(), "done");
    }

    #[test]
    fn interrupted_transfer_can_be_retried() {
        let sample = vec![0x73; 12 * 1024 * 1024];
        let Some((address, _, events, worker)) = setup(&sample) else {
            return;
        };
        let mut first = request(address, "GET", "/test-token/download");
        let mut start = [0; 1024];
        first.read_exact(&mut start).unwrap();
        first.shutdown(Shutdown::Both).unwrap();
        drop(first);
        assert_eq!(
            events.recv_timeout(Duration::from_secs(3)).unwrap(),
            "transferring"
        );
        assert_eq!(
            events.recv_timeout(Duration::from_secs(4)).unwrap(),
            "retry"
        );
        let mut response = Vec::new();
        request(address, "GET", "/test-token/download")
            .read_to_end(&mut response)
            .unwrap();
        assert_eq!(response_body(&response), sample);
        assert_eq!(worker.join().unwrap(), "done");
    }
}
