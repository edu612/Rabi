import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { ArrowLeft, Clipboard, Crop as CropIcon, MessageCircle, ScanText, Save } from "lucide-react";
import { t, useTranslation } from "../i18n";

export const isShelfImage = (path: string) => /\.(png|jpe?g|webp|bmp|gif|tiff?|ico)$/i.test(path);

type ImageAsset = { width: number; height: number; preview: string };
type Point = { x: number; y: number };
type Crop = Point & { width: number; height: number };
type Format = "png" | "jpg";

export function ShelfImageTools({ path, name, onBack, onAdd, onSend, onPinChange }: {
	path: string;
	name: string;
	onBack: () => void;
	onAdd: (path: string) => void;
	onSend: (text: string) => void;
	onPinChange: (pinned: boolean) => void;
}) {
	useTranslation();
	const [asset, setAsset] = useState<ImageAsset | null>(null);
	const [tab, setTab] = useState<"edit" | "text">("edit");
	const [format, setFormat] = useState<Format>("png");
	const [scale, setScale] = useState(100);
	const [crop, setCrop] = useState<Crop | null>(null);
	const [cropping, setCropping] = useState(false);
	const [sourceLoaded, setSourceLoaded] = useState(false);
	const [reading, setReading] = useState(false);
	const [progress, setProgress] = useState(0);
	const [readingError, setReadingError] = useState(false);
	const [result, setResult] = useState<{ key: string; text: string; found: boolean } | null>(null);
	const [retry, setRetry] = useState(0);
	const [saving, setSaving] = useState(false);
	const [notice, setNotice] = useState("");
	const [error, setError] = useState(false);
	const start = useRef<Point | null>(null);
	const editor = useRef<HTMLTextAreaElement>(null);
	const source = useRef<HTMLImageElement>(null);
	const cropPreview = useRef<HTMLCanvasElement>(null);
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

	useLayoutEffect(() => {
		const image = source.current;
		const canvas = cropPreview.current;
		if (tab !== "edit" || !asset || !crop || !image || !canvas || !image.naturalWidth) return;
		const ratio = Math.min(336 / crop.width, 256 / crop.height);
		canvas.width = Math.max(1, Math.round(crop.width * ratio));
		canvas.height = Math.max(1, Math.round(crop.height * ratio));
		const sx = image.naturalWidth / asset.width;
		const sy = image.naturalHeight / asset.height;
		canvas.getContext("2d")?.drawImage(image, crop.x * sx, crop.y * sy,
			crop.width * sx, crop.height * sy, 0, 0, canvas.width, canvas.height);
	}, [asset, crop, sourceLoaded, tab]);

	useEffect(() => {
		if (tab !== "text" || !asset || result?.key === cropKey) return;
		const controller = new AbortController();
		const { signal } = controller;
		setReading(true);
		setReadingError(false);
		setProgress(0);
		void (async () => {
			try {
				const [{ preview }, { recognizeImageText }] = await Promise.all([
					invoke<ImageAsset>("shelf_image_preview", { path, recognition: true, crop }),
					import("../shelfImageOcr")
				]);
				const extracted = await recognizeImageText(preview, signal, (next) => {
					if (!signal.aborted) setProgress((value) => Math.max(value, next));
				});
				if (!signal.aborted) {
					setResult({ key: cropKey, text: extracted.slice(0, 16_000), found: !!extracted });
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

	function point(event: PointerEvent<HTMLDivElement>): Point {
		const bounds = event.currentTarget.getBoundingClientRect();
		const unit = (value: number) => Math.max(0, Math.min(1, value));
		return { x: unit((event.clientX - bounds.left) / bounds.width), y: unit((event.clientY - bounds.top) / bounds.height) };
	}

	function move(event: PointerEvent<HTMLDivElement>) {
		if (!start.current || !asset) return;
		const end = point(event);
		const px = (value: number) => Math.round(asset.width * value);
		const py = (value: number) => Math.round(asset.height * value);
		const x = px(Math.min(start.current.x, end.x));
		const y = py(Math.min(start.current.y, end.y));
		const width = px(Math.max(start.current.x, end.x)) - x;
		const height = py(Math.max(start.current.y, end.y)) - y;
		setCrop(width && height ? { x, y, width, height } : null);
	}

	const chosenText = () => {
		const field = editor.current;
		if (field && field.selectionStart !== field.selectionEnd) {
			return text.slice(field.selectionStart, field.selectionEnd).trim();
		}
		return text.trim();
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

	async function saveCopy() {
		if (saving || !asset) return;
		const signal = lifetime.current?.signal;
		setSaving(true);
		setNotice("");
		onPinChange(true);
		try {
			const stem = name.replace(/\.[^.]+$/, "").slice(0, 120);
			const destination = await save({
				title: t("imageTools.saveCopy"), defaultPath: `${stem}-Rabi.${format}`,
				filters: [{ name: format.toUpperCase(), extensions: format === "jpg" ? ["jpg", "jpeg"] : ["png"] }]
			});
			if (!destination || signal?.aborted) return;
			await invoke("shelf_export_image", { path, destination, crop, scale });
			if (!signal?.aborted) {
				onAdd(destination);
				setNotice(t("imageTools.saved"));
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
	return <section className="rabi-shelf-tool rabi-image-tools" onWheel={(event) => event.stopPropagation()}>
		<header className="rabi-workspace-header">
			<button className="rabi-workspace-back" type="button" onClick={onBack} aria-label={t("workspace.back")}>
				<ArrowLeft size={15} />
			</button>
			<strong title={name}>{name}</strong>
		</header>
		<div className="rabi-island-segments">
			<button type="button" aria-pressed={tab === "edit"} onClick={() => { setNotice(""); setTab("edit"); }}>{t("imageTools.edit")}</button>
			<button type="button" aria-pressed={tab === "text"} onClick={() => { setNotice(""); setTab("text"); }}>{t("imageTools.text")}</button>
		</div>
		{!asset && !error && <small role="status">{t("imageTools.loading")}</small>}
		{asset && tab === "edit" && <div className="rabi-image-edit">
			<div className="rabi-image-stage" data-split={cropping || !!crop}>
				<div className="rabi-image-preview" data-crop={cropping}
					onPointerDown={(event) => {
						if (!cropping || event.button !== 0) return;
						event.preventDefault();
						start.current = point(event);
						setCrop(null);
						event.currentTarget.setPointerCapture(event.pointerId);
						onPinChange(true);
					}}
					onPointerMove={move}
					onPointerUp={(event) => { if (start.current) { move(event); start.current = null; onPinChange(false); } }}
					onLostPointerCapture={() => { if (start.current) { start.current = null; onPinChange(false); } }}>
					<img ref={source} src={asset.preview} onLoad={() => setSourceLoaded(true)} alt={name} draggable={false} />
					{crop && <span className="rabi-crop-box" style={{
						left: `${crop.x / asset.width * 100}%`, top: `${crop.y / asset.height * 100}%`,
						width: `${crop.width / asset.width * 100}%`, height: `${crop.height / asset.height * 100}%`
					}} />}
				</div>
				{(cropping || crop) && <div className="rabi-image-crop-preview">
					{crop ? <canvas ref={cropPreview} aria-label={t("imageTools.cropPreview")} />
						: <small>{t("imageTools.cropHint")}</small>}
				</div>}
			</div>
			<div className="rabi-image-meta">
				<button type="button" className="island-tool-quiet" aria-pressed={cropping} disabled={saving}
					onClick={() => setCropping(!cropping)}><CropIcon size={13} />{t("imageTools.crop")}</button>
				{crop && <button type="button" className="island-tool-quiet" onClick={() => setCrop(null)}>{t("imageTools.resetCrop")}</button>}
				<small>{percent(width)} × {percent(height)} px</small>
			</div>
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
			<div className="rabi-shelf-tool-actions rabi-image-save-row">
				{notice && <small className="rabi-shelf-tool-notice" role="status">{notice}</small>}
				<button type="button" className="island-tool-primary" disabled={saving} onClick={() => void saveCopy()}>
					<Save size={14} />{t(saving ? "imageTools.saving" : "imageTools.saveCopy")}
				</button>
			</div>
		</div>}
		{asset && tab === "text" && <div className="rabi-image-text" aria-busy={reading}>
			{reading || readingError || !result || result.key !== cropKey || !result.found ? <div className="rabi-ocr-status" role="status">
				<ScanText size={22} aria-hidden="true" />
				<strong>{t(reading ? "imageTools.reading" : readingError ? "imageTools.readError" : "imageTools.emptyText")}</strong>
				{reading ? <progress value={progress} max={100} aria-label={t("imageTools.reading")} />
					: <button type="button" className="island-tool-quiet" onClick={() => {
						setResult(null);
						setRetry((count) => count + 1);
					}}>{t("imageTools.retry")}</button>}
			</div> : <textarea ref={editor} value={text} aria-label={t("imageTools.text")}
				onChange={(event) => setResult({ key: cropKey, text: event.target.value, found: true })} maxLength={16_000} spellCheck={false}
				onPointerDown={() => { void getCurrentWebviewWindow().setFocus().catch(() => {}); }} />}
			<div className="rabi-shelf-tool-actions">
				{!reading && text.trim() && <>
					<button type="button" className="island-tool-quiet" onPointerDown={(event) => event.preventDefault()} onClick={() => void copyText()}>
						<Clipboard size={13} />{t("imageTools.copy")}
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
