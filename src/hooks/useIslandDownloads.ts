import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useSettingsSync } from "./useSettingsSync";

const setting = "bloom-download-notices";
export type IslandDownload = { path: string; name: string; bytes: number; modifiedAt: number };
type SavedFile = { path: string; name: string; folder: string; detail?: string };
type Status = { available: boolean; items: IslandDownload[] };

export function useIslandDownloads(main: boolean, visible: boolean) {
	const [enabled, setEnabled] = useState(() => localStorage.getItem(setting) !== "false");
	const [available, setAvailable] = useState<boolean | null>(null);
	const [items, setItems] = useState<IslandDownload[]>([]);
	const [pending, setPending] = useState<IslandDownload | null>(null);
	const [saved, setSaved] = useState<SavedFile | null>(null);
	const recentSave = useRef<{ path: string; time: number } | null>(null);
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
				const previous = recentSave.current;
				if (previous && Date.now() - previous.time < 20_000 &&
					previous.path.toLowerCase().replace(/\//g, "\\") === payload.path.toLowerCase().replace(/\//g, "\\")) return;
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

	useEffect(() => {
		if (!saved || !visible) return;
		const timer = window.setTimeout(() => setSaved(null), 8_000);
		return () => window.clearTimeout(timer);
	}, [saved, visible]);

	return {
		enabled, available, items, unread,
		notice: enabled && visible && !saved ? pending : null,
		saved: visible ? saved : null,
		notifySaved(path: string, detail?: string) {
			const split = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
			recentSave.current = { path, time: Date.now() };
			setPending((old) => old?.path.toLowerCase() === path.toLowerCase() ? null : old);
			setSaved({ path, name: path.slice(split + 1), folder: split === 2 ? path.slice(0, 3) : path.slice(0, split), detail });
		},
		clearSaved: () => setSaved(null),
		clearNotice: (path: string) => setPending((item) => item?.path === path ? null : item),
		markRead: () => { setPending(null); setUnread(0); },
		async toggle() {
			const value = String(!enabled);
			await invoke("save_setting", { key: setting, value });
			localStorage.setItem(setting, value);
			setEnabled(!enabled);
		}
	};
}
