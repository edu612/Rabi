import { createWorker, OEM, PSM, type Worker } from "tesseract.js";
import { simd } from "wasm-feature-detect";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import basicCore from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import simdCore from "tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url";

export type ImageWord = { text: string; line: number; x: number; y: number; width: number; height: number };

let previous = Promise.resolve();

export function recognizeImageText(image: string, signal: AbortSignal, onProgress = (_value: number) => {}) {
	const job = previous.then(() => recognize(image, signal, onProgress));
	previous = job.then(() => {}, () => {});
	return job;
}

async function recognize(image: string, signal: AbortSignal, onProgress: (value: number) => void) {
	let worker: Worker | undefined;
	let timeout = 0;
	let cancel = () => {};
	let finished = false;
	try {
		signal.throwIfAborted();
		const corePath = await simd() ? simdCore : basicCore;
		signal.throwIfAborted();

		const interrupted = new Promise<never>((_, reject) => {
			cancel = () => reject(signal.reason);
			signal.addEventListener("abort", cancel, { once: true });
			timeout = window.setTimeout(() => reject(new Error("OCR timeout")), 45_000);
		});
		const initialized = new Promise<Worker>((resolve, reject) => {
			void createWorker("eng+spa", OEM.LSTM_ONLY, {
				workerPath, corePath, langPath: new URL("/ocr", location.href).href,
				workerBlobURL: false, cacheMethod: "none", errorHandler: reject,
				logger: ({ status, progress }) => {
					if (status === "recognizing text") onProgress(25 + Math.round(progress * 74));
					else if (status === "initializing api") onProgress(18 + Math.round(progress * 6));
					else if (status === "loading language traineddata") onProgress(5 + Math.round(progress * 12));
				}
			}).then((instance) => {
				if (finished || signal.aborted) void instance.terminate();
				else resolve(instance);
			}, reject);
		});
		worker = await Promise.race([initialized, interrupted]);
		const recognition = async (engine: Worker) => {
			const source = new Image();
			source.src = image;
			await source.decode();
			const read = async (mode: PSM) => {
				await engine.setParameters({ tessedit_pageseg_mode: mode });
				return (await engine.recognize(image, {}, { text: true, blocks: true })).data;
			};
			let result = await read(PSM.AUTO);
			if (!result.text.trim()) result = await read(PSM.SPARSE_TEXT);
			const words: ImageWord[] = [];
			const lines = (result.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines));
			lines.forEach((line, index) => {
				for (const word of line.words) {
					if (!word.text.trim() || words.length >= 1600) continue;
					const { x0, y0, x1, y1 } = word.bbox;
					words.push({ text: word.text, line: index, x: x0 / source.naturalWidth, y: y0 / source.naturalHeight,
						width: (x1 - x0) / source.naturalWidth, height: (y1 - y0) / source.naturalHeight });
				}
			});
			return { text: result.text.trim().slice(0, 16_000), words };
		};
		return await Promise.race([recognition(worker), interrupted]);
	} finally {
		finished = true;
		window.clearTimeout(timeout);
		signal.removeEventListener("abort", cancel);
		await worker?.terminate();
	}
}
