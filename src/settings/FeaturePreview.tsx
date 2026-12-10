import { t, useTranslation, getLocale } from "../i18n";
import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
	ArrowUpDown,
	BatteryFull,
	BatteryWarning,
	ChevronDown,
	CloudSun,
	Cpu,
	HardDrive,
	MemoryStick,
	Music2,
	RotateCcw
} from "lucide-react";
import { EdgeSurface } from "../components/EdgeSurface";
import { DeviceArt, DeviceArtDefs } from "../devices/DeviceArt";
import type { useSettings } from "./useSettings";
import type { SettingsTab } from "./types";
import { PreviewMediaPlayer } from "./PreviewMediaPlayer";
import { FLOATING_NOTCH_INSET } from "../windowRegion";
import "../App.css";

type Settings = ReturnType<typeof useSettings>;
type Feature =
	| "clock"
	| "battery"
	| "theme"
	| "resting"
	| "device"
	| "music";

function getFEATURES(): Partial<
	Record<SettingsTab, { id: Feature; label: string; description: string }[]>
> {
	return {
		general: [
			{
				id: "clock",
				label: t("ui.featurePreview.clock"),
				description: t("ui.featurePreview.timeFormatAndUpdateStatusAsTheyAppearInThe")
			},
			{
				id: "battery",
				label: t("ui.featurePreview.batteryAlert"),
				description: t("ui.featurePreview.theAlertThresholdControlsWhenTheLowBatteryPulseAppears")
			}
		],
		appearance: [
			{
				id: "theme",
				label: t("settings.groups.theme"),
				description: t("ui.featurePreview.islandTheme")
			}
		],
		notch: [
			{
				id: "resting",
				label: t("ui.featurePreview.resting"),
				description: t("ui.featurePreview.theSameCompactNotchShownOnYourDesktop")
			},
			{
				id: "device",
				label: t("ui.featurePreview.deviceAlert"),
				description: t("ui.featurePreview.bloomSUsbAlertWakesTheNotchEvenWhenIt")
			},
			{
				id: "music",
				label: t("notch.music.title"),
				description: t("ui.featurePreview.musicControlsAppearWhenAPlayerIsActive")
			}
		],
	};
}

interface FeaturePreviewProps {
	tab: SettingsTab;
	settings: Settings;
	focus: string;
}

function NotchPreview({
	feature,
	settings,
	runId,
	revealed
}: {
	feature: Feature;
	settings: Settings;
	runId: number;
	revealed: boolean;
}) {
	useTranslation();
	const [musicOpen, setMusicOpen] = useState(feature === "music");
	const [previewLayout, setPreviewLayout] = useState(settings.mediaLayout);
	const [volumeExpanded, setVolumeExpanded] = useState(false);
	useEffect(() => setPreviewLayout(settings.mediaLayout), [settings.mediaLayout]);
	const isDevice = feature === "device";
	const isBattery = feature === "battery";
	const isMusic = feature === "music";
	const visualizerEnabled =
		(localStorage.getItem("bloom-media-visualizer-enabled") ??
			localStorage.getItem("bloom-visualizer-enabled")) !== "false";
	const albumArtEnabled = localStorage.getItem("bloom-media-album-art-enabled") !== "false";
	const isPeek = feature === "resting" && settings.notchMode === "peek";
	const floatingClass = settings.notchFloating
		? ` is-floating${settings.edgeShineEnabled ? " has-rim" : ""}`
		: "";
	const widgets =
		feature === "resting" ? [...settings.statusWidgets.left, ...settings.statusWidgets.right] : [];
	const width = isDevice
		? 330
		: isBattery
			? 235
			: isMusic
				? musicOpen
					? previewLayout === "compact"
						? 300
						: 340
					: settings.musicCompactNotch
						? 230
						: 270
				: feature === "resting"
					? Math.min(
							420,
							Math.max(300, 200 + widgets.length * 50 - (settings.timeFormat24h ? 16 : 0))
						)
					: 180;
	const lowBattery = 15 <= settings.lowBatteryThreshold;
	const clock = new Date(2024, 0, 1, 15, 42).toLocaleTimeString(getLocale(), {
		hour: "2-digit",
		minute: "2-digit",
		hour12: !settings.timeFormat24h
	});
	const renderWidget = (id: string) => {
		if (id === "weather")
			return settings.weatherEnabled ? (
				<span className="passive-feature settings-preview-widget" key={id}>
					<CloudSun size={12} />
					{settings.tempUnitFahrenheit ? "72°F" : "22°C"}
				</span>
			) : null;
		if (id === "battery")
			return (
				<span className="passive-feature settings-preview-widget" key={id}>
					<BatteryFull size={12} />
					85%
				</span>
			);
		if (id === "cpu")
			return (
				<span className="passive-feature settings-preview-widget" key={id}>
					<Cpu size={12} />
					24%
				</span>
			);
		if (id === "ram")
			return (
				<span className="passive-feature settings-preview-widget" key={id}>
					<MemoryStick size={12} />
					48%
				</span>
			);
		if (id === "disk")
			return (
				<span className="passive-feature settings-preview-widget" key={id}>
					<HardDrive size={12} />
					{"120GB"}
				</span>
			);
		if (id === "net")
			return (
				<span className="passive-feature settings-preview-widget" key={id}>
					<ArrowUpDown size={12} />
					{t("ui.featurePreview.1mb")}
				</span>
			);
		return null;
	};
	if (isMusic && !settings.musicModeEnabled)
		return <div className="settings-preview-empty">{t("ui.featurePreview.musicModeIsOff")}</div>;
	return (
		<>
			<motion.div
				className={`bloom settings-preview-notch${musicOpen && isMusic ? " expanded" : ""}${floatingClass}`}
				initial={{
					y: settings.notchMode === "fixed" ? -12 : -80,
					opacity: 0,
					width: 40,
					height: 36
				}}
				animate={{
					y: isPeek && !revealed ? (settings.notchFloating ? -44 : -27) : settings.notchFloating ? FLOATING_NOTCH_INSET : 0,
					opacity: 1,
					width,
					height: isDevice
						? 76
						: isMusic && musicOpen
							? previewLayout === "compact"
								? 132 + (volumeExpanded ? 36 : 0)
								: 120
							: 36,
					scale: feature === "theme" ? settings.scale : 1
				}}
				transition={{ type: "spring", stiffness: 450, damping: 32 }}
				onClick={isMusic && !musicOpen ? () => setMusicOpen(true) : undefined}
			>
				{!settings.notchFloating && <EdgeSurface edge="top" flares reflective={settings.edgeShineEnabled} />}
				{isMusic && musicOpen ? (
					<PreviewMediaPlayer
						layout={previewLayout}
						onLayoutChange={setPreviewLayout}
						volumeExpanded={volumeExpanded}
						onVolumeExpandedChange={setVolumeExpanded}
					/>
				) : isDevice ? (
					<motion.div
						className="device-alert"
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						transition={{ delay: 0.18, duration: 0.2 }}
					>
						<DeviceArt art="flash-drive" phase="play" runId={runId} size={60} />
						<div className="device-alert-text">
							<span className="device-alert-name">{t("ui.featurePreview.flashDrive")}</span>
							<span className="device-alert-status">{t("ui.featurePreview.pluggedIn")}</span>
						</div>
					</motion.div>
				) : isBattery ? (
					<div className="main-row">
						<div className="main-row-inner">
							<div className="power-pulse-content">
								<BatteryWarning size={16} color={lowBattery ? "#ff453a" : "currentColor"} />
								<span className="label" style={{ color: lowBattery ? "#ff453a" : "inherit" }}>
									{lowBattery ? t("notch.status.lowBattery") : t("notch.status.onBattery")} · 15%
								</span>
							</div>
						</div>
					</div>
				) : isMusic ? (
					<div className="main-row">
						<div className="main-row-inner settings-preview-clock">
							<div className="side-content left">
								{visualizerEnabled && (
									<div
										className="visualizer-horizontal settings-preview-static-visualizer"
										aria-label={t("ui.featurePreview.sampleAudioVisualizer")}
									>
										<i className="bar-horizontal" />
										<i className="bar-horizontal" />
										<i className="bar-horizontal" />
										<i className="bar-horizontal" />
										<i className="bar-horizontal" />
									</div>
								)}
							</div>
							<div className="time-center settings-preview-time">{clock}</div>
							<div className="side-content right">
								{albumArtEnabled && (
									<div className="album-art-glow-wrapper">
										{settings.mediaCompactGlowEnabled && (
											<span className="settings-preview-album-glow" />
										)}
										<span className="album-art">
											<span className="album-art-inner">
												<span className="album-art-placeholder">
													<Music2 className="music-placeholder-svg-small" />
												</span>
											</span>
										</span>
									</div>
								)}
							</div>
						</div>
					</div>
				) : (
					<div className="main-row">
						<div className="main-row-inner settings-preview-clock">
							<div className="side-content left">
								{feature === "resting" && (
									<div className="passive-features-group">
										{settings.statusWidgets.left.map(renderWidget)}
									</div>
								)}
							</div>
							<div className="time-center settings-preview-time">
								<span>{clock}</span>
								{settings.showUpdateIndicator && (
									<span
										className="settings-preview-update-dot"
										aria-label={t("ui.featurePreview.updateIndicator")}
									/>
								)}
							</div>
							<div className="side-content right">
								{feature === "resting" && (
									<div className="passive-features-group">
										{settings.statusWidgets.right.map(renderWidget)}
									</div>
								)}
							</div>
						</div>
					</div>
				)}
			</motion.div>
			{isMusic && (
				<button
					type="button"
					className="settings-preview-player-toggle"
					onClick={() => {
						setMusicOpen((open) => !open);
						setVolumeExpanded(false);
					}}
				>
					{musicOpen ? t("ui.featurePreview.collapseNotch") : t("ui.featurePreview.openPlayer")}
				</button>
			)}
		</>
	);
}

function previewDescription(feature: Feature, settings: Settings, fallback: string) {
	const flag = (value: boolean) => t(value ? "preview.on" : "preview.off");
	const mode = (value: string) => t("common.behavior." + value);
	switch (feature) {
		case "clock":
			return t("preview.clock", {
				format: t(
					settings.timeFormat24h ? "ui.featurePreview.24HourTime" : "ui.featurePreview.12HourTime"
				),
				autostart: flag(settings.autostart),
				indicator: flag(settings.showUpdateIndicator)
			});
		case "battery":
			return t("preview.battery", { threshold: settings.lowBatteryThreshold });
		case "theme":
			return t("preview.theme", {
				theme: t("preview.themes." + settings.themeMode),
				opacity: Math.round(settings.themeOpacity * 100),
				scale: Math.round(settings.scale * 100),
				corners: flag(settings.cornersEnabled)
			});
		case "resting":
			return t("preview.resting", {
				mode: mode(settings.notchMode),
				visibility:
					settings.notchMode === "fixed"
						? t("ui.featurePreview.alwaysVisible")
						: t("preview.edgeDelay", { delay: settings.notchEdgeDelay }),
				weather: settings.weatherEnabled
					? settings.tempUnitFahrenheit
						? "°F"
						: "°C"
					: flag(false),
				panel: settings.notchRememberPanel
					? t("preview.remembered")
					: t("preview.panels." + settings.notchDefaultPanel)
			});
		case "music":
			return t("preview.music", {
				enabled: flag(settings.musicModeEnabled),
				compact: flag(settings.musicCompactNotch),
				layout: t("common.mediaLayout." + settings.mediaLayout),
				glow: flag(settings.mediaCompactGlowEnabled)
			});
		default:
			return fallback;
	}
}

export function FeaturePreview({ tab, settings, focus }: FeaturePreviewProps) {
	useTranslation();
	const choices = getFEATURES()[tab];
	const [feature, setFeature] = useState<Feature>("clock");
	const [replay, setReplay] = useState(0);
	const [expanded, setExpanded] = useState(false);
	const [revealed, setRevealed] = useState(false);
	const previousWidgets = useRef(settings.statusWidgets);

	useEffect(() => {
		const first = getFEATURES()[tab]?.[0];
		if (first) setFeature(first.id);
		setReplay((n) => n + 1);
		setRevealed(false);
	}, [tab]);

	useEffect(() => {
		if (!focus.startsWith(tab + ":")) return;
		const label = focus.split(":")[1];
		const next: Partial<Record<SettingsTab, Record<string, Feature>>> = {
			general: {
				"launch-at-login": "clock",
				"24-hour-time": "clock",
				"update-indicator": "clock",
				"low-battery-alert": "battery"
			},
			appearance: {
				"notch-shape": "theme",
				"theme-mode": "theme",
				"custom-theme-color": "theme",
				"background-opacity": "theme",
				"color-saturation": "theme",
				"background-brightness": "theme",
				"screen-corners": "theme",
				"edge-shine": "theme",
				"ui-font-scale": "theme"
			},
			notch: {
				"notch-behavior": "resting",
				"peek-delay": "resting",
				"remember-last-panel": "resting",
				"default-panel": "resting",
				"calendar-timer": "resting",
				"monday-first-calendar": "resting",
				"command-center": "resting",
				"connected-devices": "device",
				"timer-sound": "resting",
				"keep-items": "resting",
				"weather-status": "resting",
				"status-widgets": "resting",
				"music-mode": "music",
				"compact-mode": "music",
				"media-layout": "music",
				"ambient-glow": "music",
				"compact-glow": "music"
			},
		};
		const scene = next[tab]?.[label];
		if (scene) {
			setFeature(scene);
			setReplay((n) => n + 1);
		}
	}, [focus, tab]);

	useEffect(() => {
		if (previousWidgets.current !== settings.statusWidgets && tab === "notch") {
			setFeature("resting");
			setReplay((n) => n + 1);
		}
		previousWidgets.current = settings.statusWidgets;
	}, [settings.statusWidgets, tab]);

	if (!choices) return null;
	const selected = choices.find((choice) => choice.id === feature) ?? choices[0];

	return (
		<section
			className={`feature-preview${expanded ? "" : " collapsed"}`}
			aria-label={t("ui.featurePreview.featurePreview")}
		>
			<div className="feature-preview-heading">
				<h2>{t("ui.featurePreview.preview")}</h2>
				<div className="feature-preview-actions">
					{expanded && (
						<button
							type="button"
							onClick={() => setReplay((n) => n + 1)}
							aria-label={t("ui.featurePreview.replayPreview")}
							title={t("ui.featurePreview.replayPreview")}
						>
							<RotateCcw size={14} />
						</button>
					)}
					<button
						type="button"
						onClick={() => setExpanded((open) => !open)}
						aria-expanded={expanded}
						aria-label={
							expanded ? t("ui.featurePreview.hidePreview") : t("ui.featurePreview.showPreview")
						}
						title={
							expanded ? t("ui.featurePreview.hidePreview") : t("ui.featurePreview.showPreview")
						}
					>
						<ChevronDown size={16} />
					</button>
				</div>
			</div>
			{expanded && (
				<>
					{choices.length > 1 && (
						<div
							className="feature-preview-switcher"
							role="group"
							aria-label={t("ui.featurePreview.tabPreviews", { tab: tab })}
						>
							{choices.map((choice) => (
								<button
									key={choice.id}
									type="button"
									className={selected.id === choice.id ? "active" : ""}
									aria-pressed={selected.id === choice.id}
									onClick={() => {
										setFeature(choice.id);
										setReplay((n) => n + 1);
									}}
								>
									{choice.label}
								</button>
							))}
						</div>
					)}
					<div
						key={`${selected.id}-${replay}`}
						className={`feature-preview-stage real-${tab}`}
						onMouseEnter={() => setRevealed(true)}
						onMouseLeave={() => setRevealed(false)}
						onFocus={() => setRevealed(true)}
						onBlur={() => setRevealed(false)}
						tabIndex={0}
					>
						{tab === "appearance" && settings.cornersEnabled && (
							<>
								<span className="screen-corner top-left" />
								<span className="screen-corner top-right" />
							</>
						)}
						{(tab === "general" || tab === "notch" || tab === "appearance") && (
							<>
								<DeviceArtDefs />
								<NotchPreview
									feature={selected.id}
									settings={settings}
									runId={replay}
									revealed={revealed}
								/>
							</>
						)}
					</div>
					<p className="feature-preview-description">
						{previewDescription(selected.id, settings, selected.description)}
					</p>
				</>
			)}
		</section>
	);
}
