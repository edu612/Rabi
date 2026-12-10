import { useId, useRef, useState } from "react";
import { Check, ChevronDown, Droplet, Moon, Sparkles, Sun } from "lucide-react";
import { t, useTranslation } from "../i18n";
import "./SettingsChoice.css";

const themes = [
	{ id: "dark", label: "settings.appearance.themeDark", icon: Moon },
	{ id: "light", label: "settings.appearance.themeLight", icon: Sun },
	{ id: "custom", label: "settings.appearance.themeCustom", icon: Droplet },
	{ id: "adaptive", label: "settings.appearance.themeAdaptive", icon: Sparkles }
] as const;

function positionPicker(panel: HTMLDivElement | null, button: HTMLButtonElement | null, height: number) {
	if (!panel || !button) return;
	const rect = button.getBoundingClientRect();
	const zoom = rect.width / button.offsetWidth || 1;
	const width = 192 * zoom;
	const card = button.closest(".onboarding-window")?.getBoundingClientRect();
	const below = (card?.bottom ?? window.innerHeight) - rect.bottom;
	const above = rect.top - (card?.top ?? 0);
	const placeBelow = below >= (height + 5) * zoom || below >= above;
	panel.style.setProperty("--picker-left", `${Math.max(8, rect.right - width) / zoom}px`);
	panel.style.setProperty("--picker-top", placeBelow ? `${(rect.bottom + 5) / zoom}px` : "auto");
	panel.style.setProperty("--picker-bottom", placeBelow ? "auto" : `${(window.innerHeight - rect.top + 5) / zoom}px`);
	panel.style.setProperty("--picker-height", `${(placeBelow ? below : above) / zoom - 12}px`);
}

type Choice = { id: string; name: string; icon?: typeof Moon };

export function SettingsChoice({ label, choices, value, onSelect, disabled }: {
	label: string;
	choices: readonly Choice[];
	value: string;
	onSelect: (id: string) => void;
	disabled?: boolean;
}) {
	const id = useId();
	const panel = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const [expanded, setExpanded] = useState(false);
	const selected = choices.find((choice) => choice.id === value) ?? choices[0];
	return (
		<>
			<button type="button" className="settings-picker-trigger" ref={button} popoverTarget={id}
				aria-label={`${label} · ${selected.name}`}
				disabled={disabled}
				aria-expanded={expanded} aria-controls={id} onClick={() => positionPicker(panel.current, button.current, 34 + choices.length * 29)}>
				{selected.icon && <selected.icon size={14} />}<span>{selected.name}</span><ChevronDown size={13} />
			</button>
			<div className="settings-picker-popover" ref={panel} id={id} popover="auto"
				onToggle={(event) => {
					const open = event.currentTarget.matches(":popover-open");
					setExpanded(open);
					if (open) event.currentTarget.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
				}} onKeyDown={(event) => {
					if (event.key === "Escape") {
						event.stopPropagation();
						panel.current?.hidePopover();
						button.current?.focus();
						return;
					}
					if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
					const options = [...event.currentTarget.querySelectorAll("button")];
					const index = options.indexOf(document.activeElement as HTMLButtonElement);
					const offset = event.key === "ArrowDown" ? 1 : -1;
					options[(index + offset + options.length) % options.length]?.focus();
					event.preventDefault();
				}}>
				<div className="settings-picker-caption">{label}</div>
				{choices.map(({ id: choice, icon: Icon, name }) => (
					<button key={choice} type="button" aria-pressed={choice === selected.id} onClick={() => {
						panel.current?.hidePopover();
						onSelect(choice);
						button.current?.focus();
					}}>
						{Icon && <Icon size={14} />}<span>{name}</span>{choice === selected.id && <Check size={14} />}
					</button>
				))}
			</div>
		</>
	);
}

export function ThemeSelector({ value, onSelect }: { value: string; onSelect: (mode: string) => void }) {
	useTranslation();
	return <SettingsChoice label={t("settings.appearance.themeMode")}
		choices={themes.map(({ id, label, icon }) => ({ id, name: t(label), icon }))}
		value={value} onSelect={onSelect} />;
}

const palette = [
	["#49326F", "settings.appearance.colorViolet"],
	["#23233B", "settings.appearance.colorMidnight"],
	["#1F4760", "settings.appearance.colorOcean"],
	["#285044", "settings.appearance.colorForest"],
	["#6E394B", "settings.appearance.colorRose"]
] as const;

function rgbToHsv(color: string) {
	const raw = /^#[a-f0-9]{6}$/i.test(color) ? color : "#49326f";
	const [r, g, b] = [1, 3, 5].map((index) => parseInt(raw.slice(index, index + 2), 16) / 255);
	const v = Math.max(r, g, b);
	const delta = v - Math.min(r, g, b);
	const sector = !delta ? 0 : v === r ? (g - b) / delta : v === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
	return { h: Math.round((sector * 60 + 360) % 360), s: v ? delta / v : 0, v };
}

function hsvToHex(h: number, s: number, v: number) {
	const channel = (n: number) => {
		const sector = (n + h / 60) % 6;
		const value = v - v * s * Math.max(0, Math.min(sector, 4 - sector, 1));
		return Math.round(255 * value).toString(16).padStart(2, "0");
	};
	return ("#" + channel(5) + channel(3) + channel(1)).toUpperCase();
}

export function ColorSelector({ value, onSelect }: { value: string; onSelect: (color: string) => void }) {
	useTranslation();
	const id = useId();
	const panel = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const [hex, setHex] = useState(value);
	const [visual, setVisual] = useState(false);
	const [color, setColor] = useState(() => rgbToHsv(value));
	const updateVisual = (h: number, s: number, v: number) => {
		const next = hsvToHex(h, s, v);
		setColor({ h, s, v });
		setHex(next);
		onSelect(next);
	};
	const movePoint = (event: React.PointerEvent<HTMLDivElement>) => {
		const box = event.currentTarget.getBoundingClientRect();
		const clamp = (number: number) => Math.max(0, Math.min(number, 1));
		updateVisual(color.h, clamp((event.clientX - box.left) / box.width), clamp(1 - (event.clientY - box.top) / box.height));
	};
	const select = (color: string) => {
		onSelect(color);
		panel.current?.hidePopover();
		button.current?.focus();
	};
	return (
		<>
			<button type="button" className="settings-picker-trigger" ref={button} popoverTarget={id}
				aria-label={`${t("settings.appearance.customColor")} · ${value.toUpperCase()}`}
				onClick={() => positionPicker(panel.current, button.current, 274)}>
				<i className="settings-color-sample" style={{ backgroundColor: value }} />
				<span>{value.toUpperCase()}</span><ChevronDown size={13} />
			</button>
			<div className="settings-picker-popover" id={id} ref={panel} popover="auto" onToggle={(event) => {
				if (event.currentTarget.matches(":popover-open")) {
					setVisual(false);
					setHex(value);
					setColor(rgbToHsv(value));
				}
			}}>
				<div className="settings-picker-caption">{t("settings.appearance.customColor")}</div>
				{!visual && palette.map(([color, label]) => (
					<button key={color} type="button" aria-pressed={value.toUpperCase() === color} onClick={() => select(color)}>
						<i className="settings-color-sample" style={{ backgroundColor: color }} /><span>{t(label)}</span>
						{value.toUpperCase() === color && <Check size={13} />}
					</button>
				))}
				<button type="button" aria-pressed={visual} onClick={() => {
					positionPicker(panel.current, button.current, visual ? 274 : 295);
					setVisual(!visual);
				}}><Droplet size={13} /><span>{t("settings.appearance.visualColor")}</span><ChevronDown size={13} /></button>
				{visual && <div className="settings-color-visual">
					<div className="settings-color-plane" aria-hidden="true" style={{ backgroundColor: `hsl(${color.h} 100% 50%)` }}
						onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); movePoint(event); }}
						onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) movePoint(event); }}>
						<i style={{ left: `${color.s * 100}%`, top: `${(1 - color.v) * 100}%`, backgroundColor: hsvToHex(color.h, color.s, color.v) }} />
					</div>
					<input className="settings-color-hue" type="range" min={0} max={359} value={color.h} aria-label={t("settings.appearance.hue")}
						onChange={(event) => updateVisual(Number(event.target.value), color.s, color.v)} />
					<div className="settings-color-axes">
						<label>{t("settings.appearance.saturation")}<input type="range" min={0} max={100} value={Math.round(color.s * 100)}
							onChange={(event) => updateVisual(color.h, Number(event.target.value) / 100, color.v)} /></label>
						<label>{t("settings.appearance.brightness")}<input type="range" min={0} max={100} value={Math.round(color.v * 100)}
							onChange={(event) => updateVisual(color.h, color.s, Number(event.target.value) / 100)} /></label>
					</div>
				</div>}
				<div className="settings-hex-form">
					<input value={hex} onChange={(event) => {
						const next = event.target.value;
						setHex(next);
						if (/^#[a-f0-9]{6}$/i.test(next)) {
							setColor(rgbToHsv(next));
							onSelect(next.toUpperCase());
						}
					}} aria-label={t("settings.appearance.hexColor")}
						spellCheck={false} autoComplete="off" maxLength={7} />
				</div>
			</div>
		</>
	);
}
