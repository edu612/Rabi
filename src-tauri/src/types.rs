use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize)]
pub struct AudioVisualizationData {
    pub frequencies: Vec<f32>,
    pub rhythm: Vec<f32>,
}

#[derive(Serialize, Clone, Default)]
pub struct MediaInfo {
    pub session_id: Option<u32>,
    pub title: String,
    pub artist: String,
    pub is_playing: bool,
    pub has_media: bool,
    pub artwork: Option<Vec<String>>,
    #[serde(default)]
    pub position_ms: i64,
    #[serde(default)]
    pub duration_ms: i64,
    #[serde(default)]
    pub seek_enabled: bool,
    pub play_pause_enabled: bool,
    pub next_enabled: bool,
    pub previous_enabled: bool,
    #[serde(default)]
    pub position_updated_at: u64,
}

pub enum SystemCommand {
    SetVolume(f32),
    MediaPlayPause(Option<u32>),
    MediaNext(Option<u32>),
    MediaPrevious(Option<u32>),
    MediaSeek(Option<u32>, i64),
    ToggleVisibility(bool),
}

#[derive(Clone, Copy, Deserialize, Debug)]
pub struct IntRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct AppInfo {
    pub name: String,
    pub path: String,
    pub icon: Option<String>,
    pub is_running: bool,
    pub hwnd: Option<isize>,
    pub executable: Option<String>,
    pub all_hwnds: Option<Vec<(isize, String)>>, // (hwnd, title)
}

#[derive(Clone, Serialize)]
pub struct VolumeChangeEvent {
    pub volume: f32,
    pub is_muted: bool,
}

#[derive(Clone, Serialize)]
pub struct WifiStatus {
    pub enabled: bool,
    pub connected: bool,
    /// The connected network's name, for the controls tile.
    pub ssid: Option<String>,
}

#[derive(Clone, Serialize)]
pub struct AudioSessionInfo {
    pub pid: u32,
    pub name: String,
    pub process_path: Option<String>,
    pub volume: f32,
    pub is_muted: bool,
    pub active: bool,
}
