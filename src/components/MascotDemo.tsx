import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Cat, Check, Flame, Headphones, MapPin, Moon, Music2, Rabbit, Volume2, VolumeX } from "lucide-react";
import { t, useTranslation } from "../i18n";
import { MASCOT_SIZE, mascotCharacterSetting, mascotIdleSetting, mascotPlaceSetting, mascotReducedMotionSetting, mascotSetting, mascotSizeSetting, type MascotMood } from "../mascot";
import { playMascotSong, type PlayingSong } from "../mascotSong";
import { useMascotQuickSettings } from "../hooks/useMascot";
import { SettingsChoice } from "../settings/ThemeSelector";
import { Mascot } from "./Mascot";
import { MascotCharacterChoice } from "./MascotCharacterChoice";
import { RabiLevel } from "./RabiLevel";
import "./RabiGuidePreview.css";
import "./MascotDemo.css";

const REFUGE_CHARACTERS = [
	{ id: "rabbit", label: "mascot.rabbit", icon: Rabbit },
	{ id: "cat", label: "mascot.cat", icon: Cat },
	{ id: "robot", label: "mascot.robot", icon: Bot }
] as const;

const MOODS: { mood: MascotMood; label: string; icon: typeof Moon }[] = [
	{ mood: "dancing", label: "mascot.dance", icon: Music2 },
	{ mood: "calm", label: "mascot.calm", icon: Rabbit },
	{ mood: "sleeping", label: "mascot.sleep", icon: Moon },
	{ mood: "hot", label: "mascot.hot", icon: Flame }
];

/** Try every mood, with a tune to dance to, and the settings people change first. */
export function MascotDemo({ autoPlay = false, refuge = false }: { autoPlay?: boolean; refuge?: boolean }) {
	useTranslation();
	const [mood, setMood] = useState<MascotMood>(autoPlay ? "dancing" : "calm");
	const [headphones, setHeadphones] = useState(false);
	const [muted, setMuted] = useState(false);
	const [danceSource, setDanceSource] = useState<"demo" | "live">(refuge ? "live" : "demo");
	const [petted, setPetted] = useState(0);
	const [feeding, setFeeding] = useState(0);
	const song = useRef<PlayingSong | null>(null);
	const mutedRef = useRef(muted);
	mutedRef.current = muted;
	const sound = useCallback(() => song.current?.drums() ?? [], []);
	const { enabled, place, size, character, reducedMotion, showIdle, change } = useMascotQuickSettings();
	useEffect(() => {
		if (!feeding) return;
		const timer = window.setTimeout(() => setFeeding(0), 1000);
		return () => window.clearTimeout(timer);
	}, [feeding]);

	useEffect(() => {
		if (mood !== "dancing" || danceSource !== "demo") return;
		const playing = playMascotSong();
		if (mutedRef.current) playing.setMuted(true);
		song.current = playing;
		return () => {
			playing.stop();
			song.current = null;
		};
	}, [mood, danceSource]);
	useEffect(() => song.current?.setMuted(muted), [muted]);

	const range = MASCOT_SIZE.max - MASCOT_SIZE.min;
	return (
		<>
			<div className="rabi-guide-demo rabi-guide-mascot">
				<button type="button" className="rabi-guide-mascot-stage" aria-label={t("mascot.interact")}
					onClick={() => setPetted((count) => count + 1)}
					onDoubleClick={() => setFeeding((count) => count + 1)}
					onKeyDown={(event) => {
						if (event.key === "Enter" && !event.repeat) {
							event.preventDefault();
							setFeeding((count) => count + 1);
						}
					}}>
					<Mascot mood={mood} character={character} headphones={headphones} reducedMotion={reducedMotion}
						petted={petted} sound={danceSource === "demo" ? sound : undefined} shadow cue={feeding ? "feed" : undefined} cueRevision={feeding} />
				</button>
				<div className="rabi-guide-mascot-controls">
					<div className="rabi-guide-buttons" role="group" aria-label={t("mascot.moods")}>
						{MOODS.map(({ mood: option, label, icon: Icon }) => (
							<button key={option} type="button" aria-pressed={mood === option} onClick={() => setMood(option)}>
								<Icon size={14} />{t(label)}
							</button>
						))}
					</div>
					{refuge && mood === "dancing" && (
						<div className="rabi-guide-buttons" role="group" aria-label={t("mascot.danceSource")}>
							<button type="button" aria-pressed={danceSource === "live"} onClick={() => setDanceSource("live")}>
								{t("mascot.systemMusic")}
							</button>
							<button type="button" aria-pressed={danceSource === "demo"} onClick={() => setDanceSource("demo")}>
								{t("mascot.demoMusic")}
							</button>
						</div>
					)}
					<div className="rabi-guide-buttons">
						<button type="button" aria-pressed={headphones} onClick={() => setHeadphones(!headphones)}>
							<Headphones size={14} />{t("mascot.headphones")}
						</button>
						{(!refuge || danceSource === "demo") && (
							<button type="button" aria-pressed={muted} disabled={mood !== "dancing"} onClick={() => setMuted(!muted)}>
								{muted ? <VolumeX size={14} /> : <Volume2 size={14} />}{t(muted ? "mascot.unmute" : "mascot.mute")}
							</button>
						)}
					</div>
				</div>
			</div>
			{refuge && <div className="mascot-refuge-characters" role="group" aria-label={t("mascot.character")}>
				{REFUGE_CHARACTERS.map(({ id, label, icon: Icon }) => (
					<button key={id} type="button" className="settings-picker-trigger" aria-pressed={character === id}
						onClick={() => change(mascotCharacterSetting, id)}>
						<Icon size={14} aria-hidden="true" />{t(label)}
					</button>
				))}
			</div>}
			<div className="mascot-quick">
				<button type="button" className="settings-picker-trigger" aria-pressed={enabled}
					onClick={() => change(mascotSetting, String(!enabled))}>
					{enabled && <Check size={13} />}<span>{t(enabled ? "mascot.shown" : "mascot.show")}</span>
				</button>
				{refuge ? <button type="button" className="settings-picker-trigger" disabled={!enabled}
					aria-pressed={place === "floating"}
					onClick={() => change(mascotPlaceSetting, place === "island" ? "floating" : "island")}>
					<MapPin size={13} aria-hidden="true" />{t(place === "island" ? "settings.notch.mascotIsland" : "settings.notch.mascotFloating")}
				</button> : <>
					<MascotCharacterChoice value={character} disabled={!enabled} onSelect={(value) => change(mascotCharacterSetting, value)} />
					<SettingsChoice label={t("settings.notch.mascotPlace")} value={place} disabled={!enabled}
						onSelect={(value) => change(mascotPlaceSetting, value)} choices={[
							{ id: "island", name: t("settings.notch.mascotIsland"), icon: MapPin },
							{ id: "floating", name: t("settings.notch.mascotFloating"), icon: MapPin }
						]} />
				</>}
				{refuge && <>
					<button type="button" className="settings-picker-trigger" aria-pressed={showIdle}
						onClick={() => change(mascotIdleSetting, String(!showIdle))}>
						{showIdle && <Check size={13} />}{t("mascot.showIdle")}
					</button>
					<button type="button" className="settings-picker-trigger" aria-pressed={reducedMotion}
						onClick={() => change(mascotReducedMotionSetting, String(!reducedMotion))}>
						{reducedMotion && <Check size={13} />}{t("mascot.reduceMotion")}
					</button>
				</>}
				{enabled && place === "floating" && (
					<label>
						<span>{t("mascot.size")}</span>
						<RabiLevel label={t("settings.notch.mascotSize")} value={Math.round(((size - MASCOT_SIZE.min) / range) * 100)}
							onChange={(value) => change(mascotSizeSetting, String(Math.round(MASCOT_SIZE.min + (value / 100) * range)))} />
					</label>
				)}
			</div>
		</>
	);
}
