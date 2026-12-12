import {
	asMascotCharacter, asMascotEnabled, asMascotPlace, asMascotSize, MASCOT_SIZE, mascotCharacterSetting,
	mascotLockedSetting, mascotPlaceSetting, mascotPositionSetting, mascotReducedMotionSetting, mascotSetting,
	mascotSizeSetting, mascotTimerGestureSetting, type MascotPlace
} from "../mascot";
import {
	getLocale,
	normalizeLanguageSetting,
	resolveLanguage,
	setLocale,
	t,
	useTranslation,
	type LanguageSetting
} from "../i18n";
import { useState, useEffect, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, emit } from "@tauri-apps/api/event";
import { enable, disable, isEnabled } from "@tauri-apps/plugin-autostart";
import { getVersion } from "@tauri-apps/api/app";
import type { UpdateCheckResult } from "../updater";
import { useSettingsSync } from "../hooks/useSettingsSync";
import { reloadIfMirrorWasStale } from "../hooks/settingsMirror";
import { applyTheme, hexToHsl, type ThemeColorPreview } from "../theme";
import { waitForPendingSaves } from "./pendingSaves";
import type { WidgetConfig } from "./types";
import { chatAvatarSetting, chatPanelSetting, normalizeChatAvatar } from "../chatAppearance";
import { googleCalendarPanelSetting } from "../hooks/useGoogleCalendar";

function readBool(val: string | null): boolean {
	return val === "true";
}

/** The notch panels a click can open. */
export type NotchPanelChoice = "calendar" | "command-center" | "chat" | "google-calendar" | "devices";

function asPanelChoice(val: unknown): NotchPanelChoice {
	return val === "command-center" || val === "chat" || val === "google-calendar" || val === "devices" ? val : "calendar";
}

export function useSettings() {
	useTranslation();
	const [isLoaded, setIsLoaded] = useState(false);
	const [saveError, setSaveError] = useState(
		() => sessionStorage.getItem("bloom-settings-save-error") !== null
	);
	const [saveErrorDetail, setSaveErrorDetail] = useState(
		() => sessionStorage.getItem("bloom-settings-save-error-detail") || ""
	);
	const saveQueue = useRef<Promise<void>>(Promise.resolve());
	const saveFailed = useRef(false);
	const queuedColor = useRef<ThemeColorPreview | null>(null);
	const colorRevision = useRef(0);
	const colorPreviewActive = useRef(false);
	const colorTimer = useRef<number | undefined>(undefined);
	const flushColor = useRef<() => void>(() => {});
	const flushPendingSaves = useCallback(async () => {
		flushColor.current();
		await waitForPendingSaves(() => saveQueue.current);
		return !saveFailed.current;
	}, []);
	const [autostart, setAutostart] = useState(false);
	const [agentAlertsEnabled, setAgentAlertsEnabled] = useState(() => localStorage.getItem("bloom-agent-alerts-enabled") !== "false");
	useEffect(() => {
		const unlisten = listen<boolean>("autostart-changed", ({ payload }) => setAutostart(payload));
		return () => {
			void unlisten.then((stop) => stop());
		};
	}, []);
	const [weatherEnabled, setWeatherEnabled] = useState(true);
	const [calendarMondayFirst, setCalendarMondayFirst] = useState(false);
	const [calendarEnabled, setCalendarEnabled] = useState(true);
	const [controlsPanelEnabled, setControlsPanelEnabled] = useState(true);
	const [devicesPanelEnabled, setDevicesPanelEnabled] = useState(false);
	const [chatPanelEnabled, setChatPanelEnabled] = useState(() => localStorage.getItem(chatPanelSetting) !== "false");
	const [googleCalendarEnabled, setGoogleCalendarEnabled] = useState(() => localStorage.getItem(googleCalendarPanelSetting) !== "false");
	const [chatAvatar, setChatAvatar] = useState(() => normalizeChatAvatar(localStorage.getItem(chatAvatarSetting)));
	const [timerSoundEnabled, setTimerSoundEnabled] = useState(
		() => localStorage.getItem("bloom-timer-sound-enabled") !== "false"
	);
	const [musicModeEnabled, setMusicModeEnabled] = useState(true);
	const [notchRememberPanel, setNotchRememberPanel] = useState(
		() =>
			(localStorage.getItem("bloom-notch-remember-panel") ??
				localStorage.getItem("bloom-notch-click-to-open")) !== "false"
	);
	const [notchDefaultPanel, setNotchDefaultPanel] = useState<NotchPanelChoice>(() =>
		asPanelChoice(localStorage.getItem("bloom-notch-default-panel"))
	);
	const [musicCompactNotch, setMusicCompactNotch] = useState(true);
	const [mascotEnabled, setMascotEnabled] = useState(() => asMascotEnabled(localStorage.getItem(mascotSetting)));
	const [mascotPlace, setMascotPlace] = useState<MascotPlace>(() => asMascotPlace(localStorage.getItem(mascotPlaceSetting)));
	const [mascotSize, setMascotSize] = useState(() => asMascotSize(localStorage.getItem(mascotSizeSetting)));
	const [mascotLocked, setMascotLocked] = useState(() => localStorage.getItem(mascotLockedSetting) === "true");
	const [mascotCharacter, setMascotCharacter] = useState(() => asMascotCharacter(localStorage.getItem(mascotCharacterSetting)));
	const [mascotReducedMotion, setMascotReducedMotion] = useState(() => localStorage.getItem(mascotReducedMotionSetting) === "true");
	const [mascotTimerGesture, setMascotTimerGesture] = useState(() => localStorage.getItem(mascotTimerGestureSetting) !== "false");
	const [shelfPersist, setShelfPersist] = useState(
		() => localStorage.getItem("bloom-shelf-persist") === "true"
	);
	const [mediaAmbienceEnabled, setMediaAmbienceEnabled] = useState(true);
	const [mediaCompactGlowEnabled, setMediaCompactGlowEnabled] = useState(true);
	const [mediaLayout, setMediaLayout] = useState<"classic" | "compact">(
		() => (localStorage.getItem("bloom-media-layout") as "classic" | "compact") || "classic"
	);
	const [cornersEnabled, setCornersEnabled] = useState(
		() => localStorage.getItem("bloom-corners-enabled") === "true"
	);
	const [edgeShineEnabled, setEdgeShineEnabled] = useState(
		() => localStorage.getItem("bloom-edge-shine-enabled") !== "false"
	);
	const [notchFloating, setNotchFloating] = useState(() => localStorage.getItem("bloom-notch-floating") === "true");
	const [keepVisibleDuringCapture, setKeepVisibleDuringCapture] = useState(() => localStorage.getItem("bloom-privacy-keep-visible") === "true");
	const [showUpdateIndicator, setShowUpdateIndicator] = useState(
		() => localStorage.getItem("bloom-show-update-indicator") !== "false"
	);
	const [timeFormat24h, setTimeFormat24h] = useState(
		() => localStorage.getItem("bloom-time-format-24h") === "true"
	);
	const [tempUnitFahrenheit, setTempUnitFahrenheit] = useState(false);
	const [cityName, setCityName] = useState("");
	const [citySearchResults, setCitySearchResults] = useState<
		Array<{ name: string; country: string; latitude: number; longitude: number }>
	>([]);
	const [showCityDropdown, setShowCityDropdown] = useState(false);
	const [statusWidgets, setStatusWidgets] = useState<WidgetConfig>({
		left: ["weather"],
		right: ["battery"]
	});
	const [notchMode, setNotchMode] = useState("fixed");
	const [notchEdgeDelay, setNotchEdgeDelay] = useState(() => {
		const val = localStorage.getItem("bloom-notch-edge-delay");
		return val !== null ? parseInt(val) : 200;
	});
	const [lowBatteryThreshold, setLowBatteryThreshold] = useState(20);
	const [updateStatus, setUpdateStatus] = useState<
		"idle" | "checking" | "available" | "uptodate" | "error" | "downloading" | "installing"
	>("idle");
	const [updateVersion, setUpdateVersion] = useState("");
	const [updateNotes, setUpdateNotes] = useState("");
	const [appVersion, setAppVersion] = useState("");
	const [autoUpdate, setAutoUpdate] = useState(
		() => localStorage.getItem("bloom-auto-update") === "true"
	);
	const [scale, setScale] = useState(() =>
		parseFloat(localStorage.getItem("bloom-scale") || "1.0")
	);
	const [themeMode, setThemeMode] = useState(
		() => localStorage.getItem("bloom-theme-mode") || "dark"
	);
	const [themeColor, setThemeColor] = useState(
		() => localStorage.getItem("bloom-theme-color") || "#007aff"
	);
	const [themeOpacity, setThemeOpacity] = useState(() => {
		const val = localStorage.getItem("bloom-theme-opacity");
		return val !== null ? parseFloat(val) : 0.8;
	});
	const [themeSaturation, setThemeSaturation] = useState(() => {
		const val = localStorage.getItem("bloom-theme-saturation");
		return val !== null ? parseFloat(val) : 0.5;
	});
	const [themeBrightness, setThemeBrightness] = useState(() => {
		const val = localStorage.getItem("bloom-theme-brightness");
		return val !== null ? parseFloat(val) : 0.15;
	});
	const [exportStatus, setExportStatus] = useState<"idle" | "exporting" | "success" | "error">(
		"idle"
	);
	const [importStatus, setImportStatus] = useState<"idle" | "importing" | "success" | "error">(
		"idle"
	);
	const [language, setLanguage] = useState<LanguageSetting>(() =>
		normalizeLanguageSetting(localStorage.getItem("bloom-language"))
	);

	// ── Load all settings from backend + localStorage ──
	const loadAllSettings = useCallback(async () => {
		try {
			const settings: Record<string, string> = await invoke("load_settings");
			if (await reloadIfMirrorWasStale(settings)) return;
			const getVal = (key: string) => {
				const val = settings[key];
				if (val !== undefined && val !== null) return String(val);
				return localStorage.getItem(key);
			};

			const apply = <T>(
				val: string | null,
				setter: (v: T) => void,
				transform: (v: string) => T
			) => {
				if (val !== null) setter(transform(val));
			};

			apply(getVal("bloom-weather-enabled"), setWeatherEnabled, readBool);
			apply(getVal("bloom-agent-alerts-enabled"), setAgentAlertsEnabled, readBool);
			apply(getVal("bloom-calendar-enabled"), setCalendarEnabled, readBool);
			apply(getVal("bloom-calendar-monday-first"), setCalendarMondayFirst, readBool);
			apply(getVal("bloom-notch-command-center-enabled"), setControlsPanelEnabled, readBool);
			apply(getVal("bloom-notch-devices-enabled"), setDevicesPanelEnabled, readBool);
			setChatPanelEnabled(getVal(chatPanelSetting) !== "false");
			setGoogleCalendarEnabled(getVal(googleCalendarPanelSetting) !== "false");
			setChatAvatar(normalizeChatAvatar(getVal(chatAvatarSetting)));
			apply(getVal("bloom-timer-sound-enabled"), setTimerSoundEnabled, readBool);
			apply(getVal("bloom-music-mode-enabled"), setMusicModeEnabled, readBool);
			apply(
				getVal("bloom-notch-remember-panel") ?? getVal("bloom-notch-click-to-open"),
				setNotchRememberPanel,
				readBool
			);
			apply(getVal("bloom-notch-default-panel"), setNotchDefaultPanel, asPanelChoice);
			apply(getVal("bloom-music-compact-notch"), setMusicCompactNotch, readBool);
			setMascotEnabled(asMascotEnabled(getVal(mascotSetting)));
			setMascotPlace(asMascotPlace(getVal(mascotPlaceSetting)));
			setMascotSize(asMascotSize(getVal(mascotSizeSetting)));
			setMascotLocked(getVal(mascotLockedSetting) === "true");
			setMascotCharacter(asMascotCharacter(getVal(mascotCharacterSetting)));
			setMascotReducedMotion(getVal(mascotReducedMotionSetting) === "true");
			setMascotTimerGesture(getVal(mascotTimerGestureSetting) !== "false");
			apply(getVal("bloom-shelf-persist"), setShelfPersist, readBool);
			apply(getVal("bloom-media-ambience-enabled"), setMediaAmbienceEnabled, readBool);
			apply(getVal("bloom-media-compact-glow-enabled"), setMediaCompactGlowEnabled, readBool);
			apply(getVal("bloom-corners-enabled"), setCornersEnabled, readBool);
			setEdgeShineEnabled(getVal("bloom-edge-shine-enabled") !== "false");
			setNotchFloating(getVal("bloom-notch-floating") === "true");
			setKeepVisibleDuringCapture(getVal("bloom-privacy-keep-visible") === "true");
			apply(getVal("bloom-time-format-24h"), setTimeFormat24h, readBool);
			apply(getVal("bloom-show-update-indicator"), setShowUpdateIndicator, readBool);
			apply(getVal("bloom-auto-update"), setAutoUpdate, readBool);

			apply(getVal("bloom-temp-unit"), setTempUnitFahrenheit, (v) => v === "fahrenheit");
			apply(getVal("bloom-scale"), setScale, parseFloat);
			apply(getVal("bloom-low-battery-threshold"), setLowBatteryThreshold, parseInt);

			apply(getVal("bloom-notch-mode"), setNotchMode, (v) => (v === "auto-hide" ? "smart" : v));
			apply(getVal("bloom-notch-edge-delay"), setNotchEdgeDelay, parseInt);

			const savedCity = getVal("bloom-weather-city");
			if (savedCity) setCityName(savedCity);

			const savedLanguage = normalizeLanguageSetting(getVal("bloom-language"));
			setLanguage(savedLanguage);
			setLocale(resolveLanguage(savedLanguage));

			apply(getVal("bloom-theme-mode"), setThemeMode, (v) => v);
			apply(getVal("bloom-theme-color"), setThemeColor, (v) => v);
			apply(getVal("bloom-theme-opacity"), setThemeOpacity, parseFloat);
			apply(getVal("bloom-theme-saturation"), setThemeSaturation, parseFloat);
			apply(getVal("bloom-theme-brightness"), setThemeBrightness, parseFloat);

			const widgetsVal = getVal("bloom-status-widgets");
			if (widgetsVal) {
				try {
					const parsed = JSON.parse(widgetsVal);
					if (parsed && Array.isArray(parsed.left) && Array.isArray(parsed.right)) {
						setStatusWidgets(parsed);
					}
				} catch {}
			}
		} catch (e) {
			console.error("Failed to load settings:", e);
		}
		// Also reveal the controls on failure, so a load error cannot trap the
		// user behind the opening indicator. A stale-mirror reload returns above.
		setIsLoaded(true);
	}, []);

	// The file write is authoritative. Serialize controls that change several
	// settings, and update the local mirror only after the backend confirms the
	// write. A failed save reloads the page from persisted values and leaves a
	// visible error instead of keeping an optimistic control value on screen.
	const saveSetting = (key: string, value: string | null): Promise<boolean> => {
		const operation = saveQueue.current.then(async () => {
			if (saveFailed.current) return false;
			try {
				await invoke<void>("save_setting", { key, value });
			} catch (error) {
				console.error(`Failed to save ${key}:`, error);
				saveFailed.current = true;
				sessionStorage.setItem("bloom-settings-save-error", "true");
				sessionStorage.setItem("bloom-settings-save-error-detail", String(error));
				setSaveErrorDetail(String(error));
				setSaveError(true);
				window.setTimeout(() => window.location.reload(), 0);
				return false;
			}
			try {
				if (value === null) localStorage.removeItem(key);
				else localStorage.setItem(key, value);
				sessionStorage.removeItem("bloom-settings-save-error");
				sessionStorage.removeItem("bloom-settings-save-error-detail");
			} catch (error) {
				// The file is saved; a mirror failure must not be reported as a failed write.
				console.warn("Settings mirror update failed:", error);
			}
			setSaveError(false);
			return true;
		});
		saveQueue.current = operation.then(() => {});
		return operation;
	};

	// Coordinates only need the backend settings file. Keep them out of the
	// browser's localStorage mirror while preserving the same queued/error path.
	const saveLocation = (
		key: "bloom-weather-lat" | "bloom-weather-lon",
		value: string | null
	): Promise<boolean> => {
		const operation = saveQueue.current.then(async () => {
			if (saveFailed.current) return false;
			try {
				await invoke<void>("save_setting", { key, value });
			} catch (error) {
				console.error(`Failed to save ${key}:`, error);
				saveFailed.current = true;
				sessionStorage.setItem("bloom-settings-save-error", "true");
				sessionStorage.setItem("bloom-settings-save-error-detail", String(error));
				setSaveErrorDetail(String(error));
				setSaveError(true);
				window.setTimeout(() => window.location.reload(), 0);
				return false;
			}
			try {
				localStorage.removeItem(key);
				sessionStorage.removeItem("bloom-settings-save-error");
				sessionStorage.removeItem("bloom-settings-save-error-detail");
			} catch (error) {
				console.warn("Settings mirror cleanup failed:", error);
			}
			setSaveError(false);
			return true;
		});
		saveQueue.current = operation.then(() => {});
		return operation;
	};

	const dismissSaveError = () => {
		sessionStorage.removeItem("bloom-settings-save-error");
		sessionStorage.removeItem("bloom-settings-save-error-detail");
		setSaveErrorDetail("");
		setSaveError(false);
	};

	// ── Initialize on mount ──
	useEffect(() => {
		loadAllSettings();

		isEnabled()
			.then(setAutostart)
			.catch(() => {});

		getVersion()
			.then((ver) => setAppVersion(ver || "3.1.2"))
			.catch(() => setAppVersion("3.1.2"));

		checkForUpdates(false);
	}, []);

	// ── Sync settings from other windows ──
	useSettingsSync({
		"bloom-agent-alerts-enabled": setAgentAlertsEnabled,
		"bloom-notch-mode": setNotchMode,
		"bloom-notch-edge-delay": setNotchEdgeDelay,
		"bloom-weather-enabled": setWeatherEnabled,
		"bloom-calendar-enabled": setCalendarEnabled,
		"bloom-calendar-monday-first": setCalendarMondayFirst,
		"bloom-notch-command-center-enabled": setControlsPanelEnabled,
		"bloom-notch-devices-enabled": setDevicesPanelEnabled,
		[chatPanelSetting]: setChatPanelEnabled,
		[googleCalendarPanelSetting]: setGoogleCalendarEnabled,
		[chatAvatarSetting]: (value: unknown) => setChatAvatar(normalizeChatAvatar(value)),
		"bloom-timer-sound-enabled": setTimerSoundEnabled,
		"bloom-music-mode-enabled": setMusicModeEnabled,
		"bloom-notch-remember-panel": setNotchRememberPanel,
		"bloom-notch-default-panel": (v: unknown) => setNotchDefaultPanel(asPanelChoice(v)),
		"bloom-music-compact-notch": setMusicCompactNotch,
		[mascotSetting]: { set: setMascotEnabled, defaultValue: true },
		[mascotPlaceSetting]: { set: (value: unknown) => setMascotPlace(asMascotPlace(value)), defaultValue: "island" },
		[mascotSizeSetting]: { set: (value: unknown) => setMascotSize(asMascotSize(value)), defaultValue: MASCOT_SIZE.initial },
		[mascotLockedSetting]: { set: setMascotLocked, defaultValue: false },
		[mascotCharacterSetting]: { set: (value: unknown) => setMascotCharacter(asMascotCharacter(value)), defaultValue: "rabbit" },
		[mascotReducedMotionSetting]: { set: setMascotReducedMotion, defaultValue: false },
		[mascotTimerGestureSetting]: { set: setMascotTimerGesture, defaultValue: true },
		"bloom-media-ambience-enabled": setMediaAmbienceEnabled,
		"bloom-media-compact-glow-enabled": setMediaCompactGlowEnabled,
		"bloom-media-layout": setMediaLayout,
		"bloom-corners-enabled": setCornersEnabled,
		"bloom-edge-shine-enabled": setEdgeShineEnabled,
		"bloom-notch-floating": { set: setNotchFloating, defaultValue: false },
		"bloom-privacy-keep-visible": { set: setKeepVisibleDuringCapture, defaultValue: false },
		"bloom-show-update-indicator": setShowUpdateIndicator,
		"bloom-time-format-24h": setTimeFormat24h,
		"bloom-low-battery-threshold": setLowBatteryThreshold,
		"bloom-scale": setScale,
		"bloom-temp-unit": (v) => setTempUnitFahrenheit(v === "fahrenheit"),
		"bloom-auto-update": setAutoUpdate,
		"bloom-theme-mode": setThemeMode,
		"bloom-theme-color": (value) => { if (!colorPreviewActive.current) setThemeColor(value); },
		"bloom-theme-opacity": setThemeOpacity,
		"bloom-theme-saturation": (value) => { if (!colorPreviewActive.current) setThemeSaturation(value); },
		"bloom-theme-brightness": (value) => { if (!colorPreviewActive.current) setThemeBrightness(value); },
		"bloom-weather-city": (v) => setCityName(v || ""),
		"bloom-language": {
			set: (v) => {
				const next = normalizeLanguageSetting(v);
				setLanguage(next);
				setLocale(resolveLanguage(next));
			},
			defaultValue: "system"
		}
	});

	// ── Listen for system accent changes (adaptive theme) ──
	useEffect(() => {
		const unlisten = listen<string>("system-accent-changed", (event) => {
			const mode = localStorage.getItem("bloom-theme-mode") || "dark";
			if (mode === "adaptive") {
				try {
					const hsl = hexToHsl(event.payload);
					setThemeSaturation(hsl.s / 100);
					setThemeBrightness(hsl.l / 100);
				} catch (e) {
					console.error("Failed to parse system accent color change HSL:", e);
				}
			}
		});
		return () => {
			unlisten.then((fn) => fn());
		};
	}, []);

	// ── City search debounce ──
	useEffect(() => {
		if (cityName.trim().length < 2) {
			setCitySearchResults([]);
			setShowCityDropdown(false);
			return;
		}

		const timeout = setTimeout(async () => {
			try {
				const res = await fetch(
					`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityName)}&count=5&language=${getLocale()}&format=json`
				);
				const data = await res.json();
				if (data.results && data.results.length > 0) {
					setCitySearchResults(
						data.results.map((r: any) => ({
							name: r.name,
							country: r.country || "",
							latitude: r.latitude,
							longitude: r.longitude
						}))
					);
					setShowCityDropdown(true);
				} else {
					setCitySearchResults([]);
				}
			} catch {
				setCitySearchResults([]);
			}
		}, 300);

		return () => clearTimeout(timeout);
	}, [cityName]);

	// ── Update checker ──
	const checkForUpdates = async (manual = true) => {
		const showCheckStatus = (next: "checking" | "available" | "uptodate" | "error") =>
			setUpdateStatus((current) => current === "downloading" || current === "installing" ? current : next);
		showCheckStatus("checking");
		try {
			const result = await invoke<UpdateCheckResult>("check_for_updates", { force: manual });
			setUpdateVersion(result.available ? result.version ?? "" : "");
			setUpdateNotes(result.available ? result.body?.trim() ?? "" : "");
			showCheckStatus(result.available ? "available" : "uptodate");
		} catch (e) {
			console.error("Updater error:", e);
			showCheckStatus("error");
		}
	};

	const installUpdate = async () => {
		try {
			setUpdateStatus("downloading");
			await invoke("install_update");
			setUpdateStatus("idle");
		} catch (e) {
			console.error(e);
			setUpdateStatus("error");
		}
	};

	// Reflect install progress triggered from any window (including auto-update).
	useEffect(() => {
		const stopChecks = listen<UpdateCheckResult>("update-available", ({ payload }) => {
			setUpdateVersion(payload.available ? payload.version ?? "" : "");
			setUpdateNotes(payload.available ? payload.body?.trim() ?? "" : "");
			setUpdateStatus((current) => {
				if (current === "downloading" || current === "installing") return current;
				return payload.available ? "available" : "uptodate";
			});
		});
		const unlisten = listen<{ status: string; progress?: number }>(
			"auto-update-status",
			(event) => {
				switch (event.payload.status) {
					case "downloading":
						setUpdateStatus("downloading");
						break;
					case "installing":
						setUpdateStatus("installing");
						break;
					case "failed":
						setUpdateStatus("error");
						break;
					case "done":
						setUpdateStatus((prev) =>
							prev === "downloading" || prev === "installing" ? "idle" : prev
						);
						break;
				}
			}
		);
		return () => {
			void stopChecks.then((fn) => fn()).catch(console.error);
			unlisten.then((fn) => fn());
		};
	}, []);

	// ── Autostart ──
	const toggleAutostart = async () => {
		try {
			const currentlyEnabled = await isEnabled();
			if (currentlyEnabled) {
				await disable();
				setAutostart(false);
			} else {
				await enable();
				await invoke("repair_autostart");
				setAutostart(true);
			}
		} catch (err) {}
	};

	// ── Simple boolean toggles ──
	const toggleWeather = () => {
		const next = !weatherEnabled;
		setWeatherEnabled(next);
		saveSetting("bloom-weather-enabled", String(next));
	};

	// The notch needs at least one panel, so the last one on can't be turned off.
	const enabledPanelCount =
		Number(calendarEnabled) + Number(controlsPanelEnabled) + Number(chatPanelEnabled) +
		Number(devicesPanelEnabled) + Number(googleCalendarEnabled);

	const toggleChatPanel = () => {
		const next = !chatPanelEnabled;
		if (!next && enabledPanelCount <= 1) return;
		setChatPanelEnabled(next);
		void saveSetting(chatPanelSetting, String(next));
	};

	const toggleGoogleCalendar = () => {
		const next = !googleCalendarEnabled;
		if (!next && enabledPanelCount <= 1) return;
		setGoogleCalendarEnabled(next);
		void saveSetting(googleCalendarPanelSetting, String(next));
	};

	const changeChatAvatar = async (value: string) => {
		const next = normalizeChatAvatar(value);
		if (value && !next) return false;
		if (!(await saveSetting(chatAvatarSetting, next))) return false;
		setChatAvatar(next);
		return true;
	};

	const toggleCalendarMondayFirst = () => {
		const next = !calendarMondayFirst;
		setCalendarMondayFirst(next);
		saveSetting("bloom-calendar-monday-first", String(next));
	};

	const toggleCalendar = () => {
		const next = !calendarEnabled;
		if (!next && enabledPanelCount <= 1) return;
		setCalendarEnabled(next);
		saveSetting("bloom-calendar-enabled", String(next));
	};

	const toggleControlsPanel = () => {
		const next = !controlsPanelEnabled;
		if (!next && enabledPanelCount <= 1) return;
		setControlsPanelEnabled(next);
		saveSetting("bloom-notch-command-center-enabled", String(next));
	};

	const toggleDevicesPanel = () => {
		const next = !devicesPanelEnabled;
		if (!next && enabledPanelCount <= 1) return;
		setDevicesPanelEnabled(next);
		saveSetting("bloom-notch-devices-enabled", String(next));
	};

	const toggleTimerSound = () => {
		const next = !timerSoundEnabled;
		setTimerSoundEnabled(next);
		saveSetting("bloom-timer-sound-enabled", String(next));
	};

	const toggleMusicMode = () => {
		const next = !musicModeEnabled;
		setMusicModeEnabled(next);
		saveSetting("bloom-music-mode-enabled", String(next));
	};

	const toggleNotchRememberPanel = () => {
		const next = !notchRememberPanel;
		setNotchRememberPanel(next);
		saveSetting("bloom-notch-remember-panel", String(next));
	};

	const changeNotchDefaultPanel = (panel: NotchPanelChoice) => {
		setNotchDefaultPanel(panel);
		saveSetting("bloom-notch-default-panel", panel);
	};

	const toggleMusicCompactNotch = () => {
		const next = !musicCompactNotch;
		setMusicCompactNotch(next);
		saveSetting("bloom-music-compact-notch", String(next));
	};

	const toggleMascot = () => {
		const next = !mascotEnabled;
		setMascotEnabled(next);
		saveSetting(mascotSetting, String(next));
	};

	const mascotPlacement = {
		place: mascotPlace,
		size: mascotSize,
		locked: mascotLocked,
		character: mascotCharacter,
		reducedMotion: mascotReducedMotion,
		timerGesture: mascotTimerGesture,
		changeCharacter: (character: string) => {
			const next = asMascotCharacter(character);
			setMascotCharacter(next);
			saveSetting(mascotCharacterSetting, next);
		},
		toggleReducedMotion: () => {
			setMascotReducedMotion(!mascotReducedMotion);
			saveSetting(mascotReducedMotionSetting, String(!mascotReducedMotion));
		},
		toggleTimerGesture: () => {
			setMascotTimerGesture(!mascotTimerGesture);
			saveSetting(mascotTimerGestureSetting, String(!mascotTimerGesture));
		},
		changePlace: (place: string) => {
			setMascotPlace(asMascotPlace(place));
			saveSetting(mascotPlaceSetting, asMascotPlace(place));
		},
		changeSize: (size: number) => {
			setMascotSize(asMascotSize(size));
			saveSetting(mascotSizeSetting, String(asMascotSize(size)));
		},
		toggleLocked: () => {
			setMascotLocked(!mascotLocked);
			saveSetting(mascotLockedSetting, String(!mascotLocked));
		},
		resetPosition: () => saveSetting(mascotPositionSetting, "")
	};

	const toggleShelfPersist = () => {
		const next = !shelfPersist;
		setShelfPersist(next);
		saveSetting("bloom-shelf-persist", String(next));
	};

	const toggleMediaLayout = (layout: "classic" | "compact") => {
		setMediaLayout(layout);
		saveSetting("bloom-media-layout", layout);
	};

	const toggleAmbience = () => {
		const next = !mediaAmbienceEnabled;
		setMediaAmbienceEnabled(next);
		saveSetting("bloom-media-ambience-enabled", String(next));
	};

	const toggleCompactGlow = () => {
		const next = !mediaCompactGlowEnabled;
		setMediaCompactGlowEnabled(next);
		saveSetting("bloom-media-compact-glow-enabled", String(next));
	};

	const toggleEdgeShine = () => {
		const next = !edgeShineEnabled;
		setEdgeShineEnabled(next);
		saveSetting("bloom-edge-shine-enabled", String(next));
	};
	const changeNotchShape = (shape: string) => {
		const floating = shape === "floating";
		setNotchFloating(floating);
		void saveSetting("bloom-notch-floating", String(floating));
	};
	const toggleKeepVisibleDuringCapture = () => {
		const next = !keepVisibleDuringCapture;
		setKeepVisibleDuringCapture(next);
		void saveSetting("bloom-privacy-keep-visible", String(next));
	};
	const toggleCorners = () => {
		const next = !cornersEnabled;
		setCornersEnabled(next);
		saveSetting("bloom-corners-enabled", String(next));
	};

	const toggleUpdateIndicator = () => {
		const next = !showUpdateIndicator;
		setShowUpdateIndicator(next);
		saveSetting("bloom-show-update-indicator", String(next));
	};

	const toggleTimeFormat24h = () => {
		const next = !timeFormat24h;
		setTimeFormat24h(next);
		saveSetting("bloom-time-format-24h", String(next));
	};

	const toggleTempUnit = () => {
		const next = !tempUnitFahrenheit;
		setTempUnitFahrenheit(next);
		saveSetting("bloom-temp-unit", next ? "fahrenheit" : "celsius");
	};

	const toggleAutoUpdate = () => {
		const next = !autoUpdate;
		setAutoUpdate(next);
		saveSetting("bloom-auto-update", String(next));
	};

	const handleLanguageChange = (code: string) => {
		const next = normalizeLanguageSetting(code);
		setLanguage(next);
		setLocale(resolveLanguage(next));
		saveSetting("bloom-language", next);
	};

	// ── Value setters ──
	const setNotchModeValue = (newMode: string) => {
		setNotchMode(newMode);
		saveSetting("bloom-notch-mode", newMode);
	};

	const handleNotchEdgeDelayChange = (val: number) => {
		setNotchEdgeDelay(val);
		saveSetting("bloom-notch-edge-delay", val.toString());
	};

	const handleThresholdChange = (val: number) => {
		setLowBatteryThreshold(val);
		saveSetting("bloom-low-battery-threshold", val.toString());
	};

	const handleScaleChange = (val: number) => {
		setScale(val);
		saveSetting("bloom-scale", val.toString());
	};

	const handleWidgetsChange = (config: WidgetConfig) => {
		setStatusWidgets(config);
		saveSetting("bloom-status-widgets", JSON.stringify(config));
	};

	// ── Theme handlers ──
	flushColor.current = () => {
		window.clearTimeout(colorTimer.current);
		const pending = queuedColor.current;
		if (!pending) return;
		queuedColor.current = null;
		const revision = colorRevision.current;
		void Promise.all([
			saveSetting("bloom-theme-color", pending.color),
			saveSetting("bloom-theme-saturation", String(pending.saturation)),
			saveSetting("bloom-theme-brightness", String(pending.brightness))
		]).then(() => {
			if (revision !== colorRevision.current) return;
			colorPreviewActive.current = false;
			return emit("rabi-theme-color-preview", null);
		}).catch(console.error);
	};

	const handleThemeModeChange = async (mode: string) => {
		flushColor.current();
		setThemeMode(mode);
		saveSetting("bloom-theme-mode", mode);

		if (mode === "adaptive") {
			try {
				const accentHex = await invoke<string>("get_system_accent_color");
				const hsl = hexToHsl(accentHex);
				setThemeSaturation(hsl.s / 100);
				saveSetting("bloom-theme-saturation", String(hsl.s / 100));
				setThemeBrightness(hsl.l / 100);
				saveSetting("bloom-theme-brightness", String(hsl.l / 100));
			} catch (e) {
				console.error("Failed to parse adaptive accent HSL:", e);
			}
		}
	};

	const handleThemeColorChange = (color: string) => {
		const hsl = hexToHsl(color);
		const next = { color, opacity: themeOpacity, saturation: hsl.s / 100, brightness: hsl.l / 100 };
		colorRevision.current++;
		colorPreviewActive.current = true;
		queuedColor.current = next;
		setThemeColor(color);
		setThemeSaturation(next.saturation);
		setThemeBrightness(next.brightness);
		void applyTheme("custom", next.color, next.opacity, next.saturation, next.brightness);
		void emit("rabi-theme-color-preview", next).catch(console.error);
		window.clearTimeout(colorTimer.current);
		colorTimer.current = window.setTimeout(() => flushColor.current(), 140);
	};

	const handleOpacityChange = (value: number) => {
		flushColor.current();
		setThemeOpacity(value);
		saveSetting("bloom-theme-opacity", String(value));
	};

	const handleSaturationChange = (value: number) => {
		flushColor.current();
		setThemeSaturation(value);
		saveSetting("bloom-theme-saturation", String(value));
	};

	const handleBrightnessChange = (value: number) => {
		flushColor.current();
		setThemeBrightness(value);
		saveSetting("bloom-theme-brightness", String(value));
	};

	// ── City search ──
	const selectCity = async (city: {
		name: string;
		country: string;
		latitude: number;
		longitude: number;
	}) => {
		setCityName(city.name);
		setShowCityDropdown(false);
		setCitySearchResults([]);
		const saved =
			(await saveLocation("bloom-weather-lat", city.latitude.toString())) &&
			(await saveLocation("bloom-weather-lon", city.longitude.toString())) &&
			(await saveSetting("bloom-weather-city", city.name));
		if (saved) emit("weather-refresh", { lat: city.latitude, lon: city.longitude });
	};

	const handleCityClear = async () => {
		setCityName("");
		setShowCityDropdown(false);
		setCitySearchResults([]);
		const saved =
			(await saveLocation("bloom-weather-lat", null)) &&
			(await saveLocation("bloom-weather-lon", null)) &&
			(await saveSetting("bloom-weather-city", null));
		if (saved) emit("weather-refresh", true);
	};

	// ── Reset to defaults ──
	const resetToDefaults = async () => {
		try {
			const { ask } = await import("@tauri-apps/plugin-dialog");
			const confirmed = await ask(t("settings.dialogs.resetBody"), {
				title: t("settings.dialogs.resetTitle"),
				kind: "warning",
				okLabel: t("settings.dialogs.resetConfirm"),
				cancelLabel: t("common.cancel")
			});
			if (!confirmed) return;

			await invoke("reset_settings");

			// settings.json is cleared, but every window also caches bloom keys
			// in localStorage; drop them so the restart can't resurrect values.
			// The first-run/version sentinels are lifecycle markers, not
			// preferences — keeping them avoids replaying the splash, which
			// would also re-trigger the first-run autostart enable.
			const keep = new Set(["bloom-first-run", "bloom-app-version"]);
			for (const key of Object.keys(localStorage)) {
				if (key.startsWith("bloom-") && !keep.has(key)) localStorage.removeItem(key);
			}

			await invoke("restart_bloom").catch(console.error);
		} catch (e) {
			console.error("Reset failed:", e);
		}
	};

	// ── Export / Import ──
	// The backend opens the native dialog and owns the file path, so these
	// cannot be used to read or write arbitrary files from a webview.
	const handleExportSettings = async () => {
		setExportStatus("exporting");
		try {
			const filePath = await invoke<string | null>("export_settings_to_file", {
				title: t("settings.dialogs.exportTitle")
			});
			if (filePath) {
				setExportStatus("success");
				setTimeout(() => setExportStatus("idle"), 2000);
			} else {
				setExportStatus("idle");
			}
		} catch (e) {
			console.error("Export failed:", e);
			setExportStatus("error");
			setTimeout(() => setExportStatus("idle"), 3000);
		}
	};

	const handleImportSettings = async () => {
		setImportStatus("importing");
		try {
			const filePath = await invoke<string | null>("import_settings_from_file", {
				title: t("settings.dialogs.importTitle")
			});
			if (filePath) {
				await loadAllSettings();
				setImportStatus("success");
				setTimeout(() => setImportStatus("idle"), 2000);
			} else {
				setImportStatus("idle");
			}
		} catch (e) {
			console.error("Import failed:", e);
			setImportStatus("error");
			setTimeout(() => setImportStatus("idle"), 3000);
		}
	};

	return {
		agentAlertsEnabled,
		toggleAgentAlerts: () => { void saveSetting("bloom-agent-alerts-enabled", String(!agentAlertsEnabled)); },
		isLoaded,
		flushPendingSaves,
		saveError,
		saveErrorDetail,
		dismissSaveError,
		// System
		autostart,
		toggleAutostart,
		language,
		handleLanguageChange,
		autoUpdate,
		toggleAutoUpdate,
		lowBatteryThreshold,
		handleThresholdChange,
		timeFormat24h,
		toggleTimeFormat24h,
		showUpdateIndicator,
		toggleUpdateIndicator,
		scale,
		handleScaleChange,
		cornersEnabled,
		toggleCorners,
		edgeShineEnabled,
		notchFloating,
		keepVisibleDuringCapture,
		toggleKeepVisibleDuringCapture,
		changeNotchShape,
		toggleEdgeShine,

		// Theme
		themeMode,
		handleThemeModeChange,
		themeColor,
		handleThemeColorChange,
		themeOpacity,
		handleOpacityChange,
		themeSaturation,
		handleSaturationChange,
		themeBrightness,
		handleBrightnessChange,

		// Notch
		notchMode,
		setNotchModeValue,
		notchEdgeDelay,
		handleNotchEdgeDelayChange,
		calendarMondayFirst,
		toggleCalendarMondayFirst,
		calendarEnabled,
		toggleCalendar,
		controlsPanelEnabled,
		toggleControlsPanel,
		devicesPanelEnabled,
		toggleDevicesPanel,
		chatPanelEnabled,
		googleCalendarEnabled,
		toggleGoogleCalendar,
		toggleChatPanel,
		chatAvatar,
		changeChatAvatar,
		enabledPanelCount,
		timerSoundEnabled,
		toggleTimerSound,
		musicModeEnabled,
		toggleMusicMode,
		notchRememberPanel,
		toggleNotchRememberPanel,
		notchDefaultPanel,
		changeNotchDefaultPanel,
		musicCompactNotch,
		toggleMusicCompactNotch,
		mascotEnabled,
		toggleMascot,
		mascotPlacement,
		shelfPersist,
		toggleShelfPersist,
		mediaLayout,
		toggleMediaLayout,
		mediaAmbienceEnabled,
		toggleAmbience,
		mediaCompactGlowEnabled,
		toggleCompactGlow,

		// Weather
		weatherEnabled,
		toggleWeather,
		tempUnitFahrenheit,
		toggleTempUnit,
		cityName,
		setCityName,
		citySearchResults,
		showCityDropdown,
		setShowCityDropdown,
		selectCity,
		handleCityClear,

		// Widgets
		statusWidgets,
		handleWidgetsChange,


		// Updates
		updateStatus,
		updateVersion,
		updateNotes,
		appVersion,
		checkForUpdates,
		installUpdate,

		// Import / Export
		exportStatus,
		importStatus,
		handleExportSettings,
		handleImportSettings,

		// Utilities
		restartBloom: () => invoke("restart_bloom"),
		resetToDefaults,
		quitBloom: () => invoke("quit_bloom")
	};
}
