import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useSettingsSync } from "./useSettingsSync";

const setting = "bloom-download-notices";
export type IslandDownload = { path: string; name: string; bytes: number; modifiedAt: number };
type Status = { available: boolean; items: IslandDownload[] };

export function useIslandDownloads(main: boolean, visible: boolean) {
	const [enabled, setEnabled] = useState(() => localStorage.getItem(setting) !== "false");
	const [available, setAvailable] = useState<boolean | null>(null);
	const [items, setItems] = useState<IslandDownload[]>([]);
	const [pending, setPending] = useState<IslandDownload | null>(null);
	const [unread, setUnread] = useState(0);
	useSettingsSync({ [setting]: { set: setEnabled, defaultValue: true } });

	useEffect(() => {
		if (!main) return;
		let disposed = false;
		let observed = false;
		let watchChanged = false;
		if (!enabled) {
			setPending(null);
			setUnread(0);
			setItems([]);
		}
		const listeners = Promise.all([
			listen<IslandDownload>("rabi-download-ready", ({ payload }) => {
				if (disposed || !enabled) return;
				observed = true;
				setItems((previous) => [payload, ...previous.filter((item) => item.path !== payload.path)].slice(0, 12));
				setPending(payload);
				setUnread((count) => Math.min(count + 1, 12));
			}),
			listen<boolean>("rabi-download-watcher", ({ payload }) => {
				if (!disposed) { watchChanged = true; setAvailable(payload); }
			})
		]);
		void listeners.then(() => invoke<Status>("recent_downloads")).then((status) => {
			if (disposed) return;
			if (!watchChanged) setAvailable(status.available);
			setItems((previous) => {
				if (!observed) return status.items;
				return [...previous, ...status.items.filter((item) => !previous.some((old) => old.path === item.path))].slice(0, 12);
			});
		}).catch(() => { if (!disposed) setAvailable(false); });
		return () => {
			disposed = true;
			void listeners.then((callbacks) => callbacks.forEach((stop) => stop())).catch(console.error);
		};
	}, [main, enabled]);

	useEffect(() => {
		if (!pending || !visible) return;
		const timer = window.setTimeout(() => setPending(null), 8_000);
		return () => window.clearTimeout(timer);
	}, [pending, visible]);

	return {
		enabled, available, items, unread,
		notice: enabled && visible ? pending : null,
		markRead: () => { setPending(null); setUnread(0); },
		async toggle() {
			const value = String(!enabled);
			await invoke("save_setting", { key: setting, value });
			localStorage.setItem(setting, value);
			setEnabled(!enabled);
		}
	};
}
