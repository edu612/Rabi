import type { MascotCharacter, MascotCue, MascotMood } from "../mascot";

type CharacterProps = { mood: MascotMood; headphones: boolean };

function Headphones() {
	return <g fill="#4d8dff">
		<path d="M5.5 19C5.5 8 26.5 8 26.5 19" fill="none" stroke="#79a6ff" strokeWidth="1.8" />
		<rect x="3.8" y="17" width="4" height="6" rx="1.8" />
		<rect x="24.2" y="17" width="4" height="6" rx="1.8" />
	</g>;
}

export function Cat({ mood, headphones }: CharacterProps) {
	const closed = mood === "sleeping";
	return <g data-part="body" strokeLinejoin="round">
		<path data-part="tail" d="M21 30c7 1 9-3 6.8-6.5" fill="none" stroke="#e8a46a" strokeWidth="3.2" strokeLinecap="round" />
		<ellipse cx="16" cy="28" rx="7" ry="5.4" fill="#e5a76f" />
		<ellipse cx="16" cy="29" rx="4.5" ry="4.5" fill="#fff1d7" />
		<ellipse data-part="foot-left" cx="11" cy="32" rx="3" ry="1.6" fill="#ffcb89" />
		<ellipse data-part="foot-right" cx="21" cy="32" rx="3" ry="1.6" fill="#ffcb89" />
		<g data-part="head">
			<path d="M6.2 17 6 6.8q0-2 1.8-1l7.1 5.1m2.2 0 7.1-5.1q1.8-1 1.8 1L25.8 17" fill="#e8a46a" />
			<path d="m8.3 13-.1-4.8 4.6 3.4m6.4 0 4.6-3.4-.1 4.8" fill="#f6abb0" />
			<ellipse cx="16" cy="19.1" rx="10.4" ry="7.9" fill="#ffcb89" />
			<path d="m14 11.6 1 3m3-3-1 3" stroke="#cd8955" strokeWidth="1.1" strokeLinecap="round" />
			<path d="M9.2 22.3q2-3.1 6.8-.6 4.8-2.5 6.8.6-1.5 3.9-6.8 3.9t-6.8-3.9Z" fill="#fff1d7" />
			<g data-part="eyes" fill="#35262b" opacity={closed ? 0 : 1}>
				<ellipse cx="11.5" cy="18.7" rx="1.4" ry="1.9" /><ellipse cx="20.5" cy="18.7" rx="1.4" ry="1.9" />
				<circle cx="12" cy="18" r=".5" fill="white" /><circle cx="21" cy="18" r=".5" fill="white" />
			</g>
			<path data-part="lids" d="M9.7 18.8q1.8 1.7 3.6 0m5.4 0q1.8 1.7 3.6 0"
				fill="none" stroke="#35262b" strokeWidth="1.2" opacity={closed ? 1 : 0} />
			<path d="M14.7 21.5h2.6l-1.3 1.3z" fill="#a65d62" />
			<path d="M3.7 21.3l5 .8m-4.5 1.6 4.8-.5m14.3-1.1 5-.8M23 23.2l4.8.5" stroke="#a86c56" strokeWidth=".65" strokeLinecap="round" />
			{headphones && <Headphones />}
		</g>
		<ellipse data-part="arm-left" cx="10.8" cy="29" rx="1.6" ry="3" fill="#ffcb89" stroke="#e5a76f" strokeWidth=".5" />
		<ellipse data-part="arm-right" cx="21.2" cy="29" rx="1.6" ry="3" fill="#ffcb89" stroke="#e5a76f" strokeWidth=".5" />
	</g>;
}

export function Robot({ mood, headphones }: CharacterProps) {
	return <g data-part="body">
		<rect x="9" y="24" width="14" height="8.5" rx="3" fill="#a4afd9" />
		<rect data-part="foot-left" x="8" y="30" width="6.5" height="3.3" rx="1.4" fill="#c8d1f4" />
		<rect data-part="foot-right" x="17.5" y="30" width="6.5" height="3.3" rx="1.4" fill="#c8d1f4" />
		<rect data-part="arm-left" x="7" y="25" width="4" height="6" rx="1.5" fill="#7888bd" />
		<rect data-part="arm-right" x="21" y="25" width="4" height="6" rx="1.5" fill="#7888bd" />
		<g data-part="leds" fill="#6ef5e2"><circle cx="14" cy="29" r=".85" /><circle cx="17" cy="29" r=".85" /><circle cx="20" cy="29" r=".85" /></g>
		<g data-part="head">
			<path d="M16 10V5" stroke="#c8d1f4" strokeWidth="1.5" />
			<circle cx="16" cy="4.5" r="1.9" fill={mood === "hot" ? "#ff947e" : "#73f4e7"} />
			<rect x="4.8" y="10" width="22.4" height="15.3" rx="5" fill="#c8d1f4" stroke="#8792c1" strokeWidth=".55" />
			<rect x="7.2" y="12.4" width="17.6" height="10.1" rx="3" fill="#1a2446" />
			{mood === "hot" ? <path d="m10.5 15.5 3.5 1.8-3.5 1.5m11-3.3-3.5 1.8 3.5 1.5"
				fill="none" stroke="#ff947e" strokeWidth="1.25" strokeLinecap="round" />
				: mood === "sleeping" ? <path d="M10.5 18.3h3.7m3.6 0h3.7" stroke="#73f4e7" strokeWidth="1.2" strokeLinecap="round" />
				: <g data-part="eyes" fill="#73f4e7">
					<rect x="10.4" y="15.2" width="3" height="4.3" rx="1.05" /><rect x="18.6" y="15.2" width="3" height="4.3" rx="1.05" />
				</g>}
			{mood === "dancing" && <path d="M14 19.3q2 2 4 0" fill="none" stroke="#73f4e7" strokeWidth=".8" />}
			{headphones && <Headphones />}
		</g>
	</g>;
}

export function MascotAccessory({ cue, character, progress }: { cue: MascotCue; character: MascotCharacter; progress: number }) {
	if (cue === "agent-thinking") return <g data-part="prop-body">
		<g data-part="thought">
			<g transform="translate(21 3)">
				<g className="mascot-prop mascot-thought">
					<circle className="mascot-prop mascot-thought-dot" cx=".5" cy="10.2" r="1" fill="#c1b2f4" />
					<circle className="mascot-prop mascot-thought-dot" style={{ animationDelay: "140ms" }} cx="2.7" cy="8" r="1.4" fill="#c1b2f4" />
					<rect x="1" y="0" width="11" height="6.2" rx="3.1" fill="#e6dcff" />
					{[4, 6.5, 9].map((x, index) => (
						<circle className="mascot-prop mascot-thought-dot" style={{ animationDelay: (index + 2) * 140 + "ms" }}
							key={x} cx={x} cy="3.1" r=".8" fill="#5d4979" />
					))}
				</g>
			</g>
		</g>
	</g>;

	if (cue === "agent-attention" || cue === "agent-warning") return <g className="mascot-prop mascot-status-mark" transform="translate(24 3)">
		<circle cx="3" cy="4.5" r="4.4" fill={cue === "agent-attention" ? "#ffd584" : "#ffaba3"} />
		<path d="M3 2.4v2.7m0 1.5v.1" fill="none" stroke="#67352f" strokeWidth="1.25" strokeLinecap="round" />
	</g>;

	const paw = character === "cat" ? "#ffcb89" : character === "robot" ? "#7888bd" : "var(--fur)";

	if (cue === "agent-ready") return <g data-part="prop-body">
		<g data-part="grip" transform="translate(24.5 28.5)">
			<path d="M0-15v15" fill="none" stroke="#d2e6ec" strokeWidth="1.1" strokeLinecap="round" />
			<path className="mascot-prop mascot-flag-cloth" d="M0-15q3-1.6 7 0L5-12l2 2.3Q3-11 0-9.6Z"
				fill="#85e5c5" stroke="#3c8c7a" strokeWidth=".65" />
			<ellipse cx="-.4" cy=".1" rx="1.45" ry="1.3" fill={paw} />
		</g>
	</g>;

	if (cue === "reminder" || cue === "download") return <g data-part="prop-body">
		<g data-part="grip" transform="translate(24.7 27.7)">
			<g className="mascot-prop mascot-notice-card">
				<rect x="-1.3" y="-10" width="9" height="10" rx="1.7" fill={cue === "reminder" ? "#ffda9c" : "#a9eadc"} stroke="#4c6179" strokeWidth=".65" />
				{cue === "reminder"
					? <><path d="M-1.3-7h9" stroke="#aa6651" strokeWidth=".7" /><path d="m1.4-4 1.1 1.2 2.9-2.6" fill="none" stroke="#77482f" strokeWidth="1" /></>
					: <path d="M3.2-8v4.3M1.7-5.2l1.5 1.5 1.5-1.5M1.1-2.2h4.2" fill="none" stroke="#245954" strokeWidth="1.05" strokeLinecap="round" />}
			</g>
			<ellipse cx="-.4" cy=".1" rx="1.45" ry="1.3" fill={paw} />
		</g>
	</g>;

	if (cue === "timer") return <g className="mascot-prop mascot-bell" transform="translate(21 17)">
		<path d="M2 9c2-1 1.5-2.9 1.7-5a3.3 3.3 0 0 1 6.6 0c.2 2.1-.3 4 1.7 5Z" fill="#ffd06f" stroke="#7b4f1d" strokeWidth=".65" />
		<circle cx="7" cy="10" r="1.2" fill="#ffd06f" />
		<path d="m1 5-1-1m13 1 1-1M7 0V-1.5" stroke="#ffeaac" strokeWidth="1" strokeLinecap="round" />
	</g>;

	if (cue === "feed") return <g className="mascot-prop mascot-food" transform="translate(18 17)">
		{character === "cat" ? <path d="M0 4q4-6 9 0l3-2v5L9 5Q4 10 0 4Z" fill="#89def0" stroke="#357998" strokeWidth=".8" />
			: character === "robot" ? <g><rect x="1" y="1.5" width="9" height="6" rx="1.3" fill="#81efd8" /><path d="m6 1.5-3 4h2.5L4 8.5 8 4H5.5Z" fill="#24395c" /></g>
			: <><path d="M0 10 6 2q3-2 4.5 1.5Q8 8 0 10Z" fill="#ff9854" stroke="#9a491e" strokeWidth=".7" /><path d="m8 2 1-3m.8 3 3-.8" stroke="#68d48e" strokeWidth="1.7" strokeLinecap="round" /></>}
	</g>;

	if (cue === "reach" || cue === "catch") return <g className="mascot-prop mascot-file" transform="translate(18 19)">
		<path d="M1 0h6l3 3v8H1Z" fill="#c5d4ff" stroke="#53679a" strokeWidth=".7" strokeLinejoin="round" />
		<path d="M7 0v3h3M3 6h5M3 8h3" fill="none" stroke="#53679a" strokeWidth=".7" />
	</g>;

	return <g className={"mascot-prop mascot-envelope mascot-envelope--" + cue} transform="translate(14 21)">
		<rect x="1" y="1" width="15" height="9.5" rx="1.5" fill={cue === "retry" ? "#ffb0a4" : "#d6ddff"} stroke="#525e93" strokeWidth=".8" />
		<path d="m2 2 6.5 4L15 2" fill="none" stroke="#6676aa" strokeWidth=".8" strokeLinecap="round" />
		{character === "robot" && cue === "transfer" && <g>
			<rect x="1.7" y="11.5" width="14" height="2.4" rx="1.2" fill="#30496a" />
			<rect x="1.7" y="11.5" width={14 * progress / 100} height="2.4" rx="1.2" fill="#68efd5" />
		</g>}
		{cue === "sent" && <path d="m11.3 6.5 1.5 1.7 3.7-4" fill="none" stroke="#107f59" strokeWidth="1.4" strokeLinecap="round" />}
		{cue === "retry" && <path d="M12 4v3m0 1.5v.3" stroke="#973a46" strokeWidth="1.3" strokeLinecap="round" />}
	</g>;
}
