import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Flame, Headphones, MapPin, Moon, Music2, Rabbit, Volume2, VolumeX } from "lucide-react";
import { t, useTranslation } from "../i18n";
import { MASCOT_SIZE, mascotPlaceSetting, mascotSetting, mascotSizeSetting, type MascotMood } from "../mascot";
import { playMascotSong, type PlayingSong } from "../mascotSong";
import { useMascotQuickSettings } from "../hooks/useMascot";
import { SettingsChoice } from "../settings/ThemeSelector";
import { Mascot } from "./Mascot";
import { RabiLevel } from "./RabiLevel";
import "./MascotDemo.css";

const MOODS: { mood: MascotMood; label: string; icon: typeof Moon }[] = [
	{ mood: "dancing", label: "mascot.dance", icon: Music2 },
	{ mood: "calm", label: "mascot.calm", icon: Rabbit },
	{ mood: "sleeping", label: "mascot.sleep", icon: Moon },
	{ mood: "hot", label: "mascot.hot", icon: Flame }
];

/** Try every mood, with a tune to dance to, and the settings people change first. */
export function MascotDemo({ autoPlay = false }: { autoPlay?: boolean }) {
	useTranslation();
	const [mood, setMood] = useState<MascotMood>(autoPlay ? "dancing" : "calm");
	const [headphones, setHeadphones] = useState(false);
	const [muted, setMuted] = useState(false);
	const [petted, setPetted] = useState(0);
	const song = useRef<PlayingSong | null>(null);
	const mutedRef = useRef(muted);
	mutedRef.current = muted;
	const sound = useCallback(() => song.current?.drums() ?? [], []);
	const { enabled, place, size, change } = useMascotQuickSettings();

	useEffect(() => {
		if (mood !== "dancing") return;
		const playing = playMascotSong();
		if (mutedRef.current) playing.setMuted(true);
		song.current = playing;
		return () => {
			playing.stop();
			song.current = null;
		};
	}, [mood]);
	useEffect(() => song.current?.setMuted(muted), [muted]);

	const range = MASCOT_SIZE.max - MASCOT_SIZE.min;
	return (
		<>
			<div className="rabi-guide-demo rabi-guide-mascot">
				<div className="rabi-guide-mascot-stage" onClick={() => setPetted((count) => count + 1)}>
					<Mascot mood={mood} headphones={headphones} petted={petted} sound={sound} shadow />
				</div>
				<div className="rabi-guide-mascot-controls">
					<div className="rabi-guide-buttons" role="group" aria-label={t("mascot.moods")}>
						{MOODS.map(({ mood: option, label, icon: Icon }) => (
							<button key={option} type="button" aria-pressed={mood === option} onClick={() => setMood(option)}>
								<Icon size={14} />{t(label)}
							</button>
						))}
					</div>
					<div className="rabi-guide-buttons">
						<button type="button" aria-pressed={headphones} onClick={() => setHeadphones(!headphones)}>
							<Headphones size={14} />{t("mascot.headphones")}
						</button>
						<button type="button" aria-pressed={muted} disabled={mood !== "dancing"} onClick={() => setMuted(!muted)}>
							{muted ? <VolumeX size={14} /> : <Volume2 size={14} />}{t(muted ? "mascot.unmute" : "mascot.mute")}
						</button>
					</div>
				</div>
			</div>
			<div className="mascot-quick">
				<button type="button" className="settings-picker-trigger" aria-pressed={enabled}
					onClick={() => change(mascotSetting, String(!enabled))}>
					{enabled && <Check size={13} />}<span>{t(enabled ? "mascot.shown" : "mascot.show")}</span>
				</button>
				<SettingsChoice label={t("settings.notch.mascotPlace")} value={place} disabled={!enabled}
					onSelect={(value) => change(mascotPlaceSetting, value)} choices={[
						{ id: "island", name: t("settings.notch.mascotIsland"), icon: MapPin },
						{ id: "floating", name: t("settings.notch.mascotFloating"), icon: MapPin }
					]} />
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
