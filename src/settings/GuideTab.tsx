import { Archive, ArrowRight, Bell, BookOpen, CalendarDays, Camera, ClipboardList, FileText, HardDrive, MessageCircle, Palette, QrCode, Rabbit, RotateCcw, SlidersHorizontal, Type, Volume2, Bookmark } from "lucide-react";
import { useState } from "react";
import { RabiGuidePreview, type GuidePreviewKind } from "../components/RabiGuidePreview";
import { t, useTranslation } from "../i18n";

export function GuideTab({ openOnboarding }: { openOnboarding: () => Promise<void> }) {
	useTranslation();
	const [demo, setDemo] = useState<GuidePreviewKind>("controls");
	const [opening, setOpening] = useState(false);
	const [failed, setFailed] = useState(false);
	const examples = {
		controls: { title: t("guide.controls"), hint: t("guide.controlsHint"), icon: SlidersHorizontal },
		mixer: { title: t("mixer.title"), hint: t("guide.mixerHint"), icon: Volume2 },
		calendar: { title: t("integrations.calendars"), hint: t("guide.calendarHint"), icon: CalendarDays },
		chat: { title: t("guide.chat"), hint: t("guide.chatHint"), icon: MessageCircle },
		shelf: { title: t("workspace.shortTitle"), hint: t("guide.shelfHint"), icon: Archive },
		moments: { title: t("workspace.moments"), hint: t("guide.momentsHint"), icon: Bookmark },
		actions: { title: t("workspace.actions"), hint: t("guide.actionsHint"), icon: Type },
		appearance: { title: t("settings.tabs.appearance"), hint: t("guide.appearanceHint"), icon: Palette },
		cleanup: { title: t("cleanup.title"), hint: t("guide.cleanupHint"), icon: HardDrive },
		privacy: { title: t("islandPrivacy.title"), hint: t("islandPrivacy.guide"), icon: Camera },
		notifications: { title: t("islandNotifications.title"), hint: t("islandNotifications.guide"), icon: Bell },
		clipboard: { title: t("clipboardHistory.title"), hint: t("clipboardHistory.guide"), icon: ClipboardList },
		documents: { title: t("documentTools.title"), hint: t("guide.documentsFullHint"), icon: FileText },
		qr: { title: t("phoneShare.title"), hint: t("phoneShare.guide"), icon: QrCode },
		mascot: { title: t("mascot.companion"), hint: t("mascot.companionGuide"), icon: Rabbit }
	};
	async function replay() {
		setOpening(true);
		setFailed(false);
		try {
			await openOnboarding();
		} catch {
			setFailed(true);
		} finally {
			setOpening(false);
		}
	}
	return (
		<section className="settings-guide">
			<div className="rabi-guide-switch" role="group" aria-label={t("guide.examples")}>
				{(Object.keys(examples) as GuidePreviewKind[]).map((kind) => {
					const Icon = examples[kind].icon;
					return (
					<button key={kind} type="button" aria-pressed={demo === kind} onClick={() => setDemo(kind)}>
						<Icon size={14} />
						{examples[kind].title}
					</button>
					);
				})}
			</div>
			<div className="settings-guide-demo" key={demo}>
				<div className="settings-guide-header">
					<h2>{examples[demo].title}</h2>
					<p>{examples[demo].hint}</p>
				</div>
				<RabiGuidePreview kind={demo} />
			</div>
			<button type="button" className="settings-guide-replay" disabled={opening} onClick={() => void replay()}>
				{opening ? <RotateCcw size={15} /> : <BookOpen size={15} />}
				{t("guide.replay")}
				<ArrowRight size={13} />
			</button>
			{failed && <p role="alert">{t("guide.replayFailed")}</p>}
		</section>
	);
}
