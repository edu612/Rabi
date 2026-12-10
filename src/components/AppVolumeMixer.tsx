import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Bookmark, Check, ChevronLeft, Plus, SlidersHorizontal, Trash2, Volume2, VolumeX } from "lucide-react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { t, tCount, useTranslation } from "../i18n";
import { RabiLevel } from "./RabiLevel";
import "./RabiPanels.css";

type Session = { pid: number; name: string; process_path: string | null; volume: number; is_muted: boolean; active: boolean };
type AppVolume = Session & { ids: number[] };
type SavedMix = Record<string, { volume: number; muted: boolean }>;
type Profile = { id: string; name: string; apps: SavedMix };
type Change = Partial<Pick<Session, "volume" | "is_muted">>;
const profilesKey = "bloom-rabi-volume-profiles";
const profileLimit = 12;

function isMix(value: unknown): value is SavedMix {
	return !!value && typeof value === "object" && !Array.isArray(value) &&
		Object.values(value).every((entry) => !!entry && Number.isFinite(entry.volume) && typeof entry.muted === "boolean");
}

function readProfiles(): Profile[] {
	try {
		const stored = localStorage.getItem(profilesKey);
		if (stored !== null) {
			const profiles: unknown = JSON.parse(stored);
			return Array.isArray(profiles) ? profiles.filter((item): item is Profile =>
				item && typeof item.id === "string" && typeof item.name === "string" && isMix(item.apps)).slice(0, profileLimit) : [];
		}
		const previous: unknown = JSON.parse(localStorage.getItem("bloom-rabi-game-mix") ?? "null");
		return isMix(previous) && Object.keys(previous).length ? [{ id: "game", name: "", apps: previous }] : [];
	} catch { return []; }
}

function MixerRow({ app, disabled, onChange, onError }: {
	app: AppVolume;
	disabled: boolean;
	onChange: (update: Change | null) => void;
	onError: () => void;
}) {
	const [icon, setIcon] = useState<string | null>(null);
	const [pending, setPending] = useState<Partial<Session> | null>(null);
	const latest = useRef<Change>({});
	const nextChange = useRef<Partial<Session> | null>(null);
	const target = useRef(app.ids);
	const writing = useRef(false);
	const release = useRef<number | null>(null);
	target.current = app.ids;
	useEffect(() => {
		if (!app.process_path) return;
		let disposed = false;
		void invoke<string | null>("get_app_icon", { path: app.process_path, name: app.name }).then((result) => {
			if (!disposed) setIcon(result);
		}).catch(() => {});
		return () => { disposed = true; };
	}, [app.name, app.process_path]);
	useEffect(() => () => {
		if (release.current !== null) window.clearTimeout(release.current);
	}, []);
	const send = async (change: Change) => {
		latest.current = { ...latest.current, ...change };
		setPending(latest.current);
		onChange(latest.current);
		nextChange.current = { ...nextChange.current, ...change };
		if (release.current !== null) window.clearTimeout(release.current);
		if (writing.current) return;
		writing.current = true;
		while (nextChange.current) {
			const update = nextChange.current;
			nextChange.current = null;
			try {
				for (const pid of target.current) {
					if (update.volume !== undefined) await invoke("set_app_volume", { pid, volume: update.volume });
					if (update.is_muted !== undefined) await invoke("set_app_mute", { pid, muted: update.is_muted });
				}
			} catch { onError(); }
		}
		writing.current = false;
		release.current = window.setTimeout(() => {
			latest.current = {};
			setPending(null);
			onChange(null);
		}, 2100);
	};
	const volume = pending?.volume ?? app.volume;
	const muted = pending?.is_muted ?? app.is_muted;
	return (
		<div className="rabi-mixer-row">
			<span className="rabi-mixer-icon">{icon ? <img alt="" src={icon} /> : <Volume2 size={15} />}</span>
			<div className="rabi-mixer-level">
				<strong title={app.name}>{app.name}</strong>
				<RabiLevel value={Math.round(volume * 100)} label={t("mixer.appVolume", { name: app.name })}
					onChange={(level) => {
						if (!disabled) void send(level > 0 && muted ? { volume: level / 100, is_muted: false } : { volume: level / 100 });
					}} />
			</div>
			<span className="rabi-mixer-percent">{Math.round(volume * 100)}%</span>
			<button type="button" disabled={disabled} aria-pressed={muted} aria-label={t("mixer.muteApp", { name: app.name })}
				onClick={() => void send({ is_muted: !muted })}>{muted ? <VolumeX size={15} /> : <Volume2 size={15} />}</button>
		</div>
	);
}

export function AppVolumeMixer({ onBack, onPinChange }: { onBack: () => void; onPinChange: (pinned: boolean) => void }) {
	useTranslation();
	const [sessions, setSessions] = useState<Session[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [message, setMessage] = useState("");
	const [applying, setApplying] = useState(false);
	const [view, setView] = useState<"apps" | "mixes">("apps");
	const [profiles, setProfiles] = useState(readProfiles);
	const [creating, setCreating] = useState(false);
	const [name, setName] = useState("");
	const [remove, setRemove] = useState<string | null>(null);
	const edits = useRef(new Map<string, Change>());
	useEffect(() => {
		let disposed = false;
		let pending = false;
		const refresh = async () => {
			if (pending) return;
			pending = true;
			try {
				const result = await invoke<Session[]>("get_audio_sessions");
				if (!disposed) { setSessions(result); setFailed(false); }
			} catch { if (!disposed) setFailed(true); }
			finally { pending = false; }
		};
		void refresh();
		const timer = window.setInterval(() => void refresh(), 1800);
		return () => { disposed = true; window.clearInterval(timer); onPinChange(false); };
	}, [onPinChange]);

	const apps = new Map<string, AppVolume>();
	for (const session of sessions ?? []) {
		const key = session.process_path?.toLowerCase() ?? String(session.pid);
		const previous = apps.get(key);
		if (previous) previous.ids.push(session.pid);
		else apps.set(key, { ...session, ids: [session.pid] });
	}
	const active = [...apps].filter(([, app]) => app.active);
	const eligible = active.filter(([, app]) => !!app.process_path);
	const profileName = (profile: Profile) => profile.name || t("mixer.gameName");
	const updateProfiles = (next: Profile[]) => {
		try {
			localStorage.setItem(profilesKey, JSON.stringify(next));
			setProfiles(next);
			return true;
		} catch { setFailed(true); return false; }
	};
	const saveMix = () => {
		const label = name.trim();
		if (!label || !eligible.length || profiles.length >= profileLimit) return;
		const mix = Object.fromEntries(eligible.map(([key, app]) => {
			const current = { ...app, ...edits.current.get(key) };
			return [key, { volume: current.volume, muted: current.is_muted }];
		}));
		if (!updateProfiles([{ id: crypto.randomUUID(), name: label, apps: mix }, ...profiles])) return;
		onPinChange(false);
		setCreating(false);
		setName("");
		setMessage(t("mixer.profileSaved", { name: label }));
	};
	const applyMix = async (profile: Profile) => {
		if (applying) return;
		setApplying(true);
		setMessage("");
		try {
			for (const [key, app] of eligible) {
				const saved = profile.apps[key];
				if (!saved) continue;
				for (const pid of app.ids) {
					await invoke("set_app_volume", { pid, volume: saved.volume });
					await invoke("set_app_mute", { pid, muted: saved.muted });
				}
			}
			edits.current.clear();
			setSessions(await invoke<Session[]>("get_audio_sessions"));
			setMessage(t("mixer.profileApplied", { name: profileName(profile) }));
		} catch { setFailed(true); }
		finally { setApplying(false); }
	};
	return (
		<div className="rabi-mixer">
			<header className="island-tool-heading">
				<button type="button" className="island-tool-icon" autoFocus onClick={onBack}
					aria-label={t("workspace.back")} title={t("workspace.back")}><ChevronLeft size={16} /></button>
				<strong>{t("mixer.title")}</strong>
			</header>
			<div className="rabi-island-segments" role="group" aria-label={t("mixer.title")}>
				<button type="button" aria-pressed={view === "apps"} disabled={applying} onClick={() => setView("apps")}>{t("mixer.playing")}</button>
				<button type="button" aria-pressed={view === "mixes"} onClick={() => setView("mixes")}><Bookmark size={13} />{t("mixer.mixes")}</button>
			</div>
			<div className="rabi-mixer-list" onWheel={(event) => event.stopPropagation()}>
				{view === "apps" && <>
				{active.map(([key, app]) => <MixerRow key={key} app={app} disabled={applying}
					onChange={(value) => {
						if (value) edits.current.set(key, value);
						else edits.current.delete(key);
					}} onError={() => setFailed(true)} />)}
				{!active.length && !failed && <p><SlidersHorizontal size={19} />{t(sessions ? "mixer.empty" : "mixer.loading")}</p>}
				</>}
				{view === "mixes" && <>
					{creating && <form className="rabi-mix-form" onSubmit={(event) => { event.preventDefault(); saveMix(); }}>
						<input value={name} maxLength={36} placeholder={t("mixer.mixName")} aria-label={t("mixer.mixName")} onChange={(event) => setName(event.target.value)}
							onFocus={() => { onPinChange(true); void getCurrentWebviewWindow().setFocus().catch(() => {}); }} onBlur={() => onPinChange(false)} />
						<button className="island-tool-quiet" type="button" onClick={() => setCreating(false)}>{t("common.cancel")}</button>
						<button className="island-tool-primary" type="submit" disabled={!name.trim() || !eligible.length}>{t("workspace.save")}</button>
					</form>}
					{profiles.map((profile) => {
						const ready = eligible.some(([key]) => Object.prototype.hasOwnProperty.call(profile.apps, key));
						return <div className="rabi-mix-profile" key={profile.id}>
							<Bookmark size={15} />
							<div><strong>{profileName(profile)}</strong><small>
								{ready ? tCount("mixer.appCount", Object.keys(profile.apps).length) : t("mixer.appsNeeded")}
							</small></div>
							{remove === profile.id ? <>
								<button className="island-tool-quiet" type="button" onClick={() => setRemove(null)}>{t("common.cancel")}</button>
								<button className="island-tool-primary" type="button" onClick={() => {
									if (updateProfiles(profiles.filter((item) => item.id !== profile.id))) setRemove(null);
								}}>{t("common.remove")}</button>
							</> : <>
								<button className="island-tool-primary" type="button" disabled={applying || !ready} onClick={() => void applyMix(profile)}>{t("mixer.applyMix")}</button>
								<button className="island-tool-icon" type="button" disabled={applying} aria-label={t("mixer.removeMix", { name: profileName(profile) })}
									onClick={() => setRemove(profile.id)}><Trash2 size={13} /></button>
							</>}
						</div>;
					})}
					{!profiles.length && !creating && <p><Bookmark size={19} />{t("mixer.noMixes")}</p>}
				</>}
			</div>
			<footer className="island-tool-actions rabi-mixer-footer">
				{(failed || message) && <small role="status">{failed ? t("mixer.failed") : <><Check size={12} />{message}</>}</small>}
				{!creating && <button className="island-tool-primary" type="button" disabled={!eligible.length || applying || profiles.length >= profileLimit}
					onClick={() => { setMessage(""); setView("mixes"); setCreating(true); setName(""); }}>
					<Plus size={14} />{t("mixer.newMix")}
				</button>}
			</footer>
		</div>
	);
}
