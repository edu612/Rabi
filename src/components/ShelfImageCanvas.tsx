import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { t } from "../i18n";
import type { ImageWord } from "../shelfImageOcr";

type Point = { x: number; y: number };
export type Crop = Point & { width: number; height: number };
export type ImageAsset = { width: number; height: number; preview: string };
export type WordRange = { anchor: number; end: number } | { indices: number[] };
type Handle = "nw" | "ne" | "sw" | "se";
const handles = ["nw", "ne", "sw", "se"] as const;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const frameStyle = ({ width, height }: ImageAsset, zoom: number) =>
	({ "--frame-ratio": width / height, "--image-zoom": zoom / 100 }) as CSSProperties;

export function initialCrop({ width, height }: ImageAsset): Crop {
	return { x: Math.floor(width * .1), y: Math.floor(height * .1), width: Math.ceil(width * .8), height: Math.ceil(height * .8) };
}

function adjust(box: Crop, delta: Point, asset: ImageAsset, handle?: Handle): Crop {
	if (!handle) return { ...box, x: clamp(box.x + delta.x, 0, asset.width - box.width), y: clamp(box.y + delta.y, 0, asset.height - box.height) };
	let { x, y } = box;
	let right = x + box.width;
	let bottom = y + box.height;
	if (handle.endsWith("w")) x = clamp(x + delta.x, 0, right - 1);
	else right = clamp(right + delta.x, x + 1, asset.width);
	if (handle.startsWith("n")) y = clamp(y + delta.y, 0, bottom - 1);
	else bottom = clamp(bottom + delta.y, y + 1, asset.height);
	return { x, y, width: right - x, height: bottom - y };
}

function ImageViewport({ zoom, setZoom, children }: {
	zoom: number; setZoom: (zoom: number) => void; children: ReactNode;
}) {
	const viewport = useRef<HTMLDivElement>(null);
	const focalPoint = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
	useEffect(() => {
		const element = viewport.current;
		if (!element) return;
		const wheel = (event: WheelEvent) => {
			if (!event.ctrlKey || !event.deltaY) return;
			event.preventDefault();
			event.stopPropagation();
			const next = clamp(zoom + (event.deltaY < 0 ? 25 : -25), 100, 400);
			const image = element.firstElementChild?.getBoundingClientRect();
			if (next === zoom || !image?.width || !image.height) return;
			focalPoint.current = {
				x: clamp((event.clientX - image.left) / image.width, 0, 1),
				y: clamp((event.clientY - image.top) / image.height, 0, 1),
				left: event.clientX,
				top: event.clientY
			};
			setZoom(next);
		};
		element.addEventListener("wheel", wheel, { passive: false });
		return () => element.removeEventListener("wheel", wheel);
	}, [zoom, setZoom]);
	useLayoutEffect(() => {
		const focus = focalPoint.current;
		const element = viewport.current;
		const image = element?.firstElementChild?.getBoundingClientRect();
		if (focus && element && image) {
			const bounds = element.getBoundingClientRect();
			element.scrollLeft += (image.left + image.width * focus.x - focus.left) * element.clientWidth / bounds.width;
			element.scrollTop += (image.top + image.height * focus.y - focus.top) * element.clientHeight / bounds.height;
			focalPoint.current = null;
		}
	}, [zoom]);
	return <div className="rabi-image-stage"><div className="rabi-ocr-scroll" ref={viewport}>{children}</div></div>;
}

export function CropStage({ asset, crop, editing, scale, zoom, setZoom, onChange, onPin }: {
	asset: ImageAsset; crop: Crop | null; editing: boolean; scale: number; zoom: number; setZoom: (zoom: number) => void;
	onChange: (value: Crop) => void; onPin: (pinned: boolean) => void;
}) {
	const gesture = useRef<{ pointer: number; origin: Point; box: Crop | null; handle?: Handle } | null>(null);
	const frame = editing || !crop ? asset : { ...asset, ...crop };
	const point = (event: PointerEvent<HTMLDivElement>) => {
		const box = event.currentTarget.getBoundingClientRect();
		return {
			x: Math.round(clamp((event.clientX - box.left) / box.width, 0, 1) * asset.width),
			y: Math.round(clamp((event.clientY - box.top) / box.height, 0, 1) * asset.height)
		};
	};
	const move = (event: PointerEvent<HTMLDivElement>) => {
		const drag = gesture.current;
		if (!drag || event.pointerId !== drag.pointer) return;
		const end = point(event);
		if (drag.box) {
			onChange(adjust(drag.box, { x: end.x - drag.origin.x, y: end.y - drag.origin.y }, asset, drag.handle));
			return;
		}
		const width = Math.abs(end.x - drag.origin.x);
		const height = Math.abs(end.y - drag.origin.y);
		if (width && height) onChange({ x: Math.min(drag.origin.x, end.x), y: Math.min(drag.origin.y, end.y), width, height });
	};
	const endDrag = () => {
		if (!gesture.current) return;
		gesture.current = null;
		onPin(false);
	};
	const nudge = (event: KeyboardEvent, handle?: Handle) => {
		if (!editing || !crop) return;
		const step = event.shiftKey ? 10 : 1;
		const x = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
		const y = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
		if (!x && !y) return;
		event.stopPropagation();
		event.preventDefault();
		onChange(adjust(crop, { x, y }, asset, handle));
	};
	return <ImageViewport zoom={zoom} setZoom={setZoom}>
		<div className="rabi-image-preview rabi-edit-frame" data-crop={editing} style={frameStyle(frame, scale * zoom / 100)}
			tabIndex={editing ? 0 : undefined} aria-label={editing ? t("imageTools.adjustCrop") : undefined}
			onKeyDown={(event) => nudge(event)}
			onPointerDown={(event) => {
				if (!editing || event.button !== 0) return;
				const target = (event.target as HTMLElement).closest<HTMLElement>(".rabi-crop-box");
				const handle = (event.target as HTMLElement).closest<HTMLElement>("[data-handle]")?.dataset.handle as Handle | undefined;
				gesture.current = { pointer: event.pointerId, origin: point(event), box: target ? crop : null, handle };
				event.currentTarget.setPointerCapture(event.pointerId);
				onPin(true);
			}}
			onPointerMove={move} onPointerUp={(event) => { move(event); endDrag(); }} onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
			<img src={asset.preview} alt="" draggable={false} style={!editing && crop ? {
				width: asset.width / crop.width * 100 + "%", height: asset.height / crop.height * 100 + "%",
				left: -crop.x / crop.width * 100 + "%", top: -crop.y / crop.height * 100 + "%"
			} : undefined} />
			{editing && crop && <div className="rabi-crop-box" style={{
				left: crop.x / asset.width * 100 + "%", top: crop.y / asset.height * 100 + "%",
				width: crop.width / asset.width * 100 + "%", height: crop.height / asset.height * 100 + "%"
			}}>
				{handles.map((handle) => <button key={handle} type="button" data-handle={handle}
					aria-label={t({ nw: "imageTools.cropTopLeft", ne: "imageTools.cropTopRight", sw: "imageTools.cropBottomLeft", se: "imageTools.cropBottomRight" }[handle])}
					onKeyDown={(event) => nudge(event, handle)} />)}
			</div>}
		</div>
	</ImageViewport>;
}

function wordIndices(selection: WordRange): number[] {
	if ("indices" in selection) return selection.indices;
	const start = Math.min(selection.anchor, selection.end);
	return Array.from({ length: Math.abs(selection.anchor - selection.end) + 1 }, (_, offset) => start + offset);
}

export function selectedWords(words: ImageWord[], selection: WordRange) {
	const chosen = wordIndices(selection).map((index) => words[index]);
	return chosen.map((word, index) =>
		(index === 0 ? "" : word.line === chosen[index - 1].line ? " " : "\n") + word.text
	).join("");
}

export function TextStage({ image, words, selection, zoom, setZoom, onSelect, onPin, onCopy }: {
	image: ImageAsset; words: ImageWord[]; selection: WordRange | null; zoom: number; setZoom: (zoom: number) => void;
	onSelect: (range: WordRange | null) => void; onPin: (pinned: boolean) => void; onCopy: () => void;
}) {
	const drag = useRef<{ pointer: number; anchor: number | null; origin: Point } | null>(null);
	const [marquee, setMarquee] = useState<Crop | null>(null);
	const selectionIndices = new Set(selection ? wordIndices(selection) : []);
	const getPoint = (event: PointerEvent<HTMLDivElement>) => {
		const bounds = event.currentTarget.getBoundingClientRect();
		return { x: clamp((event.clientX - bounds.left) / bounds.width, 0, 1), y: clamp((event.clientY - bounds.top) / bounds.height, 0, 1) };
	};
	const rangeAnchor = (index: number, extend: boolean) =>
		extend && selection && "anchor" in selection ? selection.anchor : index;
	const wordAt = (target: EventTarget | null) => {
		const hit = target instanceof Element ? target.closest<HTMLElement>("[data-word]") : null;
		return hit ? Number(hit.dataset.word) : null;
	};
	const finish = () => {
		if (!drag.current) return;
		drag.current = null;
		setMarquee(null);
		onPin(false);
	};
	return <ImageViewport zoom={zoom} setZoom={setZoom}>
		<div className="rabi-image-preview rabi-text-frame" style={frameStyle(image, zoom)}
		onPointerDown={(event) => {
			if (event.button !== 0) return;
			const index = wordAt(event.target);
			const anchor = index === null ? null : rangeAnchor(index, event.shiftKey);
			drag.current = { pointer: event.pointerId, anchor, origin: getPoint(event) };
			onSelect(anchor !== null && index !== null ? { anchor, end: index } : null);
			event.currentTarget.setPointerCapture(event.pointerId);
			onPin(true);
		}}
		onPointerMove={(event) => {
			const current = drag.current;
			if (!current || event.pointerId !== current.pointer) return;
			if (current.anchor !== null) {
				const index = wordAt(document.elementFromPoint(event.clientX, event.clientY));
				if (index !== null) onSelect({ anchor: current.anchor, end: index });
				return;
			}
			const { x, y } = getPoint(event);
			const { x: a, y: b } = current.origin;
			const width = Math.abs(x - a), height = Math.abs(y - b);
			const left = Math.min(x, a), top = Math.min(y, b);
			setMarquee({ x: left, y: top, width, height });
			const indices = words.flatMap((word, index) => word.x < left + width && word.x + word.width > left &&
				word.y < top + height && word.y + word.height > top ? [index] : []);
			onSelect(indices.length ? { indices } : null);
		}}
		onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
		onKeyDown={(event) => {
			if (!event.ctrlKey && !event.metaKey) return;
			if (event.key.toLowerCase() === "c") { event.preventDefault(); onCopy(); }
			if (event.key.toLowerCase() === "a") { event.preventDefault(); if (words.length) onSelect({ anchor: 0, end: words.length - 1 }); }
		}}>
		<img src={image.preview} alt="" draggable={false} />
		{words.map((word, index) => <button key={index} type="button" className="rabi-ocr-word"
			data-word={index} aria-label={word.text} aria-pressed={selectionIndices.has(index)}
			 style={{ left: word.x * 100 + "%", top: word.y * 100 + "%",
				width: word.width * 100 + "%", height: word.height * 100 + "%" }}
			onClick={(event) => {
				if (event.detail === 0) onSelect({ anchor: rangeAnchor(index, event.shiftKey), end: index });
			}} />)}
		{marquee && <span className="rabi-ocr-marquee" style={{
			left: marquee.x * 100 + "%", top: marquee.y * 100 + "%",
			width: marquee.width * 100 + "%", height: marquee.height * 100 + "%"
		}} />}
	</div></ImageViewport>;
}
