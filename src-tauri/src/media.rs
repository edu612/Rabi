use std::sync::atomic::Ordering;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose, Engine as _};
use tauri::{AppHandle, Emitter};
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as SessionManager,
    GlobalSystemMediaTransportControlsSessionMediaProperties as Track,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
};
use windows::Storage::Streams::DataReader;

use crate::state::ANY_MEDIA_PLAYING;
use crate::types::MediaInfo;

static SNAPSHOT: Mutex<Option<MediaInfo>> = Mutex::new(None);

pub fn media_state() -> MediaInfo {
    SNAPSHOT
        .lock()
        .ok()
        .and_then(|snapshot| snapshot.clone())
        .unwrap_or_default()
}

struct ActiveSession {
    handle: Session,
    source: MediaSource,
    track: Track,
}

struct MediaSource {
    id: u32,
    app_id: String,
    title: String,
    is_playing: bool,
}

#[derive(Default)]
pub struct MediaSessions {
    manager: Option<SessionManager>,
    sessions: Vec<ActiveSession>,
    next_id: u32,
    current: Option<u32>,
}

impl MediaSessions {
    pub fn control(&self, session_id: Option<u32>) -> Option<&Session> {
        let id = session_id.or(self.current)?;
        self.sessions
            .iter()
            .find(|session| session.source.id == id)
            .map(|session| &session.handle)
    }

    pub fn toggle_playback(&self, id: Option<u32>) {
        let Some(session) = self.control(id) else {
            return;
        };
        let Ok(info) = session.GetPlaybackInfo() else {
            return;
        };
        let Ok(controls) = info.Controls() else {
            return;
        };
        if controls.IsPlayPauseToggleEnabled().unwrap_or(false) {
            let _ = session.TryTogglePlayPauseAsync();
        } else if info.PlaybackStatus() == Ok(PlaybackStatus::Playing) {
            let _ = session.TryPauseAsync();
        } else {
            let _ = session.TryPlayAsync();
        }
    }

    pub fn refresh(&mut self, app: &AppHandle) {
        if self.manager.is_none() {
            self.manager = SessionManager::RequestAsync().and_then(|op| op.join()).ok();
        }
        let Some(manager) = &self.manager else {
            return;
        };
        let Ok(handles) = manager.GetSessions() else {
            self.manager = None;
            return;
        };
        let handles: Vec<_> = (0..handles.Size().unwrap_or(0))
            .filter_map(|index| handles.GetAt(index).ok())
            .map(|handle| {
                let app_id = handle
                    .SourceAppUserModelId()
                    .unwrap_or_default()
                    .to_string();
                (handle, app_id)
            })
            .collect();
        let mut sessions = Vec::new();
        for (handle, app_id) in &handles {
            let Ok(track) = handle.TryGetMediaPropertiesAsync().and_then(|op| op.join()) else {
                continue;
            };
            let title = track.Title().unwrap_or_default().to_string();
            if title.trim().is_empty() {
                continue;
            }
            let is_playing = handle
                .GetPlaybackInfo()
                .and_then(|info| info.PlaybackStatus())
                == Ok(PlaybackStatus::Playing);
            let id = self
                .sessions
                .iter()
                .find(|session| &session.handle == handle)
                .or_else(|| {
                    // Some providers recreate WinRT wrappers between polls. An
                    // application ID is safe as a fallback only when unique.
                    if app_id.is_empty()
                        || handles.iter().filter(|(_, id)| id == app_id).count() != 1
                    {
                        return None;
                    }
                    let mut matches = self
                        .sessions
                        .iter()
                        .filter(|session| &session.source.app_id == app_id);
                    matches.next().filter(|_| matches.next().is_none())
                })
                .map(|session| session.source.id)
                .unwrap_or_else(|| {
                    self.next_id += 1;
                    self.next_id
                });
            sessions.push(ActiveSession {
                handle: handle.clone(),
                source: MediaSource {
                    id,
                    app_id: app_id.clone(),
                    title,
                    is_playing,
                },
                track,
            });
        }
        self.sessions = sessions;
        let sources: Vec<_> = self
            .sessions
            .iter()
            .map(|session| &session.source)
            .collect();
        let windows_current = manager.GetCurrentSession().ok();
        let windows_id = self
            .sessions
            .iter()
            .find(|session| Some(&session.handle) == windows_current.as_ref())
            .map(|session| session.source.id);
        self.current = choose_source(&sources, windows_id);

        // Enable the audio visualizer whenever a media source is playing.
        ANY_MEDIA_PLAYING.store(
            sources.iter().any(|source| source.is_playing),
            Ordering::Relaxed,
        );
        let previous = media_state();
        let current = self
            .sessions
            .iter()
            .find(|session| Some(session.source.id) == self.current)
            .map(|session| session.snapshot(&previous))
            .unwrap_or_default();
        if !same_snapshot(&previous, &current) {
            if let Ok(mut snapshot) = SNAPSHOT.lock() {
                *snapshot = Some(current.clone());
            }
            let _ = app.emit("media-update", current);
        }
    }
}

fn choose_source(sources: &[&MediaSource], windows_current: Option<u32>) -> Option<u32> {
    let current = windows_current.and_then(|id| sources.iter().find(|source| source.id == id));
    current
        .filter(|source| source.is_playing)
        .or_else(|| sources.iter().find(|source| source.is_playing))
        .or(current)
        .or_else(|| sources.first())
        .map(|source| source.id)
}

impl ActiveSession {
    fn snapshot(&self, previous: &MediaInfo) -> MediaInfo {
        let title = self.source.title.clone();
        let artist = self.track.Artist().unwrap_or_default().to_string();
        let artwork = if previous.session_id == Some(self.source.id)
            && previous.title == title
            && previous.artist == artist
            && previous.artwork.is_some()
        {
            previous.artwork.clone()
        } else {
            read_artwork(&self.track)
        };
        let controls = self
            .handle
            .GetPlaybackInfo()
            .and_then(|info| info.Controls())
            .ok();
        let (position_ms, duration_ms) =
            self.handle
                .GetTimelineProperties()
                .ok()
                .map_or((0, 0), |timeline| {
                    let start = timeline
                        .StartTime()
                        .map_or(0, |time| time.Duration / 10_000);
                    let end = timeline.EndTime().map_or(0, |time| time.Duration / 10_000);
                    let position = timeline.Position().map_or(0, |time| time.Duration / 10_000);
                    (position.max(0), (end - start).max(0))
                });
        let is_playing = self.source.is_playing;
        MediaInfo {
            session_id: Some(self.source.id),
            title,
            artist,
            is_playing,
            has_media: true,
            artwork,
            position_ms,
            duration_ms,
            seek_enabled: controls
                .as_ref()
                .is_some_and(|controls| controls.IsPlaybackPositionEnabled().unwrap_or(false)),
            play_pause_enabled: controls.as_ref().is_some_and(|controls| {
                controls.IsPlayPauseToggleEnabled().unwrap_or(false)
                    || if is_playing {
                        controls.IsPauseEnabled().unwrap_or(false)
                    } else {
                        controls.IsPlayEnabled().unwrap_or(false)
                    }
            }),
            next_enabled: controls
                .as_ref()
                .is_some_and(|controls| controls.IsNextEnabled().unwrap_or(false)),
            previous_enabled: controls
                .as_ref()
                .is_some_and(|controls| controls.IsPreviousEnabled().unwrap_or(false)),
            position_updated_at: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_or(0, |time| time.as_millis() as u64),
        }
    }
}

fn read_artwork(track: &Track) -> Option<Vec<String>> {
    let stream = track.Thumbnail().ok()?.OpenReadAsync().ok()?.join().ok()?;
    let size = stream.Size().ok()?;
    if size == 0 || size > 4 * 1024 * 1024 {
        return None;
    }
    let mime = stream.ContentType().ok()?.to_string();
    let mime = match mime.split(';').next()?.trim() {
        "image/jpeg" => "image/jpeg",
        "image/png" => "image/png",
        "image/webp" => "image/webp",
        "image/gif" => "image/gif",
        "image/bmp" => "image/bmp",
        _ => "image/jpeg",
    };
    let reader = DataReader::CreateDataReader(&stream).ok()?;
    let loaded = reader.LoadAsync(size as u32).ok()?.join().ok()?;
    if loaded == 0 {
        return None;
    }
    let mut bytes = vec![0; loaded as usize];
    reader.ReadBytes(&mut bytes).ok()?;
    Some(vec![format!(
        "data:{mime};base64,{}",
        general_purpose::STANDARD.encode(bytes)
    )])
}

fn same_snapshot(previous: &MediaInfo, current: &MediaInfo) -> bool {
    previous.session_id == current.session_id
        && previous.title == current.title
        && previous.artist == current.artist
        && previous.is_playing == current.is_playing
        && previous.artwork == current.artwork
        && previous.duration_ms == current.duration_ms
        && previous.seek_enabled == current.seek_enabled
        && previous.play_pause_enabled == current.play_pause_enabled
        && previous.next_enabled == current.next_enabled
        && previous.previous_enabled == current.previous_enabled
        && previous.position_ms.abs_diff(current.position_ms) <= 1_000
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_playing_audio_and_falls_back_to_the_windows_session() {
        let sources = [
            MediaSource {
                id: 1,
                app_id: "Browser".into(),
                title: "Music".into(),
                is_playing: false,
            },
            MediaSource {
                id: 2,
                app_id: "Browser".into(),
                title: "Video".into(),
                is_playing: true,
            },
        ];
        assert_eq!(choose_source(&[&sources[0], &sources[1]], Some(1)), Some(2));
        assert_eq!(choose_source(&[&sources[0]], Some(1)), Some(1));
        assert_eq!(choose_source(&[], Some(2)), None);
    }
}
