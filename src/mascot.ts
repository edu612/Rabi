import { deviceArtFor, type DeviceIdentity } from "./devices/deviceArtFor";
import type { DeviceArtKey } from "./devices/art";

export const mascotSetting = "bloom-mascot-enabled";

/** On unless turned off by hand, so people who update from a version without it get it too. */
export const asMascotEnabled = (value: unknown): boolean => String(value) !== "false";

export type MascotMood = "calm" | "dancing" | "sleeping" | "hot";

/** Without keyboard or mouse input for this long, the rabbit falls asleep. */
export const SLEEP_AFTER_SECONDS = 120;

const HOT_AT = 90;
const COOL_AT = 70;
const HOT_SAMPLES = 2;

export interface Heat {
	hot: boolean;
	samples: number;
}

/** Ignores one-sample spikes, and cools only well below the hot threshold. */
export function nextHeat(previous: Heat, cpu: number): Heat {
	if (previous.hot) return cpu < COOL_AT ? { hot: false, samples: 0 } : previous;
	const samples = cpu >= HOT_AT ? previous.samples + 1 : 0;
	return { hot: samples >= HOT_SAMPLES, samples };
}

export function mascotMood(signals: { hot: boolean; playing: boolean; idleSeconds: number }): MascotMood {
	if (signals.hot) return "hot";
	if (signals.playing) return "dancing";
	return signals.idleSeconds >= SLEEP_AFTER_SECONDS ? "sleeping" : "calm";
}

export function wearsHeadphones(
	devices: (DeviceIdentity & { connected: boolean })[] | null,
	wired: { class: string }[],
	lookFor: (name: string) => DeviceArtKey | null = () => null
): boolean {
	return (
		wired.some((device) => device.class.startsWith("jack-")) ||
		(devices ?? []).some(
			(device) =>
				device.connected &&
				device.kind === "audio" &&
				(lookFor(device.name) ?? deviceArtFor(device)) !== "speaker"
		)
	);
}

/* Settings for the floating rabbit. */
export const mascotPlaceSetting = "bloom-mascot-placement";
export const mascotSizeSetting = "bloom-mascot-size";
export const mascotLockedSetting = "bloom-mascot-locked";
/** "x,y" of the window's bottom centre in physical pixels; empty means the default corner. */
export const mascotPositionSetting = "bloom-mascot-position";

export type MascotPlace = "island" | "floating";
export const MASCOT_SIZE = { min: 70, max: 240, initial: 120 };

export const asMascotPlace = (value: unknown): MascotPlace => (value === "floating" ? "floating" : "island");

export function asMascotSize(value: unknown): number {
	const size = Number(value);
	return value != null && value !== "" && Number.isFinite(size)
		? Math.min(MASCOT_SIZE.max, Math.max(MASCOT_SIZE.min, size))
		: MASCOT_SIZE.initial;
}

export function asMascotAnchor(value: unknown): [number, number] | null {
	const match = /^(-?\d+),(-?\d+)$/.exec(String(value ?? ""));
	return match ? [Number(match[1]), Number(match[2])] : null;
}

/** What the island tells the floating window, which has no signals of its own. */
export interface MascotState {
	mood: MascotMood;
	headphones: boolean;
}
