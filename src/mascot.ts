import { deviceArtFor, type DeviceIdentity } from "./devices/deviceArtFor";
import type { DeviceArtKey } from "./devices/art";

export const mascotSetting = "bloom-mascot-enabled";

/** On unless turned off by hand, so people who update from a version without it get it too. */
export const asMascotEnabled = (value: unknown): boolean => String(value) !== "false";

export type MascotMood = "calm" | "dancing" | "sleeping" | "hot";
export const mascotCharacters = ["rabbit", "cat", "robot"] as const;
export type MascotCharacter = typeof mascotCharacters[number];
export const mascotCharacterSetting = "bloom-mascot-character";
export const mascotReducedMotionSetting = "bloom-mascot-reduced-motion";
export const mascotIdleSetting = "bloom-mascot-show-idle";
export const mascotTimerGestureSetting = "bloom-mascot-timer-gesture";

export const asMascotCharacter = (value: unknown): MascotCharacter =>
	value === "cat" || value === "robot" ? value : "rabbit";

export type MascotCue = "reach" | "catch" | "timer" | "transfer" | "sent" | "retry" | "feed" |
	"agent-thinking" | "agent-attention" | "agent-ready" | "agent-warning" | "reminder" | "download";

export const timerAlarmDismissedEvent = "timer-alarm-dismissed";
export const MASCOT_DROP_HOLD_MS = 850;

export type ShelfDragPosition = { x: number; y: number };

export function isMascotDropTarget(
	point: ShelfDragPosition | undefined,
	bounds: { left: number; top: number; right: number; bottom: number } | undefined,
	dpi: number
): boolean {
	if (!point || !bounds || dpi <= 0) return false;
	const x = point.x / dpi;
	const y = point.y / dpi;
	return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
}

export function shelfMascotCue(dragging: boolean, saved: boolean): MascotCue | undefined {
	if (dragging) return "reach";
	return saved ? "catch" : undefined;
}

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
	character: MascotCharacter;
	reducedMotion: boolean;
	timerGesture: boolean;
}
