use crate::agent_alerts::AgentAlert;
use serde::Deserialize;
use std::{
    collections::HashMap,
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
};

const MAX_TAIL: u64 = 512 * 1024;

#[derive(Default)]
pub(crate) struct CodexTurns {
    sessions: HashMap<String, Turn>,
}

struct Turn {
    id: String,
    finished: bool,
    watch: Option<Watch>,
}

struct Watch {
    alert: AgentAlert,
    path: PathBuf,
    length: Option<u64>,
}

impl CodexTurns {
    pub(crate) fn accept(&mut self, alert: &AgentAlert, sessions: Option<&Path>) -> bool {
        if alert.agent != "codex" {
            return true;
        }
        let terminal = matches!(alert.kind.as_str(), "ready" | "error" | "stopped");
        let Some(turn_id) = alert.turn.as_ref() else {
            if terminal {
                self.sessions.remove(&alert.session);
            }
            return true;
        };
        if self.sessions.len() >= 256 && !self.sessions.contains_key(&alert.session) {
            if let Some(key) = self
                .sessions
                .iter()
                .find(|(_, turn)| turn.watch.is_none())
                .map(|(key, _)| key.clone())
            {
                self.sessions.remove(&key);
            } else {
                return true;
            }
        }
        let turn = self
            .sessions
            .entry(alert.session.clone())
            .or_insert_with(|| Turn {
                id: turn_id.clone(),
                finished: false,
                watch: None,
            });
        if turn.id != *turn_id {
            *turn = Turn {
                id: turn_id.clone(),
                finished: false,
                watch: None,
            };
        }
        if turn.finished {
            return alert.kind == "stopped" || alert.kind == "resolved";
        }
        if terminal {
            turn.finished = true;
            turn.watch = None;
        } else if alert.kind == "working" && turn.watch.is_none() {
            if let Some(path) = sessions
                .zip(alert.transcript.as_deref())
                .and_then(|(root, path)| permitted_transcript(root, path, &alert.session))
            {
                turn.watch = Some(Watch {
                    alert: alert.clone(),
                    path,
                    length: None,
                });
            }
        }
        true
    }

    pub(crate) fn take_completions(&mut self) -> Vec<AgentAlert> {
        let mut complete = Vec::new();
        for turn in self.sessions.values_mut() {
            let Some(watch) = turn.watch.as_mut() else {
                continue;
            };
            if let Some(kind) = completion(watch, &turn.id) {
                let mut alert = watch.alert.clone();
                alert.kind = kind.into();
                alert.activity = None;
                turn.watch = None;
                turn.finished = true;
                complete.push(alert);
            }
        }
        complete
    }

    pub(crate) fn process_exited(&mut self, alert: &AgentAlert) {
        if alert.agent == "codex" {
            self.sessions.remove(&alert.session);
        }
    }
}

fn permitted_transcript(root: &Path, path: &Path, session: &str) -> Option<PathBuf> {
    if !path.is_absolute()
        || !path
            .file_name()?
            .to_str()?
            .ends_with(&format!("-{session}.jsonl"))
    {
        return None;
    }
    let resolved = path.canonicalize().ok()?;
    if resolved.starts_with(root)
        && resolved
            .file_name()?
            .to_str()?
            .ends_with(&format!("-{session}.jsonl"))
    {
        Some(resolved)
    } else {
        None
    }
}

fn completion(watch: &mut Watch, turn_id: &str) -> Option<&'static str> {
    let mut file = File::open(&watch.path).ok()?;
    let length = file.metadata().ok()?.len();
    if watch.length == Some(length) {
        return None;
    }
    let start = length.saturating_sub(MAX_TAIL);
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut bytes = Vec::new();
    file.take(MAX_TAIL).read_to_end(&mut bytes).ok()?;
    watch.length = Some(length);
    let last = bytes.iter().rposition(|&byte| byte == b'\n')?;
    read_completion(bytes[..last].rsplit(|&byte| byte == b'\n'), turn_id)
}

fn read_completion<'a>(
    lines: impl Iterator<Item = &'a [u8]>,
    turn_id: &str,
) -> Option<&'static str> {
    #[derive(Deserialize)]
    struct Event<'a> {
        #[serde(rename = "type")]
        kind: &'a str,
        #[serde(borrow)]
        payload: Payload<'a>,
    }
    #[derive(Deserialize)]
    struct Payload<'a> {
        #[serde(rename = "type")]
        kind: &'a str,
        #[serde(default)]
        turn_id: Option<&'a str>,
    }
    // Deserialize only the event type and turn ID. Message bodies are ignored
    // and never leave the machine or become part of an activity notification.
    for line in lines {
        let Ok(event) = serde_json::from_slice::<Event<'_>>(line) else {
            continue;
        };
        if event.kind != "event_msg" || event.payload.turn_id != Some(turn_id) {
            continue;
        }
        match event.payload.kind {
            "task_complete" => return Some("ready"),
            "turn_aborted" => return Some("stopped"),
            "task_started" => return None,
            _ => {}
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn alert(path: &Path, turn: &str, kind: &str) -> AgentAlert {
        AgentAlert {
            agent: "codex".into(),
            session: "session-a".into(),
            project: "test".into(),
            kind: kind.into(),
            activity: None,
            at: None,
            turn: Some(turn.into()),
            transcript: Some(path.into()),
        }
    }

    #[test]
    fn a_completed_turn_disappears_even_without_a_stop_hook_and_late_updates_do_not_revive_it() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let path = root.join("rollout-session-a.jsonl");
        let start = "{\"type\":\"event_msg\",\"payload\":{\"type\":\"task_started\",\"turn_id\":\"active\"}}\n";
        let done = "{\"type\":\"event_msg\",\"payload\":{\"type\":\"task_complete\",\"turn_id\":\"active\",\"last_agent_message\":\"not shared\"}}\n";
        std::fs::write(&path, start).unwrap();
        let mut turns = CodexTurns::default();
        assert!(turns.accept(&alert(&path, "active", "working"), Some(&root)));
        assert!(turns.take_completions().is_empty());
        std::fs::write(&path, format!("{start}{done}")).unwrap();
        let ready = turns.take_completions();
        assert_eq!(ready.len(), 1);
        assert_eq!(ready[0].kind, "ready");
        assert!(turns.take_completions().is_empty());
        assert!(!turns.accept(&alert(&path, "active", "working"), Some(&root)));
        assert!(turns.accept(&alert(&path, "next", "working"), Some(&root)));
        assert!(turns.take_completions().is_empty());
    }

    #[test]
    fn a_permission_notice_keeps_the_turn_open_for_completion() {
        let path = Path::new("unused.jsonl");
        let mut turns = CodexTurns::default();
        assert!(turns.accept(&alert(path, "active", "working"), None));
        assert!(turns.accept(&alert(path, "active", "attention"), None));
        assert!(turns.accept(&alert(path, "active", "working"), None));
        assert!(turns.accept(&alert(path, "active", "ready"), None));
        assert!(!turns.accept(&alert(path, "active", "working"), None));
    }

    #[test]
    fn a_transcript_must_belong_to_the_session_and_stay_in_the_sessions_folder() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let inside = root.join("sessions");
        std::fs::create_dir(&inside).unwrap();
        let file = root.join("rollout-session-a.jsonl");
        std::fs::write(&file, "").unwrap();
        assert!(permitted_transcript(&inside, &file, "session-a").is_none());
        assert!(permitted_transcript(&root, &file, "session-b").is_none());
        assert!(permitted_transcript(&root, &file, "session-a").is_some());
    }
}
