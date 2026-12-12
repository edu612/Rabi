import { useEffect, useRef, useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { ArrowDown, ArrowUp, FileArchive, FileDown, FileImage, FileText, Image, Plus } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { t, tCount, useTranslation } from "../i18n";
import { UtilityHeader } from "./IslandServices";
import { isShelfImage } from "./ShelfImageTools";
import type { ShelfItem } from "./ShelfPanel";
import "./DocumentTools.css";

type Operation = "imagesPdf" | "compressPdf" | "imagesJpg" | "imagesPng" | "word";
type ToolFile = { path: string; name: string };
const limit = 24;
const operations = [
	{ id: "imagesPdf", icon: FileImage, label: "documentTools.imagesPdf" },
	{ id: "compressPdf", icon: FileArchive, label: "documentTools.compressPdf" },
	{ id: "word", icon: FileText, label: "documentTools.word" },
	{ id: "imagesJpg", icon: Image, label: "documentTools.jpg" },
	{ id: "imagesPng", icon: Image, label: "documentTools.png" }
] as const;
const levels = [
	{ label: "documentTools.small", quality: 48, size: 960 },
	{ label: "documentTools.balanced", quality: 72, size: 1500 },
	{ label: "documentTools.detail", quality: 90, size: 2400 }
] as const;
const filename = (path: string) => path.split(/[\\/]/).pop() ?? path;
const byteFormat = (bytes: number) => {
	const size = bytes >= 1024 ** 2 ? bytes / 1024 ** 2 : bytes / 1024;
	return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(size)} ${bytes >= 1024 ** 2 ? "MB" : "KB"}`;
};
const isPdf = (path: string) => /\.pdf$/i.test(path);
const accepts = (operation: Operation, path: string) => operation === "word" || operation === "compressPdf" ? isPdf(path) : isShelfImage(path);
const imageExtensions = ["png", "jpg", "jpeg", "webp", "bmp", "gif", "tiff", "tif", "ico"];

export function DocumentTools({ items, onBack, onSaved, onPin }: {
	items: ShelfItem[];
	onBack: () => void;
	onSaved: (path: string, detail?: string) => void;
	onPin: (pinned: boolean) => void;
}) {
	useTranslation();
	const reduced = useReducedMotion();
	const [imported, setImported] = useState<ToolFile[]>([]);
	const [operation, setOperation] = useState<Operation>(() =>
		items.some((item) => item.path && isPdf(item.path)) && !items.some((item) => item.path && isShelfImage(item.path))
			? "compressPdf" : "imagesPdf");
	const [selection, setSelection] = useState<string[]>(() => items.flatMap((item) => item.path && accepts(operation, item.path) ? [item.path] : [])
		.slice(0, operation === "compressPdf" ? 1 : limit));
	const [level, setLevel] = useState(1);
	const [busy, setBusy] = useState(false);
	const [progress, setProgress] = useState<number | null>(null);
	const [status, setStatus] = useState("");
	const [pages, setPages] = useState<{ current: number; total: number } | null>(null);
	const jobRef = useRef<AbortController | null>(null);
	useEffect(() => () => { jobRef.current?.abort(); onPin(false); }, [onPin]);

	const single = operation === "word" || operation === "compressPdf";
	const allFiles = new Map<string, ToolFile>(items.flatMap((item) => item.path ? [[item.path, { path: item.path, name: item.name }]] : []));
	for (const file of imported) if (!allFiles.has(file.path)) allFiles.set(file.path, file);
	const available = [...allFiles.values()].filter((file) => accepts(operation, file.path));
	const selected = selection.filter((path) => allFiles.has(path) && accepts(operation, path));

	function changeOperation(next: Operation) {
		setOperation(next);
		setStatus("");
		const matching = selection.filter((path) => accepts(next, path));
		const length = next === "word" || next === "compressPdf" ? 1 : limit;
		setSelection((matching.length ? matching : [...allFiles.keys()].filter((path) => accepts(next, path))).slice(0, length));
	}

	async function addFiles() {
		onPin(true);
		try {
			const paths = await open({ multiple: !single, filters: [{ name: single ? "PDF" : t("documentTools.images"), extensions: single ? ["pdf"] : imageExtensions }] });
			if (!paths) return;
			const next = (typeof paths === "string" ? [paths] : paths).filter((path) => accepts(operation, path));
			setImported((old) => [...old, ...next.filter((path) => !allFiles.has(path)).map((path) => ({ path, name: filename(path) }))].slice(-48));
			setSelection(single ? next.slice(0, 1) : [...new Set([...selected, ...next])].slice(0, limit));
			setStatus("");
		} catch {
			setStatus(t("documentTools.input"));
		} finally {
			onPin(false);
		}
	}

	function reorder(index: number, next: number) {
		const result = [...selected];
		[result[index], result[next]] = [result[next], result[index]];
		setSelection(result);
	}

	async function convert() {
		if (busy || !selected.length || jobRef.current) return;
		const controller = new AbortController();
		jobRef.current = controller;
		const { signal } = controller;
		setBusy(true);
		setProgress(null);
		setStatus("");
		onPin(true);
		const extension = operation === "word" ? "docx" : operation === "compressPdf" || operation === "imagesPdf" ? "pdf" :
			selected.length > 1 ? "zip" : operation === "imagesJpg" ? "jpg" : "png";
		try {
			const stem = filename(selected[0]).replace(/\.[^.]+$/, "").slice(0, 110);
			const suffix = operation === "compressPdf" ? t("documentTools.lightFilename") : "Rabi";
			const chosen = await save({ defaultPath: `${stem}-${suffix}.${extension}`, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
			if (!chosen || signal.aborted) return;
			const destination = filename(chosen).toLowerCase().endsWith("." + extension) ? chosen : `${chosen}.${extension}`;
			const { quality, size } = levels[level];
			const channel = new Channel<{ current: number; total: number }>();
			channel.onmessage = (page) => {
				if (signal.aborted) return;
				setPages(page);
				setProgress(page.current / page.total * 100);
			};
			type Result = { bytes: number; saved: boolean; original_bytes?: number | null };
			const result = operation === "word"
				? await invoke<Result>("document_to_word", { path: selected[0], destination, progress: channel })
				: await invoke<Result>("document_run", { job: { operation, paths: selected, destination, quality, size } });
			if (!signal.aborted) {
				if (result.saved === false) {
					setStatus(t("documentTools.alreadySmall", { size: byteFormat(result.bytes) }));
					return;
				}
				onSaved(destination, result.original_bytes ? t("documentTools.sizes", { before: byteFormat(result.original_bytes), after: byteFormat(result.bytes) }) : undefined);
			}
		} catch (error) {
			if (!signal.aborted) setStatus(
				error === "limit" ? t(operation === "word" ? "documentTools.wordLimit" : "documentTools.limit") :
				error === "exists" ? t("documentTools.exists") : error === "input" ? t("documentTools.input") : t("documentTools.output"));
		} finally {
			jobRef.current = null;
			if (!signal.aborted) {
				setBusy(false);
				setProgress(null);
				setPages(null);
				onPin(false);
			}
		}
	}

	const detail = operation === "word" ? t("documentTools.wordDetail") : operation === "compressPdf" ? t("documentTools.compressDetail") :
		operation === "imagesPdf" ? t("documentTools.pdfDetail") : t("documentTools.imagesDetail");

	return <section className="rabi-shelf-tool rabi-document-tools" aria-busy={busy} onWheel={(event) => event.stopPropagation()}>
		<UtilityHeader title={t("documentTools.title")} onBack={onBack} />
		<div className="rabi-document-body">
		<div className="rabi-document-operations" aria-label={t("documentTools.operation")}>
			{operations.map(({ id, icon: Icon, label }) => <button key={id} type="button" aria-pressed={operation === id} disabled={busy}
				onClick={() => changeOperation(id)}><Icon size={16} /><span>{t(label)}</span></button>)}
		</div>
		<motion.p key={operation} className="rabi-document-detail" initial={reduced ? false : { opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }}>{detail}</motion.p>
		<div className="rabi-document-files">
			<div className="rabi-document-file-heading">
				<strong>{tCount("documentTools.selection", selected.length)}</strong>
				<button type="button" className="island-tool-quiet" onClick={() => void addFiles()} disabled={busy}><Plus size={14} />{t("documentTools.add")}</button>
			</div>
			{!available.length && <small>{t(single ? "documentTools.noPdf" : "documentTools.noImages")}</small>}
			<div className="rabi-document-list">
				{[...selected.map((path) => allFiles.get(path)!), ...available.filter((file) => !selected.includes(file.path))].map((file) => {
					const index = selected.indexOf(file.path);
					return <div key={file.path} className="rabi-document-file" data-selected={index >= 0}>
						<button type="button" aria-pressed={index >= 0} disabled={busy} onClick={() => {
							setSelection(index >= 0 ? selected.filter((path) => path !== file.path) : single ? [file.path] : [...selected, file.path].slice(0, limit));
						}}><span>{index >= 0 ? index + 1 : <Plus size={12} />}</span><strong title={file.name}>{file.name}</strong></button>
						{!single && index >= 0 && selected.length > 1 && <div className="rabi-document-order">
							<button type="button" aria-label={t("documentTools.up", { name: file.name })} disabled={busy || index === 0} onClick={() => reorder(index, index - 1)}><ArrowUp size={13} /></button>
							<button type="button" aria-label={t("documentTools.down", { name: file.name })} disabled={busy || index === selected.length - 1} onClick={() => reorder(index, index + 1)}><ArrowDown size={13} /></button>
						</div>}
					</div>;
				})}
			</div>
		</div>
		{operation !== "word" && <div className="rabi-document-quality"><small>{t("documentTools.quality")}</small>
			<div className="rabi-island-segments">{levels.map(({ label }, index) => <button type="button" key={label} aria-pressed={level === index} disabled={busy}
				onClick={() => { setLevel(index); }}>{t(label)}</button>)}</div>
		</div>}
		</div>

		{status && <small role="status" className="rabi-document-status">{status}</small>}
		<footer className="rabi-document-footer">
			{busy && <progress value={progress ?? undefined} max={100} aria-label={t("documentTools.processing")} />}
			{pages && <small role="status">{t("documentTools.wordProgress", pages)}</small>}
			<button type="button" className="island-tool-primary" disabled={busy || !selected.length} onClick={() => void convert()}><FileDown size={15} />
				{t(busy ? "documentTools.processing" : operation === "compressPdf" ? "documentTools.compressAndSave" : operation === "word" ? "documentTools.convertWord" : "documentTools.save")}</button>
		</footer>
	</section>;
}
