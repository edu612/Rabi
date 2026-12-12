/*
 * "Madriguera": an original eight-bar tune for the mascot demo, played note by
 * note with Web Audio. There is no recording or sample behind it.
 */

export const SONG_BPM = 112;
export const SONG_STEPS = 128;
const STEP_SECONDS = 60 / SONG_BPM / 4;

// Sixteen steps per bar, as text so the groove can be read and edited.
const KICK = ["x...x...x...x..x", "x...x...x..xx..."];
const CLAP = ["....x.......x...", "....x.......x.x."];
const HAT = ["..x...x...x...x.", "x.x.x.x.x.x.x.xx"];

/** Root of each bar (MIDI) and its chord above it: Am7, F, C, G, Am7, F, Dm7, E. */
export const BARS: { root: number; chord: number[] }[] = [
	{ root: 45, chord: [60, 64, 67] }, { root: 41, chord: [60, 65, 69] },
	{ root: 48, chord: [60, 64, 67] }, { root: 43, chord: [59, 62, 67] },
	{ root: 45, chord: [60, 64, 69] }, { root: 41, chord: [60, 65, 69] },
	{ root: 50, chord: [60, 65, 69] }, { root: 40, chord: [59, 64, 68] }
];
const BASS = [0, null, null, 0, null, null, 12, null, 0, null, null, 7, null, null, 12, 7];
/** [step, MIDI note, length in steps] */
export const MELODY: [number, number, number][] = [
	[0, 76, 2], [3, 79, 2], [6, 81, 3], [11, 79, 1], [12, 76, 3],
	[16, 77, 2], [19, 81, 2], [22, 84, 4], [28, 81, 2], [30, 79, 2],
	[32, 79, 2], [35, 76, 2], [38, 72, 3], [43, 74, 1], [44, 76, 3],
	[48, 74, 5], [54, 71, 2], [56, 74, 2], [59, 79, 4],
	[64, 81, 2], [67, 84, 2], [70, 88, 3], [75, 86, 1], [76, 84, 3],
	[80, 81, 2], [83, 84, 2], [86, 81, 2], [88, 79, 2], [91, 77, 4],
	[96, 74, 1], [98, 77, 1], [100, 81, 2], [103, 86, 3], [108, 84, 2], [110, 81, 2],
	[112, 80, 3], [116, 83, 3], [120, 88, 4]
];
const MELODY_AT = new Map(MELODY.map((note) => [note[0], note]));
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export interface PlayingSong {
	/** How hard the kick and the clap sound right now, 0 to 1 each. */
	drums: () => number[];
	setMuted: (muted: boolean) => void;
	stop: () => void;
}

/** Starts the loop. Browsers only allow it after a click or a key press. */
export function playMascotSong(): PlayingSong {
	const audio = new AudioContext({ latencyHint: "interactive" });
	const master = audio.createGain();
	const limiter = audio.createDynamicsCompressor();
	master.gain.setValueAtTime(0, audio.currentTime);
	master.gain.linearRampToValueAtTime(0.34, audio.currentTime + 0.25);
	master.connect(limiter).connect(audio.destination);
	// The rabbit listens to the drums before the volume, so it dances when muted.
	const channel = () => {
		const input = audio.createGain();
		const ear = audio.createAnalyser();
		// Long enough to hold a whole wave of the kick, whose peak would flicker otherwise.
		ear.fftSize = 2048;
		input.connect(ear);
		input.connect(master);
		const wave = new Float32Array(ear.fftSize);
		const peak = () => {
			ear.getFloatTimeDomainData(wave);
			return wave.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
		};
		return { input, peak };
	};
	const drum = channel();
	const claps = channel();

	const noise = audio.createBuffer(1, audio.sampleRate * 0.2, audio.sampleRate);
	const samples = noise.getChannelData(0);
	for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

	const envelope = (at: number, peak: number, seconds: number, to: AudioNode = master) => {
		const gain = audio.createGain();
		gain.gain.setValueAtTime(0.0001, at);
		gain.gain.exponentialRampToValueAtTime(peak, at + 0.006);
		gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
		gain.connect(to);
		return gain;
	};
	const tone = (type: OscillatorType, midi: number, at: number, seconds: number, peak: number) => {
		const oscillator = audio.createOscillator();
		oscillator.type = type;
		oscillator.frequency.value = hz(midi);
		oscillator.connect(envelope(at, peak, seconds));
		oscillator.start(at);
		oscillator.stop(at + seconds + 0.02);
	};
	const hiss = (at: number, seconds: number, peak: number, frequency: number, type: BiquadFilterType, to: AudioNode = master) => {
		const source = audio.createBufferSource();
		const filter = audio.createBiquadFilter();
		source.buffer = noise;
		filter.type = type;
		filter.frequency.value = frequency;
		source.connect(filter).connect(envelope(at, peak, seconds, to));
		source.start(at);
		source.stop(at + seconds + 0.02);
	};
	const kick = (at: number) => {
		const oscillator = audio.createOscillator();
		oscillator.frequency.setValueAtTime(150, at);
		oscillator.frequency.exponentialRampToValueAtTime(46, at + 0.11);
		oscillator.connect(envelope(at, 0.95, 0.24, drum.input));
		oscillator.start(at);
		oscillator.stop(at + 0.26);
	};

	const schedule = (step: number, at: number) => {
		const bar = Math.floor(step / 16);
		const beat = step % 16;
		const { root, chord } = BARS[bar];
		if (KICK[bar % 2][beat] === "x") kick(at);
		if (CLAP[bar % 2][beat] === "x") hiss(at, 0.13, 0.32, 1700, "bandpass", claps.input);
		if (HAT[bar % 2][beat] === "x") hiss(at, 0.04, 0.12, 8000, "highpass");
		const low = BASS[beat];
		if (low !== null) tone("triangle", root + low, at, STEP_SECONDS * 1.9, 0.42);
		if (beat === 2 || beat === 6 || beat === 10 || beat === 13)
			for (const note of chord) tone("sine", note, at, 0.2, 0.11);
		const lead = MELODY_AT.get(step);
		if (lead) {
			tone("triangle", lead[1], at, lead[2] * STEP_SECONDS + 0.08, 0.2);
			tone("sine", lead[1] + 12, at, 0.12, 0.05);
		}
	};

	let step = 0;
	let next = audio.currentTime + 0.06;
	const ahead = () => {
		// After a suspended tab, carry on from now instead of catching up.
		if (next < audio.currentTime) next = audio.currentTime + 0.05;
		while (next < audio.currentTime + 0.15) {
			schedule(step, next);
			step = (step + 1) % SONG_STEPS;
			next += STEP_SECONDS;
		}
	};
	const timer = window.setInterval(ahead, 40);
	void audio.resume().catch(console.error);
	ahead();

	let stopped = false;
	return {
		// The clap is noise through a narrow filter, so its peak is lower.
		drums: () => stopped ? [0, 0] : [Math.min(1, drum.peak()), Math.min(1, claps.peak() * 3)],
		setMuted: (muted) => {
			master.gain.cancelScheduledValues(audio.currentTime);
			master.gain.setTargetAtTime(muted ? 0 : 0.34, audio.currentTime, 0.03);
		},
		stop: () => {
			if (stopped) return;
			stopped = true;
			window.clearInterval(timer);
			master.gain.cancelScheduledValues(audio.currentTime);
			master.gain.setTargetAtTime(0, audio.currentTime, 0.03);
			window.setTimeout(() => void audio.close().catch(console.error), 180);
		}
	};
}
