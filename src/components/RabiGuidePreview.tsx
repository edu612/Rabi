import { useEffect, useState, type CSSProperties } from "react";
import { Archive, ArrowRight, Bell, Bluetooth, Bookmark, CalendarDays, CalendarPlus, Camera, Check, ClipboardList, FileText, Inbox, MapPin, MessageCircle, Mic, PanelsTopLeft, Pin, QrCode, Sun, Volume2, VolumeX, Wifi } from "lucide-react";
import { t, tCount, useTranslation } from "../i18n";
import { ChatActivitySignal, type ChatActivity } from "./ChatActivity";
import { MascotDemo } from "./MascotDemo";
import { RabiLevel } from "./RabiLevel";
import "./RabiGuidePreview.css";

export const guidePreviews = ["controls", "chat", "shelf", "moments", "actions", "mixer", "calendar", "appearance", "cleanup", "privacy", "notifications", "clipboard", "documents", "qr", "mascot"] as const;
export type GuidePreviewKind = (typeof guidePreviews)[number];
const GUIDE_IMAGE_FORMAT = "application/x-rabi-guide-image";

export function RabiGuidePreview({ kind, autoPlay }: { kind: GuidePreviewKind; autoPlay?: boolean }) {
	useTranslation();
	const [wifi, setWifi] = useState(true);
	const [bluetooth, setBluetooth] = useState(false);
	const [volume, setVolume] = useState(52);
	const [brightness, setBrightness] = useState(70);
	const [free, setFree] = useState(false);
	const [imageLocation, setImageLocation] = useState<"image" | "shelf" | "destination">("image");
	const [windowSelected, setWindowSelected] = useState(false);
	const [parked, setParked] = useState(false);
	const [action, setAction] = useState<"map" | "remind" | "chat" | null>(null);
	const [muted, setMuted] = useState(false);
	const [dateOpen, setDateOpen] = useState(false);
	const [sampleTheme, setSampleTheme] = useState<"dark" | "light" | "adaptive" | "custom">("dark");
	const [sampleHue, setSampleHue] = useState(263);
	const [cleanStep, setCleanStep] = useState<"idle" | "working" | "done">("idle");
	const [chatSignal, setChatSignal] = useState<ChatActivity>("thinking");
	const [samplePinned, setSamplePinned] = useState(false);
	const [pdfTool, setPdfTool] = useState<"images" | "reduce" | "word">("images");
	const [sampleSaved, setSampleSaved] = useState(false);
	const [sharePercent, setSharePercent] = useState(0);

	useEffect(() => {
		if (cleanStep !== "working") return;
		const timer = window.setTimeout(() => setCleanStep("done"), 900);
		return () => clearTimeout(timer);
	}, [cleanStep]);
	if (kind === "mascot") return <MascotDemo autoPlay={autoPlay} />;
	if (kind === "privacy") return <div className="rabi-guide-demo rabi-guide-utility">
		<span><i style={{ background: "#51e38a" }} /><Camera size={16} />{t("islandPrivacy.camera", { apps: "Rabi" })}</span>
		<span><i style={{ background: "#ffad59" }} /><Mic size={16} />{t("islandPrivacy.microphone", { apps: "Rabi" })}</span>
	</div>;
	if (kind === "notifications") return <div className="rabi-guide-demo rabi-guide-utility">
		<span><Bell size={18} />{t("islandNotifications.title")}</span>
		<span className="rabi-guide-utility-actions"><button type="button" aria-pressed={muted} onClick={() => setMuted(!muted)}>
			{t(muted ? "islandNotifications.resume" : "islandNotifications.quiet")}
		</button><b>{t("islandNotifications.minutes", { minutes: 30 })}</b></span>
	</div>;
	if (kind === "clipboard") return <div className="rabi-guide-demo rabi-guide-utility">
		<span><ClipboardList size={18} />{t("clipboardHistory.search")}</span>
		<span>{t("clipboardHistory.image")}<button type="button" aria-label={t(samplePinned ? "clipboardHistory.unpin" : "clipboardHistory.pin")}
			aria-pressed={samplePinned} onClick={() => setSamplePinned(!samplePinned)}><Pin size={15} /></button></span>
	</div>;
	if (kind === "qr") return <div className="rabi-guide-demo rabi-guide-utility rabi-guide-qr">
		<QrCode size={44} aria-hidden="true" /><span><progress value={sharePercent} max={100} aria-label={t("phoneShare.transferring")} />{sharePercent}%</span>
		<button type="button" onClick={() => setSharePercent((value) => value >= 100 ? 0 : value + 25)}>{t("phoneShare.download")}</button>
	</div>;

	if (kind === "documents") return <div className="rabi-guide-demo rabi-guide-documents">
		<div className="rabi-guide-buttons">
			{(["images", "reduce", "word"] as const).map((tool) => <button key={tool} type="button" aria-pressed={pdfTool === tool}
				onClick={() => { setPdfTool(tool); setSampleSaved(false); }}>
				{t(tool === "images" ? "documentTools.imagesPdf" : tool === "reduce" ? "documentTools.compressPdf" : "documentTools.word")}
			</button>)}
		</div>
		<button type="button" className="rabi-guide-doc-save" onClick={() => setSampleSaved(true)}><FileText size={14} />
			{t(sampleSaved ? "islandDownloads.fileSaved" : "documentTools.save")}</button>
	</div>;

	if (kind === "mixer") return (
		<div className="rabi-guide-demo rabi-guide-controls rabi-guide-mixer">
			<label>
				<button type="button" aria-pressed={muted} onClick={() => setMuted(!muted)} aria-label={t("mixer.muteApp", { name: t("guide.exampleApp") })}>
					{muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
				</button>
				<span>{t("guide.exampleApp")}</span>
				<RabiLevel value={volume} onChange={setVolume} label={t("notch.music.volume")} />
				<output>{muted ? "—" : `${volume}%`}</output>
			</label>
		</div>
	);
	if (kind === "calendar") return (
		<div className="rabi-guide-demo">
			<div className="rabi-guide-buttons">
				<button type="button" aria-pressed={dateOpen} onClick={() => setDateOpen(!dateOpen)}><CalendarDays size={14} />{t("ui.calendar.today")}</button>
				{dateOpen && <small role="status">10:00 · {t("guide.calendarExample")}</small>}
			</div>
		</div>
	);
	if (kind === "appearance") return (
		<div className="rabi-guide-demo rabi-guide-theme" data-sample-theme={sampleTheme}
			style={{ "--demo-hue": sampleHue } as CSSProperties}>
			<div className="rabi-guide-buttons">
				<button type="button" aria-pressed={sampleTheme === "dark"} onClick={() => setSampleTheme("dark")}>{t("settings.appearance.themeDark")}</button>
				<button type="button" aria-pressed={sampleTheme === "light"} onClick={() => setSampleTheme("light")}>{t("settings.appearance.themeLight")}</button>
				<button type="button" aria-pressed={sampleTheme === "adaptive"} onClick={() => setSampleTheme("adaptive")}>{t("settings.appearance.themeAdaptive")}</button>
				<button type="button" aria-pressed={sampleTheme === "custom"} onClick={() => setSampleTheme("custom")}>{t("settings.appearance.themeCustom")}</button>
			</div>
			{sampleTheme === "custom" && <input className="rabi-guide-hue" type="range" min={0} max={359} value={sampleHue}
				aria-label={t("settings.appearance.hue")} onChange={(event) => setSampleHue(Number(event.target.value))} />}
		</div>
	);
	if (kind === "cleanup") return (
		<div className="rabi-guide-demo rabi-guide-cleanup">
			<div className="rabi-guide-buttons">
				<button type="button" className="rabi-guide-boost" disabled={cleanStep === "working"}
					aria-busy={cleanStep === "working"} aria-label={t("cleanup.oneClickHint")} onClick={() => setCleanStep("working")}>
					<img src="/bloom.png" alt="" />
				</button>
				{cleanStep === "done" && <small role="status" className="rabi-guide-toast">{tCount("cleanup.temporariesRemoved", 3)}</small>}
			</div>
		</div>
	);

	if (kind === "controls") {
		return (
			<div className="rabi-guide-demo rabi-guide-controls">
				<div className="rabi-guide-control-grid">
					<button type="button" aria-pressed={wifi} onClick={() => setWifi(!wifi)}>
						<i><Wifi size={15} /></i>
						<span>Wi-Fi<small>{t(wifi ? "notch.commandCenter.on" : "notch.commandCenter.off")}</small></span>
					</button>
					<button type="button" aria-pressed={bluetooth} onClick={() => setBluetooth(!bluetooth)}>
						<i><Bluetooth size={15} /></i>
						<span>Bluetooth<small>{t(bluetooth ? "notch.commandCenter.on" : "notch.commandCenter.off")}</small></span>
					</button>
					<label className="rabi-guide-level-row">
						<span><Volume2 size={14} />{t("notch.music.volume")} <output>{volume}%</output></span>
						<RabiLevel value={volume} onChange={setVolume} label={t("notch.music.volume")} />
					</label>
					<label className="rabi-guide-level-row">
						<span><Sun size={14} />{t("notch.commandCenter.brightness")} <output>{brightness}%</output></span>
						<RabiLevel tone="warm" value={brightness} onChange={setBrightness} label={t("notch.commandCenter.brightness")} />
					</label>
				</div>
			</div>
		);
	}

	if (kind === "chat") {
		return (
			<div className="rabi-guide-demo rabi-guide-chat">
				<div className="rabi-guide-buttons">
					<button type="button" aria-pressed={!free} onClick={() => setFree(false)}>{t("chat.modePlan")}</button>
					<button type="button" aria-pressed={free} onClick={() => setFree(true)}>{t("chat.modeFree")}</button>
				</div>
				<small role="status">{free ? t("guide.previewFree") : t("guide.previewPlan")}</small>
				<button type="button" className="rabi-guide-chat-signal" onClick={() => setChatSignal((status) =>
					status === "thinking" ? "writing" : status === "writing" ? "ready" : "thinking"
				)}><ChatActivitySignal activity={chatSignal} /><ArrowRight size={12} /></button>
			</div>
		);
	}

	if (kind === "shelf") {
		return (
			<div className="rabi-guide-demo">
				<div className="rabi-guide-drag">
					<div className="rabi-guide-image">
						{imageLocation === "image" && (
							<button type="button" draggable title={t("guide.moveImage")} aria-label={t("guide.moveImage")}
								onClick={() => setImageLocation("shelf")}
								onDragStart={(event) => event.dataTransfer.setData(GUIDE_IMAGE_FORMAT, "image")}>
								<img src="/windows-11.png" alt={t("guide.exampleImage")} draggable={false} />
							</button>
						)}
					</div>
					<ArrowRight size={14} />
					<div className={`rabi-guide-drop ${imageLocation === "shelf" ? "has-image" : ""}`}
						onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
							event.preventDefault();
							if (event.dataTransfer.getData(GUIDE_IMAGE_FORMAT) === "image") setImageLocation("shelf");
						}}>
						{imageLocation === "shelf" ? (
							<button type="button" draggable onDragStart={(event) => event.dataTransfer.setData(GUIDE_IMAGE_FORMAT, "image")}
								onClick={() => setImageLocation("destination")} aria-label={t("guide.moveToApp")}>
								<img src="/windows-11.png" alt={t("guide.exampleImage")} draggable={false} />
							</button>
						) : <><Inbox size={15} /><span>{t("workspace.shortTitle")}</span></>}
					</div>
					<ArrowRight size={14} />
					<div className={`rabi-guide-drop ${imageLocation === "destination" ? "has-image" : ""}`}
						onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
							event.preventDefault();
							if (imageLocation === "shelf" && event.dataTransfer.getData(GUIDE_IMAGE_FORMAT) === "image")
								setImageLocation("destination");
						}}>
						{imageLocation === "destination" ? <Check size={17} /> : <PanelsTopLeft size={15} />}
						<span>{t("guide.destination")}</span>
					</div>
				</div>
				{imageLocation === "destination" && <button className="rabi-guide-reset" onClick={() => setImageLocation("image")}>{t("guide.tryAgain")}</button>}
			</div>
		);
	}

	if (kind === "moments") {
		return (
			<div className="rabi-guide-demo">
				<div className="rabi-guide-buttons">
					<button type="button" aria-pressed={windowSelected} disabled={parked} onClick={() => setWindowSelected(!windowSelected)}>
						<PanelsTopLeft size={14} />{t("guide.sampleWindow")}{windowSelected && <Check size={13} />}
					</button>
					<button type="button" disabled={!windowSelected} onClick={() => setParked(!parked)}>
						{parked ? <Bookmark size={14} /> : <Archive size={14} />}{parked ? t("workspace.resume") : t("workspace.park")}
					</button>
				</div>
				<small role="status">{parked ? t("guide.previewParked") : t("workspace.parkHint")}</small>
			</div>
		);
	}

	return (
		<div className="rabi-guide-demo">
			<small>{t("guide.sampleText")}</small>
			<div className="rabi-guide-buttons">
				<button type="button" onClick={() => setAction("map")}><MapPin size={14} />{t("workspace.map")}</button>
				<button type="button" onClick={() => setAction("remind")}><CalendarPlus size={14} />{t("workspace.remind")}</button>
				<button type="button" onClick={() => setAction("chat")}><MessageCircle size={14} />{t("workspace.ask")}</button>
			</div>
			{action && <small role="status">{action === "map" ? t("guide.previewMap") : action === "remind" ? t("guide.previewReminder") : t("guide.previewDraft")}</small>}
		</div>
	);
}
