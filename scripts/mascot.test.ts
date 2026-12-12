import { describe, expect, test } from "bun:test";
import { asMascotCharacter, isMascotDropTarget, shelfMascotCue, asMascotEnabled, asMascotAnchor, asMascotPlace, asMascotSize, mascotMood, nextHeat, wearsHeadphones, SLEEP_AFTER_SECONDS } from "../src/mascot";
import { advanceGroove, danceStepAt, hearBeat, MascotMotion, newGroove } from "../src/mascotMotion";
import { BARS, MELODY, SONG_STEPS } from "../src/mascotSong";

describe("mascot", () => {
	test("selects known characters and defaults older settings to the rabbit", () => {
		expect(asMascotCharacter("cat")).toBe("cat");
		expect(asMascotCharacter("robot")).toBe("robot");
		expect(asMascotCharacter(null)).toBe("rabbit");
		expect(asMascotCharacter("removed-character")).toBe("rabbit");
	});

	test("converts native drag points to CSS pixels before testing the mascot bounds", () => {
		const bounds = { left: 40, top: 8, right: 64, bottom: 30 };
		expect(isMascotDropTarget({ x: 75, y: 26 }, bounds, 1.5)).toBe(true);
		expect(isMascotDropTarget({ x: 98, y: 26 }, bounds, 1.5)).toBe(false);
		expect(isMascotDropTarget(undefined, bounds, 1)).toBe(false);
	});

	test("the mascot reaches during a drag and reacts after accepting a file", () => {
		expect(shelfMascotCue(true, true)).toBe("reach");
		expect(shelfMascotCue(false, true)).toBe("catch");
		expect(shelfMascotCue(false, false)).toBeUndefined();
	});

	test("heat beats music, and music keeps it awake", () => {
		const idleSeconds = SLEEP_AFTER_SECONDS;
		expect(mascotMood({ hot: true, playing: true, idleSeconds })).toBe("hot");
		expect(mascotMood({ hot: false, playing: true, idleSeconds })).toBe("dancing");
		expect(mascotMood({ hot: false, playing: false, idleSeconds })).toBe("sleeping");
		expect(mascotMood({ hot: false, playing: false, idleSeconds: idleSeconds - 1 })).toBe("calm");
	});

	test("is on and on the island for new installs and updates, unless turned off", () => {
		// Settings from before the mascot have none of its keys.
		for (const missing of [undefined, null]) {
			expect(asMascotEnabled(missing)).toBe(true);
			expect(asMascotPlace(missing)).toBe("island");
		}
		expect(asMascotEnabled("false")).toBe(false);
		expect(asMascotEnabled(false)).toBe(false);
	});

	test("ignores a CPU spike and cools with hysteresis", () => {
		let heat = nextHeat({ hot: false, samples: 0 }, 99);
		expect(heat.hot).toBe(false);
		expect(nextHeat(heat, 20)).toEqual({ hot: false, samples: 0 });
		heat = nextHeat(heat, 90);
		expect(heat.hot).toBe(true);
		heat = nextHeat(heat, 75);
		expect(heat.hot).toBe(true);
		expect(nextHeat(heat, 60).hot).toBe(false);
	});

	test("wears headphones, not speakers or disconnected devices", () => {
		const buds = { kind: "audio", form: "earbuds", name: "Buds", connected: true };
		expect(wearsHeadphones([buds], [])).toBe(true);
		expect(wearsHeadphones([{ ...buds, connected: false }], [])).toBe(false);
		expect(wearsHeadphones([{ ...buds, form: "speaker", name: "Box" }], [])).toBe(false);
		expect(wearsHeadphones([buds], [], () => "speaker")).toBe(false);
		expect(wearsHeadphones(null, [{ class: "jack-headset" }])).toBe(true);
		expect(wearsHeadphones(null, [{ class: "audio-in" }])).toBe(false);
	});

	test("reads floating settings safely", () => {
		expect(asMascotPlace("floating")).toBe("floating");
		expect(asMascotPlace("x")).toBe("island");
		expect(asMascotSize("9999")).toBe(240);
		expect(asMascotSize("")).toBe(120);
		expect(asMascotAnchor("-600,1024")).toEqual([-600, 1024]);
		expect(asMascotAnchor("")).toBeNull();
		expect(asMascotAnchor("1,b")).toBeNull();
	});
});

describe("mascot groove", () => {
	test("locks on to the tempo and lands on the beat", () => {
		const groove = newGroove();
		const beat = 60 / 100;
		let error = 1;
		for (let frame = 0; frame < 60 * 20; frame++) {
			const before = Math.floor((frame - 1) / 60 / beat);
			advanceGroove(groove, 1 / 60);
			const onBeat = Math.floor(frame / 60 / beat) !== before;
			if (hearBeat(groove, [onBeat ? 1 : 0.2])) error = Math.abs(groove.phase - Math.round(groove.phase));
		}
		expect(Math.abs(groove.beat - beat)).toBeLessThan(0.03);
		expect(error).toBeLessThan(0.1);
	});

	test("follows claps without bass, through hi-hats between beats", () => {
		const groove = newGroove();
		const beat = 60 / 112;
		const falling = (t: number, every: number) => Math.exp(-(t % every) * 12);
		for (let frame = 0; frame < 60 * 30; frame++) {
			const t = frame / 60;
			advanceGroove(groove, 1 / 60);
			const hat = 0.18 + 0.4 * falling(t + beat / 2, beat);
			hearBeat(groove, [0.18, 0.18, 0.18 + 0.8 * falling(t, beat), 0.18 + 0.6 * falling(t, beat), hat]);
		}
		expect(Math.abs(groove.beat - beat)).toBeLessThan(0.03);
		const heard = groove.phase - Math.round(groove.phase);
		const real = 30 / beat - Math.round(30 / beat);
		expect(Math.abs(heard - real - Math.round(heard - real))).toBeLessThan(0.15);
	});

	test("a held bass note is not a beat", () => {
		const groove = newGroove();
		let hits = 0;
		for (let frame = 0; frame < 600; frame++) {
			advanceGroove(groove, 1 / 60);
			if (hearBeat(groove, [0.95 + 0.05 * Math.sin(frame), 0.9, 0.2, 0.2, 0.2])) hits++;
		}
		expect(hits).toBe(0);
	});

	test("keeps predicting the beat between hits", () => {
		const groove = newGroove();
		for (let i = 0; i < 100; i++) advanceGroove(groove, 0.05);
		expect(groove.phase).toBeCloseTo(10, 5);
	});
});

describe("mascot motion", () => {
	const run = (motion: MascotMotion, seconds: number, each?: () => void) => {
		for (let t = 0; t < seconds; t += 1 / 60) {
			motion.advance(1 / 60);
			each?.();
		}
	};

	test("stays inside the drawing and above the ground in every mood", () => {
		for (const mood of ["calm", "dancing", "sleeping", "hot"] as const) {
			const motion = new MascotMotion();
			motion.setMood(mood);
			run(motion, 60, () => {
				const { x, y, squash, eyes } = motion.pose;
				expect(Math.abs(x)).toBeLessThan(5);
				expect(y).toBeLessThanOrEqual(0);
				expect(y).toBeGreaterThan(-9);
				expect(Math.abs(squash)).toBeLessThan(0.4);
				expect(eyes >= 0 && eyes <= 1).toBe(true);
			});
		}
	});

	test("cycles through distinct character steps on four- or eight-beat phrases", () => {
		for (const character of ["rabbit", "cat", "robot"] as const) {
			const moves = Array.from({ length: 12 }, (_, bar) => danceStepAt(character, bar * 4));
			expect(new Set(moves).size).toBeGreaterThanOrEqual(9);
			moves.forEach((move, bar) => expect(danceStepAt(character, bar * 4 + 3.99)).toBe(move));
			expect(danceStepAt(character, 48)).toBe(moves[0]);
		}
		expect(danceStepAt("cat", 12)).toBe("turn");
		expect(danceStepAt("robot", 4)).toBe("lock");
		expect(danceStepAt("rabbit", 8)).toBe("shuffle");
	});

	test("cat turns and robot lights react without exceeding pose limits on loud tracks", () => {
		for (const character of ["rabbit", "cat", "robot"] as const) {
			const motion = new MascotMotion(() => 0.5);
			motion.character = character;
			motion.setMood("dancing");
			let ticks = 0;
			let turned = false;
			let brightest = 0;
			run(motion, 36, () => {
				motion.hear(ticks++ % 30 < 2 ? [1, 1, 1, 1, 1] : [.22, .24, .2, .24, .3]);
				const pose = motion.pose;
				expect(Object.values(pose).every(Number.isFinite)).toBe(true);
				expect(Math.abs(pose.x)).toBeLessThan(5);
				expect(pose.y).toBeGreaterThan(-9);
				turned ||= pose.facing < -.35;
				brightest = Math.max(brightest, pose.lights);
			});
			expect(turned).toBe(character === "cat");
			if (character === "robot") expect(brightest).toBeGreaterThan(.5);
		}
	});

	test("raises the flag and holds up each card until its cue ends", () => {
		for (const cue of ["agent-ready", "reminder", "download"] as const) {
			const motion = new MascotMotion(() => 0.5);
			motion.setProp(cue);
			run(motion, 1.5);
			expect(motion.pose.armR).toBeGreaterThan(50);
			expect(motion.pose.look).toBeGreaterThan(0.5);
			motion.setProp();
			run(motion, 0.3);
			expect(motion.pose.armR).toBeLessThan(30);
		}
	});

	test("looks at the thought bubble while preserving the dance steps", () => {
		const dancing = new MascotMotion(() => 0.5);
		const thinking = new MascotMotion(() => 0.5);
		for (const motion of [dancing, thinking]) motion.setMood("dancing");
		thinking.setProp("agent-thinking");
		for (let frame = 0; frame < 90; frame++) {
			for (const motion of [dancing, thinking]) {
				if (frame % 30 === 0) motion.hear([1, 1, 1]);
				else motion.hear([0.1, 0.1, 0.1]);
				motion.advance(1 / 60);
			}
			expect(thinking.pose.footL).toBe(dancing.pose.footL);
			expect(thinking.pose.footR).toBe(dancing.pose.footR);
		}
		expect(thinking.pose.headRot - dancing.pose.headRot).toBeGreaterThan(3);
	});

	test("rings for as long as the alert is active and then stops", () => {
		const motion = new MascotMotion(() => 0.5);
		motion.setRinging(true);
		run(motion, 9.2);
		expect(motion.pose.armR).toBeGreaterThan(55);
		motion.setRinging(false);
		run(motion, .35);
		expect(motion.pose.armR).toBeLessThan(35);
	});

	test("starts on an incoming hit and settles during silence", () => {
		const motion = new MascotMotion();
		motion.setMood("dancing");
		run(motion, 2);
		expect(motion.pose.y).toBeCloseTo(0);
		motion.hear([0, 0]);
		motion.hear([1, 0.8]);
		expect(motion.groove.phase % 1).toBe(0);
		expect(motion.groove.hits).toBe(1);
		let jump = 0;
		run(motion, 0.25, () => { jump = Math.min(motion.pose.y, jump); });
		expect(jump).toBeLessThan(-0.5);
		run(motion, 3, () => motion.hear([0, 0]));
		expect(motion.pose.y).toBeCloseTo(0);
	});

	test("falls asleep with closed eyes and wakes with a jump", () => {
		const motion = new MascotMotion();
		motion.setMood("sleeping");
		run(motion, 3);
		expect(motion.pose.eyes).toBeLessThan(0.05);
		expect(motion.pose.earR).toBeGreaterThan(60);
		motion.setMood("calm");
		expect(motion.acting).toBe("wake");
		let top = 0;
		run(motion, 1, () => { top = Math.min(top, motion.pose.y); });
		expect(top).toBeLessThan(-2);
	});

	test("a long freeze does not break the springs", () => {
		const motion = new MascotMotion();
		motion.setMood("dancing");
		motion.advance(600);
		expect(Object.values(motion.pose).every(Number.isFinite)).toBe(true);
		expect(motion.time).toBeLessThan(0.2);
	});
});

describe("mascot song", () => {
	test("every note fits the loop and the chords", () => {
		expect(BARS.length * 16).toBe(SONG_STEPS);
		let free = 0;
		for (const [step, midi, length] of MELODY) {
			expect(step).toBeGreaterThanOrEqual(free);
			free = step + length;
			expect(midi).toBeGreaterThan(60);
			expect(midi).toBeLessThan(96);
		}
		expect(free).toBeLessThanOrEqual(SONG_STEPS);
	});
});

describe("mascot at rest", () => {
	test("breathing keeps the resting frame rate and gestures ask for more", () => {
		const motion = new MascotMotion();
		motion.setMood("calm");
		let resting = 0;
		let busy = 0;
		for (let i = 0; i < 60 * 60; i++) {
			motion.advance(1 / 60);
			if (motion.lively) busy++;
			else resting++;
		}
		expect(resting).toBeGreaterThan(600);
		expect(busy).toBeGreaterThan(600);
	});
});
