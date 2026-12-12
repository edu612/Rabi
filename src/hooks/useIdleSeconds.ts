import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { SLEEP_AFTER_SECONDS } from "../mascot";

/** Seconds since the last keyboard or mouse input, checked faster while asleep. */
export function useIdleSeconds(enabled: boolean): number {
	const [seconds, setSeconds] = useState(0);
	const asleep = seconds >= SLEEP_AFTER_SECONDS;

	useEffect(() => {
		if (!enabled) {
			setSeconds(0);
			return;
		}
		let disposed = false;
		const interval = setInterval(() => {
			invoke<number>("get_idle_seconds")
				.then((value) => {
					// Only the sleep boundary matters; don't re-render the notch for each second.
					if (!disposed) setSeconds(value >= SLEEP_AFTER_SECONDS ? SLEEP_AFTER_SECONDS : 0);
				})
				.catch(() => {});
		}, asleep ? 1000 : 5000);
		return () => {
			disposed = true;
			clearInterval(interval);
		};
	}, [enabled, asleep]);

	return seconds;
}
