import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Check, ClipboardList, Copy, Smartphone, Pin, Plus, QrCode, RotateCcw, Search, Trash2, X } from "lucide-react";
import qrcode from "qrcode-generator";
import { t, useTranslation } from "../i18n";
import { UtilityHeader } from "./IslandServices";
import { Mascot } from "./Mascot";
import type { MascotCharacter, MascotCue } from "../mascot";

type Clip = { kind: "text"; text: string } | { kind: "image"; id: string; preview: string };
type SavedClip = { key: string; clip: Clip; pinned: boolean };
type ClipboardRead = { sequence: number; entry?: Clip };
const clipboardEnabled = "rabi-clipboard-enabled";
const clipboardItems = "rabi-clipboard-items";
const limit = 18;

function readEntries(): SavedClip[] {
	try {
		const values: unknown = JSON.parse(localStorage.getItem(clipboardItems) ?? "[]");
		if (!Array.isArray(values)) return [];
		return values.filter((item): item is SavedClip => typeof item?.key === "string" &&
			typeof item.pinned === "boolean" &&
			((item.clip?.kind === "text" && typeof item.clip.text === "string") ||
				(item.clip?.kind === "image" && /^[0-9a-f]{64}$/.test(item.clip.id) &&
				typeof item.clip.preview === "string" && item.clip.preview.startsWith("data:image/png;base64,")))).slice(0, limit);
	} catch {
		return [];
	}
}

function sameClip(a: Clip, b: Clip) {
	return a.kind === "text" ? b.kind === "text" && a.text === b.text : b.kind === "image" && a.id === b.id;
}

export function useClipboardHistory(main: boolean) {
	const [enabled, setEnabled] = useState(() => localStorage.getItem(clipboardEnabled) === "true");
	const [entries, setEntries] = useState(readEntries);
	const sequence = useRef<number | null>(null);
	const canRecord = entries.filter((item) => item.pinned).length < limit;
	useEffect(() => {
		if (!main || !enabled || !canRecord) return;
		let active = true;
		let timer: number;
		async function refresh() {
			try {
				const snapshot = await invoke<ClipboardRead>("clipboard_history_read", { previous: sequence.current });
				if (!active) return;
				sequence.current = snapshot.sequence;
				const clip = snapshot.entry;
				if (clip) {
					const key = crypto.randomUUID();
					setEntries((old) => {
						const match = old.find((item) => sameClip(item.clip, clip));
						if (match?.pinned) return old;
						const pins = old.filter((item) => item.pinned);
						if (pins.length >= limit) return old;
						return [...pins, { key, pinned: false, clip }, ...old.filter((item) => !item.pinned && item !== match)].slice(0, limit);
					});
				}
			} catch {}
			if (active) timer = window.setTimeout(refresh, 1_750);
		}
		void refresh();
		return () => { active = false; sequence.current = null; window.clearTimeout(timer); };
	}, [main, enabled, canRecord]);

	useEffect(() => {
		if (!main) return;
		try {
			localStorage.setItem(clipboardItems, JSON.stringify(entries));
			const keep = entries.flatMap(({ clip }) => clip.kind === "image" ? [clip.id] : []);
			void invoke("clipboard_history_prune", { keep }).catch(console.error);
		} catch {}
	}, [entries, main]);

	return {
		enabled, entries,
		toggle() { localStorage.setItem(clipboardEnabled, String(!enabled)); setEnabled(!enabled); },
		clear() { setEntries((old) => old.filter((entry) => entry.pinned)); },
		pin(key: string) { setEntries((old) => old.map((entry) => entry.key === key ? { ...entry, pinned: !entry.pinned } : entry)); },
		remove(key: string) { setEntries((old) => old.filter((entry) => entry.key !== key)); }
	};
}

export function ClipboardHistoryPanel({ state, onBack, addFile, addText, onPin }: {
	state: ReturnType<typeof useClipboardHistory>; onBack: () => void;
	addFile: (path: string) => void; addText: (text: string) => void; onPin: (pinned: boolean) => void;
}) {
	const { locale } = useTranslation();
	const [query, setQuery] = useState("");
	const [notice, setNotice] = useState("");
	const searchFocused = useRef(false);
	useEffect(() => () => { if (searchFocused.current) onPin(false); }, [onPin]);
	const imageLabel = t("clipboardHistory.image");
	const term = query.trim().toLocaleLowerCase(locale);
	const entries = state.entries.filter(({ clip }) => !term || (clip.kind === "text" ? clip.text : imageLabel).toLocaleLowerCase(locale).includes(term));
	const sorted = [...entries].sort((left, right) => Number(right.pinned) - Number(left.pinned));
	async function useClip(clip: Clip, shelf: boolean) {
		try {
			if (clip.kind === "text") {
				if (shelf) addText(clip.text);
				else await writeText(clip.text);
			} else {
				const path = await invoke<string | null>("clipboard_history_use_image", { id: clip.id, toShelf: shelf });
				if (path) addFile(path);
			}
			setNotice(t(shelf ? "clipboardHistory.added" : "clipboardHistory.copied"));
		} catch {
			setNotice(t("clipboardHistory.failed"));
		}
	}
	return <section className="rabi-shelf-tool rabi-utility-panel" onWheel={(event) => event.stopPropagation()}>
		<UtilityHeader title={t("clipboardHistory.title")} onBack={onBack}>
			<button type="button" className="island-tool-quiet rabi-utility-spacer" aria-pressed={state.enabled} onClick={state.toggle}>
				{t(state.enabled ? "clipboardHistory.pause" : "clipboardHistory.enable")}
			</button>
		</UtilityHeader>
		{sorted.length > 0 || query ? <div className="rabi-utility-search">
			<Search size={14} /><input aria-label={t("clipboardHistory.search")} placeholder={t("clipboardHistory.search")}
				value={query} onChange={(event) => setQuery(event.target.value)}
				onFocus={() => { searchFocused.current = true; onPin(true); }}
				onBlur={() => { searchFocused.current = false; onPin(false); }} />
			<button type="button" className="island-tool-icon" title={t("clipboardHistory.clear")} onClick={state.clear}><Trash2 size={14} /></button>
		</div> : null}
		{!sorted.length && <p className="rabi-utility-empty"><ClipboardList size={20} />{t(term ? "clipboardHistory.noMatches" : state.enabled ? "clipboardHistory.empty" : "clipboardHistory.intro")}</p>}
		<div className="rabi-utility-list">
			{sorted.map(({ key, clip, pinned }) => <article key={key} className="rabi-utility-item rabi-clipboard-entry">
				{clip.kind === "image" ? <img src={clip.preview} alt={imageLabel} /> : <p title={clip.text.slice(0, 300)}>{clip.text}</p>}
				<button type="button" className="island-tool-icon" aria-pressed={pinned} title={t(pinned ? "clipboardHistory.unpin" : "clipboardHistory.pin")}
					onClick={() => state.pin(key)}><Pin size={14} /></button>
				<button type="button" className="island-tool-icon" title={t("clipboardHistory.copy")} onClick={() => void useClip(clip, false)}><Copy size={14} /></button>
				<button type="button" className="island-tool-icon" title={t("clipboardHistory.shelf")} onClick={() => void useClip(clip, true)}><Plus size={14} /></button>
				<button type="button" className="island-tool-icon" title={t("common.remove")} onClick={() => state.remove(key)}><X size={14} /></button>
			</article>)}
		</div>
		{notice && <small className="rabi-utility-feedback" role="status">{notice}</small>}
	</section>;
}

type ShareOffer = { id: string; url: string; bytes: number };
type ShareStatus = "transferring" | "retry" | "waiting" | "done" | "expired" | "failed" | "cancelled";

export function PhoneSharePanel({ path, name, mascot, onBack, onPin }: {
	path: string;
	name: string;
	mascot?: { character: MascotCharacter; reducedMotion: boolean };
	onBack: () => void;
	onPin: (pinned: boolean) => void;
}) {
	useTranslation();
	const [offer, setOffer] = useState<ShareOffer>();
	const [status, setStatus] = useState<ShareStatus | "network" | "file" | "size" | "loading">("loading");
	const [attempt, setAttempt] = useState(0);
	const [sent, setSent] = useState(0);
	const downloadLabel = t("phoneShare.download");

	useLayoutEffect(() => {
		onPin(true);
		return () => onPin(false);
	}, [onPin]);

	useEffect(() => {
		let alive = true;
		let id: string | undefined;
		setOffer(undefined);
		setSent(0);
		setStatus("loading");
		const listener = listen<{ id: string; status: ShareStatus | "progress"; sent: number; total: number }>("rabi-share-status", ({ payload }) => {
			if (alive && payload.id === id) {
				setSent(payload.sent);
				if (payload.status === "progress") return;
				setStatus(payload.status);
				if (payload.status !== "transferring" && payload.status !== "retry" && payload.status !== "waiting") setOffer(undefined);
			}
		});
		void listener.then(async () => {
			const result = await invoke<ShareOffer>("shelf_share_start", { path, downloadLabel });
			id = result.id;
			if (!alive) {
				await invoke("shelf_share_stop", { id });
				return;
			}
			setOffer(result);
		}).catch((reason) => {
			if (alive) setStatus(reason === "network" || reason === "file" || reason === "size" ? reason : "failed");
		});
		return () => {
			alive = false;
			void listener.then((stop) => stop()).catch(() => {});
			if (id) void invoke("shelf_share_stop", { id }).catch(() => {});
		};
	}, [path, attempt, downloadLabel]);

	const transferring = status === "transferring";
	const showProgress = transferring || status === "retry" || status === "waiting";
	const percent = offer?.bytes ? Math.min(100, Math.floor(sent / offer.bytes * 100)) : 0;
	const failed = status === "failed" || status === "expired" || status === "cancelled" ||
		status === "network" || status === "file" || status === "size";
	const mascotCue: MascotCue | undefined = status === "done" ? "sent"
		: failed || status === "retry" || status === "waiting" ? "retry"
		: transferring ? "transfer" : undefined;
	const qr = useMemo(() => {
		if (!offer) return null;
		const code = qrcode(0, "M");
		code.addData(offer.url);
		code.make();
		return code.createDataURL(5, 20);
	}, [offer]);

	return <section className="rabi-shelf-tool rabi-utility-panel rabi-phone-share" onWheel={(event) => event.stopPropagation()}>
		<UtilityHeader title={t("phoneShare.title")} onBack={onBack} />
		<div className="rabi-share-card" data-ready={!!qr}>
			<div className="rabi-share-visual">
				{qr ? <img src={qr} width={144} height={144} alt={t("phoneShare.code")} />
					: status === "done" ? <Check size={30} /> : <QrCode size={30} />}
			</div>
			<div className="rabi-share-details">
				<div className="rabi-share-heading">
					<strong className="rabi-share-file" title={name}>{name}</strong>
					{mascot && <Mascot mood="calm" character={mascot.character} reducedMotion={mascot.reducedMotion}
						cue={mascotCue} cueRevision={attempt} progress={percent} restFps={24} />}
				</div>
				{qr ? <>
					<p role="status">{t(transferring ? "phoneShare.transferring" : showProgress ? "phoneShare.resumeHint" : "phoneShare.scanAndDownload")}</p>
					{showProgress ? <div className="rabi-share-meter">
						<progress className="rabi-share-progress" value={percent} max={100} aria-label={t("phoneShare.transferring")} />
						<span>{percent}%</span>
					</div> : <small><Smartphone size={13} /><span>{t("phoneShare.expiry")}</span></small>}
				</> : <>
					<p role="status">{t({
						transferring: "phoneShare.transferring", retry: "phoneShare.retry", waiting: "phoneShare.resumeHint", loading: "phoneShare.loading",
						failed: "phoneShare.failed", expired: "phoneShare.expired", cancelled: "phoneShare.expired",
						done: "phoneShare.done", network: "phoneShare.network", file: "phoneShare.file", size: "phoneShare.size"
					}[status])}</p>
					{status !== "loading" && <button type="button" className="island-tool-primary" onClick={() => setAttempt((value) => value + 1)}>
						<RotateCcw size={14} />{t(failed ? "mascot.retryShare" : "phoneShare.again")}
					</button>}
				</>}
			</div>
		</div>
	</section>;
}
