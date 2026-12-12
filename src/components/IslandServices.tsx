import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useWindowsNoticePreferences, type NoticePause } from "../hooks/useWindowsNoticePreferences";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, Bell, Camera, ExternalLink, Mic, Trash2, X } from "lucide-react";
import { t, tCount, useTranslation } from "../i18n";
import "./IslandUtilities.css";

export type PrivacySnapshot = { camera: string[]; microphone: string[] };
const emptyPrivacy: PrivacySnapshot = { camera: [], microphone: [] };

export function usePrivacyActivity(enabled: boolean) {
	const [snapshot, setSnapshot] = useState(emptyPrivacy);

	useEffect(() => {
		if (!enabled) return;
		let active = true;
		let timer: number;
		async function refresh() {
			try {
				const next = await invoke<PrivacySnapshot>("island_privacy_snapshot");
				if (active) setSnapshot((old) => JSON.stringify(old) === JSON.stringify(next) ? old : next);
			} catch {}
			if (active) timer = window.setTimeout(refresh, 2_500);
		}
		void refresh();
		return () => {
			active = false;
			window.clearTimeout(timer);
		};
	}, [enabled]);

	return enabled ? snapshot : emptyPrivacy;
}

export function usePrivacyCue(snapshot: PrivacySnapshot) {
	const [visible, setVisible] = useState(false);
	const previous = useRef(emptyPrivacy);
	const timer = useRef<number>(undefined);
	useEffect(() => {
		const old = previous.current;
		previous.current = snapshot;
		if (!snapshot.camera.length && !snapshot.microphone.length) {
			window.clearTimeout(timer.current);
			setVisible(false);
		} else if (snapshot.camera.some((app) => !old.camera.includes(app)) ||
			snapshot.microphone.some((app) => !old.microphone.includes(app))) {
			window.clearTimeout(timer.current);
			setVisible(true);
			timer.current = window.setTimeout(() => setVisible(false), 4000);
		}
	}, [snapshot]);
	useEffect(() => () => window.clearTimeout(timer.current), []);
	return visible;
}

export function PrivacyIndicators({ snapshot, onClick }: { snapshot: PrivacySnapshot; onClick: () => void }) {
	useTranslation();
	if (!snapshot.camera.length && !snapshot.microphone.length) return null;
	const camera = snapshot.camera.length ? t("islandPrivacy.camera", { apps: snapshot.camera.join(", ") }) : "";
	const microphone = snapshot.microphone.length ? t("islandPrivacy.microphone", { apps: snapshot.microphone.join(", ") }) : "";
	return (
		<div className="rabi-privacy">
			<button type="button" className="rabi-privacy-dots" aria-label={[camera, microphone].filter(Boolean).join(". ")}
				title={[camera, microphone].filter(Boolean).join("\n")}
				onClick={(event) => { event.stopPropagation(); onClick(); }}>
				{camera && <i className="rabi-privacy-camera" />}
				{microphone && <i className="rabi-privacy-mic" />}
			</button>
		</div>
	);
}

export function PrivacyPanel({ snapshot, onBack }: { snapshot: PrivacySnapshot; onBack: () => void }) {
	useTranslation();
	return <section className="rabi-shelf-tool rabi-utility-panel" onWheel={(event) => event.stopPropagation()}>
		<UtilityHeader title={t("islandPrivacy.title")} onBack={onBack} />
		<div className="rabi-utility-list" role="status">
			{snapshot.camera.length > 0 && <div className="rabi-privacy-apps"><Camera size={16} /><span>{t("islandPrivacy.camera", { apps: snapshot.camera.join(", ") })}</span></div>}
			{snapshot.microphone.length > 0 && <div className="rabi-privacy-apps"><Mic size={16} /><span>{t("islandPrivacy.microphone", { apps: snapshot.microphone.join(", ") })}</span></div>}
			{!snapshot.camera.length && !snapshot.microphone.length && <p className="rabi-utility-empty">{t("islandPrivacy.idle")}</p>}
		</div>
	</section>;
}

type Notice = { id: number; app: string; title: string; body: string; time: number };
type Access = "prompt" | "allowed" | "denied" | "unsupported" | "failed";
type CountedPause = NoticePause & { count: number };
const countKey = "rabi-windows-notice-count";

function readCount(pause: NoticePause) {
	try {
		const value = localStorage.getItem(countKey) ?? localStorage.getItem("rabi-windows-notice-pause");
		const previous = JSON.parse(value ?? "null") as CountedPause | null;
		return previous && previous.until === pause.until && previous.app === pause.app &&
			Number.isSafeInteger(previous.count) && previous.count > 0 ? previous.count : 0;
	} catch {
		return 0;
	}
}
const dismissedSetting = "rabi-cleared-notifications";
const noticeKey = ({ id, time }: Notice) => `${id}/${time}`;

function dismissedNotices(): string[] {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(dismissedSetting) ?? "[]");
		return Array.isArray(saved) ? saved.filter((entry): entry is string => typeof entry === "string").slice(-200) : [];
	} catch {
		return [];
	}
}

export function useWindowsNotices(main: boolean) {
	const { enabled, pause, savePause } = useWindowsNoticePreferences();
	const [access, setAccess] = useState<Access>("prompt");
	const [items, setItems] = useState<Notice[]>([]);
	const [toast, setToast] = useState<(Notice & { summary?: number }) | null>(null);
	const pauseRef = useRef<CountedPause | null>(null);
	const [revision, reload] = useState(0);
	const changes = useRef(0);
	const ignored = useRef(new Set(dismissedNotices()));
	const lastRead = useRef(Date.now());
	useEffect(() => {
		if (!main || !enabled) return;
		let active = true;
		let timer: number;
		async function refresh() {
			const before = changes.current;
			const started = Date.now();
			let interval = 2_500;
			try {
				const next = await invoke<Notice[]>("island_notifications_list");
				if (active && before === changes.current) {
					const visible = next.filter((entry) => !ignored.current.has(noticeKey(entry)));
					const fresh = visible.filter((entry) => entry.time > lastRead.current);
					lastRead.current = Math.max(started, ...visible.map((entry) => entry.time));
					const paused = pauseRef.current;
					const matches = (entry: Notice) => paused && entry.time <= paused.until &&
						(!paused.app || paused.app.toLowerCase() === entry.app.toLowerCase());
					const muted = fresh.filter(matches).length;
					if (paused && muted) {
						paused.count += muted;
						localStorage.setItem(countKey, JSON.stringify(paused));
					}
					const arriving = fresh.find((entry) => !matches(entry));
					if (arriving) setToast(arriving);
					setAccess("allowed");
					setItems((old) => JSON.stringify(old) === JSON.stringify(visible) ? old : visible);
				}
			} catch (error) {
				interval = 30_000;
				if (active && before === changes.current) {
					lastRead.current = started;
					setAccess(error === "denied" || error === "unsupported" || error === "prompt" ? error : "failed");
					setItems([]);
				}
			}
			if (active) timer = window.setTimeout(refresh, interval);
		}
		void refresh();
		return () => { active = false; window.clearTimeout(timer); };
	}, [enabled, main, revision]);

	useEffect(() => {
		if (!toast) return;
		const timer = window.setTimeout(() => setToast(null), 5_000);
		return () => window.clearTimeout(timer);
	}, [toast]);

	useEffect(() => {
		if (!main) return;
		const unlisten = listen("windows-notice-access-changed", () => reload((value) => value + 1));
		return () => { void unlisten.then((remove) => remove()).catch(console.error); };
	}, [main]);

	useEffect(() => {
		if (!main) return;
		const previous = pauseRef.current;
		if (!enabled) {
			pauseRef.current = null;
			setItems([]);
			setToast(null);
			return;
		}
		const summarize = (current: CountedPause | null) => {
			if (current?.count) setToast({ id: -current.until, time: Date.now(), title: "", body: "", app: current.app ?? "", summary: current.count });
		};
		if (!pause) {
			pauseRef.current = null;
			localStorage.removeItem(countKey);
			summarize(previous);
			return;
		}
		const current = previous?.until === pause.until && previous.app === pause.app
			? previous : { ...pause, count: readCount(pause) };
		pauseRef.current = current;
		setToast((old) => old && (!pause.app || old.app.toLowerCase() === pause.app.toLowerCase()) ? null : old);
		const expiry = window.setTimeout(() => {
			if (pauseRef.current !== current) return;
			pauseRef.current = null;
			localStorage.removeItem(countKey);
			summarize(current);
			void savePause(null).catch(console.error);
		}, Math.max(0, pause.until - Date.now()));
		return () => window.clearTimeout(expiry);
	}, [enabled, main, pause, savePause]);

	return {
		enabled, access, items, toast,
		dismissToast: () => setToast(null),
		async clear() {
			changes.current++;
			for (const item of items) ignored.current.add(noticeKey(item));
			ignored.current = new Set([...ignored.current].slice(-200));
			localStorage.setItem(dismissedSetting, JSON.stringify([...ignored.current]));
			setItems([]);
			setToast(null);
			return invoke<boolean>("island_notifications_clear").catch(() => false);
		},
		async act(id: number, dismiss: boolean) {
			await invoke("island_notification_action", { id, dismiss });
			if (dismiss) {
				changes.current++;
				setItems((current) => current.filter((item) => item.id !== id));
			}
		}
	};
}

export function UtilityHeader({ title, onBack, children }: { title: string; onBack: () => void; children?: React.ReactNode }) {
	useTranslation();
	return <header className="rabi-workspace-header">
		<button type="button" className="rabi-workspace-back" aria-label={t("workspace.back")} onClick={onBack}><ArrowLeft size={15} /></button>
		<strong>{title}</strong>
		{children}
	</header>;
}

export function WindowsNoticesPanel({ state, onBack }: { state: ReturnType<typeof useWindowsNotices>; onBack: () => void }) {
	useTranslation();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(false);
	const [clearedLocally, setClearedLocally] = useState(false);
	const reduceMotion = useReducedMotion();
	const connected = state.enabled && state.access === "allowed";
	const explanation = {
		unsupported: t("islandNotifications.unsupported"),
		denied: t("islandNotifications.denied"),
		failed: t("islandNotifications.failed"),
		prompt: t("islandNotifications.intro"),
		allowed: t("islandNotifications.empty")
	}[state.access];

	return <section className="rabi-shelf-tool rabi-utility-panel rabi-notice-panel" onWheel={(event) => event.stopPropagation()}>
		<UtilityHeader title={t("islandNotifications.title")} onBack={onBack} />
		{(!state.enabled || !state.items.length) && <p className="rabi-utility-empty"><Bell size={16} />
			{state.enabled ? explanation : t("islandNotifications.disabledHint")}
		</p>}
		{(state.access === "unsupported" || state.access === "denied") &&
			<button type="button" className="island-tool-quiet" onClick={() => void invoke("open_notification_center").catch(() => setError(true))}>
				{t("notch.commandCenter.notificationCenter")}
			</button>}
		{connected && state.items.length > 0 && <div className="rabi-notice-clear">
			<small>{tCount("islandNotifications.count", state.items.length)}</small>
			<button type="button" className="island-tool-quiet" disabled={busy} onClick={() => {
				setBusy(true);
				setError(false);
				setClearedLocally(false);
				void state.clear().then((systemCleared) => setClearedLocally(!systemCleared))
					.catch(() => setError(true)).finally(() => setBusy(false));
			}}><Trash2 size={13} />{t("islandNotifications.clearAll")}</button>
		</div>}
		<div className="rabi-utility-list rabi-notice-list">
			<AnimatePresence initial={false}>
				{state.items.map((notice) => <motion.article className="rabi-utility-item rabi-window-notice" key={noticeKey(notice)}
					initial={reduceMotion ? false : { opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
					exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : .19 }}>
					<span className="rabi-notice-icon"><Bell size={14} aria-hidden="true" /></span>
					<span><small>{notice.app}</small><strong title={notice.title}>{notice.title}</strong>{notice.body && <p title={notice.body}>{notice.body}</p>}</span>
					<button type="button" className="island-tool-icon" aria-label={t("islandNotifications.openApp")}
						onClick={() => void state.act(notice.id, false).catch(() => setError(true))}><ExternalLink size={12} /></button>
					<button type="button" className="island-tool-icon" aria-label={t("islandNotifications.dismiss")}
						onClick={() => void state.act(notice.id, true).catch(() => setError(true))}><X size={12} /></button>
				</motion.article>)}
			</AnimatePresence>
		</div>
		{clearedLocally && <small className="rabi-notice-feedback" role="status">{t("islandNotifications.clearedLocally")}</small>}
		{error && <small role="status">{t("islandNotifications.failed")}</small>}
	</section>;
}
