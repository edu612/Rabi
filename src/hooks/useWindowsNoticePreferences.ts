import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useSettingsSync } from "./useSettingsSync";

export type NoticePause = { until: number; app: string | null };
const enabledKey = "bloom-windows-notifications";
const pauseKey = "bloom-windows-notice-pause";

function parsePause(value: unknown): NoticePause | null {
	if (typeof value !== "string") return null;
	try {
		const pause = JSON.parse(value) as NoticePause | null;
		return pause && Number.isFinite(pause.until) && (pause.app === null || typeof pause.app === "string")
			? { until: pause.until, app: pause.app } : null;
	} catch {
		return null;
	}
}

export function useWindowsNoticePreferences() {
	const [enabled, setEnabled] = useState(() => {
		const value = localStorage.getItem(enabledKey) ?? localStorage.getItem("rabi-windows-notifications-v2");
		return value !== "false";
	});
	const [pause, setPause] = useState(() => parsePause(localStorage.getItem(pauseKey) ?? localStorage.getItem("rabi-windows-notice-pause")));
	const revision = useRef({ enabled: 0, pause: 0 });

	const syncEnabled = (value: unknown) => {
		revision.current.enabled++;
		setEnabled(value !== false && value !== "false");
	};
	const syncPause = (value: unknown) => {
		revision.current.pause++;
		setPause(parsePause(value));
	};
	useSettingsSync({
		[enabledKey]: { set: syncEnabled, defaultValue: true },
		[pauseKey]: { set: syncPause, defaultValue: "null" }
	});
	useEffect(() => {
		let disposed = false;
		const before = { ...revision.current };
		void invoke<Record<string, unknown>>("load_settings").then((settings) => {
			if (disposed) return;
			if (before.enabled === revision.current.enabled && enabledKey in settings) {
				setEnabled(settings[enabledKey] !== false && settings[enabledKey] !== "false");
			}
			if (before.pause === revision.current.pause && pauseKey in settings) {
				setPause(parsePause(settings[pauseKey]));
			}
		}).catch(console.error);
		return () => { disposed = true; };
	}, []);

	const saveEnabled = useCallback(async (next: boolean) => {
		revision.current.enabled++;
		await invoke("save_setting", { key: enabledKey, value: String(next) });
		localStorage.setItem(enabledKey, String(next));
		setEnabled(next);
	}, []);
	const savePause = useCallback(async (next: NoticePause | null) => {
		revision.current.pause++;
		const value = JSON.stringify(next);
		await invoke("save_setting", { key: pauseKey, value });
		localStorage.setItem(pauseKey, value);
		setPause(next);
	}, []);

	return { enabled, pause, saveEnabled, savePause };
}
