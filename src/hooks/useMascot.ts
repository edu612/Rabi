import { useCallback, useEffect, useRef, useState } from "react";
import { emitTo, listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import {
	asMascotAnchor, asMascotEnabled, asMascotPlace, asMascotSize, mascotLockedSetting, mascotPlaceSetting,
	mascotPositionSetting, mascotSetting, mascotSizeSetting, type MascotPlace, type MascotState
} from "../mascot";
import { useSettingsSync } from "./useSettingsSync";

/** True while a player that Windows has no media controls for is audible. */
export function usePlayerAudible(enabled: boolean): boolean {
	const [audible, setAudible] = useState(false);
	useEffect(() => {
		if (!enabled) {
			setAudible(false);
			return;
		}
		let disposed = false;
		const unlisten = listen<boolean>("mascot-player", ({ payload }) => setAudible(payload));
		void unlisten
			.then(() => invoke<boolean>("mascot_player_audible"))
			.then((value) => { if (!disposed) setAudible(value); })
			.catch(console.error);
		return () => {
			disposed = true;
			void unlisten.then((stop) => stop());
		};
	}, [enabled]);
	return audible;
}

/** Where the rabbit lives, as saved in Settings. */
export function useMascotPlacement() {
	const [place, setPlace] = useState<MascotPlace>(() => asMascotPlace(localStorage.getItem(mascotPlaceSetting)));
	const [size, setSize] = useState(() => asMascotSize(localStorage.getItem(mascotSizeSetting)));
	const [locked, setLocked] = useState(() => localStorage.getItem(mascotLockedSetting) === "true");
	const anchor = useRef(asMascotAnchor(localStorage.getItem(mascotPositionSetting)));
	const [resets, setResets] = useState(0);

	const setPosition = useCallback((value: unknown) => {
		anchor.current = asMascotAnchor(value);
		// A saved drag is already on screen; only a cleared position moves it.
		if (!anchor.current) setResets((count) => count + 1);
	}, []);

	const load = useCallback((read: (key: string) => unknown) => {
		setPlace(asMascotPlace(read(mascotPlaceSetting)));
		setSize(asMascotSize(read(mascotSizeSetting)));
		setLocked(String(read(mascotLockedSetting)) === "true");
		anchor.current = asMascotAnchor(read(mascotPositionSetting));
	}, []);

	return { place, setPlace, size, setSize, locked, setLocked, anchor, resets, setPosition, load };
}

/** Keeps the floating window matching the settings, and tells it how to feel. */
export function useFloatingMascot(
	ready: boolean,
	visible: boolean,
	{ size, locked, anchor, resets }: Pick<ReturnType<typeof useMascotPlacement>, "size" | "locked" | "anchor" | "resets">,
	state: MascotState
): void {
	const appliedResets = useRef(resets);
	// One call at a time and in order: a late "show" must not undo a "hide".
	const queue = useRef<Promise<unknown>>(Promise.resolve());
	useEffect(() => {
		if (!ready) return;
		const reposition = appliedResets.current !== resets;
		appliedResets.current = resets;
		queue.current = queue.current
			.then(() => invoke("mascot_window_sync", { visible, size, locked, anchor: anchor.current, reposition }))
			.catch(console.error);
	}, [ready, visible, size, locked, resets, anchor]);

	const { mood, headphones } = state;
	useEffect(() => {
		if (!visible) return;
		const send = () => void emitTo("mascot", "mascot-state", { mood, headphones }).catch(console.error);
		send();
		const unlisten = listen("mascot-ready", send);
		return () => void unlisten.then((stop) => stop());
	}, [visible, mood, headphones]);
}

/** The few mascot settings offered next to its demo, saved as they change. */
export function useMascotQuickSettings() {
	const [enabled, setEnabled] = useState(() => asMascotEnabled(localStorage.getItem(mascotSetting)));
	const [place, setPlace] = useState<MascotPlace>(() => asMascotPlace(localStorage.getItem(mascotPlaceSetting)));
	const [size, setSize] = useState(() => asMascotSize(localStorage.getItem(mascotSizeSetting)));
	const queue = useRef<Promise<unknown>>(Promise.resolve());

	const apply = useCallback((key: string, value: unknown) => {
		if (key === mascotSetting) setEnabled(asMascotEnabled(value));
		else if (key === mascotPlaceSetting) setPlace(asMascotPlace(value));
		else if (key === mascotSizeSetting) setSize(asMascotSize(value));
	}, []);

	useEffect(() => {
		invoke<Record<string, unknown>>("load_settings")
			.then((saved) => {
				for (const key of [mascotSetting, mascotPlaceSetting, mascotSizeSetting]) apply(key, saved[key]);
			})
			.catch(console.error);
	}, [apply]);

	useSettingsSync({
		[mascotSetting]: { set: (value) => apply(mascotSetting, value), defaultValue: true },
		[mascotPlaceSetting]: { set: (value) => apply(mascotPlaceSetting, value), defaultValue: "island" },
		[mascotSizeSetting]: { set: (value) => apply(mascotSizeSetting, value), defaultValue: "" }
	});

	const change = useCallback((key: string, value: string) => {
		apply(key, value);
		// In order, so a dragged slider ends on its last value.
		queue.current = queue.current
			.then(() => invoke("save_setting", { key, value }))
			.then(() => localStorage.setItem(key, value))
			.catch(console.error);
	}, [apply]);

	return { enabled, place, size, change };
}
