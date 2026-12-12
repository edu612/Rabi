import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

const resolvePackageFile = createRequire(import.meta.url).resolve;
function packagedOcrAssets(): Plugin {
	const paths = new Map([
		["ocr/eng.traineddata.gz", resolvePackageFile("@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz")],
		["ocr/spa.traineddata.gz", resolvePackageFile("@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz")],
		["ocr/LICENSE-Tesseract.txt", resolvePackageFile("tesseract.js-core/LICENSE")],
		["ocr/LICENSE-TesseractJS.md", resolvePackageFile("tesseract.js/LICENSE.md")],
		["ocr/NOTICE-worker.txt", resolvePackageFile("tesseract.js/dist/worker.min.js.LICENSE.txt")],
		["ocr/LICENSE-wasm-feature-detect.txt", resolve(dirname(resolvePackageFile("wasm-feature-detect")), "../../LICENSE")]
	]);
	return {
		name: "rabi-local-ocr",
		configureServer(server) {
			server.middlewares.use(async (request, response, next) => {
				const path = paths.get(request.url?.slice(1) ?? "");
				if (!path) return next();
				try {
					response.setHeader("Content-Type", "application/octet-stream");
					response.end(await readFile(path));
				} catch (error) {
					next(error);
				}
			});
		},
		async generateBundle() {
			for (const [fileName, path] of paths) {
				this.emitFile({ type: "asset", fileName, source: await readFile(path) });
			}
		}
	};
}

// https://vite.dev/config/
export default defineConfig(async () => ({
	plugins: [react(), svgr(), packagedOcrAssets()],

	// Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
	//
	// 1. prevent Vite from obscuring rust errors
	clearScreen: false,
	// 2. tauri expects a fixed port, fail if that port is not available
	server: {
		port: 1420,
		strictPort: true,
		host: host || false,
		hmr: host
			? {
					protocol: "ws",
					host,
					port: 1421
				}
			: undefined,
		watch: {
			// 3. tell Vite to ignore watching `src-tauri`
			ignored: ["**/src-tauri/**"]
		}
	},

	// Multiple HTML entry points
	build: {
		rollupOptions: {
			input: {
				main: "index.html",
				overlay: "overlay.html",
				settings: "settings.html",
				mascot: "mascot.html"
			}
		}
	}
}));
