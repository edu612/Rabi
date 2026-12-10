import {
	StrictMode,
	useState,
	useEffect,
	useRef,
	useCallback,
	useMemo
} from "react";
import { createRoot } from "react-dom/client";
import { motion, AnimatePresence } from "framer-motion";
import { listen, emit } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { useSettingsSync } from "./hooks/useSettingsSync";
import { getVersion } from "@tauri-apps/api/app";
import { reloadIfMirrorWasStale } from "./hooks/settingsMirror";
import { t, initI18n, resolveLanguage, setLocale, useTranslation } from "./i18n";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import "./Overlay.css";
import { initTheme } from "./theme";
import { Onboarding } from "./components/Onboarding";
import { createRegionSender } from "./windowRegion";

function OverlayApp() {
	useTranslation();

	useEffect(() => {
		return initTheme();
	}, []);

	type Mode = "idle" | "splash" | "updating" | "onboarding";
	const [mode, setMode] = useState<Mode>("idle");
	const [updateStatus, setUpdateStatus] = useState<"downloading" | "installing">("downloading");
	const [updateProgress, setUpdateProgress] = useState(0);

	const [scale, setScale] = useState(() =>
		parseFloat(localStorage.getItem("bloom-scale") || "1.0")
	);
	const hideWindowTimeoutRef = useRef<any>(null);
	const splashActiveRef = useRef(false);
	const updateActiveRef = useRef(false);
	const updateWindowQueue = useRef(Promise.resolve());
	const onboardingActiveRef = useRef(false);
	const onboardingPendingRef = useRef(false);
	const splashCompletionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const beginOnboarding = useCallback(async () => {
		if (onboardingActiveRef.current || updateActiveRef.current) return;
		onboardingActiveRef.current = true;
		splashActiveRef.current = true;
		if (hideWindowTimeoutRef.current) clearTimeout(hideWindowTimeoutRef.current);
		setMode("onboarding");
		try {
			await invoke("set_onboarding_active", { active: true });
		} catch (error) {
			console.error("Could not open onboarding", error);
			await invoke("set_onboarding_active", { active: false }).catch(console.error);
			onboardingActiveRef.current = false;
			splashActiveRef.current = false;
			setMode("idle");
		}
	}, []);

	const finishOnboarding = useCallback(async () => {
		await invoke("complete_onboarding");
		try {
			await invoke("set_onboarding_active", { active: false }).catch(console.error);
		} finally {
			onboardingActiveRef.current = false;
			splashActiveRef.current = false;
			setMode("idle");
		}
	}, []);

	useEffect(() => {
		const unlisten = listen("open-onboarding", () => {
			void beginOnboarding();
		});
		return () => {
			void unlisten.then((stop) => stop());
		};
	}, [beginOnboarding]);

	// Load scale from settings
	useEffect(() => {
		invoke("load_settings")
			.then(async (settings: any) => {
				if (await reloadIfMirrorWasStale(settings)) return;
				setLocale(resolveLanguage(settings?.["bloom-language"] ?? null));
				if (settings && settings["bloom-scale"] !== undefined) {
					setScale(parseFloat(settings["bloom-scale"]));
				}
			})
			.catch(console.error);
	}, []);

	// ── Splash Detection ──
	useEffect(() => {
		let disposed = false;
		let doneTimer: ReturnType<typeof setTimeout> | undefined;
		const firstRun = localStorage.getItem("bloom-first-run") === null;
		const storedVersion = localStorage.getItem("bloom-app-version");
		void Promise.all([
			invoke<boolean>("get_onboarding_completed").catch((error) => {
				console.error("Could not read onboarding state", error);
				return true;
			}),
			getVersion().catch(() => storedVersion)
		]).then(([completed, currentVersion]) => {
			if (disposed || onboardingActiveRef.current) return;
			onboardingPendingRef.current = !completed;
			if (firstRun || storedVersion === null || storedVersion !== currentVersion) {
				splashActiveRef.current = true;
				setMode("splash");
				void invoke("set_splash_fullscreen", { fullscreen: true });
				if (currentVersion) localStorage.setItem("bloom-app-version", currentVersion);
				doneTimer = setTimeout(() => {
					void emit("splash-done");
				}, 2800);
			} else {
				void emit("splash-done");
				if (!completed) {
					onboardingPendingRef.current = false;
					void beginOnboarding();
				}
			}
		});
		return () => {
			disposed = true;
			if (doneTimer) clearTimeout(doneTimer);
			if (splashCompletionTimer.current) clearTimeout(splashCompletionTimer.current);
		};
	}, [beginOnboarding]);

	const onSplashComplete = useCallback(() => {
		localStorage.setItem("bloom-first-run", "done");
		splashCompletionTimer.current = setTimeout(() => {
			splashActiveRef.current = false;
			void invoke("set_splash_fullscreen", { fullscreen: false })
				.then(() => {
					if (onboardingPendingRef.current) {
						onboardingPendingRef.current = false;
						void beginOnboarding();
					} else setMode("idle");
				})
				.catch(console.error);
		}, 300);
	}, [beginOnboarding]);

	// ── Event Listeners ──
	useEffect(() => {
		const preventContext = (e: MouseEvent) => e.preventDefault();
		document.addEventListener("contextmenu", preventContext);

		const autoUpdatePromise = listen<{ status: string; progress?: number }>(
			"auto-update-status",
			({ payload: { status, progress } }) => {
				if (onboardingActiveRef.current) return;
				if (status === "done" || status === "failed") {
					if (!updateActiveRef.current) return;
					updateActiveRef.current = false;
					setMode("idle");
					return;
				}
				if (status !== "downloading" && status !== "installing") return;
				if (splashActiveRef.current) return;
				setUpdateStatus(status);
				if (!updateActiveRef.current) {
					updateActiveRef.current = true;
					setUpdateProgress(0);
					setMode("updating");
				}
				if (progress !== undefined) setUpdateProgress(progress);
			}
		);

		return () => {
			autoUpdatePromise.then((fn) => fn());
			document.removeEventListener("contextmenu", preventContext);
		};
	}, []);

	const updating = mode === "updating";
	useEffect(() => {
		if (!updating) return;
		// Serialize the two native window transitions so a rapid failure or retry
		// cannot reverse them. Progress only repaints the dialog.
		const fullscreen = (show: boolean) => {
			updateWindowQueue.current = updateWindowQueue.current
				.then(() => invoke<void>("set_splash_fullscreen", { fullscreen: show }))
				.catch(console.error);
		};
		fullscreen(true);
		return () => fullscreen(false);
	}, [updating]);

	useSettingsSync({
		"bloom-scale": setScale,
		"bloom-language": {
			set: (value) => setLocale(resolveLanguage(String(value))),
			defaultValue: "system"
		}
	});

	// ── Window Visibility Management ──
	useEffect(() => {
		const syncWindow = async () => {
			try {
				const appWindow = getCurrentWebviewWindow();
				if (hideWindowTimeoutRef.current) {
					clearTimeout(hideWindowTimeoutRef.current);
					hideWindowTimeoutRef.current = null;
				}

				if (mode === "idle") {
					// Wait for exit animation to finish before hiding
					hideWindowTimeoutRef.current = setTimeout(async () => {
						await appWindow.hide();
					}, 400);
				} else {
					// Position the window first, then show
					await invoke("sync_overlay_position");
					await appWindow.show();
				}
			} catch (e) {
				console.error("Window management error:", e);
			}
		};

		// Don't manage window visibility during splash — Rust handles it
		if (mode !== "splash" && mode !== "updating" && !splashActiveRef.current) {
			syncWindow();
		}

		return () => {
			if (hideWindowTimeoutRef.current) clearTimeout(hideWindowTimeoutRef.current);
		};
	}, [mode]);

	const sendOverlayRegion = useMemo(
		() =>
			createRegionSender((rects) => {
				invoke("set_window_region", { rects, scale: window.devicePixelRatio }).catch(() => {});
			}),
		[]
	);

	// Opening and update animations fill the screen; onboarding reports its own bounds.
	useEffect(() => {
		const width = window.innerWidth;
		const height = window.innerHeight;
		if (mode === "onboarding") return; // Setup reports its own bounds as steps move.
		if (mode === "splash" || mode === "updating") {
			sendOverlayRegion([{ x: 0, y: 0, width, height }]);
			return;
		}
		sendOverlayRegion([]);
	});

	return (
		<div className="overlay-container">
			{mode === "onboarding" && (
				<Onboarding scale={scale} onClose={finishOnboarding} onRegionChange={sendOverlayRegion} />
			)}
			{/* Splash Screen */}
			<AnimatePresence>
				{mode === "splash" && (
					<motion.div
						className="splash-screen"
						initial={{ opacity: 1 }}
						exit={{ opacity: 0 }}
						transition={{ duration: 0.3 }}
					>
						<motion.img
							src="/bloom.png"
							className="splash-logo"
							draggable={false}
							initial={{ scale: 0, opacity: 0, rotate: 0 }}
							animate={{
								scale: [0, 1.1, 1, 1.2, 1, 1, 0.2],
								opacity: [0, 1, 1, 1, 1, 1, 0],
								rotate: [0, 0, 0, 0, 0, 540, 1080]
							}}
							transition={{
								duration: 3.2,
								times: [0, 0.17, 0.3, 0.43, 0.56, 0.78, 1],
								ease: ["easeOut", "easeInOut", "easeInOut", "easeInOut", "linear", "linear"]
							}}
							onAnimationComplete={onSplashComplete}
						/>
					</motion.div>
				)}
			</AnimatePresence>

			{/* Auto-Update Splash */}
			<AnimatePresence>
				{mode === "updating" && (
					<motion.div
						className="update-splash"
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						exit={{ opacity: 0 }}
						transition={{ duration: 0.3 }}
					>
						<img src="/bloom.png" className="update-splash-logo" alt="Rabi" />
						<p className="update-splash-text">
							{updateStatus === "downloading" &&
								t("overlay.update.downloading", { percent: updateProgress })}
							{updateStatus === "installing" && t("overlay.update.installing")}
						</p>
						{updateStatus === "downloading" && (
							<div className="update-progress-bar">
								<div className="update-progress-fill" style={{ width: `${updateProgress}%` }} />
							</div>
						)}
					</motion.div>
				)}
			</AnimatePresence>

		</div>
	);
}

initI18n();

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<OverlayApp />
	</StrictMode>
);
