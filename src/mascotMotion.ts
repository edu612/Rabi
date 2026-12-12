import type { MascotMood } from "./mascot";

/*
 * The rabbit's body language. A choreography gives the pose it aims for, and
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
}

const REST: Pose = {
	x: 0, y: 0, rot: 0, squash: 0, headX: 0, headY: 0, headRot: 0,
	earL: 8, earR: 8, armL: 0, armR: 0, footL: 0, footR: 0, eyes: 1, look: 0
};
const CHANNELS = Object.keys(REST) as (keyof Pose)[];

export type CalmAction = "blink" | "look" | "twitch" | "hop" | "stretch" | "wave";
export type Action = CalmAction | "wake" | "pet";
const ACTION_SECONDS: Record<Action, number> = {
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
	/** Previous reading of each band, to notice what jumps. */
	bands: number[];
}

export const newGroove = (): Groove => ({ phase: 0, beat: 0.5, average: 0.05, sinceHit: 9, energy: 0.5, level: 0, bands: [] });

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
	groove.phase -= off * (Math.abs(off) < 0.25 ? 0.45 : 0.15) * strength;
	return strength;
}

/* ── Choreography ── */

const TAU = Math.PI * 2;
const arc = (p: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, p)));
const landing = (p: number) => Math.exp(-p * 7);

/** Eight beats per step, then the next one. */
const STEPS = ["sway", "hop", "nod", "wave"] as const;

function dance(pose: Pose, groove: Groove): void {
	const beat = Math.floor(groove.phase);
	const p = groove.phase - beat;
	const side = beat % 2 === 0 ? 1 : -1;
	const swing = Math.sin(groove.phase * Math.PI);
	const power = 0.65 + 0.55 * groove.energy;
	const hit = landing(p);

	switch (STEPS[Math.floor(beat / 8) % STEPS.length]) {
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
	}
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
	look: [320, 32]
};
const STEP = 1 / 120;

/** Above the swaying at rest (its arms reach 19 degrees a second), below any gesture. */
const SETTLED_SPEED = 30;

export class MascotMotion {
	readonly pose: Pose = { ...REST };
	readonly groove = newGroove();
	mood: MascotMood = "calm";
	time = 0;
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
		return this.mood === "dancing" || this.mood === "hot" || this.action !== null ||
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
				dance(pose, this.groove);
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
		if (this.action) {
			const p = (t - this.action.at) / ACTION_SECONDS[this.action.name];
			if (p < 1) act(pose, this.action.name, p, this.action.side);
			else {
				this.action = null;
				this.nextAction = t + 0.5 + this.random() * 1.6;
			}
		} else if (this.mood === "calm" && t >= this.nextAction) {
			this.play(CALM_MIX[Math.min(CALM_MIX.length - 1, Math.floor(this.random() * CALM_MIX.length))]);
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
