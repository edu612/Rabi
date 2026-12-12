import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { ArrowLeft, Download, ExternalLink, FolderOpen, GripVertical, Inbox, Plus } from "lucide-react";
import { t, tCount, useTranslation } from "../i18n";
import type { IslandDownload, useIslandDownloads } from "../hooks/useIslandDownloads";
import { ShelfTypeIcon } from "./ShelfTypeIcon";

export function formatDownloadSize(bytes: number, locale: string) {
	const [unit, divisor] = bytes >= 1_000_000_000 ? ["gigabyte", 1_000_000_000]
		: bytes >= 1_000_000 ? ["megabyte", 1_000_000]
		: bytes >= 1_000 ? ["kilobyte", 1_000] : ["byte", 1];
	return new Intl.NumberFormat(locale, { style: "unit", unit, maximumFractionDigits: 1 }).format(bytes / divisor);
}

export function DownloadNotice({ item, unread, leading, onAdd, onHandled }: {
	item: IslandDownload;
	unread: number;
	leading?: ReactNode;
	onAdd: (path: string) => boolean;
	onHandled: (path: string) => void;
}) {
	useTranslation();
	const [error, setError] = useState<"open" | "full" | null>(null);
	const [opening, setOpening] = useState(false);

	return <>
		<div className="mascot-download-message" role="status">
			{leading ?? <Download size={16} aria-hidden="true" />}
			<span>
				<small>{unread > 1 ? tCount("islandDownloads.readyCount", unread) : t("islandDownloads.ready")}</small>
				<strong title={item.name}>{item.name}</strong>
			</span>
		</div>
		<div className="mascot-download-actions">
			<button type="button" disabled={opening} className="island-tool-quiet" onClick={() => {
				setOpening(true);
				setError(null);
				void invoke("shelf_open", { path: item.path }).then(() => onHandled(item.path))
					.catch(() => setError("open")).finally(() => setOpening(false));
			}}><ExternalLink size={13} />{t("islandDownloads.open")}</button>
			<button type="button" className="island-tool-primary" onClick={() => {
				if (onAdd(item.path)) onHandled(item.path);
				else setError("full");
			}}><Inbox size={13} />{t("mascot.keepOnShelf")}</button>
		</div>
		{error && <small role="alert">{t(error === "full" ? "mascot.fullShelf" : "islandDownloads.actionError")}</small>}
	</>;
}

export function IslandDownloads({ state, onBack, onAdd, onPinChange }: {
	state: ReturnType<typeof useIslandDownloads>;
	onBack: () => void;
	onAdd: (path: string) => void;
	onPinChange: (pinned: boolean) => void;
}) {
	const { locale } = useTranslation();
	const [notice, setNotice] = useState("");
	const [saving, setSaving] = useState(false);
	const [overShelf, setOverShelf] = useState(false);
	const target = useRef<HTMLDivElement>(null);
	const dragged = useRef<string | null>(null);

	useEffect(() => () => {
		if (dragged.current) onPinChange(false);
	}, [onPinChange]);

	const action = (operation: () => Promise<unknown>) => {
		setNotice("");
		void operation().catch(() => setNotice(t("islandDownloads.actionError")));
	};

	function isOverShelf(event: PointerEvent<HTMLElement>) {
		const box = target.current?.getBoundingClientRect();
		return !!box && event.clientX >= box.left && event.clientX <= box.right &&
			event.clientY >= box.top && event.clientY <= box.bottom;
	}

	function finishDrag(event: PointerEvent<HTMLElement>, dropped: boolean) {
		const path = dragged.current;
		if (!path) return;
		dragged.current = null;
		setOverShelf(false);
		onPinChange(false);
		if (dropped && isOverShelf(event)) onAdd(path);
	}

	return <section className="rabi-shelf-tool rabi-island-downloads" onWheel={(event) => event.stopPropagation()}
		onPointerMove={(event) => { if (dragged.current) setOverShelf(isOverShelf(event)); }}
		onPointerUp={(event) => finishDrag(event, true)}
		onPointerCancel={(event) => finishDrag(event, false)}
		onLostPointerCapture={(event) => finishDrag(event, false)}>
		<header className="rabi-workspace-header">
			<button className="rabi-workspace-back" type="button" onClick={onBack} aria-label={t("workspace.back")}><ArrowLeft size={15} /></button>
			<strong>{t("islandDownloads.title")}</strong>
			<button type="button" className="island-tool-quiet rabi-download-toggle" aria-pressed={state.enabled} disabled={saving}
				onClick={() => {
					setSaving(true);
					setNotice("");
					void state.toggle().catch(() => setNotice(t("islandDownloads.actionError"))).finally(() => setSaving(false));
				}}>
				{t(state.enabled ? "islandDownloads.on" : "islandDownloads.off")}
			</button>
		</header>
		{(!state.enabled || !state.items.length || state.available === false) &&
			<p className="rabi-download-empty"><Download size={20} />
				{t(!state.enabled ? "islandDownloads.paused" : state.available === false ? "islandDownloads.unavailable" : "islandDownloads.empty")}
			</p>}
		{state.enabled && <div className="rabi-download-items">
			{state.items.map((item) => <article key={item.path} className="rabi-download-item">
				<span className="rabi-download-grip" title={t("islandDownloads.drag")}
					onPointerDown={(event) => {
						if (event.button !== 0) return;
						event.preventDefault();
						event.currentTarget.setPointerCapture(event.pointerId);
						dragged.current = item.path;
						onPinChange(true);
					}}><GripVertical size={14} aria-hidden="true" /></span>
				<ShelfTypeIcon name={item.name} folder={false} size={17} />
				<span className="rabi-download-name"><strong title={item.name}>{item.name}</strong><small>{formatDownloadSize(item.bytes, locale)}</small></span>
				<button type="button" className="island-tool-icon" title={t("islandDownloads.open")} aria-label={t("islandDownloads.open")}
					onClick={() => action(() => invoke("shelf_open", { path: item.path }))}><ExternalLink size={14} /></button>
				<button type="button" className="island-tool-icon" title={t("islandDownloads.reveal")} aria-label={t("islandDownloads.reveal")}
					onClick={() => action(() => revealItemInDir(item.path))}><FolderOpen size={14} /></button>
				<button type="button" className="island-tool-icon" title={t("islandDownloads.add")} aria-label={t("islandDownloads.add")}
					onClick={() => onAdd(item.path)}><Plus size={15} /></button>
			</article>)}
		</div>}
		{state.enabled && state.items.length > 0 && <div className="rabi-download-drop" ref={target} data-active={overShelf}>
			<Inbox size={15} aria-hidden="true" />{t("islandDownloads.drop")}
		</div>}
		{notice && <small role="status">{notice}</small>}
	</section>;
}
