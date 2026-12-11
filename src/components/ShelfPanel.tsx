import { useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject, type WheelEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { QrCode, ScanText, Type, X } from "lucide-react";
import { t, useTranslation } from "../i18n";
import type { useIslandDownloads } from "../hooks/useIslandDownloads";
import { IslandDownloads } from "./IslandDownloads";
import { PrivacyPanel, WindowsNoticesPanel, type PrivacySnapshot, type useWindowsNotices } from "./IslandServices";
import { isShelfImage, ShelfImageTools } from "./ShelfImageTools";
import { ShelfTypeIcon } from "./ShelfTypeIcon";
import { ClipboardHistoryPanel, PhoneSharePanel, type useClipboardHistory } from "./ShelfUtilities";
import { WorkspaceShelfTools } from "./WorkspaceShelfTools";

export type ShelfView =
	| { kind: "image" | "share"; path: string; name: string }
	| { kind: "downloads" | "clipboard" | "notifications" | "privacy" }
	| null;
export type ShelfTool = "actions" | "moments" | "reminder" | null;
export type ShelfPreview = { thumb: string | null; text: string | null; folder: boolean };
export type ShelfItem = { id: string; type: "file" | "text"; name: string; path?: string; text?: string; timestamp: number };

interface ShelfPanelProps {
	view: ShelfView;
	setView: (view: ShelfView) => void;
	tools: ShelfTool;
	setTools: (tools: ShelfTool) => void;
	items: ShelfItem[];
	previews: Record<string, ShelfPreview>;
	newIds: Set<string>;
	gridRef: RefObject<HTMLDivElement | null>;
	overflowing: boolean;
	measureOverflow: () => void;
	onWheel: (event: WheelEvent<HTMLDivElement>) => void;
	onBack: () => void;
	onOpen: (item: ShelfItem) => void;
	onRemove: (id: string) => void;
	onAdd: (path: string) => void;
	onAddText: (text: string) => void;
	onDrag: (paths: string[], icon?: string) => void;
	onPin: (pinned: boolean) => void;
	onChat: (text: string) => void;
	onReminder: (text: string, dueAt: number) => string | null;
	room: boolean;
	notice: string | null;
	update: { available: boolean; version: string; icon: ReactNode };
	downloads: ReturnType<typeof useIslandDownloads>;
	clipboard: ReturnType<typeof useClipboardHistory>;
	notifications: ReturnType<typeof useWindowsNotices>;
	privacy: PrivacySnapshot;
	onDownloads: () => void;
}

function containsPoint(element: HTMLElement | null, event: PointerEvent) {
	const rect = element?.getBoundingClientRect();
	return rect && event.clientX >= rect.left && event.clientX <= rect.right &&
		event.clientY >= rect.top && event.clientY <= rect.bottom;
}

export function ShelfPanel({
	view, setView, tools, setTools, items, previews, newIds, gripFallback,
	gridRef, overflowing, measureOverflow, onWheel, onBack, onOpen, onRemove, onAdd, onAddText, onDrag,
	onPin, onChat, onReminder, room, notice, update, downloads, clipboard, notifications, privacy, onDownloads
}: ShelfPanelProps & { gripFallback: string | null }) {
	useTranslation();
	const surface = useRef<HTMLDivElement>(null);
	const qrTarget = useRef<HTMLDivElement>(null);
	const drag = useRef<{ item: ShelfItem; pointerId: number | null; x: number; y: number; moved: boolean; native: boolean } | null>(null);
	const [qrHover, setQrHover] = useState(false);
	const back = () => setView(null);
	const share = (item: ShelfItem) => {
		if (item.path) setView({ kind: "share", path: item.path, name: item.name });
	};
	const clearDrag = () => { drag.current = null; setQrHover(false); };
	const pointerDown = (event: PointerEvent<HTMLDivElement>, item: ShelfItem) => {
		if (!item.path || event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
		event.stopPropagation();
		event.currentTarget.setPointerCapture(event.pointerId);
		drag.current = { item, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false, native: false };
	};
	const pointerMove = (event: PointerEvent<HTMLDivElement>) => {
		const pending = drag.current;
		if (!pending || pending.pointerId !== event.pointerId || pending.native || !pending.item.path ||
			Math.hypot(event.clientX - pending.x, event.clientY - pending.y) < 6) return;
		pending.moved = true;
		const path = pending.item.path;
		const transfer = !previews[path]?.folder && !!containsPoint(qrTarget.current, event);
		setQrHover(transfer);
		if (!containsPoint(surface.current, event)) {
			const icon = previews[path]?.thumb ?? gripFallback;
			if (!icon) return;
			pending.native = true;
			onDrag([path], icon);
		}
	};
	const pointerUp = (event: PointerEvent<HTMLDivElement>) => {
		const pending = drag.current;
		if (!pending || pending.pointerId !== event.pointerId) return;
		pending.pointerId = null;
		setQrHover(false);
		const path = pending.item.path;
		if (pending.moved && !pending.native && path && !previews[path]?.folder &&
			containsPoint(qrTarget.current, event)) {
			share(pending.item);
		}
	};
	const openItem = (event: MouseEvent, item: ShelfItem) => {
		event.stopPropagation();
		const pending = drag.current;
		clearDrag();
		if (!pending || pending.item.id !== item.id || !pending.moved) onOpen(item);
	};

	return <motion.div ref={surface} className={"shelf-content " + (tools === "moments" || tools === "reminder" ? "shelf-show-moments" : "")}
		onClick={(event) => event.stopPropagation()} onWheel={onWheel}
		onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={clearDrag}
		initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, filter: "blur(4px)", transition: { duration: .1 } }}
		transition={{ type: "spring", stiffness: 400, damping: 30 }}>
		{notice && <div className="shelf-notice">{notice}</div>}
		{view?.kind === "image" ? <ShelfImageTools key={view.path} path={view.path} name={view.name} onBack={back}
			onAdd={onAdd} onSend={onChat} onPinChange={onPin} />
		: view?.kind === "share" ? <PhoneSharePanel key={view.path} path={view.path} name={view.name} onBack={back} onPin={onPin} />
		: view?.kind === "clipboard" ? <ClipboardHistoryPanel state={clipboard} onBack={back} addFile={onAdd} addText={onAddText} onPin={onPin} />
		: view?.kind === "notifications" ? <WindowsNoticesPanel state={notifications} onBack={back} />
		: view?.kind === "privacy" ? <PrivacyPanel snapshot={privacy} onBack={back} />
		: view?.kind === "downloads" ? <IslandDownloads state={downloads} onBack={back}
			onAdd={(path) => { onAdd(path); back(); }} onPinChange={onPin} />
		: <>
			{update.available && !tools && <button type="button" className="rabi-workspace-update"
				onClick={() => void invoke("open_update_settings").catch(console.error)}>
				{update.icon}
				<span>{update.version ? t("settings.about.available", { version: update.version }) : t("notch.status.updateAvailable")}</span>
				<span>{t("workspace.viewUpdate")}</span>
			</button>}
			<WorkspaceShelfTools items={items} onBack={onBack} dragFiles={onDrag} addFile={onAdd} addText={onAddText}
				askChat={onChat} onDownloads={onDownloads} downloadCount={downloads.unread}
				onClipboard={() => setView({ kind: "clipboard" })} onNotifications={() => setView({ kind: "notifications" })}
				notificationCount={notifications.items.length}
				scheduleReminder={onReminder} expanded={tools} setExpanded={setTools} room={room} onPinChange={onPin} />
			{!items.length ? <div className="shelf-empty"><span>{t("ui.app.dropFilesOrSelectedTextHere")}</span></div>
			: <div className={"shelf-items-grid" + (overflowing ? " overflowing" : "")} ref={gridRef}>
				<AnimatePresence mode="popLayout" onExitComplete={measureOverflow}>
					{items.map((item) => {
						const preview = item.path ? previews[item.path] : undefined;
						const thumb = preview?.thumb;
						return <motion.div key={item.id} layout
							initial={newIds.has(item.id) ? { opacity: 0, scale: .82 } : false}
							animate={{ opacity: 1, scale: 1 }}
							exit={{ opacity: 0, scale: .82, transition: { duration: .16, ease: "easeOut" } }}
							transition={{ type: "spring", stiffness: 520, damping: 38, mass: .7 }}
							className={"shelf-tile" + (item.type === "text" || (!thumb && preview?.text) ? " is-text" : "")}
							title={item.type === "text" ? item.text?.slice(0, 1000) : item.path}
							onPointerDown={(event) => pointerDown(event, item)}

							onClick={(event) => openItem(event, item)}>
							<div className="shelf-tile-preview">
								{item.type === "text" || (!thumb && preview?.text) ? <div className="shelf-tile-text">
									{item.type === "text" ? <Type size={11} strokeWidth={2} className="shelf-tile-text-icon" /> :
										<ShelfTypeIcon name={item.name} folder={false} size={11} className="shelf-tile-text-icon" />}
									<span className="shelf-tile-text-body">{item.type === "text" ? item.text : preview?.text}</span>
								</div> : <>
									<div className="shelf-tile-placeholder">{preview && !thumb ? <ShelfTypeIcon name={item.name} folder={preview.folder} /> : null}</div>
									{thumb && <img src={thumb} alt="" draggable={false} />}
								</>}
							</div>
							<span className="shelf-tile-name">{item.type === "text" ? t("ui.app.textValue1Chars", { value1: item.text?.length ?? 0 }) : item.name}</span>
							{item.path && !preview?.folder && <>
								{isShelfImage(item.path) && <button type="button" className="shelf-tile-image-tools"
									title={t("imageTools.open")} aria-label={t("imageTools.open")}
									onClick={(event) => { event.stopPropagation(); if (item.path) setView({ kind: "image", path: item.path, name: item.name }); }}>
									<ScanText size={13} />
								</button>}
								<button type="button" className="shelf-tile-image-tools shelf-tile-qr" title={t("phoneShare.title")} aria-label={t("phoneShare.title")}
									onClick={(event) => { event.stopPropagation(); share(item); }}><QrCode size={13} /></button>
							</>}
							<button type="button" className="shelf-tile-remove" title={t("ui.app.removeFromShelf")}
								onClick={(event) => { event.stopPropagation(); onRemove(item.id); }}><X size={11} strokeWidth={2.5} /></button>
						</motion.div>;
					})}
				</AnimatePresence>
			</div>}
			{!tools && items.some((item) => item.path && !previews[item.path]?.folder) &&
				<div className="rabi-shelf-qr-target" ref={qrTarget} data-hover={qrHover}><QrCode size={14} />{t("phoneShare.drop")}</div>}
		</>}
	</motion.div>;
}
