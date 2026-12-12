import type { MascotCharacter, MascotCue, MascotMood } from "./mascot";

/*
 * The mascots' body language. A choreography gives the pose it aims for, and
 * springs take it there, so moves overlap, overshoot and settle instead of
 * jumping between keyframes. Units are the drawing's (a 32 x 34 box).
 */

export interface Pose {
	x: number;
	/** Height above the ground; negative is up. */
	y: number;
	rot: number;
	/** Positive squashes (short and wide), negative stretches. */
	squash: number;
	headX: number;
	headY: number;
	headRot: number;
	/** Degrees away from upright: positive opens each ear outwards. */
	earL: number;
	earR: number;
	/** Arm lift in degrees; 0 rests on the belly. */
	armL: number;
	armR: number;
	footL: number;
	footR: number;
	/** 1 open, 0 closed. */
	eyes: number;
	look: number;
	/** Horizontal facing for the cat's turns. */
	facing: number;
	tail: number;
	lights: number;
}

const REST: Pose = {
	x: 0, y: 0, rot: 0, squash: 0, headX: 0, headY: 0, headRot: 0,
	earL: 8, earR: 8, armL: 0, armR: 0, footL: 0, footR: 0, eyes: 1, look: 0,
	facing: 1, tail: 0, lights: .72
};
const CHANNELS = Object.keys(REST) as (keyof Pose)[];

export type CalmAction = "blink" | "look" | "twitch" | "hop" | "stretch" | "wave";
export type Action = CalmAction | "wake" | "pet" | "catch" | "feed";
const ACTION_SECONDS: Record<Action, number> = {
	catch: 0.85,
	feed: 0.95,
	blink: 0.22, look: 1.7, twitch: 0.6, hop: 0.95, stretch: 1.6, wave: 1.5, wake: 1.1, pet: 1.5
};
// Small gestures are frequent, whole-body ones are a treat.
const CALM_MIX: CalmAction[] = [
	"blink", "blink", "blink", "blink", "look", "look", "twitch", "twitch", "hop", "stretch", "wave"
];

/* ── Rhythm ── */

const MIN_BEAT = 0.36;
const MAX_BEAT = 0.75;
const HIT_GAP = 0.22;
/** Hi-hats fill the gaps between beats, so the top bands count less. */
const BAND_WEIGHT = [1, 1, 0.9, 0.7, 0.35];

export interface Groove {
	/** Beats since the music started; whole numbers land on the beat. */
	phase: number;
	/** Seconds per beat. */
	beat: number;
	/** Usual rise between readings; a beat stands out from it. */
	average: number;
	sinceHit: number;
	/** How hard the music hits, 0 to 1. */
	energy: number;
	/** The last hit, fading quickly. */
	level: number;
	/** Detected hits and intensity of the most recent hit. */
	hits: number;
	strength: number;
	/** Previous reading of each band, to notice what jumps. */
	bands: number[];
}

export const newGroove = (): Groove => ({ phase: 0, beat: 0.5, average: 0.05, sinceHit: 9, energy: 0.5, level: 0, hits: 0, strength: 0, bands: [] });

/** Keeps time between hits, so quiet bars don't freeze the dance. */
export function advanceGroove(groove: Groove, dt: number): void {
	groove.phase += dt / groove.beat;
	groove.sinceHit += dt;
	groove.level *= Math.exp(-dt * 9);
}

/**
 * Feeds one reading of the sound's bands, low to high. A beat is a sudden rise in
 * any of them (kick, snare, clap, a strummed chord), not how loud the bass is, so a
 * held bass note is no beat and a song without bass still has them.
 * Returns how hard the hit is, or 0 when there is none.
 */
export function hearBeat(groove: Groove, bands: readonly number[]): number {
	let rise = 0;
	let loudest = 0;
	bands.forEach((value, i) => {
		const band = Math.min(1, value);
		rise += Math.max(0, band - (groove.bands[i] ?? band)) * (BAND_WEIGHT[i] ?? 0.35);
		groove.bands[i] = band;
		loudest = Math.max(loudest, band);
	});
	const hit = rise > groove.average * 2 + 0.15 && groove.sinceHit >= HIT_GAP;
	groove.average += (rise - groove.average) * 0.08;
	groove.energy += (loudest - groove.energy) * 0.04;
	if (!hit) return 0;

	const strength = Math.min(1, 0.45 + rise * 0.5);
	groove.hits += 1;
	groove.strength = strength;
	groove.level = Math.max(groove.level, strength);
	let gap = groove.sinceHit;
	groove.sinceHit = 0;
	// A pause between songs says nothing about tempo. Otherwise fold double and
	// half time into a range a rabbit can dance to.
	if (gap < 2) {
		while (gap > MAX_BEAT) gap /= 2;
		while (gap < MIN_BEAT) gap *= 2;
		gap = Math.min(MAX_BEAT, gap);
		// Syncopated hits barely count, or every fill would change the tempo.
		const steady = Math.abs(gap - groove.beat) < groove.beat * 0.18;
		groove.beat += (gap - groove.beat) * (steady ? 0.2 : 0.07);
	}
	const off = groove.phase - Math.round(groove.phase);
	if (groove.hits === 1 || gap >= 2) groove.phase = Math.round(groove.phase);
	else groove.phase -= off * (Math.abs(off) < 0.25 ? 0.62 : 0.18) * strength;
	return strength;
}

/* ── Choreography ── */

const TAU = Math.PI * 2;
const arc = (p: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, p)));
const landing = (p: number) => Math.exp(-p * 7);

type DanceStep = "sway" | "hop" | "nod" | "wave" | "shuffle" | "heel-kick" | "skips" |
	"tail-sweep" | "turn" | "tiptoe" | "lock" | "glide" | "pop" |
	"cross-step" | "clap" | "pounce" | "tail-flick" | "robot-wave" | "stomp";

/** Each slot covers four beats. Repeated slots hold a step for eight. */
const DANCES: Record<MascotCharacter, readonly DanceStep[]> = {
	rabbit: ["sway", "sway", "shuffle", "hop", "heel-kick", "clap", "wave", "skips", "nod", "cross-step", "cross-step", "clap"],
	cat: ["tail-sweep", "tail-sweep", "tiptoe", "turn", "turn", "nod", "pounce", "shuffle", "wave", "tail-flick", "sway", "pounce"],
	robot: ["lock", "lock", "glide", "pop", "pop", "robot-wave", "nod", "heel-kick", "wave", "stomp", "sway", "robot-wave"]
};

export function danceStepAt(character: MascotCharacter, phase: number): DanceStep {
	const steps = DANCES[character];
	return steps[Math.floor(Math.max(0, phase) / 4) % steps.length];
}

function dance(pose: Pose, groove: Groove, character: MascotCharacter): void {
	const beat = Math.floor(groove.phase);
	const p = groove.phase - beat;
	const side = beat % 2 === 0 ? 1 : -1;
	const swing = Math.sin(groove.phase * Math.PI);
	const power = 0.34 + 0.78 * groove.energy;
	const hit = landing(p);
	// Start the accent on the actual hit even if the predicted meter drifts.
	const accent = Math.max(0, groove.strength - 0.56) * arc(groove.sinceHit / 0.24);

	switch (danceStepAt(character, groove.phase)) {
		case "sway":
			pose.x = swing * 2.6 * power;
			pose.rot = swing * 9 * power;
			pose.headRot = -swing * 7;
			pose.y = -arc(p) * 1.2 * power;
			pose.squash = hit * 0.09;
			pose.armL = swing > 0 ? 20 : 75 * power;
			pose.armR = swing > 0 ? 75 * power : 20;
			pose.footL = swing > 0.3 ? 1.4 : 0;
			pose.footR = swing < -0.3 ? 1.4 : 0;
			break;
		case "hop":
			pose.y = -arc(p) * 5.2 * power;
			pose.squash = hit * 0.24 - arc(p) * 0.08;
			pose.rot = side * arc(p) * 7;
			pose.armL = pose.armR = 25 + arc(p) * 95;
			pose.footL = pose.footR = arc(p) * 0.8;
			break;
		case "nod":
			pose.headY = hit * 2.6 * power;
			pose.headRot = side * 9 * power;
			pose.headX = side * 1.1;
			pose.squash = hit * 0.13;
			pose.rot = -side * 3;
			pose.armL = pose.armR = 35 + hit * 30;
			pose.footR = p < 0.5 ? 0 : 1.6;
			break;
		case "wave":
			pose.x = Math.sin(groove.phase * Math.PI * 0.5) * 3 * power;
			pose.y = -arc((groove.phase * 2) % 1) * 1.1;
			pose.rot = Math.sin(groove.phase * Math.PI * 0.5) * 6;
			pose.armL = pose.armR = 120;
			pose.headRot = swing * 10;
			pose.armL += swing * 25;
			pose.armR -= swing * 25;
			pose.squash = hit * 0.07;
			break;
		case "shuffle":
			pose.x = side * (2.8 * arc(p) - 0.4) * power;
			pose.rot = side * arc(p) * 12 * power;
			pose.y = -arc(p) * 1.4 * power;
			pose.footL = side > 0 ? arc(p) * 2.6 : 0;
			pose.footR = side < 0 ? arc(p) * 2.6 : 0;
			pose.armL = 42 + swing * 34;
			pose.armR = 42 - swing * 34;
			break;
		case "heel-kick": {
			const kick = arc(p * 1.3) * power;
			pose.y = -kick * 1.7;
			pose.rot = -side * kick * 12;
			pose.footL = side > 0 ? kick * 3.5 : 0;
			pose.footR = side < 0 ? kick * 3.5 : 0;
			pose.armL = 60 - side * kick * 48;
			pose.armR = 60 + side * kick * 48;
			break;
		}
		case "skips": {
			const double = Math.pow(arc(p < 0.58 ? p / 0.58 : (p - 0.58) / 0.42), 1.2);
			pose.y = -double * (p < 0.58 ? 4 : 2.1) * power;
			pose.rot = side * double * 11;
			pose.headRot = -side * double * 9;
			pose.armL = 24 + double * (side > 0 ? 90 : 38);
			pose.armR = 24 + double * (side < 0 ? 90 : 38);
			break;
		}
		case "tail-sweep":
			pose.tail = swing * 38 * power;
			pose.x = swing * 1.8 * power;
			pose.headRot = -swing * 9 * power;
			pose.y = -arc(p) * 1.2;
			pose.armR = 12 + arc(p) * 34;
			break;
		case "turn": {
			// A whole turn across the second half of a four-beat phrase.
			const turn = Math.min(1, Math.max(0, (groove.phase % 4 - 2) / 2));
			pose.facing = Math.cos(turn * TAU);
			pose.y = -arc(turn) * 3.7 * power;
			pose.rot = arc(turn) * 9;
			pose.tail = -Math.sin(turn * TAU) * 28;
			pose.armL = pose.armR = arc(turn) * 90;
			break;
		}
		case "tiptoe":
			pose.x = swing * 2.4 * power;
			pose.squash = hit * 0.12;
			pose.headY = hit * 1.2;
			pose.footL = side > 0 ? arc(p) * 2.5 : 0;
			pose.footR = side < 0 ? arc(p) * 2.5 : 0;
			pose.tail = side * arc(p) * 30;
			pose.armL = 25 + side * arc(p) * 28;
			pose.armR = 25 - side * arc(p) * 28;
			break;
		case "lock":
			pose.headX = side * 1.25;
			pose.headRot = -side * 10 * power;
			pose.armL = side > 0 ? 96 : 24;
			pose.armR = side < 0 ? 96 : 24;
			pose.rot = side * 4 * power;
			pose.squash = hit * 0.12;
			break;
		case "glide": {
			const slide = (1 - Math.cos(p * Math.PI)) / 2;
			pose.x = side * (2 * slide - 1) * 2.5 * power;
			pose.rot = side * arc(p) * 9;
			pose.footL = side < 0 ? arc(p) * 2 : 0;
			pose.footR = side > 0 ? arc(p) * 2 : 0;
			pose.armL = pose.armR = 40 + (p < 0.5 ? 20 : 0);
			break;
		}
		case "pop":
			pose.y = -arc(p) * 2.5 * power;
			pose.headY = hit * 2.5;
			pose.armL = pose.armR = 35 + 85 * hit;
			pose.squash = hit * 0.2;
			break;
		case "cross-step":
			pose.x = Math.sin(groove.phase * Math.PI / 2) * 3.4 * power;
			pose.rot = swing * 14 * power;
			pose.footL = Math.max(0, swing) * 3;
			pose.footR = Math.max(0, -swing) * 3;
			pose.armL = 48 - swing * 42;
			pose.armR = 48 + swing * 42;
			break;
		case "clap":
			pose.armL = pose.armR = 52 + hit * 95 * power;
			pose.y = -arc(p) * 2.1 * power;
			pose.headY = hit * 1.5;
			pose.squash = hit * 0.13;
			break;
		case "pounce":
			pose.squash = hit * 0.22 - arc(p) * 0.13;
			pose.x = side * arc(p) * 2.6 * power;
			pose.y = -arc(p * 1.25) * 4.4 * power;
			pose.tail = -side * 30 * arc(p);
			pose.armL = pose.armR = 72 * arc(p);
			break;
		case "tail-flick":
			pose.tail = 44 * side * arc(p);
			pose.headRot = -side * hit * 13;
			pose.armL = 30 - swing * 22;
			pose.armR = 30 + swing * 22;
			pose.footL = Math.max(0, swing) * 2;
			pose.footR = Math.max(0, -swing) * 2;
			break;
		case "robot-wave":
			pose.armL = 37 + 94 * arc((groove.phase * 0.75) % 1);
			pose.armR = 37 + 94 * arc((groove.phase * 0.75 + 0.5) % 1);
			pose.headRot = side * hit * 12;
			pose.x = swing * 1.45 * power;
			break;
		case "stomp":
			pose.footL = side > 0 ? arc(p) * 3.1 : 0;
			pose.footR = side < 0 ? arc(p) * 3.1 : 0;
			pose.squash = hit * 0.18;
			pose.armL = 50 - side * hit * 40;
			pose.armR = 50 + side * hit * 40;
			pose.rot = side * arc(p) * 6;
			break;
	}
	if (character === "cat") pose.tail += swing * 12 * power;
	if (character === "robot") pose.lights = 0.32 + Math.min(0.68, (hit * 0.45 + groove.level * 0.48) * power);
	pose.y -= accent * 5.4;
	pose.rot += side * accent * 16;
	pose.earL += hit * 10;
	pose.earR += hit * 10;
	// On top of the steps, the body answers the sound itself.
	const pulse = Math.max(0, groove.level - 0.35);
	pose.squash += pulse * 0.07;
	pose.headY += pulse * 0.9;
}

function act(pose: Pose, action: Action, p: number, side: number): void {
	switch (action) {
		case "blink":
			pose.eyes = 0;
			break;
		case "look": {
			// Over to one side, then the other.
			const to = p < 0.45 ? side : p < 0.85 ? -side : 0;
			pose.look = to * 1.5;
			pose.headX = to * 1.2;
			pose.headRot = to * 5;
			if (p > 0.42 && p < 0.5) pose.eyes = 0;
			break;
		}
		case "twitch": {
			const flick = Math.sin(p * TAU * 2) * 20 * (1 - p);
			if (side > 0) pose.earR += flick;
			else pose.earL += flick;
			pose.headRot = side * 3;
			break;
		}
		case "hop":
			if (p < 0.22) pose.squash = 0.2;
			else if (p < 0.6) {
				const air = (p - 0.22) / 0.38;
				pose.y = -arc(air) * 6;
				pose.squash = -0.1;
				pose.armL = pose.armR = arc(air) * 80;
			} else pose.squash = landing((p - 0.6) * 1.6) * 0.22;
			break;
		case "stretch": {
			const reach = arc(p * 1.15);
			pose.squash = -0.17 * reach;
			pose.armL = pose.armR = 150 * reach;
			pose.headRot = side * 8 * reach;
			pose.earL += 14 * reach;
			pose.earR += 14 * reach;
			if (reach > 0.5) pose.eyes = 0;
			break;
		}
		case "wave": {
			const up = p < 0.88 ? 125 + Math.sin(p * TAU * 3.5) * 28 : 0;
			if (side > 0) pose.armR = up;
			else pose.armL = up;
			pose.headRot = side * 7;
			break;
		}
		case "wake":
			// Startled: ears first, then a jump.
			pose.earL = pose.earR = -4;
			if (p > 0.15 && p < 0.5) {
				pose.y = -arc((p - 0.15) / 0.35) * 5;
				pose.squash = -0.14;
				pose.armL = pose.armR = 70;
			} else if (p >= 0.5) {
				pose.squash = landing((p - 0.5) * 2) * 0.2;
				pose.look = Math.sin(p * TAU * 2) * 1.4;
			}
			break;
		case "catch":
			pose.armL = pose.armR = 92 * Math.sin(p * Math.PI);
			pose.y = -3 * Math.sin(p * Math.PI);
			pose.squash = landing(p) * 0.16;
			break;
		case "feed":
			pose.armR = 98 * Math.sin(p * Math.PI);
			pose.headY += Math.abs(Math.sin(p * TAU * 3)) * 1.7;
			pose.eyes = 0.2;
			break;
		case "pet": {
			const bounce = Math.abs(Math.sin(p * Math.PI * 3));
			pose.y = -bounce * 4 * (1 - p * 0.6);
			pose.squash = (1 - bounce) * 0.14;
			pose.headRot = Math.sin(p * TAU * 1.5) * 9;
			pose.armL = pose.armR = 60 + bounce * 50;
			pose.eyes = 0;
			break;
		}
	}
}

/* ── Springs ── */

// [stiffness, damping]. Ears are the loose part; everything else is firmer.
const BODY = [420, 27] as const;
const SPRING: Partial<Record<keyof Pose, readonly [number, number]>> = {
	headRot: [260, 19],
	headX: [260, 22],
	headY: [380, 22],
	earL: [150, 9],
	earR: [150, 9],
	armL: [240, 18],
	armR: [240, 18],
	squash: [520, 24],
	eyes: [2600, 102],
	look: [320, 32],
	facing: [480, 36],
	tail: [240, 15],
	lights: [700, 38]
};
const STEP = 1 / 120;

/** Above the swaying at rest (its arms reach 19 degrees a second), below any gesture. */
const SETTLED_SPEED = 30;

export class MascotMotion {
	readonly pose: Pose = { ...REST };
	readonly groove = newGroove();
	mood: MascotMood = "calm";
	character: MascotCharacter = "rabbit";
	time = 0;
	private ringingSince: number | undefined;
	private prop: { cue: MascotCue; at: number } | undefined;
	private velocity = Object.fromEntries(CHANNELS.map((key) => [key, 0])) as Record<keyof Pose, number>;
	private action: { name: Action; at: number; side: number } | null = null;
	private nextAction = 1.2;

	constructor(private random: () => number = Math.random) {}

	get acting(): Action | null {
		return this.action?.name ?? null;
	}

	/** Feeds one live reading; a hit moves the body at once, before the next step. */
	hear(bands: readonly number[]): void {
		if (this.mood !== "dancing") return;
		const strength = hearBeat(this.groove, bands);
		if (!strength) return;
		this.velocity.squash += 1.8 * strength;
		this.velocity.headY += 18 * strength;
	}

	/** True while the pose changes fast enough to need every frame. */
	get lively(): boolean {
		return this.ringingSince !== undefined || this.mood === "dancing" || this.mood === "hot" || this.action !== null ||
			(this.prop !== undefined && this.time - this.prop.at < 1.4) ||
			CHANNELS.some((key) => Math.abs(this.velocity[key]) > SETTLED_SPEED);
	}

	setMood(mood: MascotMood): void {
		if (mood === this.mood) return;
		const slept = this.mood === "sleeping";
		this.mood = mood;
		this.action = null;
		this.nextAction = this.time + 1.5;
		if (slept && mood === "calm") this.play("wake");
		if (mood === "dancing") Object.assign(this.groove, newGroove());
	}

	setRinging(ringing: boolean): void {
		this.ringingSince = ringing ? (this.ringingSince ?? this.time) : undefined;
	}

	setProp(cue?: MascotCue): void {
		if (cue === "agent-thinking" || cue === "agent-ready" || cue === "download" || cue === "reminder") {
			this.prop = { cue, at: this.time };
			return;
		}
		this.prop = undefined;
	}

	play(action: Action): void {
		this.action = { name: action, at: this.time, side: this.random() < 0.5 ? -1 : 1 };
	}

	advance(seconds: number): void {
		// A suspended page must not fast-forward through everything it missed.
		let left = Math.min(seconds, 0.1);
		while (left > 0) {
			const dt = Math.min(STEP, left);
			left -= dt;
			this.step(dt);
		}
	}

	private target(): Pose {
		const pose = { ...REST };
		const t = this.time;
		switch (this.mood) {
			case "calm":
				// Breathing, a slow shift of weight, and ears that never quite rest.
				pose.squash = Math.sin(t * TAU * 0.5) * 0.034;
				pose.headY = Math.sin(t * TAU * 0.5 - 0.6) * 0.5;
				pose.rot = Math.sin(t * TAU * 0.23) * 2.2;
				pose.x = Math.sin(t * TAU * 0.23) * 0.7;
				pose.headRot = Math.sin(t * TAU * 0.23 - 0.9) * -3;
				pose.earL += Math.sin(t * TAU * 0.37) * 3.5;
				pose.earR += Math.sin(t * TAU * 0.31 + 1) * 3.5;
				pose.armL = pose.armR = 6 + Math.sin(t * TAU * 0.5 - 0.4) * 6;
				break;
			case "dancing":
				if (this.groove.sinceHit < 1.75 || (this.groove.energy > 0.15 && this.groove.hits > 0)) {
					dance(pose, this.groove, this.character);
				}
				break;
			case "sleeping": {
				const breath = Math.sin(t * TAU * 0.27);
				pose.squash = 0.1 + breath * 0.055;
				pose.headY = 3.4 + breath * 0.5;
				pose.headX = -1;
				pose.headRot = -9 + breath * 1.2;
				pose.earL = 100;
				pose.earR = 122;
				pose.eyes = 0;
				break;
			}
			case "hot": {
				const pant = Math.sin(t * TAU * 1.9);
				pose.squash = 0.05 + pant * 0.04;
				pose.headY = 0.8 + pant * 0.5;
				pose.headRot = Math.sin(t * TAU * 0.35) * 6;
				pose.x = Math.sin(t * TAU * 0.35) * 0.7;
				pose.earL = 44;
				pose.earR = 50;
				// Fans itself with one paw.
				pose.armR = 95 + Math.sin(t * TAU * 3.2) * 30;
				break;
			}
		}
		if (this.ringingSince !== undefined) {
			const elapsed = (t - this.ringingSince) % 2;
			const swing = Math.sin(elapsed * TAU * 4) * Math.max(0, 1 - elapsed * 0.8);
			pose.armR = 105 + swing * 33;
			pose.headRot = swing * 11;
			pose.y = -Math.abs(swing) * 1.5;
			return pose;
		}
		if (this.action) {
			const p = (t - this.action.at) / ACTION_SECONDS[this.action.name];
			if (p < 1) act(pose, this.action.name, p, this.action.side);
			else {
				this.action = null;
				this.nextAction = t + 0.5 + this.random() * 1.6;
			}
		} else if (!this.prop && this.mood === "calm" && t >= this.nextAction) {
			this.play(CALM_MIX[Math.min(CALM_MIX.length - 1, Math.floor(this.random() * CALM_MIX.length))]);
		}
		if (this.prop) {
			const elapsed = t - this.prop.at;
			const settle = Math.max(0, 1 - elapsed / 1.2);
			switch (this.prop.cue) {
				case "agent-thinking": {
					const glance = (1 - Math.cos(elapsed * TAU / 2.7)) * 0.5;
					pose.headRot += glance * 8;
					pose.headY -= glance * 0.7;
					pose.look += glance * 0.85;
					if (this.mood === "calm" && !this.action) pose.armR += glance * 117;
					break;
				}
				case "agent-ready": {
					const wave = Math.sin(elapsed * TAU * 3) * (6 + 31 * settle);
					pose.armR = 65 + wave;
					pose.headRot += 5 - wave * 0.2;
					pose.look += 0.75;
					pose.y -= Math.abs(wave) * settle * 0.055;
					break;
				}
				case "download":
				case "reminder": {
					const present = (1 - Math.cos(Math.min(elapsed / 0.48, 1) * Math.PI)) * 0.5;
					const nod = Math.sin(elapsed * TAU * 2.2) * settle;
					pose.armR = 38 + present * 40 + nod * 16;
					pose.headRot += 7 + nod * 8;
					pose.headY += nod * 1.1;
					pose.look += 0.9;
					break;
				}
			}
		}
		return pose;
	}

	private step(dt: number): void {
		this.time += dt;
		if (this.mood === "dancing") advanceGroove(this.groove, dt);
		const target = this.target();
		// Ears trail the body: they fold back on the way up, float on the way
		// down, and lean against sideways moves.
		const lift = Math.max(-26, Math.min(30, -this.velocity.y * 0.3));
		const lean = Math.max(-18, Math.min(18, (this.velocity.x * 0.5 + this.velocity.headRot * 0.06)));
		target.earL += lift + lean;
		target.earR += lift - lean;
		for (const key of CHANNELS) {
			const [stiffness, damping] = SPRING[key] ?? BODY;
			this.velocity[key] += (stiffness * (target[key] - this.pose[key]) - damping * this.velocity[key]) * dt;
			this.pose[key] += this.velocity[key] * dt;
		}
		// The ground and the eyelids are hard limits.
		this.pose.y = Math.min(0, this.pose.y);
		this.pose.eyes = Math.min(1, Math.max(0, this.pose.eyes));
	}
}
