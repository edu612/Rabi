import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowLeft, Bell, Camera, ExternalLink, Mic, X } from "lucide-react";
import { t, useTranslation } from "../i18n";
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
const notificationsSetting = "rabi-windows-notifications";

export function useWindowsNotices(main: boolean) {
	const [enabled, setEnabled] = useState(() => localStorage.getItem(notificationsSetting) === "true");
	const [access, setAccess] = useState<Access>("prompt");
	const [items, setItems] = useState<Notice[]>([]);
	useEffect(() => {
		if (!main || !enabled) return;
		let active = true;
		let timer: number;
		async function refresh() {
			try {
				const next = await invoke<Notice[]>("island_notifications_list");
				if (active) {
					setAccess("allowed");
					setItems((old) => JSON.stringify(old) === JSON.stringify(next) ? old : next);
				}
			} catch (error) {
				if (active) {
					setAccess(error === "denied" || error === "unsupported" || error === "prompt" ? error : "failed");
					setItems([]);
				}
			}
			if (active) timer = window.setTimeout(refresh, 4_000);
		}
		void refresh();
		return () => { active = false; window.clearTimeout(timer); };
	}, [enabled, main]);

	return {
		enabled, access, items,
		async connect() {
			const result = await invoke<Access>("island_notifications_request").catch(() => "unsupported" as const);
			setAccess(result);
			if (result === "allowed") {
				localStorage.setItem(notificationsSetting, "true");
				setEnabled(true);
			}
		},
		pause() {
			localStorage.removeItem(notificationsSetting);
			setEnabled(false);
			setItems([]);
		},
		async act(id: number, dismiss: boolean) {
			await invoke("island_notification_action", { id, dismiss });
			if (dismiss) setItems((current) => current.filter((item) => item.id !== id));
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
	const explanation = {
		unsupported: t("islandNotifications.unsupported"),
		denied: t("islandNotifications.denied"),
		failed: t("islandNotifications.failed"),
		prompt: t("islandNotifications.intro"),
		allowed: t("islandNotifications.empty")
	}[state.access];

	return <section className="rabi-shelf-tool rabi-utility-panel rabi-notice-panel" onWheel={(event) => event.stopPropagation()}>
		<UtilityHeader title={t("islandNotifications.title")} onBack={onBack}>
			<button type="button" className="island-tool-quiet rabi-utility-spacer" disabled={busy}
				onClick={() => {
					if (state.enabled) { state.pause(); return; }
					setBusy(true);
					void state.connect().finally(() => setBusy(false));
				}}>{state.enabled ? t("islandNotifications.pause") : t("islandNotifications.connect")}</button>
		</UtilityHeader>
		{(!state.enabled || !state.items.length) && <p className="rabi-utility-empty"><Bell size={16} />{state.enabled ? explanation : state.access === "allowed" ? t("islandNotifications.intro") : explanation}</p>}
		{(state.access === "unsupported" || state.access === "denied") &&
			<button type="button" className="island-tool-quiet" onClick={() => void invoke("open_notification_center").catch(() => setError(true))}>
				{t("notch.commandCenter.notificationCenter")}
			</button>}
		<div className="rabi-utility-list">
			{state.items.map((notice) => <article className="rabi-utility-item rabi-window-notice" key={notice.id}>
				<span className="rabi-notice-icon"><Bell size={13} aria-hidden="true" /></span>
				<span><small>{notice.app}</small><strong title={notice.title}>{notice.title}</strong>{notice.body && <p title={notice.body}>{notice.body}</p>}</span>
				<button type="button" className="island-tool-icon" aria-label={t("islandNotifications.openApp")}
					onClick={() => void state.act(notice.id, false).catch(() => setError(true))}><ExternalLink size={12} /></button>
				<button type="button" className="island-tool-icon" aria-label={t("islandNotifications.dismiss")}
					onClick={() => void state.act(notice.id, true).catch(() => setError(true))}><X size={12} /></button>
			</article>)}
		</div>
		{error && <small role="status">{t("islandNotifications.failed")}</small>}
	</section>;
}
