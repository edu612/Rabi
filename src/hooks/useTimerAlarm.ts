import { useCallback, useEffect, useRef, useState } from "react";

const ALARM_MS = 10_000;
const RING_SECONDS = 2;
let audio: AudioContext | undefined;

/** Create or resume the context on Start, while the webview has a user gesture. */
export function primeTimerChime() {
	try {
		audio ??= new AudioContext();
		if (audio.state === "suspended") void audio.resume().catch(() => {});
	} catch {
		// The visual alert is available on systems without Web Audio.
	}
}

function ringTimerChime() {
	primeTimerChime();
	const context = audio;
	if (!context) return;

	const output = context.createGain();
	output.gain.value = 0.38;
	output.connect(context.destination);
	const playing = new Set<OscillatorNode>();
	const start = context.currentTime + 0.02;
	const notes = [880, 1108.73, 1318.51];

	for (let cycle = 0; cycle < ALARM_MS / 1000; cycle += RING_SECONDS) {
		notes.forEach((frequency, index) => {
			const at = start + cycle + index * 0.18;
			const envelope = context.createGain();
			envelope.gain.setValueAtTime(0.0001, at);
			envelope.gain.exponentialRampToValueAtTime(0.28, at + 0.02);
			envelope.gain.exponentialRampToValueAtTime(0.0001, at + 1.15);
			envelope.connect(output);

			for (const ratio of [1, 2.01]) {
				const tone = context.createOscillator();
				tone.frequency.value = frequency * ratio;
				const mix = context.createGain();
				mix.gain.value = ratio === 1 ? 1 : 0.12;
				tone.connect(mix);
				mix.connect(envelope);
				playing.add(tone);
				tone.onended = () => {
					playing.delete(tone);
					tone.disconnect();
					mix.disconnect();
					if (ratio > 1) envelope.disconnect();
				};
				tone.start(at);
				tone.stop(at + 1.18);
			}
		});
	}

	return () => {
		output.disconnect();
		for (const tone of playing) tone.stop();
	};
}

export function useTimerAlarm(finished: boolean, soundEnabled: boolean) {
	const [active, setActive] = useState(false);
	const stopSound = useRef<(() => void) | undefined>(undefined);

	const dismiss = useCallback(() => {
		stopSound.current?.();
		stopSound.current = undefined;
		setActive(false);
	}, []);

	useEffect(() => {
		if (finished) setActive(true);
		else dismiss();
	}, [finished, dismiss]);

	useEffect(() => {
		if (!active) return;
		const timeout = window.setTimeout(dismiss, ALARM_MS);
		return () => window.clearTimeout(timeout);
	}, [active, dismiss]);

	useEffect(() => {
		if (!active || !soundEnabled) return;
		stopSound.current = ringTimerChime();
		return () => {
			stopSound.current?.();
			stopSound.current = undefined;
		};
	}, [active, soundEnabled]);

	return { active, dismiss };
}
