import type { CSSProperties } from "react";
import "./RabiLevel.css";

export function RabiLevel({ value, onChange, label, tone }: {
	value: number;
	onChange: (value: number) => void;
	label: string;
	tone?: "warm" | "neutral";
}) {
	return (
		<input type="range" className="rabi-level" data-tone={tone} aria-label={label} aria-valuetext={`${value}%`}
			style={{ "--rabi-level": `${value}%` } as CSSProperties} min={0} max={100} value={value}
			onChange={(event) => onChange(Number(event.target.value))} />
	);
}
