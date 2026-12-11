import { invoke } from "@tauri-apps/api/core";
import { readText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Archive, ArrowLeft, Bell, Bookmark, CalendarPlus, Check, ChevronDown, Clipboard, ClipboardList, Download, FileText, Grip, ImagePlus, Link2, MapPin, MessageCircle, PanelsTopLeft, Play, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { t, useTranslation } from "../i18n";
import { parseReminder } from "../reminders";
import { WorkspaceReminderPicker } from "./WorkspaceReminderPicker";
import "./WorkspaceShelfTools.css";

interface ShelfEntry { path?: string; text?: string }
interface WorkWindow { title: string; path: string; window_id?: string; pid?: number }
interface Moment {
	id: string; when: number; name?: string; parked?: boolean;
	windows: WorkWindow[]; files: string[]; links: string[];
}
const key = "rabi-work-moments";
const momentLimit = 8;

function webLink(text: string) {
	try {
		const url = new URL(text.trim());
		if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) return url.href;
	} catch {
		// The shelf also carries plain text.
	}
	return null;
}

function isStringList(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function restoreMoments(): Moment[] {
	try {
		const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
		return Array.isArray(raw) ? raw.filter((item): item is Moment =>
			item && typeof item.id === "string" && Number.isFinite(new Date(item.when).getTime()) &&
			(item.name === undefined || typeof item.name === "string") &&
			isStringList(item.files) && isStringList(item.links) && Array.isArray(item.windows) &&
			item.windows.every((entry: WorkWindow) => entry && typeof entry.title === "string" && typeof entry.path === "string")
		).slice(0, momentLimit) : [];
	} catch {
		return [];
	}
}

function initialDue(text: string) {
	const now = new Date();
	const parsed = parseReminder(text, now);
	const date = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
	const local = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
	const fallback = new Date(now.getTime() + 60 * 60_000);
	const time = parsed ? new Date(parsed.dueAt)
		: date ? new Date(+date[1], +date[2] - 1, +date[3], 9)
		: local ? new Date(+local[3], +local[2] - 1, +local[1], 9) : fallback;
	const due = time > now ? time : fallback;
	return new Date(due.getTime() - due.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function WorkspaceShelfTools({
	items, dragFiles, addFile, addText, askChat, scheduleReminder, expanded, setExpanded, room, onPinChange, onBack,
	onDownloads, downloadCount, onClipboard, onNotifications, notificationCount
}: {
	items: ShelfEntry[];
	dragFiles: (paths: string[]) => void;
	addFile: (path: string) => void;
	addText: (text: string) => void;
	askChat: (text: string) => void;
	scheduleReminder: (text: string, dueAt: number) => string | null;
	expanded: "actions" | "moments" | "reminder" | null;
	setExpanded: (panel: "actions" | "moments" | "reminder" | null) => void;
	room: boolean;
	onPinChange: (pinned: boolean) => void;
	onBack: () => void;
	onDownloads: () => void;
	downloadCount: number;
	onClipboard: () => void;
	onNotifications: () => void;
	notificationCount: number;
}) {
	const { locale } = useTranslation();
	const reduced = useReducedMotion();
	const [moments, setMoments] = useState(restoreMoments);
	const [windows, setWindows] = useState<WorkWindow[]>([]);
	const [selected, setSelected] = useState<number[]>([]);
	const [momentName, setMomentName] = useState("");
	const [editingMoment, setEditingMoment] = useState(false);
	const [windowsLoading, setWindowsLoading] = useState(false);
	const [busy, setBusy] = useState(false);
	const [notice, setNotice] = useState("");
	const notes = items.flatMap((item) => item.text ? [item.text] : []);
	const files = items.flatMap((item) => item.path ? [item.path] : []);
	const links = [...new Set(notes.map(webLink).filter((link): link is string => !!link))];
	const [noteIndex, setNoteIndex] = useState(0);
	const text = notes[noteIndex] ?? notes[0] ?? "";
	const notePicker = useRef<HTMLDetailsElement>(null);
	const dragOrigin = useRef<{ x: number; y: number } | null>(null);
	const ownsPin = useRef(false);
	const startEditing = () => {
		ownsPin.current = true;
		onPinChange(true);
		void getCurrentWebviewWindow().setFocus().catch(() => {});
	};
	const stopEditing = () => {
		if (!ownsPin.current) return;
		ownsPin.current = false;
		onPinChange(false);
	};

	useEffect(() => () => {
		if (ownsPin.current) onPinChange(false);
	}, [onPinChange]);

	useEffect(() => {
		if (expanded !== "moments") return;
		setEditingMoment(restoreMoments().length === 0);
		setMomentName("");
		setSelected([]);
		setWindows([]);
		setWindowsLoading(true);
		let alive = true;
		void invoke<WorkWindow[]>("workspace_windows").then(
			(items) => { if (alive) { setWindows(items); setSelected([]); } },
			() => { if (alive) setNotice(t("workspace.windowsFailed")); }
		).finally(() => { if (alive) setWindowsLoading(false); });
		return () => { alive = false; };
	}, [expanded]);

	function store(next: Moment[]) {
		try {
			localStorage.setItem(key, JSON.stringify(next));
			setMoments(next);
			return true;
		} catch {
			setNotice(t("workspace.saveFailed"));
			return false;
		}
	}

	async function capture() {
		setBusy(true);
		setNotice("");
		try {
			addFile(await invoke<string>("shelf_capture_image"));
			setExpanded(null);
		} catch {
			setNotice(t("workspace.captureFailed"));
		} finally {
			setBusy(false);
		}
	}

	async function paste() {
		setNotice("");
		try {
			const value = (await readText().catch(() => "")).trim();
			if (value) {
				addText(value.slice(0, 16000));
				setNoteIndex(0);
				setExpanded("actions");
			} else {
				setBusy(true);
				addFile(await invoke<string>("shelf_capture_image"));
				setExpanded(null);
			}
		} catch {
			setNotice(t("workspace.pasteFailed"));
		} finally {
			setBusy(false);
		}
	}

	async function reopen(moment: Moment) {
		setBusy(true);
		setNotice("");
		try {
			const results = [];
			for (const item of moment.windows) results.push(await invoke("workspace_reopen", { item }).then(() => true, () => false));
			for (const path of moment.files) results.push(await invoke("shelf_open", { path }).then(() => true, () => false));
			for (const link of moment.links.map(webLink)) {
				if (link) results.push(await openUrl(link).then(() => true, () => false));
			}
			if (results.includes(false)) setNotice(t("workspace.partial"));
			else if (moment.parked) store(moments.map((entry) => entry.id === moment.id ? { ...entry, parked: false } : entry));
		} finally {
			setBusy(false);
		}
	}

	async function saveMoment(parked: boolean) {
		const targets = selected.map((i) => windows[i]).filter(Boolean);
		if (moments.length >= momentLimit || (parked ? !targets.length : !targets.length && !files.length && !links.length)) return;
		const record: Moment = {
			id: crypto.randomUUID(), when: Date.now(), name: momentName.trim(),
			parked, windows: targets, files, links
		};
		if (!store([record, ...moments])) return;
		setEditingMoment(false);
		if (!parked) return;
		setBusy(true);
		try {
			if (await invoke<number>("workspace_park", { items: targets }) !== targets.length)
				setNotice(t("workspace.parkPartial"));
		} catch {
			setNotice(t("workspace.parkPartial"));
		} finally {
			setBusy(false);
		}
	}

	const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });

	return (
		<div className="rabi-workspace-tools">
			<header className="rabi-workspace-header">
				<button type="button" className="rabi-workspace-back" onClick={onBack} aria-label={t("workspace.back")}>
					<ArrowLeft size={15} />
				</button>
				<strong>{t("workspace.shortTitle")}</strong>
				{items.length > 0 && <span>{items.length}</span>}
				<button type="button" className="rabi-workspace-downloads" title={t("islandDownloads.title")}
					aria-label={t("islandDownloads.title")} onClick={onDownloads}>
					<Download size={15} />{downloadCount > 0 && <i aria-hidden="true" />}
				</button>
			</header>
			{expanded !== "reminder" && <div className="rabi-workspace-bar rabi-workspace-mainbar">
				<button type="button" className="rabi-drag-all" disabled={files.length < 2}
					onPointerDown={(event) => {
						if (event.button !== 0) return;
						event.currentTarget.setPointerCapture(event.pointerId);
						dragOrigin.current = { x: event.clientX, y: event.clientY };
					}}
					onPointerUp={() => { dragOrigin.current = null; }}
					onPointerCancel={() => { dragOrigin.current = null; }}
					onPointerMove={(event) => {
						const origin = dragOrigin.current;
						if (!origin || Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < 6) return;
						dragOrigin.current = null;
						dragFiles(files);
					}}
					title={t("workspace.dragAllHelp")} aria-label={t("workspace.dragAll")}><Grip size={14} /></button>
				<button type="button" disabled={!room || busy} onClick={() => void capture()}
					title={t("workspace.capture")} aria-label={t("workspace.capture")}><ImagePlus size={14} /></button>
				<button type="button" disabled={!room || busy} onClick={() => void paste()}
					title={t("imageTools.paste")} aria-label={t("imageTools.paste")}><Clipboard size={14} /></button>
				<button type="button" onClick={onClipboard}
					title={t("clipboardHistory.title")} aria-label={t("clipboardHistory.title")}><ClipboardList size={14} /></button>
				<button type="button" onClick={onNotifications}
					title={t("islandNotifications.title")} aria-label={t("islandNotifications.title")}>
					<Bell size={14} />{notificationCount > 0 && <span className="rabi-workspace-notification-count">{notificationCount}</span>}
				</button>
				<button type="button" className="rabi-workspace-tab" aria-pressed={expanded === "actions"}
					aria-label={t("workspace.actions")} title={t("workspace.actions")}
					onClick={() => { setNotice(""); setExpanded(expanded === "actions" ? null : "actions"); }}>
					<CalendarPlus size={14} /><span>{t("workspace.textToolsShort")}</span>
				</button>
				<button type="button" className="rabi-workspace-tab" aria-pressed={expanded === "moments"}
					aria-label={t("workspace.moments")} title={t("workspace.moments")}
					onClick={() => { setNotice(""); setExpanded(expanded === "moments" ? null : "moments"); }}>
					<Bookmark size={14} /><span>{t("workspace.moments")}</span>
				</button>
			</div>}
			{notice && <small className="rabi-workspace-notice" role="status">{notice}</small>}
			<AnimatePresence mode="wait">
				{expanded && (
					<motion.div key={expanded} className={`rabi-workspace-pane ${expanded === "moments" ? "rabi-moments" : expanded === "reminder" ? "rabi-reminder-pane" : ""}`}
						initial={reduced ? false : { opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}
						exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : 0.16 }}
						onWheel={(event) => event.stopPropagation()}>
						{expanded === "reminder" ? (
							<WorkspaceReminderPicker initial={initialDue(text)} onFocus={startEditing} onBlur={stopEditing}
								onCancel={() => { stopEditing(); setExpanded("actions"); }}
								onSave={(due) => {
									if (scheduleReminder(text, due)) setNotice(t("workspace.reminderFailed"));
									else { stopEditing(); setExpanded("actions"); setNotice(t("workspace.reminderSaved")); }
								}} />
						) : expanded === "actions" ? (
							text ? <>
								{notes.length === 1 ? <span className="rabi-workspace-note-single"><FileText size={13} /><span>{text}</span></span>
									: <details className="rabi-workspace-note-picker" ref={notePicker}>
										<summary><FileText size={13} /><span>{text.replace(/\s+/g, " ")}</span><ChevronDown size={13} /></summary>
										<div>{notes.map((note, index) => <button type="button" key={index} aria-pressed={notes[noteIndex] ? noteIndex === index : index === 0}
											onClick={() => { setNoteIndex(index); if (notePicker.current) notePicker.current.open = false; }}>
											{note.replace(/\s+/g, " ").slice(0, 72)}
										</button>)}</div>
									</details>}
								<div className="rabi-workspace-bar">
									<button type="button" onClick={() => askChat(text)}><MessageCircle size={14} />{t("workspace.ask")}</button>
									<button type="button" onClick={() => {
										const url = new URL("https://www.google.com/maps/search/");
										url.searchParams.set("api", "1");
										url.searchParams.set("query", text.slice(0, 240));
										void openUrl(url.href).catch(() => setNotice(t("workspace.partial")));
									}}><MapPin size={14} />{t("workspace.map")}</button>
									<button type="button" onClick={() => setExpanded("reminder")}><CalendarPlus size={14} />{t("workspace.remind")}</button>
								</div>
							</> : <small>{t("workspace.actionsHint")}</small>
						) : editingMoment ? (
							<motion.div className="rabi-moment-screen" key="capture" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
								<header className="rabi-moment-top">
									<span><strong>{t("workspace.chooseWindows")}</strong><small>{t("workspace.chooseWindowsHint")}</small></span>
									{moments.length > 0 && <button type="button" onClick={() => { stopEditing(); setEditingMoment(false); }}
										aria-label={t("workspace.moments")}><ArrowLeft size={15} /></button>}
								</header>
								<input className="rabi-moment-name" type="text" maxLength={56} value={momentName}
									placeholder={t("workspace.name")} aria-label={t("workspace.name")}
									onPointerDown={startEditing} onBlur={stopEditing} onChange={(event) => setMomentName(event.target.value)} />
								<div className="rabi-workspace-windows" aria-label={t("workspace.chooseWindows")}>
									{windowsLoading && <small role="status">{t("workspace.loadingWindows")}</small>}
									{!windowsLoading && windows.length === 0 && <small>{t("workspace.noWindows")}</small>}
									{windows.map((item, i) => (
										<label key={item.window_id || i} className="rabi-moment-window" title={item.title}>
											<input type="checkbox" checked={selected.includes(i)} onChange={(event) => {
												const checked = event.target.checked;
												setSelected((old) => checked ? [...old, i] : old.filter((id) => id !== i));
											}} />
											<span className="rabi-moment-app-icon"><PanelsTopLeft size={15} /></span>
											<span className="rabi-moment-window-name"><strong>{item.title}</strong>
												<small>{item.path.split(/[\\/]/).pop()?.replace(/\.exe$/i, "")}</small>
											</span>
											<span className="rabi-moment-check"><Check size={12} /></span>
										</label>
									))}
								</div>
								<footer className="rabi-moment-footer">
									<span className="rabi-moment-counts">
										<span title={t("workspace.chooseWindows")}><PanelsTopLeft size={13} />{selected.length}</span>
										<span title={t("workspace.files")}><FileText size={13} />{files.length}</span>
										<span title={t("workspace.links")}><Link2 size={13} />{links.length}</span>
									</span>
									<button type="button" disabled={busy || moments.length >= momentLimit || !selected.length}
										title={t("workspace.parkHint")} onClick={() => void saveMoment(true)}>
										<Archive size={13} />{t("workspace.park")}
									</button>
									<button className="rabi-moment-primary" type="button"
										disabled={busy || moments.length >= momentLimit || (!files.length && !links.length && !selected.length)}
										onClick={() => void saveMoment(false)}>{t("workspace.save")}</button>
								</footer>
							</motion.div>
						) : (
							<motion.div className="rabi-moment-screen" key="saved" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
								<header className="rabi-moment-top">
									<strong>{t("workspace.moments")}</strong>
									<button type="button" disabled={busy || moments.length >= momentLimit}
										onClick={() => { setMomentName(""); setSelected([]); setEditingMoment(true); }}>
										<Plus size={14} />{t("workspace.newMoment")}
									</button>
								</header>
								<div className="rabi-moment-list">
									{moments.length === 0 && <small>{t("workspace.noMoments")}</small>}
									{moments.map((moment) => (
										<div key={moment.id} className={`rabi-moment-row ${moment.parked ? "parked" : ""}`}>
											<span className="rabi-moment-app-icon">{moment.parked ? <Archive size={15} /> : <Bookmark size={15} />}</span>
											<span className="rabi-moment-window-name"><strong>{moment.name?.trim() || dateFormat.format(moment.when)}</strong>
												<small>{moment.parked ? t("workspace.parkedMoment") : dateFormat.format(moment.when)}</small>
											</span>
											<button type="button" disabled={busy} onClick={() => void reopen(moment)}>
												<Play size={13} />{t("workspace.resume")}
											</button>
											<button type="button" disabled={busy} onClick={() => store(moments.filter(({ id }) => id !== moment.id))}
												title={t("workspace.remove")} aria-label={t("workspace.remove")}><X size={13} /></button>
										</div>
									))}
								</div>
							</motion.div>
						)}
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
}
