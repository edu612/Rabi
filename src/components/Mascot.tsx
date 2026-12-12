import { memo, useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { useReducedMotion } from "framer-motion";
import type { MascotCharacter, MascotCue, MascotMood } from "../mascot";
import { Cat, MascotAccessory, Robot } from "./MascotCharacters";
import { MascotMotion, type Pose } from "../mascotMotion";
import "./Mascot.css";

const MAX_FPS = 60;

const STILL: Record<MascotMood, Partial<Pose>> = {
	calm: {},
	dancing: { armL: 70, armR: 70 },
	sleeping: { headY: 3.4, headRot: -9, earL: 100, earR: 122, eyes: 0, squash: 0.1 },
	hot: { earL: 44, earR: 50, headY: 0.8 }
};

type Parts = { named: Record<string, Element>; floats: Element[]; closed: boolean | null };

/** Looked up once per drawing; a query per part and frame would cost more than the physics. */
function findParts(svg: SVGSVGElement): Parts {
	const named: Record<string, Element> = {};
	for (const element of svg.querySelectorAll("[data-part]")) named[element.getAttribute("data-part")!] = element;
	return { named, floats: [...svg.querySelectorAll("[data-float]")], closed: null };
}

const STILL_CUES: Partial<Record<MascotCue, Partial<Pose>>> = {
	"agent-thinking": { headRot: 6, armR: 94 },
	"agent-ready": { armR: 65 },
	download: { armR: 78 },
	reminder: { armR: 78 }
};

const n = (value: number) => value.toFixed(2);

function draw(parts: Parts, pose: Pose, time: number): void {
	const set = (part: string, transform: string) => parts.named[part]?.setAttribute("transform", transform);
	const body = `translate(${n(pose.x)} ${n(pose.y)}) rotate(${n(pose.rot)} 16 33) translate(16 33) scale(${n((1 + pose.squash * 0.75) * pose.facing)} ${n(1 - pose.squash)}) translate(-16 -33)`;
	set("body", body);
	set("prop-body", body);
	set("head", `translate(${n(pose.headX)} ${n(pose.headY)}) rotate(${n(pose.headRot)} 16 25)`);
	set("ear-left", `rotate(${n(-pose.earL)} 12 14)`);
	set("ear-right", `rotate(${n(pose.earR)} 20 14)`);
	set("arm-left", `rotate(${n(pose.armL)} 10.8 27)`);
	set("arm-right", `rotate(${n(-pose.armR)} 21.2 27)`);
	set("thought", `translate(${n(pose.headX)} ${n(pose.headY)}) rotate(${n(pose.headRot * 0.55)} 16 25)`);
	if (parts.named.grip) {
		const angle = pose.armR * Math.PI / 180;
		const handX = 21.2 + Math.sin(angle) * 3.6;
		const handY = 27 + Math.cos(angle) * 3.6;
		set("grip", `translate(${n(handX)} ${n(handY)}) rotate(${n((65 - pose.armR) * 0.46)})`);
	}
	parts.named.leds?.setAttribute("opacity", n(Math.max(0, Math.min(1, pose.lights))));
	set("tail", "rotate(" + n(pose.tail + pose.rot * 1.3 + pose.armR * 0.13) + " 21 30)");
	set("foot-left", `translate(0 ${n(-pose.footL)})`);
	set("foot-right", `translate(0 ${n(-pose.footR)})`);
	set("eyes", `translate(${n(pose.look)} 0) translate(0 19) scale(1 ${n(Math.max(0.08, pose.eyes))}) translate(0 -19)`);
	// Closed for longer than a blink reads better as a curve than as a line.
	const closed = pose.eyes < 0.12;
	if (closed !== parts.closed) {
		parts.closed = closed;
		parts.named.eyes?.setAttribute("opacity", closed ? "0" : "1");
		parts.named.lids?.setAttribute("opacity", closed ? "1" : "0");
	}
	// Shadow tightens as it leaves the ground.
	set("shadow", `translate(${n(16 + pose.x)} 33.4) scale(${n(Math.max(0.45, 1 + pose.y * 0.08))} 1)`);

	parts.floats.forEach((element, index) => {
		const drop = element.getAttribute("data-float") === "drop";
		const p = (time * (drop ? 0.8 : 0.3) + index * 0.5) % 1;
		element.setAttribute("opacity", n(Math.sin(p * Math.PI)));
		element.setAttribute("transform", drop
			? `translate(${n((index ? 1 : -1) * p * 2)} ${n(p * p * 11)})`
			: `translate(${n(22 + p * 7 + Math.sin(p * 9) * 0.8)} ${n(12 - p * 13)}) scale(${n(0.55 + p * 0.6)})`);
	});
}

/** Shared animated drawing for the island, guide and floating window. */
export const Mascot = memo(function Mascot({
	mood,
	headphones = false,
	active = true,
	petted = 0,
	shadow = false,
	restFps = 40,
	sound,
	character = "rabbit",
	reducedMotion = false,
	cue,
	cueRevision,
	progress = 0
}: {
	mood: MascotMood;
	character?: MascotCharacter;
	reducedMotion?: boolean;
	cue?: MascotCue;
	cueRevision?: number;
	progress?: number;
	headphones?: boolean;
	/** False while it can't be seen: stop listening and moving. */
	active?: boolean;
	/** Each new number is one pat on the head. */
	petted?: number;
	shadow?: boolean;
	/** Frame rate between gestures; dancing and gestures use MAX_FPS. */
	restFps?: number;
	/** Its own sound to dance to, instead of what Windows is playing. */
	sound?: () => number[];
}) {
	const ref = useRef<SVGSVGElement>(null);
	const motion = useRef<MascotMotion | null>(null);
	motion.current ??= new MascotMotion();
	const systemReducedMotion = useReducedMotion();
	const still = reducedMotion || systemReducedMotion === true;

	useEffect(() => {
		motion.current!.character = character;
		motion.current!.setMood(mood);
		if (still && ref.current) {
			draw(findParts(ref.current), { ...new MascotMotion().pose, ...STILL[mood], ...(cue ? STILL_CUES[cue] : {}) }, 0.6);
		}
	}, [mood, still, character, headphones, cue, cueRevision]);

	useEffect(() => {
		if (petted > 0) motion.current!.play("pet");
	}, [petted]);

	useEffect(() => {
		motion.current!.setRinging(cue === "timer" && active && !still);
		motion.current!.setProp(active && !still ? cue : undefined);
		if (!active || still) return;
		if (cue === "feed") motion.current!.play("feed");
		else if (cue === "catch") motion.current!.play("catch");
		else if (cue === "agent-attention") motion.current!.play("wave");
		else if (cue === "sent") motion.current!.play("hop");
	}, [active, cue, cueRevision, still]);

	useEffect(() => {
		if (!active || still) return;
		let frame = 0;
		const parts = findParts(ref.current!);
		let last = performance.now();
		const tick = (now: number) => {
			frame = requestAnimationFrame(tick);
			const current = motion.current!;
			// Fast screens gain nothing visible past 60 and cost twice the CPU.
			// The slack keeps a 60 Hz screen from dropping every other frame.
			if (now - last < 1000 / (current.lively ? MAX_FPS : restFps) - 4) return;
			if (sound) current.hear(sound());
			current.advance(Math.max(0, now - last) / 1000);
			last = now;
			draw(parts, current.pose, current.time);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
		// A different mood, accessory, or character can replace part of the SVG.
	}, [active, still, mood, headphones, restFps, sound, character, cue, cueRevision]);

	useEffect(() => {
		if (!active || still || sound || mood !== "dancing") return;
		const unlisten = listen<{ frequencies: number[]; rhythm?: number[] }>("audio-visualization", ({ payload }) => {
			motion.current!.hear(payload.rhythm ?? payload.frequencies);
		});
		return () => void unlisten.then((stop) => stop());
	}, [mood, active, still, sound]);

	const line = { fill: "none", stroke: "var(--ink)", strokeWidth: 1.35, strokeLinecap: "round", strokeLinejoin: "round" } as const;
	return (
		<svg ref={ref} className={`mascot mascot--${mood}`} viewBox="0 0 32 34" data-reduced-motion={still} aria-hidden="true">
			{shadow && <ellipse data-part="shadow" rx="8.5" ry="1.3" fill="#000" opacity=".22" />}
			{character === "cat" ? <Cat mood={mood} headphones={headphones} />
				: character === "robot" ? <Robot mood={mood} headphones={headphones} />
				: <g data-part="body">
				<circle className="m-fur" cx="23" cy="29.6" r="2.1" fill="var(--fur)" />
				<ellipse className="m-fur" cx="16" cy="28.6" rx="7" ry="5" fill="var(--fur-shade)" />
				<ellipse className="m-fur" cx="16" cy="29.4" rx="4.4" ry="3.6" fill="var(--fur)" />
				<g data-part="foot-left"><ellipse className="m-fur" cx="11.8" cy="32" rx="3.1" ry="1.7" fill="var(--fur)" /></g>
				<g data-part="foot-right"><ellipse className="m-fur" cx="20.2" cy="32" rx="3.1" ry="1.7" fill="var(--fur)" /></g>
				<g data-part="head">
					<g data-part="ear-left">
						<ellipse className="m-fur" cx="12" cy="7.5" rx="3" ry="7.2" fill="var(--fur)" />
						<ellipse className="m-fur" cx="12" cy="8" rx="1.4" ry="4.9" fill="var(--pink)" />
					</g>
					<g data-part="ear-right">
						<ellipse className="m-fur" cx="20" cy="7.5" rx="3" ry="7.2" fill="var(--fur)" />
						<ellipse className="m-fur" cx="20" cy="8" rx="1.4" ry="4.9" fill="var(--pink)" />
					</g>
					<ellipse className="m-fur" cx="16" cy="19.5" rx="9.5" ry="7.8" fill="var(--fur)" />
					<ellipse className="m-fur" cx="9.6" cy="22" rx="1.8" ry="1.2" fill="var(--pink)" opacity=".75" />
					<ellipse className="m-fur" cx="22.4" cy="22" rx="1.8" ry="1.2" fill="var(--pink)" opacity=".75" />
					{mood === "dancing" ? (
						<path d="M10 19.8q2-2.6 4 0M18 19.8q2-2.6 4 0" {...line} />
					) : mood === "hot" ? (
						<path d="M10.4 17.4l3.2 1.5-3.2 1.5M21.6 17.4l-3.2 1.5 3.2 1.5" {...line} />
					) : (
						<>
							<g data-part="eyes" fill="var(--ink)">
								<ellipse cx="12" cy="19" rx="1.5" ry="1.9" />
								<ellipse cx="20" cy="19" rx="1.5" ry="1.9" />
								<circle cx="12.5" cy="18.3" r=".55" fill="#fff" />
								<circle cx="20.5" cy="18.3" r=".55" fill="#fff" />
							</g>
							<path data-part="lids" opacity="0" d="M10 19.2q2 1.8 4 0M18 19.2q2 1.8 4 0" {...line} />
						</>
					)}
					<ellipse cx="16" cy="21.4" rx="1.1" ry=".8" fill="var(--pink)" />
					{mood === "dancing" && <path d="M14.6 23q1.4 2.2 2.8 0z" fill="#e0445a" />}
					{mood === "hot" && <ellipse cx="16" cy="24.2" rx="1.5" ry="1.7" fill="#e0445a" />}
					{headphones && (
						<g>
							<path d="M6.8 18.5C6.8 8.4 25.2 8.4 25.2 18.5" fill="none" stroke="#4d8dff" strokeWidth="1.8" />
							<rect x="4.6" y="16" width="4" height="7" rx="2" fill="#2f6fe4" />
							<rect x="23.4" y="16" width="4" height="7" rx="2" fill="#2f6fe4" />
						</g>
					)}
				</g>
				<g data-part="arm-left"><ellipse className="m-fur" cx="10.8" cy="29.4" rx="1.75" ry="3.3" fill="var(--fur)" stroke="var(--fur-line)" strokeWidth=".55" /></g>
				<g data-part="arm-right"><ellipse className="m-fur" cx="21.2" cy="29.4" rx="1.75" ry="3.3" fill="var(--fur)" stroke="var(--fur-line)" strokeWidth=".55" /></g>
			</g>}
			{cue && <MascotAccessory key={cue + ":" + (cueRevision ?? 0)} cue={cue} character={character} progress={progress} />}
			{mood === "sleeping" && [0, 1].map((z) => (
				<path key={z} data-float="z" opacity="0" d="M0 0h4l-4 4.6h4" fill="none" stroke="#9fb8ff" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
			))}
			{mood === "hot" && ["M5 13q-2 2.8 0 3.8 2-1 0-3.8z", "M27.5 11q-2 2.8 0 3.8 2-1 0-3.8z"].map((d) => (
				<path key={d} data-float="drop" opacity="0" d={d} fill="#63c7ff" />
			))}
		</svg>
	);
});
