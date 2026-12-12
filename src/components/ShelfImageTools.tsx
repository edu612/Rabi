import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { ArrowLeft, Check, Clipboard, Crop as CropIcon, MessageCircle, ScanText, Save, Minus, Plus } from "lucide-react";
import { t, useTranslation } from "../i18n";
import { CropStage, initialCrop, selectedWords, TextStage, type Crop, type ImageAsset, type WordRange } from "./ShelfImageCanvas";
import type { ImageWord } from "../shelfImageOcr";
import "./ShelfImageDesign.css";

export const isShelfImage = (path: string) => /\.(png|jpe?g|webp|bmp|gif|tiff?|ico)$/i.test(path);

type Format = "png" | "jpg";

export function ShelfImageTools({ path, name, onBack, onAdd, onReplace, onSend, onPinChange }: {
	path: string;
	name: string;
	onBack: () => void;
	onAdd: (path: string) => void;
	onReplace: (path: string) => void;
	onSend: (text: string) => void;
	onPinChange: (pinned: boolean) => void;
}) {
	useTranslation();
	const [asset, setAsset] = useState<ImageAsset | null>(null);
	const [tab, setTab] = useState<"edit" | "text">("edit");
	const [format, setFormat] = useState<Format>("png");
	const [scale, setScale] = useState(100);
	const [zoom, setZoom] = useState(100);
	const [confirmReplace, setConfirmReplace] = useState(false);
	const replaceable = /\.(png|jpe?g)$/i.test(path);
	const [crop, setCrop] = useState<Crop | null>(null);
	const [cropping, setCropping] = useState(false);
	const [selection, setSelection] = useState<WordRange | null>(null);
	const [transcriptOpen, setTranscriptOpen] = useState(false);
	const [reading, setReading] = useState(false);
	const [progress, setProgress] = useState(0);
	const [readingError, setReadingError] = useState(false);
	const [result, setResult] = useState<{ key: string; text: string; image: ImageAsset; words: ImageWord[] } | null>(null);
	const [retry, setRetry] = useState(0);
	const [saving, setSaving] = useState(false);
	const [notice, setNotice] = useState("");
	const [error, setError] = useState(false);
	const editor = useRef<HTMLTextAreaElement>(null);
	const lifetime = useRef<AbortController | null>(null);
	const cropKey = crop ? `${crop.x}:${crop.y}:${crop.width}:${crop.height}` : "full";
	const text = result?.key === cropKey ? result.text : "";

	useEffect(() => {
		const controller = new AbortController();
		lifetime.current = controller;
		void invoke<ImageAsset>("shelf_image_preview", { path, recognition: false }).then(
			(image) => { if (!controller.signal.aborted) setAsset(image); },
			() => {
				if (!controller.signal.aborted) {
					setNotice(t("imageTools.imageError"));
					setError(true);
				}
			}
		);
		return () => {
			controller.abort();
			onPinChange(false);
		};
	}, [path, onPinChange]);

	useEffect(() => {
		if (tab !== "text" || !asset || result?.key === cropKey) return;
		const controller = new AbortController();
		const { signal } = controller;
		setReading(true);
		setSelection(null);
		setTranscriptOpen(false);
		setReadingError(false);
		setProgress(0);
		void (async () => {
			try {
				const [image, { recognizeImageText }] = await Promise.all([
					invoke<ImageAsset>("shelf_image_preview", { path, recognition: true, crop }),
					import("../shelfImageOcr")
				]);
				const extracted = await recognizeImageText(image.preview, signal, (next) => {
					if (!signal.aborted) setProgress((value) => Math.max(value, next));
				});
				if (!signal.aborted) {
					setResult({ key: cropKey, image, ...extracted });
				}
			} catch (error) {
				if (!signal.aborted) {
					console.error("Shelf image text recognition failed", error);
					setReadingError(true);
				}
			} finally {
				if (!signal.aborted) setReading(false);
			}
		})();
		return () => controller.abort();
	}, [asset, crop, cropKey, path, result?.key, retry, tab]);

	const chosenText = () => {
		const field = editor.current;
		if (field && field.selectionStart !== field.selectionEnd) {
			return text.slice(field.selectionStart, field.selectionEnd).trim();
		}
		return !transcriptOpen && selection && result ? selectedWords(result.words, selection).trim() : text.trim();
	};

	async function copyText() {
		const chosen = chosenText();
		if (!chosen) return;
		try {
			await writeText(chosen);
			setNotice(t("imageTools.copied"));
		} catch {
			setNotice(t("imageTools.copyError"));
		}
	}

	async function saveImage(replace: boolean) {
		if (saving || !asset) return;
		const signal = lifetime.current?.signal;
		setSaving(true);
		setNotice("");
		onPinChange(true);
		try {
			const stem = name.replace(/\.[^.]+$/, "").slice(0, 120);
			const destination = replace ? path : await save({
				title: t("imageTools.saveCopy"), defaultPath: `${stem}-Rabi.${format}`,
				filters: [{ name: format.toUpperCase(), extensions: format === "jpg" ? ["jpg", "jpeg"] : ["png"] }]
			});
			if (!destination || signal?.aborted) return;
			await invoke("shelf_export_image", { path, destination, crop, scale, replace });
			if (!signal?.aborted) {
				if (replace) {
					onReplace(path);
					setConfirmReplace(false);
					const refreshed = await invoke<ImageAsset>("shelf_image_preview", { path, recognition: false });
					if (signal?.aborted) return;
					setAsset(refreshed);
					setCrop(null);
					setCropping(false);
					setScale(100);
					setResult(null);
					setNotice(t("imageTools.replaced"));
				} else {
					onAdd(destination);
					setNotice(t("imageTools.saved"));
				}
			}
		} catch (error) {
			if (!signal?.aborted) setNotice(t(error === "exists" ? "imageTools.exists" : "imageTools.saveError"));
		} finally {
			if (!signal?.aborted) {
				setSaving(false);
				onPinChange(false);
			}
		}
	}

	const width = crop?.width ?? asset?.width ?? 0;
	const height = crop?.height ?? asset?.height ?? 0;
	const percent = (dimension: number) => Math.max(1, Math.floor(dimension * scale / 100));
	const zoomControls = <div className="rabi-ocr-zoom" aria-label={t("imageTools.zoom")}>
		<button type="button" className="island-tool-icon" aria-label={t("imageTools.zoomOut")} disabled={zoom === 100} onClick={() => setZoom((value) => value - 25)}><Minus size={14} /></button>
		<button type="button" className="island-tool-quiet" aria-label={t("imageTools.zoomReset")} onClick={() => setZoom(100)}>{zoom}%</button>
		<button type="button" className="island-tool-icon" aria-label={t("imageTools.zoomIn")} disabled={zoom === 400} onClick={() => setZoom((value) => value + 25)}><Plus size={14} /></button>
	</div>;
	return <section className="rabi-shelf-tool rabi-image-tools" data-tab={tab} onWheel={(event) => event.stopPropagation()}>
		<header className="rabi-workspace-header">
			<button className="rabi-workspace-back" type="button" onClick={onBack} aria-label={t("workspace.back")}>
				<ArrowLeft size={15} />
			</button>
			<strong title={name}>{name}</strong>
		</header>
		<div className="rabi-island-segments">
			<button type="button" aria-pressed={tab === "edit"} onClick={() => { setNotice(""); setTab("edit"); }}>{t("imageTools.edit")}</button>
			<button type="button" aria-pressed={tab === "text"} onClick={() => { setNotice(""); setConfirmReplace(false); setCropping(false); setTab("text"); }}>{t("imageTools.text")}</button>
		</div>
		{!asset && !error && <small role="status">{t("imageTools.loading")}</small>}
		{asset && tab === "edit" && <div className="rabi-image-edit" data-cropping={cropping}>
			<CropStage asset={asset} crop={crop} editing={cropping} scale={scale} zoom={zoom} setZoom={setZoom} onChange={setCrop} onPin={onPinChange} />
			<div className="rabi-image-meta">
				<button type="button" className="island-tool-quiet" aria-pressed={cropping} disabled={saving}
					onClick={() => {
						if (!cropping && !crop) setCrop(initialCrop(asset));
						setCropping(!cropping);
					}}>{cropping ? <Check size={13} /> : <CropIcon size={13} />}{t(cropping ? "imageTools.applyCrop" : "imageTools.crop")}</button>
				{crop && <button type="button" className="island-tool-quiet" onClick={() => { setCrop(null); setCropping(false); }}>{t("imageTools.resetCrop")}</button>}
				{zoomControls}
				<small>{percent(width)} × {percent(height)} px</small>
			</div>
			{cropping && <small className="rabi-crop-help">{t("imageTools.adjustCrop")}</small>}
			<div className="rabi-image-options">
				<label>
					<span>{t("imageTools.scale")} · {scale}%</span>
					<input type="range" min={10} max={100} step={5} value={scale}
						onChange={(event) => setScale(+event.target.value)} />
				</label>
				<div className="rabi-island-segments" aria-label={t("imageTools.format")}>
					{(["png", "jpg"] as const).map((value) => <button key={value} type="button" aria-pressed={format === value}
						onClick={() => setFormat(value)}>{value.toUpperCase()}</button>)}
				</div>
			</div>
		</div>}
		{asset && tab === "edit" && <div className="rabi-shelf-tool-actions rabi-image-save-row">
			{(notice || confirmReplace) && <small className="rabi-shelf-tool-notice" role="status">{notice || t("imageTools.replaceConfirm")}</small>}
			<div className="rabi-image-save-buttons">
				{replaceable && <button type="button" className="island-tool-quiet" disabled={saving} onClick={() => {
					if (confirmReplace) void saveImage(true);
					else { setNotice(""); setConfirmReplace(true); }
				}}>{t(confirmReplace ? "imageTools.confirmReplace" : "imageTools.replaceOriginal")}</button>}
				{confirmReplace ? <button type="button" className="island-tool-quiet" disabled={saving}
					onClick={() => setConfirmReplace(false)}>{t("imageTools.cancelReplace")}</button> :
					<button type="button" className="island-tool-primary" disabled={saving} onClick={() => void saveImage(false)}>
						<Save size={14} />{t(saving ? "imageTools.saving" : "imageTools.saveCopy")}
					</button>}
			</div>
		</div>}
		{asset && tab === "text" && <div className="rabi-image-text" aria-busy={reading}>
			{reading || readingError || !result || result.key !== cropKey || !result.text ? <div className="rabi-ocr-status" role="status">
				<ScanText size={22} aria-hidden="true" />
				<strong>{t(reading ? "imageTools.reading" : readingError ? "imageTools.readError" : "imageTools.emptyText")}</strong>
				{reading ? <progress value={progress} max={100} aria-label={t("imageTools.reading")} />
					: <button type="button" className="island-tool-quiet" onClick={() => {
						setResult(null);
						setRetry((count) => count + 1);
					}}>{t("imageTools.retry")}</button>}
			</div> : <>
				<TextStage image={result.image} words={result.words} selection={selection} zoom={zoom} setZoom={setZoom} onSelect={(value) => {
					setSelection(value); setTranscriptOpen(false); setNotice("");
				}} onPin={onPinChange} onCopy={() => void copyText()} />
				<div className="rabi-ocr-toolbar">
					{zoomControls}
					{result.words.length > 0 && <button type="button" className="island-tool-quiet" onClick={() => {
						setTranscriptOpen(false); setNotice(""); setSelection({ anchor: 0, end: result.words.length - 1 });
					}}>{t("imageTools.selectAll")}</button>}
					<button type="button" className="island-tool-quiet rabi-transcript-toggle" aria-expanded={transcriptOpen}
						onClick={() => setTranscriptOpen(!transcriptOpen)}>{t("imageTools.transcript")}</button>
				</div>
				{selection && !transcriptOpen ? <output className="rabi-ocr-selection">{selectedWords(result.words, selection)}</output>
					: result.words.length > 0 && <small className="rabi-crop-help">{t("imageTools.selectOnImage")}</small>}
				{transcriptOpen && <textarea ref={editor} value={text} aria-label={t("imageTools.transcript")}
					onChange={(event) => setResult({ ...result, text: event.target.value })} maxLength={16_000} spellCheck={false}
					onPointerDown={() => { void getCurrentWebviewWindow().setFocus().catch(() => {}); }} />}
			</>}
			<div className="rabi-shelf-tool-actions">
				{!reading && text.trim() && <>
					<button type="button" className="island-tool-quiet" onPointerDown={(event) => event.preventDefault()} onClick={() => void copyText()}>
						<Clipboard size={13} />{t(!transcriptOpen && !selection ? "imageTools.copyAll" : "imageTools.copy")}
					</button>
					<button type="button" className="island-tool-primary" onPointerDown={(event) => event.preventDefault()} onClick={() => {
						const chosen = chosenText();
						if (chosen) onSend(chosen);
					}}><MessageCircle size={13} />{t("workspace.ask")}</button>
				</>}
			</div>
		</div>}
		{notice && (!asset || tab === "text") && <small className="rabi-shelf-tool-notice" role="status">{notice}</small>}
	</section>;
}
